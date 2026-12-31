import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import kuromoji from 'kuromoji';
import { beforeAll, describe, expect, it } from 'vitest';
import { CoreVocabEngine, type RawVocabBundle } from '../electron/grammar/vocabEngineCore';
import { parseJishoQuery } from '../electron/grammar/jishoSearchCore';
import type { TokenizerLike } from '../electron/grammar/grammarEngineCore';

const ROOT = path.resolve(__dirname, '..');

describe('Yomitan-Grade Japanese Deinflector & Contextual Cursor Lookup', () => {
  const vocabEngine = new CoreVocabEngine();
  let tokenizer: TokenizerLike;

  beforeAll(async () => {
    const vocabPath = path.join(ROOT, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
    const vocabBundle = JSON.parse(
      zlib.gunzipSync(fs.readFileSync(vocabPath)).toString('utf8')
    ) as RawVocabBundle;
    vocabEngine.loadParsedBundle(vocabBundle);

    const dicPath = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');
    tokenizer = await new Promise<TokenizerLike>((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tok) => {
        if (err || !tok) reject(err || new Error('Failed to build kuromoji tokenizer'));
        else resolve(tok as unknown as TokenizerLike);
      });
    });
  }, 30_000);

  it('resolves the exact reported VN bug: 通えたし -> 通う【かよう】 (matchLength=3, potential -> past) instead of 通【つう】', () => {
    const sentence = 'それでも小学校は普通に通えたし、夏休みには真っ黒に日焼けするほど遊んだこともあった。';
    const res = vocabEngine.lookupAtCursor('通えたし、夏休みには', tokenizer, sentence);

    expect(res.matchLength).toBe(3);
    expect(res.matches[0]?.headword).toBe('通う');
    expect(res.matches[0]?.reading).toBe('かよう');
    expect(res.matches[0]?.matchedSurface).toBe('通えた');
    expect(res.matches[0]?.deinflectedFrom).toBe('通う');
    expect(res.matches[0]?.inflectionSteps?.map((s) => s.en)).toEqual(['potential', 'past']);
    // Unrelated 1-char noun 通【つう】 must NOT be at #1
    expect(res.matches.some((m) => m.headword === '通' && m.reading === 'つう')).toBe(false);
  });

  it('accurately resolves stacked verb & adjective conjugations from real LN/VN prose', () => {
    const cases: Array<{
      slice: string;
      expectedRoot: string;
      expectedReading: string;
      expectedSurface: string;
    }> = [
      { slice: '通えなかったから', expectedRoot: '通う', expectedReading: 'かよう', expectedSurface: '通えなかった' },
      { slice: '通えますか', expectedRoot: '通う', expectedReading: 'かよう', expectedSurface: '通えます' },
      { slice: '通いました', expectedRoot: '通う', expectedReading: 'かよう', expectedSurface: '通いました' },
      { slice: '通りました', expectedRoot: '通る', expectedReading: 'とおる', expectedSurface: '通りました' },
      { slice: '通れなかった', expectedRoot: '通る', expectedReading: 'とおる', expectedSurface: '通れなかった' },
      { slice: '食べさせられなかった', expectedRoot: '食べる', expectedReading: 'たべる', expectedSurface: '食べさせられなかった' },
      { slice: '行っちゃったよ', expectedRoot: '行く', expectedReading: 'いく', expectedSurface: '行っちゃった' },
      { slice: '行かなきゃ', expectedRoot: '行く', expectedReading: 'いく', expectedSurface: '行かなきゃ' },
      { slice: '遊んだこともあった', expectedRoot: '遊ぶ', expectedReading: 'あそぶ', expectedSurface: '遊んだ' },
      { slice: '話せなかった', expectedRoot: '話す', expectedReading: 'はなす', expectedSurface: '話せなかった' },
      { slice: '泳げるように', expectedRoot: '泳ぐ', expectedReading: 'およぐ', expectedSurface: '泳げる' },
      { slice: '見れなかった', expectedRoot: '見る', expectedReading: 'みる', expectedSurface: '見れなかった' },
      { slice: '寒くなかった', expectedRoot: '寒い', expectedReading: 'さむい', expectedSurface: '寒くなかった' },
      { slice: '買っといたよ', expectedRoot: '買う', expectedReading: 'かう', expectedSurface: '買っといた' },
      { slice: '日焼けするほど', expectedRoot: '日焼け', expectedReading: 'ひやけ', expectedSurface: '日焼けする' },
      { slice: '心配しなかった', expectedRoot: '心配', expectedReading: 'しんぱい', expectedSurface: '心配しなかった' },
      { slice: '来られなかった', expectedRoot: '来る', expectedReading: 'くる', expectedSurface: '来られなかった' },
      { slice: '知らなかった', expectedRoot: '知る', expectedReading: 'しる', expectedSurface: '知らなかった' },
      { slice: '小学校は普通に', expectedRoot: '小学校', expectedReading: 'しょうがっこう', expectedSurface: '小学校' },
    ];

    for (const c of cases) {
      const res = vocabEngine.lookupAtCursor(c.slice, tokenizer);
      const top = res.matches[0];
      expect(top, `Failed for slice "${c.slice}"`).toBeDefined();
      expect(top.headword, `Wrong headword for "${c.slice}"`).toBe(c.expectedRoot);
      expect(top.reading, `Wrong reading for "${c.slice}"`).toBe(c.expectedReading);
      expect(top.matchedSurface, `Wrong surface span for "${c.slice}"`).toBe(c.expectedSurface);
      expect(res.matchLength, `Wrong matchLength for "${c.slice}"`).toBe(c.expectedSurface.length);
    }
  });

  it('also extracts 通う (not missing) in page-level Vocab analysis and Jisho Pro search', () => {
    const page = vocabEngine.analyzePageVocab(
      [{ index: 0, text: 'それでも小学校は普通に通えたし、夏休みには真っ黒に日焼けするほど遊んだこともあった。', pageStart: 0 }],
      tokenizer
    );
    expect(page.vocabItems.some((v) => v.headword === '通う' && v.reading === 'かよう')).toBe(true);
    expect(page.vocabItems.some((v) => v.headword === '遊ぶ' && v.reading === 'あそぶ')).toBe(true);

    const jisho = vocabEngine.searchJishoWords(parseJishoQuery('通えた'), [], 10);
    expect(jisho[0]?.headword).toBe('通う');
    expect(jisho[0]?.reading).toBe('かよう');
  });

  it('returns BOTH valid homograph roots (通う and 通る) for ambiguous 通っていました with full span length 7', () => {
    const res = vocabEngine.lookupAtCursor('通っていました。', tokenizer);
    expect(res.matchLength).toBe(7);
    const roots = res.matches.map((m) => `${m.headword}:${m.reading}`);
    expect(roots).toContain('通う:かよう');
    expect(roots).toContain('通る:とおる');
    expect(res.matches[0]?.matchedSurface).toBe('通っていました');
  });
});
