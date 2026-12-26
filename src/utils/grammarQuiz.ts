import type { GrammarEntryDetail, GrammarPointResult } from '../types';
import { parseGrammarDetailRich } from './grammarRichParser';

export interface GrammarQuizQuestion {
  id: string;
  type: 'cloze-mcq' | 'meaning-mcq' | 'cloze-type';
  grammarKey: string;
  headword: string;
  promptJp: string;
  promptHint?: string;
  sentenceEn?: string;
  structureHint?: string;
  fullSentenceJp?: string;
  correctAnswer: string;
  acceptedAnswers?: string[];
  choices?: string[];
  explanation: string;
}

const FALLBACK_DISTRACTORS: Array<{ headword: string; meaning: string }> = [
  { headword: 'にもかかわらず', meaning: 'despite; in spite of; although' },
  { headword: 'わけではない', meaning: 'it does not mean that; not necessarily' },
  { headword: 'わけにはいかない', meaning: 'cannot afford to; must not; cannot possibly' },
  { headword: 'に違いない', meaning: 'must be; no doubt that; surely' },
  { headword: 'てしまう', meaning: 'to do completely; to do accidentally / regrettably' },
  { headword: 'なければならない', meaning: 'must do; have to do' },
  { headword: 'かもしれない', meaning: 'might; maybe; perhaps' },
  { headword: 'ことができる', meaning: 'can do; be able to do' },
  { headword: 'ざるを得ない', meaning: 'cannot help doing; have no choice but to' },
  { headword: 'ようにする', meaning: 'to try to; to make sure to' },
  { headword: 'てはいけない', meaning: 'must not; may not; not allowed to' },
  { headword: 'うちに', meaning: 'while; before (a change happens)' },
  { headword: 'ことにする', meaning: 'to decide to' },
  { headword: 'ておく', meaning: 'to do in advance / for future convenience' },
  { headword: 'にとって', meaning: 'for; to; from the standpoint of' },
  { headword: 'せいで', meaning: 'because of (negative result); due to' },
];

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function extractGrammarMetadataFromDetail(detail: GrammarEntryDetail): {
  shortMeaning: string;
  structure: string;
  examples: Array<{ jp: string; en: string; highlight?: string }>;
} {
  const rich = parseGrammarDetailRich(detail);
  return {
    shortMeaning: rich.summaryMeaning,
    structure: rich.structures[0] || '',
    examples: rich.examples.map((e) => ({ jp: e.jp, en: e.en, highlight: e.highlight })),
  };
}

function findSpanInExample(
  jp: string,
  highlight: string | undefined,
  headword: string,
  reading: string
): { start: number; end: number; match: string } | null {
  const cleanHw = headword.replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
  const cleanRd = (reading || '').replace(/^[〜～・\s]+|[〜～・\s]+$/g, '');
  const probes = [
    highlight || '',
    cleanHw,
    cleanRd,
    cleanHw.length >= 3 ? cleanHw.slice(0, -1) : '',
    cleanRd.length >= 3 ? cleanRd.slice(0, -1) : '',
  ].filter((t) => t.length >= 2);

  for (const term of probes) {
    const idx = jp.indexOf(term);
    if (idx >= 0 && term.length < jp.length - 2) {
      return { start: idx, end: idx + term.length, match: term };
    }
  }
  return null;
}

/**
 * Builds 3-4 Bunpro-inspired active-recall quiz questions for ANY grammar point
 * (combining real EPUB context sentences + extracted Bunpro / DoJG example sentences!).
 */
export function buildGrammarQuizForEntry(
  detail: GrammarEntryDetail,
  pageItem?: GrammarPointResult,
  siblingGrammarPool: GrammarPointResult[] = []
): GrammarQuizQuestion[] {
  const rich = parseGrammarDetailRich(detail);
  const headword = detail.headword;
  const meaning = pageItem?.shortMeaning || rich.summaryMeaning || '';
  const structure = rich.structures[0] || '';
  const questions: GrammarQuizQuestion[] = [];

  const distractorPool = [
    ...siblingGrammarPool
      .filter((g) => g.key !== detail.key && !g.isBasicParticle && g.headword !== headword)
      .map((g) => ({ headword: g.headword, meaning: g.shortMeaning })),
    ...FALLBACK_DISTRACTORS.filter((d) => d.headword !== headword),
  ];

  const pickDistractorHeadwords = (count: number, exclude: string): string[] => {
    const unique: string[] = [];
    for (const d of shuffle(distractorPool)) {
      if (d.headword !== exclude && d.headword !== headword && !unique.includes(d.headword)) {
        unique.push(d.headword);
      }
      if (unique.length >= count) break;
    }
    return unique;
  };

  // Build candidate cloze sentences from BOTH the current EPUB page AND Bunpro/DoJG examples!
  const clozeSources: Array<{
    jp: string;
    en?: string;
    start: number;
    end: number;
    answer: string;
  }> = [];

  const pageOcc = pageItem?.occurrences[0];
  if (pageOcc && pageOcc.sentenceText.length >= pageOcc.matchedText.length + 3) {
    clozeSources.push({
      jp: pageOcc.sentenceText,
      start: pageOcc.startOffset,
      end: pageOcc.endOffset,
      answer: pageOcc.matchedText,
    });
  }

  for (const ex of rich.examples) {
    const hit = findSpanInExample(ex.jp, ex.highlight, headword, detail.reading);
    if (hit) {
      clozeSources.push({
        jp: ex.jp,
        en: ex.en,
        start: hit.start,
        end: hit.end,
        answer: hit.match,
      });
    }
    if (clozeSources.length >= 3) break;
  }

  // Question 1: Context Cloze Multiple Choice (EPUB or Bunpro/DoJG sentence)
  const firstCloze = clozeSources[0];
  if (firstCloze) {
    const prompt = `${firstCloze.jp.slice(0, firstCloze.start)}［　　　］${firstCloze.jp.slice(firstCloze.end)}`;
    const distractors = pickDistractorHeadwords(3, firstCloze.answer);
    questions.push({
      id: `q-cloze-mcq-${detail.key}`,
      type: 'cloze-mcq',
      grammarKey: detail.key,
      headword,
      promptJp: prompt,
      promptHint: meaning ? `${meaning}` : structure || undefined,
      sentenceEn: firstCloze.en,
      structureHint: structure || undefined,
      fullSentenceJp: firstCloze.jp,
      correctAnswer: firstCloze.answer,
      choices: shuffle([firstCloze.answer, ...distractors]),
      explanation: `${headword}${structure ? ` (${structure})` : ''}: ${meaning}`,
    });
  }

  // Question 2: Meaning & Nuance Recognition MCQ
  if (meaning) {
    const distractorMeanings: string[] = [];
    for (const d of shuffle(distractorPool)) {
      if (d.meaning && d.meaning !== meaning && !distractorMeanings.includes(d.meaning)) {
        distractorMeanings.push(d.meaning);
      }
      if (distractorMeanings.length >= 3) break;
    }
    if (distractorMeanings.length >= 2) {
      questions.push({
        id: `q-meaning-${detail.key}`,
        type: 'meaning-mcq',
        grammarKey: detail.key,
        headword,
        promptJp: headword,
        promptHint: structure || (detail.reading && detail.reading !== headword ? detail.reading : undefined),
        fullSentenceJp: firstCloze?.jp,
        correctAnswer: meaning,
        choices: shuffle([meaning, ...distractorMeanings]),
        explanation: `${headword} → ${meaning}`,
      });
    }
  }

  // Question 3: Bunpro Active Typed Recall (live Romaji->Hiragana IME!) using a distinct sentence if available
  const typedCloze = clozeSources[1] || clozeSources[0];
  if (typedCloze) {
    const prompt = `${typedCloze.jp.slice(0, typedCloze.start)}［　　　］${typedCloze.jp.slice(typedCloze.end)}`;
    questions.push({
      id: `q-type-${detail.key}`,
      type: 'cloze-type',
      grammarKey: detail.key,
      headword,
      promptJp: prompt,
      promptHint: meaning || structure,
      sentenceEn: typedCloze.en,
      structureHint: structure || undefined,
      fullSentenceJp: typedCloze.jp,
      correctAnswer: typedCloze.answer,
      acceptedAnswers: Array.from(
        new Set([typedCloze.answer, headword, detail.reading].filter(Boolean))
      ),
      explanation: `${headword}${structure ? ` • ${structure}` : ''} — ${meaning}`,
    });
  }

  return questions;
}
