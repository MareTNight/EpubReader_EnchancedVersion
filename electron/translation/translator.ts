import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import http from 'node:http';

export type TranslationProvider = 'google' | 'deepl' | 'openai';
export type TranslationTargetLang = 'vi' | 'en' | 'both';

export interface TranslationConfig {
  provider: TranslationProvider;
  targetLang?: TranslationTargetLang;
  apiKey?: string;
  customEndpoint?: string;
  customModel?: string;
}

export interface TranslatedParagraphResult {
  sourceText: string;
  translatedText: string;
  translatedVi?: string;
  translatedEn?: string;
  targetLang: TranslationTargetLang;
  provider: TranslationProvider;
  cached: boolean;
}

const HAS_JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
const POISONED_TRANSLATION_RE =
  /MYMEMORY WARNING|QUERY LENGTH LIMIT|PLEASE SELECT TWO DISTINCT|INVALID TARGET LANGUAGE|302 Moved|google\.com\/sorry/i;

export function detectSourceLang(text: string): 'ja' | 'en' {
  return HAS_JP_RE.test(text) ? 'ja' : 'en';
}

export function isValidTranslatedText(text: string): boolean {
  const clean = (text || '').trim();
  if (!clean) return false;
  if (POISONED_TRANSLATION_RE.test(clean)) return false;
  return true;
}

function hashKey(provider: string, lang: 'vi' | 'en', text: string): string {
  return crypto.createHash('sha256').update(`${provider}:${lang}:${text}`).digest('hex').slice(0, 24);
}

function httpRequestText(
  urlStr: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.request(
      parsed,
      {
        method: options.method || 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          ...(options.headers || {}),
        },
        timeout: options.timeoutMs ?? 14_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Translation request timed out'));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function httpRequestJson(
  urlStr: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<unknown> {
  const { statusCode, body: raw } = await httpRequestText(urlStr, options);
  if (statusCode >= 300) {
    if (raw.includes('google.com/sorry') || statusCode === 429 || statusCode === 302) {
      throw new Error('GOOGLE_RATE_LIMIT: Google Translate rate-limited this IP; switching to backup server.');
    }
    throw new Error(`HTTP ${statusCode}: ${raw.slice(0, 180)}`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    if (raw.includes('google.com/sorry') || raw.includes('302 Moved')) {
      throw new Error('GOOGLE_RATE_LIMIT: Google Translate temporarily rate-limited this IP.');
    }
    throw new Error(`Invalid JSON response: ${raw.slice(0, 140)}`);
  }
}

function splitLongParagraph(text: string, maxChars = 1600): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let cur = '';
  const sentences = text.split(/(?<=[。！？!?\.])\s*/);
  for (const s of sentences) {
    if (cur.length + s.length > maxChars && cur.length > 0) {
      chunks.push(cur);
      cur = s;
    } else {
      cur += s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

// Tier 1: Google Translate gtx endpoint (sl=auto supports JA->VI, JA->EN, AND EN->VI!)
async function translateGoogleGtx(text: string, lang: 'vi' | 'en'): Promise<string> {
  const chunks = splitLongParagraph(text, 1500);
  const translatedChunks: string[] = [];
  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${lang}&dt=t&q=${encodeURIComponent(
      chunk
    )}`;
    const json = (await httpRequestJson(url)) as unknown[];
    if (Array.isArray(json) && Array.isArray(json[0])) {
      const joined = (json[0] as unknown[])
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('');
      translatedChunks.push(joined);
    } else {
      throw new Error('Unexpected Google gtx response format');
    }
  }
  const out = translatedChunks.join(' ').trim();
  if (!isValidTranslatedText(out)) throw new Error('Invalid Google gtx translation');
  return out;
}

// Tier 2: Google clients5 dict-chrome-ex endpoint (separate quota pool from gtx!)
async function translateGoogleClients5(text: string, lang: 'vi' | 'en'): Promise<string> {
  const chunks = splitLongParagraph(text, 1400);
  const translatedChunks: string[] = [];
  for (const chunk of chunks) {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${lang}&q=${encodeURIComponent(
      chunk
    )}`;
    const json = await httpRequestJson(url);
    let piece = '';
    if (Array.isArray(json)) {
      if (typeof json[0] === 'string') {
        piece = json[0];
      } else if (Array.isArray(json[0]) && typeof json[0][0] === 'string') {
        piece = json[0][0];
      }
    }
    if (!piece) throw new Error('Unexpected clients5 response format');
    translatedChunks.push(piece);
  }
  const out = translatedChunks.join(' ').trim();
  if (!isValidTranslatedText(out)) throw new Error('Invalid clients5 translation');
  return out;
}

// Tier 3: Microsoft Edge / Bing Neural Translator (free official browser endpoint, high JA/EN->VI quality!)
let cachedEdgeToken = '';
let cachedEdgeTokenExp = 0;

async function getEdgeTranslatorToken(): Promise<string> {
  if (cachedEdgeToken && Date.now() < cachedEdgeTokenExp) {
    return cachedEdgeToken;
  }
  const { statusCode, body } = await httpRequestText('https://edge.microsoft.com/translate/auth', {
    timeoutMs: 8000,
  });
  const token = body.trim();
  if (statusCode >= 300 || !token || token.length < 20) {
    throw new Error(`Edge translate auth failed (${statusCode})`);
  }
  cachedEdgeToken = token;
  cachedEdgeTokenExp = Date.now() + 7 * 60 * 1000; // Refresh every 7 min
  return token;
}

async function translateMicrosoftEdge(text: string, lang: 'vi' | 'en'): Promise<string> {
  const token = await getEdgeTranslatorToken();
  const chunks = splitLongParagraph(text, 1400);
  const body = JSON.stringify(chunks.map((c) => ({ Text: c })));
  const srcLang = detectSourceLang(text);
  const url = `https://api-edge.cognitive.microsofttranslator.com/translate?from=${srcLang}&to=${lang}&api-version=3.0&includeSentenceLength=false`;
  const json = (await httpRequestJson(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body,
    timeoutMs: 14_000,
  })) as Array<{ translations?: Array<{ text?: string }> }>;
  if (!Array.isArray(json) || json.length === 0) {
    throw new Error('Empty Edge translator response');
  }
  const out = json
    .map((item) => item?.translations?.[0]?.text || '')
    .join(' ')
    .trim();
  if (!isValidTranslatedText(out)) throw new Error('Invalid Edge translation');
  return out;
}

// Tier 4: MyMemory fallback (strictly validated against quota warning strings)
async function translateMyMemoryFallback(text: string, lang: 'vi' | 'en'): Promise<string> {
  const srcLang = detectSourceLang(text);
  if (srcLang === lang) return text.trim();
  const chunks = splitLongParagraph(text, 460);
  const out: string[] = [];
  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${srcLang}|${lang}`;
    const json = (await httpRequestJson(url)) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const piece = json?.responseData?.translatedText || '';
    if (json?.responseStatus && json.responseStatus >= 400) {
      throw new Error(`MyMemory HTTP ${json.responseStatus}`);
    }
    if (!isValidTranslatedText(piece)) {
      throw new Error('MyMemory returned warning or empty text');
    }
    out.push(piece);
  }
  const joined = out.join(' ').trim();
  if (!isValidTranslatedText(joined)) throw new Error('Invalid MyMemory translation');
  return joined;
}

/**
 * Resilient 4-tier free translation cascade:
 * Google gtx -> Google clients5 -> Microsoft Edge Neural -> MyMemory.
 */
async function translateFreeCascade(text: string, lang: 'vi' | 'en'): Promise<string> {
  const srcLang = detectSourceLang(text);
  // Skip redundant EN->EN network call
  if (srcLang === 'en' && lang === 'en') return text.trim();

  const tiers: Array<() => Promise<string>> = [
    () => translateGoogleGtx(text, lang),
    () => translateGoogleClients5(text, lang),
    () => translateMicrosoftEdge(text, lang),
    () => translateMyMemoryFallback(text, lang),
  ];

  let lastErr: unknown = null;
  for (const fn of tiers) {
    try {
      const result = await fn();
      if (isValidTranslatedText(result)) return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(
        lang === 'vi'
          ? 'Không thể kết nối dịch tự động. Hãy kiểm tra mạng hoặc cấu hình DeepL/OpenAI trong Cài đặt.'
          : 'Could not reach the translation service. Check your internet connection or configure DeepL/OpenAI in Settings.'
      );
}

async function translateDeepL(text: string, apiKey: string, lang: 'vi' | 'en'): Promise<string> {
  if (lang === 'vi') {
    return translateFreeCascade(text, 'vi');
  }
  if (!apiKey) throw new Error('DeepL API key is not configured in Settings');
  const isFree = apiKey.endsWith(':fx');
  const endpoint = isFree
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';
  const body = JSON.stringify({
    text: [text],
    source_lang: detectSourceLang(text).toUpperCase(),
    target_lang: 'EN',
  });
  const json = (await httpRequestJson(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `DeepL-Auth-Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body,
  })) as { translations?: Array<{ text: string }> };
  const translated = json.translations?.[0]?.text;
  if (!translated || !isValidTranslatedText(translated)) {
    throw new Error('Empty DeepL translation response');
  }
  return translated.trim();
}

async function translateOpenAICompat(
  text: string,
  lang: 'vi' | 'en',
  apiKey: string,
  endpoint = 'https://api.openai.com/v1/chat/completions',
  model = 'gpt-4o-mini'
): Promise<string> {
  const systemPrompt =
    lang === 'vi'
      ? 'Bạn là dịch giả văn học Nhật–Việt xuất sắc. Hãy dịch đoạn văn sau sang tiếng Việt tự nhiên, sát sắc thái nguyên tác. Chỉ xuất ra bản dịch tiếng Việt, không giải thích thêm.'
      : 'You are a skilled literary Japanese-to-English translator. Translate the given passage naturally and accurately into English. Output only the English translation without extra commentary.';

  const body = JSON.stringify({
    model,
    temperature: 0.2,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text },
    ],
  });
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const json = (await httpRequestJson(endpoint, {
    method: 'POST',
    headers,
    body,
    timeoutMs: 30_000,
  })) as { choices?: Array<{ message?: { content?: string } }> };
  const translated = json.choices?.[0]?.message?.content;
  if (!translated || !isValidTranslatedText(translated)) {
    throw new Error('Empty LLM translation response');
  }
  return translated.trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class ParagraphTranslator {
  private readonly cachePath: string;
  private cache: Record<string, string> = {};

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.cachePath = path.join(userDataDir, 'translation-cache.json');
    this.loadCache();
  }

  private loadCache(): void {
    if (!fs.existsSync(this.cachePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        const cleanCache: Record<string, string> = {};
        let purged = false;
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'string' && isValidTranslatedText(v)) {
            cleanCache[k] = v;
          } else {
            purged = true;
          }
        }
        this.cache = cleanCache;
        if (purged) this.saveCache();
      }
    } catch {
      this.cache = {};
    }
  }

  private saveCache(): void {
    try {
      const keys = Object.keys(this.cache);
      if (keys.length > 8000) {
        for (const k of keys.slice(0, keys.length - 7000)) {
          delete this.cache[k];
        }
      }
      fs.writeFileSync(this.cachePath, JSON.stringify(this.cache), 'utf8');
    } catch {
      // ignore disk write error
    }
  }

  private async translateSingleLang(
    clean: string,
    lang: 'vi' | 'en',
    config: TranslationConfig
  ): Promise<{ text: string; cached: boolean }> {
    const key = hashKey(config.provider, lang, clean);
    if (this.cache[key] && isValidTranslatedText(this.cache[key])) {
      return { text: this.cache[key], cached: true };
    }

    let translatedText = '';
    if (config.provider === 'deepl') {
      translatedText = await translateDeepL(clean, config.apiKey || '', lang);
    } else if (config.provider === 'openai') {
      translatedText = await translateOpenAICompat(
        clean,
        lang,
        config.apiKey || '',
        config.customEndpoint || 'https://api.openai.com/v1/chat/completions',
        config.customModel || 'gpt-4o-mini'
      );
    } else {
      translatedText = await translateFreeCascade(clean, lang);
    }

    if (isValidTranslatedText(translatedText)) {
      this.cache[key] = translatedText;
      this.saveCache();
    }
    return { text: translatedText, cached: false };
  }

  async translateParagraph(
    text: string,
    config: TranslationConfig
  ): Promise<TranslatedParagraphResult> {
    const clean = text.trim();
    const targetLang: TranslationTargetLang = config.targetLang || 'vi';
    if (!clean) {
      return {
        sourceText: text,
        translatedText: '',
        targetLang,
        provider: config.provider,
        cached: true,
      };
    }

    if (targetLang === 'both') {
      const [viRes, enRes] = await Promise.all([
        this.translateSingleLang(clean, 'vi', config),
        this.translateSingleLang(clean, 'en', config),
      ]);
      return {
        sourceText: clean,
        translatedText: viRes.text,
        translatedVi: viRes.text,
        translatedEn: enRes.text,
        targetLang: 'both',
        provider: config.provider,
        cached: viRes.cached && enRes.cached,
      };
    }

    const res = await this.translateSingleLang(clean, targetLang, config);
    return {
      sourceText: clean,
      translatedText: res.text,
      ...(targetLang === 'vi' ? { translatedVi: res.text } : { translatedEn: res.text }),
      targetLang,
      provider: config.provider,
      cached: res.cached,
    };
  }

  private async translateBatchSingleLang(
    items: string[],
    lang: 'vi' | 'en',
    config: TranslationConfig
  ): Promise<Array<{ text: string; cached: boolean }>> {
    const out: Array<{ text: string; cached: boolean } | null> = new Array(items.length).fill(null);
    const missingIdxs: number[] = [];

    for (let i = 0; i < items.length; i++) {
      const clean = items[i].trim();
      if (!clean) {
        out[i] = { text: '', cached: true };
        continue;
      }
      const key = hashKey(config.provider, lang, clean);
      if (this.cache[key] && isValidTranslatedText(this.cache[key])) {
        out[i] = { text: this.cache[key], cached: true };
      } else {
        missingIdxs.push(i);
      }
    }

    if (missingIdxs.length === 0) {
      return out.map((x) => x || { text: '', cached: true });
    }

    // Batch free translation into 1 HTTP request per ~1300 chars (prevents IP rate-limit!)
    if (config.provider === 'google' && missingIdxs.length > 1) {
      let cursor = 0;
      let batchFailed = false;
      while (cursor < missingIdxs.length && !batchFailed) {
        const group: number[] = [];
        let charSum = 0;
        while (cursor < missingIdxs.length) {
          const idx = missingIdxs[cursor];
          const singleLine = items[idx].trim().replace(/\s*\n+\s*/g, ' ');
          if (group.length > 0 && charSum + singleLine.length + 1 > 1300) break;
          group.push(idx);
          charSum += singleLine.length + 1;
          cursor++;
        }

        const joined = group.map((idx) => items[idx].trim().replace(/\s*\n+\s*/g, ' ')).join('\n');
        try {
          const translatedJoined = await translateFreeCascade(joined, lang);
          const lines = translatedJoined
            .split(/\n+/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length === group.length) {
            for (let k = 0; k < group.length; k++) {
              const idx = group[k];
              const clean = items[idx].trim();
              const tr = lines[k];
              if (isValidTranslatedText(tr)) {
                this.cache[hashKey(config.provider, lang, clean)] = tr;
              }
              out[idx] = { text: tr, cached: false };
            }
            this.saveCache();
          } else {
            // Line split mismatch: resolve cleanly via cascade with gentle pacing
            for (const idx of group) {
              out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
              await sleep(110);
            }
          }
        } catch {
          batchFailed = true;
          for (const idx of group) {
            if (!out[idx]) {
              out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
              await sleep(140);
            }
          }
        }
      }
    }

    for (const idx of missingIdxs) {
      if (!out[idx]) {
        out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
        if (missingIdxs.length > 2) await sleep(110);
      }
    }

    return out.map((x) => x || { text: '', cached: true });
  }

  async translateMany(
    paragraphs: string[],
    config: TranslationConfig
  ): Promise<TranslatedParagraphResult[]> {
    const targetLang: TranslationTargetLang = config.targetLang || 'vi';
    if (paragraphs.length === 0) return [];

    if (targetLang === 'both') {
      const [viList, enList] = await Promise.all([
        this.translateBatchSingleLang(paragraphs, 'vi', config),
        this.translateBatchSingleLang(paragraphs, 'en', config),
      ]);
      return paragraphs.map((p, i) => ({
        sourceText: p.trim(),
        translatedText: viList[i].text,
        translatedVi: viList[i].text,
        translatedEn: enList[i].text,
        targetLang: 'both',
        provider: config.provider,
        cached: viList[i].cached && enList[i].cached,
      }));
    }

    const list = await this.translateBatchSingleLang(paragraphs, targetLang, config);
    return paragraphs.map((p, i) => ({
      sourceText: p.trim(),
      translatedText: list[i].text,
      ...(targetLang === 'vi' ? { translatedVi: list[i].text } : { translatedEn: list[i].text }),
      targetLang,
      provider: config.provider,
      cached: list[i].cached,
    }));
  }
}
