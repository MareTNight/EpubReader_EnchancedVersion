/**
 * Kitsunekko.net Japanese Anime Subtitle Explorer Client (Main Process)
 *
 * Fetches & caches the ~2,600+ Japanese anime directory index from:
 *   https://kitsunekko.net/dirlist.php?dir=subtitles%2Fjapanese%2F
 * Lists episode subtitle files (.srt, .ass, .ssa, .vtt, .zip, .rar) and downloads / extracts
 * .zip packs cleanly in-memory using JSZip so the user can load any episode in 1 click.
 */

import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import {
  parseSubtitleBuffer,
  type ParsedSubtitleTrack,
} from './subtitleParser';

export const KITSUNEKKO_ORIGIN = 'https://kitsunekko.net';
export const KITSUNEKKO_JP_INDEX_URL =
  'https://kitsunekko.net/dirlist.php?dir=subtitles%2Fjapanese%2F';
export const JIMAKU_ORIGIN = 'https://jimaku.cc';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const FOLDER_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 524]);

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const JIMAKU_UA =
  'TtsuGrammarReader/1.7.3 (Windows Desktop; +https://github.com/MareTNight/EpubReader_EnchancedVersion)';

export interface JimakuAnimeEntry {
  id: number;
  name: string;
  englishName?: string | null;
  japaneseName?: string | null;
  lastModified: string;
  anilistId?: number | null;
}

export interface KitsunekkoClientOptions {
  retryDelaysMs?: number[];
  minRequestGapMs?: number;
  timeoutMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function formatByteSize(bytes?: number | null): string | undefined {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return undefined;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function parseRetryDelayMs(res: Response, fallbackMs: number): number {
  const resetAfter = res.headers?.get?.('x-ratelimit-reset-after');
  if (resetAfter) {
    const sec = Number.parseFloat(resetAfter);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(6000, Math.ceil(sec * 1000) + 120);
    }
  }
  const retryAfter = res.headers?.get?.('retry-after');
  if (retryAfter) {
    const sec = Number.parseFloat(retryAfter);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(6000, Math.ceil(sec * 1000));
    }
  }
  // Small jitter (±12%) to avoid synchronized bursts on Apache 2.2
  const jitter = Math.round(fallbackMs * (0.88 + Math.random() * 0.24));
  return jitter;
}

export interface KitsunekkoAnimeEntry {
  name: string;
  dirParam: string;
  url: string;
}

export interface KitsunekkoFileEntry {
  name: string;
  href: string;
  url: string;
  ext: 'srt' | 'ass' | 'ssa' | 'vtt' | 'zip' | 'rar' | '7z' | 'other';
  sizeText?: string;
  dateText?: string;
  isDir?: boolean;
  dirParam?: string;
}

export interface KitsunekkoZipEntryInfo {
  entryPath: string;
  name: string;
  ext: 'srt' | 'ass' | 'ssa' | 'vtt';
}

export type KitsunekkoDownloadResult =
  | {
      kind: 'track';
      track: ParsedSubtitleTrack;
      sourceUrl: string;
    }
  | {
      kind: 'zip';
      zipCacheKey: string;
      fileName: string;
      sourceUrl: string;
      entries: KitsunekkoZipEntryInfo[];
    }
  | {
      kind: 'unsupported-archive';
      fileName: string;
      ext: string;
      sourceUrl: string;
    };

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(parseInt(dec, 10)));
}

function normalizeExt(fileName: string): KitsunekkoFileEntry['ext'] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.srt')) return 'srt';
  if (lower.endsWith('.ass')) return 'ass';
  if (lower.endsWith('.ssa')) return 'ssa';
  if (lower.endsWith('.vtt')) return 'vtt';
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.rar')) return 'rar';
  if (lower.endsWith('.7z')) return '7z';
  return 'other';
}

/**
 * Pure parser for Kitsunekko Japanese root directory HTML.
 */
export function parseKitsunekkoIndexHtml(html: string): KitsunekkoAnimeEntry[] {
  const results: KitsunekkoAnimeEntry[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href="([^"]*dirlist\.php\?dir=([^"]+))"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;

  while ((m = re.exec(html))) {
    const rawHref = decodeHtmlEntities(m[1]).trim();
    const rawDirEncoded = decodeHtmlEntities(m[2]).trim();
    const rawLabel = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, '')).trim();
    if (!rawLabel) continue;

    let decodedDir = rawDirEncoded;
    try {
      decodedDir = decodeURIComponent(rawDirEncoded.replace(/\+/g, ' '));
    } catch {
      // keep raw
    }

    // Only keep actual anime subdirectories inside subtitles/japanese/<Anime>/
    const normalizedDir = decodedDir.replace(/^\/+/, '');
    if (
      !normalizedDir.startsWith('subtitles/japanese/') ||
      normalizedDir === 'subtitles/japanese/' ||
      normalizedDir === 'subtitles/japanese'
    ) {
      continue;
    }

    if (seen.has(normalizedDir)) continue;
    seen.add(normalizedDir);

    const url = rawHref.startsWith('http')
      ? rawHref
      : `${KITSUNEKKO_ORIGIN}/${rawHref.replace(/^\/+/, '')}`;
    results.push({
      name: rawLabel,
      dirParam: normalizedDir,
      url,
    });
  }

  return results;
}

/**
 * Pure parser for a Kitsunekko anime subfolder HTML (extracts subtitle files & nested dirs).
 */
export function parseKitsunekkoFolderHtml(
  html: string,
  currentDirParam: string
): KitsunekkoFileEntry[] {
  const normCurrent = currentDirParam.replace(/^\/+/, '').replace(/\/?$/, '/');
  const results: KitsunekkoFileEntry[] = [];
  const seen = new Set<string>();

  // Parse row-by-row if table rows exist so we can capture file size/date metadata cleanly
  const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  let foundInRows = false;

  const processAnchor = (hrefRaw: string, labelRaw: string, rowHtml?: string) => {
    const href = decodeHtmlEntities(hrefRaw).trim();
    const name = decodeHtmlEntities(labelRaw.replace(/<[^>]+>/g, '')).trim();
    if (!href || !name) return;
    if (href === '/' || href === '/dirlist.php?dir=subtitles%2Fjapanese%2F') return;

    // Nested directory link
    const dirMatch = /dirlist\.php\?dir=([^&"]+)/i.exec(href);
    if (dirMatch) {
      let decodedDir = dirMatch[1];
      try {
        decodedDir = decodeURIComponent(decodedDir.replace(/\+/g, ' '));
      } catch {
        // ignore
      }
      const normDir = decodedDir.replace(/^\/+/, '').replace(/\/?$/, '/');
      if (
        normDir === normCurrent ||
        !normDir.startsWith(normCurrent) ||
        seen.has(`dir:${normDir}`)
      ) {
        return;
      }
      seen.add(`dir:${normDir}`);
      results.push({
        name,
        href,
        url: `${KITSUNEKKO_ORIGIN}/dirlist.php?dir=${encodeURIComponent(normDir)}`,
        ext: 'other',
        isDir: true,
        dirParam: normDir,
      });
      return;
    }

    // Subtitle or archive file link
    if (!href.includes('subtitles/')) return;
    if (seen.has(href)) return;
    seen.add(href);

    const ext = normalizeExt(name);
    const encodedPath = href
      .replace(/^\/+/, '')
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = href.startsWith('http') ? href : `${KITSUNEKKO_ORIGIN}/${encodedPath}`;

    let sizeText: string | undefined;
    let dateText: string | undefined;
    if (rowHtml) {
      const tds = Array.from(rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)).map((x) =>
        decodeHtmlEntities(x[1].replace(/<[^>]+>/g, '')).trim()
      );
      if (tds.length >= 2) sizeText = tds[1] || undefined;
      if (tds.length >= 3) dateText = tds[2] || undefined;
    }

    results.push({
      name,
      href,
      url,
      ext,
      sizeText,
      dateText,
      isDir: false,
    });
  };

  while ((rowMatch = trRegex.exec(html))) {
    const rowHtml = rowMatch[1];
    const anchor = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(rowHtml);
    if (anchor) {
      foundInRows = true;
      processAnchor(anchor[1], anchor[2], rowHtml);
    }
  }

  if (!foundInRows) {
    const aRe = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let am: RegExpExecArray | null;
    while ((am = aRe.exec(html))) {
      processAnchor(am[1], am[2]);
    }
  }

  // Sort: directories first, then playable subs (.ass/.srt/.vtt), then .zip, then others
  const rank = (e: KitsunekkoFileEntry) => {
    if (e.isDir) return 0;
    if (e.ext === 'ass' || e.ext === 'srt' || e.ext === 'vtt' || e.ext === 'ssa') return 1;
    if (e.ext === 'zip') return 2;
    return 3;
  };
  return results.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export class KitsunekkoClient {
  private cacheFile: string;
  private memIndex: { fetchedAt: number; entries: KitsunekkoAnimeEntry[] } | null = null;
  private folderCache = new Map<string, { fetchedAt: number; files: KitsunekkoFileEntry[] }>();
  private jimakuFilesCache = new Map<number, { fetchedAt: number; files: KitsunekkoFileEntry[] }>();
  private zipCache = new Map<string, { fileName: string; buffer: Buffer; ts: number }>();
  private kitsuGate: Promise<void> = Promise.resolve();
  private lastKitsuReqAt = 0;
  private retryDelaysMs: number[];
  private minRequestGapMs: number;
  private timeoutMs: number;
  private language: 'vi' | 'en' = 'vi';

  constructor(userDataDir: string, opts?: KitsunekkoClientOptions) {
    this.cacheFile = path.join(userDataDir, 'kitsunekko-index-cache.json');
    this.retryDelaysMs = opts?.retryDelaysMs ?? [850, 1900, 3800];
    this.minRequestGapMs = opts?.minRequestGapMs ?? 240;
    this.timeoutMs = opts?.timeoutMs ?? 15000;
  }

  setLanguage(lang: 'vi' | 'en'): void {
    this.language = lang === 'en' ? 'en' : 'vi';
  }

  private msg(vi: string, en: string): string {
    return this.language === 'en' ? en : vi;
  }

  private async enqueueKitsunekko<T>(task: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.kitsuGate;
    this.kitsuGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const wait = this.minRequestGapMs - (Date.now() - this.lastKitsuReqAt);
      if (wait > 0) await sleep(wait);
      this.lastKitsuReqAt = Date.now();
      return await task();
    } finally {
      this.lastKitsuReqAt = Date.now();
      release();
    }
  }

  private async fetchWithRetry(
    url: string,
    headers: Record<string, string>,
    fetchFn: typeof fetch,
    paceKitsunekko: boolean
  ): Promise<Response> {
    const maxAttempts = this.retryDelaysMs.length + 1;
    let lastStatus = 0;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const execFetch = async (): Promise<Response> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
          return await fetchFn(url, {
            headers,
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      };

      try {
        const res = paceKitsunekko
          ? await this.enqueueKitsunekko(execFetch)
          : await execFetch();

        if (res.ok) return res;
        lastStatus = res.status;

        if (!RETRYABLE_HTTP_STATUSES.has(res.status) || attempt === maxAttempts - 1) {
          return res;
        }
        const delayMs = parseRetryDelayMs(res, this.retryDelaysMs[attempt]);
        await sleep(delayMs);
      } catch (err) {
        lastErr = err;
        if (attempt === maxAttempts - 1) {
          throw err;
        }
        await sleep(this.retryDelaysMs[attempt]);
      }
    }

    if (lastErr) throw lastErr;
    throw new Error(`HTTP ${lastStatus}`);
  }

  private loadDiskIndexCache(): { fetchedAt: number; entries: KitsunekkoAnimeEntry[] } | null {
    if (!fs.existsSync(this.cacheFile)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as {
        fetchedAt: number;
        entries: KitsunekkoAnimeEntry[];
      };
      if (parsed && Array.isArray(parsed.entries) && parsed.entries.length > 0) {
        return parsed;
      }
    } catch {
      // ignore corrupt cache
    }
    return null;
  }

  private pruneFolderCache(): void {
    if (this.folderCache.size <= 120) return;
    const oldestKey = this.folderCache.keys().next().value;
    if (oldestKey) this.folderCache.delete(oldestKey);
  }

  private pruneZipCache(): void {
    if (this.zipCache.size <= 6) return;
    const entries = Array.from(this.zipCache.entries()).sort((a, b) => a[1].ts - b[1].ts);
    while (entries.length > 6) {
      const oldest = entries.shift();
      if (oldest) this.zipCache.delete(oldest[0]);
    }
  }

  private kitsuHeaders(): Record<string, string> {
    return {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
      Referer: KITSUNEKKO_JP_INDEX_URL,
      'Cache-Control': 'no-cache',
    };
  }

  async getIndex(
    fetchFn: typeof fetch,
    forceRefresh = false
  ): Promise<{ entries: KitsunekkoAnimeEntry[]; fromCache: boolean; fetchedAt: number }> {
    const now = Date.now();
    if (!forceRefresh && this.memIndex && now - this.memIndex.fetchedAt < CACHE_TTL_MS) {
      return { entries: this.memIndex.entries, fromCache: true, fetchedAt: this.memIndex.fetchedAt };
    }

    const diskCached = this.loadDiskIndexCache();
    if (!forceRefresh && diskCached && now - (diskCached.fetchedAt || 0) < CACHE_TTL_MS) {
      this.memIndex = diskCached;
      return { entries: diskCached.entries, fromCache: true, fetchedAt: diskCached.fetchedAt };
    }

    const staleFallback = this.memIndex || diskCached;
    try {
      const res = await this.fetchWithRetry(
        KITSUNEKKO_JP_INDEX_URL,
        this.kitsuHeaders(),
        fetchFn,
        true
      );
      if (!res.ok) {
        if (staleFallback) {
          this.memIndex = staleFallback;
          return {
            entries: staleFallback.entries,
            fromCache: true,
            fetchedAt: staleFallback.fetchedAt,
          };
        }
        if (res.status === 503) {
          throw new Error(
            this.msg(
              'Máy chủ Kitsunekko.net đang quá tải tạm thời (HTTP 503) sau nhiều lần thử tự động. Hãy bấm "Thử lại" sau vài giây hoặc chuyển sang nguồn Jimaku.cc.',
              'Kitsunekko.net is temporarily overloaded (HTTP 503) after automatic retries. Click "Retry" in a few seconds or switch to Jimaku.cc.'
            )
          );
        }
        throw new Error(
          this.msg(`Kitsunekko trả về HTTP ${res.status}`, `Kitsunekko returned HTTP ${res.status}`)
        );
      }
      const html = await res.text();
      const entries = parseKitsunekkoIndexHtml(html);
      if (entries.length === 0) {
        if (staleFallback) {
          return {
            entries: staleFallback.entries,
            fromCache: true,
            fetchedAt: staleFallback.fetchedAt,
          };
        }
        throw new Error(
          this.msg(
            'Không phân tích được danh sách anime từ Kitsunekko.',
            'Failed to parse the anime directory list from Kitsunekko.'
          )
        );
      }

      this.memIndex = { fetchedAt: now, entries };
      try {
        fs.writeFileSync(this.cacheFile, JSON.stringify(this.memIndex), 'utf8');
      } catch {
        // non-fatal
      }
      return { entries, fromCache: false, fetchedAt: now };
    } catch (err) {
      if (staleFallback) {
        this.memIndex = staleFallback;
        return {
          entries: staleFallback.entries,
          fromCache: true,
          fetchedAt: staleFallback.fetchedAt,
        };
      }
      throw err;
    }
  }

  async listFolder(dirParam: string, fetchFn: typeof fetch): Promise<KitsunekkoFileEntry[]> {
    const cleanDir = (dirParam || '').replace(/^\/+/, '');
    if (!cleanDir.startsWith('subtitles/')) {
      throw new Error(
        this.msg(
          'Đường dẫn thư mục Kitsunekko không hợp lệ.',
          'Invalid Kitsunekko folder path.'
        )
      );
    }

    const now = Date.now();
    const cached = this.folderCache.get(cleanDir);
    if (cached && now - cached.fetchedAt < FOLDER_CACHE_TTL_MS) {
      return cached.files;
    }

    const url = `${KITSUNEKKO_ORIGIN}/dirlist.php?dir=${encodeURIComponent(cleanDir)}`;
    try {
      const res = await this.fetchWithRetry(url, this.kitsuHeaders(), fetchFn, true);
      if (!res.ok) {
        if (cached) return cached.files;
        if (res.status === 503) {
          throw new Error(
            this.msg(
              'Máy chủ Kitsunekko.net đang quá tải tạm thời (HTTP 503) sau 4 lần thử tự động. Hãy bấm "Thử lại" hoặc tìm trực tiếp trên Jimaku.cc.',
              'Kitsunekko.net is temporarily overloaded (HTTP 503) after 4 automatic retries. Click "Retry" or search on Jimaku.cc.'
            )
          );
        }
        throw new Error(
          this.msg(
            `Không mở được thư mục Kitsunekko (HTTP ${res.status}).`,
            `Failed to open Kitsunekko folder (HTTP ${res.status}).`
          )
        );
      }
      const html = await res.text();
      const files = parseKitsunekkoFolderHtml(html, cleanDir);
      this.folderCache.set(cleanDir, { fetchedAt: now, files });
      this.pruneFolderCache();
      return files;
    } catch (err) {
      if (cached) return cached.files;
      throw err;
    }
  }

  async jimakuSearch(
    query: string,
    apiKey: string,
    fetchFn: typeof fetch
  ): Promise<JimakuAnimeEntry[]> {
    const key = (apiKey || '').trim();
    if (!key) {
      throw new Error(
        this.msg(
          'Chưa nhập Jimaku API Key (lấy miễn phí tại jimaku.cc/account).',
          'Jimaku API Key is missing (get a free key at jimaku.cc/account).'
        )
      );
    }
    const q = (query || '').trim();
    const params = new URLSearchParams({ anime: 'true' });
    if (q) params.set('query', q);
    const url = `${JIMAKU_ORIGIN}/api/entries/search?${params.toString()}`;
    const res = await this.fetchWithRetry(
      url,
      {
        Authorization: key,
        'User-Agent': JIMAKU_UA,
        Accept: 'application/json',
      },
      fetchFn,
      false
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        this.msg(
          'Jimaku API Key không hợp lệ — vui lòng kiểm tra lại tại jimaku.cc/account.',
          'Invalid Jimaku API Key — please verify your key at jimaku.cc/account.'
        )
      );
    }
    if (res.status === 429) {
      throw new Error(
        this.msg(
          'Jimaku.cc đang giới hạn tần suất (HTTP 429). Vui lòng đợi vài giây rồi thử lại.',
          'Jimaku.cc rate limit reached (HTTP 429). Please wait a few seconds and retry.'
        )
      );
    }
    if (!res.ok) {
      throw new Error(
        this.msg(`Jimaku API trả về HTTP ${res.status}`, `Jimaku API returned HTTP ${res.status}`)
      );
    }
    const raw = (await res.json()) as Array<{
      id: number;
      name: string;
      english_name?: string | null;
      japanese_name?: string | null;
      last_modified?: string;
      anilist_id?: number | null;
    }>;
    if (!Array.isArray(raw)) return [];
    return raw.map((item) => ({
      id: item.id,
      name: item.name,
      englishName: item.english_name ?? null,
      japaneseName: item.japanese_name ?? null,
      lastModified: item.last_modified || '',
      anilistId: item.anilist_id ?? null,
    }));
  }

  async jimakuListFiles(
    entryId: number,
    apiKey: string,
    fetchFn: typeof fetch
  ): Promise<KitsunekkoFileEntry[]> {
    const key = (apiKey || '').trim();
    if (!key) {
      throw new Error(
        this.msg(
          'Chưa nhập Jimaku API Key (lấy miễn phí tại jimaku.cc/account).',
          'Jimaku API Key is missing (get a free key at jimaku.cc/account).'
        )
      );
    }
    if (!Number.isInteger(entryId) || entryId <= 0) {
      throw new Error(this.msg('Mã anime Jimaku không hợp lệ.', 'Invalid Jimaku anime entry ID.'));
    }
    const now = Date.now();
    const cached = this.jimakuFilesCache.get(entryId);
    if (cached && now - cached.fetchedAt < 15 * 60 * 1000) {
      return cached.files;
    }

    const url = `${JIMAKU_ORIGIN}/api/entries/${entryId}/files`;
    const res = await this.fetchWithRetry(
      url,
      {
        Authorization: key,
        'User-Agent': JIMAKU_UA,
        Accept: 'application/json',
      },
      fetchFn,
      false
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        this.msg(
          'Jimaku API Key không hợp lệ — vui lòng kiểm tra lại tại jimaku.cc/account.',
          'Invalid Jimaku API Key — please verify your key at jimaku.cc/account.'
        )
      );
    }
    if (res.status === 429) {
      throw new Error(
        this.msg(
          'Jimaku.cc đang giới hạn tần suất (HTTP 429). Vui lòng đợi vài giây rồi thử lại.',
          'Jimaku.cc rate limit reached (HTTP 429). Please wait a few seconds and retry.'
        )
      );
    }
    if (!res.ok) {
      throw new Error(
        this.msg(
          `Không tải được danh sách file từ Jimaku (HTTP ${res.status}).`,
          `Failed to load subtitle files from Jimaku (HTTP ${res.status}).`
        )
      );
    }
    const raw = (await res.json()) as Array<{
      name: string;
      url: string;
      size?: number;
      last_modified?: string;
    }>;
    if (!Array.isArray(raw)) return [];

    const rank = (e: KitsunekkoFileEntry) => {
      if (e.ext === 'ass' || e.ext === 'srt' || e.ext === 'vtt' || e.ext === 'ssa') return 1;
      if (e.ext === 'zip') return 2;
      return 3;
    };
    const files: KitsunekkoFileEntry[] = raw
      .map((item) => {
        const fullUrl = item.url.startsWith('http')
          ? item.url
          : `${JIMAKU_ORIGIN}${item.url.startsWith('/') ? '' : '/'}${item.url}`;
        const dateText = item.last_modified ? item.last_modified.slice(0, 10) : undefined;
        return {
          name: item.name,
          href: fullUrl,
          url: fullUrl,
          ext: normalizeExt(item.name),
          sizeText: formatByteSize(item.size),
          dateText,
          isDir: false,
        };
      })
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en', { numeric: true }));

    this.jimakuFilesCache.set(entryId, { fetchedAt: now, files });
    if (this.jimakuFilesCache.size > 80) {
      const oldest = this.jimakuFilesCache.keys().next().value;
      if (oldest !== undefined) this.jimakuFilesCache.delete(oldest);
    }
    return files;
  }

  async downloadFile(
    fileUrl: string,
    fileName: string,
    fetchFn: typeof fetch
  ): Promise<KitsunekkoDownloadResult> {
    const parsed = new URL(fileUrl);
    const host = parsed.hostname.toLowerCase();
    const isKitsunekko = host === 'kitsunekko.net' || host.endsWith('.kitsunekko.net');
    const isJimaku = host === 'jimaku.cc' || host.endsWith('.jimaku.cc');
    if (!isKitsunekko && !isJimaku) {
      throw new Error(
        this.msg(
          'Chỉ cho phép tải phụ đề từ tên miền kitsunekko.net hoặc jimaku.cc.',
          'Only subtitle downloads from kitsunekko.net or jimaku.cc are allowed.'
        )
      );
    }

    const ext = normalizeExt(fileName);
    if (ext === 'rar' || ext === '7z') {
      return {
        kind: 'unsupported-archive',
        fileName,
        ext,
        sourceUrl: fileUrl,
      };
    }

    const headers = isKitsunekko
      ? this.kitsuHeaders()
      : { 'User-Agent': JIMAKU_UA, Accept: '*/*' };
    const res = await this.fetchWithRetry(fileUrl, headers, fetchFn, isKitsunekko);
    if (!res.ok) {
      if (res.status === 503) {
        throw new Error(
          this.msg(
            'Máy chủ phụ đề đang quá tải tạm thời (HTTP 503). Hãy bấm tải lại sau vài giây.',
            'Subtitle server is temporarily overloaded (HTTP 503). Please retry in a few seconds.'
          )
        );
      }
      throw new Error(
        this.msg(
          `Tải phụ đề thất bại (HTTP ${res.status}).`,
          `Subtitle download failed (HTTP ${res.status}).`
        )
      );
    }
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);

    if (ext === 'zip') {
      return this.inspectZipBuffer(buf, fileName, fileUrl);
    }

    const track = parseSubtitleBuffer(buf, fileName);
    if (track.cues.length === 0) {
      throw new Error(
        this.msg(
          `File "${fileName}" không có dòng phụ đề hợp lệ nào.`,
          `File "${fileName}" contains no valid subtitle lines.`
        )
      );
    }
    return {
      kind: 'track',
      track,
      sourceUrl: fileUrl,
    };
  }

  async inspectZipBuffer(
    buf: Buffer,
    fileName: string,
    sourceUrl = ''
  ): Promise<KitsunekkoDownloadResult> {
    const zip = await JSZip.loadAsync(buf);
    const entries: KitsunekkoZipEntryInfo[] = [];

    zip.forEach((relativePath, file) => {
      if (file.dir) return;
      if (relativePath.startsWith('__MACOSX/')) return;
      const base = path.posix.basename(relativePath);
      const ext = normalizeExt(base);
      if (ext === 'srt' || ext === 'ass' || ext === 'ssa' || ext === 'vtt') {
        entries.push({ entryPath: relativePath, name: base, ext });
      }
    });

    entries.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    if (entries.length === 0) {
      throw new Error(
        this.msg(
          `Gói ZIP "${fileName}" không chứa file phụ đề .srt/.ass/.vtt nào.`,
          `ZIP archive "${fileName}" contains no .srt/.ass/.vtt subtitle files.`
        )
      );
    }

    const zipCacheKey = `zip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.zipCache.set(zipCacheKey, { fileName, buffer: buf, ts: Date.now() });
    this.pruneZipCache();

    return {
      kind: 'zip',
      zipCacheKey,
      fileName,
      sourceUrl,
      entries,
    };
  }

  async extractZipSubtitle(zipCacheKey: string, entryPath: string): Promise<ParsedSubtitleTrack> {
    const cached = this.zipCache.get(zipCacheKey);
    if (!cached) {
      throw new Error(
        this.msg(
          'Gói ZIP tạm đã hết hạn, vui lòng mở lại gói phụ đề.',
          'Cached ZIP archive expired; please reopen the subtitle pack.'
        )
      );
    }
    const zip = await JSZip.loadAsync(cached.buffer);
    const entry = zip.file(entryPath);
    if (!entry) {
      throw new Error(
        this.msg(
          `Không tìm thấy file "${entryPath}" trong gói ZIP.`,
          `File "${entryPath}" not found in ZIP archive.`
        )
      );
    }
    const data = await entry.async('uint8array');
    const name = path.posix.basename(entryPath);
    const track = parseSubtitleBuffer(data, name);
    if (track.cues.length === 0) {
      throw new Error(
        this.msg(
          `File "${name}" không chứa dòng phụ đề hợp lệ.`,
          `File "${name}" contains no valid subtitle lines.`
        )
      );
    }
    return track;
  }
}
