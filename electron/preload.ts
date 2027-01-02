import { contextBridge, ipcRenderer, webUtils } from 'electron';

const desktopApi = {
  getLibrary: () => ipcRenderer.invoke('library:getAll'),
  addBookFromPath: (filePath: string) => ipcRenderer.invoke('library:addFromPath', filePath),
  addBookFromBuffer: (fileName: string, buffer: ArrayBuffer) =>
    ipcRenderer.invoke('library:addFromBuffer', fileName, buffer),
  openEpubDialog: () => ipcRenderer.invoke('library:openDialog'),
  importSampleBook: () => ipcRenderer.invoke('library:importSample'),
  deleteBook: (bookId: string) => ipcRenderer.invoke('library:delete', bookId),
  readBookBuffer: (bookId: string) => ipcRenderer.invoke('library:readBuffer', bookId),
  updateBookProgress: (bookId: string, progress: Record<string, unknown>) =>
    ipcRenderer.invoke('library:updateProgress', bookId, progress),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:save', patch),
  getStudyStatuses: () => ipcRenderer.invoke('study:getAll'),
  setStudyStatus: (grammarKey: string, status: string) =>
    ipcRenderer.invoke('study:setStatus', grammarKey, status),
  getVocabStatuses: () => ipcRenderer.invoke('vocabStudy:getAll'),
  setVocabStatus: (vocabId: string, status: string) =>
    ipcRenderer.invoke('vocabStudy:setStatus', vocabId, status),

  getDictionaryInfo: () => ipcRenderer.invoke('grammar:getInfo'),
  getVocabDictionaryInfo: () => ipcRenderer.invoke('vocab:getInfo'),
  importDictionaryDialog: () => ipcRenderer.invoke('grammar:importDialog'),
  resetBundledDictionary: () => ipcRenderer.invoke('grammar:resetBundled'),
  analyzePage: (sentences: Array<{ index: number; text: string; pageStart: number }>) =>
    ipcRenderer.invoke('grammar:analyzePage', sentences),
  analyzePageVocab: (sentences: Array<{ index: number; text: string; pageStart: number }>) =>
    ipcRenderer.invoke('vocab:analyzePage', sentences),
  hoverLookup: (textSlice: string, contextSentence?: string) =>
    ipcRenderer.invoke('vocab:hoverLookup', textSlice, contextSentence),
  searchVocab: (query: string, limit?: number) => ipcRenderer.invoke('vocab:search', query, limit),
  getGrammarDetail: (grammarKey: string) => ipcRenderer.invoke('grammar:getDetail', grammarKey),
  searchDictionary: (query: string, limit?: number) =>
    ipcRenderer.invoke('grammar:search', query, limit),

  translateParagraph: (text: string, targetLang?: string) =>
    ipcRenderer.invoke('translate:paragraph', text, targetLang),
  translateMany: (paragraphs: string[], targetLang?: string) =>
    ipcRenderer.invoke('translate:many', paragraphs, targetLang),

  // Japanese Pronunciation Audio
  speakJapanese: (req: { text: string; reading?: string; isSingleWord?: boolean }) =>
    ipcRenderer.invoke('audio:speak', req),
  checkVoicevox: (url?: string) => ipcRenderer.invoke('audio:checkVoicevox', url),

  // Custom Background & Live2D Assets
  pickBackgroundDialog: () => ipcRenderer.invoke('ui:pickBackground'),
  pickL2dZipDialog: () => ipcRenderer.invoke('ui:pickL2dZip'),
  pickL2dMediaDialog: () => ipcRenderer.invoke('ui:pickL2dMedia'),
  pickL2dHtmlFolderDialog: () => ipcRenderer.invoke('ui:pickL2dFolder'),

  // FSRS-5 Immersion SRS Deck
  srsGetDecks: () => ipcRenderer.invoke('srs:getDecks'),
  srsCreateDeck: (input: Record<string, unknown>) => ipcRenderer.invoke('srs:createDeck', input),
  srsUpdateDeck: (deckId: string, patch: Record<string, unknown>) =>
    ipcRenderer.invoke('srs:updateDeck', deckId, patch),
  srsDeleteDeck: (deckId: string) => ipcRenderer.invoke('srs:deleteDeck', deckId),
  srsAddCard: (input: Record<string, unknown>) => ipcRenderer.invoke('srs:addCard', input),
  srsGetCards: (deckId?: string) => ipcRenderer.invoke('srs:getCards', deckId),
  srsGetMinedKeys: () => ipcRenderer.invoke('srs:getMinedKeys'),
  srsUpdateCard: (cardId: string, patch: Record<string, unknown>) =>
    ipcRenderer.invoke('srs:updateCard', cardId, patch),
  srsDeleteCard: (cardId: string) => ipcRenderer.invoke('srs:deleteCard', cardId),
  srsDeleteCards: (cardIds: string[]) => ipcRenderer.invoke('srs:deleteCards', cardIds),
  srsMoveCards: (cardIds: string[], targetDeckId: string) =>
    ipcRenderer.invoke('srs:moveCards', cardIds, targetDeckId),
  srsSetSuspendedBulk: (cardIds: string[], suspended: boolean) =>
    ipcRenderer.invoke('srs:setSuspendedBulk', cardIds, suspended),
  srsGetDueQueue: (deckId?: string, cramMode?: boolean) =>
    ipcRenderer.invoke('srs:getDueQueue', deckId, cramMode),
  srsSubmitReview: (cardId: string, rating: number, durationMs?: number) =>
    ipcRenderer.invoke('srs:submitReview', cardId, rating, durationMs),
  srsUndoReview: () => ipcRenderer.invoke('srs:undoReview'),
  srsBuryCard: (cardId: string) => ipcRenderer.invoke('srs:buryCard', cardId),
  srsUnburyAll: (deckId?: string) => ipcRenderer.invoke('srs:unburyAll', deckId),
  srsGetAnalytics: (deckId?: string) => ipcRenderer.invoke('srs:getAnalytics', deckId),
  srsExportAnkiDialog: (deckId?: string) => ipcRenderer.invoke('srs:exportAnki', deckId),
  srsExportApkgDialog: (deckId?: string) => ipcRenderer.invoke('srs:exportApkg', deckId),

  // External Anki Desktop (AnkiConnect)
  ankiTest: (url?: string, apiKey?: string) => ipcRenderer.invoke('anki:test', url, apiKey),
  ankiGetMeta: (url?: string, apiKey?: string, modelName?: string) =>
    ipcRenderer.invoke('anki:getMeta', url, apiKey, modelName),
  ankiInstallTtsuModel: (url?: string, apiKey?: string) =>
    ipcRenderer.invoke('anki:installTtsuModel', url, apiKey),
  ankiAddCard: (input: Record<string, unknown>) => ipcRenderer.invoke('anki:addCard', input),
  ankiSyncCards: (opts: { deckId?: string; cardIds?: string[] }) =>
    ipcRenderer.invoke('anki:syncCards', opts),
  ankiOpenBrowser: (query: string) => ipcRenderer.invoke('anki:openBrowser', query),

  // Immersion Mini-Games, JLPT Grammar Library & Bunpro Cloze Drill
  gamesGetPool: (opts?: Record<string, unknown>) => ipcRenderer.invoke('games:getPool', opts),
  gamesChunkSentence: (sentence: string) => ipcRenderer.invoke('games:chunkSentence', sentence),
  listJlptGrammar: (opts?: Record<string, unknown>) => ipcRenderer.invoke('grammar:listJlpt', opts),
  getBunproClozePool: (opts?: Record<string, unknown>) =>
    ipcRenderer.invoke('grammar:getClozePool', opts),
  buildSentenceFurigana: (sentence: string, targetWord?: string, targetReading?: string) =>
    ipcRenderer.invoke('grammar:buildFurigana', sentence, targetWord, targetReading),
  lookupKanjiWriting: (word: string) => ipcRenderer.invoke('kanji:lookupWriting', word),
  jishoSearch: (query: string) => ipcRenderer.invoke('dict:jishoSearch', query),
  getRadicalCatalog: () => ipcRenderer.invoke('dict:radicalCatalog'),
  findKanjiByRadicals: (radicals: string[]) => ipcRenderer.invoke('dict:kanjiByRadicals', radicals),
  getKanjiCard: (char: string) => ipcRenderer.invoke('dict:kanjiCard', char),
  extractGrammarCollocations: (
    examples: Array<{ jp: string; en?: string; highlight?: string }>,
    headword: string
  ) => ipcRenderer.invoke('grammar:extractCollocations', examples, headword),

  // Cross-Device JSON Sync Backup / Restore
  exportBackupJson: () => ipcRenderer.invoke('sync:exportBackupJson'),
  exportBackupDialog: () => ipcRenderer.invoke('sync:exportBackupDialog'),
  importBackupJson: (rawJson: string) => ipcRenderer.invoke('sync:importBackupJson', rawJson),

  // In-App GitHub Releases Updater & Update Logs
  getAppVersion: () => ipcRenderer.invoke('updater:getVersion'),
  checkForUpdate: () => ipcRenderer.invoke('updater:check'),
  getChangelog: (language?: 'vi' | 'en') => ipcRenderer.invoke('updater:getChangelog', language),
  openReleasePage: (url?: string) => ipcRenderer.invoke('updater:openReleasePage', url),
  downloadAndInstallUpdate: (req: { url: string; fileName: string; mode?: 'setup' | 'portable' }) =>
    ipcRenderer.invoke('updater:downloadAndInstall', req),
  onUpdateProgress: (cb: (progress: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, data: Record<string, unknown>) => cb(data);
    ipcRenderer.on('updater:progress', listener);
    return () => {
      ipcRenderer.removeListener('updater:progress', listener);
    };
  },

  // Visual Novel Texthooker Studio (Direct TextractorCLI + WebSocket Plugin + Clipboard + Overlay)
  vnDetectTextractor: (preferredDir?: string) =>
    ipcRenderer.invoke('vn:detectTextractor', preferredDir),
  vnPickTextractorDir: () => ipcRenderer.invoke('vn:pickTextractorDir'),
  vnInstallWebsocketPlugin: (rootDir?: string) =>
    ipcRenderer.invoke('vn:installWebsocketPlugin', rootDir),
  vnLaunchTextractor: (req: { rootDir?: string; arch: 'x86' | 'x64' }) =>
    ipcRenderer.invoke('vn:launchTextractor', req),
  vnListWindows: () => ipcRenderer.invoke('vn:listWindows'),
  vnAttachProcess: (req: {
    pid: number;
    arch: 'x86' | 'x64';
    processName: string;
    windowTitle: string;
    rootDir?: string;
  }) => ipcRenderer.invoke('vn:attachProcess', req),
  vnSelectThread: (threadKey: string) => ipcRenderer.invoke('vn:selectThread', threadKey),
  vnInjectHookCode: (hookCode: string) => ipcRenderer.invoke('vn:injectHookCode', hookCode),
  vnDetachProcess: () => ipcRenderer.invoke('vn:detachProcess'),
  vnGetStatus: () => ipcRenderer.invoke('vn:getStatus'),
  vnSetClipboardWatch: (enabled: boolean) => ipcRenderer.invoke('vn:setClipboardWatch', enabled),
  vnGetSessions: () => ipcRenderer.invoke('vn:getSessions'),
  vnSaveSession: (session: Record<string, unknown>) => ipcRenderer.invoke('vn:saveSession', session),
  vnDeleteSession: (sessionId: string) => ipcRenderer.invoke('vn:deleteSession', sessionId),
  vnExportSessionTxt: (req: { gameName: string; content: string }) =>
    ipcRenderer.invoke('vn:exportSessionTxt', req),
  vnCaptureGameScreenshot: (preferredTitle?: string) =>
    ipcRenderer.invoke('vn:captureGameScreenshot', preferredTitle),
  setAlwaysOnTop: (enabled: boolean) => ipcRenderer.invoke('window:setAlwaysOnTop', enabled),
  onVnLine: (cb: (ev: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, data: Record<string, unknown>) => cb(data);
    ipcRenderer.on('vn:line', listener);
    return () => {
      ipcRenderer.removeListener('vn:line', listener);
    };
  },
  onVnThreads: (cb: (payload: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, data: Record<string, unknown>) => cb(data);
    ipcRenderer.on('vn:threads', listener);
    return () => {
      ipcRenderer.removeListener('vn:threads', listener);
    };
  },
  onVnStatus: (cb: (status: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, data: Record<string, unknown>) => cb(data);
    ipcRenderer.on('vn:status', listener);
    return () => {
      ipcRenderer.removeListener('vn:status', listener);
    };
  },

  // Anime & Video Immersion Studio (asbplayer-grade Streaming + Local + Kitsunekko)
  asbOpenLocalMediaDialog: () => ipcRenderer.invoke('asb:openLocalMediaDialog'),
  asbRegisterLocalMediaPath: (filePath: string) =>
    ipcRenderer.invoke('asb:registerLocalMediaPath', filePath),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  asbOpenSubtitleDialog: () => ipcRenderer.invoke('asb:openSubtitleDialog'),
  asbLoadSubtitlePath: (filePath: string) => ipcRenderer.invoke('asb:loadSubtitlePath', filePath),
  asbParseSubtitleBuffer: (fileName: string, buffer: ArrayBuffer) =>
    ipcRenderer.invoke('asb:parseSubtitleBuffer', fileName, buffer),
  asbExtractZipSubtitle: (zipCacheKey: string, entryPath: string) =>
    ipcRenderer.invoke('asb:extractZipSubtitle', zipCacheKey, entryPath),
  asbKitsunekkoIndex: (forceRefresh?: boolean) =>
    ipcRenderer.invoke('asb:kitsunekkoIndex', forceRefresh),
  asbKitsunekkoListFolder: (dirParam: string) =>
    ipcRenderer.invoke('asb:kitsunekkoListFolder', dirParam),
  asbKitsunekkoDownload: (fileUrl: string, fileName: string) =>
    ipcRenderer.invoke('asb:kitsunekkoDownload', fileUrl, fileName),
  asbJimakuSearch: (query: string, apiKey?: string) =>
    ipcRenderer.invoke('asb:jimakuSearch', query, apiKey),
  asbJimakuListFiles: (entryId: number, apiKey?: string) =>
    ipcRenderer.invoke('asb:jimakuListFiles', entryId, apiKey),
  asbBindGuestWebContents: (wcId: number) => ipcRenderer.invoke('asb:bindGuestWebContents', wcId),
  asbUnbindGuestWebContents: () => ipcRenderer.invoke('asb:unbindGuestWebContents'),
  asbSendVideoCommand: (cmd: {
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
  }) => ipcRenderer.invoke('asb:sendVideoCommand', cmd),
  asbCaptureVideoFrame: (clipRect?: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('asb:captureVideoFrame', clipRect),
  asbSetAdPopupGuard: (enabled: boolean) => ipcRenderer.invoke('asb:setAdPopupGuard', enabled),
  asbSetCinemaMode: (enabled: boolean) => ipcRenderer.invoke('asb:setCinemaMode', enabled),
  asbMirrorSubtitle: (payload: {
    primaryHtml: string;
    primaryText: string;
    secondaryText: string;
    visible: boolean;
  }) => ipcRenderer.invoke('asb:mirrorSubtitle', payload),
  exitNativeFullscreen: () => ipcRenderer.invoke('window:exitFullscreen'),
  asbDetectFfmpeg: (preferredPath?: string) =>
    ipcRenderer.invoke('asb:detectFfmpeg', preferredPath),
  asbPickFfmpegPath: () => ipcRenderer.invoke('asb:pickFfmpegPath'),
  asbClipLocalAudioFfmpeg: (req: {
    token: string;
    startSec: number;
    endSec: number;
    ffmpegPath?: string;
  }) => ipcRenderer.invoke('asb:clipLocalAudioFfmpeg', req),
  onAsbVideoState: (cb: (state: Record<string, unknown>) => void) => {
    const listener = (_event: unknown, data: Record<string, unknown>) => cb(data);
    ipcRenderer.on('asb:videoState', listener);
    return () => {
      ipcRenderer.removeListener('asb:videoState', listener);
    };
  },
  onAsbPopupBlocked: (cb: (info: { url: string; count: number }) => void) => {
    const listener = (_event: unknown, data: { url: string; count: number }) => cb(data);
    ipcRenderer.on('asb:popupBlocked', listener);
    return () => {
      ipcRenderer.removeListener('asb:popupBlocked', listener);
    };
  },
  onAsbCinemaChanged: (cb: (enabled: boolean) => void) => {
    const listener = (_event: unknown, enabled: boolean) => cb(Boolean(enabled));
    ipcRenderer.on('asb:cinemaChanged', listener);
    return () => {
      ipcRenderer.removeListener('asb:cinemaChanged', listener);
    };
  },
};

contextBridge.exposeInMainWorld('desktopApi', desktopApi);
