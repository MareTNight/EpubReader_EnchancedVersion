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

function hashKey(provider: string, lang: 'vi' | 'en', text: string): string {
  return crypto.createHash('sha256').update(`${provider}:${lang}:${text}`).digest('hex').slice(0, 24);
}

function httpRequestJson(
  urlStr: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.request(
      parsed,
      {
        method: options.method || 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TtsuGrammarReader/1.0',
          ...(options.headers || {}),
        },
        timeout: options.timeoutMs ?? 15_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode && res.statusCode >= 300) {
            if (raw.includes('google.com/sorry') || res.statusCode === 429 || res.statusCode === 302) {
              reject(
                new Error(
                  'GOOGLE_RATE_LIMIT: Google Translate tạm thời giới hạn tốc độ theo IP. Hãy đợi vài phút hoặc chuyển sang DeepL/OpenAI trong Cài đặt.'
                )
              );
              return;
            }
            reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(raw));
          } catch {
            if (raw.includes('google.com/sorry') || raw.includes('302 Moved')) {
              reject(
                new Error(
                  'GOOGLE_RATE_LIMIT: Google Translate tạm thời giới hạn tốc độ theo IP. Hãy đợi vài phút hoặc chuyển sang DeepL/OpenAI trong Cài đặt.'
                )
              );
              return;
            }
            reject(new Error(`Invalid JSON response: ${raw.slice(0, 160)}`));
          }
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

function splitLongParagraph(text: string, maxChars = 1600): string[] {
  if (text.length <= maxChars) return [text];
  const chunks: string[] = [];
  let cur = '';
  const sentences = text.split(/(?<=[。！？!?])/);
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

async function translateGoogle(text: string, lang: 'vi' | 'en'): Promise<string> {
  const chunks = splitLongParagraph(text, 1600);
  const translatedChunks: string[] = [];
  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=${lang}&dt=t&q=${encodeURIComponent(
      chunk
    )}`;
    const json = (await httpRequestJson(url)) as unknown[];
    if (Array.isArray(json) && Array.isArray(json[0])) {
      const joined = (json[0] as unknown[])
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('');
      translatedChunks.push(joined);
    } else {
      throw new Error('Unexpected Google Translate response format');
    }
  }
  return translatedChunks.join(' ').trim();
}

async function translateMyMemoryFallback(text: string, lang: 'vi' | 'en'): Promise<string> {
  const chunks = splitLongParagraph(text, 480);
  const out: string[] = [];
  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=ja|${lang}`;
    const json = (await httpRequestJson(url)) as {
      responseData?: { translatedText?: string };
    };
    if (json?.responseData?.translatedText) {
      out.push(json.responseData.translatedText);
    }
  }
  return out.join(' ').trim();
}

async function translateDeepL(text: string, apiKey: string, lang: 'vi' | 'en'): Promise<string> {
  // DeepL does not support Vietnamese yet; cleanly route VI to Google Translate
  if (lang === 'vi') {
    return translateGoogle(text, 'vi');
  }
  if (!apiKey) throw new Error('DeepL API key is not configured in Settings');
  const isFree = apiKey.endsWith(':fx');
  const endpoint = isFree
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';
  const body = JSON.stringify({
    text: [text],
    source_lang: 'JA',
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
  if (!translated) throw new Error('Empty DeepL translation response');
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
      ? 'Bạn là dịch giả văn học Nhật–Việt xuất sắc. Hãy dịch đoạn văn tiếng Nhật sau sang tiếng Việt tự nhiên, sát sắc thái nguyên tác. Chỉ xuất ra bản dịch tiếng Việt, không giải thích thêm.'
      : 'You are a skilled literary Japanese-to-English translator. Translate the given Japanese passage naturally and accurately into English. Output only the English translation without extra commentary.';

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
  if (!translated) throw new Error('Empty LLM translation response');
  return translated.trim();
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
      if (parsed && typeof parsed === 'object') this.cache = parsed;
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
    if (this.cache[key]) {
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
      try {
        translatedText = await translateGoogle(clean, lang);
      } catch (primaryErr) {
        try {
          translatedText = await translateMyMemoryFallback(clean, lang);
        } catch {
          throw primaryErr;
        }
      }
    }

    this.cache[key] = translatedText;
    this.saveCache();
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
      if (this.cache[key]) {
        out[i] = { text: this.cache[key], cached: true };
      } else {
        missingIdxs.push(i);
      }
    }

    if (missingIdxs.length === 0) {
      return out.map((x) => x || { text: '', cached: true });
    }

    // Batch Google Translate calls into 1 HTTP request per ~1350 chars (reduces request count ~20x, preventing 302 rate-limit!)
    if (config.provider === 'google' && missingIdxs.length > 1) {
      let cursor = 0;
      let batchFailed = false;
      while (cursor < missingIdxs.length && !batchFailed) {
        const group: number[] = [];
        let charSum = 0;
        while (cursor < missingIdxs.length) {
          const idx = missingIdxs[cursor];
          const singleLine = items[idx].trim().replace(/\s*\n+\s*/g, ' ');
          if (group.length > 0 && charSum + singleLine.length + 1 > 1350) break;
          group.push(idx);
          charSum += singleLine.length + 1;
          cursor++;
        }

        const joined = group.map((idx) => items[idx].trim().replace(/\s*\n+\s*/g, ' ')).join('\n');
        try {
          const translatedJoined = await translateGoogle(joined, lang);
          const lines = translatedJoined.split(/\n+/).map((l) => l.trim()).filter(Boolean);
          if (lines.length === group.length) {
            for (let k = 0; k < group.length; k++) {
              const idx = group[k];
              const clean = items[idx].trim();
              const tr = lines[k];
              this.cache[hashKey(config.provider, lang, clean)] = tr;
              out[idx] = { text: tr, cached: false };
            }
            this.saveCache();
          } else {
            // Line split mismatch: fall back cleanly for this group
            for (const idx of group) {
              out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
            }
          }
        } catch {
          batchFailed = true;
          // Fall back to MyMemory / per-item error handling for remaining items
          for (const idx of group) {
            if (!out[idx]) {
              out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
            }
          }
        }
      }
    }

    // Resolve any remaining uncached items individually
    for (const idx of missingIdxs) {
      if (!out[idx]) {
        out[idx] = await this.translateSingleLang(items[idx].trim(), lang, config);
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
