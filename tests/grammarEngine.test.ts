import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { loadYomitanDictionary, type LoadedDictionary } from '../electron/grammar/yomitanLoader';
import { OfflineGrammarEngine } from '../electron/grammar/grammarEngine';

const ROOT = path.resolve(__dirname, '..');
const DICT_ZIP = path.join(ROOT, 'resources', 'dictionaries', 'bees-ultimate-grammar-dictionary-en.zip');
const KUROMOJI_DICT = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');

describe("Offline Grammar Engine + Bee's Ultimate Grammar Dictionary", () => {
  let dict: LoadedDictionary;
  let engine: OfflineGrammarEngine;
  const cacheDir = path.join(os.tmpdir(), `ttsu-grammar-test-cache-${Date.now()}`);

  beforeAll(async () => {
    engine = new OfflineGrammarEngine();
    await engine.initTokenizer(KUROMOJI_DICT);
    dict = await loadYomitanDictionary(DICT_ZIP, cacheDir, false);
    engine.setDictionary(dict);
  }, 60_000);

  it('loads Bee Ultimate Grammar Dictionary with rich entries and patterns', () => {
    expect(dict.meta.title).toContain("Bee's Ultimate Grammar Dictionary");
    expect(dict.meta.entryCount).toBeGreaterThan(3000);
    expect(dict.meta.patternCount).toBeGreaterThan(2000);
    expect(dict.stylesCss.length).toBeGreaterThan(1000);
  });

  it('detects canonical, conjugated, and colloquial Japanese grammar points accurately', () => {
    const sentences = [
      {
        index: 0,
        text: '外は朝からずっと強い雨が降り続いているにもかかわらず、古い図書館には多くの人が集まっていた。',
        pageStart: 0,
      },
      {
        index: 1,
        text: '私は今日のうちにレポートを書き終えなければならないので、席を探すことにした。',
        pageStart: 50,
      },
      {
        index: 2,
        text: '資料を調べておくつもりだったが、うっかり寝ちゃったのだ。',
        pageStart: 100,
      },
      {
        index: 3,
        text: 'ノートを家に忘れてしまったかもしれない。諦めるわけにはいかないので、調べるしかない。',
        pageStart: 140,
      },
      {
        index: 4,
        text: 'この図書館では専門書まで自由に読むことができる。美しい景色に見とれざるを得なかった。',
        pageStart: 200,
      },
      {
        index: 5,
        text: 'それは友人から勧められた本に違いない。書き込みをしてはいけない。',
        pageStart: 260,
      },
    ];

    const result = engine.analyzePage(sentences);
    const detectedHeadwords = result.grammarPoints.map((g) => g.headword);
    const detectedAll = new Set(detectedHeadwords);

    console.log('Detected grammar points:', detectedHeadwords);
    console.log('Detected basic particles:', result.basicParticles.map((p) => p.headword));
    console.log('JLPT counts:', result.jlptCounts, 'elapsedMs:', result.elapsedMs);

    expect(result.uniqueGrammarCount).toBeGreaterThanOrEqual(8);

    // Key multi-word / conjugated / colloquial structures
    expect(
      detectedHeadwords.some((h) => h.includes('にもかかわらず'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('なければならない'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('てしまう') || h.includes('ちゃう'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('かもしれない'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('わけにはいかない'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('ことができる'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('ざるを得ない') || h.includes('ざるをえない'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('に違いない') || h.includes('にちがいない'))
    ).toBe(true);
    expect(
      detectedHeadwords.some((h) => h.includes('てはいけない'))
    ).toBe(true);

    // Basic single-char particles must NOT appear in primary grammarPoints
    expect(detectedAll.has('は')).toBe(false);
    expect(detectedAll.has('が')).toBe(false);
    expect(detectedAll.has('を')).toBe(false);
    expect(detectedAll.has('に')).toBe(false);

    // Basic particles should be captured separately
    expect(result.basicParticles.length).toBeGreaterThan(0);

    // Ordinary concrete nouns must NOT be matched as grammar
    expect(detectedAll.has('図書館')).toBe(false);
    expect(detectedAll.has('雨')).toBe(false);
  });

  it('loads rich detail entry including structured content and resolves media', async () => {
    const detail = await engine.getEntryDetail('にかかわらず');
    expect(detail).not.toBeNull();
    expect(detail!.definitions.length).toBeGreaterThan(0);
    expect(detail!.jlpt).toMatch(/^N[1-5]$/);

    // Clean up temp cache
    fs.rmSync(cacheDir, { recursive: true, force: true });
  });
});
