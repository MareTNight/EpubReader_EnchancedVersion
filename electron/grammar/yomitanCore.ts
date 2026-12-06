import JSZip from 'jszip';
import type {
  DictionaryCacheMeta,
  GrammarEntryDetail,
  IndexedGrammarEntry,
  JlptLevel,
  PatternBinding,
} from './types';

export type RawTermTuple = [
  string, // 0: expression
  string, // 1: reading
  string, // 2: definitionTags
  string, // 3: rules
  number, // 4: score
  unknown[], // 5: glossary
  number, // 6: sequence
  string, // 7: termTags
];

const BASIC_SINGLE_PARTICLES = new Set([
  'は', 'が', 'を', 'に', 'で', 'の', 'と', 'も', 'へ', 'か', 'や',
  'ね', 'よ', 'わ', 'ぞ', 'ぜ', 'さ', 'な', 'ば', 'て', 'し', 'ず',
  'ぬ', 'た', 'だ', 'う', 'ん', 'り', 'け', 'こ', 'そ', 'ど', 'ら',
]);

const BLOCKED_AMBIGUOUS_PATTERNS = new Set([
  'い', 'え', 'お', 'あ', 'く', 'す', 'つ', 'ふ', 'る', 'れ', 'ろ',
  'き', 'み', 'せ', 'め', 'ま', 'ち', 'ひ', 'び', 'ぴ',
  'ある', 'いる', 'する', 'なる', 'くる', 'いく', 'みる', 'おく',
  'こと', 'もの', 'ひと', 'とき', 'ところ', 'ため', 'よう', 'ほう',
  'いい', 'よい', 'ない', 'たい', 'そう', 'まま', 'まで', 'だけ',
]);

const HAS_JAPANESE_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;
const KANA_ONLY_RE = /^[\u3040-\u309F\u30A0-\u30FFー]+$/;
const JLPT_RE = /\b(N[1-5])\b/i;

function extractTextFromNode(node: unknown, maxLen = 400): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    let out = '';
    for (const item of node) {
      out += extractTextFromNode(item, maxLen - out.length);
      if (out.length >= maxLen) break;
    }
    return out;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (obj.content !== undefined) {
      return extractTextFromNode(obj.content, maxLen);
    }
  }
  return '';
}

interface ExtractedMetadata {
  shortMeaning: string;
  structure: string;
  jlpt: JlptLevel;
  sources: string[];
  crossrefTarget?: string;
}

function walkStructuredContent(node: unknown, acc: ExtractedMetadata): void {
  if (node == null) return;
  if (Array.isArray(node)) {
    for (const child of node) walkStructuredContent(child, acc);
    return;
  }
  if (typeof node !== 'object') return;

  const obj = node as Record<string, unknown>;
  const data = obj.data as Record<string, string> | undefined;

  if (data) {
    if ('meaning' in data && !acc.shortMeaning) {
      acc.shortMeaning = extractTextFromNode(obj.content, 240).trim();
    }
    if ('structure' in data && !acc.structure) {
      acc.structure = extractTextFromNode(obj.content, 160).trim();
    }
    if ('jlpt' in data && acc.jlpt === 'other') {
      const txt = extractTextFromNode(obj.content, 20).trim();
      const m = txt.match(JLPT_RE);
      if (m) acc.jlpt = m[1].toUpperCase() as JlptLevel;
    }
    if ('sourceBlock' in data && Array.isArray(obj.content)) {
      const summary = obj.content.find(
        (c) => c && typeof c === 'object' && (c as Record<string, unknown>).tag === 'summary'
      );
      if (summary) {
        const srcName = extractTextFromNode(summary, 80)
          .replace(/\s+/g, ' ')
          .replace(/^[▸▾▶▼]\s*/, '')
          .trim();
        if (srcName && !acc.sources.includes(srcName)) {
          acc.sources.push(srcName);
        }
      }
    }
    if ('crossref' in data && !acc.crossrefTarget) {
      const contentArr = Array.isArray(obj.content) ? obj.content : [obj.content];
      for (const item of contentArr) {
        if (item && typeof item === 'object') {
          const link = item as Record<string, unknown>;
          if (typeof link.href === 'string' && link.href.includes('query=')) {
            const match = link.href.match(/[?&]query=([^&]+)/);
            if (match) {
              try {
                acc.crossrefTarget = decodeURIComponent(match[1]);
              } catch {
                acc.crossrefTarget = match[1];
              }
            }
          } else if (link.tag === 'a' && typeof link.content === 'string') {
            acc.crossrefTarget = link.content.trim();
          }
        }
      }
    }
  }

  if (obj.content !== undefined) {
    walkStructuredContent(obj.content, acc);
  }
}

function normalizePatternVariants(raw: string): string[] {
  const cleaned = raw
    .replace(/^[〜～~・…\-\s]+/, '')
    .replace(/[〜～~・…\-\s]+$/, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned || !HAS_JAPANESE_RE.test(cleaned)) return [];
  if (/[〜～~]/.test(cleaned)) return [];

  const variants = new Set<string>();
  const withoutParens = cleaned.replace(/[（(][^）)]*[）)]/g, '').trim();
  const withParenContent = cleaned.replace(/[（()）]/g, '').trim();

  for (const v of [withoutParens, withParenContent]) {
    if (v && HAS_JAPANESE_RE.test(v) && !/[\/／・\s]/.test(v)) {
      variants.add(v);
    }
  }

  return Array.from(variants);
}

export interface LoadedDictionary {
  meta: DictionaryCacheMeta;
  stylesCss: string;
  entries: Map<string, IndexedGrammarEntry>;
  patternMap: Map<string, PatternBinding[]>;
  maxPatternLength: number;
  getEntryDetail: (key: string) => Promise<GrammarEntryDetail | null>;
}

export interface YomitanCachePayload {
  version: number;
  meta: DictionaryCacheMeta;
  stylesCss: string;
  entries: IndexedGrammarEntry[];
}

export const YOMITAN_CACHE_SCHEMA_VERSION = 2;

function mimeTypeForPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

async function resolveImagesInNode(
  node: unknown,
  zip: JSZip,
  mediaCache: Map<string, string>
): Promise<unknown> {
  if (node == null || typeof node !== 'object') return node;
  if (Array.isArray(node)) {
    return Promise.all(node.map((item) => resolveImagesInNode(item, zip, mediaCache)));
  }

  const obj = { ...(node as Record<string, unknown>) };
  if (obj.tag === 'img' && typeof obj.path === 'string') {
    const imgPath = obj.path;
    let dataUrl = mediaCache.get(imgPath);
    if (!dataUrl) {
      const file = zip.file(imgPath);
      if (file) {
        const base64 = await file.async('base64');
        dataUrl = `data:${mimeTypeForPath(imgPath)};base64,${base64}`;
        mediaCache.set(imgPath, dataUrl);
      }
    }
    if (dataUrl) {
      obj.src = dataUrl;
    }
  }
  if (obj.content !== undefined) {
    obj.content = await resolveImagesInNode(obj.content, zip, mediaCache);
  }
  return obj;
}

export function buildPatternIndex(entriesList: IndexedGrammarEntry[]): {
  patternMap: Map<string, PatternBinding[]>;
  maxPatternLength: number;
  patternCount: number;
} {
  const patternMap = new Map<string, PatternBinding[]>();
  let maxPatternLength = 0;

  const addBinding = (pattern: string, entry: IndexedGrammarEntry, priorityOffset = 0) => {
    if (!pattern) return;
    if (BLOCKED_AMBIGUOUS_PATTERNS.has(pattern)) return;

    const isBasicParticle = pattern.length === 1 && BASIC_SINGLE_PARTICLES.has(pattern);
    if (pattern.length === 1 && !isBasicParticle) return;

    const requiresTeContext =
      pattern.length >= 2 &&
      (pattern.startsWith('て') || pattern.startsWith('で')) &&
      !/^(?:では|でも|ですが|です|でした|でしょう|でき|てん|てき)/.test(pattern);

    const isKanaOnly = KANA_ONLY_RE.test(pattern);
    const hasMeaning = entry.shortMeaning.length > 0 ? 10 : 0;
    const hasJlpt = entry.jlpt !== 'other' ? 5 : 0;
    const isCanonical = entry.crossrefTarget ? 0 : 8;
    const sourceBonus = Math.min(entry.sources.length, 6);
    const priority = hasMeaning + hasJlpt + isCanonical + sourceBonus + priorityOffset;

    const binding: PatternBinding = {
      pattern,
      entryKey: entry.key,
      requiresTeContext,
      isKanaOnly,
      priority,
      isBasicParticle,
    };

    const list = patternMap.get(pattern);
    if (list) {
      if (!list.some((b) => b.entryKey === entry.key)) {
        list.push(binding);
        list.sort((a, b) => b.priority - a.priority);
      }
    } else {
      patternMap.set(pattern, [binding]);
      if (pattern.length > maxPatternLength) {
        maxPatternLength = pattern.length;
      }
    }
  };

  for (const entry of entriesList) {
    const headVariants = normalizePatternVariants(entry.headword);
    for (const v of headVariants) {
      addBinding(v, entry, 4);
    }
    if (entry.reading) {
      const readVariants = normalizePatternVariants(entry.reading);
      for (const v of readVariants) {
        addBinding(v, entry, 0);
      }
    }
  }

  return {
    patternMap,
    maxPatternLength,
    patternCount: patternMap.size,
  };
}

export async function loadYomitanDictionaryCore(options: {
  sourceFile: string;
  sourceSize: number;
  sourceMtimeMs: number;
  isCustom: boolean;
  fallbackTitle: string;
  getZip: () => Promise<JSZip>;
  readCache?: () => Promise<YomitanCachePayload | null>;
  writeCache?: (payload: YomitanCachePayload) => Promise<void>;
}): Promise<LoadedDictionary> {
  let meta: DictionaryCacheMeta | null = null;
  let stylesCss = '';
  let entriesList: IndexedGrammarEntry[] = [];

  if (options.readCache) {
    try {
      const cached = await options.readCache();
      if (
        cached &&
        cached.version === YOMITAN_CACHE_SCHEMA_VERSION &&
        cached.meta.sourceFile === options.sourceFile &&
        cached.meta.sourceSize === options.sourceSize &&
        cached.meta.sourceMtimeMs === options.sourceMtimeMs
      ) {
        meta = cached.meta;
        stylesCss = cached.stylesCss || '';
        entriesList = cached.entries;
      }
    } catch {
      // Ignore corrupt cache and rebuild
    }
  }

  if (!meta) {
    const zip = await options.getZip();

    const indexFile = zip.file('index.json');
    if (!indexFile) {
      throw new Error('Invalid Yomitan dictionary ZIP: missing index.json');
    }
    const indexJson = JSON.parse(await indexFile.async('string')) as Record<string, unknown>;

    const stylesFile = zip.file('styles.css');
    stylesCss = stylesFile ? await stylesFile.async('string') : '';

    const tagLabels = new Map<string, string>();
    const tagFiles = Object.keys(zip.files).filter((f) => /^tag_bank_\d+\.json$/.test(f));
    for (const tf of tagFiles) {
      try {
        const tags = JSON.parse(await zip.files[tf].async('string')) as Array<
          [string, string, number, string, number]
        >;
        for (const t of tags) {
          if (t[0] && t[3]) tagLabels.set(t[0], t[3]);
        }
      } catch {
        // ignore malformed tag bank
      }
    }

    const bankFiles = Object.keys(zip.files)
      .filter((f) => /^term_bank_\d+\.json$/.test(f))
      .sort((a, b) => {
        const na = Number(a.match(/\d+/)?.[0] || 0);
        const nb = Number(b.match(/\d+/)?.[0] || 0);
        return na - nb;
      });

    const entriesMap = new Map<string, IndexedGrammarEntry>();

    for (const bankFile of bankFiles) {
      const rawText = await zip.files[bankFile].async('string');
      const tuples = JSON.parse(rawText) as RawTermTuple[];

      for (let i = 0; i < tuples.length; i++) {
        const tuple = tuples[i];
        const expression = (tuple[0] || '').trim();
        const reading = (tuple[1] || '').trim();
        const defTags = (tuple[2] || '').trim();
        const rulesStr = (tuple[3] || '').trim();
        const glossary = Array.isArray(tuple[5]) ? tuple[5] : [];
        const termTags = (tuple[7] || '').trim();

        if (!expression) continue;

        const key = expression;
        const acc: ExtractedMetadata = {
          shortMeaning: '',
          structure: '',
          jlpt: 'other',
          sources: [],
        };

        const combinedTags = `${defTags} ${termTags}`
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (const t of combinedTags) {
          const jlptMatch = t.match(JLPT_RE);
          if (jlptMatch && acc.jlpt === 'other') {
            acc.jlpt = jlptMatch[1].toUpperCase() as JlptLevel;
          }
          if (tagLabels.has(t)) {
            acc.sources.push(tagLabels.get(t)!);
          }
        }

        for (const g of glossary) {
          if (typeof g === 'string') {
            if (!acc.shortMeaning) acc.shortMeaning = g.slice(0, 220);
          } else if (g && typeof g === 'object') {
            walkStructuredContent(g, acc);
          }
        }

        const rules = rulesStr ? rulesStr.split(/\s+/).filter(Boolean) : [];
        const cleanedForBasic = expression.replace(/^[〜～~]+|[〜～~]+$/g, '');
        const isBasicParticle =
          cleanedForBasic.length === 1 && BASIC_SINGLE_PARTICLES.has(cleanedForBasic);

        const existing = entriesMap.get(key);
        if (existing) {
          existing.bankRefs.push({ bankFile, entryIndex: i });
          if (!existing.reading && reading) existing.reading = reading;
          if (!existing.shortMeaning && acc.shortMeaning) existing.shortMeaning = acc.shortMeaning;
          if (!existing.structure && acc.structure) existing.structure = acc.structure;
          if (existing.jlpt === 'other' && acc.jlpt !== 'other') existing.jlpt = acc.jlpt;
          for (const s of acc.sources) {
            if (!existing.sources.includes(s)) existing.sources.push(s);
          }
          for (const r of rules) {
            if (!existing.rules.includes(r)) existing.rules.push(r);
          }
          if (!existing.crossrefTarget && acc.crossrefTarget) {
            existing.crossrefTarget = acc.crossrefTarget;
          }
        } else {
          entriesMap.set(key, {
            key,
            headword: expression,
            reading,
            jlpt: acc.jlpt,
            shortMeaning: acc.shortMeaning,
            structure: acc.structure,
            sources: acc.sources,
            tags: combinedTags,
            rules,
            isBasicParticle,
            crossrefTarget: acc.crossrefTarget,
            bankRefs: [{ bankFile, entryIndex: i }],
          });
        }
      }
    }

    for (const entry of entriesMap.values()) {
      if (entry.crossrefTarget && !entry.shortMeaning) {
        const target = entriesMap.get(entry.crossrefTarget);
        if (target) {
          if (!entry.shortMeaning) entry.shortMeaning = target.shortMeaning;
          if (!entry.structure) entry.structure = target.structure;
          if (entry.jlpt === 'other') entry.jlpt = target.jlpt;
          if (entry.sources.length === 0) entry.sources = [...target.sources];
        }
      }
    }

    entriesList = Array.from(entriesMap.values());
    meta = {
      title: String(indexJson.title || options.fallbackTitle),
      revision: String(indexJson.revision || 'unknown'),
      description: String(indexJson.description || ''),
      author: String(indexJson.author || ''),
      entryCount: entriesList.length,
      patternCount: 0,
      sourceFile: options.sourceFile,
      sourceMtimeMs: options.sourceMtimeMs,
      sourceSize: options.sourceSize,
      isCustom: options.isCustom,
    };

    const tempBindings = buildPatternIndex(entriesList);
    meta.patternCount = tempBindings.patternCount;

    if (options.writeCache) {
      await options.writeCache({
        version: YOMITAN_CACHE_SCHEMA_VERSION,
        meta,
        stylesCss,
        entries: entriesList,
      });
    }
  }

  const entries = new Map<string, IndexedGrammarEntry>();
  for (const e of entriesList) entries.set(e.key, e);

  const { patternMap, maxPatternLength, patternCount } = buildPatternIndex(entriesList);
  meta.patternCount = patternCount;

  const bankCache = new Map<string, RawTermTuple[]>();
  const mediaCache = new Map<string, string>();

  async function loadBank(bankFile: string): Promise<RawTermTuple[]> {
    const existing = bankCache.get(bankFile);
    if (existing) return existing;
    const zip = await options.getZip();
    const f = zip.file(bankFile);
    if (!f) return [];
    const parsed = JSON.parse(await f.async('string')) as RawTermTuple[];
    if (bankCache.size >= 3) {
      const oldestKey = bankCache.keys().next().value;
      if (oldestKey) bankCache.delete(oldestKey);
    }
    bankCache.set(bankFile, parsed);
    return parsed;
  }

  async function getEntryDetail(key: string): Promise<GrammarEntryDetail | null> {
    const entry = entries.get(key);
    if (!entry) return null;

    const zip = await options.getZip();
    const definitions: GrammarEntryDetail['definitions'] = [];

    const refsToLoad = [...entry.bankRefs];
    if (entry.crossrefTarget && entries.has(entry.crossrefTarget)) {
      const target = entries.get(entry.crossrefTarget)!;
      for (const ref of target.bankRefs) {
        refsToLoad.push(ref);
      }
    }

    const seenRef = new Set<string>();
    for (const ref of refsToLoad) {
      const refId = `${ref.bankFile}:${ref.entryIndex}`;
      if (seenRef.has(refId)) continue;
      seenRef.add(refId);

      const bank = await loadBank(ref.bankFile);
      const tuple = bank[ref.entryIndex];
      if (!tuple) continue;

      const resolvedGlossary = await Promise.all(
        (Array.isArray(tuple[5]) ? tuple[5] : []).map((g) => resolveImagesInNode(g, zip, mediaCache))
      );

      definitions.push({
        expression: tuple[0] || entry.headword,
        reading: tuple[1] || entry.reading,
        tags: `${tuple[2] || ''} ${tuple[7] || ''}`.split(/\s+/).filter(Boolean),
        glossary: resolvedGlossary,
      });
    }

    return {
      key: entry.key,
      headword: entry.headword,
      reading: entry.reading,
      jlpt: entry.jlpt,
      tags: entry.tags,
      sources: entry.sources,
      definitions,
      stylesCss,
    };
  }

  return {
    meta,
    stylesCss,
    entries,
    patternMap,
    maxPatternLength,
    getEntryDetail,
  };
}
