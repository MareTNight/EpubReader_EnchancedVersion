import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { OfflineGrammarEngine } from './grammarEngine';
import { OfflineVocabEngine } from './vocabEngine';
import { CoreKanjiStrokeEngine, type RawKanjiVgBundle } from './kanjiStrokeCore';
import { loadYomitanDictionary } from './yomitanLoader';
import type { AnalyzePageSentenceInput } from './types';

if (!parentPort) {
  throw new Error('Grammar worker must be launched via worker_threads');
}

const grammarEngine = new OfflineGrammarEngine();
const vocabEngine = new OfflineVocabEngine();
const kanjiStrokeEngine = new CoreKanjiStrokeEngine();

let initPromise: Promise<void> | null = null;
let currentDictInfo = {
  title: '',
  revision: '',
  description: '',
  author: '',
  entryCount: 0,
  patternCount: 0,
  sourceFile: '',
  isCustom: false,
  loaded: false,
  stylesCss: '',
};

interface WorkerRequest {
  id: number;
  type:
    | 'init'
    | 'loadDict'
    | 'analyzePage'
    | 'getDetail'
    | 'search'
    | 'getInfo'
    | 'getVocabInfo'
    | 'analyzePageVocab'
    | 'hoverLookup'
    | 'searchVocab'
    | 'sampleGamePool'
    | 'chunkSentence'
    | 'buildFurigana'
    | 'listJlptGrammar'
    | 'getBunproClozePool'
    | 'lookupKanjiWriting'
    | 'extractGrammarCollocations';
  payload?: Record<string, unknown>;
}

async function handleInit(
  kuromojiDictPath: string,
  zipPath: string,
  vocabBundlePath: string,
  kanjiVgBundlePath: string,
  cacheDir: string,
  isCustom: boolean
) {
  await Promise.all([
    grammarEngine.initTokenizer(kuromojiDictPath),
    (async () => {
      const loaded = await loadYomitanDictionary(zipPath, cacheDir, isCustom);
      grammarEngine.setDictionary(loaded);
      currentDictInfo = {
        ...loaded.meta,
        loaded: true,
        stylesCss: loaded.stylesCss,
      };
    })(),
    (async () => {
      if (vocabBundlePath && fs.existsSync(vocabBundlePath)) {
        vocabEngine.loadBundle(vocabBundlePath);
      }
    })(),
    (async () => {
      if (kanjiVgBundlePath && fs.existsSync(kanjiVgBundlePath)) {
        try {
          const raw = zlib.gunzipSync(fs.readFileSync(kanjiVgBundlePath)).toString('utf8');
          kanjiStrokeEngine.loadParsedBundle(JSON.parse(raw) as RawKanjiVgBundle);
        } catch (err) {
          console.error('[KanjiVG] Failed to load bundle:', err);
        }
      }
    })(),
  ]);
}

parentPort.on('message', async (msg: WorkerRequest) => {
  try {
    if (msg.type === 'init') {
      const { kuromojiDictPath, zipPath, vocabBundlePath, kanjiVgBundlePath, cacheDir, isCustom } =
        msg.payload as {
          kuromojiDictPath: string;
          zipPath: string;
          vocabBundlePath: string;
          kanjiVgBundlePath?: string;
          cacheDir: string;
          isCustom: boolean;
        };
      initPromise = handleInit(
        kuromojiDictPath,
        zipPath,
        vocabBundlePath,
        kanjiVgBundlePath || '',
        cacheDir,
        isCustom
      );
      await initPromise;
      parentPort!.postMessage({ id: msg.id, ok: true, result: currentDictInfo });
      return;
    }

    if (initPromise) {
      await initPromise;
    }

    if (msg.type === 'loadDict') {
      const { zipPath, cacheDir, isCustom } = msg.payload as {
        zipPath: string;
        cacheDir: string;
        isCustom: boolean;
      };
      const loaded = await loadYomitanDictionary(zipPath, cacheDir, isCustom);
      grammarEngine.setDictionary(loaded);
      currentDictInfo = {
        ...loaded.meta,
        loaded: true,
        stylesCss: loaded.stylesCss,
      };
      parentPort!.postMessage({ id: msg.id, ok: true, result: currentDictInfo });
      return;
    }

    if (msg.type === 'getInfo') {
      parentPort!.postMessage({ id: msg.id, ok: true, result: currentDictInfo });
      return;
    }

    if (msg.type === 'getVocabInfo') {
      parentPort!.postMessage({ id: msg.id, ok: true, result: vocabEngine.getInfo() });
      return;
    }

    if (msg.type === 'analyzePage') {
      const sentences = (msg.payload?.sentences as AnalyzePageSentenceInput[]) || [];
      const result = grammarEngine.analyzePage(sentences);
      parentPort!.postMessage({ id: msg.id, ok: true, result });
      return;
    }

    if (msg.type === 'analyzePageVocab') {
      const sentences = (msg.payload?.sentences as AnalyzePageSentenceInput[]) || [];
      const result = vocabEngine.analyzePageVocab(sentences, grammarEngine.getTokenizer());
      parentPort!.postMessage({ id: msg.id, ok: true, result });
      return;
    }

    if (msg.type === 'hoverLookup') {
      const textSlice = String(msg.payload?.textSlice || '');
      const contextSentence =
        typeof msg.payload?.contextSentence === 'string' ? msg.payload.contextSentence : undefined;
      const result = vocabEngine.lookupAtCursor(
        textSlice,
        grammarEngine.getTokenizer(),
        contextSentence
      );
      const grammarHint = grammarEngine.findGrammarAtStart(textSlice);
      if (grammarHint) {
        result.grammarHint = grammarHint;
      }
      parentPort!.postMessage({ id: msg.id, ok: true, result });
      return;
    }

    if (msg.type === 'searchVocab') {
      const query = String(msg.payload?.query || '');
      const limit = Number(msg.payload?.limit || 25);
      const result = vocabEngine.searchVocab(query, limit);
      parentPort!.postMessage({ id: msg.id, ok: true, result });
      return;
    }

    if (msg.type === 'getDetail') {
      const key = String(msg.payload?.key || '');
      const detail = await grammarEngine.getEntryDetail(key);
      parentPort!.postMessage({ id: msg.id, ok: true, result: detail });
      return;
    }

    if (msg.type === 'search') {
      const query = String(msg.payload?.query || '');
      const limit = Number(msg.payload?.limit || 30);
      const results = grammarEngine.searchDictionary(query, limit);
      parentPort!.postMessage({ id: msg.id, ok: true, result: results });
      return;
    }

    if (msg.type === 'sampleGamePool') {
      const jlpt = (msg.payload?.jlpt as 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'other' | 'all') || 'all';
      const limit = Number(msg.payload?.limit || 36);
      const requirePitch = Boolean(msg.payload?.requirePitch);
      const requireExamples = Boolean(msg.payload?.requireExamples);
      const vocab = vocabEngine.sampleGameVocab({
        jlpt,
        limit,
        requirePitch,
        requireExamples,
      });
      const grammar = grammarEngine.sampleGameGrammar(jlpt, Math.min(48, limit + 12));
      parentPort!.postMessage({ id: msg.id, ok: true, result: { vocab, grammar } });
      return;
    }

    if (msg.type === 'chunkSentence') {
      const sentence = String(msg.payload?.sentence || '');
      const chunks = vocabEngine.chunkSentenceForScramble(sentence, grammarEngine.getTokenizer());
      parentPort!.postMessage({ id: msg.id, ok: true, result: chunks });
      return;
    }

    if (msg.type === 'buildFurigana') {
      const sentence = String(msg.payload?.sentence || '');
      const targetWord = String(msg.payload?.targetWord || '');
      const targetReading = String(msg.payload?.targetReading || '');
      const res = vocabEngine.buildSentenceFurigana(
        sentence,
        targetWord,
        targetReading,
        grammarEngine.getTokenizer()
      );
      parentPort!.postMessage({ id: msg.id, ok: true, result: res });
      return;
    }

    if (msg.type === 'listJlptGrammar') {
      const jlpt = (msg.payload?.jlpt as 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'other' | 'all') || 'all';
      const query = typeof msg.payload?.query === 'string' ? msg.payload.query : undefined;
      const bunproOnly = Boolean(msg.payload?.bunproOnly);
      const res = grammarEngine.listJlptGrammar({ jlpt, query, bunproOnly });
      parentPort!.postMessage({ id: msg.id, ok: true, result: res });
      return;
    }

    if (msg.type === 'getBunproClozePool') {
      const jlpt = (msg.payload?.jlpt as 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'other' | 'all') || 'all';
      const limit = Number(msg.payload?.limit || 12);
      const keys = Array.isArray(msg.payload?.keys) ? (msg.payload?.keys as string[]) : undefined;
      const res = await grammarEngine.getBunproClozePool({ jlpt, limit, keys });
      parentPort!.postMessage({ id: msg.id, ok: true, result: res });
      return;
    }

    if (msg.type === 'lookupKanjiWriting') {
      const word = String(msg.payload?.word || '');
      const res = kanjiStrokeEngine.lookupWord(word, vocabEngine);
      parentPort!.postMessage({ id: msg.id, ok: true, result: res });
      return;
    }

    if (msg.type === 'extractGrammarCollocations') {
      const examples = (msg.payload?.examples as Array<{ jp: string; en?: string; highlight?: string }>) || [];
      const headword = String(msg.payload?.headword || '');
      const res = vocabEngine.extractGrammarCollocations(
        examples,
        headword,
        grammarEngine.getTokenizer()
      );
      parentPort!.postMessage({ id: msg.id, ok: true, result: res });
      return;
    }

    parentPort!.postMessage({ id: msg.id, ok: false, error: `Unknown worker message: ${msg.type}` });
  } catch (err) {
    parentPort!.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
