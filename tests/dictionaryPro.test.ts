import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  parseJishoQuery,
  romajiToHiraganaStrict,
  stripVietnameseDiacritics,
} from '../electron/grammar/jishoSearchCore';
import { CoreKanjiStrokeEngine, type RawKanjiVgBundle } from '../electron/grammar/kanjiStrokeCore';
import { CoreVocabEngine, type RawVocabBundle } from '../electron/grammar/vocabEngineCore';
import { detectSourceLang, isValidTranslatedText } from '../electron/translation/translator';

const ROOT = path.resolve(__dirname, '..');

describe('Offline Jisho Pro Query Parser & Search Engine', () => {
  const kanjiEngine = new CoreKanjiStrokeEngine();
  const vocabEngine = new CoreVocabEngine();

  beforeAll(() => {
    const kvgPath = path.join(ROOT, 'resources', 'dictionaries', 'kanjivg-bundle.json.gz');
    const vocabPath = path.join(ROOT, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
    const kvgBundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(kvgPath)).toString('utf8')) as RawKanjiVgBundle;
    const vocabBundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(vocabPath)).toString('utf8')) as RawVocabBundle;
    kanjiEngine.loadParsedBundle(kvgBundle);
    vocabEngine.loadParsedBundle(vocabBundle);
  });

  it('parses Jisho hashtags, wildcards, stroke filters, and Romaji accurately', () => {
    const p1 = parseJishoQuery('心配 #kanji');
    expect(p1.mode).toBe('kanji');
    expect(p1.cleanTerm).toBe('心配');

    const p2 = parseJishoQuery('#jlpt-n4 #common #verb tabe*');
    expect(p2.jlpt).toBe('N4');
    expect(p2.commonOnly).toBe(true);
    expect(p2.posFilter).toBe('verb');
    expect(p2.hasWildcard).toBe(true);
    expect(p2.romajiKana).toBe('たべ*');

    const p3 = parseJishoQuery('#kanji #strokes:4');
    expect(p3.mode).toBe('kanji');
    expect(p3.strokeFilter).toBe(4);

    expect(romajiToHiraganaStrict('shinpai')).toBe('しんぱい');
    expect(romajiToHiraganaStrict('shimpai')).toBe('しんぱい');
    expect(stripVietnameseDiacritics('Đồ Phối Tâm')).toBe('do phoi tam');
  });

  it('decomposes 心配 #kanji into 心 (TÂM) and 配 (PHỐI) with compounds and confusable peers', () => {
    const parsed = parseJishoQuery('心配 #kanji');
    const { cards } = kanjiEngine.searchKanjiJisho(parsed, vocabEngine);

    expect(cards.map((c) => c.char)).toEqual(['心', '配']);
    const shin = cards[0];
    const hai = cards[1];

    expect(shin.hanViet).toContain('TÂM');
    expect(shin.strokeCount).toBe(4);
    expect(shin.strokes.length).toBe(4);
    expect(shin.compounds.some((c) => c.headword === '心配' || c.headword === '安心')).toBe(true);

    expect(hai.hanViet).toContain('PHỐI');
    expect(hai.strokeCount).toBe(10);
    expect(hai.radical?.char).toBe('酉');
    expect(hai.components.some((c) => c.char === '己')).toBe(true);
    expect(hai.similarKanji.length).toBeGreaterThan(0);
  });

  it('supports offline Vietnamese Hán Việt search and boosts matching Kanji compounds', () => {
    const parsed = parseJishoQuery('tâm phối');
    const { cards, matchedHanVietChars } = kanjiEngine.searchKanjiJisho(parsed, vocabEngine);

    expect(matchedHanVietChars).toContain('心');
    expect(matchedHanVietChars).toContain('配');
    expect(cards.some((c) => c.char === '心')).toBe(true);
    expect(cards.some((c) => c.char === '配')).toBe(true);

    const words = vocabEngine.searchJishoWords(parsed, matchedHanVietChars, 15);
    expect(words.some((w) => w.headword === '心配')).toBe(true);
  });

  it('powers Jisho Multi-Radical Kanji narrowing (酉 + 己 → 配) with co-occurring radical pruning', () => {
    const catalog = kanjiEngine.getRadicalCatalog();
    expect(catalog.length).toBeGreaterThanOrEqual(10);

    const res = kanjiEngine.findKanjiByRadicals(['酉', '己'], vocabEngine);
    expect(res.totalCount).toBeGreaterThan(0);
    expect(res.kanji.some((k) => k.char === '配')).toBe(true);
    expect(res.availableRadicals).toContain('酉');
    expect(res.availableRadicals).toContain('己');
    // Radical that cannot co-occur with 酉 + 己 should be pruned
    expect(res.availableRadicals).not.toContain('魚');
  });

  it('searches words by Romaji, English, wildcards, and Tatoeba bilingual sentences', () => {
    const byRomaji = vocabEngine.searchJishoWords(parseJishoQuery('shinpai'), [], 10);
    expect(byRomaji[0]?.headword).toBe('心配');

    const byWildcard = vocabEngine.searchJishoWords(parseJishoQuery('心? #common'), [], 20);
    expect(byWildcard.length).toBeGreaterThan(0);
    expect(byWildcard.every((w) => w.headword.length === 2 && w.headword.startsWith('心') && w.common)).toBe(true);

    const sentences = vocabEngine.searchJishoSentences(parseJishoQuery('心配'), 10);
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.some((s) => s.jp.includes('心配'))).toBe(true);
  }, 15000);
});

describe('Translator Language Auto-Detection & Poisoned-Response Guard', () => {
  it('auto-detects Japanese vs English source text cleanly', () => {
    expect(detectSourceLang('先生、頭がおかしくなっちゃったので')).toBe('ja');
    expect(detectSourceLang('to express regret or completion of an action')).toBe('en');
  });

  it('rejects MyMemory quota warnings and Google 302/sorry HTML responses', () => {
    expect(isValidTranslatedText('Lo lắng; bận tâm')).toBe(true);
    expect(isValidTranslatedText('')).toBe(false);
    expect(
      isValidTranslatedText('MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.')
    ).toBe(false);
    expect(
      isValidTranslatedText('<HTML><TITLE>302 Moved</TITLE><A HREF="https://www.google.com/sorry/index">')
    ).toBe(false);
  });
});
