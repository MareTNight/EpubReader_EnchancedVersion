import { describe, expect, it } from 'vitest';
import { parseGrammarDetailRich } from '../src/utils/grammarRichParser';
import { buildGrammarQuizForEntry } from '../src/utils/grammarQuiz';
import type { GrammarEntryDetail } from '../src/types';

function makeMockBunproDetail(): GrammarEntryDetail {
  return {
    key: 'にもかかわらず',
    headword: 'にもかかわらず',
    reading: 'にもかかわらず',
    jlpt: 'N2',
    tags: ['N2'],
    sources: ['Bunpro Grammar Reference', 'DoJG 日本語文法辞典(全集)'],
    stylesCss: '',
    definitions: [
      {
        expression: 'にもかかわらず',
        reading: 'にもかかわらず',
        tags: ['N2'],
        glossary: [
          {
            type: 'structured-content',
            content: [
              {
                tag: 'div',
                data: { sourceName: 'Bunpro Grammar Reference' },
                content: 'Bunpro Grammar Reference',
              },
              {
                tag: 'div',
                data: { meaning: '' },
                content: 'despite; in spite of; although',
              },
              {
                tag: 'div',
                data: { structure: '' },
                content: [
                  { tag: 'div', data: { pattern: '' }, content: 'Noun + にもかかわらず' },
                  { tag: 'div', data: { pattern: '' }, content: 'Verb (Plain) + にもかかわらず' },
                ],
              },
              {
                tag: 'div',
                data: { prose: '' },
                content:
                  'にもかかわらず is a formal expression meaning despite or in spite of something unexpected happening.',
              },
              {
                tag: 'div',
                data: { prose: '' },
                content:
                  'Caution: Do not confuse with に対して; にもかかわらず always emphasizes a surprising contrast.',
              },
              {
                tag: 'div',
                data: { prose: '' },
                content:
                  'Compared to のに, にもかかわらず is significantly more formal and common in writing and news.',
              },
              {
                tag: 'div',
                content: '雨が降っているにもかかわらず、試合は続けられた。',
              },
              {
                tag: 'div',
                data: { proseTranslation: '' },
                content: 'Despite the rain falling, the match was continued.',
              },
              {
                tag: 'a',
                href: '?query=のに',
                content: 'のに',
              },
            ],
          },
          {
            type: 'structured-content',
            content: [
              {
                tag: 'div',
                data: { sourceName: 'DoJG 日本語文法辞典(全集)' },
                content: 'DoJG 日本語文法辞典(全集)',
              },
              {
                tag: 'div',
                data: { example: '' },
                content: [
                  {
                    tag: 'div',
                    data: { ja: '' },
                    content: [
                      '忙しい',
                      { tag: 'span', data: { hl: '' }, content: 'にもかかわらず' },
                      '、来てくれてありがとう。',
                    ],
                  },
                  {
                    tag: 'div',
                    data: { en: '' },
                    content: 'Thank you for coming despite being busy.',
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('Bunpro Rich Grammar Parser & Quiz Generator', () => {
  it('extracts structures, Bunpro prose, cautions, comparisons, examples, and related links', () => {
    const detail = makeMockBunproDetail();
    const rich = parseGrammarDetailRich(detail);

    expect(rich.hasBunpro).toBe(true);
    expect(rich.summaryMeaning).toContain('despite');
    expect(rich.structures.length).toBeGreaterThanOrEqual(2);
    expect(rich.structures[0]).toContain('にもかかわらず');
    expect(rich.explanationParagraphs.length).toBeGreaterThanOrEqual(1);
    expect(rich.cautions.length).toBeGreaterThanOrEqual(1);
    expect(rich.comparisons.length).toBeGreaterThanOrEqual(1);
    expect(rich.examples.length).toBe(2);
    expect(rich.examples.some((e) => e.jp.includes('にもかかわらず'))).toBe(true);
    expect(rich.examples.some((e) => e.en.includes('rain'))).toBe(true);
    expect(rich.examples.some((e) => e.highlight === 'にもかかわらず')).toBe(true);
    expect(rich.relatedLinks.some((r) => r.query === 'のに')).toBe(true);
  });

  it('builds real Bunpro/DoJG cloze & meaning quizzes even with empty book occurrences', () => {
    const detail = makeMockBunproDetail();
    const qs = buildGrammarQuizForEntry(detail, undefined, []);

    expect(qs.length).toBeGreaterThanOrEqual(2);
    const clozeMcq = qs.find((q) => q.type === 'cloze-mcq');
    const clozeType = qs.find((q) => q.type === 'cloze-type');
    expect(clozeMcq).toBeDefined();
    expect(clozeMcq!.promptJp).toContain('［　　　］');
    expect(clozeMcq!.choices?.length).toBe(4);
    expect(clozeMcq!.choices).toContain(clozeMcq!.correctAnswer);
    expect(clozeType).toBeDefined();
    expect(clozeType!.sentenceEn).toBeTruthy();
  });
});
