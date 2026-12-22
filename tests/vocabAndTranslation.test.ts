import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { OfflineGrammarEngine } from '../electron/grammar/grammarEngine';
import { OfflineVocabEngine } from '../electron/grammar/vocabEngine';
import { ParagraphTranslator } from '../electron/translation/translator';
import { extractFocusedSentence } from '../src/utils/contextSnippet';

const ROOT = path.resolve(__dirname, '..');
const VOCAB_BUNDLE = path.join(ROOT, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
const KUROMOJI_DICT = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');

describe('Offline Vocab Engine (JMdict + Tatoeba + JLPT + Kanjium + KANJIDIC2) & English Translation', () => {
  const grammarEngine = new OfflineGrammarEngine();
  const vocabEngine = new OfflineVocabEngine();

  beforeAll(async () => {
    await grammarEngine.initTokenizer(KUROMOJI_DICT);
    vocabEngine.loadBundle(VOCAB_BUNDLE);
  }, 60_000);

  it('loads the unified 219k-entry vocab bundle with JLPT, pitch, kanji, and real Tatoeba examples', () => {
    const info = vocabEngine.getInfo();
    expect(info.loaded).toBe(true);
    expect(info.entryCount).toBeGreaterThan(200_000);
    expect(info.jlptEntryCount).toBeGreaterThan(8_000);
    expect(info.exampleWordCount).toBeGreaterThan(25_000);
    expect(info.kanjiCount).toBeGreaterThan(10_000);
  });

  it('extracts page vocab with JLPT level counts and real Tatoeba example sentences', () => {
    const sentences = [
      {
        index: 0,
        text: '外は朝からずっと強い雨が降り続いているにもかかわらず、駅の近くにある古い図書館には思ったより多くの人が集まっていた。',
        pageStart: 0,
      },
      {
        index: 1,
        text: '諦めるわけにはいかないので、美しい景色を見ながら図書館の専門書を調べ直すことにした。',
        pageStart: 60,
      },
    ];

    const res = vocabEngine.analyzePageVocab(sentences, grammarEngine.getTokenizer());
    const headwords = res.vocabItems.map((v) => `${v.headword}(${v.jlpt})`);
    console.log('Extracted page vocab:', headwords);
    console.log('Vocab JLPT counts:', res.jlptCounts, 'elapsedMs:', res.elapsedMs);

    expect(res.totalUniqueVocab).toBeGreaterThanOrEqual(10);
    const libEntry = res.vocabItems.find((v) => v.headword === '図書館');
    expect(libEntry).toBeDefined();
    expect(libEntry!.jlpt).toBe('N5');
    expect(libEntry!.examples.length).toBeGreaterThan(0);
    expect(libEntry!.kanjiBreakdown.length).toBe(3);

    const keshiki = res.vocabItems.find((v) => v.headword === '景色');
    expect(keshiki).toBeDefined();
    expect(keshiki!.jlpt).toBe('N4');
  });

  it('resolves Shift+Hover lookup on conjugated verbs/nouns with real Tatoeba JP+EN examples', () => {
    const tok = grammarEngine.getTokenizer();

    const hover1 = vocabEngine.lookupAtCursor('集まっていた。', tok, '古い図書館には多くの人が集まっていた。');
    expect(hover1.matches.length).toBeGreaterThan(0);
    expect(hover1.matches[0].headword).toBe('集まる');
    expect(hover1.matches[0].jlpt).toBe('N4');
    expect(hover1.matches[0].examples.some((e) => e.source === 'tatoeba' && e.en.length > 0)).toBe(true);

    const hover2 = vocabEngine.lookupAtCursor('忘れてしまったかもしれない。', tok);
    expect(hover2.matches.length).toBeGreaterThan(0);
    expect(hover2.matches[0].headword).toBe('忘れる');
    expect(hover2.matches[0].examples.length).toBeGreaterThan(0);

    const hover3 = vocabEngine.lookupAtCursor('美しい景色に見とれた。', tok);
    expect(hover3.matches.length).toBeGreaterThan(0);
    expect(hover3.matches[0].headword).toBe('美しい');
    expect(hover3.matches[0].pitch.length).toBeGreaterThan(0);
    expect(hover3.matches[0].examples.length).toBeGreaterThan(0);
  });

  it('translates Japanese paragraph to English, Vietnamese, and Bilingual with separate offline caches', async () => {
    const tmpDir = path.join(os.tmpdir(), `ttsu-tr-test-${Date.now()}`);
    const tr = new ParagraphTranslator(tmpDir);
    const sample = '古い図書館には思ったより多くの人が集まっていた。';

    const enFirst = await tr.translateParagraph(sample, { provider: 'google', targetLang: 'en' });
    expect(enFirst.translatedText.toLowerCase()).toContain('library');
    expect(enFirst.cached).toBe(false);

    const enSecond = await tr.translateParagraph(sample, { provider: 'google', targetLang: 'en' });
    expect(enSecond.translatedText).toBe(enFirst.translatedText);
    expect(enSecond.cached).toBe(true);

    const viFirst = await tr.translateParagraph(sample, { provider: 'google', targetLang: 'vi' });
    expect(viFirst.translatedText.toLowerCase()).toContain('thư viện');
    expect(viFirst.cached).toBe(false);

    const both = await tr.translateParagraph(sample, { provider: 'google', targetLang: 'both' });
    expect(both.translatedVi?.toLowerCase()).toContain('thư viện');
    expect(both.translatedEn?.toLowerCase()).toContain('library');
    expect(both.cached).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }, 25_000);

  it('trims overly long multi-clause sentences into focused clauses and preserves 放課後 / 職員室 / 小学生 compounds', () => {
    const longSentence =
      '小学生なりの小さな手をきちんとあげ、立ちあがってそう言ったら、放課後、職員室に来なさいと言われた上に、校庭もちゃんと走らされてしまったことについて、私、小柳奈ノ花は納得がいっていません。';

    const focused = extractFocusedSentence(longSentence, '放課後', 50);
    expect(focused.trimmed).toBe(true);
    expect(focused.text).toContain('放課後');
    expect(focused.text.length).toBeLessThanOrEqual(52);
    expect(focused.text).not.toContain('小柳奈ノ花');

    const res = vocabEngine.analyzePageVocab(
      [{ index: 0, text: longSentence, pageStart: 0 }],
      grammarEngine.getTokenizer()
    );
    const headwords = res.vocabItems.map((v) => v.headword);
    expect(headwords).toContain('放課後');
    expect(headwords).toContain('職員室');
    expect(headwords).toContain('小学生');
  });
});
