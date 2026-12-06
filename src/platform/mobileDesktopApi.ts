import JSZip from 'jszip';
import type {
  AppSettings,
  BookMeta,
  DesktopApi,
  DictionaryInfo,
  StudyStatus,
  TranslatedParagraphResult,
  TranslationTargetLang,
  VocabDictionaryInfo,
} from '../types';
import { idbDelete, idbGet, idbSet } from './idbStore';
import { MobileSrsStore } from './mobileSrsStore';

const LIBRARY_KEY = 'library_books_v1';
const SETTINGS_KEY = 'app_settings_v1';
const STUDY_STATUS_KEY = 'grammar_statuses_v1';
const VOCAB_STATUS_KEY = 'vocab_statuses_v1';

const DEFAULT_MOBILE_SETTINGS: AppSettings = {
  language: 'vi',
  theme: 'sepia',
  writingMode: 'vertical',
  fontSize: 21,
  lineHeight: 1.85,
  fontFamily: '"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", serif',
  showFurigana: true,
  showHighlights: true,
  hideKnown: true,
  hideKnownVocab: false,
  showBasicParticles: false,
  shiftHoverLookup: true,
  sidebarWidth: 420,
  sidebarOpen: false,
  groupMode: 'grouped',
  translationProvider: 'google',
  translationTargetLang: 'vi',
  translationApiKey: '',
  translationEndpoint: 'https://api.openai.com/v1/chat/completions',
  translationModel: 'gpt-4o-mini',
  voicePreset: 'anime-female',
  voiceSpeed: 1.0,
  voicePitchShift: 0,
  voicevoxUrl: 'http://127.0.0.1:50021',
  voicevoxSpeaker: 8,
  autoPlaySrsAudio: true,
  customBgType: 'none',
  customBgUrl: '',
  customBgOpacity: 0.28,
  customBgBlur: 2,
  l2dEnabled: true,
  l2dMode: 'hibiki-l2d',
  l2dCustomUrl: '',
  l2dScale: 0.85,
  activeDeckId: 'default-immersion',
};

function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function pickLocalFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);

    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };

    input.onchange = () => finish(Array.from(input.files || []));
    input.oncancel = () => finish([]);
    window.addEventListener(
      'focus',
      () => {
        window.setTimeout(() => {
          if (!done && (!input.files || input.files.length === 0)) {
            finish([]);
          }
        }, 450);
      },
      { once: true }
    );
    input.click();
  });
}

function triggerFileDownload(fileName: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], fileName, { type: mime });

  // Prefer native Android Share Sheet when available for seamless export
  const nav = navigator as Navigator & {
    canShare?: (data: { files?: File[] }) => boolean;
    share?: (data: { title?: string; files?: File[] }) => Promise<void>;
  };
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    nav.share({ title: fileName, files: [file] }).catch(() => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function resolvePosixPath(baseDir: string, relHref: string): string {
  const cleanHref = decodeURIComponent(relHref.split('#')[0].split('?')[0]);
  const parts = (baseDir ? `${baseDir}/${cleanHref}` : cleanHref).split('/');
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return stack.join('/');
}

function guessMime(filePath: string): string {
  const l = filePath.toLowerCase();
  if (l.endsWith('.jpg') || l.endsWith('.jpeg')) return 'image/jpeg';
  if (l.endsWith('.png')) return 'image/png';
  if (l.endsWith('.webp')) return 'image/webp';
  if (l.endsWith('.svg')) return 'image/svg+xml';
  if (l.endsWith('.gif')) return 'image/gif';
  return 'image/png';
}

async function extractEpubMetaBrowser(buf: ArrayBuffer, fallbackFileName: string) {
  let title = fallbackFileName.replace(/\.epub$/i, '');
  let author = '';
  let coverDataUrl: string | null = null;
  let totalChapters = 1;

  try {
    const zip = await JSZip.loadAsync(buf);
    const containerEntry = zip.file('META-INF/container.xml');
    if (!containerEntry) return { title, author, coverDataUrl, totalChapters };
    const containerXml = await containerEntry.async('string');
    const opfMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
    if (!opfMatch) return { title, author, coverDataUrl, totalChapters };

    const opfPath = opfMatch[1];
    const opfEntry = zip.file(opfPath);
    if (!opfEntry) return { title, author, coverDataUrl, totalChapters };

    const opfXml = await opfEntry.async('string');
    const slashIdx = opfPath.lastIndexOf('/');
    const opfDir = slashIdx > 0 ? opfPath.slice(0, slashIdx) : '';

    const titleMatch = opfXml.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
    if (titleMatch?.[1]?.trim()) title = titleMatch[1].replace(/<[^>]+>/g, '').trim();

    const authorMatch = opfXml.match(/<dc:creator[^>]*>([\s\S]*?)<\/dc:creator>/i);
    if (authorMatch?.[1]?.trim()) author = authorMatch[1].replace(/<[^>]+>/g, '').trim();

    const itemrefs = opfXml.match(/<itemref\b[^>]*>/gi);
    if (itemrefs && itemrefs.length > 0) totalChapters = itemrefs.length;

    const manifestItems: Array<{ id: string; href: string; mediaType: string; properties: string }> = [];
    const itemRegex = /<item\b([^>]+)\/?>/gi;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(opfXml)) !== null) {
      const attrs = m[1];
      manifestItems.push({
        id: attrs.match(/\bid=["']([^"']+)["']/i)?.[1] || '',
        href: attrs.match(/\bhref=["']([^"']+)["']/i)?.[1] || '',
        mediaType: attrs.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] || '',
        properties: attrs.match(/\bproperties=["']([^"']+)["']/i)?.[1] || '',
      });
    }

    let coverItem = manifestItems.find((it) => /\bcover-image\b/i.test(it.properties));
    if (!coverItem) {
      const metaCoverId =
        opfXml.match(/<meta\b[^>]*name=["']cover["'][^>]*content=["']([^"']+)["']/i)?.[1] ||
        opfXml.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']cover["']/i)?.[1];
      if (metaCoverId) coverItem = manifestItems.find((it) => it.id === metaCoverId);
    }
    if (!coverItem) {
      coverItem = manifestItems.find(
        (it) => it.mediaType.startsWith('image/') && /cover/i.test(it.id + ' ' + it.href)
      );
    }

    if (coverItem?.href) {
      const coverZipPath = resolvePosixPath(opfDir, coverItem.href);
      const coverFile = zip.file(coverZipPath);
      if (coverFile) {
        const b64 = await coverFile.async('base64');
        coverDataUrl = `data:${coverItem.mediaType || guessMime(coverZipPath)};base64,${b64}`;
      }
    }
  } catch {
    // Fallback to filename
  }

  return { title, author, coverDataUrl, totalChapters };
}

interface CapHttpPlugin {
  request: (opts: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    data?: unknown;
    responseType?: 'json' | 'text' | 'blob' | 'arraybuffer';
  }) => Promise<{ status: number; data: unknown; headers?: Record<string, string> }>;
}

function getCapHttp(): CapHttpPlugin | null {
  const cap = (window as unknown as { Capacitor?: { Plugins?: { CapacitorHttp?: CapHttpPlugin } } })
    .Capacitor;
  return cap?.Plugins?.CapacitorHttp || null;
}

async function nativeGetJson(url: string, headers?: Record<string, string>): Promise<unknown> {
  const capHttp = getCapHttp();
  if (capHttp) {
    const res = await capHttp.request({ url, method: 'GET', headers, responseType: 'json' });
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const resp = await fetch(url, { headers });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function nativePostJson(
  url: string,
  body: unknown,
  headers?: Record<string, string>
): Promise<unknown> {
  const capHttp = getCapHttp();
  if (capHttp) {
    const res = await capHttp.request({
      url,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(headers || {}) },
      data: body,
      responseType: 'json',
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
    return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function nativeGetBase64Audio(
  url: string,
  mime: string,
  headers?: Record<string, string>
): Promise<string | null> {
  const capHttp = getCapHttp();
  if (capHttp) {
    const res = await capHttp.request({
      url,
      method: 'GET',
      headers,
      responseType: 'blob',
    });
    if (res.status >= 200 && res.status < 300 && typeof res.data === 'string' && res.data.length > 600) {
      return `data:${mime};base64,${res.data}`;
    }
    return null;
  }
  const resp = await fetch(url, { headers });
  if (!resp.ok) return null;
  const buf = await resp.arrayBuffer();
  if (buf.byteLength < 600) return null;
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `data:${mime};base64,${btoa(bin)}`;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export function createMobileDesktopApi(): DesktopApi {
  const srsStore = new MobileSrsStore();
  let worker: Worker | null = null;
  let reqId = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  function getWorker(): Worker {
    if (!worker) {
      worker = new Worker(new URL('./mobileGrammarWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const msg = e.data;
        const p = pending.get(msg.id);
        if (!p) return;
        pending.delete(msg.id);
        if (msg.ok) p.resolve(msg.result);
        else p.reject(new Error(msg.error || 'Worker error'));
      };
      worker.onerror = (err) => {
        for (const p of pending.values()) {
          p.reject(new Error(err.message || 'Grammar worker failed'));
        }
        pending.clear();
      };
      // Trigger warm initialization immediately
      const baseOrigin = window.location.origin;
      callWorker('init', { baseOrigin }).catch(console.error);
    }
    return worker;
  }

  function callWorker<T>(type: string, payload?: Record<string, unknown>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = ++reqId;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      getWorker().postMessage({ id, type, payload });
    });
  }

  // Kick off background worker initialization right away
  setTimeout(() => {
    try {
      getWorker();
    } catch {
      // ignore SSR/test environments without Worker
    }
  }, 50);

  async function loadBooks(): Promise<BookMeta[]> {
    const list = (await idbGet<BookMeta[]>('kv', LIBRARY_KEY)) || [];
    return [...list].sort((a, b) => b.lastReadAt - a.lastReadAt || b.addedAt - a.addedAt);
  }

  async function saveBooks(books: BookMeta[]): Promise<void> {
    await idbSet('kv', LIBRARY_KEY, books);
  }

  async function loadSettings(): Promise<AppSettings> {
    const stored = await idbGet<Partial<AppSettings>>('kv', SETTINGS_KEY);
    return { ...DEFAULT_MOBILE_SETTINGS, ...(stored || {}) };
  }

  async function translateSingleLang(
    text: string,
    lang: 'vi' | 'en',
    settings: AppSettings
  ): Promise<string> {
    const clean = text.trim();
    if (!clean) return '';

    const cacheKey = `${settings.translationProvider}:${lang}:${clean}`;
    const cached = await idbGet<string>('translations', cacheKey);
    if (cached) return cached;

    let translated = '';
    if (settings.translationProvider === 'deepl' && settings.translationApiKey) {
      const endpoint = settings.translationApiKey.endsWith(':fx')
        ? 'https://api-free.deepl.com/v2/translate'
        : 'https://api.deepl.com/v2/translate';
      const data = (await nativePostJson(
        endpoint,
        {
          text: [clean],
          source_lang: 'JA',
          target_lang: lang === 'vi' ? 'VI' : 'EN-US',
        },
        { Authorization: `DeepL-Auth-Key ${settings.translationApiKey}` }
      )) as { translations?: Array<{ text: string }> };
      translated = data.translations?.[0]?.text || '';
    } else if (settings.translationProvider === 'openai' && settings.translationEndpoint) {
      const targetName = lang === 'vi' ? 'natural Vietnamese' : 'natural English';
      const data = (await nativePostJson(
        settings.translationEndpoint,
        {
          model: settings.translationModel || 'gpt-4o-mini',
          temperature: 0.2,
          messages: [
            {
              role: 'system',
              content: `Translate Japanese novel prose into ${targetName}. Output ONLY the translation.`,
            },
            { role: 'user', content: clean },
          ],
        },
        settings.translationApiKey
          ? { Authorization: `Bearer ${settings.translationApiKey}` }
          : undefined
      )) as { choices?: Array<{ message?: { content?: string } }> };
      translated = data.choices?.[0]?.message?.content?.trim() || '';
    } else {
      // Google Translate free endpoint via CapacitorHttp (zero CORS on Android!)
      try {
        const tl = lang === 'vi' ? 'vi' : 'en';
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=${tl}&dt=t&q=${encodeURIComponent(clean)}`;
        const data = (await nativeGetJson(url)) as unknown[];
        if (Array.isArray(data) && Array.isArray(data[0])) {
          translated = (data[0] as unknown[])
            .map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : ''))
            .join('')
            .trim();
        }
      } catch {
        // Fallback to MyMemory
        const langPair = lang === 'vi' ? 'ja|vi' : 'ja|en';
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=${langPair}`;
        const data = (await nativeGetJson(url)) as { responseData?: { translatedText?: string } };
        translated = data.responseData?.translatedText || '';
      }
    }

    if (!translated) {
      throw new Error('Không thể dịch (hãy kiểm tra kết nối mạng).');
    }
    await idbSet('translations', cacheKey, translated);
    return translated;
  }

  async function translateParagraph(
    text: string,
    targetLang?: TranslationTargetLang
  ): Promise<TranslatedParagraphResult> {
    const settings = await loadSettings();
    const lang = targetLang || settings.translationTargetLang || 'vi';
    const clean = text.trim();
    if (!clean) {
      return {
        sourceText: '',
        translatedText: '',
        targetLang: lang,
        provider: settings.translationProvider,
        cached: true,
      };
    }

    if (lang === 'both') {
      const [viText, enText] = await Promise.all([
        translateSingleLang(clean, 'vi', settings),
        translateSingleLang(clean, 'en', settings),
      ]);
      return {
        sourceText: clean,
        translatedText: `${viText}\n${enText}`,
        translatedVi: viText,
        translatedEn: enText,
        targetLang: 'both',
        provider: settings.translationProvider,
        cached: false,
      };
    }

    const out = await translateSingleLang(clean, lang, settings);
    return {
      sourceText: clean,
      translatedText: out,
      translatedVi: lang === 'vi' ? out : undefined,
      translatedEn: lang === 'en' ? out : undefined,
      targetLang: lang,
      provider: settings.translationProvider,
      cached: false,
    };
  }

  const buildBackupJson = async (): Promise<string> => {
    const [srs, studyStatuses, vocabStatuses, books] = await Promise.all([
      srsStore.exportRawData(),
      idbGet<Record<string, StudyStatus>>('kv', STUDY_STATUS_KEY),
      idbGet<Record<string, StudyStatus>>('kv', VOCAB_STATUS_KEY),
      loadBooks(),
    ]);
    return JSON.stringify(
      {
        schema: 'ttsu-grammar-reader-backup-v1',
        exportedAt: Date.now(),
        sourcePlatform: 'android',
        srs,
        studyStatuses: studyStatuses || {},
        vocabStatuses: vocabStatuses || {},
        bookProgress: books.map((b) => ({
          title: b.title,
          fileName: b.fileName,
          chapterIndex: b.chapterIndex,
          pageInChapter: b.pageInChapter,
          totalChapters: b.totalChapters,
          progressPercent: b.progressPercent,
          lastReadAt: b.lastReadAt,
        })),
      },
      null,
      2
    );
  };

  return {
    getLibrary: () => loadBooks(),

    addBookFromPath: async () => {
      throw new Error('Direct file paths are not supported on Android; use file picker.');
    },

    addBookFromBuffer: async (fileName: string, buffer: ArrayBuffer) => {
      const id = makeId('book');
      await idbSet('blobs', `book:${id}`, buffer);
      const extracted = await extractEpubMetaBrowser(buffer, fileName);
      const now = Date.now();
      const meta: BookMeta = {
        id,
        title: extracted.title,
        author: extracted.author,
        coverDataUrl: extracted.coverDataUrl,
        fileName,
        addedAt: now,
        lastReadAt: now,
        chapterIndex: 0,
        pageInChapter: 0,
        totalChapters: extracted.totalChapters,
        progressPercent: 0,
      };
      const books = await loadBooks();
      books.unshift(meta);
      await saveBooks(books);
      return meta;
    },

    openEpubDialog: async () => {
      const files = await pickLocalFiles('.epub,application/epub+zip', true);
      const added: BookMeta[] = [];
      for (const f of files) {
        const buf = await f.arrayBuffer();
        const id = makeId('book');
        await idbSet('blobs', `book:${id}`, buf);
        const extracted = await extractEpubMetaBrowser(buf, f.name);
        const now = Date.now();
        added.push({
          id,
          title: extracted.title,
          author: extracted.author,
          coverDataUrl: extracted.coverDataUrl,
          fileName: f.name,
          addedAt: now,
          lastReadAt: now,
          chapterIndex: 0,
          pageInChapter: 0,
          totalChapters: extracted.totalChapters,
          progressPercent: 0,
        });
      }
      if (added.length > 0) {
        const books = await loadBooks();
        await saveBooks([...added, ...books]);
      }
      return added;
    },

    importSampleBook: async () => {
      const books = await loadBooks();
      const existing = books.find((b) => b.fileName === 'sample-japanese-story.epub');
      if (existing) return existing;
      const resp = await fetch('./samples/sample-japanese-story.epub');
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      const id = makeId('book');
      await idbSet('blobs', `book:${id}`, buf);
      const extracted = await extractEpubMetaBrowser(buf, 'sample-japanese-story.epub');
      const now = Date.now();
      const meta: BookMeta = {
        id,
        title: extracted.title,
        author: extracted.author,
        coverDataUrl: extracted.coverDataUrl,
        fileName: 'sample-japanese-story.epub',
        addedAt: now,
        lastReadAt: now,
        chapterIndex: 0,
        pageInChapter: 0,
        totalChapters: extracted.totalChapters,
        progressPercent: 0,
      };
      books.unshift(meta);
      await saveBooks(books);
      return meta;
    },

    deleteBook: async (bookId: string) => {
      const books = (await loadBooks()).filter((b) => b.id !== bookId);
      await saveBooks(books);
      await idbDelete('blobs', `book:${bookId}`);
    },

    readBookBuffer: async (bookId: string) => {
      const buf = await idbGet<ArrayBuffer>('blobs', `book:${bookId}`);
      if (!buf) throw new Error(`Book data not found in IndexedDB: ${bookId}`);
      return buf;
    },

    updateBookProgress: async (bookId, progress) => {
      const books = await loadBooks();
      const idx = books.findIndex((b) => b.id === bookId);
      if (idx === -1) return null;
      const updated: BookMeta = {
        ...books[idx],
        chapterIndex: progress.chapterIndex,
        pageInChapter: progress.pageInChapter,
        totalChapters: progress.totalChapters,
        progressPercent: Math.max(0, Math.min(100, Math.round(progress.progressPercent))),
        lastReadAt: Date.now(),
        ...(progress.title ? { title: progress.title } : {}),
        ...(progress.author !== undefined ? { author: progress.author } : {}),
        ...(progress.coverDataUrl !== undefined ? { coverDataUrl: progress.coverDataUrl } : {}),
      };
      books[idx] = updated;
      await saveBooks(books);
      return updated;
    },

    getSettings: () => loadSettings(),

    saveSettings: async (patch) => {
      const next = { ...(await loadSettings()), ...patch };
      await idbSet('kv', SETTINGS_KEY, next);
      return next;
    },

    getStudyStatuses: async () => (await idbGet<Record<string, StudyStatus>>('kv', STUDY_STATUS_KEY)) || {},

    setStudyStatus: async (grammarKey, status) => {
      const cur = (await idbGet<Record<string, StudyStatus>>('kv', STUDY_STATUS_KEY)) || {};
      if (status === 'none') delete cur[grammarKey];
      else cur[grammarKey] = status;
      await idbSet('kv', STUDY_STATUS_KEY, cur);
      return { ...cur };
    },

    getVocabStatuses: async () => (await idbGet<Record<string, StudyStatus>>('kv', VOCAB_STATUS_KEY)) || {},

    setVocabStatus: async (vocabId, status) => {
      const cur = (await idbGet<Record<string, StudyStatus>>('kv', VOCAB_STATUS_KEY)) || {};
      if (status === 'none') delete cur[vocabId];
      else cur[vocabId] = status;
      await idbSet('kv', VOCAB_STATUS_KEY, cur);
      return { ...cur };
    },

    getDictionaryInfo: () => callWorker<DictionaryInfo>('getInfo'),
    getVocabDictionaryInfo: () => callWorker<VocabDictionaryInfo>('getVocabInfo'),

    importDictionaryDialog: async () => {
      const files = await pickLocalFiles('.zip,application/zip', false);
      if (!files[0]) return null;
      const buf = await files[0].arrayBuffer();
      return callWorker<DictionaryInfo>('loadCustomDict', {
        fileName: files[0].name,
        buffer: buf,
      });
    },

    resetBundledDictionary: () => callWorker<DictionaryInfo>('resetBundledDict'),
    analyzePage: (sentences) => callWorker('analyzePage', { sentences }),
    analyzePageVocab: (sentences) => callWorker('analyzePageVocab', { sentences }),
    hoverLookup: (textSlice, contextSentence) =>
      callWorker('hoverLookup', { textSlice, contextSentence }),
    searchVocab: (query, limit) => callWorker('searchVocab', { query, limit }),
    getGrammarDetail: (grammarKey) => callWorker('getDetail', { key: grammarKey }),
    searchDictionary: (query, limit) => callWorker('search', { query, limit }),

    translateParagraph,
    translateMany: async (paragraphs, targetLang) => {
      const out: TranslatedParagraphResult[] = [];
      for (const p of paragraphs) {
        if (!p.trim()) continue;
        out.push(await translateParagraph(p, targetLang));
      }
      return out;
    },

    speakJapanese: async (req) => {
      const clean = req.text.trim();
      if (!clean) throw new Error('Empty speech text');
      const cacheKey = `ja:${clean}:${req.reading || ''}:${req.isSingleWord ? '1' : '0'}`;
      const cached = await idbGet<string>('audio', cacheKey);
      if (cached) {
        return { dataUrl: cached, provider: 'cache', cached: true };
      }

      // 1. Try JapanesePod101 native studio audio for single vocabulary words
      if (req.isSingleWord && clean.length <= 14) {
        const kana = req.reading || clean;
        const jpUrl = `https://assets.languagepod101.com/dictionary/japanese/audiomp3.php?kanji=${encodeURIComponent(clean)}&kana=${encodeURIComponent(kana)}`;
        try {
          const dataUrl = await nativeGetBase64Audio(jpUrl, 'audio/mpeg');
          // Reject JP101 "audio unavailable" placeholder (~52KB exact clip check skipped if valid speech)
          if (dataUrl && dataUrl.length < 68000) {
            await idbSet('audio', cacheKey, dataUrl);
            return { dataUrl, provider: 'japanesepod101', cached: false };
          }
        } catch {
          // continue to Google JA TTS
        }
      }

      // 2. Google Japanese Neural TTS via CapacitorHttp (zero CORS on Android!)
      const chunk = clean.slice(0, 190);
      const gUrl = `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q=${encodeURIComponent(chunk)}`;
      try {
        const dataUrl = await nativeGetBase64Audio(gUrl, 'audio/mpeg', {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://translate.google.com/',
        });
        if (dataUrl) {
          await idbSet('audio', cacheKey, dataUrl);
          return { dataUrl, provider: 'google-ja-tts', cached: false };
        }
      } catch {
        // Fall through so audioPlayer.ts seamlessly uses Android offline Web Speech ja-JP!
      }

      throw new Error('Offline: falling back to Android native SpeechSynthesis');
    },

    checkVoicevox: async () => ({ available: false, speakers: [] }),

    pickBackgroundDialog: async () => {
      const files = await pickLocalFiles('image/*,video/mp4,video/webm', false);
      const file = files[0];
      if (!file) return null;
      const isVideo = file.type.startsWith('video/');
      const url = await fileToDataUrl(file);
      return { url, type: isVideo ? 'video' : 'image' };
    },

    pickL2dZipDialog: async () => {
      throw new Error(
        'Trên Android, nhân vật Live2D Hibiki và Chibi đã tích hợp sẵn offline. Hãy chọn ảnh/GIF động hoặc dùng Hibiki!'
      );
    },

    pickL2dMediaDialog: async () => {
      const files = await pickLocalFiles('image/gif,image/webp,image/png,video/webm', false);
      const file = files[0];
      if (!file) return null;
      const url = await fileToDataUrl(file);
      return { url };
    },

    pickL2dHtmlFolderDialog: async () => null,

    srsGetDecks: () => srsStore.getDecks(),
    srsCreateDeck: (input) => srsStore.createDeck(input),
    srsUpdateDeck: (deckId, patch) => srsStore.updateDeck(deckId, patch),
    srsDeleteDeck: (deckId) => srsStore.deleteDeck(deckId),
    srsAddCard: (input) => srsStore.addCard(input),
    srsGetCards: (deckId) => srsStore.getCards(deckId),
    srsGetMinedKeys: () => srsStore.getMinedSourceKeys(),
    srsUpdateCard: (cardId, patch) => srsStore.updateCard(cardId, patch),
    srsDeleteCard: (cardId) => srsStore.deleteCard(cardId),
    srsDeleteCards: (cardIds) => srsStore.deleteCards(cardIds),
    srsMoveCards: (cardIds, targetDeckId) => srsStore.moveCards(cardIds, targetDeckId),
    srsSetSuspendedBulk: (cardIds, suspended) => srsStore.setSuspendedBulk(cardIds, suspended),
    srsGetDueQueue: (deckId, cramMode) => srsStore.getDueQueue(deckId, Boolean(cramMode)),
    srsSubmitReview: (cardId, rating, durationMs) => srsStore.submitReview(cardId, rating, durationMs),
    srsGetAnalytics: (deckId) => srsStore.getAnalytics(deckId),

    srsExportAnkiDialog: async (deckId) => {
      const tsv = await srsStore.exportAnkiTsv(deckId);
      const fileName = `ttsu-anki-deck-${new Date().toISOString().slice(0, 10)}.txt`;
      triggerFileDownload(fileName, tsv, 'text/tab-separated-values');
      return fileName;
    },

    exportBackupJson: buildBackupJson,

    exportBackupDialog: async () => {
      const json = await buildBackupJson();
      const fileName = `ttsu-backup-${new Date().toISOString().slice(0, 10)}.json`;
      triggerFileDownload(fileName, json, 'application/json');
      return fileName;
    },

    importBackupJson: async (rawJson: string) => {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid backup JSON file');
      }
      const srsSummary = await srsStore.importMergeData(parsed.srs || {});

      let mergedGrammar = 0;
      let mergedVocab = 0;
      if (parsed.studyStatuses && typeof parsed.studyStatuses === 'object') {
        const cur = (await idbGet<Record<string, StudyStatus>>('kv', STUDY_STATUS_KEY)) || {};
        for (const [k, v] of Object.entries(parsed.studyStatuses as Record<string, StudyStatus>)) {
          if (v && v !== 'none' && cur[k] !== v) {
            cur[k] = v;
            mergedGrammar++;
          }
        }
        if (mergedGrammar > 0) await idbSet('kv', STUDY_STATUS_KEY, cur);
      }

      if (parsed.vocabStatuses && typeof parsed.vocabStatuses === 'object') {
        const cur = (await idbGet<Record<string, StudyStatus>>('kv', VOCAB_STATUS_KEY)) || {};
        for (const [k, v] of Object.entries(parsed.vocabStatuses as Record<string, StudyStatus>)) {
          if (v && v !== 'none' && cur[k] !== v) {
            cur[k] = v;
            mergedVocab++;
          }
        }
        if (mergedVocab > 0) await idbSet('kv', VOCAB_STATUS_KEY, cur);
      }

      let updatedBooks = 0;
      if (Array.isArray(parsed.bookProgress)) {
        const books = await loadBooks();
        for (const item of parsed.bookProgress) {
          const target = books.find(
            (b) => b.fileName === item.fileName || (item.title && b.title === item.title)
          );
          if (target && (item.lastReadAt || 0) > (target.lastReadAt || 0)) {
            target.chapterIndex = item.chapterIndex;
            target.pageInChapter = item.pageInChapter;
            target.totalChapters = item.totalChapters || target.totalChapters;
            target.progressPercent = Math.max(0, Math.min(100, Math.round(item.progressPercent)));
            target.lastReadAt = item.lastReadAt;
            updatedBooks++;
          }
        }
        if (updatedBooks > 0) await saveBooks(books);
      }

      return {
        ...srsSummary,
        mergedGrammar,
        mergedVocab,
        updatedBooks,
      };
    },
  };
}
