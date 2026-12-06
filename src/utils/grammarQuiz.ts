import type { GrammarEntryDetail, GrammarPointResult } from '../types';

export interface GrammarQuizQuestion {
  id: string;
  type: 'cloze-mcq' | 'meaning-mcq' | 'cloze-type';
  grammarKey: string;
  headword: string;
  promptJp: string;
  promptHint?: string;
  fullSentenceJp?: string;
  correctAnswer: string;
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

function extractText(node: unknown, maxLen = 300): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    let out = '';
    for (const c of node) {
      out += extractText(c, maxLen - out.length);
      if (out.length >= maxLen) break;
    }
    return out;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (obj.content !== undefined) return extractText(obj.content, maxLen);
  }
  return '';
}

/**
 * Extracts short meaning, structure hint, and Japanese example sentences from
 * Bee's Ultimate Grammar Dictionary structured content AST.
 */
export function extractGrammarMetadataFromDetail(detail: GrammarEntryDetail): {
  shortMeaning: string;
  structure: string;
  examples: Array<{ jp: string; en: string }>;
} {
  let shortMeaning = '';
  let structure = '';
  const examples: Array<{ jp: string; en: string }> = [];
  const seenJp = new Set<string>();

  const walk = (node: unknown) => {
    if (node == null) return;
    if (Array.isArray(node)) {
      for (const c of node) walk(c);
      return;
    }
    if (typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const data = obj.data as Record<string, string> | undefined;

    if (data) {
      if ('meaning' in data && !shortMeaning) {
        shortMeaning = extractText(obj.content, 200).trim();
      }
      if ('structure' in data && !structure) {
        structure = extractText(obj.content, 120).trim();
      }
      if ('example' in data || 'exampleItem' in data || 'exampleSentence' in data) {
        const raw = extractText(obj.content, 260).trim();
        if (raw.length >= 6 && /[ぁ-んァ-ン一-龯]/.test(raw) && !seenJp.has(raw)) {
          // Try to separate Japanese & English parts if present
          const parts = raw.split(/\n+/);
          const jp = parts[0]?.trim() || raw;
          const en = parts.slice(1).join(' ').trim();
          if (jp.length >= 5 && /[。！？!?]$/.test(jp)) {
            seenJp.add(jp);
            examples.push({ jp, en });
          }
        }
      }
    }

    if (obj.content !== undefined) walk(obj.content);
  };

  for (const def of detail.definitions) {
    for (const g of def.glossary) walk(g);
  }

  return { shortMeaning, structure, examples: examples.slice(0, 6) };
}

/**
 * Builds 2–3 instant active-recall quiz questions for a single grammar point
 * whenever the user inspects it in Bee's Dictionary!
 */
export function buildGrammarQuizForEntry(
  detail: GrammarEntryDetail,
  pageItem: GrammarPointResult | undefined,
  siblingGrammarPool: GrammarPointResult[]
): GrammarQuizQuestion[] {
  const meta = extractGrammarMetadataFromDetail(detail);
  const headword = detail.headword;
  const meaning = pageItem?.shortMeaning || meta.shortMeaning || '';
  const questions: GrammarQuizQuestion[] = [];

  // Pool of plausible distractors (other grammar points on this page + curated fallbacks)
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

  // Question 1: Real-sentence Cloze Multiple Choice (from the current EPUB page!)
  const pageOcc = pageItem?.occurrences[0];
  if (pageOcc && pageOcc.sentenceText.length >= pageOcc.matchedText.length + 3) {
    const before = pageOcc.sentenceText.slice(0, pageOcc.startOffset);
    const after = pageOcc.sentenceText.slice(pageOcc.endOffset);
    const clozePrompt = `${before}［　　　］${after}`;
    const answerText = pageOcc.matchedText;
    const distractors = pickDistractorHeadwords(3, answerText);

    questions.push({
      id: `q-cloze-mcq-${detail.key}`,
      type: 'cloze-mcq',
      grammarKey: detail.key,
      headword,
      promptJp: clozePrompt,
      promptHint: meaning ? `Meaning: ${meaning}` : meta.structure || undefined,
      fullSentenceJp: pageOcc.sentenceText,
      correctAnswer: answerText,
      choices: shuffle([answerText, ...distractors]),
      explanation: `${headword}${meta.structure ? ` (${meta.structure})` : ''}: ${meaning}`,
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
        promptHint: meta.structure || (detail.reading && detail.reading !== headword ? detail.reading : undefined),
        fullSentenceJp: pageOcc?.sentenceText,
        correctAnswer: meaning,
        choices: shuffle([meaning, ...distractorMeanings]),
        explanation: `${headword} → ${meaning}`,
      });
    }
  }

  // Question 3: Active Typed Recall Cloze (highest retention boost!)
  if (pageOcc && pageOcc.sentenceText.length >= pageOcc.matchedText.length + 3) {
    const before = pageOcc.sentenceText.slice(0, pageOcc.startOffset);
    const after = pageOcc.sentenceText.slice(pageOcc.endOffset);
    questions.push({
      id: `q-type-${detail.key}`,
      type: 'cloze-type',
      grammarKey: detail.key,
      headword,
      promptJp: `${before}［　　　］${after}`,
      promptHint: meaning || meta.structure,
      fullSentenceJp: pageOcc.sentenceText,
      correctAnswer: pageOcc.matchedText,
      explanation: `Accepted: ${pageOcc.matchedText}${pageOcc.matchedText !== headword ? ` / ${headword}` : ''}`,
    });
  }

  return questions;
}
