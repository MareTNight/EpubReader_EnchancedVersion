import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { CoreKanjiStrokeEngine, type RawKanjiVgBundle } from '../electron/grammar/kanjiStrokeCore';
import { OfflineVocabEngine } from '../electron/grammar/vocabEngine';
import { OfflineGrammarEngine } from '../electron/grammar/grammarEngine';
import { decodeGrammarFormulas } from '../src/utils/grammarFormulaExplainer';
import {
  buildConjugationDrillPool,
  evaluateBunproNearMiss,
} from '../src/utils/grammarConjugationDrill';

const ROOT = path.resolve(__dirname, '..');
const KANJIVG_BUNDLE = path.join(ROOT, 'resources', 'dictionaries', 'kanjivg-bundle.json.gz');
const VOCAB_BUNDLE = path.join(ROOT, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
const KUROMOJI_DICT = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');

describe('KanjiVG Stroke Order + Hán Việt + Formula Explainer + Conjugation Drill', () => {
  const vocab = new OfflineVocabEngine();
  const grammar = new OfflineGrammarEngine();
  const kanjiEngine = new CoreKanjiStrokeEngine();

  beforeAll(async () => {
    const raw = JSON.parse(
      zlib.gunzipSync(fs.readFileSync(KANJIVG_BUNDLE)).toString('utf8')
    ) as RawKanjiVgBundle;
    kanjiEngine.loadParsedBundle(raw);
    vocab.loadBundle(VOCAB_BUNDLE);
    await grammar.initTokenizer(KUROMOJI_DICT);
  }, 45_000);

  it('loads offline KanjiVG bundle and returns strokes, Hán Việt (incl. Shinjitai), radicals & confusable peers', () => {
    expect(kanjiEngine.getCount()).toBeGreaterThan(6000);

    const list = kanjiEngine.lookupWord('図書館', vocab);
    expect(list.map((x) => x.char)).toEqual(['図', '書', '館']);
    expect(list[0].hanViet).toContain('ĐỒ');
    expect(list[0].strokes.length).toBe(7);
    expect(list[2].hanViet).toContain('QUÁN');

    const machi = kanjiEngine.lookupChar('待', vocab);
    expect(machi).not.toBeNull();
    expect(machi!.hanViet).toContain('ĐÃI');
    expect(machi!.radical?.char).toBe('彳');
    expect(machi!.similarKanji.some((p) => p.char === '持')).toBe(true);
    expect(machi!.similarKanji.find((p) => p.char === '持')?.diffNoteVi).toContain('Khác bộ');
  });

  it('decodes cryptic Bunpro/DoJG formula strings into color-coded slots & Vietnamese explanations', () => {
    const decoded = decodeGrammarFormulas([
      '［い］Adjective［い̶］ + く + て',
      '［な］Adjective + な + 限り + だ',
      'V-masu stem + ながら',
      'As a general rule, instantaneous verbs cannot be used as V.',
    ]);

    expect(decoded.length).toBe(3); // noise prose filtered out!
    expect(decoded[0].tokens[0].kind).toBe('i-adj');
    expect(decoded[0].plainExplanationVi).toContain('Tính từ đuôi い');
    expect(decoded[1].tokens[0].kind).toBe('na-adj');
    expect(decoded[2].tokens[0].kind).toBe('verb');
    expect(decoded[2].plainExplanationVi).toContain('Gốc động từ thể ます');
  });

  it('generates accurate Conjugation & Connect Drills and detects Bunpro orange near-misses', () => {
    for (const lvl of ['N5', 'N4', 'N3', 'N2', 'N1'] as const) {
      const pool = buildConjugationDrillPool(lvl, 8);
      expect(pool.length).toBeGreaterThanOrEqual(4);
      for (const q of pool) {
        expect(q.correctAnswer.length).toBeGreaterThan(2);
        expect(q.distractors.length).toBe(3);
        expect(q.distractors).not.toContain(q.correctAnswer);
        expect(q.stepExplanationVi.length).toBeGreaterThan(8);
      }
    }

    // Orange near-miss checks
    expect(evaluateBunproNearMiss('なきゃ', ['なければならない'], 'なければならない').isNearMiss).toBe(true);
    expect(evaluateBunproNearMiss('にもかかわらざ', ['にもかかわらず'], 'にもかかわらず').isNearMiss).toBe(true);
    expect(evaluateBunproNearMiss('静かのに', ['静かなのに', 'しずかなのに'], '静かなのに').isNearMiss).toBe(true);
    expect(evaluateBunproNearMiss('あいうえお', ['にもかかわらず'], 'にもかかわらず').isNearMiss).toBe(false);
  });

  it('extracts useful high-frequency collocations from real grammar examples', () => {
    const cols = vocab.extractGrammarCollocations(
      [
        {
          jp: '強い雨が降っているにもかかわらず、試合は続けられた。',
          en: 'Despite the heavy rain, the match continued.',
          highlight: 'にもかかわらず',
        },
        {
          jp: '忙しいにもかかわらず、来てくれてありがとう。',
          en: 'Thank you for coming despite being busy.',
          highlight: 'にもかかわらず',
        },
      ],
      'にもかかわらず',
      grammar.getTokenizer()
    );

    expect(cols.length).toBeGreaterThanOrEqual(2);
    expect(cols.some((c) => c.headword === '忙しい' || c.headword === '試合')).toBe(true);
  });
});
