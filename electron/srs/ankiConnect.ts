/**
 * External Anki Desktop Bridge via AnkiConnect v6 (http://127.0.0.1:8765)
 *
 * Runs inside Electron Main Process (Node.js) -> ZERO CORS issues.
 * Supports:
 * - Separate Word Audio ({word_audio}) + Sentence Audio ({sentence_audio}) MP3 upload
 * - Real Kuromoji Ruby Furigana ({sentence_furigana}) & Anki bracket furigana ({sentence_anki_furigana})
 * - Core10k Editorial Dark Serif card design ("Ttsu Immersion Pro") matching user's exact Anki aesthetic
 * - Smart Auto-Map for Core10k, Lapis, JP Mining Note, Yomitan, and Basic 2-field models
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
  sentenceFuriganaHtml?: string;
  sentenceAnkiFurigana?: string;
  sentenceVi?: string;
  sentenceEn?: string;
  extraExamples?: Array<{ jp: string; en: string }>;
  bookTitle?: string;
  notes?: string;
  screenshotBase64?: string;
  customSentenceAudioBase64?: string;
  customSentenceAudioExt?: 'wav' | 'webm' | 'mp3';
  skipSentenceAudio?: boolean;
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
  wordAudioFile?: string;
  sentenceAudioFile?: string;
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

const TTSU_MODEL_FIELDS = [
  'Expression',
  'Reading',
  'Meaning',
  'FrontPrompt',
  'BackSentenceFurigana',
  'TranslationVi',
  'TranslationEn',
  'WordAudio',
  'SentenceAudio',
  'Pitch',
  'JLPT',
  'Kind',
  'BookSource',
  'Notes',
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
    .replace(/^[\s…⋯.・、，；「」『』]+/, '')
    .replace(/[\s…⋯.・、，；「」『』]+$/, '')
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
            reject(
              new Error(
                `Invalid AnkiConnect response: ${err instanceof Error ? err.message : raw.slice(0, 120)}`
              )
            );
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

export function guessAnkiFieldMap(fields: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  if (!fields || fields.length === 0) return map;

  if (fields.includes('Expression') && fields.includes('BackSentenceFurigana') && fields.includes('WordAudio')) {
    return {
      Expression: '{expression}',
      Reading: '{reading}',
      Meaning: '{meaning}',
      FrontPrompt: '{sentence_highlighted}',
      BackSentenceFurigana: '{sentence_furigana}',
      TranslationVi: '{translation_vi}',
      TranslationEn: '{translation_en}',
      WordAudio: '{word_audio}',
      SentenceAudio: '{sentence_audio}',
      Pitch: '{pitch}',
      JLPT: '{jlpt}',
      Kind: '{kind}',
      BookSource: '{book}',
      Notes: '{notes}',
    };
  }

  // Basic 2-field Anki Note Type -> render clean Core10k editorial card directly!
  if (fields.length === 2 && fields[0].toLowerCase() === 'front' && fields[1].toLowerCase() === 'back') {
    return {
      Front: '{basic_front}',
      Back: '{basic_back}',
    };
  }

  let assignedExpr = false;
  for (const field of fields) {
    const f = field.toLowerCase().replace(/[\s_-]+/g, '');
    if (
      f === 'expression' ||
      f === 'word' ||
      f === 'vocab' ||
      f === 'vocabulary' ||
      f === 'targetword' ||
      f === 'kanji' ||
      f === 'vocabkanji' ||
      f === 'front'
    ) {
      map[field] = '{expression}';
      assignedExpr = true;
    } else if (
      f === 'vocabfurigana' ||
      f === 'furigana' ||
      f === 'wordreading' ||
      f === 'reading' ||
      f === 'kana' ||
      f === 'hiragana' ||
      f === 'vocabkana'
    ) {
      map[field] = f.includes('furigana') ? '{furigana}' : '{reading}';
    } else if (f.includes('sentenceaudio') || f.includes('sentaudio') || f.includes('exampleaudio')) {
      map[field] = '{sentence_audio}';
    } else if (f.includes('wordaudio') || f.includes('vocabaudio') || f === 'audio' || f === 'sound' || f.includes('audioclip')) {
      map[field] = '{word_audio}';
    } else if (f.includes('sentfurigana') || f.includes('sentencefurigana') || f.includes('sentkana') || f === 'backsentencefurigana') {
      map[field] = '{sentence_furigana}';
    } else if (f.includes('senteng') || f.includes('sentencemeaning') || f.includes('sentenceeng') || f === 'translationen' || f === 'english') {
      map[field] = '{translation_en}';
    } else if (f.includes('translationvi') || f.includes('vietnamese')) {
      map[field] = '{translation_vi}';
    } else if (f.includes('translation')) {
      map[field] = '{translation_bilingual}';
    } else if (f === 'sentkanji' || f.includes('sentence') || f.includes('example') || f === 'context' || f === 'frontprompt') {
      map[field] = '{sentence_highlighted}';
    } else if (f === 'meaning' || f === 'glossary' || f === 'definition' || f === 'maindefinition' || f === 'vocabeng' || f === 'back' || f === 'englishmeaning') {
      map[field] = '{meaning}';
    } else if (f.includes('pitch') || f.includes('accent')) {
      map[field] = '{pitch}';
    } else if (f === 'jlpt' || f === 'level') {
      map[field] = '{jlpt}';
    } else if (f.includes('book') || f.includes('source') || f === 'miscinfo') {
      map[field] = '{book}';
    } else if (f === 'picture' || f === 'image' || f.includes('screenshot') || f === 'snapshot') {
      map[field] = '{screenshot}';
    } else if (f.includes('note') || f.includes('hint')) {
      map[field] = '{notes}';
    } else {
      map[field] = '';
    }
  }

  if (!assignedExpr && !map[fields[0]]) {
    map[fields[0]] = '{expression}';
  }
  return map;
}

export function formatCardFieldValue(
  template: string,
  card: AnkiCardPayload,
  wordAudioTag = '',
  sentenceAudioTag = '',
  screenshotHtml = ''
): string {
  if (!template) return '';
  const expr = card.expression || '';
  const reading = card.reading || '';
  const sentence = card.sentenceJp || '';
  const safeSentence = escapeHtml(sentence);
  const safeExpr = escapeHtml(expr);

  // Core10k warm amber-orange target highlight (#b86b2b)
  let highlighted = safeSentence;
  let cloze = safeSentence;
  if (sentence && expr) {
    const idx = sentence.indexOf(expr);
    if (idx >= 0) {
      highlighted =
        escapeHtml(sentence.slice(0, idx)) +
        `<span class="ttsu-target" style="color:#b86b2b;">${safeExpr}</span>` +
        escapeHtml(sentence.slice(idx + expr.length));
      cloze =
        escapeHtml(sentence.slice(0, idx)) +
        `<span class="cloze-blank" style="color:#b86b2b;font-weight:700;">［　　　］</span>` +
        escapeHtml(sentence.slice(idx + expr.length));
    }
  }

  const sentenceFurigana = card.sentenceFuriganaHtml || highlighted;
  const sentenceAnkiFurigana = card.sentenceAnkiFurigana || sentence;
  const furigana = reading && reading !== expr ? `${expr}[${reading}]` : expr;
  const pitchHtml = buildPitchAccentHtml(reading || expr, card.pitch || []);
  const pitchNum = card.pitch && card.pitch.length > 0 ? `[${card.pitch.join(', ')}]` : '';
  const extraExamples = (card.extraExamples || [])
    .slice(0, 2)
    .map((ex) => `${escapeHtml(ex.jp)}${ex.en ? `<br><small>${escapeHtml(ex.en)}</small>` : ''}`)
    .join('<hr style="border:none;border-top:1px solid rgba(255,255,255,0.1);margin:6px 0;">');

  const bilingualParts: string[] = [];
  if (card.sentenceVi) bilingualParts.push(escapeHtml(card.sentenceVi));
  if (card.sentenceEn) bilingualParts.push(escapeHtml(card.sentenceEn));
  const bilingualText = bilingualParts.join('<br>');

  const combinedAudio = [wordAudioTag, sentenceAudioTag].filter(Boolean).join(' ');

  // Self-contained Core10k-style HTML for Anki's default 2-field Basic Note Type (clean, zero top badge)
  const encodedExpr = encodeURIComponent(expr);
  const basicFront = `<div style="text-align:left;max-width:760px;margin:0 auto;font-family:'Yu Mincho','Hiragino Mincho ProN','Noto Serif JP',serif;">
  <div style="font-size:34px;line-height:1.55;color:#f3f4f6;">${highlighted || `<span style="color:#b86b2b;">${safeExpr}</span>`}</div>
</div>`;

  const audioButtonsHtml = [
    wordAudioTag ? `<span class="ttsu-audio-word" title="Word Audio">${wordAudioTag}</span>` : '',
    sentenceAudioTag ? `<span class="ttsu-audio-sent" title="Sentence Audio">${sentenceAudioTag}</span>` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const basicBack = `<div style="text-align:left;max-width:760px;margin:0 auto;font-family:'Yu Mincho','Hiragino Mincho ProN','Noto Serif JP',serif;">
  ${sentenceFurigana ? `<div style="font-size:32px;line-height:1.7;color:#f3f4f6;margin-bottom:10px;">${sentenceFurigana}</div>` : ''}
  ${bilingualText ? `<details style="margin:6px 0 16px;"><summary style="cursor:pointer;color:#7a3d40;font-size:20px;list-style:none;">SentEng</summary><div style="margin-top:6px;font-size:17px;color:#cbd5e1;line-height:1.55;">${bilingualText}</div></details>` : ''}
  <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:26px;color:#f3f4f6;margin:14px 0 10px;">
    ${audioButtonsHtml}
    <span>${escapeHtml(reading)}</span>
    <span>【${safeExpr}】</span>
  </div>
  <div style="font-size:24px;color:#f3f4f6;line-height:1.5;margin-bottom:18px;">${escapeHtml(card.meaning || '')}</div>
  ${screenshotHtml ? `<div style="margin:10px 0 14px;">${screenshotHtml}</div>` : ''}
  <hr style="border:none;border-top:1px solid #525252;margin:14px 0 10px;">
  <div style="text-align:center;font-size:16px;color:#7a3d40;">
    <a href="https://jisho.org/search/${encodedExpr}" style="color:#7a3d40;text-decoration:none;">Jisho</a> ·
    <a href="https://www.google.com/search?tbm=isch&q=${encodedExpr}" style="color:#7a3d40;text-decoration:none;">Images</a> ·
    <a href="https://www.weblio.jp/content/${encodedExpr}" style="color:#7a3d40;text-decoration:none;">Weblio</a> ·
    <a href="https://www.wadoku.de/search/${encodedExpr}" style="color:#7a3d40;text-decoration:none;">Wadoku</a>
  </div>
</div>`;

  const tokens: Record<string, string> = {
    '{expression}': safeExpr,
    '{reading}': escapeHtml(reading),
    '{furigana}': escapeHtml(furigana),
    '{meaning}': escapeHtml(card.meaning || ''),
    '{sentence}': safeSentence,
    '{sentence_highlighted}': highlighted,
    '{sentence_furigana}': sentenceFurigana,
    '{sentence_anki_furigana}': sentenceAnkiFurigana,
    '{sentence_cloze}': cloze,
    '{translation_vi}': escapeHtml(card.sentenceVi || ''),
    '{translation_en}': escapeHtml(card.sentenceEn || ''),
    '{translation_bilingual}': bilingualText,
    '{word_audio}': wordAudioTag,
    '{sentence_audio}': sentenceAudioTag,
    '{audio}': combinedAudio,
    '{pitch_html}': pitchHtml,
    '{pitch}': escapeHtml(pitchNum),
    '{jlpt}': card.jlpt && card.jlpt !== 'other' ? card.jlpt : '',
    '{kind}': card.kind,
    '{extra_examples}': extraExamples,
    '{book}': escapeHtml(card.bookTitle || ''),
    '{screenshot}': screenshotHtml,
    '{notes}': [escapeHtml(card.notes || ''), screenshotHtml].filter(Boolean).join('<br>'),
    '{basic_front}': basicFront,
    '{basic_back}': basicBack,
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
 * Installs or updates our Core10k-inspired Editorial Dark Serif "Ttsu Immersion Pro" Note Type
 * directly inside external Anki via AnkiConnect (matching Screenshot 2 pixel-for-pixel!).
 */
export async function installTtsuNoteType(
  url: string,
  apiKey?: string
): Promise<{ created: boolean; updated?: boolean; modelName: string; fields: string[] }> {
  const models = await invokeAnkiConnect<string[]>(url, 'modelNames', {}, apiKey);

  const css = `
.card {
  font-family: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "MS PMincho", Georgia, serif;
  background: #2b2b2b;
  color: #f2f2f2;
  text-align: left;
  padding: 20px 28px;
  max-width: 820px;
  margin: 0 auto;
}
.ttsu-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 4px;
  background: #1a1a1a;
  color: #e5e5e5;
  font-family: "Segoe UI", system-ui, sans-serif;
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 10px;
}
.ttsu-front-sent {
  font-size: 36px;
  line-height: 1.55;
  color: #f4f4f4;
  margin-bottom: 14px;
}
.ttsu-target {
  color: #b86b2b;
  font-weight: 500;
}
hr.ttsu-hr {
  border: none;
  border-top: 1px solid #595959;
  margin: 16px 0;
}
.ttsu-furi-sent {
  font-size: 36px;
  line-height: 1.75;
  color: #f4f4f4;
  margin-bottom: 10px;
}
.ttsu-furi-sent ruby rt {
  font-size: 14px;
  color: #d4d4d4;
}
.ttsu-furi-sent .ttsu-target rt {
  color: #b86b2b;
}
details.ttsu-sent-eng {
  margin: 6px 0 18px;
}
details.ttsu-sent-eng summary {
  cursor: pointer;
  color: #7c3f42;
  font-size: 22px;
  list-style: none;
  user-select: none;
}
details.ttsu-sent-eng summary::-webkit-details-marker {
  display: none;
}
.ttsu-sent-trans {
  margin-top: 8px;
  font-size: 18px;
  line-height: 1.55;
  color: #d4d4d8;
}
.ttsu-word-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 28px;
  color: #f4f4f4;
  margin: 12px 0 10px;
}
.ttsu-word-row .replay-button svg {
  width: 28px;
  height: 28px;
}
.ttsu-meaning {
  font-size: 26px;
  line-height: 1.5;
  color: #f4f4f4;
  margin-bottom: 18px;
}
.ttsu-notes {
  font-size: 15px;
  color: #a1a1aa;
  margin-bottom: 12px;
}
.ttsu-links {
  text-align: center;
  font-size: 17px;
  color: #7c3f42;
  margin-top: 10px;
}
.ttsu-links a {
  color: #7c3f42;
  text-decoration: none;
  margin: 0 4px;
}
.ttsu-links a:hover {
  color: #b86b2b;
  text-decoration: underline;
}
`;

  const front = `
<div class="ttsu-front-sent">
  {{#FrontPrompt}}{{FrontPrompt}}{{/FrontPrompt}}
  {{^FrontPrompt}}<span class="ttsu-target">{{Expression}}</span>{{/FrontPrompt}}
</div>
`;

  const back = `
{{FrontSide}}
<hr class="ttsu-hr">
{{#BackSentenceFurigana}}
<div class="ttsu-furi-sent">{{BackSentenceFurigana}}</div>
{{/BackSentenceFurigana}}
{{#TranslationEn}}
<details class="ttsu-sent-eng">
  <summary>SentEng</summary>
  <div class="ttsu-sent-trans">
    {{#TranslationVi}}<div>🇻🇳 {{TranslationVi}}</div>{{/TranslationVi}}
    <div>🇬🇧 {{TranslationEn}}</div>
  </div>
</details>
{{/TranslationEn}}
{{^TranslationEn}}{{#TranslationVi}}
<details class="ttsu-sent-eng">
  <summary>SentVi</summary>
  <div class="ttsu-sent-trans">🇻🇳 {{TranslationVi}}</div>
</details>
{{/TranslationVi}}{{/TranslationEn}}

<div class="ttsu-word-row">
  {{#WordAudio}}<span title="Word Audio">{{WordAudio}}</span>{{/WordAudio}}
  {{#SentenceAudio}}<span title="Sentence Audio">{{SentenceAudio}}</span>{{/SentenceAudio}}
  <span>{{Reading}}</span>
  <span>【{{Expression}}】</span>
</div>

<div class="ttsu-meaning">{{Meaning}}</div>
{{#Notes}}<div class="ttsu-notes">{{Notes}}</div>{{/Notes}}

<hr class="ttsu-hr">
<div class="ttsu-links">
  <a href="https://jisho.org/search/{{Expression}}">Jisho</a>·<a href="https://www.google.com/search?tbm=isch&q={{Expression}}">Images</a>·<a href="https://www.weblio.jp/content/{{Expression}}">Weblio</a>·<a href="https://www.wadoku.de/search/{{Expression}}">Wadoku</a>
</div>
`;

  if (models.includes(TTSU_ANKI_MODEL_NAME)) {
    const existingFields = await invokeAnkiConnect<string[]>(
      url,
      'modelFieldNames',
      { modelName: TTSU_ANKI_MODEL_NAME },
      apiKey
    );
    // Ensure new Core10k fields exist on older installs
    for (const needed of ['BackSentenceFurigana', 'WordAudio', 'SentenceAudio', 'Pitch']) {
      if (!existingFields.includes(needed)) {
        try {
          await invokeAnkiConnect(
            url,
            'modelFieldAdd',
            { modelName: TTSU_ANKI_MODEL_NAME, fieldName: needed },
            apiKey
          );
          existingFields.push(needed);
        } catch {
          // ignore if AnkiConnect version doesn't support modelFieldAdd
        }
      }
    }
    try {
      await invokeAnkiConnect(
        url,
        'updateModelStyling',
        { model: { name: TTSU_ANKI_MODEL_NAME, css } },
        apiKey
      );
      await invokeAnkiConnect(
        url,
        'updateModelTemplates',
        {
          model: {
            name: TTSU_ANKI_MODEL_NAME,
            templates: { 'Immersion Card': { Front: front, Back: back } },
          },
        },
        apiKey
      );
    } catch {
      // ignore if template name differs
    }
    return { created: false, updated: true, modelName: TTSU_ANKI_MODEL_NAME, fields: existingFields };
  }

  await invokeAnkiConnect(
    url,
    'createModel',
    {
      modelName: TTSU_ANKI_MODEL_NAME,
      inOrderFields: TTSU_MODEL_FIELDS,
      css,
      cardTemplates: [{ Name: 'Immersion Card', Front: front, Back: back }],
    },
    apiKey
  );

  return { created: true, modelName: TTSU_ANKI_MODEL_NAME, fields: TTSU_MODEL_FIELDS };
}

async function synthesizeAndStoreAudio(
  text: string,
  prefix: 'w' | 's',
  reading: string | undefined,
  isSingleWord: boolean,
  config: AnkiConnectConfig,
  audioEngine: JapaneseAudioEngine,
  ttsConfig: TtsConfig
): Promise<{ tag: string; filename?: string }> {
  const clean = cleanSpeechText(text);
  if (!clean) return { tag: '' };
  try {
    const spoken = await audioEngine.speak(
      { text: clean, reading, isSingleWord },
      ttsConfig
    );
    const match = /^data:audio\/([^;]+);base64,(.+)$/.exec(spoken.dataUrl || '');
    if (!match) return { tag: '' };
    const ext = match[1].includes('wav') ? 'wav' : 'mp3';
    const b64 = match[2];
    const hash = crypto
      .createHash('sha1')
      .update(`${prefix}:${clean}:${reading || ''}`)
      .digest('hex')
      .slice(0, 14);
    const filename = `ttsu_${prefix}_${hash}.${ext}`;
    await invokeAnkiConnect(
      config.url,
      'storeMediaFile',
      { filename, data: b64 },
      config.apiKey,
      8000
    );
    return { tag: `[sound:${filename}]`, filename };
  } catch {
    return { tag: '' };
  }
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
      error: 'Deck or Note Type is not selected in AnkiConnect Settings.',
    };
  }

  try {
    await invokeAnkiConnect(config.url, 'createDeck', { deck: config.deckName }, config.apiKey);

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

    // Upgrade legacy 2-field Basic maps automatically to clean Core10k editorial layout
    if (
      Object.keys(fieldMap).length === 2 &&
      'Front' in fieldMap &&
      'Back' in fieldMap &&
      (fieldMap.Back.includes('{pitch_html}') || fieldMap.Front.includes('{expression}'))
    ) {
      fieldMap = { Front: '{basic_front}', Back: '{basic_back}' };
    }

    const mappedTemplates = Object.values(fieldMap).join(' ');
    const needsWordAudio =
      config.includeAudio &&
      (mappedTemplates.includes('{word_audio}') ||
        mappedTemplates.includes('{audio}') ||
        mappedTemplates.includes('{basic_back}'));
    const hasCustomSentenceAudio = Boolean(
      card.customSentenceAudioBase64 && card.customSentenceAudioBase64.trim().length > 0
    );
    const needsSentenceAudio =
      config.includeAudio &&
      !card.skipSentenceAudio &&
      (hasCustomSentenceAudio ||
        Boolean(card.sentenceJp && cleanSpeechText(card.sentenceJp) !== cleanSpeechText(card.expression))) &&
      (mappedTemplates.includes('{sentence_audio}') ||
        mappedTemplates.includes('{audio}') ||
        mappedTemplates.includes('{basic_back}'));

    let wordAudioTag = '';
    let wordAudioFile: string | undefined;
    let sentenceAudioTag = '';
    let sentenceAudioFile: string | undefined;

    const uploadCustomSentenceAudio = async (): Promise<{ tag: string; filename?: string }> => {
      if (!card.customSentenceAudioBase64) return { tag: '' };
      try {
        const cleanB64 = card.customSentenceAudioBase64
          .replace(/^data:audio\/[^;]+;base64,/, '')
          .trim();
        if (!cleanB64) return { tag: '' };
        const ext = card.customSentenceAudioExt || 'wav';
        const hash = crypto
          .createHash('sha1')
          .update(`clip:${card.expression}:${card.sentenceJp || ''}:${cleanB64.slice(0, 96)}`)
          .digest('hex')
          .slice(0, 14);
        const filename = `ttsu_clip_${hash}.${ext}`;
        await invokeAnkiConnect(
          config.url,
          'storeMediaFile',
          { filename, data: cleanB64 },
          config.apiKey,
          10000
        );
        return { tag: `[sound:${filename}]`, filename };
      } catch {
        return { tag: '' };
      }
    };

    const [wRes, sRes] = await Promise.all([
      needsWordAudio && audioEngine && ttsConfig
        ? synthesizeAndStoreAudio(
            card.expression,
            'w',
            card.reading,
            true,
            config,
            audioEngine,
            ttsConfig
          )
        : Promise.resolve({ tag: '', filename: undefined }),
      needsSentenceAudio
        ? hasCustomSentenceAudio
          ? uploadCustomSentenceAudio()
          : audioEngine && ttsConfig && card.sentenceJp
            ? synthesizeAndStoreAudio(
                card.sentenceJp,
                's',
                undefined,
                false,
                config,
                audioEngine,
                ttsConfig
              )
            : Promise.resolve({ tag: '', filename: undefined })
        : Promise.resolve({ tag: '', filename: undefined }),
    ]);
    wordAudioTag = wRes.tag;
    wordAudioFile = wRes.filename;
    sentenceAudioTag = sRes.tag;
    sentenceAudioFile = sRes.filename;

    let screenshotHtml = '';
    if (card.screenshotBase64) {
      try {
        const cleanB64 = card.screenshotBase64.replace(/^data:image\/[^;]+;base64,/, '');
        const sHash = crypto
          .createHash('sha1')
          .update(`${card.expression}:${Date.now()}:${cleanB64.slice(0, 64)}`)
          .digest('hex')
          .slice(0, 14);
        const imgName = `ttsu_vn_${sHash}.jpg`;
        await invokeAnkiConnect(
          config.url,
          'storeMediaFile',
          { filename: imgName, data: cleanB64 },
          config.apiKey,
          8000
        );
        screenshotHtml = `<img src="${imgName}" style="max-width:100%;max-height:240px;border-radius:8px;" />`;
      } catch {
        // non-fatal if screenshot upload fails
      }
    }

    const hasDedicatedScreenshotField = Object.values(fieldMap).some((v) =>
      v.includes('{screenshot}')
    );

    const fields: Record<string, string> = {};
    for (const [ankiField, tmpl] of Object.entries(fieldMap)) {
      const effectiveShot =
        hasDedicatedScreenshotField && tmpl.includes('{notes}') && !tmpl.includes('{screenshot}')
          ? ''
          : screenshotHtml;
      fields[ankiField] = formatCardFieldValue(
        tmpl,
        card,
        wordAudioTag,
        sentenceAudioTag,
        effectiveShot
      );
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

    if (!config.allowDuplicate) {
      const canAdd = await invokeAnkiConnect<boolean[]>(
        config.url,
        'canAddNotes',
        { notes: [note] },
        config.apiKey
      );
      if (Array.isArray(canAdd) && canAdd[0] === false) {
        return {
          status: 'duplicate',
          wordAudioFile,
          sentenceAudioFile,
          audioFile: wordAudioFile || sentenceAudioFile,
        };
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
      wordAudioFile,
      sentenceAudioFile,
      audioFile: wordAudioFile || sentenceAudioFile,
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
