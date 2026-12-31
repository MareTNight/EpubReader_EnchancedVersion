import type { AnalyzePageSentenceInput, JlptLevel } from './types';
import type { TokenizerLike } from './grammarEngineCore';
import {
  deinflectJapanese,
  getJmdictPosRuleMask,
  type InflectionStepLabel,
} from './jpDeinflector';
import {
  compileWildcardRegex,
  matchesPosFilter,
  toHiraganaNorm,
  type JishoKanjiCompound,
  type JishoSentenceHit,
  type ParsedJishoQuery,
} from './jishoSearchCore';

export type RawVocabTuple = [
  string,
  string,
  string,
  string[],
  number,
  string,
  number[],
  Array<[string[], string[]]>,
  Array<[string, string, string]>,
];

export type RawKanjiTuple = [string, string, string[], string, number];

export interface RawVocabBundle {
  version: number;
  meta: {
    title: string;
    jmdictVersion: string;
    entryCount: number;
    jlptEntryCount: number;
    exampleWordCount: number;
    kanjiCount: number;
    sources: string[];
  };
  entries: RawVocabTuple[];
  kanji: Record<string, RawKanjiTuple>;
}

export interface VocabExampleSentence {
  jp: string;
  en: string;
  highlightTerm: string;
  source: 'tatoeba' | 'book';
}

export interface KanjiDetail {
  char: string;
  on: string;
  kun: string;
  meanings: string[];
  jlpt: string;
  strokes: number;
}

export interface VocabSense {
  pos: string[];
  glosses: string[];
}

export interface VocabOccurrence {
  sentenceIndex: number;
  sentenceText: string;
  surface: string;
  startOffset: number;
  endOffset: number;
}

export interface VocabEntryResult {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  senses: VocabSense[];
  examples: VocabExampleSentence[];
  kanjiBreakdown: KanjiDetail[];
  occurrences: VocabOccurrence[];
}

export interface PageVocabAnalysisResult {
  totalUniqueVocab: number;
  totalVocabHits: number;
  jlptCounts: Record<JlptLevel, number>;
  vocabItems: VocabEntryResult[];
  elapsedMs: number;
}

export interface HoverLookupMatch {
  id: string;
  headword: string;
  reading: string;
  matchedSurface: string;
  matchLength: number;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  senses: VocabSense[];
  examples: VocabExampleSentence[];
  kanjiBreakdown: KanjiDetail[];
  deinflectedFrom?: string;
  inflectionSteps?: InflectionStepLabel[];
}

export interface HoverLookupResult {
  queryText: string;
  matchLength: number;
  matches: HoverLookupMatch[];
  grammarHint?: {
    key: string;
    headword: string;
    jlpt: JlptLevel;
    shortMeaning: string;
  };
}

export interface VocabDictionaryInfo {
  loaded: boolean;
  title: string;
  jmdictVersion: string;
  entryCount: number;
  jlptEntryCount: number;
  exampleWordCount: number;
  kanjiCount: number;
  sources: string[];
}

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const KANA_ONLY_RE = /^[\u3040-\u309F\u30A0-\u30FFー]+$/;
const HAS_JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

const CONTENT_POS = new Set(['名詞', '動詞', '形容詞', '副詞', '連体詞', '感動詞']);
const SKIP_NOUN_SUBPOS = new Set(['非自立', '代名詞', '数', '接尾', '特殊']);
const SKIP_SINGLE_KANA_VOCAB = new Set([
  'の', 'ん', 'に', 'は', 'が', 'を', 'で', 'と', 'も', 'へ', 'か', 'や', 'て', 'た', 'だ',
  'な', 'ね', 'よ', 'わ', 'さ', 'ぞ', 'ぜ', 'し', 'ば', 'ら', 'こ', 'そ', 'ど', 'あ', 'い',
  'う', 'え', 'お', 'す', 'る', 'く', 'つ', 'ぬ', 'ふ', 'む', 'ゆ', 'れ', 'ろ',
]);

function katakanaToHiragana(str: string): string {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function normalizeJlpt(raw: string): JlptLevel {
  if (raw === 'N1' || raw === 'N2' || raw === 'N3' || raw === 'N4' || raw === 'N5') return raw;
  return 'other';
}

const JLPT_SORT_WEIGHT: Record<JlptLevel, number> = {
  N5: 5,
  N4: 4,
  N3: 3,
  N2: 2,
  N1: 1,
  other: 0,
};

export class CoreVocabEngine {
  private entries: RawVocabTuple[] = [];
  private kanjiMap: Record<string, RawKanjiTuple> = {};
  private lookupIndex = new Map<string, number[]>();
  private kanjiCompoundsCache = new Map<string, JishoKanjiCompound[]>();
  private meta: VocabDictionaryInfo = {
    loaded: false,
    title: '',
    jmdictVersion: '',
    entryCount: 0,
    jlptEntryCount: 0,
    exampleWordCount: 0,
    kanjiCount: 0,
    sources: [],
  };

  loadParsedBundle(parsed: RawVocabBundle): VocabDictionaryInfo {
    this.entries = parsed.entries;
    this.kanjiMap = parsed.kanji || {};
    this.lookupIndex = new Map<string, number[]>();
    this.kanjiCompoundsCache.clear();

    const addKey = (k: string, idx: number) => {
      if (!k) return;
      let arr = this.lookupIndex.get(k);
      if (!arr) {
        arr = [idx];
        this.lookupIndex.set(k, arr);
      } else if (arr.length < 12 && !arr.includes(idx)) {
        arr.push(idx);
      }
    };

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      addKey(e[1], i);
      if (e[2] && e[2] !== e[1]) addKey(e[2], i);
      for (const alt of e[3]) {
        addKey(alt, i);
      }
    }

    this.meta = {
      loaded: true,
      ...parsed.meta,
    };
    return this.meta;
  }

  getInfo(): VocabDictionaryInfo {
    return { ...this.meta };
  }

  getKanjiDetail(ch: string): KanjiDetail | null {
    const raw = this.kanjiMap[ch];
    if (!raw) return null;
    return {
      char: ch,
      on: raw[0],
      kun: raw[1],
      meanings: raw[2],
      jlpt: raw[3],
      strokes: raw[4],
    };
  }

  private extractKanjiBreakdown(text: string): KanjiDetail[] {
    const out: KanjiDetail[] = [];
    const seen = new Set<string>();
    for (const ch of text) {
      if (!KANJI_RE.test(ch) || seen.has(ch)) continue;
      seen.add(ch);
      const raw = this.kanjiMap[ch];
      if (!raw) continue;
      out.push({
        char: ch,
        on: raw[0],
        kun: raw[1],
        meanings: raw[2],
        jlpt: raw[3],
        strokes: raw[4],
      });
    }
    return out;
  }

  private scoreEntry(entry: RawVocabTuple, term: string, readingHint?: string): number {
    let score = 0;
    const termIsKanaOnly = KANA_ONLY_RE.test(term);
    if (entry[1] === term) score += 50;
    else if (entry[2] === term) {
      score += termIsKanaOnly && !KANA_ONLY_RE.test(entry[1]) ? 16 : 30;
    } else {
      score += 12;
    }

    if (readingHint) {
      const hira = katakanaToHiragana(readingHint);
      if (entry[2] === hira || entry[2] === readingHint) {
        score += 45;
      } else if (hira.length >= 2 && entry[2]) {
        // Contextual prefix reading match (e.g. Kuromoji 'かよえ' -> 'かよう' beats 'とおる' / 'つう'; 'いっ' -> 'いく' beats 'おこなう')
        const stemPrefix = hira.slice(0, Math.min(2, hira.length));
        if (entry[2].startsWith(stemPrefix)) score += 32;
        else if (entry[2][0] === hira[0]) score += 16;
      }
    }
    if (entry[4] === 1) score += 28;
    if (entry[5]) score += 15 + (JLPT_SORT_WEIGHT[normalizeJlpt(entry[5])] || 0);
    if (entry[8].length > 0) score += 10;
    return score;
  }

  private findBestEntries(term: string, readingHint?: string, limit = 3): RawVocabTuple[] {
    const idxs = this.lookupIndex.get(term);
    if (!idxs || idxs.length === 0) return [];
    const scored = idxs.map((idx) => ({
      entry: this.entries[idx],
      score: this.scoreEntry(this.entries[idx], term, readingHint),
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.entry);
  }

  /**
   * Resolves a conjugated or derived verb/adjective (e.g. Kuromoji's potential lemma "通える"
   * or surface "通えた") to its POS-validated JMdict dictionary root ("通う").
   */
  private findBestDeinflectedEntries(
    surface: string,
    readingHint?: string,
    limit = 3
  ): Array<{ entry: RawVocabTuple; reasons: InflectionStepLabel[]; score: number }> {
    const candidates = deinflectJapanese(surface);
    if (candidates.length === 0) return [];

    const bestByEntryId = new Map<
      string,
      { entry: RawVocabTuple; reasons: InflectionStepLabel[]; score: number }
    >();

    for (const cand of candidates) {
      const idxs = this.lookupIndex.get(cand.term);
      if (!idxs || idxs.length === 0) continue;

      for (const idx of idxs) {
        const entry = this.entries[idx];
        // Strict JMdict POS validation prevents false noun/wrong-row matches (e.g. 通る v5r won't match 通えた v5u!)
        const posMask = getJmdictPosRuleMask(entry[7]);
        if ((posMask & cand.rules) === 0) continue;

        let score = this.scoreEntry(entry, cand.term, readingHint);
        // Prefer concise, natural conjugation chains & Kanji headwords when surface contains Kanji
        score -= cand.reasons.length * 4;
        if (KANJI_RE.test(surface) && KANJI_RE.test(entry[1])) score += 18;

        const prev = bestByEntryId.get(entry[0]);
        if (!prev || score > prev.score || (score === prev.score && cand.reasons.length < prev.reasons.length)) {
          bestByEntryId.set(entry[0], { entry, reasons: cand.reasons, score });
        }
      }
    }

    return Array.from(bestByEntryId.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  private resolveExamples(
    entry: RawVocabTuple,
    extraBookSentences?: string[]
  ): VocabExampleSentence[] {
    const out: VocabExampleSentence[] = [];
    const seenJp = new Set<string>();

    for (const ex of entry[8]) {
      if (seenJp.has(ex[0])) continue;
      seenJp.add(ex[0]);
      out.push({
        jp: ex[0],
        en: ex[1],
        highlightTerm: ex[2] || entry[1],
        source: 'tatoeba',
      });
    }

    if (out.length === 0 && entry[1].length >= 2) {
      const target = entry[1];
      let scanned = 0;
      for (let i = 0; i < this.entries.length && out.length < 2 && scanned < 65000; i++) {
        const e = this.entries[i];
        if (e[8].length === 0) continue;
        scanned++;
        for (const ex of e[8]) {
          if (ex[0].includes(target) && !seenJp.has(ex[0])) {
            seenJp.add(ex[0]);
            out.push({
              jp: ex[0],
              en: ex[1],
              highlightTerm: target,
              source: 'tatoeba',
            });
            break;
          }
        }
      }
    }

    if (extraBookSentences) {
      for (const s of extraBookSentences) {
        if (s && !seenJp.has(s) && (s.includes(entry[1]) || (entry[2] && s.includes(entry[2])))) {
          seenJp.add(s);
          out.push({
            jp: s,
            en: '',
            highlightTerm: s.includes(entry[1]) ? entry[1] : entry[2],
            source: 'book',
          });
          break;
        }
      }
    }

    return out.slice(0, 4);
  }

  private toVocabResult(entry: RawVocabTuple, occ: VocabOccurrence): VocabEntryResult {
    return {
      id: entry[0],
      headword: entry[1],
      reading: entry[2],
      jlpt: normalizeJlpt(entry[5]),
      common: entry[4] === 1,
      pitch: entry[6],
      senses: entry[7].map(([pos, glosses]) => ({ pos, glosses })),
      examples: this.resolveExamples(entry),
      kanjiBreakdown: this.extractKanjiBreakdown(entry[1]),
      occurrences: [occ],
    };
  }

  analyzePageVocab(
    sentences: AnalyzePageSentenceInput[],
    tokenizer: TokenizerLike | null
  ): PageVocabAnalysisResult {
    const startTime = performance.now();
    const jlptCounts: Record<JlptLevel, number> = {
      N1: 0,
      N2: 0,
      N3: 0,
      N4: 0,
      N5: 0,
      other: 0,
    };

    if (!tokenizer || !this.meta.loaded) {
      return {
        totalUniqueVocab: 0,
        totalVocabHits: 0,
        jlptCounts,
        vocabItems: [],
        elapsedMs: 0,
      };
    }

    const grouped = new Map<string, VocabEntryResult>();
    let totalVocabHits = 0;

    for (const sent of sentences) {
      if (!sent.text || !sent.text.trim()) continue;
      const tokens = tokenizer.tokenize(sent.text);

      const starts: number[] = [];
      const ends: number[] = [];
      let cursor = 0;
      for (let i = 0; i < tokens.length; i++) {
        const idx = sent.text.indexOf(tokens[i].surface_form, cursor);
        const s = idx >= 0 ? idx : cursor;
        const e = s + tokens[i].surface_form.length;
        starts.push(s);
        ends.push(e);
        cursor = e;
      }

      let i = 0;
      while (i < tokens.length) {
        const tok = tokens[i];
        if (!HAS_JP_RE.test(tok.surface_form) || tok.pos === '記号') {
          i++;
          continue;
        }

        let matchedEntry: RawVocabTuple | null = null;
        let consumedTokens = 1;

        // Try 3-token then 2-token compound words first (e.g. 放課+後 -> 放課後, 小学+生 -> 小学生, 職員+室 -> 職員室)
        const canStartCompound =
          (CONTENT_POS.has(tok.pos) && !(tok.pos === '名詞' && SKIP_NOUN_SUBPOS.has(tok.pos_detail_1))) ||
          tok.pos === '接頭詞';

        if (canStartCompound) {
          for (const span of [3, 2]) {
            if (i + span > tokens.length) continue;
            const slice = tokens.slice(i, i + span);
            const allValidParts = slice.every(
              (t, idx) =>
                t.pos !== '記号' &&
                HAS_JP_RE.test(t.surface_form) &&
                (idx === 0 || CONTENT_POS.has(t.pos) || t.pos === '名詞' || t.pos_detail_1 === '接尾')
            );
            if (!allValidParts) continue;

            const last = slice[slice.length - 1];
            const lastBasic = last.basic_form && last.basic_form !== '*' ? last.basic_form : last.surface_form;
            const compoundSurf = slice.map((t) => t.surface_form).join('');
            const compoundBasic =
              slice
                .slice(0, -1)
                .map((t) => t.surface_form)
                .join('') + lastBasic;
            const compoundReading = slice.every((t) => t.reading)
              ? katakanaToHiragana(slice.map((t) => t.reading).join(''))
              : undefined;

            const hit =
              this.findBestEntries(compoundSurf, compoundReading, 1)[0] ||
              this.findBestEntries(compoundBasic, compoundReading, 1)[0] ||
              this.findBestEntries(compoundSurf, undefined, 1)[0];
            if (hit && (hit[4] === 1 || hit[5] || KANJI_RE.test(hit[1]))) {
              matchedEntry = hit;
              consumedTokens = span;
              break;
            }
          }
        }

        if (!matchedEntry) {
          if (!CONTENT_POS.has(tok.pos)) {
            i++;
            continue;
          }
          if (tok.pos === '名詞' && SKIP_NOUN_SUBPOS.has(tok.pos_detail_1)) {
            i++;
            continue;
          }
          if (tok.pos === '動詞' && (tok.pos_detail_1 === '非自立' || tok.pos_detail_1 === '接尾')) {
            i++;
            continue;
          }
          if (tok.pos === '形容詞' && tok.pos_detail_1 === '非自立') {
            i++;
            continue;
          }

          const lemma = tok.basic_form && tok.basic_form !== '*' ? tok.basic_form : tok.surface_form;
          if (lemma.length === 1 && SKIP_SINGLE_KANA_VOCAB.has(lemma)) {
            i++;
            continue;
          }
          if (KANA_ONLY_RE.test(lemma) && lemma.length === 1) {
            i++;
            continue;
          }
          if (
            tok.pos === '動詞' &&
            KANA_ONLY_RE.test(tok.surface_form) &&
            (lemma === 'する' || lemma === 'いる' || lemma === 'ある' || lemma === 'なる')
          ) {
            i++;
            continue;
          }

          const readingHint = tok.reading ? katakanaToHiragana(tok.reading) : undefined;
          matchedEntry =
            this.findBestEntries(lemma, readingHint, 1)[0] ||
            (lemma !== tok.surface_form ? this.findBestEntries(tok.surface_form, readingHint, 1)[0] : null) ||
            (tok.pos === '動詞' || tok.pos === '形容詞'
              ? this.findBestDeinflectedEntries(lemma, readingHint, 1)[0]?.entry ||
                this.findBestDeinflectedEntries(tok.surface_form, readingHint, 1)[0]?.entry ||
                null
              : null);
        }

        if (matchedEntry) {
          const endTok = i + consumedTokens - 1;
          const occ: VocabOccurrence = {
            sentenceIndex: sent.index,
            sentenceText: sent.text,
            surface: sent.text.slice(starts[i], ends[endTok]),
            startOffset: starts[i],
            endOffset: ends[endTok],
          };

          const existing = grouped.get(matchedEntry[0]);
          if (existing) {
            existing.occurrences.push(occ);
          } else {
            grouped.set(matchedEntry[0], this.toVocabResult(matchedEntry, occ));
          }
          totalVocabHits++;
        }

        i += consumedTokens;
      }
    }

    const vocabItems = Array.from(grouped.values());
    for (const v of vocabItems) {
      jlptCounts[v.jlpt] = (jlptCounts[v.jlpt] || 0) + 1;
    }

    return {
      totalUniqueVocab: vocabItems.length,
      totalVocabHits,
      jlptCounts,
      vocabItems,
      elapsedMs: Math.round(performance.now() - startTime),
    };
  }

  lookupAtCursor(
    textSlice: string,
    tokenizer: TokenizerLike | null,
    contextSentence?: string
  ): HoverLookupResult {
    const clean = textSlice.replace(/^[\s\u3000]+/, '').slice(0, 24);
    if (!clean || !HAS_JP_RE.test(clean[0]) || !this.meta.loaded) {
      return { queryText: clean, matchLength: 0, matches: [] };
    }

    interface RankedMatch {
      match: HoverLookupMatch;
      isExact: boolean;
      rankScore: number;
    }

    const foundMap = new Map<string, RankedMatch>();
    let bestMatchLen = 0;

    // Extract contextual Kuromoji reading hint for the first token (disambiguates homographs like 行く vs 行う, 通う vs 通る)
    const tokens = tokenizer ? tokenizer.tokenize(clean) : [];
    const firstTokenReading =
      tokens.length > 0 && tokens[0].reading && tokens[0].reading !== '*'
        ? katakanaToHiragana(tokens[0].reading)
        : undefined;

    const addMatch = (
      entry: RawVocabTuple,
      matchedSurface: string,
      matchLength: number,
      opts?: {
        deinflectedFrom?: string;
        inflectionSteps?: InflectionStepLabel[];
        isExact?: boolean;
        rankScore?: number;
      }
    ) => {
      const isExact = Boolean(opts?.isExact);
      const rankScore =
        opts?.rankScore ?? this.scoreEntry(entry, opts?.deinflectedFrom || matchedSurface, firstTokenReading);
      const existing = foundMap.get(entry[0]);

      // Upgrade existing entry if we found a LONGER conjugated span (e.g. 通えた > 通え),
      // or same span with an exact match / richer inflection explanation
      if (existing) {
        const isBetter =
          matchLength > existing.match.matchLength ||
          (matchLength === existing.match.matchLength &&
            ((isExact && !existing.isExact) ||
              (Boolean(opts?.inflectionSteps?.length) && !existing.match.inflectionSteps?.length) ||
              rankScore > existing.rankScore));
        if (!isBetter) return;
      }

      if (matchLength > bestMatchLen) bestMatchLen = matchLength;
      foundMap.set(entry[0], {
        isExact,
        rankScore,
        match: {
          id: entry[0],
          headword: entry[1],
          reading: entry[2],
          matchedSurface,
          matchLength,
          jlpt: normalizeJlpt(entry[5]),
          common: entry[4] === 1,
          pitch: entry[6],
          senses: entry[7].map(([pos, glosses]) => ({ pos, glosses })),
          examples: this.resolveExamples(entry, contextSentence ? [contextSentence] : undefined),
          kanjiBreakdown: this.extractKanjiBreakdown(entry[1]),
          deinflectedFrom: opts?.deinflectedFrom,
          inflectionSteps: opts?.inflectionSteps,
        },
      });
    };

    // 1. Yomitan-style longest-prefix scan with Typed Morphological Deinflection (covers 通えた -> 通う, 通えなかった, 食べさせられなかった, 行っちゃった, 寒くなかった, 日焼けした, etc.)
    const maxPrefix = Math.min(18, clean.length);
    for (let len = maxPrefix; len >= 1; len--) {
      const sub = clean.slice(0, len);
      if (!HAS_JP_RE.test(sub)) continue;
      // If we already found a strong multi-character word/verb match (e.g. 通えた -> 通う),
      // do not pollute results with unrelated 1-character Kanji/kana noise (e.g. 通【つう】)
      if (len === 1 && bestMatchLen >= 2) continue;

      // 1a. Exact dictionary headword / reading match
      const exactHits = this.findBestEntries(sub, len <= 4 ? firstTokenReading : undefined, 3);
      for (const h of exactHits) {
        addMatch(h, sub, len, { isExact: true });
      }

      // 1b. Typed Japanese Deinflector (strict JMdict POS validation)
      if (len >= 2) {
        const deinflectedHits = this.findBestDeinflectedEntries(sub, firstTokenReading, 3);
        for (const hit of deinflectedHits) {
          addMatch(hit.entry, sub, len, {
            deinflectedFrom: hit.entry[1],
            inflectionSteps: hit.reasons,
            isExact: false,
            rankScore: hit.score,
          });
        }
      }
    }

    // 2. Kuromoji multi-token compound & lemmatizer fallback (catches irregular multi-token compounds like 放課後 / 職員室)
    if (tokens.length > 0) {
      for (let span = Math.min(3, tokens.length); span >= 2; span--) {
        const slice = tokens.slice(0, span);
        const surf = slice.map((t) => t.surface_form).join('');
        const last = slice[slice.length - 1];
        const lastBasic = last.basic_form && last.basic_form !== '*' ? last.basic_form : last.surface_form;
        const lemmatized =
          slice
            .slice(0, -1)
            .map((t) => t.surface_form)
            .join('') + lastBasic;
        const readingHint = slice.every((t) => t.reading && t.reading !== '*')
          ? katakanaToHiragana(slice.map((t) => t.reading).join(''))
          : undefined;

        for (const candidate of [lemmatized, surf]) {
          const hits = this.findBestEntries(candidate, readingHint, 2);
          for (const h of hits) {
            addMatch(h, surf, surf.length, {
              deinflectedFrom: candidate !== surf ? candidate : undefined,
              isExact: candidate === surf,
            });
          }
          if (hits.length > 0) break;
        }
      }

      const t0 = tokens[0];
      const surf0 = t0.surface_form;
      const basic0 = t0.basic_form && t0.basic_form !== '*' ? t0.basic_form : surf0;
      if (surf0.length >= 2 || bestMatchLen < 2) {
        for (const candidate of [basic0, surf0]) {
          const hits = this.findBestEntries(candidate, firstTokenReading, 2);
          for (const h of hits) {
            addMatch(h, surf0, surf0.length, {
              deinflectedFrom: candidate !== surf0 ? candidate : undefined,
              isExact: candidate === surf0,
            });
          }
        }
      }
    }

    const matches = Array.from(foundMap.values())
      .sort((a, b) => {
        if (b.match.matchLength !== a.match.matchLength) {
          return b.match.matchLength - a.match.matchLength;
        }
        if (a.isExact !== b.isExact) return a.isExact ? -1 : 1;
        if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
        if (a.match.common !== b.match.common) return a.match.common ? -1 : 1;
        return JLPT_SORT_WEIGHT[b.match.jlpt] - JLPT_SORT_WEIGHT[a.match.jlpt];
      })
      .map((r) => r.match)
      .slice(0, 5);

    return {
      queryText: clean,
      matchLength: matches[0]?.matchLength || bestMatchLen,
      matches,
    };
  }

  searchVocab(query: string, limit = 25): VocabEntryResult[] {
    if (!this.meta.loaded) return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const scored: Array<{ score: number; entry: RawVocabTuple }> = [];
    const exactIdxs = this.lookupIndex.get(query.trim());
    const seen = new Set<string>();
    if (exactIdxs) {
      for (const idx of exactIdxs) {
        const e = this.entries[idx];
        seen.add(e[0]);
        scored.push({ score: 200 + (e[4] ? 20 : 0), entry: e });
      }
    }

    for (let i = 0; i < this.entries.length && scored.length < 150; i++) {
      const e = this.entries[i];
      if (seen.has(e[0])) continue;
      let sc = 0;
      if (e[1].startsWith(q) || e[2].startsWith(q)) sc = 100;
      else if (e[1].includes(q) || e[2].includes(q)) sc = 60;
      else if (e[7].some(([, glosses]) => glosses.some((g) => g.toLowerCase().includes(q)))) sc = 40;
      if (sc > 0) {
        if (e[4] === 1) sc += 25;
        if (e[5]) sc += 15;
        scored.push({ score: sc, entry: e });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ entry }) => ({
      id: entry[0],
      headword: entry[1],
      reading: entry[2],
      jlpt: normalizeJlpt(entry[5]),
      common: entry[4] === 1,
      pitch: entry[6],
      senses: entry[7].map(([pos, glosses]) => ({ pos, glosses })),
      examples: this.resolveExamples(entry),
      kanjiBreakdown: this.extractKanjiBreakdown(entry[1]),
      occurrences: [],
    }));
  }

  /**
   * Returns high-frequency/common JMdict compound words containing `kanjiChar`
   * (used on Jisho-style #kanji cards to show real usage like 心配, 安心, 中心 for 心).
   */
  getKanjiCompounds(kanjiChar: string, limit = 10): JishoKanjiCompound[] {
    if (!this.meta.loaded || !kanjiChar) return [];
    const cached = this.kanjiCompoundsCache.get(kanjiChar);
    if (cached) return cached.slice(0, limit);
    const scored: Array<{ score: number; entry: RawVocabTuple }> = [];

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const hw = e[1];
      if (!hw || hw.length < 2 || hw.length > 6 || !hw.includes(kanjiChar)) continue;
      if (!e[7] || !e[7][0]?.[1]?.length) continue;

      const jlpt = normalizeJlpt(e[5]);
      let score = 0;
      if (e[4] === 1) score += 60; // Common word strongly preferred
      score += (JLPT_SORT_WEIGHT[jlpt] || 0) * 14;
      if (hw.length === 2) score += 16;
      else if (hw.length === 3) score += 10;
      if (hw.startsWith(kanjiChar)) score += 6;
      if (e[8]?.length > 0) score += 8;

      if (score >= 16) {
        scored.push({ score, entry: e });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const seen = new Set<string>();
    const out: JishoKanjiCompound[] = [];
    for (const { entry } of scored) {
      if (seen.has(entry[1])) continue;
      seen.add(entry[1]);
      out.push({
        id: entry[0],
        headword: entry[1],
        reading: entry[2],
        jlpt: normalizeJlpt(entry[5]),
        common: entry[4] === 1,
        pitch: entry[6] || [],
        meaning: entry[7][0][1].slice(0, 3).join('; '),
      });
      if (out.length >= Math.max(limit, 14)) break;
    }
    this.kanjiCompoundsCache.set(kanjiChar, out);
    return out.slice(0, limit);
  }

  /**
   * Full Jisho Pro Word Search supporting:
   * - Exact / prefix / substring across Kanji, Kana, Alt forms, Romaji->Hiragana, and English glosses
   * - Jisho wildcards (* and ?)
   * - Hashtag filters (#jlpt-n5..n1, #common, #verb/#adj/#noun/#adv/#exp)
   * - Vietnamese Hán Việt cross-boost (e.g. searching "tâm phối" surfaces 心配!)
   */
  searchJishoWords(
    parsed: ParsedJishoQuery,
    hanVietBoostChars?: string[],
    limit = 36
  ): VocabEntryResult[] {
    if (!this.meta.loaded) return [];
    const term = parsed.cleanTerm;
    const termLower = term.toLowerCase();
    const hiraTerm = toHiraganaNorm(term);
    const romajiKana = parsed.romajiKana;
    const wildcardRe = parsed.hasWildcard ? compileWildcardRegex(hiraTerm) : null;
    const romajiWildcardRe =
      parsed.hasWildcard && romajiKana ? compileWildcardRegex(romajiKana) : null;

    const hasFilters = Boolean(parsed.jlpt || parsed.commonOnly || parsed.posFilter);
    if (!term && !hasFilters && (!hanVietBoostChars || hanVietBoostChars.length === 0)) {
      return [];
    }

    const passesFilters = (e: RawVocabTuple): boolean => {
      if (parsed.commonOnly && e[4] !== 1) return false;
      if (parsed.jlpt && normalizeJlpt(e[5]) !== parsed.jlpt) return false;
      if (parsed.posFilter && !matchesPosFilter(e[7], parsed.posFilter)) return false;
      return true;
    };

    const scored: Array<{ score: number; entry: RawVocabTuple }> = [];
    const seen = new Set<string>();

    // Fast path: exact lookup index matches for Kanji/Kana/Romaji->Kana
    if (term && !parsed.hasWildcard) {
      const exactKeys = Array.from(new Set([term, hiraTerm, romajiKana].filter(Boolean)));
      for (const key of exactKeys) {
        const idxs = this.lookupIndex.get(key);
        if (!idxs) continue;
        for (const idx of idxs) {
          const e = this.entries[idx];
          if (seen.has(e[0]) || !passesFilters(e)) continue;
          seen.add(e[0]);
          let sc = e[1] === key ? 320 : e[2] === key ? 290 : 250;
          if (e[4] === 1) sc += 45;
          sc += (JLPT_SORT_WEIGHT[normalizeJlpt(e[5])] || 0) * 10;
          if (e[8]?.length > 0) sc += 10;
          scored.push({ score: sc, entry: e });
        }
      }

      // Also deinflect conjugated Japanese verbs/adjectives typed directly into Jisho search (e.g. 通えた -> 通う)
      for (const key of exactKeys) {
        if (!HAS_JP_RE.test(key) || key.length < 2) continue;
        const deinfHits = this.findBestDeinflectedEntries(key, undefined, 5);
        for (const hit of deinfHits) {
          const e = hit.entry;
          if (seen.has(e[0]) || !passesFilters(e)) continue;
          seen.add(e[0]);
          let sc = 275 - hit.reasons.length * 6;
          if (e[4] === 1) sc += 45;
          sc += (JLPT_SORT_WEIGHT[normalizeJlpt(e[5])] || 0) * 10;
          scored.push({ score: sc, entry: e });
        }
      }
    }

    const hvPairSet = new Set(hanVietBoostChars || []);
    const isAsciiEnglish = Boolean(term) && /^[a-z0-9\s'"-]+$/i.test(term) && !parsed.hasWildcard;
    const wordBoundaryRe = isAsciiEnglish
      ? new RegExp(`\\b${termLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      : null;

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (seen.has(e[0]) || !passesFilters(e)) continue;

      const hw = e[1];
      const rd = e[2];
      const rdHira = toHiraganaNorm(rd);
      let sc = 0;

      if (!term) {
        // Filter-only browsing (e.g. #jlpt-n5 #verb)
        sc = 50 + (e[4] === 1 ? 30 : 0) + (e[8]?.length > 0 ? 10 : 0);
      } else if (wildcardRe || romajiWildcardRe) {
        const hitHw = wildcardRe?.test(hw) || wildcardRe?.test(rdHira);
        const hitRom = romajiWildcardRe?.test(rdHira);
        if (hitHw || hitRom) sc = 180;
      } else {
        if (hw === term || rdHira === hiraTerm || (romajiKana && rdHira === romajiKana)) {
          sc = 280;
        } else if (
          hw.startsWith(term) ||
          rdHira.startsWith(hiraTerm) ||
          (romajiKana && romajiKana.length >= 2 && rdHira.startsWith(romajiKana))
        ) {
          sc = 155;
        } else if (
          (term.length >= 2 && (hw.includes(term) || rdHira.includes(hiraTerm))) ||
          (romajiKana && romajiKana.length >= 3 && rdHira.includes(romajiKana)) ||
          (term.length === 1 && KANJI_RE.test(term) && hw.includes(term))
        ) {
          sc = 95;
        }

        // English gloss search
        if (sc < 140 && isAsciiEnglish) {
          for (let sIdx = 0; sIdx < e[7].length; sIdx++) {
            const glosses = e[7][sIdx][1];
            const senseWeight = sIdx === 0 ? 18 : 0;
            for (const g of glosses) {
              const gl = g.toLowerCase();
              if (gl === termLower || gl === `to ${termLower}`) {
                sc = Math.max(sc, 240 + senseWeight);
              } else if (wordBoundaryRe && wordBoundaryRe.test(gl)) {
                sc = Math.max(sc, 145 + senseWeight);
              } else if (termLower.length >= 4 && gl.includes(termLower)) {
                sc = Math.max(sc, 75);
              }
            }
          }
        }

        // Hán Việt multi-character boost (e.g. "tâm phối" -> 心 + 配 -> surfaces 心配!)
        if (hvPairSet.size >= 2 && KANJI_RE.test(hw)) {
          let hitChars = 0;
          const used = new Set<string>();
          for (const ch of hw) {
            if (hvPairSet.has(ch) && !used.has(ch)) {
              used.add(ch);
              hitChars++;
            }
          }
          if (hitChars >= 2) {
            sc = Math.max(sc, 210 + hitChars * 25);
          }
        }
      }

      if (sc > 0) {
        if (e[4] === 1) sc += 38;
        sc += (JLPT_SORT_WEIGHT[normalizeJlpt(e[5])] || 0) * 8;
        if (e[8]?.length > 0) sc += 8;
        if (hw.length <= 4) sc += 4;
        seen.add(e[0]);
        scored.push({ score: sc, entry: e });
        if (!term && scored.length >= 250) break;
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(({ entry }) => ({
      id: entry[0],
      headword: entry[1],
      reading: entry[2],
      jlpt: normalizeJlpt(entry[5]),
      common: entry[4] === 1,
      pitch: entry[6],
      senses: entry[7].map(([pos, glosses]) => ({ pos, glosses })),
      examples: this.resolveExamples(entry),
      kanjiBreakdown: this.extractKanjiBreakdown(entry[1]),
      occurrences: [],
    }));
  }

  /**
   * Searches across all bundled Tatoeba bilingual example sentences
   * by Japanese text, Romaji->Hiragana reading, or English words.
   */
  searchJishoSentences(parsed: ParsedJishoQuery, limit = 25): JishoSentenceHit[] {
    if (!this.meta.loaded) return [];
    const term = parsed.cleanTerm.replace(/[*?＊？]/g, '').trim();
    if (!term && !parsed.jlpt) return [];

    const termLower = term.toLowerCase();
    const romajiKana = parsed.romajiKana.replace(/[*?＊？]/g, '').trim();
    const hits: Array<{ score: number; item: JishoSentenceHit }> = [];
    const seenJp = new Set<string>();

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (!e[8] || e[8].length === 0) continue;
      const jlpt = normalizeJlpt(e[5]);
      if (parsed.jlpt && jlpt !== parsed.jlpt) continue;

      const entryMatchesTerm =
        Boolean(term) &&
        (e[1] === term ||
          e[2] === term ||
          (romajiKana && e[2] === romajiKana));

      for (const ex of e[8]) {
        const jp = ex[0];
        const en = ex[1];
        if (!jp || seenJp.has(jp)) continue;

        let score = 0;
        let highlight = ex[2] || e[1];

        if (!term) {
          score = 40 + (e[4] === 1 ? 20 : 0);
        } else if (entryMatchesTerm) {
          score = 160;
          highlight = e[1];
        } else if (jp.includes(term)) {
          score = 135;
          highlight = term;
        } else if (romajiKana && romajiKana.length >= 2 && jp.includes(romajiKana)) {
          score = 115;
          highlight = romajiKana;
        } else if (termLower.length >= 3 && en && en.toLowerCase().includes(termLower)) {
          score = 90;
        }

        if (score > 0) {
          if (e[4] === 1) score += 15;
          if (jp.length >= 10 && jp.length <= 42) score += 10;
          seenJp.add(jp);
          hits.push({
            score,
            item: {
              jp,
              en,
              highlightTerm: highlight,
              headword: e[1],
              reading: e[2],
              jlpt,
            },
          });
          if (hits.length >= 140) break;
        }
      }
      if (hits.length >= 140) break;
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, limit).map((h) => h.item);
  }

  /**
   * Samples clean Kanji+Reading+Pitch+Example items directly from the offline 219k JMdict bundle
   * to power Kanji Reading Blitz, Pitch Accent Dojo, and Sentence Scramble.
   */
  sampleGameVocab(opts?: {
    jlpt?: JlptLevel | 'all';
    limit?: number;
    requirePitch?: boolean;
    requireExamples?: boolean;
  }): Array<{
    id: string;
    headword: string;
    reading: string;
    jlpt: JlptLevel;
    pitch: number[];
    meaning: string;
    exampleJp?: string;
    exampleEn?: string;
  }> {
    if (!this.meta.loaded || this.entries.length === 0) return [];
    const targetJlpt = opts?.jlpt || 'all';
    const limit = Math.max(8, Math.min(80, opts?.limit ?? 36));
    const requirePitch = Boolean(opts?.requirePitch);
    const requireExamples = Boolean(opts?.requireExamples);

    const candidates: RawVocabTuple[] = [];
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const hw = e[1];
      const rd = e[2];
      const lvl = normalizeJlpt(e[5]);
      if (!hw || !rd || hw.length > 6 || rd.length < 2 || rd.length > 10) continue;
      if (!KANJI_RE.test(hw)) continue;
      if (targetJlpt !== 'all') {
        if (lvl !== targetJlpt) continue;
      } else if (lvl === 'other' && e[4] !== 1) {
        continue;
      }
      if (requirePitch && (!e[6] || e[6].length === 0)) continue;
      if (requireExamples && (!e[8] || e[8].length === 0)) continue;
      if (!e[7] || e[7].length === 0 || !e[7][0][1]?.length) continue;
      candidates.push(e);
    }

    // Fisher-Yates partial shuffle for unbiased random game rounds
    const out: Array<{
      id: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      pitch: number[];
      meaning: string;
      exampleJp?: string;
      exampleEn?: string;
    }> = [];
    const pool = [...candidates];
    for (let i = pool.length - 1; i > 0 && out.length < limit; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
      const e = pool[i];
      const ex = e[8]?.[0];
      out.push({
        id: e[0],
        headword: e[1],
        reading: e[2],
        jlpt: normalizeJlpt(e[5]),
        pitch: e[6] || [],
        meaning: e[7][0][1].slice(0, 3).join('; '),
        exampleJp: ex ? ex[0] : undefined,
        exampleEn: ex ? ex[1] : undefined,
      });
    }
    return out;
  }

  /**
   * Splits a Japanese sentence into 4-7 natural phrase chunks (bunsetsu-like tiles)
   * using Kuromoji so Sentence Scramble creates authentic grammar-order puzzles.
   */
  chunkSentenceForScramble(sentence: string, tokenizer: TokenizerLike | null): string[] {
    const clean = (sentence || '').replace(/\s+/g, '').trim();
    if (!clean) return [];
    if (!tokenizer) {
      return clean.split(/(?<=[、。！？はがをにでともへ])/).filter((p) => p.length > 0);
    }
    const tokens = tokenizer.tokenize(clean);
    const chunks: string[] = [];
    for (const tok of tokens) {
      const surf = tok.surface_form;
      if (!surf) continue;
      const attachToPrev =
        chunks.length > 0 &&
        (tok.pos === '助詞' ||
          tok.pos === '助動詞' ||
          tok.pos === '記号' ||
          tok.pos_detail_1 === '接尾' ||
          tok.pos_detail_1 === '非自立');
      if (attachToPrev) {
        chunks[chunks.length - 1] += surf;
      } else {
        chunks.push(surf);
      }
    }
    // Merge very short adjacent chunks if we have > 7 tiles so gameplay feels crisp
    while (chunks.length > 7) {
      let bestIdx = 0;
      let minLen = Infinity;
      for (let i = 0; i < chunks.length - 1; i++) {
        const len = chunks[i].length + chunks[i + 1].length;
        if (len < minLen) {
          minLen = len;
          bestIdx = i;
        }
      }
      chunks.splice(bestIdx, 2, chunks[bestIdx] + chunks[bestIdx + 1]);
    }
    return chunks;
  }

  /**
   * Builds authentic Japanese Ruby HTML (`<ruby>指示<rt>しじ</rt></ruby>されたとおりに<ruby>進<rt>すす</rt></ruby>んでください。`)
   * AND Anki bracket furigana (`指示[しじ]されたとおりに 進[すす]んでください。`) with smart okurigana stripping,
   * highlighting the target word in warm amber (`ttsu-target`) just like Core10k Anki templates.
   */
  buildSentenceFurigana(
    sentence: string,
    targetWord: string,
    targetReading: string,
    tokenizer: TokenizerLike | null
  ): { rubyHtml: string; ankiBracket: string } {
    const clean = (sentence || '').trim();
    if (!clean) return { rubyHtml: '', ankiBracket: '' };

    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const formatToken = (surface: string, hiraReading: string): { ruby: string; bracket: string } => {
      if (!KANJI_RE.test(surface) || !hiraReading || hiraReading === surface) {
        return { ruby: esc(surface), bracket: surface };
      }
      // Strip matching leading & trailing okurigana so furigana sits ONLY above Kanji characters
      let surf = surface;
      let rd = katakanaToHiragana(hiraReading);
      let prefix = '';
      let suffix = '';
      while (surf.length > 0 && rd.length > 0 && !KANJI_RE.test(surf[0]) && surf[0] === rd[0]) {
        prefix += surf[0];
        surf = surf.slice(1);
        rd = rd.slice(1);
      }
      while (
        surf.length > 0 &&
        rd.length > 0 &&
        !KANJI_RE.test(surf[surf.length - 1]) &&
        surf[surf.length - 1] === rd[rd.length - 1]
      ) {
        suffix = surf[surf.length - 1] + suffix;
        surf = surf.slice(0, -1);
        rd = rd.slice(0, -1);
      }
      if (!surf || !rd || !KANJI_RE.test(surf)) {
        return { ruby: esc(surface), bracket: surface };
      }
      return {
        ruby: `${esc(prefix)}<ruby>${esc(surf)}<rt>${esc(rd)}</rt></ruby>${esc(suffix)}`,
        bracket: `${prefix}${surf}[${rd}]${suffix}`,
      };
    };

    const tokenizeSlice = (slice: string): { ruby: string; bracket: string } => {
      if (!slice) return { ruby: '', bracket: '' };
      if (!tokenizer) return { ruby: esc(slice), bracket: slice };
      const tokens = tokenizer.tokenize(slice);
      let ruby = '';
      let bracket = '';
      for (const tok of tokens) {
        const surf = tok.surface_form || '';
        const rd = tok.reading && tok.reading !== '*' ? katakanaToHiragana(tok.reading) : '';
        const f = formatToken(surf, rd);
        ruby += f.ruby;
        // Anki's {{furigana:}} filter expects a space before kanji[reading] when preceded by non-space
        if (f.bracket.includes('[') && bracket.length > 0 && !bracket.endsWith(' ')) {
          bracket += ' ' + f.bracket;
        } else {
          bracket += f.bracket;
        }
      }
      return { ruby, bracket };
    };

    const target = (targetWord || '').trim();
    const targetIdx = target ? clean.indexOf(target) : -1;
    if (targetIdx < 0) {
      const full = tokenizeSlice(clean);
      return { rubyHtml: full.ruby, ankiBracket: full.bracket };
    }

    const before = tokenizeSlice(clean.slice(0, targetIdx));
    const after = tokenizeSlice(clean.slice(targetIdx + target.length));
    const targetFmt = targetReading
      ? formatToken(target, katakanaToHiragana(targetReading))
      : tokenizeSlice(target);

    const rubyHtml = `${before.ruby}<span class="ttsu-target" style="color:#b86b2b;">${targetFmt.ruby}</span>${after.ruby}`;
    const targetB = targetFmt.bracket;
    const midSpace = targetB.includes('[') && before.bracket.length > 0 && !before.bracket.endsWith(' ') ? ' ' : '';
    const ankiBracket = `${before.bracket}${midSpace}<span class="ttsu-target" style="color:#b86b2b;">${targetB}</span>${after.bracket}`;

    return { rubyHtml, ankiBracket };
  }

  /**
   * Researches and extracts high-frequency useful vocabulary & collocation phrases
   * directly from real Bunpro/DoJG grammar example sentences using Kuromoji + 219k JMdict.
   */
  extractGrammarCollocations(
    examples: Array<{ jp: string; en?: string; highlight?: string }>,
    grammarHeadword: string,
    tokenizer: TokenizerLike | null
  ): Array<{
    id: string;
    headword: string;
    reading: string;
    jlpt: JlptLevel;
    common: boolean;
    meaning: string;
    pitch: number[];
    posVi: string;
    posEn: string;
    collocationPhrase: string;
    exampleJp: string;
    exampleEn: string;
  }> {
    if (!this.meta.loaded || !tokenizer || !examples || examples.length === 0) return [];
    const cleanGrammar = (grammarHeadword || '').replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');

    const posLabel = (pos: string, pos1: string): [string, string] => {
      if (pos === '動詞') return ['Động từ', 'Verb'];
      if (pos === '形容詞') return ['Tính từ い', 'i-Adj'];
      if (pos === '名詞' && pos1 === '形容動詞語幹') return ['Tính từ な', 'na-Adj'];
      if (pos === '副詞') return ['Phó từ', 'Adverb'];
      return ['Danh từ', 'Noun'];
    };

    const SKIP_WORDS = new Set([
      'こと', 'もの', 'ところ', 'ため', 'よう', 'これ', 'それ', 'あれ', '私', 'わたし', '彼', '彼女',
      'あなた', '人', '今', '今日', '昨日', '明日', 'する', 'いる', 'ある', 'なる', 'できる', 'いう',
      '思う', '行く', '来る', '見る', 'の', 'ん', 'はず', 'わけ', 'まま',
    ]);

    const candidateMap = new Map<
      string,
      {
        id: string;
        headword: string;
        reading: string;
        jlpt: JlptLevel;
        common: boolean;
        meaning: string;
        pitch: number[];
        posVi: string;
        posEn: string;
        collocationPhrase: string;
        exampleJp: string;
        exampleEn: string;
        score: number;
      }
    >();

    for (const ex of examples.slice(0, 8)) {
      const sent = (ex.jp || '').trim();
      if (!sent) continue;
      const targetStr = (ex.highlight || cleanGrammar).trim();
      const targetIdx = targetStr ? sent.indexOf(targetStr) : -1;
      const tokens = tokenizer.tokenize(sent);

      let cursor = 0;
      for (const tok of tokens) {
        const surf = tok.surface_form || '';
        const tokStart = sent.indexOf(surf, cursor);
        if (tokStart >= 0) cursor = tokStart + surf.length;
        const pos = tok.pos || '';
        const pos1 = tok.pos_detail_1 || '';
        if (
          pos !== '動詞' &&
          pos !== '形容詞' &&
          pos !== '副詞' &&
          !(pos === '名詞' && (pos1 === '一般' || pos1 === 'サ変接続' || pos1 === '形容動詞語幹'))
        ) {
          continue;
        }
        const base = tok.basic_form && tok.basic_form !== '*' ? tok.basic_form : surf;
        if (!base || base.length < 2 || SKIP_WORDS.has(base)) continue;
        if (cleanGrammar && (cleanGrammar.includes(base) || base.includes(cleanGrammar))) continue;

        const idxs = this.lookupIndex.get(base) || this.lookupIndex.get(surf);
        if (!idxs || idxs.length === 0) continue;

        // Pick best JMdict entry (prefer common + JLPT)
        let bestEntry: RawVocabTuple | null = null;
        let bestRank = -1;
        for (const i of idxs) {
          const e = this.entries[i];
          if (!e) continue;
          const jlpt = normalizeJlpt(e[5]);
          const r = (e[4] ? 10 : 0) + JLPT_SORT_WEIGHT[jlpt] * 2 + (e[1] === base ? 4 : 0);
          if (r > bestRank) {
            bestRank = r;
            bestEntry = e;
          }
        }
        if (!bestEntry) continue;

        const jlpt = normalizeJlpt(bestEntry[5]);
        const meaning = (bestEntry[7]?.[0]?.[1] || []).slice(0, 3).join('; ');
        if (!meaning) continue;

        // Score higher if word sits right before the grammar target (true collocation!)
        const distToTarget =
          targetIdx >= 0 && tokStart >= 0 ? targetIdx - (tokStart + surf.length) : 99;
        const isDirectCollocate = distToTarget >= 0 && distToTarget <= 4;
        const score =
          (isDirectCollocate ? 14 : 0) +
          (bestEntry[4] ? 8 : 0) +
          (jlpt !== 'other' ? 5 : 0) +
          (KANJI_RE.test(bestEntry[1]) ? 3 : 0);

        const [posVi, posEn] = posLabel(pos, pos1);
        const collocationPhrase =
          isDirectCollocate && targetIdx >= 0
            ? sent.slice(tokStart, Math.min(sent.length, targetIdx + targetStr.length))
            : targetStr
              ? `${surf}…${targetStr}`
              : surf;

        const prev = candidateMap.get(bestEntry[0]);
        if (!prev || score > prev.score) {
          candidateMap.set(bestEntry[0], {
            id: bestEntry[0],
            headword: bestEntry[1],
            reading: bestEntry[2],
            jlpt,
            common: Boolean(bestEntry[4]),
            meaning,
            pitch: bestEntry[6] || [],
            posVi,
            posEn,
            collocationPhrase,
            exampleJp: sent,
            exampleEn: ex.en || '',
            score,
          });
        }
      }
    }

    return [...candidateMap.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map(({ score: _s, ...rest }) => rest);
  }
}
