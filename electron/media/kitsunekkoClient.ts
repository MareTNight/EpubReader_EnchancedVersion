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

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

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
  private zipCache = new Map<string, { fileName: string; buffer: Buffer; ts: number }>();

  constructor(userDataDir: string) {
    this.cacheFile = path.join(userDataDir, 'kitsunekko-index-cache.json');
  }

  private pruneZipCache(): void {
    if (this.zipCache.size <= 6) return;
    const entries = Array.from(this.zipCache.entries()).sort((a, b) => a[1].ts - b[1].ts);
    while (entries.length > 6) {
      const oldest = entries.shift();
      if (oldest) this.zipCache.delete(oldest[0]);
    }
  }

  async getIndex(
    fetchFn: typeof fetch,
    forceRefresh = false
  ): Promise<{ entries: KitsunekkoAnimeEntry[]; fromCache: boolean; fetchedAt: number }> {
    const now = Date.now();
    if (!forceRefresh && this.memIndex && now - this.memIndex.fetchedAt < CACHE_TTL_MS) {
      return { entries: this.memIndex.entries, fromCache: true, fetchedAt: this.memIndex.fetchedAt };
    }

    if (!forceRefresh && fs.existsSync(this.cacheFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')) as {
          fetchedAt: number;
          entries: KitsunekkoAnimeEntry[];
        };
        if (
          parsed &&
          Array.isArray(parsed.entries) &&
          parsed.entries.length > 0 &&
          now - (parsed.fetchedAt || 0) < CACHE_TTL_MS
        ) {
          this.memIndex = parsed;
          return { entries: parsed.entries, fromCache: true, fetchedAt: parsed.fetchedAt };
        }
      } catch {
        // ignore corrupt cache
      }
    }

    const res = await fetchFn(KITSUNEKKO_JP_INDEX_URL, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`Kitsunekko trả về HTTP ${res.status}`);
    }
    const html = await res.text();
    const entries = parseKitsunekkoIndexHtml(html);
    if (entries.length === 0) {
      throw new Error('Không phân tích được danh sách anime từ Kitsunekko.');
    }

    this.memIndex = { fetchedAt: now, entries };
    try {
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.memIndex), 'utf8');
    } catch {
      // non-fatal
    }
    return { entries, fromCache: false, fetchedAt: now };
  }

  async listFolder(dirParam: string, fetchFn: typeof fetch): Promise<KitsunekkoFileEntry[]> {
    const cleanDir = (dirParam || '').replace(/^\/+/, '');
    if (!cleanDir.startsWith('subtitles/')) {
      throw new Error('Invalid Kitsunekko directory path');
    }
    const url = `${KITSUNEKKO_ORIGIN}/dirlist.php?dir=${encodeURIComponent(cleanDir)}`;
    const res = await fetchFn(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`Kitsunekko folder HTTP ${res.status}`);
    }
    const html = await res.text();
    return parseKitsunekkoFolderHtml(html, cleanDir);
  }

  async downloadFile(
    fileUrl: string,
    fileName: string,
    fetchFn: typeof fetch
  ): Promise<KitsunekkoDownloadResult> {
    const parsed = new URL(fileUrl);
    if (parsed.hostname !== 'kitsunekko.net' && !parsed.hostname.endsWith('.kitsunekko.net')) {
      throw new Error('Chỉ cho phép tải phụ đề từ tên miền kitsunekko.net');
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

    const res = await fetchFn(fileUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) {
      throw new Error(`Tải phụ đề thất bại (HTTP ${res.status})`);
    }
    const arrBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrBuf);

    if (ext === 'zip') {
      return this.inspectZipBuffer(buf, fileName, fileUrl);
    }

    const track = parseSubtitleBuffer(buf, fileName);
    if (track.cues.length === 0) {
      throw new Error(`File "${fileName}" không có dòng phụ đề hợp lệ nào.`);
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
      throw new Error(`Gói ZIP "${fileName}" không chứa file phụ đề .srt/.ass/.vtt nào.`);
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
      throw new Error('Gói ZIP tạm đã hết hạn, vui lòng mở lại gói phụ đề.');
    }
    const zip = await JSZip.loadAsync(cached.buffer);
    const entry = zip.file(entryPath);
    if (!entry) {
      throw new Error(`Không tìm thấy file "${entryPath}" trong gói ZIP.`);
    }
    const data = await entry.async('uint8array');
    const name = path.posix.basename(entryPath);
    const track = parseSubtitleBuffer(data, name);
    if (track.cues.length === 0) {
      throw new Error(`File "${name}" không chứa dòng phụ đề hợp lệ.`);
    }
    return track;
  }
}
