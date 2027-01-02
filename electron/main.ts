import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, net, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import JSZip from 'jszip';
import { LibraryStore } from './storage/libraryStore';
import { StudyStore, type StudyStatus } from './storage/studyStore';
import { ParagraphTranslator, type TranslationTargetLang } from './translation/translator';
import { JapaneseAudioEngine } from './audio/ttsEngine';
import { SrsStore } from './srs/srsStore';
import { exportAnkiApkgBuffer } from './srs/apkgExporter';
import { VnManager, type VnSessionRecord } from './vn/vnManager';
import { MediaManager, type WebVideoHeartbeat } from './media/mediaManager';
import { KitsunekkoClient } from './media/kitsunekkoClient';
import { parseSubtitleBuffer } from './media/subtitleParser';
import {
  DEFAULT_ANKI_CONNECT_CONFIG,
  getAnkiMetadata,
  installTtsuNoteType,
  openInAnkiBrowser,
  pushCardsBatchToAnki,
  pushCardToAnki,
  testAnkiConnect,
  type AnkiCardPayload,
  type AnkiConnectConfig,
} from './srs/ankiConnect';
import type { Rating } from './srs/fsrs';
import {
  checkForGitHubUpdate,
  downloadUpdateBinary,
  fetchGitHubChangelog,
  GITHUB_RELEASES_WEB_URL,
  GITHUB_REPO_NAME,
  GITHUB_REPO_OWNER,
  launchDetachedInstaller,
} from './updater/githubUpdater';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ttsu-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
  {
    scheme: 'ttsu-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let libraryStore: LibraryStore;
let studyStore: StudyStore;
let translator: ParagraphTranslator;
let audioEngine: JapaneseAudioEngine;
let srsStore: SrsStore;
let vnManager: VnManager;
let mediaManager: MediaManager;
let kitsunekkoClient: KitsunekkoClient;
let customUiDir: string;

let grammarWorker: Worker | null = null;
let nextReqId = 1;
const pendingWorkerReqs = new Map<
  number,
  { resolve: (val: unknown) => void; reject: (err: Error) => void }
>();

function getBundledResourcePath(...segments: string[]): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, ...segments);
  }
  return path.join(__dirname, '..', 'resources', ...segments);
}

function getKuromojiDictPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'kuromoji-dict');
  }
  return path.join(__dirname, '..', 'node_modules', 'kuromoji', 'dict');
}

function getBundledDictionaryZipPath(): string {
  return getBundledResourcePath('dictionaries', 'bees-ultimate-grammar-dictionary-en.zip');
}

function getBundledVocabBundlePath(): string {
  return getBundledResourcePath('dictionaries', 'vocab-bundle.json.gz');
}

function getBundledKanjiVgBundlePath(): string {
  return getBundledResourcePath('dictionaries', 'kanjivg-bundle.json.gz');
}

function getSampleEpubPath(): string {
  return getBundledResourcePath('samples', 'sample-japanese-story.epub');
}

function callWorker(type: string, payload?: Record<string, unknown>): Promise<unknown> {
  if (!grammarWorker) {
    return Promise.reject(new Error('Grammar worker not started'));
  }
  const id = nextReqId++;
  return new Promise((resolve, reject) => {
    pendingWorkerReqs.set(id, { resolve, reject });
    grammarWorker!.postMessage({ id, type, payload });
  });
}

function startGrammarWorker(): void {
  const workerPath = path.join(__dirname, 'grammar', 'worker.js');
  grammarWorker = new Worker(workerPath);

  grammarWorker.on('message', (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
    const req = pendingWorkerReqs.get(msg.id);
    if (!req) return;
    pendingWorkerReqs.delete(msg.id);
    if (msg.ok) req.resolve(msg.result);
    else req.reject(new Error(msg.error || 'Worker error'));
  });

  grammarWorker.on('error', (err) => {
    console.error('[GrammarWorker] Error:', err);
    for (const [id, req] of pendingWorkerReqs) {
      req.reject(err instanceof Error ? err : new Error(String(err)));
      pendingWorkerReqs.delete(id);
    }
  });

  grammarWorker.on('exit', (code) => {
    if (code !== 0) {
      for (const [id, req] of pendingWorkerReqs) {
        req.reject(new Error(`Grammar worker exited with code ${code}`));
        pendingWorkerReqs.delete(id);
      }
    }
  });

  const userData = app.getPath('userData');
  const cacheDir = path.join(userData, 'dict-cache');
  const settings = studyStore.getSettings();
  const customPath = settings.customDictionaryPath;
  const hasCustom = Boolean(customPath && fs.existsSync(customPath));
  const zipPath = hasCustom ? customPath! : getBundledDictionaryZipPath();

  callWorker('init', {
    kuromojiDictPath: getKuromojiDictPath(),
    zipPath,
    vocabBundlePath: getBundledVocabBundlePath(),
    kanjiVgBundlePath: getBundledKanjiVgBundlePath(),
    cacheDir,
    isCustom: hasCustom,
  }).catch((err) => {
    console.error('[GrammarWorker] Init failed:', err);
  });
}

function copyDirRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    title: 'Ttsu Grammar Reader',
    autoHideMenuBar: true,
    backgroundColor: '#18181b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
      nodeIntegrationInSubFrames: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const isDev =
    !app.isPackaged &&
    Boolean(process.env.VITE_DEV_SERVER_URL || process.env.NODE_ENV === 'development');
  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Safety guard: never allow the window to get trapped in native OS fullscreen without titlebar
  const ensureExitNativeFullscreen = () => {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(false);
      }
    }, 60);
  };
  mainWindow.on('leave-html-full-screen', ensureExitNativeFullscreen);
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.key === 'Escape' || input.key === 'F11') &&
      mainWindow &&
      !mainWindow.isDestroyed() &&
      mainWindow.isFullScreen()
    ) {
      ensureExitNativeFullscreen();
    }
  });
}

function registerIpcHandlers(): void {
  // Library handlers
  ipcMain.handle('library:getAll', () => libraryStore.getAll());
  ipcMain.handle('library:addFromPath', async (_e, filePath: string) =>
    libraryStore.addFromPath(filePath)
  );
  ipcMain.handle('library:addFromBuffer', async (_e, fileName: string, arrayBuf: ArrayBuffer) =>
    libraryStore.addFromBuffer(fileName, Buffer.from(arrayBuf))
  );

  ipcMain.handle('library:openDialog', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select Japanese EPUB files',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'EPUB Ebooks', extensions: ['epub'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return [];
    const added = [];
    for (const fp of res.filePaths) {
      added.push(await libraryStore.addFromPath(fp));
    }
    return added;
  });

  ipcMain.handle('library:importSample', async () => {
    const samplePath = getSampleEpubPath();
    if (!fs.existsSync(samplePath)) return null;
    return libraryStore.addFromPath(samplePath);
  });

  ipcMain.handle('library:delete', (_e, bookId: string) => libraryStore.delete(bookId));
  ipcMain.handle('library:readBuffer', (_e, bookId: string) => {
    const buf = libraryStore.readBookBuffer(bookId);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  });
  ipcMain.handle('library:updateProgress', (_e, bookId: string, progress) =>
    libraryStore.updateProgress(bookId, progress)
  );

  // Settings & Study Status
  ipcMain.handle('settings:get', () => studyStore.getSettings());
  ipcMain.handle('settings:save', (_e, patch) => studyStore.saveSettings(patch));
  ipcMain.handle('study:getAll', () => studyStore.getStatuses());
  ipcMain.handle('study:setStatus', (_e, grammarKey: string, status: StudyStatus) =>
    studyStore.setStatus(grammarKey, status)
  );
  ipcMain.handle('vocabStudy:getAll', () => studyStore.getVocabStatuses());
  ipcMain.handle('vocabStudy:setStatus', (_e, vocabId: string, status: StudyStatus) =>
    studyStore.setVocabStatus(vocabId, status)
  );

  // Grammar & Vocab Dictionaries
  ipcMain.handle('grammar:getInfo', () => callWorker('getInfo'));
  ipcMain.handle('vocab:getInfo', () => callWorker('getVocabInfo'));

  ipcMain.handle('grammar:importDialog', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Import Yomitan Grammar Dictionary (.zip)',
      properties: ['openFile'],
      filters: [{ name: 'Yomitan Dictionary ZIP', extensions: ['zip'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;

    const srcPath = res.filePaths[0];
    const userData = app.getPath('userData');
    const customDir = path.join(userData, 'custom-dictionaries');
    fs.mkdirSync(customDir, { recursive: true });
    const destPath = path.join(customDir, path.basename(srcPath));
    fs.copyFileSync(srcPath, destPath);

    const cacheDir = path.join(userData, 'dict-cache');
    const info = await callWorker('loadDict', {
      zipPath: destPath,
      cacheDir,
      isCustom: true,
    });
    studyStore.saveSettings({ customDictionaryPath: destPath });
    return info;
  });

  ipcMain.handle('grammar:resetBundled', async () => {
    const userData = app.getPath('userData');
    const cacheDir = path.join(userData, 'dict-cache');
    const bundled = getBundledDictionaryZipPath();
    const info = await callWorker('loadDict', {
      zipPath: bundled,
      cacheDir,
      isCustom: false,
    });
    studyStore.saveSettings({ customDictionaryPath: '' });
    return info;
  });

  ipcMain.handle('grammar:analyzePage', (_e, sentences) => callWorker('analyzePage', { sentences }));
  ipcMain.handle('vocab:analyzePage', (_e, sentences) =>
    callWorker('analyzePageVocab', { sentences })
  );
  ipcMain.handle('vocab:hoverLookup', (_e, textSlice: string, contextSentence?: string) =>
    callWorker('hoverLookup', { textSlice, contextSentence })
  );
  ipcMain.handle('vocab:search', (_e, query: string, limit?: number) =>
    callWorker('searchVocab', { query, limit })
  );
  ipcMain.handle('grammar:getDetail', (_e, key: string) => callWorker('getDetail', { key }));
  ipcMain.handle('grammar:search', (_e, query: string, limit?: number) =>
    callWorker('search', { query, limit })
  );

  // Vietnamese / English / Bilingual Paragraph Translation
  const getTranslationConfig = (targetLangOverride?: TranslationTargetLang) => {
    const s = studyStore.getSettings();
    return {
      provider: s.translationProvider || 'google',
      targetLang: targetLangOverride || s.translationTargetLang || 'vi',
      apiKey: s.translationApiKey,
      customEndpoint: s.translationEndpoint,
      customModel: s.translationModel,
    };
  };
  ipcMain.handle('translate:paragraph', (_e, text: string, targetLang?: TranslationTargetLang) =>
    translator.translateParagraph(text, getTranslationConfig(targetLang))
  );
  ipcMain.handle('translate:many', (_e, paragraphs: string[], targetLang?: TranslationTargetLang) =>
    translator.translateMany(paragraphs, getTranslationConfig(targetLang))
  );

  // Japanese Pronunciation Audio
  ipcMain.handle(
    'audio:speak',
    (_e, req: { text: string; reading?: string; isSingleWord?: boolean }) => {
      const s = studyStore.getSettings();
      return audioEngine.speak(req, {
        preset: s.voicePreset || 'anime-female',
        speed: s.voiceSpeed || 1.0,
        pitchShift: s.voicePitchShift || 0,
        voicevoxUrl: s.voicevoxUrl || 'http://127.0.0.1:50021',
        voicevoxSpeaker: s.voicevoxSpeaker ?? 8,
      });
    }
  );
  ipcMain.handle('audio:checkVoicevox', (_e, url?: string) =>
    audioEngine.checkVoicevoxAvailable(url || studyStore.getSettings().voicevoxUrl)
  );

  // Custom Background & Live2D Assets
  ipcMain.handle('ui:pickBackground', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose Custom Background (Image or Video Wallpaper)',
      properties: ['openFile'],
      filters: [
        { name: 'Images & Videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const src = res.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    const isVideo = ext === '.mp4' || ext === '.webm';
    const bgDir = path.join(customUiDir, 'bg');
    fs.mkdirSync(bgDir, { recursive: true });
    const fileName = `wallpaper-${Date.now()}${ext}`;
    fs.copyFileSync(src, path.join(bgDir, fileName));
    const url = `ttsu-asset://custom/bg/${encodeURIComponent(fileName)}`;
    return { url, type: isVideo ? 'video' : 'image' };
  });

  ipcMain.handle('ui:pickL2dZip', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Import Live2D Cubism 3/4 Model (.zip containing *.model3.json)',
      properties: ['openFile'],
      filters: [{ name: 'Live2D Model Archive (.zip)', extensions: ['zip'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;

    const zipPath = res.filePaths[0];
    const zip = await JSZip.loadAsync(fs.readFileSync(zipPath));
    const destSub = `l2d-zip-${Date.now()}`;
    const destRoot = path.join(customUiDir, destSub);
    fs.mkdirSync(destRoot, { recursive: true });

    let modelJsonRel: string | null = null;
    for (const [entryName, file] of Object.entries(zip.files)) {
      if (file.dir) continue;
      const safeName = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
      if (safeName.includes('..') || safeName.endsWith('.cmo3') || safeName.endsWith('.can3')) {
        continue;
      }
      const outPath = path.join(destRoot, safeName);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const buf = await file.async('nodebuffer');
      fs.writeFileSync(outPath, buf);
      if (safeName.toLowerCase().endsWith('.model3.json') && !modelJsonRel) {
        modelJsonRel = safeName;
      }
    }

    if (!modelJsonRel) {
      fs.rmSync(destRoot, { recursive: true, force: true });
      throw new Error('Could not find a *.model3.json file inside the selected ZIP archive.');
    }

    const encodedRel = modelJsonRel
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    return {
      url: `ttsu-asset://custom/${destSub}/${encodedRel}`,
      name: path.basename(modelJsonRel, '.model3.json'),
    };
  });

  ipcMain.handle('ui:pickL2dMedia', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Choose Animated Character (Transparent WebM / GIF / WebP / PNG)',
      properties: ['openFile'],
      filters: [{ name: 'Animated Character Media', extensions: ['webm', 'gif', 'webp', 'png', 'apng'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const src = res.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    const l2dDir = path.join(customUiDir, 'l2d-media');
    fs.mkdirSync(l2dDir, { recursive: true });
    const fileName = `character-${Date.now()}${ext}`;
    fs.copyFileSync(src, path.join(l2dDir, fileName));
    return { url: `ttsu-asset://custom/l2d-media/${encodeURIComponent(fileName)}` };
  });

  ipcMain.handle('ui:pickL2dFolder', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select Live2D HTML/WebGL Widget Folder (containing index.html)',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const srcDir = res.filePaths[0];
    const indexHtml = path.join(srcDir, 'index.html');
    if (!fs.existsSync(indexHtml)) {
      throw new Error('Selected Live2D folder must contain an index.html entry file.');
    }
    const destSub = `l2d-html-${Date.now()}`;
    const destDir = path.join(customUiDir, destSub);
    copyDirRecursive(srcDir, destDir);
    return { url: `ttsu-asset://custom/${destSub}/index.html` };
  });

  // FSRS-5 Immersion SRS Deck
  ipcMain.handle('srs:getDecks', () => srsStore.getDecks());
  ipcMain.handle('srs:createDeck', (_e, input) => srsStore.createDeck(input));
  ipcMain.handle('srs:updateDeck', (_e, deckId: string, patch) =>
    srsStore.updateDeck(deckId, patch)
  );
  ipcMain.handle('srs:deleteDeck', (_e, deckId: string) => srsStore.deleteDeck(deckId));
  ipcMain.handle('srs:addCard', (_e, input) => srsStore.addCard(input));
  ipcMain.handle('srs:getCards', (_e, deckId?: string) => srsStore.getCards(deckId));
  ipcMain.handle('srs:getMinedKeys', () => srsStore.getMinedSourceKeys());
  ipcMain.handle('srs:updateCard', (_e, cardId: string, patch) =>
    srsStore.updateCard(cardId, patch)
  );
  ipcMain.handle('srs:deleteCard', (_e, cardId: string) => srsStore.deleteCard(cardId));
  ipcMain.handle('srs:deleteCards', (_e, cardIds: string[]) => srsStore.deleteCards(cardIds));
  ipcMain.handle('srs:moveCards', (_e, cardIds: string[], targetDeckId: string) =>
    srsStore.moveCards(cardIds, targetDeckId)
  );
  ipcMain.handle('srs:setSuspendedBulk', (_e, cardIds: string[], suspended: boolean) =>
    srsStore.setSuspendedBulk(cardIds, suspended)
  );
  ipcMain.handle('srs:getDueQueue', (_e, deckId?: string, cramMode?: boolean) =>
    srsStore.getDueQueue(deckId, Date.now(), Boolean(cramMode))
  );
  ipcMain.handle('srs:submitReview', (_e, cardId: string, rating: Rating, durationMs?: number) =>
    srsStore.submitReview(cardId, rating, durationMs || 0)
  );
  ipcMain.handle('srs:undoReview', () => srsStore.undoLastReview());
  ipcMain.handle('srs:buryCard', (_e, cardId: string) => srsStore.buryCard(cardId));
  ipcMain.handle('srs:unburyAll', (_e, deckId?: string) => srsStore.unburyAll(deckId));
  ipcMain.handle('srs:getAnalytics', (_e, deckId?: string) => srsStore.getAnalytics(deckId));

  ipcMain.handle('srs:exportApkg', async (_e, deckId?: string) => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const decks = srsStore.getDecks();
    const targetDeck = (deckId ? decks.find((d) => d.id === deckId) : decks[0]) || decks[0];
    const safeName = (targetDeck?.name || 'ttsu-immersion-deck')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .trim();
    const res = await dialog.showSaveDialog(win!, {
      title: 'Export Native Anki Deck Package (.apkg)',
      defaultPath: `${safeName}.apkg`,
      filters: [{ name: 'Anki Deck Package (.apkg)', extensions: ['apkg'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const cards = srsStore.getCards(deckId);
    const audioCacheDir = path.join(app.getPath('userData'), 'audio-cache');
    const out = await exportAnkiApkgBuffer({
      deck: targetDeck,
      cards,
      audioCacheDir,
    });
    fs.writeFileSync(res.filePath, out.buffer);
    return { filePath: res.filePath, cardCount: out.cardCount, mediaCount: out.mediaCount };
  });

  ipcMain.handle('srs:exportAnki', async (_e, deckId?: string) => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showSaveDialog(win!, {
      title: 'Export Anki-Compatible Deck (.txt TSV)',
      defaultPath: 'ttsu-immersion-anki-deck.txt',
      filters: [{ name: 'Anki TSV Import File', extensions: ['txt', 'tsv'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const tsv = srsStore.exportAnkiTsv(deckId);
    fs.writeFileSync(res.filePath, tsv, 'utf8');
    return res.filePath;
  });

  // External Anki Desktop Bridge (AnkiConnect v6 — zero CORS via Electron Main)
  const getAnkiConfig = (): AnkiConnectConfig => ({
    ...DEFAULT_ANKI_CONNECT_CONFIG,
    ...(studyStore.getSettings().ankiConnect || {}),
  });

  const getTtsConfig = () => {
    const s = studyStore.getSettings();
    return {
      preset: s.voicePreset || 'anime-female',
      speed: s.voiceSpeed || 1.0,
      pitchShift: s.voicePitchShift || 0,
      voicevoxUrl: s.voicevoxUrl || 'http://127.0.0.1:50021',
      voicevoxSpeaker: s.voicevoxSpeaker ?? 8,
    };
  };

  ipcMain.handle('anki:test', (_e, url?: string, apiKey?: string) => {
    const cfg = getAnkiConfig();
    return testAnkiConnect(url || cfg.url, apiKey !== undefined ? apiKey : cfg.apiKey);
  });

  ipcMain.handle('anki:getMeta', (_e, url?: string, apiKey?: string, modelName?: string) => {
    const cfg = getAnkiConfig();
    return getAnkiMetadata(
      url || cfg.url,
      apiKey !== undefined ? apiKey : cfg.apiKey,
      modelName || cfg.modelName
    );
  });

  ipcMain.handle('anki:installTtsuModel', (_e, url?: string, apiKey?: string) => {
    const cfg = getAnkiConfig();
    return installTtsuNoteType(url || cfg.url, apiKey !== undefined ? apiKey : cfg.apiKey);
  });

  const enrichWithFurigana = async (payload: AnkiCardPayload): Promise<AnkiCardPayload> => {
    if (!payload.sentenceJp || payload.sentenceFuriganaHtml) return payload;
    try {
      const furi = (await callWorker('buildFurigana', {
        sentence: payload.sentenceJp,
        targetWord: payload.expression,
        targetReading: payload.reading || '',
      })) as { rubyHtml: string; ankiBracket: string };
      return {
        ...payload,
        sentenceFuriganaHtml: furi.rubyHtml,
        sentenceAnkiFurigana: furi.ankiBracket,
      };
    } catch {
      return payload;
    }
  };

  ipcMain.handle('anki:addCard', async (_e, payload: AnkiCardPayload) => {
    const cfg = getAnkiConfig();
    const enriched = await enrichWithFurigana(payload);
    return pushCardToAnki(enriched, cfg, audioEngine, getTtsConfig());
  });

  ipcMain.handle('anki:syncCards', async (_e, opts: { deckId?: string; cardIds?: string[] }) => {
    const cfg = getAnkiConfig();
    const allCards = srsStore.getCards(opts?.deckId);
    const idSet = opts?.cardIds && opts.cardIds.length > 0 ? new Set(opts.cardIds) : null;
    const targets = idSet ? allCards.filter((c) => idSet.has(c.id)) : allCards;
    const payloads: AnkiCardPayload[] = [];
    for (const c of targets) {
      payloads.push(
        await enrichWithFurigana({
          kind: c.kind,
          expression: c.expression,
          reading: c.reading,
          jlpt: c.jlpt,
          pitch: c.pitch,
          meaning: c.meaning,
          sentenceJp: c.sentenceJp,
          sentenceVi: c.sentenceVi,
          sentenceEn: c.sentenceEn,
          extraExamples: c.extraExamples,
          bookTitle: c.bookTitle,
          notes: c.notes,
          tags: c.tags,
        })
      );
    }
    return pushCardsBatchToAnki(payloads, cfg, audioEngine, getTtsConfig());
  });

  ipcMain.handle('anki:openBrowser', (_e, query: string) => {
    const cfg = getAnkiConfig();
    return openInAnkiBrowser(query, cfg.url, cfg.apiKey);
  });

  // Immersion Mini-Games Offline Pool, JLPT Library & Bunpro Cloze Drill
  ipcMain.handle('games:getPool', (_e, opts?: Record<string, unknown>) =>
    callWorker('sampleGamePool', opts || {})
  );
  ipcMain.handle('games:chunkSentence', (_e, sentence: string) =>
    callWorker('chunkSentence', { sentence })
  );
  ipcMain.handle('grammar:listJlpt', (_e, opts?: Record<string, unknown>) =>
    callWorker('listJlptGrammar', opts || {})
  );
  ipcMain.handle('grammar:getClozePool', (_e, opts?: Record<string, unknown>) =>
    callWorker('getBunproClozePool', opts || {})
  );
  ipcMain.handle(
    'grammar:buildFurigana',
    (_e, sentence: string, targetWord = '', targetReading = '') =>
      callWorker('buildFurigana', { sentence, targetWord, targetReading })
  );
  ipcMain.handle('kanji:lookupWriting', (_e, word: string) =>
    callWorker('lookupKanjiWriting', { word })
  );
  ipcMain.handle('dict:jishoSearch', (_e, query: string) =>
    callWorker('jishoSearch', { query })
  );
  ipcMain.handle('dict:radicalCatalog', () => callWorker('getRadicalCatalog'));
  ipcMain.handle('dict:kanjiByRadicals', (_e, radicals: string[]) =>
    callWorker('findKanjiByRadicals', { radicals })
  );
  ipcMain.handle('dict:kanjiCard', (_e, char: string) => callWorker('getKanjiCard', { char }));
  ipcMain.handle(
    'grammar:extractCollocations',
    (
      _e,
      examples: Array<{ jp: string; en?: string; highlight?: string }>,
      headword: string
    ) => callWorker('extractGrammarCollocations', { examples, headword })
  );

  // Cross-Device JSON Backup & Restore (Windows <-> Android)
  const buildBackupJson = () => {
    const payload = {
      schema: 'ttsu-grammar-reader-backup-v1',
      exportedAt: Date.now(),
      sourcePlatform: 'windows',
      srs: srsStore.exportRawData(),
      studyStatuses: studyStore.getStatuses(),
      vocabStatuses: studyStore.getVocabStatuses(),
      bookProgress: libraryStore.getAll().map((b) => ({
        title: b.title,
        fileName: b.fileName,
        chapterIndex: b.chapterIndex,
        pageInChapter: b.pageInChapter,
        totalChapters: b.totalChapters,
        progressPercent: b.progressPercent,
        lastReadAt: b.lastReadAt,
      })),
    };
    return JSON.stringify(payload, null, 2);
  };

  ipcMain.handle('sync:exportBackupJson', () => buildBackupJson());

  ipcMain.handle('sync:exportBackupDialog', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(win!, {
      title: 'Export Ttsu Grammar Reader Backup (.json)',
      defaultPath: `ttsu-backup-${stamp}.json`,
      filters: [{ name: 'Ttsu Backup JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, buildBackupJson(), 'utf8');
    return res.filePath;
  });

  ipcMain.handle('sync:importBackupJson', (_e, rawJson: string) => {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid backup JSON file');
    }
    const srsSummary = srsStore.importMergeData(parsed.srs || {});
    const statusSummary = studyStore.mergeStatuses(parsed.studyStatuses, parsed.vocabStatuses);
    const updatedBooks = libraryStore.mergeBookProgress(parsed.bookProgress || []);
    return {
      ...srsSummary,
      ...statusSummary,
      updatedBooks,
    };
  });

  // In-App GitHub Releases Updater & Update Logs (1-Click Check, Changelog, Download & Install)
  ipcMain.handle('updater:getVersion', () => app.getVersion());

  ipcMain.handle('updater:check', async () => {
    return checkForGitHubUpdate(app.getVersion(), net.fetch.bind(net) as unknown as typeof fetch);
  });

  ipcMain.handle('updater:getChangelog', async (_e, language?: 'vi' | 'en') => {
    const lang = language === 'en' || language === 'vi' ? language : studyStore.getSettings().language || 'vi';
    return fetchGitHubChangelog(
      app.getVersion(),
      net.fetch.bind(net) as unknown as typeof fetch,
      lang
    );
  });

  ipcMain.handle('updater:openReleasePage', async (_e, url?: string) => {
    const repoPrefix = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}`;
    const safeUrl =
      typeof url === 'string' && url.startsWith(repoPrefix) ? url : GITHUB_RELEASES_WEB_URL;
    await shell.openExternal(safeUrl);
    return true;
  });

  ipcMain.handle(
    'updater:downloadAndInstall',
    async (_e, req: { url: string; fileName: string; mode?: 'setup' | 'portable' }) => {
      const sendProgress = (p: Record<string, unknown>) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('updater:progress', p);
        }
      };
      try {
        const destDir = path.join(app.getPath('temp'), 'ttsu-updates');
        const filePath = await downloadUpdateBinary({
          url: req.url,
          fileName: req.fileName,
          destDir,
          currentVersion: app.getVersion(),
          fetchFn: net.fetch.bind(net) as unknown as typeof fetch,
          onProgress: (p) => sendProgress(p as unknown as Record<string, unknown>),
        });

        if (req.mode === 'portable') {
          shell.showItemInFolder(filePath);
          sendProgress({
            phase: 'completed',
            receivedBytes: 1,
            totalBytes: 1,
            percent: 100,
            filePath,
          });
          return { ok: true, launched: false, filePath };
        }

        sendProgress({
          phase: 'launching',
          receivedBytes: 1,
          totalBytes: 1,
          percent: 100,
          filePath,
        });
        launchDetachedInstaller(filePath);
        setTimeout(() => {
          app.quit();
        }, 450);
        return { ok: true, launched: true, filePath };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendProgress({
          phase: 'error',
          receivedBytes: 0,
          totalBytes: 0,
          percent: 0,
          error: msg,
        });
        throw err;
      }
    }
  );

  // Visual Novel Texthooker Studio (Direct TextractorCLI + WebSocket Plugin + Clipboard + Screenshot)
  ipcMain.handle('vn:detectTextractor', async (_e, preferredDir?: string) => {
    const cfg = studyStore.getSettings();
    return vnManager.detectTextractor(preferredDir || cfg.vnSettings?.textractorDir);
  });

  ipcMain.handle('vn:pickTextractorDir', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Select Textractor Folder (containing x86 / x64)',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const det = await vnManager.detectTextractor(res.filePaths[0]);
    if (det.found) {
      const cur = studyStore.getSettings();
      studyStore.saveSettings({
        vnSettings: {
          ...(cur.vnSettings || ({} as NonNullable<typeof cur.vnSettings>)),
          textractorDir: det.rootDir,
        },
      });
    }
    return det;
  });

  ipcMain.handle('vn:installWebsocketPlugin', async (_e, rootDir?: string) => {
    const cfg = studyStore.getSettings();
    const target = rootDir || cfg.vnSettings?.textractorDir || (await vnManager.detectTextractor()).rootDir;
    return vnManager.installWebsocketPlugin(target);
  });

  ipcMain.handle('vn:launchTextractor', async (_e, req: { rootDir?: string; arch: 'x86' | 'x64' }) => {
    const cfg = studyStore.getSettings();
    const target = req?.rootDir || cfg.vnSettings?.textractorDir || (await vnManager.detectTextractor()).rootDir;
    return vnManager.launchTextractorGui(target, req?.arch === 'x64' ? 'x64' : 'x86');
  });

  ipcMain.handle('vn:listWindows', () => vnManager.listRunningWindows());

  ipcMain.handle(
    'vn:attachProcess',
    async (
      _e,
      req: {
        pid: number;
        arch: 'x86' | 'x64';
        processName: string;
        windowTitle: string;
        rootDir?: string;
      }
    ) => {
      const cfg = studyStore.getSettings();
      const rootDir =
        req.rootDir || cfg.vnSettings?.textractorDir || (await vnManager.detectTextractor()).rootDir;
      return vnManager.attachProcess({ ...req, rootDir });
    }
  );

  ipcMain.handle('vn:selectThread', (_e, threadKey: string) => vnManager.selectThread(threadKey));
  ipcMain.handle('vn:injectHookCode', (_e, hookCode: string) => vnManager.injectHookCode(hookCode));
  ipcMain.handle('vn:detachProcess', () => {
    vnManager.detachProcess();
    return true;
  });
  ipcMain.handle('vn:getStatus', () => vnManager.getStatus());
  ipcMain.handle('vn:setClipboardWatch', (_e, enabled: boolean) =>
    vnManager.setClipboardWatch(Boolean(enabled))
  );
  ipcMain.handle('vn:getSessions', () => vnManager.getSessions());
  ipcMain.handle('vn:saveSession', (_e, session: VnSessionRecord) => vnManager.saveSession(session));
  ipcMain.handle('vn:deleteSession', (_e, sessionId: string) => vnManager.deleteSession(sessionId));
  ipcMain.handle(
    'vn:exportSessionTxt',
    async (_e, req: { gameName: string; content: string }) => {
      const win = mainWindow ?? BrowserWindow.getFocusedWindow();
      const safeName = (req.gameName || 'vn-session').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await dialog.showSaveDialog(win!, {
        title: 'Export Visual Novel Log (.txt)',
        defaultPath: `${safeName}-${stamp}.txt`,
        filters: [{ name: 'Text Log', extensions: ['txt'] }],
      });
      if (res.canceled || !res.filePath) return null;
      fs.writeFileSync(res.filePath, req.content || '', 'utf8');
      return res.filePath;
    }
  );
  ipcMain.handle('vn:captureGameScreenshot', (_e, preferredTitle?: string) =>
    vnManager.captureGameScreenshot(preferredTitle)
  );
  ipcMain.handle('window:setAlwaysOnTop', (_e, enabled: boolean) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setAlwaysOnTop(Boolean(enabled), 'floating');
      return mainWindow.isAlwaysOnTop();
    }
    return false;
  });

  ipcMain.handle('window:exitFullscreen', () => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
    return false;
  });

  // =========================================================================
  // Anime & Video Immersion Studio (asbplayer-grade Streaming + Local + Kitsunekko)
  // =========================================================================
  ipcMain.on('asb:videoHeartbeat', (event, state: WebVideoHeartbeat) => {
    mediaManager.handleVideoHeartbeat(event.sender.id, event.senderFrame, state);
  });

  ipcMain.on(
    'asb:playerRect',
    (
      event,
      rect: { x: number; y: number; width: number; height: number; visible: boolean }
    ) => {
      mediaManager.handlePlayerRect(event.sender.id, rect);
    }
  );

  ipcMain.on('asb:cinemaRequest', (event, payload: { mode?: 'toggle' | 'exit' }) => {
    mediaManager.handleCinemaRequest(event.sender.id, payload?.mode === 'exit' ? 'exit' : 'toggle');
  });

  ipcMain.handle('asb:setCinemaMode', (_e, enabled: boolean) =>
    mediaManager.setCinemaMode(Boolean(enabled))
  );

  ipcMain.handle(
    'asb:mirrorSubtitle',
    (
      _e,
      payload: {
        primaryHtml: string;
        primaryText: string;
        secondaryText: string;
        visible: boolean;
      }
    ) => {
      mediaManager.mirrorSubtitle(payload);
      return true;
    }
  );

  ipcMain.handle('asb:openLocalMediaDialog', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const isVi = studyStore.getSettings().language === 'vi';
    mediaManager.setLanguage(isVi ? 'vi' : 'en');
    const res = await dialog.showOpenDialog(win!, {
      title: isVi ? 'Chọn Video / Audio Anime Local' : 'Select Local Anime Video / Audio',
      properties: ['openFile'],
      filters: [
        {
          name: 'Video & Audio',
          extensions: ['mp4', 'mkv', 'webm', 'm4v', 'mov', 'mp3', 'm4a', 'wav', 'ogg', 'flac'],
        },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return mediaManager.registerLocalMedia(res.filePaths[0]);
  });

  ipcMain.handle('asb:registerLocalMediaPath', (_e, filePath: string) => {
    mediaManager.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
    return mediaManager.registerLocalMedia(filePath);
  });

  ipcMain.handle('asb:openSubtitleDialog', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const isVi = studyStore.getSettings().language === 'vi';
    kitsunekkoClient.setLanguage(isVi ? 'vi' : 'en');
    const res = await dialog.showOpenDialog(win!, {
      title: isVi
        ? 'Chọn File Phụ Đề (.srt, .ass, .ssa, .vtt, .zip)'
        : 'Select Subtitle File (.srt, .ass, .ssa, .vtt, .zip)',
      properties: ['openFile'],
      filters: [{ name: 'Subtitles & ZIP Packs', extensions: ['srt', 'ass', 'ssa', 'vtt', 'zip'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const fp = res.filePaths[0];
    const buf = fs.readFileSync(fp);
    const name = path.basename(fp);
    if (name.toLowerCase().endsWith('.zip')) {
      return kitsunekkoClient.inspectZipBuffer(buf, name, '');
    }
    return { kind: 'track', track: parseSubtitleBuffer(buf, name), sourceUrl: '' };
  });

  ipcMain.handle('asb:loadSubtitlePath', async (_e, filePath: string) => {
    const isVi = studyStore.getSettings().language === 'vi';
    kitsunekkoClient.setLanguage(isVi ? 'vi' : 'en');
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(
        isVi ? `Không tìm thấy file phụ đề: ${resolved}` : `Subtitle file not found: ${resolved}`
      );
    }
    const buf = fs.readFileSync(resolved);
    const name = path.basename(resolved);
    if (name.toLowerCase().endsWith('.zip')) {
      return kitsunekkoClient.inspectZipBuffer(buf, name, '');
    }
    return { kind: 'track', track: parseSubtitleBuffer(buf, name), sourceUrl: '' };
  });

  ipcMain.handle(
    'asb:parseSubtitleBuffer',
    async (_e, fileName: string, arrayBuf: ArrayBuffer) => {
      kitsunekkoClient.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
      const buf = Buffer.from(arrayBuf);
      if (fileName.toLowerCase().endsWith('.zip')) {
        return kitsunekkoClient.inspectZipBuffer(buf, fileName, '');
      }
      return { kind: 'track', track: parseSubtitleBuffer(buf, fileName), sourceUrl: '' };
    }
  );

  ipcMain.handle('asb:extractZipSubtitle', (_e, zipCacheKey: string, entryPath: string) => {
    kitsunekkoClient.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
    return kitsunekkoClient.extractZipSubtitle(zipCacheKey, entryPath);
  });

  ipcMain.handle('asb:kitsunekkoIndex', (_e, forceRefresh?: boolean) => {
    kitsunekkoClient.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
    return kitsunekkoClient.getIndex(
      net.fetch.bind(net) as unknown as typeof fetch,
      Boolean(forceRefresh)
    );
  });

  ipcMain.handle('asb:kitsunekkoListFolder', (_e, dirParam: string) => {
    kitsunekkoClient.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
    return kitsunekkoClient.listFolder(dirParam, net.fetch.bind(net) as unknown as typeof fetch);
  });

  ipcMain.handle('asb:kitsunekkoDownload', (_e, fileUrl: string, fileName: string) => {
    kitsunekkoClient.setLanguage(studyStore.getSettings().language === 'en' ? 'en' : 'vi');
    return kitsunekkoClient.downloadFile(
      fileUrl,
      fileName,
      net.fetch.bind(net) as unknown as typeof fetch
    );
  });

  ipcMain.handle('asb:jimakuSearch', (_e, query: string, apiKey?: string) => {
    const cfg = studyStore.getSettings();
    kitsunekkoClient.setLanguage(cfg.language === 'en' ? 'en' : 'vi');
    const key = (apiKey ?? cfg.videoStudioSettings?.jimakuApiKey ?? '').trim();
    return kitsunekkoClient.jimakuSearch(query, key, net.fetch.bind(net) as unknown as typeof fetch);
  });

  ipcMain.handle('asb:jimakuListFiles', (_e, entryId: number, apiKey?: string) => {
    const cfg = studyStore.getSettings();
    kitsunekkoClient.setLanguage(cfg.language === 'en' ? 'en' : 'vi');
    const key = (apiKey ?? cfg.videoStudioSettings?.jimakuApiKey ?? '').trim();
    return kitsunekkoClient.jimakuListFiles(
      entryId,
      key,
      net.fetch.bind(net) as unknown as typeof fetch
    );
  });

  ipcMain.handle('asb:bindGuestWebContents', (_e, wcId: number) =>
    mediaManager.bindGuestWebContents(wcId)
  );

  ipcMain.handle('asb:unbindGuestWebContents', () => {
    mediaManager.unbindGuestWebContents();
    return true;
  });

  ipcMain.handle(
    'asb:sendVideoCommand',
    (
      _e,
      cmd: {
        action:
          | 'play'
          | 'pause'
          | 'togglePlay'
          | 'seek'
          | 'seekDelta'
          | 'setRate'
          | 'setMuted'
          | 'probe';
        value?: number | boolean;
      }
    ) => mediaManager.sendVideoCommand(cmd)
  );

  ipcMain.handle(
    'asb:captureVideoFrame',
    (_e, clipRect?: { x: number; y: number; width: number; height: number }) =>
      mediaManager.captureGuestVideoFrame(clipRect)
  );

  ipcMain.handle('asb:setAdPopupGuard', (_e, enabled: boolean) =>
    mediaManager.setAdPopupGuard(Boolean(enabled))
  );

  ipcMain.handle('asb:detectFfmpeg', (_e, preferredPath?: string) => {
    const cfg = studyStore.getSettings();
    return mediaManager.detectFfmpeg(preferredPath || cfg.videoStudioSettings?.ffmpegPath);
  });

  ipcMain.handle('asb:pickFfmpegPath', async () => {
    const win = mainWindow ?? BrowserWindow.getFocusedWindow();
    const isVi = studyStore.getSettings().language === 'vi';
    const res = await dialog.showOpenDialog(win!, {
      title: isVi
        ? 'Chọn file thực thi ffmpeg.exe (Tùy chọn)'
        : 'Select ffmpeg.exe executable (Optional)',
      properties: ['openFile'],
      filters: [{ name: 'FFmpeg Executable', extensions: ['exe'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const det = await mediaManager.detectFfmpeg(res.filePaths[0]);
    if (det.found) {
      const cur = studyStore.getSettings();
      studyStore.saveSettings({
        videoStudioSettings: {
          ...(cur.videoStudioSettings || ({} as NonNullable<typeof cur.videoStudioSettings>)),
          ffmpegPath: det.ffmpegPath,
        },
      });
    }
    return det;
  });

  ipcMain.handle(
    'asb:clipLocalAudioFfmpeg',
    (_e, req: { token: string; startSec: number; endSec: number; ffmpegPath?: string }) => {
      const cfg = studyStore.getSettings();
      mediaManager.setLanguage(cfg.language === 'en' ? 'en' : 'vi');
      return mediaManager.clipLocalAudioFfmpeg({
        ...req,
        ffmpegPath: req.ffmpegPath || cfg.videoStudioSettings?.ffmpegPath,
      });
    }
  );
}

app.whenReady().then(() => {
  const userData = app.getPath('userData');
  customUiDir = path.join(userData, 'custom-ui');
  fs.mkdirSync(customUiDir, { recursive: true });

  // Register ttsu-asset:// protocol safely scoped to customUiDir AND bundled live2d dir
  const bundledL2dDir = getBundledResourcePath('live2d');
  protocol.handle('ttsu-asset', (request) => {
    const u = new URL(request.url);
    const relPath = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const baseRoot = u.hostname === 'bundled-l2d' ? bundledL2dDir : customUiDir;
    const fullPath = path.resolve(baseRoot, relPath);
    if (!fullPath.startsWith(path.resolve(baseRoot))) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.existsSync(fullPath)) {
      return new Response('Not Found', { status: 404 });
    }
    return net.fetch(pathToFileURL(fullPath).toString());
  });

  // Register ttsu-media:// protocol for local video/audio Range streaming (HTTP 206)
  protocol.handle('ttsu-media', (request) => mediaManager.handleMediaProtocolRequest(request));

  libraryStore = new LibraryStore(userData);
  studyStore = new StudyStore(userData);
  translator = new ParagraphTranslator(userData);
  audioEngine = new JapaneseAudioEngine(userData);
  srsStore = new SrsStore(userData);
  kitsunekkoClient = new KitsunekkoClient(userData);
  mediaManager = new MediaManager({
    onVideoState: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('asb:videoState', state);
      }
    },
    onPopupBlocked: (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('asb:popupBlocked', info);
      }
    },
    onCinemaChanged: (enabled) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('asb:cinemaChanged', enabled);
      }
    },
    onGuestLeaveFullscreen: () => {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
          mainWindow.setFullScreen(false);
        }
      }, 60);
    },
  });

  // Configure isolated Anime Streaming Webview session (`persist:anime-player`)
  const animeSession = session.fromPartition('persist:anime-player');
  const videoPreloadPath = path.join(__dirname, 'media', 'webviewVideoPreload.js');
  if (fs.existsSync(videoPreloadPath)) {
    animeSession.registerPreloadScript({
      type: 'frame',
      filePath: videoPreloadPath,
    });
  }
  mediaManager.installSessionFilters(animeSession);

  // Enable clean per-tab audio loopback (with local speaker echo) for Rolling Audio Ring Buffer
  session.defaultSession.setDisplayMediaRequestHandler(
    async (_request, callback) => {
      try {
        const guestFrame = mediaManager.getGuestMainFrame();
        if (guestFrame && !guestFrame.isDestroyed()) {
          callback({
            video: guestFrame,
            audio: guestFrame,
            enableLocalEcho: true,
          });
          return;
        }
        const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] });
        const selfWin =
          sources.find((s) => s.name.toLowerCase().includes('ttsu grammar reader')) || sources[0];
        if (!selfWin) {
          callback({});
          return;
        }
        callback({
          video: selfWin,
          audio: 'loopback',
        });
      } catch {
        callback({});
      }
    },
    { useSystemPicker: false }
  );
  vnManager = new VnManager(userData, getBundledResourcePath('vn'), {
    onLine: (ev) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('vn:line', ev);
      }
    },
    onThreads: (threads, selectedThreadKey) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('vn:threads', { threads, selectedThreadKey });
      }
    },
    onStatus: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('vn:status', status);
      }
    },
  });

  registerIpcHandlers();
  startGrammarWorker();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  if (mediaManager) {
    mediaManager.unbindGuestWebContents();
  }
  if (vnManager) {
    vnManager.dispose();
  }
});

app.on('window-all-closed', () => {
  if (mediaManager) {
    mediaManager.unbindGuestWebContents();
  }
  if (vnManager) {
    vnManager.dispose();
  }
  if (grammarWorker) {
    grammarWorker.terminate().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
