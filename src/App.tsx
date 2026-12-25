import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  BookMeta,
  CompanionMood,
  DictionaryInfo,
  JlptLevel,
  StudyStatus,
  VocabDictionaryInfo,
} from './types';
import { LibraryView } from './components/LibraryView';
import { ReaderView } from './components/ReaderView';
import { SettingsModal } from './components/SettingsModal';
import { SrsDeckView } from './components/SrsDeckView';
import { MiniGamesView } from './components/MiniGamesView';
import { CustomBackgroundLayer } from './components/CustomBackgroundLayer';
import { Live2DCompanion } from './components/Live2DCompanion';
import { AudioControlBar } from './components/AudioControlBar';
import { extractFocusedSentence } from './utils/contextSnippet';

const FALLBACK_SETTINGS: AppSettings = {
  language: 'vi',
  theme: 'sepia',
  writingMode: 'vertical',
  fontSize: 22,
  lineHeight: 1.85,
  fontFamily: '"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "MS PMincho", serif',
  showFurigana: true,
  showHighlights: true,
  hideKnown: true,
  hideKnownVocab: false,
  showBasicParticles: false,
  shiftHoverLookup: true,
  sidebarWidth: 450,
  sidebarOpen: true,
  groupMode: 'grouped',
  translationProvider: 'google',
  translationTargetLang: 'vi',
  voicePreset: 'anime-female',
  voiceSpeed: 1.0,
  voicePitchShift: 0,
  voicevoxUrl: 'http://127.0.0.1:50021',
  voicevoxSpeaker: 8,
  autoPlaySrsAudio: false,
  passFailMode: false,
  customBgType: 'none',
  customBgUrl: '',
  customBgOpacity: 0.28,
  customBgBlur: 2,
  l2dEnabled: true,
  l2dMode: 'hibiki-l2d',
  l2dCustomUrl: '',
  l2dScale: 1.0,
  activeDeckId: 'default-immersion',
};

export const App: React.FC = () => {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [activeBook, setActiveBook] = useState<BookMeta | null>(null);
  const [srsOpen, setSrsOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [studyStatuses, setStudyStatuses] = useState<Record<string, StudyStatus>>({});
  const [vocabStatuses, setVocabStatuses] = useState<Record<string, StudyStatus>>({});
  const [dictInfo, setDictInfo] = useState<DictionaryInfo | null>(null);
  const [vocabDictInfo, setVocabDictInfo] = useState<VocabDictionaryInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // SRS state
  const [minedKeys, setMinedKeys] = useState<Set<string>>(new Set());
  const [dueCardsCount, setDueCardsCount] = useState(0);

  // Live2D Companion reaction state
  const [companionMood, setCompanionMood] = useState<CompanionMood>('idle');
  const [companionBubble, setCompanionBubble] = useState<string | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);

  const triggerCompanion = useCallback((mood: CompanionMood, message?: string) => {
    setCompanionMood(mood);
    if (message) setCompanionBubble(message);
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => {
      setCompanionMood('idle');
      setCompanionBubble(null);
    }, 3200);
  }, []);

  const refreshSrsMeta = useCallback(() => {
    Promise.all([window.desktopApi.srsGetMinedKeys(), window.desktopApi.srsGetDecks()])
      .then(([keys, decks]) => {
        setMinedKeys(new Set(keys));
        const totalDue = decks.reduce(
          (sum, d) => sum + d.newCount + d.learningCount + d.dueReviewCount,
          0
        );
        setDueCardsCount(totalDue);
      })
      .catch(console.error);
  }, []);

  useEffect(() => {
    Promise.all([
      window.desktopApi.getLibrary(),
      window.desktopApi.getSettings(),
      window.desktopApi.getStudyStatuses(),
      window.desktopApi.getVocabStatuses(),
    ])
      .then(([lib, cfg, statuses, vStatuses]) => {
        setBooks(lib);
        setSettings({ ...FALLBACK_SETTINGS, ...cfg });
        setStudyStatuses(statuses);
        setVocabStatuses(vStatuses);
      })
      .catch(console.error);

    window.desktopApi.getDictionaryInfo().then(setDictInfo).catch(console.error);
    window.desktopApi.getVocabDictionaryInfo().then(setVocabDictInfo).catch(console.error);
    refreshSrsMeta();
  }, [refreshSrsMeta]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    window.desktopApi.saveSettings(patch).then((saved) => setSettings({ ...FALLBACK_SETTINGS, ...saved })).catch(console.error);
  };

  const handleSetStudyStatus = (key: string, status: StudyStatus) => {
    setStudyStatuses((prev) => {
      const next = { ...prev };
      if (status === 'none') delete next[key];
      else next[key] = status;
      return next;
    });
    window.desktopApi.setStudyStatus(key, status).then(setStudyStatuses).catch(console.error);
  };

  const handleSetVocabStatus = (vocabId: string, status: StudyStatus) => {
    setVocabStatuses((prev) => {
      const next = { ...prev };
      if (status === 'none') delete next[vocabId];
      else next[vocabId] = status;
      return next;
    });
    window.desktopApi.setVocabStatus(vocabId, status).then(setVocabStatuses).catch(console.error);
  };

  const handleMineCard = async (input: {
    kind: 'vocab' | 'grammar';
    sourceKey: string;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    pitch?: number[];
    meaning: string;
    sentenceJp?: string;
    extraExamples?: Array<{ jp: string; en: string }>;
    bookTitle?: string;
    target?: 'local' | 'anki' | 'both';
  }) => {
    const isVi = settings.language === 'vi';
    const target =
      input.target ||
      (settings.ankiConnect?.enabled && settings.ankiConnect?.autoSyncOnMine ? 'both' : 'local');

    // Focus long novel paragraphs onto the natural clause around the target word (~22–50 chars)
    const focusedSentenceJp = input.sentenceJp
      ? extractFocusedSentence(input.sentenceJp, input.expression, 50).text
      : '';

    // Auto-fetch Vietnamese / English translation of the focused book sentence cleanly
    let sentenceEn = '';
    let sentenceVi = '';
    if (focusedSentenceJp.length > 0) {
      try {
        const lang = settings.translationTargetLang || 'vi';
        const tr = await window.desktopApi.translateParagraph(focusedSentenceJp, lang);
        sentenceVi = tr.translatedVi || (lang === 'vi' ? tr.translatedText : '');
        sentenceEn = tr.translatedEn || (lang === 'en' ? tr.translatedText : '');
      } catch {
        // Proceed cleanly offline if translation unavailable
      }
    }

    let localAlready = false;
    if (target === 'local' || target === 'both') {
      const res = await window.desktopApi.srsAddCard({
        deckId: settings.activeDeckId,
        kind: input.kind,
        sourceKey: input.sourceKey,
        expression: input.expression,
        reading: input.reading,
        jlpt: input.jlpt,
        pitch: input.pitch,
        meaning: input.meaning,
        sentenceJp: focusedSentenceJp,
        sentenceEn,
        sentenceVi,
        extraExamples: input.extraExamples,
        bookTitle: input.bookTitle,
      });
      localAlready = res.alreadyExisted;
      refreshSrsMeta();
    }

    if (target === 'anki' || target === 'both') {
      const ankiRes = await window.desktopApi.ankiAddCard({
        kind: input.kind,
        expression: input.expression,
        reading: input.reading,
        jlpt: input.jlpt,
        pitch: input.pitch,
        meaning: input.meaning,
        sentenceJp: focusedSentenceJp,
        sentenceVi,
        sentenceEn,
        extraExamples: input.extraExamples,
        bookTitle: input.bookTitle,
      });

      if (ankiRes.status === 'added') {
        triggerCompanion(
          'happy',
          isVi
            ? `🔗 Đã đẩy「${input.expression}」vào Anki Desktop!${target === 'both' ? ' (+ Deck)' : ''}`
            : `🔗 Pushed "${input.expression}" to external Anki!${target === 'both' ? ' (+ Deck)' : ''}`
        );
      } else if (ankiRes.status === 'duplicate') {
        triggerCompanion(
          'encourage',
          isVi
            ? `「${input.expression}」đã tồn tại sẵn trong Anki Desktop!`
            : `"${input.expression}" already exists in external Anki!`
        );
      } else {
        triggerCompanion(
          'encourage',
          isVi
            ? `Lỗi AnkiConnect: ${ankiRes.error || 'Hãy kiểm tra Anki Desktop đang mở'}`
            : `AnkiConnect error: ${ankiRes.error || 'Check that Anki Desktop is open'}`
        );
      }
      return;
    }

    triggerCompanion(
      'happy',
      localAlready
        ? isVi
          ? `「${input.expression}」đã có sẵn trong Deck!`
          : `"${input.expression}" is already in your Deck!`
        : isVi
          ? `Đã thêm「${input.expression}」vào Deck FSRS-6! ✨`
          : `Added "${input.expression}" to FSRS-6 Deck! ✨`
    );
  };

  const handleAddEpubDialog = async () => {
    const added = await window.desktopApi.openEpubDialog();
    if (added.length > 0) {
      const lib = await window.desktopApi.getLibrary();
      setBooks(lib);
    }
  };

  const handleAddEpubFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      const buf = await f.arrayBuffer();
      await window.desktopApi.addBookFromBuffer(f.name, buf);
    }
    const lib = await window.desktopApi.getLibrary();
    setBooks(lib);
  };

  const handleImportSample = async () => {
    const sample = await window.desktopApi.importSampleBook();
    if (sample) {
      const lib = await window.desktopApi.getLibrary();
      setBooks(lib);
      setActiveBook(sample);
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    await window.desktopApi.deleteBook(bookId);
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    if (activeBook?.id === bookId) setActiveBook(null);
  };

  const handleImportDictionary = async () => {
    const info = await window.desktopApi.importDictionaryDialog();
    if (info) setDictInfo(info);
  };

  const handleResetDictionary = async () => {
    const info = await window.desktopApi.resetBundledDictionary();
    if (info) setDictInfo(info);
  };

  const handleProgressSaved = (updated: BookMeta) => {
    setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const reloadUserData = useCallback(() => {
    Promise.all([
      window.desktopApi.getLibrary(),
      window.desktopApi.getStudyStatuses(),
      window.desktopApi.getVocabStatuses(),
    ])
      .then(([lib, statuses, vStatuses]) => {
        setBooks(lib);
        setStudyStatuses(statuses);
        setVocabStatuses(vStatuses);
      })
      .catch(console.error);
    refreshSrsMeta();
  }, [refreshSrsMeta]);

  const hasCustomBg = settings.customBgType !== 'none';

  return (
    <div className={`app-root ${hasCustomBg ? 'has-custom-bg' : ''}`} data-theme={settings.theme}>
      <CustomBackgroundLayer settings={settings} />

      <div className="app-foreground">
        {gamesOpen ? (
          <MiniGamesView
            settings={settings}
            onBack={() => {
              setGamesOpen(false);
              refreshSrsMeta();
            }}
            onMineCard={handleMineCard}
            onCompanionReact={triggerCompanion}
          />
        ) : srsOpen ? (
          <SrsDeckView
            settings={settings}
            onBack={() => {
              setSrsOpen(false);
              refreshSrsMeta();
            }}
            onSelectActiveDeck={(deckId) => handleUpdateSettings({ activeDeckId: deckId })}
            onUpdateSettings={handleUpdateSettings}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenMiniGames={() => {
              setSrsOpen(false);
              setGamesOpen(true);
            }}
            onCompanionReact={triggerCompanion}
            onCardsChanged={refreshSrsMeta}
          />
        ) : activeBook ? (
          <ReaderView
            book={activeBook}
            settings={settings}
            studyStatuses={studyStatuses}
            vocabStatuses={vocabStatuses}
            dictReady={Boolean(dictInfo?.loaded)}
            vocabReady={Boolean(vocabDictInfo?.loaded)}
            minedKeys={minedKeys}
            dueCardsCount={dueCardsCount}
            onBackToLibrary={() => {
              setActiveBook(null);
              window.desktopApi.getLibrary().then(setBooks).catch(console.error);
            }}
            onOpenSrs={() => setSrsOpen(true)}
            onUpdateSettings={handleUpdateSettings}
            onSetStudyStatus={handleSetStudyStatus}
            onSetVocabStatus={handleSetVocabStatus}
            onMineCard={handleMineCard}
            onCompanionReact={triggerCompanion}
            onOpenSettings={() => setSettingsOpen(true)}
            onProgressSaved={handleProgressSaved}
          />
        ) : (
          <LibraryView
            books={books}
            settings={settings}
            studyStatuses={studyStatuses}
            dictInfo={dictInfo}
            dueCardsCount={dueCardsCount}
            onOpenBook={setActiveBook}
            onOpenSrs={() => setSrsOpen(true)}
            onOpenMiniGames={() => setGamesOpen(true)}
            onAddEpubDialog={handleAddEpubDialog}
            onAddEpubFiles={handleAddEpubFiles}
            onImportSample={handleImportSample}
            onDeleteBook={handleDeleteBook}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleLanguage={() =>
              handleUpdateSettings({ language: settings.language === 'vi' ? 'en' : 'vi' })
            }
          />
        )}
      </div>

      <Live2DCompanion
        settings={settings}
        mood={companionMood}
        bubbleText={companionBubble}
        onHide={() => handleUpdateSettings({ l2dEnabled: false })}
      />

      <AudioControlBar language={settings.language} />

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          dictInfo={dictInfo}
          vocabDictInfo={vocabDictInfo}
          onUpdateSettings={handleUpdateSettings}
          onImportDictionary={handleImportDictionary}
          onResetDictionary={handleResetDictionary}
          onBackupImported={reloadUserData}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};

export default App;
