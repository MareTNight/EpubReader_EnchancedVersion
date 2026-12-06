export type JlptLevel = 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'other';

export interface IndexedGrammarEntry {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  shortMeaning: string;
  structure: string;
  sources: string[];
  tags: string[];
  rules: string[];
  isBasicParticle: boolean;
  crossrefTarget?: string;
  /** References into term_bank files for on-demand detail loading */
  bankRefs: Array<{ bankFile: string; entryIndex: number }>;
}

export interface PatternBinding {
  pattern: string;
  entryKey: string;
  /** Whether the pattern requires preceding verb/adj te-form or auxiliary context */
  requiresTeContext: boolean;
  /** Whether the pattern is pure kana */
  isKanaOnly: boolean;
  /** Priority boost (higher = preferred on ties) */
  priority: number;
  isBasicParticle: boolean;
}

export interface DictionaryCacheMeta {
  title: string;
  revision: string;
  description: string;
  author: string;
  entryCount: number;
  patternCount: number;
  sourceFile: string;
  sourceMtimeMs: number;
  sourceSize: number;
  isCustom: boolean;
}

export interface GrammarMatchOccurrence {
  id: string;
  sentenceIndex: number;
  sentenceText: string;
  matchedText: string;
  startOffset: number;
  endOffset: number;
  pageStart: number;
  pageEnd: number;
  normalizedFrom?: string;
}

export interface GrammarPointResult {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  sources: string[];
  shortMeaning: string;
  isBasicParticle: boolean;
  occurrences: GrammarMatchOccurrence[];
}

export interface PageAnalysisResult {
  totalMatches: number;
  uniqueGrammarCount: number;
  basicParticleCount: number;
  jlptCounts: Record<JlptLevel, number>;
  grammarPoints: GrammarPointResult[];
  basicParticles: GrammarPointResult[];
  elapsedMs: number;
}

export interface AnalyzePageSentenceInput {
  index: number;
  text: string;
  pageStart: number;
}

export interface GrammarEntryDetail {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  tags: string[];
  sources: string[];
  definitions: Array<{
    expression: string;
    reading: string;
    tags: string[];
    glossary: unknown[];
  }>;
  stylesCss: string;
}
