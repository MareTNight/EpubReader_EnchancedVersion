/// <reference lib="webworker" />
import JSZip from 'jszip';
import { CoreGrammarEngine, type TokenizerLike } from '../../electron/grammar/grammarEngineCore';
import { CoreVocabEngine, type RawVocabBundle } from '../../electron/grammar/vocabEngineCore';
import {
  loadYomitanDictionaryCore,
  type YomitanCachePayload,
} from '../../electron/grammar/yomitanCore';
import type { AnalyzePageSentenceInput } from '../../electron/grammar/types';
import { idbDelete, idbGet, idbSet } from './idbStore';

interface WorkerRequest {
  id: number;
  type:
    | 'init'
    | 'loadCustomDict'
    | 'resetBundledDict'
    | 'getInfo'
    | 'getVocabInfo'
    | 'analyzePage'
    | 'analyzePageVocab'
    | 'hoverLookup'
    | 'searchVocab'
    | 'getDetail'
    | 'search';
  payload?: Record<string, unknown>;
}

const grammarEngine = new CoreGrammarEngine();
const vocabEngine = new CoreVocabEngine();

const GRAMMAR_CACHE_KEY = 'yomitan_light_index_v2';
const CUSTOM_DICT_BLOB_KEY = 'custom_grammar_dict_zip';
const CUSTOM_DICT_META_KEY = 'custom_grammar_dict_meta';

let baseOrigin = '';

function assetUrl(relPath: string): string {
  const clean = relPath.replace(/^\/+/, '');
  if (baseOrigin) {
    return `${baseOrigin.replace(/\/+$/, '')}/${clean}`;
  }
  return new URL(`/${clean}`, self.location.href).toString();
}

async function gunzipToString(gzBuffer: ArrayBuffer): Promise<string> {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([gzBuffer]).stream().pipeThrough(ds);
    return new Response(stream).text();
  }
  throw new Error('Browser DecompressionStream(gzip) is not available in this WebView');
}

async function initBrowserKuromoji(): Promise<TokenizerLike> {
  // Rewrite Kuromoji's .dat.gz XHR URLs -> .dat.gzbin so Android AAPT2 never strips them
  const proto = XMLHttpRequest.prototype as unknown as {
    open: (...args: unknown[]) => unknown;
    __ttsuPatched?: boolean;
  };
  if (!proto.__ttsuPatched) {
    const origOpen = proto.open;
    proto.open = function (method: unknown, url: unknown, ...rest: unknown[]) {
      const urlStr = typeof url === 'string' ? url : String(url);
      const patched = urlStr.endsWith('.dat.gz') ? `${urlStr}bin` : urlStr;
      return origOpen.call(this, method, patched, ...rest);
    };
    proto.__ttsuPatched = true;
  }

  const kuromojiUrl = assetUrl('vendor/kuromoji.js');
  const resp = await fetch(kuromojiUrl);
  if (!resp.ok) {
    throw new Error(`Failed to fetch kuromoji.js (${resp.status})`);
  }
  const src = await resp.text();
  const mod = { exports: {} as Record<string, unknown> };
  // Evaluate prebuilt Browserify UMD bundle cleanly inside worker
  const fn = new Function('module', 'exports', 'global', 'self', 'window', src);
  fn(mod, mod.exports, self, self, self);

  const kuromoji = mod.exports as {
    builder: (opts: { dicPath: string }) => {
      build: (cb: (err: unknown, tokenizer: TokenizerLike) => void) => void;
    };
  };

  const dicPath = assetUrl('kuromoji-dict/');
  return new Promise<TokenizerLike>((resolve, reject) => {
    kuromoji.builder({ dicPath }).build((err, tokenizer) => {
      if (err) reject(err);
      else resolve(tokenizer);
    });
  });
}

async function loadGrammarZipFromBuffer(
  buf: ArrayBuffer,
  sourceFile: string,
  isCustom: boolean,
  mtimeMs: number
) {
  let zipInstance: JSZip | null = null;
  const getZip = async () => {
    if (!zipInstance) {
      zipInstance = await JSZip.loadAsync(buf);
    }
    return zipInstance;
  };

  const dict = await loadYomitanDictionaryCore({
    sourceFile,
    sourceSize: buf.byteLength,
    sourceMtimeMs: mtimeMs,
    isCustom,
    fallbackTitle: sourceFile,
    getZip,
    readCache: async () => (await idbGet<YomitanCachePayload>('kv', GRAMMAR_CACHE_KEY)) || null,
    writeCache: async (payload) => {
      await idbSet('kv', GRAMMAR_CACHE_KEY, payload);
    },
  });
  grammarEngine.setDictionary(dict);
}

async function loadBundledGrammar() {
  const url = assetUrl('dictionaries/bees-ultimate-grammar-dictionary-en.zip');
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Bundled grammar dictionary missing (${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  await loadGrammarZipFromBuffer(buf, 'bundled:bees-ultimate-grammar-dictionary-en.zip', false, 1);
}

async function loadBundledVocab() {
  let resp = await fetch(assetUrl('dictionaries/vocab-bundle.json.gzbin'));
  if (!resp.ok) {
    resp = await fetch(assetUrl('dictionaries/vocab-bundle.json.gz'));
  }
  if (!resp.ok) {
    throw new Error(`Bundled vocab dictionary missing (${resp.status})`);
  }
  const gzBuf = await resp.arrayBuffer();
  const jsonStr = await gunzipToString(gzBuf);
  const parsed = JSON.parse(jsonStr) as RawVocabBundle;
  vocabEngine.loadParsedBundle(parsed);
}

function buildDictInfo() {
  const d = grammarEngine.getDictionary();
  if (!d) {
    return {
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
  }
  return {
    title: d.meta.title,
    revision: d.meta.revision,
    description: d.meta.description,
    author: d.meta.author,
    entryCount: d.meta.entryCount,
    patternCount: d.meta.patternCount,
    sourceFile: d.meta.sourceFile,
    isCustom: d.meta.isCustom,
    loaded: true,
    stylesCss: d.stylesCss,
  };
}

let initPromise: Promise<void> | null = null;

async function ensureInitialized(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const tokenizer = await initBrowserKuromoji();
    grammarEngine.setTokenizer(tokenizer);

    // Load grammar dictionary (custom from IDB if present, else bundled Bee's Grammar)
    const customBuf = await idbGet<ArrayBuffer>('blobs', CUSTOM_DICT_BLOB_KEY);
    const customMeta = await idbGet<{ name: string; mtimeMs: number }>('kv', CUSTOM_DICT_META_KEY);
    if (customBuf && customMeta) {
      try {
        await loadGrammarZipFromBuffer(customBuf, customMeta.name, true, customMeta.mtimeMs);
      } catch {
        await loadBundledGrammar();
      }
    } else {
      await loadBundledGrammar();
    }

    // Load 219k JMdict + JLPT + Tatoeba + Pitch + KANJIDIC2 bundle
    await loadBundledVocab();
  })();
  return initPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'init': {
        if (typeof req.payload?.baseOrigin === 'string') {
          baseOrigin = req.payload.baseOrigin;
        }
        await ensureInitialized();
        self.postMessage({
          id: req.id,
          ok: true,
          result: { grammar: buildDictInfo(), vocab: vocabEngine.getInfo() },
        });
        break;
      }

      case 'loadCustomDict': {
        await ensureInitialized();
        const fileName = String(req.payload?.fileName || 'custom-grammar.zip');
        const buffer = req.payload?.buffer as ArrayBuffer;
        const mtimeMs = Date.now();
        await idbSet('blobs', CUSTOM_DICT_BLOB_KEY, buffer);
        await idbSet('kv', CUSTOM_DICT_META_KEY, { name: fileName, mtimeMs });
        await loadGrammarZipFromBuffer(buffer, fileName, true, mtimeMs);
        self.postMessage({ id: req.id, ok: true, result: buildDictInfo() });
        break;
      }

      case 'resetBundledDict': {
        await ensureInitialized();
        await idbDelete('blobs', CUSTOM_DICT_BLOB_KEY);
        await idbDelete('kv', CUSTOM_DICT_META_KEY);
        await loadBundledGrammar();
        self.postMessage({ id: req.id, ok: true, result: buildDictInfo() });
        break;
      }

      case 'getInfo': {
        await ensureInitialized();
        self.postMessage({ id: req.id, ok: true, result: buildDictInfo() });
        break;
      }

      case 'getVocabInfo': {
        await ensureInitialized();
        self.postMessage({ id: req.id, ok: true, result: vocabEngine.getInfo() });
        break;
      }

      case 'analyzePage': {
        await ensureInitialized();
        const sentences = (req.payload?.sentences || []) as AnalyzePageSentenceInput[];
        self.postMessage({ id: req.id, ok: true, result: grammarEngine.analyzePage(sentences) });
        break;
      }

      case 'analyzePageVocab': {
        await ensureInitialized();
        const sentences = (req.payload?.sentences || []) as AnalyzePageSentenceInput[];
        self.postMessage({
          id: req.id,
          ok: true,
          result: vocabEngine.analyzePageVocab(sentences, grammarEngine.getTokenizer()),
        });
        break;
      }

      case 'hoverLookup': {
        await ensureInitialized();
        const textSlice = String(req.payload?.textSlice || '');
        const contextSentence =
          typeof req.payload?.contextSentence === 'string'
            ? req.payload.contextSentence
            : undefined;
        const vocabRes = vocabEngine.lookupAtCursor(
          textSlice,
          grammarEngine.getTokenizer(),
          contextSentence
        );
        const grammarHint = grammarEngine.findGrammarAtStart(textSlice);
        if (grammarHint) vocabRes.grammarHint = grammarHint;
        self.postMessage({ id: req.id, ok: true, result: vocabRes });
        break;
      }

      case 'searchVocab': {
        await ensureInitialized();
        const query = String(req.payload?.query || '');
        const limit = Number(req.payload?.limit || 25);
        self.postMessage({ id: req.id, ok: true, result: vocabEngine.searchVocab(query, limit) });
        break;
      }

      case 'getDetail': {
        await ensureInitialized();
        const key = String(req.payload?.key || '');
        const detail = await grammarEngine.getEntryDetail(key);
        self.postMessage({ id: req.id, ok: true, result: detail });
        break;
      }

      case 'search': {
        await ensureInitialized();
        const query = String(req.payload?.query || '');
        const limit = Number(req.payload?.limit || 30);
        self.postMessage({
          id: req.id,
          ok: true,
          result: grammarEngine.searchDictionary(query, limit),
        });
        break;
      }
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
