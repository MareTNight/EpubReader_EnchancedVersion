import http from 'node:http';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  formatCardFieldValue,
  getAnkiMetadata,
  guessAnkiFieldMap,
  installTtsuNoteType,
  pushCardsBatchToAnki,
  pushCardToAnki,
  testAnkiConnect,
  TTSU_ANKI_MODEL_NAME,
  type AnkiConnectConfig,
} from '../electron/srs/ankiConnect';
import { OfflineGrammarEngine } from '../electron/grammar/grammarEngine';
import { OfflineVocabEngine } from '../electron/grammar/vocabEngine';
import { normalizeReadingAnswer, romajiToHiragana } from '../src/utils/romajiToKana';

const ROOT = path.resolve(__dirname, '..');
const VOCAB_BUNDLE = path.join(ROOT, 'resources', 'dictionaries', 'vocab-bundle.json.gz');
const KUROMOJI_DICT = path.join(ROOT, 'node_modules', 'kuromoji', 'dict');

describe('AnkiConnect v6 Bridge & Immersion Mini-Games Engine', () => {
  let server: http.Server;
  let mockUrl = '';
  const createdModels: string[] = [];
  const storedMedia: Array<{ filename: string; data: string }> = [];
  const addedNotes: Array<{ deckName: string; modelName: string; fields: Record<string, string>; tags: string[] }> = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(Buffer.from(c)));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          action: string;
          params?: Record<string, unknown>;
        };
        let result: unknown = null;
        if (body.action === 'version') {
          result = 6;
        } else if (body.action === 'deckNames') {
          result = ['Default', 'core10k', 'Japanese Immersion'];
        } else if (body.action === 'modelNames') {
          result = ['Core 10k', 'Basic', ...createdModels];
        } else if (body.action === 'modelFieldNames') {
          const m = String(body.params?.modelName || '');
          if (m === TTSU_ANKI_MODEL_NAME) {
            result = [
              'Expression', 'Reading', 'PitchHtml', 'JLPT', 'Kind', 'Meaning',
              'FrontPrompt', 'BackSentence', 'TranslationVi', 'TranslationEn',
              'ExtraExamples', 'Audio', 'BookSource', 'Notes',
            ];
          } else {
            result = ['Expression', 'Reading', 'Sentence', 'SentenceMeaning', 'Glossary', 'Audio', 'PitchAccent'];
          }
        } else if (body.action === 'createModel') {
          createdModels.push(String(body.params?.modelName));
          result = { id: 123456 };
        } else if (body.action === 'createDeck') {
          result = 999;
        } else if (body.action === 'storeMediaFile') {
          storedMedia.push({
            filename: String(body.params?.filename),
            data: String(body.params?.data),
          });
          result = body.params?.filename;
        } else if (body.action === 'canAddNotes') {
          const notes = (body.params?.notes as Array<{ fields: Record<string, string> }>) || [];
          result = notes.map(
            (n) => !addedNotes.some((existing) => existing.fields.Expression === n.fields.Expression)
          );
        } else if (body.action === 'addNote') {
          const note = body.params?.note as (typeof addedNotes)[number];
          addedNotes.push(note);
          result = 1000 + addedNotes.length;
        } else if (body.action === 'guiBrowse') {
          result = [1001];
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ result, error: null }));
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          mockUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('connects to AnkiConnect v6, lists decks/models/fields, auto-maps fields, and installs Ttsu Immersion Pro', async () => {
    const ping = await testAnkiConnect(mockUrl);
    expect(ping.connected).toBe(true);
    expect(ping.version).toBe(6);

    const meta = await getAnkiMetadata(mockUrl, '', 'Core 10k');
    expect(meta.connected).toBe(true);
    expect(meta.decks).toContain('core10k');
    expect(meta.fields).toContain('Expression');

    const mapped = guessAnkiFieldMap(meta.fields);
    expect(mapped.Expression).toBe('{expression}');
    expect(mapped.Reading).toBe('{reading}');
    expect(mapped.Sentence).toBe('{sentence_highlighted}');
    expect(mapped.Glossary).toBe('{meaning}');
    expect(mapped.Audio).toBe('{word_audio}');
    expect(mapped.PitchAccent).toBe('{pitch}');

    const basicMapped = guessAnkiFieldMap(['Front', 'Back']);
    expect(basicMapped.Front).toBe('{basic_front}');
    expect(basicMapped.Back).toBe('{basic_back}');

    const installed = await installTtsuNoteType(mockUrl);
    expect(installed.created).toBe(true);
    expect(installed.modelName).toBe(TTSU_ANKI_MODEL_NAME);
  });

  it('pushes cards with audio media upload, formats highlighted sentences, and prevents duplicates', async () => {
    const fakeAudioEngine = {
      speak: async () => ({
        dataUrl: 'data:audio/mpeg;base64,SUQzAwAAAAA=',
        provider: 'mock',
        cached: true,
      }),
    } as unknown as Parameters<typeof pushCardToAnki>[2];

    const cfg: AnkiConnectConfig = {
      enabled: true,
      url: mockUrl,
      deckName: 'core10k',
      modelName: 'Core 10k',
      fieldMap: {
        Expression: '{expression}',
        Reading: '{reading}',
        Sentence: '{sentence_highlighted}',
        Glossary: '{meaning}',
        Audio: '{word_audio}',
        SentenceAudio: '{sentence_audio}',
        PitchAccent: '{pitch}',
      },
      tags: 'ttsu-reader',
      includeAudio: true,
      autoSyncOnMine: false,
      allowDuplicate: false,
    };

    const card = {
      kind: 'vocab' as const,
      expression: '放課後',
      reading: 'ほうかご',
      jlpt: 'N4' as const,
      pitch: [3],
      meaning: 'after school',
      sentenceJp: '…放課後、職員室に来なさいと言われた…',
      sentenceVi: 'Sau giờ học hãy đến phòng giáo viên.',
      sentenceEn: 'Come to the staff room after school.',
    };

    const r1 = await pushCardToAnki(card, cfg, fakeAudioEngine, {
      preset: 'anime-female',
      speed: 1,
      pitchShift: 0,
    });
    expect(r1.status).toBe('added');
    expect(r1.noteId).toBeGreaterThan(1000);
    // BOTH word-only audio AND sentence audio uploaded separately!
    expect(storedMedia.length).toBe(2);
    expect(addedNotes[0].fields.Audio).toMatch(/^\[sound:ttsu_w_[a-f0-9]+\.mp3\]$/);
    expect(addedNotes[0].fields.SentenceAudio).toMatch(/^\[sound:ttsu_s_[a-f0-9]+\.mp3\]$/);
    expect(addedNotes[0].fields.Sentence).toContain('color:#b86b2b');
    expect(addedNotes[0].tags).toContain('jlpt::N4');

    // Second push of same expression -> detected as duplicate cleanly!
    const r2 = await pushCardToAnki(card, cfg, fakeAudioEngine, {
      preset: 'anime-female',
      speed: 1,
      pitchShift: 0,
    });
    expect(r2.status).toBe('duplicate');

    const batch = await pushCardsBatchToAnki(
      [card, { ...card, expression: '職員室', reading: 'しょくいんしつ' }],
      cfg,
      fakeAudioEngine,
      { preset: 'anime-female', speed: 1, pitchShift: 0 }
    );
    expect(batch.added).toBe(1);
    expect(batch.duplicates).toBe(1);
    expect(batch.failed).toBe(0);

    // Format helper sanity check
    expect(formatCardFieldValue('{furigana}', card)).toBe('放課後[ほうかご]');
  });

  it('converts Romaji to Hiragana live (including combos, sokuon, and n) for Kanji Reading Blitz', () => {
    expect(romajiToHiragana('shokuinshitsu')).toBe('しょくいんしつ');
    expect(romajiToHiragana('houkago')).toBe('ほうかご');
    expect(romajiToHiragana('gakkou')).toBe('がっこう');
    expect(romajiToHiragana('matcha')).toBe('まっちゃ');
    expect(normalizeReadingAnswer('toshokan')).toBe('としょかん');
    expect(normalizeReadingAnswer('トショカン')).toBe('としょかん');
  });

  it('samples offline JLPT game pool and chunks Japanese sentences naturally for Sentence Scramble', async () => {
    const grammarEngine = new OfflineGrammarEngine();
    const vocabEngine = new OfflineVocabEngine();
    await grammarEngine.initTokenizer(KUROMOJI_DICT);
    vocabEngine.loadBundle(VOCAB_BUNDLE);

    const pitchPool = vocabEngine.sampleGameVocab({ jlpt: 'N4', limit: 15, requirePitch: true });
    expect(pitchPool.length).toBeGreaterThanOrEqual(10);
    expect(pitchPool.every((v) => v.pitch.length > 0 && v.jlpt === 'N4')).toBe(true);

    const chunks = vocabEngine.chunkSentenceForScramble(
      '放課後、職員室に来なさいと言われた。',
      grammarEngine.getTokenizer()
    );
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks.join('')).toBe('放課後、職員室に来なさいと言われた。');

    // Verify Kuromoji Ruby Furigana with okurigana stripping (matching Core10k Screenshot 2)
    const furi = vocabEngine.buildSentenceFurigana(
      '指示されたとおりに進んでください。',
      '指示',
      'しじ',
      grammarEngine.getTokenizer()
    );
    expect(furi.rubyHtml).toContain('<ruby>指示<rt>しじ</rt></ruby>');
    expect(furi.rubyHtml).toContain('<ruby>進<rt>すす</rt></ruby>ん');
    expect(furi.rubyHtml).toContain('color:#b86b2b');
  }, 45_000);
});
