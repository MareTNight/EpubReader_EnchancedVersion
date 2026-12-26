import type { GrammarEntryDetail, JlptLevel } from '../types';

export interface RichGrammarExample {
  jp: string;
  en: string;
  highlight: string;
  source: string;
}

export interface RichGrammarRelated {
  label: string;
  query: string;
}

export interface RichGrammarView {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  summaryMeaning: string;
  structures: string[];
  explanationParagraphs: Array<{ text: string; source: string }>;
  cautions: Array<{ text: string; source: string }>;
  comparisons: Array<{ text: string; source: string }>;
  examples: RichGrammarExample[];
  relatedLinks: RichGrammarRelated[];
  sourceNames: string[];
  hasBunpro: boolean;
}

const HAS_JP_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
const HAS_EN_RE = /[A-Za-z]{3,}/;

const SOURCE_PRIORITY = [
  'Bunpro Grammar Reference',
  'DoJG 日本語文法辞典(全集)',
  'AIUEO JLPT Grammar',
  'Yokubi',
  'どんなときどう使う',
  'くらべてわかる',
  '日本語の森',
  '日本語文型辞典 英語版',
  'IMABI',
  'NINJAL',
];

function sourceRank(name: string): number {
  const idx = SOURCE_PRIORITY.findIndex((p) => name.includes(p));
  return idx >= 0 ? idx : 99;
}

function extractPlainText(node: unknown, maxLen = 600): string {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) {
    let out = '';
    for (const c of node) {
      out += extractPlainText(c, maxLen - out.length);
      if (out.length >= maxLen) break;
    }
    return out;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (obj.tag === 'br') return '\n';
    if (obj.content !== undefined) return extractPlainText(obj.content, maxLen);
  }
  return '';
}

function extractFirstHighlight(node: unknown): string {
  if (node == null) return '';
  if (Array.isArray(node)) {
    for (const c of node) {
      const h = extractFirstHighlight(c);
      if (h) return h;
    }
    return '';
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    const data = obj.data as Record<string, string> | undefined;
    if (data && ('hl' in data || 'highlight' in data)) {
      return extractPlainText(obj.content, 60).trim();
    }
    if (obj.content !== undefined) return extractFirstHighlight(obj.content);
  }
  return '';
}

function looksLikeJapaneseSentence(s: string): boolean {
  const clean = s.trim();
  if (clean.length < 6 || clean.length > 180) return false;
  if (!HAS_JP_RE.test(clean)) return false;
  // Must be mostly Japanese, not English with 1 Japanese word quoted
  const jpChars = (clean.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF。、！？「」]/g) || []).length;
  return jpChars / clean.length >= 0.55;
}

function looksLikeCaution(s: string): boolean {
  const low = s.toLowerCase();
  return (
    /\b(caution|warning|note that|be careful|cannot be used|can't be used|must not|avoid using|only used|not used with|restriction|impolite|rude|formal|literary|colloquial|written|spoken|do not confuse|incorrect|unnatural)\b/.test(
      low
    ) || /注意|使えない|使われない|硬い|書き言葉|話し言葉/.test(s)
  );
}

function looksLikeComparison(s: string, sourceName: string): boolean {
  if (sourceName.includes('くらべてわかる')) return true;
  const low = s.toLowerCase();
  return /\b(compared to|in contrast|unlike|similar to|difference between|whereas|as opposed to|instead of|vs\.|versus|synonym)\b/.test(
    low
  );
}

function cleanNoiseLine(s: string): boolean {
  const t = s.trim();
  if (!t || t.length < 10) return true;
  if (/^English translation\s*·/i.test(t)) return true;
  if (/^JLPT\s*N[1-5]$/i.test(t)) return true;
  if (/^Original text on the linked page/i.test(t)) return true;
  if (/^See also[:\s]/i.test(t)) return true;
  return false;
}

interface SourceBucket {
  name: string;
  prose: string[];
  cautions: string[];
  comparisons: string[];
  examples: RichGrammarExample[];
}

/**
 * Transforms Bee's Ultimate Grammar Dictionary Yomitan AST (17 sources including Bunpro & DoJG)
 * into a crisp, Bunpro-style structured grammar model with Formation, Nuance, Caution,
 * Comparisons, Interactive Examples, and Related Grammar links.
 */
export function parseGrammarDetailRich(detail: GrammarEntryDetail): RichGrammarView {
  let summaryMeaning = '';
  const structuresSet = new Set<string>();
  const relatedMap = new Map<string, string>();
  const buckets: SourceBucket[] = [];
  const sourceNameSet = new Set<string>();

  const ensureBucket = (name: string): SourceBucket => {
    const clean = name.trim() || 'Grammar Reference';
    let b = buckets.find((x) => x.name === clean);
    if (!b) {
      b = { name: clean, prose: [], cautions: [], comparisons: [], examples: [] };
      buckets.push(b);
    }
    sourceNameSet.add(clean);
    return b;
  };

  const addStructure = (raw: string) => {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2 || clean.length > 140) return;
    // Split multi-rule strings cleanly on newlines or bullet markers
    const parts = clean.split(/[\n・•]+|(?:\s{2,})/).map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      if (part.length >= 2 && part.length <= 120 && structuresSet.size < 10) {
        structuresSet.add(part);
      }
    }
  };

  const walkNode = (node: unknown, curSource: string) => {
    if (node == null) return;

    if (Array.isArray(node)) {
      // Detect Bunpro's alternating JP sentence <div> + <div data-prose-translation> EN pairs!
      for (let i = 0; i < node.length; i++) {
        const cur = node[i];
        if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
          const obj = cur as Record<string, unknown>;
          const data = obj.data as Record<string, string> | undefined;
          const tag = typeof obj.tag === 'string' ? obj.tag.toLowerCase() : '';

          if (tag === 'div' && (!data || Object.keys(data).length === 0)) {
            const txt = extractPlainText(obj.content, 240).trim();
            if (looksLikeJapaneseSentence(txt)) {
              // Check if next sibling is its English translation
              const next = node[i + 1] as Record<string, unknown> | undefined;
              const nextData = next?.data as Record<string, string> | undefined;
              let en = '';
              if (next && nextData && ('proseTranslation' in nextData || 'en' in nextData)) {
                const candidateEn = extractPlainText(next.content, 280).trim();
                if (HAS_EN_RE.test(candidateEn) && !looksLikeJapaneseSentence(candidateEn)) {
                  en = candidateEn;
                  i++; // consume paired translation
                }
              }
              const b = ensureBucket(curSource);
              b.examples.push({
                jp: txt,
                en,
                highlight: extractFirstHighlight(obj.content),
                source: curSource,
              });
              continue;
            }
          }
        }
        walkNode(cur, curSource);
      }
      return;
    }

    if (typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const data = obj.data as Record<string, string> | undefined;
    const tag = typeof obj.tag === 'string' ? obj.tag.toLowerCase() : '';

    // Internal related grammar cross-reference link
    if (tag === 'a' && typeof obj.href === 'string' && obj.href.includes('query=')) {
      const m = obj.href.match(/[?&]query=([^&]+)/);
      const q = m ? decodeURIComponent(m[1]).trim() : '';
      const label = extractPlainText(obj.content, 48).trim() || q;
      if (q && q !== detail.headword && q !== detail.key && !relatedMap.has(q)) {
        relatedMap.set(q, label);
      }
    }

    // Source <details> block -> scope all children to this source name
    if (tag === 'details') {
      let blockSource = curSource;
      const findSourceName = (n: unknown): string => {
        if (!n) return '';
        if (Array.isArray(n)) {
          for (const c of n) {
            const r = findSourceName(c);
            if (r) return r;
          }
          return '';
        }
        if (typeof n === 'object') {
          const o = n as Record<string, unknown>;
          const d = o.data as Record<string, string> | undefined;
          if (d && 'sourceName' in d) {
            return extractPlainText(o.content, 80).trim();
          }
          if (o.tag === 'summary') return extractPlainText(o.content, 80).trim();
          if (o.content !== undefined) return findSourceName(o.content);
        }
        return '';
      };
      const found = findSourceName(obj.content);
      if (found) {
        blockSource = found;
        ensureBucket(blockSource);
      }
      walkNode(obj.content, blockSource);
      return;
    }

    if (data) {
      if ('meaning' in data && !summaryMeaning) {
        const m = extractPlainText(obj.content, 240).trim();
        if (m) summaryMeaning = m;
      }

      if ('structure' in data || 'pattern' in data) {
        addStructure(extractPlainText(obj.content, 160));
      }

      // Structured example item (66,779 items in Bee's Dictionary!)
      if ('example' in data || 'ninjalExample' in data) {
        let jp = '';
        let en = '';
        let hl = '';
        const scanEx = (n: unknown) => {
          if (!n) return;
          if (Array.isArray(n)) {
            n.forEach(scanEx);
            return;
          }
          if (typeof n !== 'object') return;
          const o = n as Record<string, unknown>;
          const d = o.data as Record<string, string> | undefined;
          if (d) {
            if (('ja' in d || 'ninjalExJa' in d) && !jp) {
              jp = extractPlainText(o.content, 260).trim();
              hl = extractFirstHighlight(o.content);
            } else if ('en' in d && !en) {
              en = extractPlainText(o.content, 300).trim();
            } else if (('hl' in d || 'highlight' in d) && !hl) {
              hl = extractPlainText(o.content, 60).trim();
            }
          }
          if (o.content !== undefined) scanEx(o.content);
        };
        scanEx(obj.content);
        if (jp && looksLikeJapaneseSentence(jp)) {
          ensureBucket(curSource).examples.push({
            jp,
            en,
            highlight: hl,
            source: curSource,
          });
        }
        return; // already processed children
      }

      // Prose / Narrative / Nuance / Caution / Comparison blocks
      if ('prose' in data || 'proseTranslation' in data) {
        const txt = extractPlainText(obj.content, 700).replace(/\s+/g, ' ').trim();
        if (!cleanNoiseLine(txt) && HAS_EN_RE.test(txt) && !looksLikeJapaneseSentence(txt)) {
          const b = ensureBucket(curSource);
          if (looksLikeComparison(txt, curSource)) {
            b.comparisons.push(txt);
          } else if (looksLikeCaution(txt)) {
            b.cautions.push(txt);
          } else {
            b.prose.push(txt);
          }
        }
        return;
      }
    }

    if (obj.content !== undefined) {
      walkNode(obj.content, curSource);
    }
  };

  for (const def of detail.definitions) {
    for (const g of def.glossary) {
      walkNode(g, detail.sources?.[0] || 'Grammar Reference');
    }
  }

  // Sort buckets so Bunpro Grammar Reference -> DoJG -> AIUEO JLPT appear FIRST!
  buckets.sort((a, b) => sourceRank(a.name) - sourceRank(b.name));

  const seenProse = new Set<string>();
  const explanationParagraphs: Array<{ text: string; source: string }> = [];
  const cautions: Array<{ text: string; source: string }> = [];
  const comparisons: Array<{ text: string; source: string }> = [];
  const seenEx = new Set<string>();
  const examples: RichGrammarExample[] = [];

  for (const b of buckets) {
    for (const p of b.prose) {
      const norm = p.toLowerCase().slice(0, 90);
      if (seenProse.has(norm) || explanationParagraphs.length >= 6) continue;
      seenProse.add(norm);
      explanationParagraphs.push({ text: p, source: b.name });
    }
    for (const c of b.cautions) {
      const norm = c.toLowerCase().slice(0, 90);
      if (seenProse.has(norm) || cautions.length >= 4) continue;
      seenProse.add(norm);
      cautions.push({ text: c, source: b.name });
    }
    for (const cmp of b.comparisons) {
      const norm = cmp.toLowerCase().slice(0, 90);
      if (seenProse.has(norm) || comparisons.length >= 4) continue;
      seenProse.add(norm);
      comparisons.push({ text: cmp, source: b.name });
    }
    for (const ex of b.examples) {
      const cleanJp = ex.jp.replace(/\s+/g, '');
      if (seenEx.has(cleanJp)) continue;
      // Prefer examples that have English translations first
      if (examples.length < 12) {
        seenEx.add(cleanJp);
        examples.push(ex);
      }
    }
  }

  // Sort examples so bilingual (JP + EN) examples with highlighted target appear at the top!
  examples.sort((a, b) => {
    const score = (e: RichGrammarExample) =>
      (e.en ? 4 : 0) +
      (e.highlight ? 2 : 0) +
      (e.source.includes('Bunpro') ? 3 : e.source.includes('DoJG') ? 2 : 0) +
      (e.jp.length >= 12 && e.jp.length <= 58 ? 1 : 0);
    return score(b) - score(a);
  });

  // Fallback if explanation was classified only into cautions/comparisons
  if (explanationParagraphs.length === 0 && summaryMeaning) {
    explanationParagraphs.push({ text: summaryMeaning, source: buckets[0]?.name || 'Grammar' });
  }

  const allSources = Array.from(new Set([...(detail.sources || []), ...Array.from(sourceNameSet)])).filter(Boolean);

  return {
    key: detail.key,
    headword: detail.headword,
    reading: detail.reading,
    jlpt: detail.jlpt,
    summaryMeaning: summaryMeaning || explanationParagraphs[0]?.text.slice(0, 160) || '',
    structures: Array.from(structuresSet).slice(0, 8),
    explanationParagraphs,
    cautions,
    comparisons,
    examples: examples.slice(0, 10),
    relatedLinks: Array.from(relatedMap.entries())
      .slice(0, 12)
      .map(([query, label]) => ({ query, label })),
    sourceNames: allSources,
    hasBunpro: allSources.some((s) => s.includes('Bunpro')),
  };
}
