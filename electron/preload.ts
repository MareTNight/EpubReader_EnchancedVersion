import { contextBridge, ipcRenderer } from 'electron';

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
  extractGrammarCollocations: (
    examples: Array<{ jp: string; en?: string; highlight?: string }>,
    headword: string
  ) => ipcRenderer.invoke('grammar:extractCollocations', examples, headword),

  // Cross-Device JSON Sync Backup / Restore
  exportBackupJson: () => ipcRenderer.invoke('sync:exportBackupJson'),
  exportBackupDialog: () => ipcRenderer.invoke('sync:exportBackupDialog'),
  importBackupJson: (rawJson: string) => ipcRenderer.invoke('sync:importBackupJson', rawJson),

  // In-App GitHub Releases Updater
  getAppVersion: () => ipcRenderer.invoke('updater:getVersion'),
  checkForUpdate: () => ipcRenderer.invoke('updater:check'),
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
};

contextBridge.exposeInMainWorld('desktopApi', desktopApi);
