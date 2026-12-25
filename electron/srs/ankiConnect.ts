/**
 * External Anki Desktop Bridge via AnkiConnect v6 (http://127.0.0.1:8765)
 *
 * Runs inside the Electron Main Process (Node.js), so requests to AnkiConnect
 * have ZERO browser CORS restrictions and work immediately with the user's
 * existing AnkiConnect config without touching webCorsOriginList.
 */

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import type { JapaneseAudioEngine, TtsConfig } from '../audio/ttsEngine';
import { buildPitchAccentHtml } from './apkgExporter';
import type { JlptLevel } from '../grammar/types';

export interface AnkiConnectConfig {
  enabled: boolean;
  url: string;
  apiKey?: string;
  deckName: string;
  modelName: string;
  fieldMap: Record<string, string>;
  tags: string;
  includeAudio: boolean;
  autoSyncOnMine: boolean;
  allowDuplicate: boolean;
}

export const DEFAULT_ANKI_CONNECT_CONFIG: AnkiConnectConfig = {
  enabled: false,
  url: 'http://127.0.0.1:8765',
  apiKey: '',
  deckName: '',
  modelName: '',
  fieldMap: {},
  tags: 'ttsu-reader',
  includeAudio: true,
  autoSyncOnMine: false,
  allowDuplicate: false,
};

export interface AnkiCardPayload {
  kind: 'vocab' | 'grammar';
  expression: string;
  reading?: string;
  jlpt?: JlptLevel;
  pitch?: number[];
  meaning: string;
  sentenceJp?: string;
  sentenceVi?: string;
  sentenceEn?: string;
  extraExamples?: Array<{ jp: string; en: string }>;
  bookTitle?: string;
  notes?: string;
  tags?: string[];
}

export interface AnkiConnectTestResult {
  connected: boolean;
  version?: number;
  error?: string;
}

export interface AnkiConnectMetaResult {
  connected: boolean;
  version?: number;
  decks: string[];
  models: string[];
  fields: string[];
  error?: string;
}

export interface AnkiPushResult {
  status: 'added' | 'duplicate' | 'error';
  noteId?: number;
  audioFile?: string;
  error?: string;
}

export interface AnkiBatchPushResult {
  added: number;
  duplicates: number;
  failed: number;
  errors: string[];
}

export const TTSU_ANKI_MODEL_NAME = 'Ttsu Immersion Pro';

export const ANKI_PLACEHOLDER_OPTIONS: Array<{ token: string; labelVi: string; labelEn: string }> = [
  { token: '', labelVi: '— Bỏ trống —', labelEn: '— Empty —' },
  { token: '{expression}', labelVi: 'Từ / Mẫu ngữ pháp ({expression})', labelEn: 'Expression ({expression})' },
  { token: '{reading}', labelVi: 'Cách đọc Kana ({reading})', labelEn: 'Reading Kana ({reading})' },
  { token: '{furigana}', labelVi: 'Furigana ({furigana})', labelEn: 'Furigana ({furigana})' },
  { token: '{meaning}', labelVi: 'Giải nghĩa ({meaning})', labelEn: 'Meaning ({meaning})' },
  {
    token: '{sentence_highlighted}',
    labelVi: 'Câu ví dụ tô đỏ từ ({sentence_highlighted})',
    labelEn: 'Highlighted Sentence ({sentence_highlighted})',
  },
  { token: '{sentence}', labelVi: 'Câu ví dụ gốc ({sentence})', labelEn: 'Plain Sentence ({sentence})' },
  { token: '{sentence_cloze}', labelVi: 'Câu điền khuyết ({sentence_cloze})', labelEn: 'Cloze Sentence ({sentence_cloze})' },
  {
    token: '{translation_bilingual}',
    labelVi: 'Bản dịch VI + EN ({translation_bilingual})',
    labelEn: 'VI + EN Translation ({translation_bilingual})',
  },
  { token: '{translation_vi}', labelVi: 'Bản dịch Tiếng Việt ({translation_vi})', labelEn: 'Vietnamese ({translation_vi})' },
  { token: '{translation_en}', labelVi: 'Bản dịch Tiếng Anh ({translation_en})', labelEn: 'English ({translation_en})' },
  { token: '{audio}', labelVi: 'Âm thanh MP3 ({audio})', labelEn: 'Audio MP3 ({audio})' },
  { token: '{pitch_html}', labelVi: 'Pitch Accent màu ({pitch_html})', labelEn: 'Pitch Accent HTML ({pitch_html})' },
  { token: '{pitch}', labelVi: 'Số Pitch Accent ({pitch})', labelEn: 'Pitch Number ({pitch})' },
  { token: '{jlpt}', labelVi: 'Cấp độ JLPT ({jlpt})', labelEn: 'JLPT Level ({jlpt})' },
  { token: '{extra_examples}', labelVi: 'Câu ví dụ Tatoeba ({extra_examples})', labelEn: 'Extra Examples ({extra_examples})' },
  { token: '{book}', labelVi: 'Tên sách EPUB ({book})', labelEn: 'Book Title ({book})' },
  { token: '{notes}', labelVi: 'Ghi chú ({notes})', labelEn: 'Notes ({notes})' },
];

function escapeHtml(raw: string): string {
  return (raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanSpeechText(text: string): string {
  return (text || '')
    .replace(/^[\s…⋯.・、，；]+/, '')
    .replace(/[\s…⋯.・、，；]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function invokeAnkiConnect<T = unknown>(
  urlStr: string,
  action: string,
  params: Record<string, unknown> = {},
  apiKey?: string,
  timeoutMs = 5500
): Promise<T> {
  const endpoint = (urlStr || 'http://127.0.0.1:8765').trim();
  const parsed = new URL(endpoint);
  const lib = parsed.protocol === 'https:' ? https : http;
  const payloadObj: Record<string, unknown> = {
    action,
    version: 6,
    params,
  };
  if (apiKey && apiKey.trim()) {
    payloadObj.key = apiKey.trim();
  }
  const body = JSON.stringify(payloadObj);

  return new Promise<T>((resolve, reject) => {
    const req = lib.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body, 'utf8'),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`AnkiConnect HTTP ${res.statusCode}: ${raw.slice(0, 160)}`));
            return;
          }
          try {
            const json = JSON.parse(raw) as { result: T; error: string | null };
            if (json.error) {
              reject(new Error(json.error));
            } else {
              resolve(json.result);
            }
          } catch (err) {
            reject(new Error(`Invalid AnkiConnect response: ${err instanceof Error ? err.message : raw.slice(0, 120)}`));
          }
        });
      }
    );

    req.on('error', (err) => {
      reject(
        new Error(
          `Cannot reach AnkiConnect at ${endpoint} (${err.message}). Make sure Anki Desktop is running with AnkiConnect enabled.`
        )
      );
    });
    req.on('timeout', () => {
      req.destroy(new Error(`AnkiConnect timed out after ${timeoutMs}ms`));
    });

    req.write(body);
    req.end();
  });
}

export async function testAnkiConnect(url: string, apiKey?: string): Promise<AnkiConnectTestResult> {
  try {
    const version = await invokeAnkiConnect<number>(url, 'version', {}, apiKey, 3500);
    return { connected: true, version };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getAnkiMetadata(
  url: string,
  apiKey?: string,
  selectedModelName?: string
): Promise<AnkiConnectMetaResult> {
  try {
    const [version, decks, models] = await Promise.all([
      invokeAnkiConnect<number>(url, 'version', {}, apiKey, 4000),
      invokeAnkiConnect<string[]>(url, 'deckNames', {}, apiKey, 4000),
      invokeAnkiConnect<string[]>(url, 'modelNames', {}, apiKey, 4000),
    ]);
    const targetModel =
      (selectedModelName && models.includes(selectedModelName) ? selectedModelName : models[0]) || '';
    const fields = targetModel
      ? await invokeAnkiConnect<string[]>(url, 'modelFieldNames', { modelName: targetModel }, apiKey, 4000)
      : [];
    return {
      connected: true,
      version,
      decks,
      models,
      fields,
    };
  } catch (err) {
    return {
      connected: false,
      decks: [],
      models: [],
      fields: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Intelligently maps arbitrary Anki Note Type field names (Core10k, Lapis, JP Mining Note,
 * Yomitan, Basic, or Ttsu Immersion Pro) to Ttsu placeholders.
 */
export function guessAnkiFieldMap(fields: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!fields || fields.length === 0) return map;

  // Exact match for Ttsu Immersion Pro
  if (fields.includes('Expression') && fields.includes('BackSentence') && fields.includes('PitchHtml')) {
    return {
      Expression: '{expression}',
      Reading: '{reading}',
      PitchHtml: '{pitch_html}',
      JLPT: '{jlpt}',
      Kind: '{kind}',
      Meaning: '{meaning}',
      FrontPrompt: '{sentence_highlighted}',
      BackSentence: '{sentence_highlighted}',
      TranslationVi: '{translation_vi}',
      TranslationEn: '{translation_en}',
      ExtraExamples: '{extra_examples}',
      Audio: '{audio}',
      BookSource: '{book}',
      Notes: '{notes}',
    };
  }

  // Basic 2-field Anki Note Type
  if (fields.length === 2 && fields[0].toLowerCase() === 'front' && fields[1].toLowerCase() === 'back') {
    return {
      Front: '{expression}<br><br>{sentence_highlighted}',
      Back: '{reading} {pitch_html}<br><b>{meaning}</b><br><br>{translation_bilingual}<br>{audio}',
    };
  }

  let assignedExpr = false;
  for (const field of fields) {
    const f = field.toLowerCase().replace(/[\s_-]+/g, '');
    if (f === 'expression' || f === 'word' || f === 'vocab' || f === 'vocabulary' || f === 'targetword' || f === 'kanji' || f === 'front') {
      map[field] = '{expression}';
      assignedExpr = true;
    } else if (f === 'furigana' || f === 'wordreading' || f === 'reading' || f === 'kana' || f === 'hiragana' || f === 'vocabkana') {
      map[field] = f.includes('furigana') ? '{furigana}' : '{reading}';
    } else if (f.includes('sentenceaudio') || f === 'audio' || f === 'sound' || f === 'wordaudio' || f.includes('audioclip')) {
      map[field] = '{audio}';
    } else if (f.includes('sentencemeaning') || f.includes('sentenceeng') || f === 'translationen' || f === 'english') {
      map[field] = '{translation_en}';
    } else if (f.includes('translationvi') || f.includes('vietnamese')) {
      map[field] = '{translation_vi}';
    } else if (f.includes('translation')) {
      map[field] = '{translation_bilingual}';
    } else if (f.includes('sentence') || f.includes('example') || f === 'context' || f === 'frontprompt') {
      map[field] = '{sentence_highlighted}';
    } else if (f === 'meaning' || f === 'glossary' || f === 'definition' || f === 'maindefinition' || f === 'back' || f === 'englishmeaning') {
      map[field] = '{meaning}';
    } else if (f.includes('pitch') || f.includes('accent')) {
      map[field] = f.includes('num') || f.includes('pos') ? '{pitch}' : '{pitch_html}';
    } else if (f === 'jlpt' || f === 'level') {
      map[field] = '{jlpt}';
    } else if (f.includes('book') || f.includes('source') || f === 'miscinfo') {
      map[field] = '{book}';
    } else if (f.includes('note') || f.includes('hint')) {
      map[field] = '{notes}';
    } else {
      map[field] = '';
    }
  }

  // Ensure the very first field (Anki sort/duplicate key!) is never blank
  if (!assignedExpr && !map[fields[0]]) {
    map[fields[0]] = '{expression}';
  }
  return map;
}

export function formatCardFieldValue(
  template: string,
  card: AnkiCardPayload,
  audioTag = ''
): string {
  if (!template) return '';
  const expr = card.expression || '';
  const reading = card.reading || '';
  const sentence = card.sentenceJp || '';
  const safeSentence = escapeHtml(sentence);
  const safeExpr = escapeHtml(expr);

  let highlighted = safeSentence;
  let cloze = safeSentence;
  if (sentence && expr) {
    const idx = sentence.indexOf(expr);
    if (idx >= 0) {
      highlighted =
        escapeHtml(sentence.slice(0, idx)) +
        `<span class="ttsu-hit" style="color:#ef6358;font-weight:700;">${safeExpr}</span>` +
        escapeHtml(sentence.slice(idx + expr.length));
      cloze =
        escapeHtml(sentence.slice(0, idx)) +
        `<span class="cloze-blank" style="color:#ef6358;font-weight:800;">［　　　］</span>` +
        escapeHtml(sentence.slice(idx + expr.length));
    }
  }

  const furigana = reading && reading !== expr ? `${expr}[${reading}]` : expr;
  const pitchHtml = buildPitchAccentHtml(reading || expr, card.pitch || []);
  const pitchNum = card.pitch && card.pitch.length > 0 ? `[${card.pitch.join(', ')}]` : '';
  const extraExamples = (card.extraExamples || [])
    .slice(0, 2)
    .map((ex) => `${escapeHtml(ex.jp)}${ex.en ? `<br><small>${escapeHtml(ex.en)}</small>` : ''}`)
    .join('<hr style="border:none;border-top:1px solid rgba(255,255,255,0.1);margin:6px 0;">');

  const bilingualParts: string[] = [];
  if (card.sentenceVi) bilingualParts.push(`🇻🇳 ${escapeHtml(card.sentenceVi)}`);
  if (card.sentenceEn) bilingualParts.push(`🇬🇧 ${escapeHtml(card.sentenceEn)}`);

  const tokens: Record<string, string> = {
    '{expression}': safeExpr,
    '{reading}': escapeHtml(reading),
    '{furigana}': escapeHtml(furigana),
    '{meaning}': escapeHtml(card.meaning || ''),
    '{sentence}': safeSentence,
    '{sentence_highlighted}': highlighted,
    '{sentence_cloze}': cloze,
    '{translation_vi}': escapeHtml(card.sentenceVi || ''),
    '{translation_en}': escapeHtml(card.sentenceEn || ''),
    '{translation_bilingual}': bilingualParts.join('<br>'),
    '{audio}': audioTag,
    '{pitch_html}': pitchHtml,
    '{pitch}': escapeHtml(pitchNum),
    '{jlpt}': card.jlpt && card.jlpt !== 'other' ? card.jlpt : '',
    '{kind}': card.kind,
    '{extra_examples}': extraExamples,
    '{book}': escapeHtml(card.bookTitle || ''),
    '{notes}': escapeHtml(card.notes || ''),
  };

  let out = template;
  for (const [k, v] of Object.entries(tokens)) {
    if (out.includes(k)) {
      out = out.split(k).join(v);
    }
  }
  return out;
}

/**
 * Installs our dark matte retention-optimized "Ttsu Immersion Pro" Note Type directly
 * into external Anki via AnkiConnect `createModel`.
 */
export async function installTtsuNoteType(
  url: string,
  apiKey?: string
): Promise<{ created: boolean; modelName: string; fields: string[] }> {
  const models = await invokeAnkiConnect<string[]>(url, 'modelNames', {}, apiKey);
  const fields = [
    'Expression',
    'Reading',
    'PitchHtml',
    'JLPT',
    'Kind',
    'Meaning',
    'FrontPrompt',
    'BackSentence',
    'TranslationVi',
    'TranslationEn',
    'ExtraExamples',
    'Audio',
    'BookSource',
    'Notes',
  ];

  if (models.includes(TTSU_ANKI_MODEL_NAME)) {
    const existingFields = await invokeAnkiConnect<string[]>(
      url,
      'modelFieldNames',
      { modelName: TTSU_ANKI_MODEL_NAME },
      apiKey
    );
    return { created: false, modelName: TTSU_ANKI_MODEL_NAME, fields: existingFields };
  }

  const css = `
.card {
  font-family: "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif;
  background: #1c1d22;
  color: #f1f5f9;
  text-align: center;
  padding: 20px;
}
.ttsu-card {
  max-width: 720px;
  margin: 0 auto;
  padding: 32px 28px;
  border-radius: 16px;
  background: #2e323c;
  box-shadow: 0 12px 32px rgba(0,0,0,0.4);
}
.ttsu-expr { font-size: 38px; font-weight: 800; color: #ffffff; margin-bottom: 14px; }
.ttsu-sent { font-size: 20px; line-height: 1.75; color: #e5e9f0; }
.ttsu-hit { color: #ef6358; font-weight: 800; }
.ttsu-meta { margin-top: 12px; font-size: 12px; color: #94a3b8; }
.ttsu-divider { border: none; border-top: 1px solid rgba(255,255,255,0.12); margin: 20px 0; }
.ttsu-back { text-align: left; }
.ttsu-reading { font-size: 17px; color: #cbd5e1; margin-bottom: 6px; }
.ttsu-meaning { font-size: 18px; font-weight: 700; color: #f8fafc; margin: 10px 0; }
.ttsu-trans { padding: 10px 14px; border-radius: 10px; background: rgba(15,18,24,0.55); border-left: 3px solid #ef6358; font-size: 15px; line-height: 1.6; }
.ttsu-notes { margin-top: 10px; font-size: 13px; color: #94a3b8; }
.pitch-box { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; padding: 2px 8px; border-radius: 6px; background: rgba(255,255,255,0.08); }
.pitch-heiban { color: #60a5fa; }
.pitch-atamadaka { color: #f87171; }
.pitch-nakadaka { color: #fbbf24; }
.pitch-odaka { color: #34d399; }
.mora.hi { border-top: 2px solid currentColor; }
.mora.drop { border-right: 2px solid currentColor; padding-right: 2px; }
`;

  const front = `
<div class="ttsu-card">
  <div class="ttsu-expr">{{Expression}}</div>
  {{#FrontPrompt}}<div class="ttsu-sent">{{FrontPrompt}}</div>{{/FrontPrompt}}
  <div class="ttsu-meta">{{#JLPT}}[{{JLPT}}] {{/JLPT}}{{#BookSource}}📖 {{BookSource}}{{/BookSource}}</div>
</div>
`;

  const back = `
<div class="ttsu-card">
  <div class="ttsu-expr">{{Expression}}</div>
  {{#FrontPrompt}}<div class="ttsu-sent">{{FrontPrompt}}</div>{{/FrontPrompt}}
  <hr class="ttsu-divider">
  <div class="ttsu-back">
    <div class="ttsu-reading">{{#Reading}}【{{Reading}}】{{/Reading}} {{PitchHtml}} {{Audio}}</div>
    <div class="ttsu-meaning">{{Meaning}}</div>
    {{#TranslationVi}}<div class="ttsu-trans">🇻🇳 {{TranslationVi}}{{#TranslationEn}}<br><span style="color:#94a3b8">🇬🇧 {{TranslationEn}}</span>{{/TranslationEn}}</div>{{/TranslationVi}}
    {{^TranslationVi}}{{#TranslationEn}}<div class="ttsu-trans">🇬🇧 {{TranslationEn}}</div>{{/TranslationEn}}{{/TranslationVi}}
    {{#Notes}}<div class="ttsu-notes">📝 {{Notes}}</div>{{/Notes}}
    {{#ExtraExamples}}<div class="ttsu-notes" style="margin-top:12px;">{{ExtraExamples}}</div>{{/ExtraExamples}}
  </div>
</div>
`;

  await invokeAnkiConnect(
    url,
    'createModel',
    {
      modelName: TTSU_ANKI_MODEL_NAME,
      inOrderFields: fields,
      css,
      cardTemplates: [{ Name: 'Immersion Card', Front: front, Back: back }],
    },
    apiKey
  );

  return { created: true, modelName: TTSU_ANKI_MODEL_NAME, fields };
}

export async function pushCardToAnki(
  card: AnkiCardPayload,
  config: AnkiConnectConfig,
  audioEngine?: JapaneseAudioEngine | null,
  ttsConfig?: TtsConfig
): Promise<AnkiPushResult> {
  if (!config.deckName || !config.modelName) {
    return {
      status: 'error',
      error: 'Chưa chọn Deck hoặc Note Type trong Cài đặt AnkiConnect.',
    };
  }

  try {
    // 1. Ensure target deck exists
    await invokeAnkiConnect(config.url, 'createDeck', { deck: config.deckName }, config.apiKey);

    // 2. Determine fields (auto-guess if fieldMap is empty)
    let fieldMap = config.fieldMap || {};
    if (Object.keys(fieldMap).length === 0) {
      const modelFields = await invokeAnkiConnect<string[]>(
        config.url,
        'modelFieldNames',
        { modelName: config.modelName },
        config.apiKey
      );
      fieldMap = guessAnkiFieldMap(modelFields);
    }

    // 3. Optionally synthesize/upload audio MP3 to Anki media collection
    let audioTag = '';
    let audioFileName: string | undefined;
    const usesAudio =
      config.includeAudio &&
      Object.values(fieldMap).some((tmpl) => tmpl && tmpl.includes('{audio}'));

    if (usesAudio && audioEngine && ttsConfig) {
      const speakSource = cleanSpeechText(card.sentenceJp || card.expression);
      if (speakSource) {
        try {
          const spoken = await audioEngine.speak(
            {
              text: speakSource,
              reading: card.reading,
              isSingleWord: !card.sentenceJp,
            },
            ttsConfig
          );
          const match = /^data:audio\/([^;]+);base64,(.+)$/.exec(spoken.dataUrl || '');
          if (match) {
            const ext = match[1].includes('wav') ? 'wav' : 'mp3';
            const b64 = match[2];
            const hash = crypto.createHash('sha1').update(speakSource).digest('hex').slice(0, 14);
            audioFileName = `ttsu_${hash}.${ext}`;
            await invokeAnkiConnect(
              config.url,
              'storeMediaFile',
              { filename: audioFileName, data: b64 },
              config.apiKey,
              8000
            );
            audioTag = `[sound:${audioFileName}]`;
          }
        } catch {
          // Proceed gracefully even if audio synthesis fails offline
        }
      }
    }

    // 4. Build fields payload
    const fields: Record<string, string> = {};
    for (const [ankiField, tmpl] of Object.entries(fieldMap)) {
      fields[ankiField] = formatCardFieldValue(tmpl, card, audioTag);
    }

    const tags = Array.from(
      new Set(
        [
          ...(config.tags || 'ttsu-reader')
            .split(/[\s,]+/)
            .map((t) => t.trim())
            .filter(Boolean),
          ...(card.tags || []),
          `ttsu::${card.kind}`,
          card.jlpt && card.jlpt !== 'other' ? `jlpt::${card.jlpt}` : '',
        ].filter(Boolean)
      )
    );

    const note = {
      deckName: config.deckName,
      modelName: config.modelName,
      fields,
      options: {
        allowDuplicate: Boolean(config.allowDuplicate),
        duplicateScope: 'deck',
      },
      tags,
    };

    // 5. Fast duplicate pre-check so we return a friendly status
    if (!config.allowDuplicate) {
      const canAdd = await invokeAnkiConnect<boolean[]>(
        config.url,
        'canAddNotes',
        { notes: [note] },
        config.apiKey
      );
      if (Array.isArray(canAdd) && canAdd[0] === false) {
        return { status: 'duplicate', audioFile: audioFileName };
      }
    }

    const noteId = await invokeAnkiConnect<number>(
      config.url,
      'addNote',
      { note },
      config.apiKey
    );

    return {
      status: 'added',
      noteId,
      audioFile: audioFileName,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('duplicate')) {
      return { status: 'duplicate' };
    }
    return { status: 'error', error: msg };
  }
}

export async function pushCardsBatchToAnki(
  cards: AnkiCardPayload[],
  config: AnkiConnectConfig,
  audioEngine?: JapaneseAudioEngine | null,
  ttsConfig?: TtsConfig
): Promise<AnkiBatchPushResult> {
  const summary: AnkiBatchPushResult = {
    added: 0,
    duplicates: 0,
    failed: 0,
    errors: [],
  };
  for (const card of cards) {
    const res = await pushCardToAnki(card, config, audioEngine, ttsConfig);
    if (res.status === 'added') summary.added++;
    else if (res.status === 'duplicate') summary.duplicates++;
    else {
      summary.failed++;
      if (res.error && summary.errors.length < 5) summary.errors.push(`${card.expression}: ${res.error}`);
    }
  }
  return summary;
}

export async function openInAnkiBrowser(
  query: string,
  url: string,
  apiKey?: string
): Promise<boolean> {
  try {
    await invokeAnkiConnect(url, 'guiBrowse', { query }, apiKey, 4000);
    return true;
  } catch {
    return false;
  }
}
