import {
  COLLOQUIAL_RULES,
  generateNormalizedForms,
  hasValidPredicateBefore,
  hasValidTePrecedingContext,
  type KuromojiToken,
} from './deinflector';
import type { LoadedDictionary } from './yomitanCore';
import type {
  AnalyzePageSentenceInput,
  GrammarEntryDetail,
  GrammarMatchOccurrence,
  GrammarPointResult,
  JlptLevel,
  PageAnalysisResult,
  PatternBinding,
} from './types';

export interface TokenizerLike {
  tokenize(text: string): KuromojiToken[];
}

interface CandidateSpan {
  entryKey: string;
  matchedText: string;
  startOffset: number;
  endOffset: number;
  tokenStart: number;
  tokenEnd: number;
  priority: number;
  isBasicParticle: boolean;
  normalizedFrom?: string;
}

const GRAMMAR_FRIENDLY_POS = new Set(['助詞', '助動詞', '接続詞', '副詞', '連体詞', '感動詞']);

function passesPosSanity(tokens: KuromojiToken[], binding: PatternBinding): boolean {
  const first = tokens[0];
  if (!first) return false;

  if (tokens.length >= 2) {
    const allProperOrNum = tokens.every(
      (t) => t.pos === '名詞' && (t.pos_detail_1 === '固有名詞' || t.pos_detail_1 === '数')
    );
    if (allProperOrNum) return false;

    if (
      tokens.length === 2 &&
      tokens[0].pos === '動詞' &&
      tokens[0].pos_detail_1 === '自立' &&
      (tokens[1].surface_form === 'た' ||
        tokens[1].surface_form === 'だ' ||
        tokens[1].surface_form === 'て' ||
        tokens[1].surface_form === 'で' ||
        tokens[1].basic_form === 'ます') &&
      binding.pattern === tokens[0].basic_form
    ) {
      return false;
    }

    if (binding.pattern.length <= 2 && binding.isKanaOnly) {
      const hasGrammarPos = tokens.some(
        (t) =>
          GRAMMAR_FRIENDLY_POS.has(t.pos) ||
          (t.pos === '名詞' && (t.pos_detail_1 === '非自立' || t.pos_detail_1 === '接尾')) ||
          (t.pos === '動詞' && t.pos_detail_1 === '非自立')
      );
      if (!hasGrammarPos) return false;
    }
    return true;
  }

  if (binding.isBasicParticle) {
    return first.pos === '助詞' || first.pos === '助動詞';
  }

  if (first.pos === '記号' || first.pos === 'フィラー') return false;
  if (first.pos === '名詞') {
    if (
      first.pos_detail_1 === '非自立' ||
      first.pos_detail_1 === '副詞可能' ||
      first.pos_detail_1 === '接続詞的'
    ) {
      return binding.pattern.length >= 2;
    }
    return false;
  }

  if (first.pos === '動詞') {
    if (first.pos_detail_1 === '非自立' || first.pos_detail_1 === '接尾') {
      return binding.pattern.length >= 2;
    }
    return false;
  }

  if (first.pos === '形容詞') {
    return first.pos_detail_1 === '非自立' || first.pos_detail_1 === '接尾';
  }

  if (GRAMMAR_FRIENDLY_POS.has(first.pos)) {
    return true;
  }

  return false;
}

export class CoreGrammarEngine {
  protected tokenizer: TokenizerLike | null = null;
  protected dict: LoadedDictionary | null = null;

  setTokenizer(tokenizer: TokenizerLike): void {
    this.tokenizer = tokenizer;
  }

  setDictionary(dict: LoadedDictionary): void {
    this.dict = dict;
  }

  getDictionary(): LoadedDictionary | null {
    return this.dict;
  }

  getTokenizer(): TokenizerLike | null {
    return this.tokenizer;
  }

  findGrammarAtStart(textSlice: string): {
    key: string;
    headword: string;
    jlpt: JlptLevel;
    shortMeaning: string;
  } | null {
    if (!this.tokenizer || !this.dict || !textSlice.trim()) return null;
    const matches = this.analyzeSentence(textSlice.slice(0, 24));
    const hit = matches.find((m) => m.startOffset === 0 && !m.isBasicParticle);
    if (!hit) return null;
    const entry = this.dict.entries.get(hit.entryKey);
    if (!entry) return null;
    const canonical =
      entry.crossrefTarget && !entry.sources.length && this.dict.entries.has(entry.crossrefTarget)
        ? this.dict.entries.get(entry.crossrefTarget)!
        : entry;
    return {
      key: canonical.key,
      headword: canonical.headword,
      jlpt: canonical.jlpt,
      shortMeaning: canonical.shortMeaning,
    };
  }

  async getEntryDetail(key: string): Promise<GrammarEntryDetail | null> {
    if (!this.dict) return null;
    return this.dict.getEntryDetail(key);
  }

  searchDictionary(
    query: string,
    limit = 30
  ): Array<{
    key: string;
    headword: string;
    reading: string;
    jlpt: JlptLevel;
    shortMeaning: string;
    sources: string[];
  }> {
    if (!this.dict) return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const exact: Array<{
      score: number;
      item: ReturnType<CoreGrammarEngine['searchDictionary']>[number];
    }> = [];
    for (const entry of this.dict.entries.values()) {
      const hw = entry.headword.toLowerCase();
      const rd = entry.reading.toLowerCase();
      const mn = entry.shortMeaning.toLowerCase();
      let score = 0;
      if (hw === q || rd === q) score = 100;
      else if (hw.startsWith(q) || rd.startsWith(q)) score = 70;
      else if (hw.includes(q) || rd.includes(q)) score = 50;
      else if (mn.includes(q)) score = 30;
      if (score > 0) {
        if (!entry.crossrefTarget) score += 10;
        if (entry.jlpt !== 'other') score += 5;
        exact.push({
          score,
          item: {
            key: entry.key,
            headword: entry.headword,
            reading: entry.reading,
            jlpt: entry.jlpt,
            shortMeaning: entry.shortMeaning,
            sources: entry.sources,
          },
        });
      }
    }

    exact.sort((a, b) => b.score - a.score || a.item.headword.length - b.item.headword.length);
    return exact.slice(0, limit).map((e) => e.item);
  }

  analyzePage(sentences: AnalyzePageSentenceInput[]): PageAnalysisResult {
    const startTime = performance.now();
    const jlptCounts: Record<JlptLevel, number> = {
      N1: 0,
      N2: 0,
      N3: 0,
      N4: 0,
      N5: 0,
      other: 0,
    };

    if (!this.tokenizer || !this.dict) {
      return {
        totalMatches: 0,
        uniqueGrammarCount: 0,
        basicParticleCount: 0,
        jlptCounts,
        grammarPoints: [],
        basicParticles: [],
        elapsedMs: 0,
      };
    }

    const groupedGrammar = new Map<string, GrammarPointResult>();
    const groupedBasic = new Map<string, GrammarPointResult>();
    let totalMatches = 0;
    let occurrenceSeq = 0;

    for (const sent of sentences) {
      if (!sent.text || !sent.text.trim()) continue;
      const matches = this.analyzeSentence(sent.text);

      for (const m of matches) {
        const entry = this.dict.entries.get(m.entryKey);
        if (!entry) continue;

        const canonicalEntry =
          entry.crossrefTarget && !entry.sources.length && this.dict.entries.has(entry.crossrefTarget)
            ? this.dict.entries.get(entry.crossrefTarget)!
            : entry;

        const occ: GrammarMatchOccurrence = {
          id: `occ-${++occurrenceSeq}`,
          sentenceIndex: sent.index,
          sentenceText: sent.text,
          matchedText: m.matchedText,
          startOffset: m.startOffset,
          endOffset: m.endOffset,
          pageStart: sent.pageStart + m.startOffset,
          pageEnd: sent.pageStart + m.endOffset,
          normalizedFrom: m.normalizedFrom,
        };

        const targetMap = m.isBasicParticle ? groupedBasic : groupedGrammar;
        const existing = targetMap.get(canonicalEntry.key);
        if (existing) {
          existing.occurrences.push(occ);
        } else {
          targetMap.set(canonicalEntry.key, {
            key: canonicalEntry.key,
            headword: canonicalEntry.headword,
            reading: canonicalEntry.reading,
            jlpt: canonicalEntry.jlpt,
            sources: canonicalEntry.sources,
            shortMeaning: canonicalEntry.shortMeaning,
            isBasicParticle: m.isBasicParticle,
            occurrences: [occ],
          });
        }

        if (!m.isBasicParticle) {
          totalMatches++;
        }
      }
    }

    const grammarPoints = Array.from(groupedGrammar.values());
    const basicParticles = Array.from(groupedBasic.values());

    for (const gp of grammarPoints) {
      jlptCounts[gp.jlpt] = (jlptCounts[gp.jlpt] || 0) + 1;
    }

    const elapsedMs = Math.round(performance.now() - startTime);

    return {
      totalMatches,
      uniqueGrammarCount: grammarPoints.length,
      basicParticleCount: basicParticles.length,
      jlptCounts,
      grammarPoints,
      basicParticles,
      elapsedMs,
    };
  }

  private analyzeSentence(sentence: string): CandidateSpan[] {
    if (!this.tokenizer || !this.dict) return [];

    const tokens = this.tokenizer.tokenize(sentence);
    if (tokens.length === 0) return [];

    const tokenStarts: number[] = [];
    const tokenEnds: number[] = [];
    let cursor = 0;
    for (let i = 0; i < tokens.length; i++) {
      const idx = sentence.indexOf(tokens[i].surface_form, cursor);
      const start = idx >= 0 ? idx : cursor;
      const end = start + tokens[i].surface_form.length;
      tokenStarts.push(start);
      tokenEnds.push(end);
      cursor = end;
    }

    const candidates: CandidateSpan[] = [];
    const MAX_WINDOW_TOKENS = 9;
    const maxLen = Math.min(this.dict.maxPatternLength + 4, 24);

    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].pos === '記号') continue;

      let charLen = 0;
      const maxJ = Math.min(tokens.length, i + MAX_WINDOW_TOKENS);

      for (let j = i; j < maxJ; j++) {
        if (tokens[j].pos === '記号') break;
        charLen += tokens[j].surface_form.length;
        if (charLen > maxLen) break;

        const slice = tokens.slice(i, j + 1);
        const forms = generateNormalizedForms(slice);
        const surfaceStr = forms[0];

        let bestBinding: PatternBinding | null = null;
        let matchedForm = surfaceStr;

        for (const form of forms) {
          const bindings = this.dict.patternMap.get(form);
          if (!bindings || bindings.length === 0) continue;

          for (const b of bindings) {
            if (b.requiresTeContext && !hasValidTePrecedingContext(tokens, i)) {
              continue;
            }
            if (!passesPosSanity(slice, b)) {
              continue;
            }
            bestBinding = b;
            matchedForm = form;
            break;
          }
          if (bestBinding !== null) break;
        }

        if (bestBinding !== null) {
          const picked: PatternBinding = bestBinding;
          candidates.push({
            entryKey: picked.entryKey,
            matchedText: sentence.slice(tokenStarts[i], tokenEnds[j]),
            startOffset: tokenStarts[i],
            endOffset: tokenEnds[j],
            tokenStart: i,
            tokenEnd: j,
            priority: picked.priority,
            isBasicParticle: picked.isBasicParticle,
            normalizedFrom: matchedForm !== surfaceStr ? matchedForm : undefined,
          });
        }
      }

      const rest = sentence.slice(tokenStarts[i]);
      for (const rule of COLLOQUIAL_RULES) {
        if (rule.requiresPredicateBefore && !hasValidPredicateBefore(tokens, i)) {
          continue;
        }
        const m = rest.match(rule.regex);
        if (!m) continue;

        const matchStart = tokenStarts[i];
        const matchEnd = matchStart + m[0].length;
        let targetBinding: PatternBinding | null = null;
        for (const target of rule.canonicalTargets) {
          const list = this.dict.patternMap.get(target);
          if (list && list.length > 0) {
            targetBinding = list[0];
            break;
          }
        }
        if (targetBinding) {
          candidates.push({
            entryKey: targetBinding.entryKey,
            matchedText: m[0],
            startOffset: matchStart,
            endOffset: matchEnd,
            tokenStart: i,
            tokenEnd: i,
            priority: targetBinding.priority + 12,
            isBasicParticle: false,
            normalizedFrom: rule.label,
          });
        }
      }
    }

    const primaryCandidates = candidates.filter((c) => !c.isBasicParticle);
    const basicCandidates = candidates.filter((c) => c.isBasicParticle);

    primaryCandidates.sort((a, b) => {
      const lenDiff = b.endOffset - b.startOffset - (a.endOffset - a.startOffset);
      if (lenDiff !== 0) return lenDiff;
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.startOffset - b.startOffset;
    });

    const occupied = new Uint8Array(sentence.length);
    const selected: CandidateSpan[] = [];

    const isFree = (start: number, end: number) => {
      for (let k = start; k < end; k++) {
        if (occupied[k]) return false;
      }
      return true;
    };

    const markUsed = (start: number, end: number) => {
      for (let k = start; k < end; k++) {
        occupied[k] = 1;
      }
    };

    for (const c of primaryCandidates) {
      if (isFree(c.startOffset, c.endOffset)) {
        markUsed(c.startOffset, c.endOffset);
        selected.push(c);
      }
    }

    basicCandidates.sort((a, b) => a.startOffset - b.startOffset || b.priority - a.priority);
    for (const c of basicCandidates) {
      if (isFree(c.startOffset, c.endOffset)) {
        markUsed(c.startOffset, c.endOffset);
        selected.push(c);
      }
    }

    selected.sort((a, b) => a.startOffset - b.startOffset);
    return selected;
  }

  sampleGameGrammar(
    jlpt: JlptLevel | 'all' = 'all',
    limit = 32
  ): Array<{
    key: string;
    headword: string;
    reading: string;
    jlpt: JlptLevel;
    shortMeaning: string;
  }> {
    if (!this.dict) return [];
    const candidates: Array<{
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      shortMeaning: string;
    }> = [];
    for (const entry of this.dict.entries.values()) {
      if (entry.crossrefTarget) continue;
      if (!entry.shortMeaning || entry.shortMeaning.trim().length < 4) continue;
      if (entry.headword.length < 2 || entry.headword.length > 14) continue;
      if (jlpt !== 'all') {
        if (entry.jlpt !== jlpt) continue;
      } else if (entry.jlpt === 'other') {
        continue;
      }
      candidates.push({
        key: entry.key,
        headword: entry.headword,
        reading: entry.reading,
        jlpt: entry.jlpt,
        shortMeaning: entry.shortMeaning.trim().slice(0, 120),
      });
    }
    const out: typeof candidates = [];
    const pool = [...candidates];
    const maxCount = Math.max(8, Math.min(80, limit));
    for (let i = pool.length - 1; i > 0 && out.length < maxCount; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
      out.push(pool[i]);
    }
    return out;
  }

  /**
   * Lists JLPT grammar entries (N5-N1) for the Bunpro-style JLPT Grammar Library,
   * prioritizing entries backed by Bunpro Grammar Reference & DoJG.
   */
  listJlptGrammar(opts?: {
    jlpt?: JlptLevel | 'all';
    query?: string;
    bunproOnly?: boolean;
  }): {
    items: Array<{
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      shortMeaning: string;
      sources: string[];
      hasBunpro: boolean;
    }>;
    counts: Record<JlptLevel, number>;
  } {
    const counts: Record<JlptLevel, number> = {
      N5: 0,
      N4: 0,
      N3: 0,
      N2: 0,
      N1: 0,
      other: 0,
    };
    if (!this.dict) return { items: [], counts };

    const targetJlpt = opts?.jlpt || 'all';
    const q = (opts?.query || '').trim().toLowerCase();
    const bunproOnly = Boolean(opts?.bunproOnly);

    const items: Array<{
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      shortMeaning: string;
      sources: string[];
      hasBunpro: boolean;
    }> = [];

    const seenHeadwordLevel = new Set<string>();
    for (const entry of this.dict.entries.values()) {
      if (entry.crossrefTarget) continue;
      if (!entry.headword || entry.headword.length > 22) continue;
      const hasBunpro = entry.sources.some((s) => s.includes('Bunpro'));
      const dedupKey = `${entry.jlpt}:${entry.headword}`;
      if (seenHeadwordLevel.has(dedupKey)) continue;
      seenHeadwordLevel.add(dedupKey);

      counts[entry.jlpt] = (counts[entry.jlpt] || 0) + 1;

      if (targetJlpt !== 'all') {
        if (entry.jlpt !== targetJlpt) continue;
      } else if (entry.jlpt === 'other') {
        continue;
      }
      if (bunproOnly && !hasBunpro) continue;

      if (q) {
        const hit =
          entry.headword.toLowerCase().includes(q) ||
          entry.reading.toLowerCase().includes(q) ||
          entry.shortMeaning.toLowerCase().includes(q);
        if (!hit) continue;
      }

      items.push({
        key: entry.key,
        headword: entry.headword,
        reading: entry.reading,
        jlpt: entry.jlpt,
        shortMeaning: entry.shortMeaning,
        sources: entry.sources,
        hasBunpro,
      });
    }

    const jlptOrder: Record<JlptLevel, number> = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5, other: 6 };
    items.sort((a, b) => {
      if (targetJlpt === 'all' && jlptOrder[a.jlpt] !== jlptOrder[b.jlpt]) {
        return jlptOrder[a.jlpt] - jlptOrder[b.jlpt];
      }
      if (a.hasBunpro !== b.hasBunpro) return a.hasBunpro ? -1 : 1;
      if (b.sources.length !== a.sources.length) return b.sources.length - a.sources.length;
      return a.headword.localeCompare(b.headword, 'ja');
    });

    return { items, counts };
  }

  /**
   * Builds authentic Bunpro-style Fill-in-the-Blank Cloze Drill questions using real
   * Bunpro Grammar Reference & DoJG Japanese example sentences stored offline in Bee's Dictionary.
   */
  async getBunproClozePool(opts?: {
    jlpt?: JlptLevel | 'all';
    limit?: number;
    keys?: string[];
  }): Promise<
    Array<{
      id: string;
      grammarKey: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      meaning: string;
      structure: string;
      nuanceHint: string;
      sentenceJp: string;
      sentenceEn: string;
      clozePrompt: string;
      blankAnswer: string;
      acceptedAnswers: string[];
      distractors: string[];
      source: string;
    }>
  > {
    if (!this.dict) return [];
    const targetJlpt = opts?.jlpt || 'all';
    const limit = Math.max(4, Math.min(30, opts?.limit ?? 12));

    const allJlpt = this.listJlptGrammar({ jlpt: targetJlpt });
    let candidateEntries = allJlpt.items;
    if (opts?.keys && opts.keys.length > 0) {
      const kSet = new Set(opts.keys);
      const filtered = candidateEntries.filter((x) => kSet.has(x.key));
      if (filtered.length > 0) candidateEntries = filtered;
    }
    if (candidateEntries.length === 0) return [];

    // Prioritize Bunpro-backed entries & shuffle for variety
    const bunproSet = candidateEntries.filter((e) => e.hasBunpro);
    const otherSet = candidateEntries.filter((e) => !e.hasBunpro);
    const shuffle = <T,>(arr: T[]): T[] => {
      const c = [...arr];
      for (let i = c.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [c[i], c[j]] = [c[j], c[i]];
      }
      return c;
    };
    const orderedCandidates = [...shuffle(bunproSet), ...shuffle(otherSet)];

    const extractText = (n: unknown, maxLen = 300): string => {
      if (n == null) return '';
      if (typeof n === 'string' || typeof n === 'number') return String(n);
      if (Array.isArray(n)) {
        let out = '';
        for (const c of n) {
          out += extractText(c, maxLen - out.length);
          if (out.length >= maxLen) break;
        }
        return out;
      }
      if (typeof n === 'object') {
        const o = n as Record<string, unknown>;
        if (o.content !== undefined) return extractText(o.content, maxLen);
      }
      return '';
    };

    const extractHl = (n: unknown): string => {
      if (!n) return '';
      if (Array.isArray(n)) {
        for (const c of n) {
          const r = extractHl(c);
          if (r) return r;
        }
        return '';
      }
      if (typeof n === 'object') {
        const o = n as Record<string, unknown>;
        const d = o.data as Record<string, string> | undefined;
        if (d && ('hl' in d || 'highlight' in d)) return extractText(o.content, 40).trim();
        if (o.content !== undefined) return extractHl(o.content);
      }
      return '';
    };

    const toHiragana = (s: string) =>
      s.replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

    const results: Array<{
      id: string;
      grammarKey: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      meaning: string;
      structure: string;
      nuanceHint: string;
      sentenceJp: string;
      sentenceEn: string;
      clozePrompt: string;
      blankAnswer: string;
      acceptedAnswers: string[];
      distractors: string[];
      source: string;
    }> = [];

    const maxInspect = Math.min(orderedCandidates.length, limit * 4);
    for (let i = 0; i < maxInspect && results.length < limit; i++) {
      const cand = orderedCandidates[i];
      const detail = await this.dict.getEntryDetail(cand.key);
      if (!detail) continue;

      let structure = '';
      let nuance = '';
      const examples: Array<{ jp: string; en: string; hl: string; src: string }> = [];

      const walk = (node: unknown, src: string) => {
        if (!node) return;
        if (Array.isArray(node)) {
          for (let k = 0; k < node.length; k++) {
            const cur = node[k];
            if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
              const obj = cur as Record<string, unknown>;
              const d = obj.data as Record<string, string> | undefined;
              if (obj.tag === 'div' && (!d || Object.keys(d).length === 0)) {
                const txt = extractText(obj.content, 200).trim();
                const jpCnt = (txt.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/g) || []).length;
                if (txt.length >= 8 && txt.length <= 120 && jpCnt / txt.length >= 0.55) {
                  const next = node[k + 1] as Record<string, unknown> | undefined;
                  const nd = next?.data as Record<string, string> | undefined;
                  let en = '';
                  if (next && nd && ('proseTranslation' in nd || 'en' in nd)) {
                    en = extractText(next.content, 240).trim();
                    k++;
                  }
                  examples.push({ jp: txt, en, hl: extractHl(obj.content), src });
                  continue;
                }
              }
            }
            walk(cur, src);
          }
          return;
        }
        if (typeof node !== 'object') return;
        const obj = node as Record<string, unknown>;
        const d = obj.data as Record<string, string> | undefined;

        if (obj.tag === 'details') {
          let nextSrc = src;
          const findSrc = (x: unknown): string => {
            if (!x) return '';
            if (Array.isArray(x)) {
              for (const c of x) {
                const r = findSrc(c);
                if (r) return r;
              }
              return '';
            }
            if (typeof x === 'object') {
              const o = x as Record<string, unknown>;
              const od = o.data as Record<string, string> | undefined;
              if (od && 'sourceName' in od) return extractText(o.content, 80).trim();
              if (o.content !== undefined) return findSrc(o.content);
            }
            return '';
          };
          const f = findSrc(obj.content);
          if (f) nextSrc = f;
          walk(obj.content, nextSrc);
          return;
        }

        if (d) {
          if (('structure' in d || 'pattern' in d) && !structure) {
            structure = extractText(obj.content, 120).trim();
          }
          if (('prose' in d || 'proseTranslation' in d) && !nuance && src.includes('Bunpro')) {
            const t = extractText(obj.content, 260).trim();
            if (t.length >= 25 && /[A-Za-z]{4,}/.test(t)) nuance = t;
          }
          if ('example' in d) {
            let jp = '';
            let en = '';
            let hl = '';
            const scan = (x: unknown) => {
              if (!x) return;
              if (Array.isArray(x)) {
                x.forEach(scan);
                return;
              }
              if (typeof x !== 'object') return;
              const o = x as Record<string, unknown>;
              const od = o.data as Record<string, string> | undefined;
              if (od) {
                if ('ja' in od && !jp) {
                  jp = extractText(o.content, 200).trim();
                  hl = extractHl(o.content);
                } else if ('en' in od && !en) {
                  en = extractText(o.content, 240).trim();
                }
              }
              if (o.content !== undefined) scan(o.content);
            };
            scan(obj.content);
            if (jp.length >= 8 && jp.length <= 120) {
              examples.push({ jp, en, hl, src });
            }
            return;
          }
        }
        if (obj.content !== undefined) walk(obj.content, src);
      };

      for (const def of detail.definitions) {
        for (const g of def.glossary) walk(g, detail.sources?.[0] || 'Grammar');
      }

      // Find best example where target grammar span cleanly appears inside the Japanese sentence!
      const cleanHw = cand.headword.replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
      const cleanRd = (cand.reading || '').replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
      const probeTerms = Array.from(
        new Set(
          [
            cleanHw,
            cleanRd,
            cleanHw.length >= 3 ? cleanHw.slice(0, -1) : '',
            cleanRd.length >= 3 ? cleanRd.slice(0, -1) : '',
          ].filter((s) => s.length >= 2)
        )
      );

      let chosen: { jp: string; en: string; blank: string; start: number; end: number; src: string } | null = null;
      const sortedEx = [...examples].sort((a, b) => {
        const sc = (e: typeof a) =>
          (e.en ? 4 : 0) + (e.src.includes('Bunpro') ? 3 : 0) + (e.hl ? 2 : 0) + (e.jp.length <= 65 ? 1 : 0);
        return sc(b) - sc(a);
      });

      for (const ex of sortedEx) {
        const candidatesToFind = [ex.hl, ...probeTerms].filter((t) => t && t.length >= 2);
        for (const term of candidatesToFind) {
          const idx = ex.jp.indexOf(term);
          if (idx >= 0 && term.length < ex.jp.length - 3) {
            chosen = { jp: ex.jp, en: ex.en, blank: term, start: idx, end: idx + term.length, src: ex.src };
            break;
          }
        }
        if (chosen) break;
      }
      if (!chosen) continue;

      const clozePrompt = `${chosen.jp.slice(0, chosen.start)}［　　　］${chosen.jp.slice(chosen.end)}`;
      const acceptedSet = new Set<string>([
        chosen.blank,
        toHiragana(chosen.blank),
        cleanHw,
        toHiragana(cleanHw),
      ]);
      if (cleanRd) acceptedSet.add(toHiragana(cleanRd));

      // Pick 3 plausible same-JLPT-tier distractors
      const sameTier = shuffle(
        candidateEntries.filter(
          (o) =>
            o.key !== cand.key &&
            o.headword !== cand.headword &&
            o.headword !== chosen!.blank &&
            o.headword.length >= 2 &&
            o.headword.length <= 12
        )
      );
      const distractors: string[] = [];
      for (const d of sameTier) {
        const cleaned = d.headword.replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
        if (cleaned && cleaned !== chosen.blank && !distractors.includes(cleaned)) {
          distractors.push(cleaned);
        }
        if (distractors.length >= 3) break;
      }
      if (distractors.length < 3) continue;

      results.push({
        id: `bunpro-${cand.key}-${results.length}`,
        grammarKey: cand.key,
        headword: cand.headword,
        reading: cand.reading,
        jlpt: cand.jlpt,
        meaning: cand.shortMeaning || '',
        structure,
        nuanceHint: nuance || cand.shortMeaning || structure,
        sentenceJp: chosen.jp,
        sentenceEn: chosen.en,
        clozePrompt,
        blankAnswer: chosen.blank,
        acceptedAnswers: Array.from(acceptedSet).filter(Boolean),
        distractors,
        source: chosen.src,
      });
    }

    return results;
  }
}
