import type { JlptLevel } from './types';
import type { KanjiWritingInfo } from './kanjiStrokeCore';
import type { VocabEntryResult } from './vocabEngineCore';

export type JishoQueryMode = 'all' | 'words' | 'kanji' | 'sentences' | 'grammar';
export type JishoPosFilter = 'verb' | 'adj' | 'noun' | 'adv' | 'exp';

export interface ParsedJishoQuery {
  raw: string;
  cleanTerm: string;
  romajiKana: string;
  mode: JishoQueryMode;
  jlpt: JlptLevel | null;
  commonOnly: boolean;
  posFilter: JishoPosFilter | null;
  strokeFilter: number | null;
  hasWildcard: boolean;
  hashtags: string[];
}

export interface JishoKanjiCompound {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  meaning: string;
}

export interface JishoKanjiCard extends KanjiWritingInfo {
  compounds: JishoKanjiCompound[];
  matchedBy?: 'char' | 'hanviet' | 'reading' | 'meaning' | 'radical' | 'filter' | 'word';
}

export interface JishoSentenceHit {
  jp: string;
  en: string;
  highlightTerm: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
}

export interface JishoRadicalItem {
  char: string;
  strokes: number;
  nameVi: string;
  nameEn: string;
  count: number;
}

export interface JishoRadicalGroup {
  strokes: number;
  radicals: JishoRadicalItem[];
}

export interface JishoRadicalKanjiHit {
  char: string;
  strokes: number;
  jlpt: string;
  hanViet: string;
  meaning: string;
}

export interface JishoRadicalMatchResult {
  selectedRadicals: string[];
  kanji: JishoRadicalKanjiHit[];
  availableRadicals: string[];
  totalCount: number;
}

export interface JishoGrammarHit {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  shortMeaning: string;
  sources: string[];
}

export interface JishoSearchResponse {
  parsed: ParsedJishoQuery;
  words: VocabEntryResult[];
  kanji: JishoKanjiCard[];
  sentences: JishoSentenceHit[];
  grammar: JishoGrammarHit[];
  elapsedMs: number;
}

const ROMAJI_TABLE: Record<string, string> = {
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', shi: 'し',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', chi: 'ち',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', tsu: 'つ',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  xtu: 'っ', ltu: 'っ', xtsu: 'っ', ltsu: 'っ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ',
  lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', ti: 'ち', tu: 'つ', te: 'て', to: 'と',
  da: 'だ', di: 'ぢ', du: 'づ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', hu: 'ふ', fu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  la: 'ら', li: 'り', lu: 'る', le: 'れ', lo: 'ろ',
  wa: 'わ', wi: 'ゐ', we: 'ゑ', wo: 'を',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  nn: 'ん', "n'": 'ん',
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  '-': 'ー',
};

const DOUBLE_CONSONANTS = new Set([
  'k', 'g', 's', 'z', 't', 'd', 'h', 'f', 'b', 'p', 'm', 'y', 'r', 'w', 'c', 'j', 'v',
]);

const VOWELS_OR_Y = new Set(['a', 'i', 'u', 'e', 'o', 'y', 'n', "'"]);
const PURE_KANA_RE = /^[\u3040-\u309F\u30A0-\u30FFー*?＊？\s]+$/;

/**
 * Converts clean Romaji (optionally with * / ? wildcards) into Hiragana.
 * Returns empty string if leftover untranslatable Latin letters remain (e.g. English words like "worry").
 */
export function romajiToHiraganaStrict(input: string): string {
  const s = (input || '').trim().toLowerCase();
  if (!s || !/[a-z]/.test(s)) return '';
  if (/[^\x20-\x7E*?ー]/.test(s)) return '';

  let out = '';
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '*' || ch === '?' || ch === ' ' || ch === 'ー') {
      out += ch;
      i++;
      continue;
    }
    if (!/[a-z'\-]/.test(ch)) return '';

    if (i + 1 < s.length && DOUBLE_CONSONANTS.has(ch) && s[i + 1] === ch && ch !== 'n') {
      out += 'っ';
      i++;
      continue;
    }
    if (s.slice(i, i + 3) === 'tch') {
      out += 'っ';
      i++;
      continue;
    }
    if (i + 4 <= s.length && ROMAJI_TABLE[s.slice(i, i + 4)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 4)];
      i += 4;
      continue;
    }
    if (i + 3 <= s.length && ROMAJI_TABLE[s.slice(i, i + 3)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 3)];
      i += 3;
      continue;
    }
    if (i + 2 <= s.length && ROMAJI_TABLE[s.slice(i, i + 2)]) {
      out += ROMAJI_TABLE[s.slice(i, i + 2)];
      i += 2;
      continue;
    }
    if (ch === 'n') {
      const next = s[i + 1];
      if (!next || !VOWELS_OR_Y.has(next)) {
        out += 'ん';
        i++;
        continue;
      }
    }
    // Common Japanese 'm' before b/p/m (e.g. "shimpai" -> しんぱい, "empitsu" -> えんぴつ)
    if (ch === 'm' && i + 1 < s.length && (s[i + 1] === 'p' || s[i + 1] === 'b')) {
      out += 'ん';
      i++;
      continue;
    }
    if (ROMAJI_TABLE[ch]) {
      out += ROMAJI_TABLE[ch];
      i++;
      continue;
    }
    return '';
  }

  const trimmed = out.replace(/\s+/g, '');
  return trimmed && PURE_KANA_RE.test(trimmed) ? trimmed : '';
}

export function stripVietnameseDiacritics(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function toHiraganaNorm(str: string): string {
  return (str || '').replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

/**
 * Compiles a Jisho wildcard pattern (* or ＊ = 0+ chars, ? or ？ = 1 char) into an anchored RegExp.
 */
export function compileWildcardRegex(pattern: string): RegExp | null {
  const clean = (pattern || '').trim();
  if (!/[*?＊？]/.test(clean)) return null;
  const escaped = clean
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/[*＊]/g, '.*')
    .replace(/[?？]/g, '.');
  try {
    return new RegExp(`^${escaped}$`, 'i');
  } catch {
    return null;
  }
}

export function matchesPosFilter(
  senses: Array<[string[], string[]]>,
  filter: JishoPosFilter
): boolean {
  for (const [posList] of senses) {
    for (const rawPos of posList) {
      const p = rawPos.toLowerCase();
      if (filter === 'verb' && (p.startsWith('v') || p === 'vs' || p === 'vi' || p === 'vt')) {
        return true;
      }
      if (filter === 'adj' && p.startsWith('adj')) return true;
      if (filter === 'noun' && (p === 'n' || p.startsWith('n-'))) return true;
      if (filter === 'adv' && p.startsWith('adv')) return true;
      if (filter === 'exp' && p === 'exp') return true;
    }
  }
  return false;
}

/**
 * Parses Jisho.org-compatible queries such as:
 *  - "心配 #kanji"
 *  - "#jlpt-n4 #common 心配"
 *  - "*する #verb #n5"
 *  - "#kanji #strokes:4" or "#kanji 4 strokes"
 *  - "shinpai" / "shimpai" / "tâm phối"
 */
export function parseJishoQuery(rawInput: string): ParsedJishoQuery {
  const raw = (rawInput || '').trim();
  const hashtags: string[] = [];
  let mode: JishoQueryMode = 'all';
  let jlpt: JlptLevel | null = null;
  let commonOnly = false;
  let posFilter: JishoPosFilter | null = null;
  let strokeFilter: number | null = null;

  // Support natural stroke phrase like "4 strokes" or "4 nét"
  let working = raw.replace(/\b(\d{1,2})\s*(?:strokes?|nét|net)\b/gi, (_m, num) => {
    const n = Number(num);
    if (n >= 1 && n <= 34) {
      strokeFilter = n;
      hashtags.push(`#strokes:${n}`);
    }
    return ' ';
  });

  // Extract #hashtags (both ASCII # and full-width ＃)
  working = working.replace(/[#＃]([a-zA-Z0-9_:-]+)/g, (full, body: string) => {
    const tag = body.toLowerCase();
    hashtags.push(`#${tag}`);

    if (tag === 'kanji' || tag === 'k') {
      mode = 'kanji';
    } else if (tag === 'words' || tag === 'word' || tag === 'vocab' || tag === 'w') {
      mode = 'words';
    } else if (tag === 'sentences' || tag === 'sentence' || tag === 's') {
      mode = 'sentences';
    } else if (tag === 'grammar' || tag === 'g') {
      mode = 'grammar';
    } else if (tag === 'common' || tag === 'comm') {
      commonOnly = true;
    } else if (/^(?:jlpt-?)?n([1-5])$/.test(tag)) {
      const m = tag.match(/n([1-5])$/);
      if (m) jlpt = `N${m[1]}` as JlptLevel;
    } else if (tag === 'verb' || tag === 'verbs' || tag === 'v') {
      posFilter = 'verb';
    } else if (tag === 'adj' || tag === 'adjective' || tag === 'adjectives' || tag === 'adj-i' || tag === 'adj-na') {
      posFilter = 'adj';
    } else if (tag === 'noun' || tag === 'nouns' || tag === 'n') {
      posFilter = 'noun';
    } else if (tag === 'adv' || tag === 'adverb' || tag === 'adverbs') {
      posFilter = 'adv';
    } else if (tag === 'exp' || tag === 'expression') {
      posFilter = 'exp';
    } else if (/^strokes?:(\d{1,2})$/.test(tag)) {
      const m = tag.match(/(\d{1,2})$/);
      const n = m ? Number(m[1]) : 0;
      if (n >= 1 && n <= 34) strokeFilter = n;
    } else if (/^(\d{1,2})$/.test(tag)) {
      const n = Number(tag);
      if (n >= 1 && n <= 34) strokeFilter = n;
    } else {
      // Unknown hashtag -> keep literal token
      return full;
    }
    return ' ';
  });

  const cleanTerm = working.replace(/\s+/g, ' ').trim();
  const hasWildcard = /[*?＊？]/.test(cleanTerm);
  const romajiKana = romajiToHiraganaStrict(cleanTerm);

  return {
    raw,
    cleanTerm,
    romajiKana,
    mode,
    jlpt,
    commonOnly,
    posFilter,
    strokeFilter,
    hasWildcard,
    hashtags,
  };
}
