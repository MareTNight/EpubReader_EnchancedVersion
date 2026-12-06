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
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${raw.slice(0, 240)}`));
            return;
          }
          try {
            resolve(JSON.parse(raw));
          } catch {
            reject(new Error(`Invalid JSON response: ${raw.slice(0, 200)}`));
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

  async translateMany(
    paragraphs: string[],
    config: TranslationConfig
  ): Promise<TranslatedParagraphResult[]> {
    const results: TranslatedParagraphResult[] = [];
    for (const p of paragraphs) {
      results.push(await this.translateParagraph(p, config));
    }
    return results;
  }
}
