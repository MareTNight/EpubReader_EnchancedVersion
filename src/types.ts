export type JlptLevel = 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'other';
export type StudyStatus = 'none' | 'learning' | 'saved' | 'known';
export type ThemeMode = 'light' | 'dark' | 'sepia';
export type WritingMode = 'vertical' | 'horizontal';
export type UiLanguage = 'vi' | 'en';
export type TranslationProvider = 'google' | 'deepl' | 'openai';
export type TranslationTargetLang = 'vi' | 'en' | 'both';
export type VoicePreset =
  | 'anime-female'
  | 'natural-female'
  | 'jp101-first'
  | 'voicevox'
  | 'natural-male';
export type CustomBgType =
  | 'none'
  | 'image'
  | 'video'
  | 'ambient-sakura'
  | 'ambient-rain'
  | 'ambient-stars';
export type L2dMode = 'hibiki-l2d' | 'builtin-sakura' | 'custom-l2d-zip' | 'custom-media' | 'custom-html';
export type CompanionMood = 'idle' | 'happy' | 'encourage' | 'speaking' | 'reading';

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  coverDataUrl: string | null;
  fileName: string;
  addedAt: number;
  lastReadAt: number;
  chapterIndex: number;
  pageInChapter: number;
  totalChapters: number;
  progressPercent: number;
}

export interface AppSettings {
  language: UiLanguage;
  theme: ThemeMode;
  writingMode: WritingMode;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  showFurigana: boolean;
  showHighlights: boolean;
  hideKnown: boolean;
  hideKnownVocab: boolean;
  showBasicParticles: boolean;
  shiftHoverLookup: boolean;
  sidebarWidth: number;
  sidebarOpen: boolean;
  groupMode: 'grouped' | 'order';
  translationProvider: TranslationProvider;
  translationTargetLang: TranslationTargetLang;
  translationApiKey?: string;
  translationEndpoint?: string;
  translationModel?: string;
  voicePreset: VoicePreset;
  voiceSpeed: number;
  voicePitchShift: number;
  voicevoxUrl: string;
  voicevoxSpeaker: number;
  autoPlaySrsAudio: boolean;
  passFailMode?: boolean;
  customBgType: CustomBgType;
  customBgUrl: string;
  customBgOpacity: number;
  customBgBlur: number;
  l2dEnabled: boolean;
  l2dMode: L2dMode;
  l2dCustomUrl: string;
  l2dScale: number;
  activeDeckId: string;
  ankiConnect?: AnkiConnectSettings;
  vnSettings?: VnTexthookerSettings;
  videoStudioSettings?: VideoStudioSettings;
}

export interface VideoStudioSettings {
  homeUrl: string;
  adPopupGuard: boolean;
  subFontSize: number;
  subBgOpacity: number;
  subBottomPct: number;
  showFurigana: boolean;
  hideNonDialogueStyles: boolean;
  autoPauseOnLookup: boolean;
  autoPauseMode: 'off' | 'end' | 'start';
  condensedMode: boolean;
  condensedMinGapMs: number;
  fastForwardGaps: boolean;
  fastForwardRate: number;
  lookupMode: 'click' | 'shift-click' | 'shift-hover';
  audioPadBeforeMs: number;
  audioPadAfterMs: number;
  defaultSentenceAudioSource: 'clip' | 'tts';
  ffmpegPath: string;
  jimakuApiKey?: string;
  lastSessionUrl?: string;
  lastSessionTitle?: string;
  lastSessionOffsetMs?: number;
}

export interface SubtitleCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  style?: string;
  layer?: number;
}

export interface ParsedSubtitleTrack {
  format: 'srt' | 'ass' | 'ssa' | 'vtt';
  fileName: string;
  encoding: string;
  cues: SubtitleCue[];
  styles: string[];
  totalRawLines: number;
}

export interface KitsunekkoAnimeEntry {
  name: string;
  dirParam: string;
  url: string;
}

export interface JimakuAnimeEntry {
  id: number;
  name: string;
  englishName?: string | null;
  japaneseName?: string | null;
  lastModified: string;
  anilistId?: number | null;
}

export interface KitsunekkoFileEntry {
  name: string;
  href: string;
  url: string;
  ext: 'srt' | 'ass' | 'ssa' | 'vtt' | 'zip' | 'rar' | '7z' | 'other';
  sizeText?: string;
  dateText?: string;
  isDir?: boolean;
  dirParam?: string;
}

export interface KitsunekkoZipEntryInfo {
  entryPath: string;
  name: string;
  ext: 'srt' | 'ass' | 'ssa' | 'vtt';
}

export type KitsunekkoDownloadResult =
  | { kind: 'track'; track: ParsedSubtitleTrack; sourceUrl: string }
  | {
      kind: 'zip';
      zipCacheKey: string;
      fileName: string;
      sourceUrl: string;
      entries: KitsunekkoZipEntryInfo[];
    }
  | { kind: 'unsupported-archive'; fileName: string; ext: string; sourceUrl: string };

export interface LocalMediaRegistration {
  token: string;
  streamUrl: string;
  fileName: string;
  filePath: string;
  size: number;
  mimeType: string;
  nearbySubtitles: Array<{ fileName: string; filePath: string; ext: string }>;
}

export interface WebVideoHeartbeat {
  hasVideo: boolean;
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  playbackRate: number;
  muted: boolean;
  volume: number;
  readyState: number;
  videoWidth: number;
  videoHeight: number;
  frameUrl: string;
  isTopFrame: boolean;
  rect: { x: number; y: number; width: number; height: number };
  playerRect?: { x: number; y: number; width: number; height: number; visible: boolean } | null;
  ts: number;
}

export interface FfmpegDetectResult {
  found: boolean;
  ffmpegPath: string;
  version?: string;
}

export interface VnRegexRule {
  id: string;
  label?: string;
  pattern: string;
  replacement: string;
  flags?: string;
  enabled: boolean;
}

export interface VnTexthookerSettings {
  wsPrimaryUrl: string;
  wsSecondaryUrl: string;
  wsSecondaryEnabled: boolean;
  textractorDir: string;
  clickLookupMode: 'click' | 'shift-click' | 'shift-hover';
  showFurigana: boolean;
  autoTranslateNewLine: boolean;
  captureScreenshotOnAnki: boolean;
  removeRepeatedChars: boolean;
  removeRepeatedPhrases: boolean;
  deduplicateConsecutive: boolean;
  requireJapanese: boolean;
  stripWhitespace: boolean;
  afkTimeoutSec: number;
  fontSize: number;
  regexRules: VnRegexRule[];
}

export interface TextractorDetectResult {
  found: boolean;
  rootDir: string;
  hasX86Cli: boolean;
  hasX64Cli: boolean;
  hasX86Gui: boolean;
  hasX64Gui: boolean;
  hasX86WsPlugin: boolean;
  hasX64WsPlugin: boolean;
  wsInSavedExtensionsX86: boolean;
  wsInSavedExtensionsX64: boolean;
}

export interface RunningWindowInfo {
  pid: number;
  processName: string;
  windowTitle: string;
  exePath: string;
  arch: 'x86' | 'x64';
}

export interface VnHookThread {
  handle: string;
  threadKey: string;
  name: string;
  hookCode: string;
  latestText: string;
  lineCount: number;
  score: number;
  isSystem: boolean;
  updatedAt: number;
}

export interface VnAttachedStatus {
  attached: boolean;
  pid?: number;
  arch?: 'x86' | 'x64';
  processName?: string;
  windowTitle?: string;
  selectedThreadKey?: string | null;
  clipboardWatching: boolean;
  error?: string;
}

export interface VnLinePushEvent {
  text: string;
  source: 'cli' | 'clipboard';
  threadKey?: string;
  threadName?: string;
  gameName?: string;
  timestamp: number;
}

export interface VnStoredLine {
  id: string;
  text: string;
  timestamp: number;
  source: 'ws' | 'cli' | 'clipboard' | 'manual';
  translationVi?: string;
  translationEn?: string;
}

export interface VnSessionRecord {
  id: string;
  gameName: string;
  exeName?: string;
  createdAt: number;
  updatedAt: number;
  totalChars: number;
  totalLines: number;
  elapsedSeconds: number;
  lines: VnStoredLine[];
}

export interface AnkiConnectSettings {
  enabled: boolean;
  url: string;
  apiKey?: string;
  deckName: string;
  modelName: string;
  fieldMap: Record<string, string>;
  tags: string;
  includeAudio: boolean;
  autoSyncOnMine: boolean;
  allowDuplicate: boolean;
}

export interface AnkiConnectTestResult {
  connected: boolean;
  version?: number;
  error?: string;
}

export interface AnkiConnectMetaResult {
  connected: boolean;
  version?: number;
  decks: string[];
  models: string[];
  fields: string[];
  error?: string;
}

export interface AnkiPushResult {
  status: 'added' | 'duplicate' | 'error';
  noteId?: number;
  wordAudioFile?: string;
  sentenceAudioFile?: string;
  audioFile?: string;
  error?: string;
}

export interface AnkiBatchPushResult {
  added: number;
  duplicates: number;
  failed: number;
  errors: string[];
}

export interface GameVocabItem {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  pitch: number[];
  meaning: string;
  exampleJp?: string;
  exampleEn?: string;
}

export interface GameGrammarItem {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  shortMeaning: string;
}

export interface GamePoolResult {
  vocab: GameVocabItem[];
  grammar: GameGrammarItem[];
}

export interface DictionaryInfo {
  title: string;
  revision: string;
  description: string;
  author: string;
  entryCount: number;
  patternCount: number;
  sourceFile: string;
  isCustom: boolean;
  loaded: boolean;
  stylesCss: string;
}

export interface VocabDictionaryInfo {
  loaded: boolean;
  title: string;
  jmdictVersion: string;
  entryCount: number;
  jlptEntryCount: number;
  exampleWordCount: number;
  kanjiCount: number;
  sources: string[];
}

export interface GrammarMatchOccurrence {
  id: string;
  sentenceIndex: number;
  sentenceText: string;
  matchedText: string;
  startOffset: number;
  endOffset: number;
  pageStart: number;
  pageEnd: number;
  normalizedFrom?: string;
}

export interface GrammarPointResult {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  sources: string[];
  shortMeaning: string;
  isBasicParticle: boolean;
  occurrences: GrammarMatchOccurrence[];
}

export interface PageAnalysisResult {
  totalMatches: number;
  uniqueGrammarCount: number;
  basicParticleCount: number;
  jlptCounts: Record<JlptLevel, number>;
  grammarPoints: GrammarPointResult[];
  basicParticles: GrammarPointResult[];
  elapsedMs: number;
}

export interface VocabExampleSentence {
  jp: string;
  en: string;
  highlightTerm: string;
  source: 'tatoeba' | 'book';
}

export interface KanjiDetail {
  char: string;
  on: string;
  kun: string;
  meanings: string[];
  jlpt: string;
  strokes: number;
}

export interface VocabSense {
  pos: string[];
  glosses: string[];
}

export interface VocabOccurrence {
  sentenceIndex: number;
  sentenceText: string;
  surface: string;
  startOffset: number;
  endOffset: number;
}

export interface VocabEntryResult {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  senses: VocabSense[];
  examples: VocabExampleSentence[];
  kanjiBreakdown: KanjiDetail[];
  occurrences: VocabOccurrence[];
}

export interface PageVocabAnalysisResult {
  totalUniqueVocab: number;
  totalVocabHits: number;
  jlptCounts: Record<JlptLevel, number>;
  vocabItems: VocabEntryResult[];
  elapsedMs: number;
}

export interface InflectionStepLabel {
  vi: string;
  en: string;
}

export interface HoverLookupMatch {
  id: string;
  headword: string;
  reading: string;
  matchedSurface: string;
  matchLength: number;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  senses: VocabSense[];
  examples: VocabExampleSentence[];
  kanjiBreakdown: KanjiDetail[];
  deinflectedFrom?: string;
  inflectionSteps?: InflectionStepLabel[];
}

export interface HoverLookupResult {
  queryText: string;
  matchLength: number;
  matches: HoverLookupMatch[];
  grammarHint?: {
    key: string;
    headword: string;
    jlpt: JlptLevel;
    shortMeaning: string;
  };
}

export interface TranslatedParagraphResult {
  sourceText: string;
  translatedText: string;
  translatedVi?: string;
  translatedEn?: string;
  targetLang: TranslationTargetLang;
  provider: TranslationProvider;
  cached: boolean;
}

export interface GrammarEntryDetail {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  tags: string[];
  sources: string[];
  definitions: Array<{
    expression: string;
    reading: string;
    tags: string[];
    glossary: unknown[];
  }>;
  stylesCss: string;
}

export interface AnalyzePageSentenceInput {
  index: number;
  text: string;
  pageStart: number;
}

// SRS FSRS-6 Types
export type SrsCardKind = 'vocab' | 'grammar';
export type SrsCardMode = 'sentence' | 'cloze' | 'word';
export type SrsRating = 1 | 2 | 3 | 4;
export type AutoReorderMode = 'created' | 'jlpt-asc' | 'shortest-sentence' | 'common-first';

export interface FsrsParams {
  desiredRetention: number;
  maximumInterval: number;
  learningStepsMin: number[];
  relearningStepsMin: number[];
  leechThreshold: number;
  enableFuzz: boolean;
  weights?: number[];
  autoReorderMode?: AutoReorderMode;
}

export interface FsrsCardSchedule {
  state: 'new' | 'learning' | 'review' | 'relearning';
  due: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  stepIndex: number;
  lastReview: number | null;
  suspended: boolean;
  buriedUntil: number | null;
  isLeech: boolean;
}

export interface SrsDeckSummary {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  params: FsrsParams;
  dailyNewLimit: number;
  dailyReviewLimit: number;
  totalCards: number;
  newCount: number;
  learningCount: number;
  dueReviewCount: number;
  matureCount: number;
  leechCount: number;
  avgRetrievability: number;
}

export interface SrsCard {
  id: string;
  deckId: string;
  kind: SrsCardKind;
  mode: SrsCardMode;
  sourceKey: string;
  expression: string;
  reading: string;
  jlpt: JlptLevel;
  pitch: number[];
  meaning: string;
  sentenceJp: string;
  sentenceEn: string;
  sentenceVi?: string;
  extraExamples: Array<{ jp: string; en: string }>;
  bookTitle?: string;
  notes?: string;
  tags: string[];
  createdAt: number;
  schedule: FsrsCardSchedule;
}

export interface DueQueueItem {
  card: SrsCard;
  previews: Record<SrsRating, string>;
  retrievability: number;
}

export interface TrueRetentionBucket {
  passed: number;
  failed: number;
  total: number;
  rate: number | null;
}

export interface TrueRetentionPeriod {
  key: 'today' | 'yesterday' | 'week' | 'month' | 'all';
  young: TrueRetentionBucket;
  mature: TrueRetentionBucket;
  total: TrueRetentionBucket;
}

export interface RetentionAnalytics {
  totalCards: number;
  newCards: number;
  learningCards: number;
  youngCards: number;
  matureCards: number;
  leechCards: number;
  suspendedCards: number;
  dueNow: number;
  reviewedToday: number;
  trueRetention7d: number;
  trueRetention30d: number;
  trueRetentionAll: number;
  trueRetentionTable?: TrueRetentionPeriod[];
  avgRetrievability: number;
  streakDays: number;
  jlptMastery: Record<JlptLevel, { total: number; mature: number; learning: number }>;
  heatmap60d: Array<{ date: string; count: number }>;
  forecast14d: Array<{ dayOffset: number; label: string; count: number }>;
}

export interface JlptGrammarListItem {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  shortMeaning: string;
  sources: string[];
  hasBunpro: boolean;
}

export interface JlptGrammarListResult {
  items: JlptGrammarListItem[];
  counts: Record<JlptLevel, number>;
}

export interface BunproClozeQuestion {
  id: string;
  grammarKey: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  meaning: string;
  structure: string;
  nuanceHint: string;
  sentenceJp: string;
  sentenceEn: string;
  clozePrompt: string;
  blankAnswer: string;
  acceptedAnswers: string[];
  distractors: string[];
  source: string;
}

export interface KanjiComponentInfo {
  char: string;
  nameVi: string;
  nameEn: string;
}

export interface SimilarKanjiPeer {
  char: string;
  hanViet: string;
  meaning: string;
  radical: string;
  radicalNameVi: string;
  diffNoteVi: string;
  diffNoteEn: string;
}

export interface KanjiWritingInfo {
  char: string;
  isKana: boolean;
  strokes: string[];
  strokeCount: number;
  hanViet: string;
  on: string;
  kun: string;
  meanings: string[];
  jlpt: string;
  radical: KanjiComponentInfo | null;
  components: KanjiComponentInfo[];
  recognitionTipVi: string;
  recognitionTipEn: string;
  similarKanji: SimilarKanjiPeer[];
}

export interface GrammarCollocationItem {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  common: boolean;
  meaning: string;
  pitch: number[];
  posVi: string;
  posEn: string;
  collocationPhrase: string;
  exampleJp: string;
  exampleEn: string;
}

export type JishoQueryMode = 'all' | 'words' | 'kanji' | 'sentences' | 'grammar';
export type JishoPosFilter = 'verb' | 'adj' | 'noun' | 'adv' | 'exp';

export interface ParsedJishoQuery {
  raw: string;
  cleanTerm: string;
  romajiKana: string;
  mode: JishoQueryMode;
  jlpt: JlptLevel | null;
  commonOnly: boolean;
  posFilter: JishoPosFilter | null;
  strokeFilter: number | null;
  hasWildcard: boolean;
  hashtags: string[];
}

export interface JishoKanjiCompound {
  id: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  common: boolean;
  pitch: number[];
  meaning: string;
}

export interface JishoKanjiCard extends KanjiWritingInfo {
  compounds: JishoKanjiCompound[];
  matchedBy?: 'char' | 'hanviet' | 'reading' | 'meaning' | 'radical' | 'filter' | 'word';
}

export interface JishoSentenceHit {
  jp: string;
  en: string;
  highlightTerm: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
}

export interface JishoRadicalItem {
  char: string;
  strokes: number;
  nameVi: string;
  nameEn: string;
  count: number;
}

export interface JishoRadicalGroup {
  strokes: number;
  radicals: JishoRadicalItem[];
}

export interface JishoRadicalKanjiHit {
  char: string;
  strokes: number;
  jlpt: string;
  hanViet: string;
  meaning: string;
}

export interface JishoRadicalMatchResult {
  selectedRadicals: string[];
  kanji: JishoRadicalKanjiHit[];
  availableRadicals: string[];
  totalCount: number;
}

export interface JishoGrammarHit {
  key: string;
  headword: string;
  reading: string;
  jlpt: JlptLevel;
  shortMeaning: string;
  sources: string[];
}

export interface JishoSearchResponse {
  parsed: ParsedJishoQuery;
  words: VocabEntryResult[];
  kanji: JishoKanjiCard[];
  sentences: JishoSentenceHit[];
  grammar: JishoGrammarHit[];
  elapsedMs: number;
}

export interface DesktopApi {
  getLibrary: () => Promise<BookMeta[]>;
  addBookFromPath: (filePath: string) => Promise<BookMeta>;
  addBookFromBuffer: (fileName: string, buffer: ArrayBuffer) => Promise<BookMeta>;
  openEpubDialog: () => Promise<BookMeta[]>;
  importSampleBook: () => Promise<BookMeta | null>;
  deleteBook: (bookId: string) => Promise<void>;
  readBookBuffer: (bookId: string) => Promise<ArrayBuffer>;
  updateBookProgress: (
    bookId: string,
    progress: {
      chapterIndex: number;
      pageInChapter: number;
      totalChapters: number;
      progressPercent: number;
      title?: string;
      author?: string;
      coverDataUrl?: string | null;
    }
  ) => Promise<BookMeta | null>;
  getSettings: () => Promise<AppSettings>;
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getStudyStatuses: () => Promise<Record<string, StudyStatus>>;
  setStudyStatus: (grammarKey: string, status: StudyStatus) => Promise<Record<string, StudyStatus>>;
  getVocabStatuses: () => Promise<Record<string, StudyStatus>>;
  setVocabStatus: (vocabId: string, status: StudyStatus) => Promise<Record<string, StudyStatus>>;
  getDictionaryInfo: () => Promise<DictionaryInfo>;
  getVocabDictionaryInfo: () => Promise<VocabDictionaryInfo>;
  importDictionaryDialog: () => Promise<DictionaryInfo | null>;
  resetBundledDictionary: () => Promise<DictionaryInfo>;
  analyzePage: (sentences: AnalyzePageSentenceInput[]) => Promise<PageAnalysisResult>;
  analyzePageVocab: (sentences: AnalyzePageSentenceInput[]) => Promise<PageVocabAnalysisResult>;
  hoverLookup: (textSlice: string, contextSentence?: string) => Promise<HoverLookupResult>;
  searchVocab: (query: string, limit?: number) => Promise<VocabEntryResult[]>;
  getGrammarDetail: (grammarKey: string) => Promise<GrammarEntryDetail | null>;
  searchDictionary: (query: string, limit?: number) => Promise<
    Array<{
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      shortMeaning: string;
      sources: string[];
    }>
  >;
  translateParagraph: (
    text: string,
    targetLang?: TranslationTargetLang
  ) => Promise<TranslatedParagraphResult>;
  translateMany: (
    paragraphs: string[],
    targetLang?: TranslationTargetLang
  ) => Promise<TranslatedParagraphResult[]>;

  speakJapanese: (req: {
    text: string;
    reading?: string;
    isSingleWord?: boolean;
  }) => Promise<{ dataUrl: string; provider: string; cached: boolean }>;
  checkVoicevox: (url?: string) => Promise<{
    available: boolean;
    speakers: Array<{ id: number; name: string }>;
  }>;

  pickBackgroundDialog: () => Promise<{ url: string; type: 'image' | 'video' } | null>;
  pickL2dZipDialog: () => Promise<{ url: string; name: string } | null>;
  pickL2dMediaDialog: () => Promise<{ url: string } | null>;
  pickL2dHtmlFolderDialog: () => Promise<{ url: string } | null>;

  srsGetDecks: () => Promise<SrsDeckSummary[]>;
  srsCreateDeck: (input: {
    name: string;
    description?: string;
    desiredRetention?: number;
    dailyNewLimit?: number;
    dailyReviewLimit?: number;
  }) => Promise<SrsDeckSummary>;
  srsUpdateDeck: (
    deckId: string,
    patch: Record<string, unknown>
  ) => Promise<SrsDeckSummary | null>;
  srsDeleteDeck: (deckId: string) => Promise<void>;
  srsAddCard: (input: {
    deckId?: string;
    kind: SrsCardKind;
    mode?: SrsCardMode;
    sourceKey: string;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    pitch?: number[];
    meaning: string;
    sentenceJp?: string;
    sentenceEn?: string;
    sentenceVi?: string;
    extraExamples?: Array<{ jp: string; en: string }>;
    bookTitle?: string;
    notes?: string;
    tags?: string[];
  }) => Promise<{ card: SrsCard; alreadyExisted: boolean }>;
  srsGetCards: (deckId?: string) => Promise<SrsCard[]>;
  srsGetMinedKeys: () => Promise<string[]>;
  srsUpdateCard: (cardId: string, patch: Record<string, unknown>) => Promise<SrsCard | null>;
  srsDeleteCard: (cardId: string) => Promise<void>;
  srsDeleteCards: (cardIds: string[]) => Promise<number>;
  srsMoveCards: (cardIds: string[], targetDeckId: string) => Promise<number>;
  srsSetSuspendedBulk: (cardIds: string[], suspended: boolean) => Promise<number>;
  srsGetDueQueue: (deckId?: string, cramMode?: boolean) => Promise<DueQueueItem[]>;
  srsSubmitReview: (
    cardId: string,
    rating: SrsRating,
    durationMs?: number
  ) => Promise<{ card: SrsCard; intervalLabel: string } | null>;
  srsUndoReview: () => Promise<SrsCard | null>;
  srsBuryCard: (cardId: string) => Promise<boolean>;
  srsUnburyAll: (deckId?: string) => Promise<number>;
  srsGetAnalytics: (deckId?: string) => Promise<RetentionAnalytics>;
  srsExportAnkiDialog: (deckId?: string) => Promise<string | null>;
  srsExportApkgDialog: (
    deckId?: string
  ) => Promise<{ filePath: string; cardCount: number; mediaCount: number } | null>;

  // External Anki Desktop (AnkiConnect)
  ankiTest: (url?: string, apiKey?: string) => Promise<AnkiConnectTestResult>;
  ankiGetMeta: (url?: string, apiKey?: string, modelName?: string) => Promise<AnkiConnectMetaResult>;
  ankiInstallTtsuModel: (
    url?: string,
    apiKey?: string
  ) => Promise<{ created: boolean; modelName: string; fields: string[] }>;
  ankiAddCard: (input: {
    kind: SrsCardKind;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    pitch?: number[];
    meaning: string;
    sentenceJp?: string;
    sentenceVi?: string;
    sentenceEn?: string;
    extraExamples?: Array<{ jp: string; en: string }>;
    bookTitle?: string;
    notes?: string;
    screenshotBase64?: string;
    customSentenceAudioBase64?: string;
    customSentenceAudioExt?: 'wav' | 'webm' | 'mp3';
    skipSentenceAudio?: boolean;
    tags?: string[];
  }) => Promise<AnkiPushResult>;
  ankiSyncCards: (opts: { deckId?: string; cardIds?: string[] }) => Promise<AnkiBatchPushResult>;
  ankiOpenBrowser: (query: string) => Promise<boolean>;

  // Immersion Mini-Games Offline Pool, JLPT Library & Bunpro Cloze Drill
  gamesGetPool: (opts?: {
    jlpt?: JlptLevel | 'all';
    limit?: number;
    requirePitch?: boolean;
    requireExamples?: boolean;
  }) => Promise<GamePoolResult>;
  gamesChunkSentence: (sentence: string) => Promise<string[]>;
  listJlptGrammar: (opts?: {
    jlpt?: JlptLevel | 'all';
    query?: string;
    bunproOnly?: boolean;
  }) => Promise<JlptGrammarListResult>;
  getBunproClozePool: (opts?: {
    jlpt?: JlptLevel | 'all';
    limit?: number;
    keys?: string[];
  }) => Promise<BunproClozeQuestion[]>;
  buildSentenceFurigana: (
    sentence: string,
    targetWord?: string,
    targetReading?: string
  ) => Promise<{ rubyHtml: string; ankiBracket: string }>;
  lookupKanjiWriting: (word: string) => Promise<KanjiWritingInfo[]>;
  jishoSearch: (query: string) => Promise<JishoSearchResponse>;
  getRadicalCatalog: () => Promise<JishoRadicalGroup[]>;
  findKanjiByRadicals: (radicals: string[]) => Promise<JishoRadicalMatchResult>;
  getKanjiCard: (char: string) => Promise<JishoKanjiCard | null>;
  extractGrammarCollocations: (
    examples: Array<{ jp: string; en?: string; highlight?: string }>,
    headword: string
  ) => Promise<GrammarCollocationItem[]>;

  // Cross-Device JSON Sync Backup / Restore
  exportBackupJson: () => Promise<string>;
  exportBackupDialog: () => Promise<string | null>;
  importBackupJson: (rawJson: string) => Promise<{
    addedDecks: number;
    addedCards: number;
    updatedCards: number;
    addedLogs: number;
    mergedGrammar: number;
    mergedVocab: number;
    updatedBooks: number;
  }>;

  // In-App GitHub Releases Updater & Update Logs
  getAppVersion: () => Promise<string>;
  checkForUpdate: () => Promise<AppUpdateCheckResult>;
  getChangelog: (language?: UiLanguage) => Promise<ChangelogFetchResult>;
  openReleasePage: (url?: string) => Promise<boolean>;
  downloadAndInstallUpdate: (req: {
    url: string;
    fileName: string;
    mode?: 'setup' | 'portable';
  }) => Promise<{ ok: boolean; launched: boolean; filePath: string }>;
  onUpdateProgress: (cb: (progress: UpdateDownloadProgress) => void) => () => void;

  // Visual Novel Texthooker Studio
  vnDetectTextractor: (preferredDir?: string) => Promise<TextractorDetectResult>;
  vnPickTextractorDir: () => Promise<TextractorDetectResult | null>;
  vnInstallWebsocketPlugin: (rootDir?: string) => Promise<{
    ok: boolean;
    installed: string[];
    detect: TextractorDetectResult;
    error?: string;
  }>;
  vnLaunchTextractor: (req: {
    rootDir?: string;
    arch: 'x86' | 'x64';
  }) => Promise<{ ok: boolean; error?: string }>;
  vnListWindows: () => Promise<RunningWindowInfo[]>;
  vnAttachProcess: (req: {
    pid: number;
    arch: 'x86' | 'x64';
    processName: string;
    windowTitle: string;
    rootDir?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  vnSelectThread: (threadKey: string) => Promise<boolean>;
  vnInjectHookCode: (hookCode: string) => Promise<{ ok: boolean; error?: string }>;
  vnDetachProcess: () => Promise<boolean>;
  vnGetStatus: () => Promise<VnAttachedStatus>;
  vnSetClipboardWatch: (enabled: boolean) => Promise<boolean>;
  vnGetSessions: () => Promise<VnSessionRecord[]>;
  vnSaveSession: (session: VnSessionRecord) => Promise<VnSessionRecord>;
  vnDeleteSession: (sessionId: string) => Promise<boolean>;
  vnExportSessionTxt: (req: { gameName: string; content: string }) => Promise<string | null>;
  vnCaptureGameScreenshot: (preferredTitle?: string) => Promise<string | null>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  onVnLine: (cb: (ev: VnLinePushEvent) => void) => () => void;
  onVnThreads: (
    cb: (payload: { threads: VnHookThread[]; selectedThreadKey: string | null }) => void
  ) => () => void;
  onVnStatus: (cb: (status: VnAttachedStatus) => void) => () => void;

  // Anime & Video Immersion Studio
  asbOpenLocalMediaDialog: () => Promise<LocalMediaRegistration | null>;
  asbRegisterLocalMediaPath: (filePath: string) => Promise<LocalMediaRegistration>;
  getPathForFile?: (file: File) => string;
  asbOpenSubtitleDialog: () => Promise<KitsunekkoDownloadResult | null>;
  asbLoadSubtitlePath: (filePath: string) => Promise<KitsunekkoDownloadResult>;
  asbParseSubtitleBuffer: (
    fileName: string,
    buffer: ArrayBuffer
  ) => Promise<KitsunekkoDownloadResult>;
  asbExtractZipSubtitle: (zipCacheKey: string, entryPath: string) => Promise<ParsedSubtitleTrack>;
  asbKitsunekkoIndex: (forceRefresh?: boolean) => Promise<{
    entries: KitsunekkoAnimeEntry[];
    fromCache: boolean;
    fetchedAt: number;
  }>;
  asbKitsunekkoListFolder: (dirParam: string) => Promise<KitsunekkoFileEntry[]>;
  asbKitsunekkoDownload: (fileUrl: string, fileName: string) => Promise<KitsunekkoDownloadResult>;
  asbJimakuSearch: (query: string, apiKey?: string) => Promise<JimakuAnimeEntry[]>;
  asbJimakuListFiles: (entryId: number, apiKey?: string) => Promise<KitsunekkoFileEntry[]>;
  asbBindGuestWebContents: (wcId: number) => Promise<boolean>;
  asbUnbindGuestWebContents: () => Promise<boolean>;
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
  }) => Promise<boolean>;
  asbCaptureVideoFrame: (clipRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => Promise<string | null>;
  asbSetAdPopupGuard: (enabled: boolean) => Promise<boolean>;
  asbSetCinemaMode: (enabled: boolean) => Promise<boolean>;
  asbMirrorSubtitle: (payload: {
    primaryHtml: string;
    primaryText: string;
    secondaryText: string;
    visible: boolean;
  }) => Promise<boolean>;
  exitNativeFullscreen: () => Promise<boolean>;
  asbDetectFfmpeg: (preferredPath?: string) => Promise<FfmpegDetectResult>;
  asbPickFfmpegPath: () => Promise<FfmpegDetectResult | null>;
  asbClipLocalAudioFfmpeg: (req: {
    token: string;
    startSec: number;
    endSec: number;
    ffmpegPath?: string;
  }) => Promise<{ base64: string; ext: 'mp3' }>;
  onAsbVideoState: (cb: (state: WebVideoHeartbeat) => void) => () => void;
  onAsbPopupBlocked: (cb: (info: { url: string; count: number }) => void) => () => void;
  onAsbCinemaChanged: (cb: (enabled: boolean) => void) => () => void;
}

export interface UpdateAssetInfo {
  name: string;
  url: string;
  size: number;
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  releaseName: string;
  releaseNotes: string;
  publishedAt?: string;
  setupAsset?: UpdateAssetInfo;
  portableAsset?: UpdateAssetInfo;
  isPortableRuntime: boolean;
  error?: string;
}

export interface ReleaseLogEntry {
  version: string;
  tag: string;
  name: string;
  publishedAt: string;
  body: string;
  url: string;
  isPrerelease: boolean;
}

export interface ChangelogFetchResult {
  currentVersion: string;
  entries: ReleaseLogEntry[];
  source: 'github' | 'bundled';
  error?: string;
}

export interface UpdateDownloadProgress {
  phase: 'downloading' | 'launching' | 'completed' | 'error';
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  filePath?: string;
  error?: string;
}

declare global {
  interface Window {
    desktopApi: DesktopApi;
  }
}
