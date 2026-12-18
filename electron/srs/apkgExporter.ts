/**
 * Native Anki Deck Package (.apkg) Exporter — Retention-Optimized Immersion Note Type
 *
 * Produces a 100% genuine `.apkg` archive (SQLite `collection.anki2` + `media` manifest +
 * embedded cached Japanese MP3 audio files) directly importable into Anki Desktop 2.1/24/25/26,
 * AnkiDroid, and AnkiMobile by double-clicking!
 *
 * Cognitive-science layout ("Ttsu Immersion Pro"):
 * - FRONT (Pure Active Recall, Zero Spoilers):
 *   Natural Japanese immersion sentence with target highlighted (Vocab) or Cloze-blanked (Grammar),
 *   minimal JLPT/Book cue — forces true retrieval without furigana/meaning crutches.
 * - BACK (Multisensory Dual-Coding):
 *   Auto-played Japanese audio + Expression & Reading + Color-coded Pitch Accent mora diagram
 *   (Heiban blue / Atamadaka red / Nakadaka orange / Odaka green) + Core Meaning + Full Sentence
 *   + Vietnamese & English translations + Collapsible Tatoeba transfer examples + Notes.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import initSqlJs from 'sql.js';
import type { SrsCard, SrsDeck } from './srsStore';

const FIELD_SEP = '\x1f';
const MODEL_ID = 1719202601234; // Deterministic Note Type ID for "Ttsu Immersion Pro"

const MODEL_FIELDS = [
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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, '').trim();
}

function fieldChecksum(text: string): number {
  const hash = crypto.createHash('sha1').update(stripHtml(text), 'utf8').digest('hex');
  return parseInt(hash.slice(0, 8), 16);
}

/** Splits Japanese kana string into morae (handles small ゃ/ゅ/ょ/ぁ/ぃ/ぅ/ぇ/ぉ) */
function splitMorae(reading: string): string[] {
  const small = new Set(['ゃ', 'ゅ', 'ょ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'ャ', 'ュ', 'ョ', 'ァ', 'ィ', 'ゥ', 'ェ', 'ォ']);
  const out: string[] = [];
  for (const ch of reading) {
    if (small.has(ch) && out.length > 0) {
      out[out.length - 1] += ch;
    } else {
      out.push(ch);
    }
  }
  return out;
}

/**
 * Generates color-coded Japanese Pitch Accent HTML (proven visual phonological cue):
 * - 0 = 平板 Heiban (Blue)
 * - 1 = 頭高 Atamadaka (Red)
 * - N = 尾高 Odaka (Green, drops on following particle)
 * - 2..N-1 = 中高 Nakadaka (Orange)
 */
export function buildPitchAccentHtml(reading: string, pitchList: number[]): string {
  if (!pitchList || pitchList.length === 0) return '';
  const downstep = pitchList[0];
  const morae = splitMorae(reading || '');
  const n = morae.length;

  let cls = 'pitch-heiban';
  let typeName = '平板 Heiban';
  if (downstep === 1) {
    cls = 'pitch-atamadaka';
    typeName = '頭高 Atamadaka';
  } else if (downstep > 1 && n > 0 && downstep >= n) {
    cls = 'pitch-odaka';
    typeName = '尾高 Odaka';
  } else if (downstep > 1) {
    cls = 'pitch-nakadaka';
    typeName = '中高 Nakadaka';
  }

  let moraHtml = '';
  if (n > 0) {
    moraHtml = morae
      .map((m, idx) => {
        const pos = idx + 1;
        const isHigh =
          downstep === 0
            ? pos >= 2
            : downstep === 1
              ? pos === 1
              : pos >= 2 && pos <= downstep;
        const hasDrop = downstep > 0 && pos === downstep;
        return `<span class="mora ${isHigh ? 'hi' : 'lo'} ${hasDrop ? 'drop' : ''}">${escapeHtml(m)}</span>`;
      })
      .join('');
    if (downstep === 0 || (downstep > 0 && downstep >= n)) {
      moraHtml += `<span class="mora-particle ${downstep === 0 ? 'hi' : 'lo'}">が</span>`;
    }
  }

  return `<span class="pitch-wrap ${cls}"><span class="pitch-num">[${pitchList.join(',')}] ${typeName}</span>${
    moraHtml ? `<span class="pitch-morae">${moraHtml}</span>` : ''
  }</span>`;
}

function buildSentenceHtml(sentence: string, target: string, cloze: boolean): string {
  if (!sentence) return '';
  const safeSentence = escapeHtml(sentence);
  if (!target) return safeSentence;
  const idx = sentence.indexOf(target);
  if (idx < 0) {
    return cloze ? `${safeSentence} <span class="cloze-blank">［　　　］</span>` : safeSentence;
  }
  const before = escapeHtml(sentence.slice(0, idx));
  const hit = escapeHtml(sentence.slice(idx, idx + target.length));
  const after = escapeHtml(sentence.slice(idx + target.length));
  if (cloze) {
    return `${before}<span class="cloze-blank">［　　　］</span>${after}`;
  }
  return `${before}<span class="target-hit">${hit}</span>${after}`;
}

const FRONT_TEMPLATE = `<div class="ttsu-card front-card">
  <div class="meta-top">
    {{#JLPT}}<span class="jlpt-pill jlpt-{{JLPT}}">{{JLPT}}</span>{{/JLPT}}
    <span class="kind-pill">{{Kind}}</span>
    {{#BookSource}}<span class="book-pill">📖 {{BookSource}}</span>{{/BookSource}}
  </div>

  <div class="front-prompt">{{FrontPrompt}}</div>

  <div class="front-cue">Recall reading, pitch & meaning before flipping</div>
</div>`;

const BACK_TEMPLATE = `<div class="ttsu-card back-card">
  <div class="meta-top">
    {{#JLPT}}<span class="jlpt-pill jlpt-{{JLPT}}">{{JLPT}}</span>{{/JLPT}}
    <span class="kind-pill">{{Kind}}</span>
    {{#BookSource}}<span class="book-pill">📖 {{BookSource}}</span>{{/BookSource}}
  </div>

  <div class="answer-hero">
    <div class="expr-row">
      <span class="expression">{{Expression}}</span>
      {{#Reading}}<span class="reading">【{{Reading}}】</span>{{/Reading}}
      {{#Audio}}<span class="audio-slot">{{Audio}}</span>{{/Audio}}
    </div>
    {{#PitchHtml}}<div class="pitch-row">{{PitchHtml}}</div>{{/PitchHtml}}
  </div>

  <div class="meaning-box">{{Meaning}}</div>

  {{#BackSentence}}
  <div class="sentence-box">
    <div class="sentence-jp">{{BackSentence}}</div>
    {{#TranslationVi}}<div class="trans-vi">🇻🇳 {{TranslationVi}}</div>{{/TranslationVi}}
    {{#TranslationEn}}<div class="trans-en">🇬🇧 {{TranslationEn}}</div>{{/TranslationEn}}
  </div>
  {{/BackSentence}}

  {{#Notes}}
  <div class="notes-box">📝 {{Notes}}</div>
  {{/Notes}}

  {{#ExtraExamples}}
  <details class="examples-box" open>
    <summary>Real Example Sentences (Tatoeba)</summary>
    <div class="examples-list">{{ExtraExamples}}</div>
  </details>
  {{/ExtraExamples}}
</div>`;

const CARD_CSS = `.card {
  font-family: "Hiragino Sans", "Yu Gothic UI", "Meiryo", "Noto Sans JP", system-ui, sans-serif;
  font-size: 18px;
  line-height: 1.7;
  color: #1e293b;
  background-color: #f8f5ee;
  text-align: left;
  padding: 18px 14px;
  margin: 0;
}
.nightMode.card, .night_mode .card {
  color: #e6edf3;
  background-color: #16191d;
}
.ttsu-card {
  max-width: 680px;
  margin: 0 auto;
  background: #ffffff;
  border: 1px solid #e2ddd2;
  border-radius: 16px;
  padding: 22px 24px;
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.08);
}
.nightMode .ttsu-card, .night_mode .ttsu-card {
  background: #1d2228;
  border-color: #2f3640;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
}
.meta-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  font-size: 12px;
}
.jlpt-pill, .kind-pill, .book-pill {
  padding: 2px 9px;
  border-radius: 999px;
  font-weight: 700;
}
.jlpt-N1 { background: rgba(220,38,38,.15); color: #dc2626; }
.jlpt-N2 { background: rgba(234,88,12,.15); color: #ea580c; }
.jlpt-N3 { background: rgba(202,138,4,.17); color: #b45309; }
.jlpt-N4 { background: rgba(22,163,74,.15); color: #15803d; }
.jlpt-N5 { background: rgba(37,99,235,.15); color: #2563eb; }
.jlpt-other { background: rgba(100,116,139,.15); color: #64748b; }
.kind-pill { background: rgba(15,118,110,.12); color: #0f766e; text-transform: uppercase; letter-spacing: .04em; }
.nightMode .kind-pill { color: #2dd4bf; background: rgba(45,212,191,.14); }
.book-pill { color: #64748b; font-weight: 500; margin-left: auto; }
.nightMode .book-pill { color: #9da7b3; }

.front-prompt {
  font-family: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif;
  font-size: 26px;
  line-height: 1.85;
  text-align: center;
  padding: 24px 10px;
}
.front-cue {
  text-align: center;
  font-size: 12px;
  color: #94a3b8;
  margin-top: 8px;
}
.target-hit {
  color: #0f766e;
  font-weight: 700;
  border-bottom: 2.5px solid rgba(15,118,110,.55);
  padding: 0 2px;
}
.nightMode .target-hit { color: #2dd4bf; border-bottom-color: rgba(45,212,191,.6); }
.cloze-blank {
  display: inline-block;
  padding: 0 10px;
  border-radius: 8px;
  background: rgba(15,118,110,.16);
  color: #0f766e;
  font-weight: 700;
}
.nightMode .cloze-blank { background: rgba(45,212,191,.18); color: #2dd4bf; }

.answer-hero {
  text-align: center;
  padding-bottom: 14px;
  border-bottom: 1px dashed #d8d2c5;
  margin-bottom: 14px;
}
.nightMode .answer-hero { border-bottom-color: #323a46; }
.expr-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
}
.expression {
  font-family: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif;
  font-size: 32px;
  font-weight: 700;
}
.reading {
  font-size: 19px;
  color: #0f766e;
  font-weight: 600;
}
.nightMode .reading { color: #2dd4bf; }

/* Color-coded Japanese Pitch Accent */
.pitch-row { margin-top: 8px; }
.pitch-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
}
.pitch-heiban { background: rgba(37,99,235,.12); color: #2563eb; }
.pitch-atamadaka { background: rgba(220,38,38,.12); color: #dc2626; }
.pitch-nakadaka { background: rgba(234,88,12,.14); color: #ea580c; }
.pitch-odaka { background: rgba(22,163,74,.14); color: #16a34a; }
.nightMode .pitch-heiban { color: #60a5fa; }
.nightMode .pitch-atamadaka { color: #f87171; }
.nightMode .pitch-nakadaka { color: #fb923c; }
.nightMode .pitch-odaka { color: #4ade80; }
.pitch-morae { display: inline-flex; align-items: center; font-size: 15px; letter-spacing: 0.04em; }
.mora { padding: 0 1px; }
.mora.hi { border-top: 2px solid currentColor; }
.mora.drop { border-right: 2px solid currentColor; padding-right: 3px; margin-right: 2px; }
.mora-particle { opacity: 0.55; font-size: 12px; padding-left: 2px; }
.mora-particle.hi { border-top: 2px solid currentColor; }

.meaning-box {
  font-size: 19px;
  font-weight: 600;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(15,118,110,.08);
  border-left: 4px solid #0f766e;
  margin-bottom: 14px;
}
.nightMode .meaning-box { background: rgba(45,212,191,.1); border-left-color: #2dd4bf; }

.sentence-box {
  padding: 12px 14px;
  border-radius: 10px;
  background: #f5f2ea;
  margin-bottom: 12px;
}
.nightMode .sentence-box { background: #232931; }
.sentence-jp {
  font-family: "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif;
  font-size: 20px;
  line-height: 1.75;
  margin-bottom: 6px;
}
.trans-vi { font-size: 15px; color: #0f766e; font-weight: 500; margin-top: 4px; }
.nightMode .trans-vi { color: #5eead4; }
.trans-en { font-size: 14px; color: #475569; margin-top: 2px; }
.nightMode .trans-en { color: #9da7b3; }

.notes-box {
  padding: 9px 12px;
  border-radius: 8px;
  background: rgba(234,179,8,.12);
  font-size: 14px;
  margin-bottom: 12px;
}
.examples-box {
  font-size: 14px;
  border-top: 1px solid #e2ddd2;
  padding-top: 10px;
}
.nightMode .examples-box { border-top-color: #2f3640; }
.examples-box summary {
  cursor: pointer;
  font-weight: 700;
  color: #64748b;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: .04em;
  margin-bottom: 6px;
}
.ex-item { margin: 6px 0; padding-left: 8px; border-left: 2px solid #cbd5e1; }
.nightMode .ex-item { border-left-color: #3d4552; }
.ex-en { font-size: 13px; color: #64748b; }
.nightMode .ex-en { color: #9da7b3; }
`;

function findCachedAudioForCard(card: SrsCard, audioCacheDir?: string): { path: string; ext: string } | null {
  if (!audioCacheDir || !fs.existsSync(audioCacheDir)) return null;
  // Match TTS cache files generated by electron/audio/ttsEngine.ts if present
  // ttsEngine hashes `${preset}|${speed}|${pitch}|${text}|${reading}|${single}`
  const textsToTry = [card.sentenceJp, card.expression].filter(Boolean);
  const presets = ['anime-female', 'natural-female', 'jp101-first', 'natural-male', 'voicevox'];
  for (const text of textsToTry) {
    const clean = text.trim();
    for (const preset of presets) {
      for (const single of [false, true]) {
        const key = `${preset}|1|0|${clean}|${card.reading || ''}|${single ? '1' : '0'}`;
        const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 24);
        for (const ext of ['.mp3', '.wav']) {
          const candidate = path.join(audioCacheDir, `${hash}${ext}`);
          if (fs.existsSync(candidate)) {
            return { path: candidate, ext };
          }
        }
      }
    }
  }
  return null;
}

export async function exportAnkiApkgBuffer(options: {
  deck: SrsDeck;
  cards: SrsCard[];
  audioCacheDir?: string;
}): Promise<{ buffer: Buffer; cardCount: number; mediaCount: number }> {
  const { deck, cards, audioCacheDir } = options;

  // Locate sql-wasm.wasm reliably across dev, vitest, and packaged Electron ASAR
  const wasmCandidates = [
    path.join(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
  ];
  const wasmPath = wasmCandidates.find((p) => fs.existsSync(p));
  const wasmBinary = wasmPath
    ? (() => {
        const b = fs.readFileSync(wasmPath);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      })()
    : undefined;
  const SQL = await initSqlJs(wasmBinary ? { wasmBinary } : undefined);

  const db = new SQL.Database();
  const nowSec = Math.floor(Date.now() / 1000);
  const nowMs = Date.now();
  const deckIdNum = 1719202600000 + (parseInt(crypto.createHash('md5').update(deck.id).digest('hex').slice(0, 6), 16) % 900000);

  db.run(`
    CREATE TABLE col (
      id integer primary key,
      crt integer not null,
      mod integer not null,
      scm integer not null,
      ver integer not null,
      dty integer not null,
      usn integer not null,
      ls integer not null,
      conf text not null,
      models text not null,
      decks text not null,
      dconf text not null,
      tags text not null
    );
    CREATE TABLE notes (
      id integer primary key,
      guid text not null,
      mid integer not null,
      mod integer not null,
      usn integer not null,
      tags text not null,
      flds text not null,
      sfld integer not null,
      csum integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE cards (
      id integer primary key,
      nid integer not null,
      did integer not null,
      ord integer not null,
      mod integer not null,
      usn integer not null,
      type integer not null,
      queue integer not null,
      due integer not null,
      ivl integer not null,
      factor integer not null,
      reps integer not null,
      lapses integer not null,
      left integer not null,
      odue integer not null,
      odid integer not null,
      flags integer not null,
      data text not null
    );
    CREATE TABLE revlog (
      id integer primary key,
      cid integer not null,
      usn integer not null,
      ease integer not null,
      ivl integer not null,
      lastIvl integer not null,
      factor integer not null,
      time integer not null,
      type integer not null
    );
    CREATE TABLE graves (
      usn integer not null,
      oid integer not null,
      type integer not null
    );
    CREATE INDEX ix_notes_usn on notes (usn);
    CREATE INDEX ix_cards_usn on cards (usn);
    CREATE INDEX ix_revlog_usn on revlog (usn);
    CREATE INDEX ix_cards_nid on cards (nid);
    CREATE INDEX ix_cards_sched on cards (did, queue, due);
    CREATE INDEX ix_revlog_cid on revlog (cid);
    CREATE INDEX ix_notes_csum on notes (csum);
  `);

  const conf = {
    nextPos: cards.length + 1,
    estTimes: true,
    activeDecks: [deckIdNum],
    sortType: 'noteFld',
    timeLim: 0,
    sortBackwards: false,
    addToCur: true,
    curDeck: deckIdNum,
    newBury: true,
    newSpread: 0,
    dueCounts: true,
    curModel: String(MODEL_ID),
    collapseTime: 1200,
  };

  const models: Record<string, unknown> = {
    [String(MODEL_ID)]: {
      id: MODEL_ID,
      name: 'Ttsu Immersion Pro (High-Retention)',
      type: 0,
      mod: nowSec,
      usn: -1,
      sortf: 0,
      did: deckIdNum,
      tmpls: [
        {
          name: 'Immersion Recall',
          ord: 0,
          qfmt: FRONT_TEMPLATE,
          afmt: BACK_TEMPLATE,
          bqfmt: '',
          bafmt: '',
          did: null,
          bfont: '',
          bsize: 0,
        },
      ],
      flds: MODEL_FIELDS.map((name, ord) => ({
        name,
        ord,
        sticky: false,
        rtl: false,
        font: 'Arial',
        size: 18,
        media: [],
      })),
      css: CARD_CSS,
      latexPre: '',
      latexPost: '',
      latexsvg: false,
      req: [[0, 'any', [0, 6]]],
    },
  };

  const decks: Record<string, unknown> = {
    '1': {
      id: 1,
      mod: nowSec,
      name: 'Default',
      usn: 0,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: '',
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
    [String(deckIdNum)]: {
      id: deckIdNum,
      mod: nowSec,
      name: deck.name || 'Ttsu Immersion Deck',
      usn: -1,
      lrnToday: [0, 0],
      revToday: [0, 0],
      newToday: [0, 0],
      timeToday: [0, 0],
      collapsed: false,
      browserCollapsed: false,
      desc: deck.description || 'Exported from Ttsu Grammar Reader (FSRS-6 Ready)',
      dyn: 0,
      conf: 1,
      extendNew: 0,
      extendRev: 0,
    },
  };

  const dconf = {
    '1': {
      id: 1,
      mod: 0,
      name: 'Default',
      usn: 0,
      maxTaken: 60,
      autoplay: true,
      timer: 0,
      replayq: true,
      new: {
        bury: true,
        delays: deck.params.learningStepsMin || [1, 10],
        initialFactor: 2500,
        ints: [1, 4, 0],
        order: 1,
        perDay: deck.dailyNewLimit || 25,
      },
      rev: {
        bury: true,
        ease4: 1.3,
        ivlFct: 1,
        maxIvl: deck.params.maximumInterval || 36500,
        perDay: deck.dailyReviewLimit || 200,
        hardFactor: 1.2,
      },
      lapse: {
        delays: deck.params.relearningStepsMin || [10],
        leechAction: 1,
        leechFails: deck.params.leechThreshold || 4,
        minInt: 1,
        mult: 0,
      },
    },
  };

  db.run(
    `INSERT INTO col (id, crt, mod, scm, ver, dty, usn, ls, conf, models, decks, dconf, tags)
     VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, '{}')`,
    [
      nowSec,
      nowMs,
      nowMs,
      JSON.stringify(conf),
      JSON.stringify(models),
      JSON.stringify(decks),
      JSON.stringify(dconf),
    ]
  );

  const mediaMap: Record<string, string> = {};
  const mediaBuffers: Array<{ index: string; data: Buffer }> = [];
  let mediaSeq = 0;

  const insertNote = db.prepare(
    `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
     VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, '')`
  );
  const insertCard = db.prepare(
    `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
     VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 2500, 0, 0, 0, 0, 0, 0, '')`
  );

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const noteId = nowMs + i * 2 + 1;
    const cardId = nowMs + i * 2 + 2;
    const guid = crypto.createHash('sha256').update(`ttsu:${c.id}:${c.sourceKey}`).digest('base64url').slice(0, 10);

    // Bundle cached Japanese audio into `.apkg` if available!
    let audioField = '';
    const cachedAudio = findCachedAudioForCard(c, audioCacheDir);
    if (cachedAudio) {
      const idxStr = String(mediaSeq++);
      const fileName = `ttsu_${guid}${cachedAudio.ext}`;
      mediaMap[idxStr] = fileName;
      mediaBuffers.push({ index: idxStr, data: fs.readFileSync(cachedAudio.path) });
      audioField = `[sound:${fileName}]`;
    }

    const frontPrompt =
      c.mode === 'cloze' && c.sentenceJp
        ? buildSentenceHtml(c.sentenceJp, c.expression, true)
        : c.mode === 'sentence' && c.sentenceJp
          ? buildSentenceHtml(c.sentenceJp, c.expression, false)
          : escapeHtml(c.expression);

    const backSentence = c.sentenceJp ? buildSentenceHtml(c.sentenceJp, c.expression, false) : '';
    const pitchHtml = buildPitchAccentHtml(c.reading || c.expression, c.pitch || []);
    const extraExamplesHtml = (c.extraExamples || [])
      .slice(0, 3)
      .map(
        (ex) =>
          `<div class="ex-item"><div class="ex-jp">${escapeHtml(ex.jp)}</div>${
            ex.en ? `<div class="ex-en">${escapeHtml(ex.en)}</div>` : ''
          }</div>`
      )
      .join('');

    const sanitizedBookTag = c.bookTitle
      ? `book::${c.bookTitle.replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 32)}`
      : '';
    const tagList = Array.from(
      new Set(
        [
          ...c.tags.map((t) => t.replace(/\s+/g, '_')),
          `ttsu::${c.kind}`,
          c.jlpt !== 'other' ? `jlpt::${c.jlpt}` : '',
          sanitizedBookTag,
        ].filter(Boolean)
      )
    );
    const tagsStr = tagList.length > 0 ? ` ${tagList.join(' ')} ` : '';

    const fields = [
      escapeHtml(c.expression),
      escapeHtml(c.reading || ''),
      pitchHtml,
      c.jlpt || 'other',
      c.kind.toUpperCase(),
      escapeHtml(c.meaning || '').replace(/\n/g, '<br>'),
      frontPrompt,
      backSentence,
      escapeHtml(c.sentenceVi || ''),
      escapeHtml(c.sentenceEn || ''),
      extraExamplesHtml,
      audioField,
      escapeHtml(c.bookTitle || ''),
      escapeHtml(c.notes || '').replace(/\n/g, '<br>'),
    ];
    const fldsStr = fields.join(FIELD_SEP);

    insertNote.run([
      noteId,
      guid,
      MODEL_ID,
      nowSec,
      tagsStr,
      fldsStr,
      c.expression,
      fieldChecksum(c.expression),
    ]);
    insertCard.run([cardId, noteId, deckIdNum, nowSec, i + 1]);
  }

  insertNote.free();
  insertCard.free();

  const sqliteBytes = db.export();
  db.close();

  const zip = new JSZip();
  zip.file('collection.anki2', sqliteBytes);
  zip.file('media', JSON.stringify(mediaMap));
  for (const m of mediaBuffers) {
    zip.file(m.index, m.data);
  }

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { buffer, cardCount: cards.length, mediaCount: mediaBuffers.length };
}
