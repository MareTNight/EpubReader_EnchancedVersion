import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type {
  AppSettings,
  AppUpdateCheckResult,
  BookMeta,
  CompanionMood,
  DictionaryInfo,
  JlptLevel,
  StudyStatus,
  UpdateDownloadProgress,
  VocabDictionaryInfo,
} from './types';
import type { GameId, SourceMode } from './components/MiniGamesView';
import { LibraryView } from './components/LibraryView';
import { CustomBackgroundLayer } from './components/CustomBackgroundLayer';
import { Live2DCompanion } from './components/Live2DCompanion';
import { AudioControlBar } from './components/AudioControlBar';
import { extractFocusedSentence } from './utils/contextSnippet';
import { isAnimeEpisodeUrl, loadPersistedAnimeSession } from './utils/animeSessionStorage';

const ReaderView = lazy(() =>
  import('./components/ReaderView').then((m) => ({ default: m.ReaderView }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const SrsDeckView = lazy(() =>
  import('./components/SrsDeckView').then((m) => ({ default: m.SrsDeckView }))
);
const MiniGamesView = lazy(() =>
  import('./components/MiniGamesView').then((m) => ({ default: m.MiniGamesView }))
);
const JlptGrammarLibraryView = lazy(() =>
  import('./components/JlptGrammarLibraryView').then((m) => ({
    default: m.JlptGrammarLibraryView,
  }))
);
const VnTexthookerView = lazy(() =>
  import('./components/VnTexthookerView').then((m) => ({ default: m.VnTexthookerView }))
);
const VideoImmersionView = lazy(() =>
  import('./components/VideoImmersionView').then((m) => ({ default: m.VideoImmersionView }))
);
const DictionaryView = lazy(() =>
  import('./components/DictionaryView').then((m) => ({ default: m.DictionaryView }))
);
const ChangelogModal = lazy(() =>
  import('./components/ChangelogModal').then((m) => ({ default: m.ChangelogModal }))
);

function compareSemverApp(a: string, b: string): number {
  const pa = String(a || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

const LazyViewFallback: React.FC = () => (
  <div className="app-lazy-loading" role="status" aria-busy="true">
    <div className="app-lazy-spinner" />
  </div>
);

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
  const [jlptOpen, setJlptOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [vnOpen, setVnOpen] = useState(false);
  const [videoStudioOpen, setVideoStudioOpen] = useState(false);
  const [hasOpenedVideoStudio, setHasOpenedVideoStudio] = useState(false);
  const [animeSessionBadge, setAnimeSessionBadge] = useState<{
    title: string;
    hasEpisode: boolean;
  }>(() => {
    const s = loadPersistedAnimeSession();
    return s
      ? {
          title: s.title,
          hasEpisode: isAnimeEpisodeUrl(s.url) || Boolean(s.primaryTrack),
        }
      : { title: '', hasEpisode: false };
  });
  const [dictOpen, setDictOpen] = useState(false);
  const [dictInitialQuery, setDictInitialQuery] = useState('');
  const [gamesLaunch, setGamesLaunch] = useState<{ game?: GameId; source?: SourceMode }>({});

  const [settings, setSettings] = useState<AppSettings>(FALLBACK_SETTINGS);
  const [studyStatuses, setStudyStatuses] = useState<Record<string, StudyStatus>>({});
  const [vocabStatuses, setVocabStatuses] = useState<Record<string, StudyStatus>>({});
  const [dictInfo, setDictInfo] = useState<DictionaryInfo | null>(null);
  const [vocabDictInfo, setVocabDictInfo] = useState<VocabDictionaryInfo | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // In-App GitHub Releases Updater & Update Logs state
  const [appVersion, setAppVersion] = useState<string>('');
  const [updateInfo, setUpdateInfo] = useState<AppUpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);

  // SRS & External AnkiConnect state
  const [minedKeys, setMinedKeys] = useState<Set<string>>(new Set());
  const [ankiAddedKeys, setAnkiAddedKeys] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('ttsu_anki_added_keys_v1');
      if (raw) return new Set<string>(JSON.parse(raw) as string[]);
    } catch {
      // ignore
    }
    return new Set<string>();
  });
  const [ankiPendingKeys, setAnkiPendingKeys] = useState<Set<string>>(new Set());
  const [ankiToast, setAnkiToast] = useState<{
    kind: 'ok' | 'info' | 'err';
    text: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [dueCardsCount, setDueCardsCount] = useState(0);

  const showAnkiToast = useCallback((kind: 'ok' | 'info' | 'err', text: string) => {
    setAnkiToast({ kind, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setAnkiToast(null), 3600);
  }, []);

  const markAnkiAdded = useCallback((sourceKey: string) => {
    setAnkiAddedKeys((prev) => {
      const next = new Set(prev);
      next.add(sourceKey);
      try {
        localStorage.setItem('ttsu_anki_added_keys_v1', JSON.stringify(Array.from(next).slice(-4000)));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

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

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    };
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
        const merged = { ...FALLBACK_SETTINGS, ...cfg };
        setSettings(merged);
        setStudyStatuses(statuses);
        setVocabStatuses(vStatuses);
        const savedUrl = merged.videoStudioSettings?.lastSessionUrl || '';
        const savedTitle = merged.videoStudioSettings?.lastSessionTitle || '';
        if (savedUrl && isAnimeEpisodeUrl(savedUrl, merged.videoStudioSettings?.homeUrl)) {
          setAnimeSessionBadge((prev) =>
            prev.hasEpisode ? prev : { title: savedTitle || 'AnikotoTV', hasEpisode: true }
          );
        }
      })
      .catch(console.error);

    window.desktopApi.getDictionaryInfo().then(setDictInfo).catch(console.error);
    window.desktopApi.getVocabDictionaryInfo().then(setVocabDictInfo).catch(console.error);
    window.desktopApi
      .getAppVersion?.()
      .then((ver) => {
        setAppVersion(ver);
        if (!ver) return;
        try {
          const seenKey = 'ttsu_last_seen_changelog_ver_v1';
          const prevSeen = localStorage.getItem(seenKey);
          if (prevSeen && compareSemverApp(ver, prevSeen) > 0) {
            setChangelogOpen(true);
          }
          localStorage.setItem(seenKey, ver);
        } catch {
          // ignore storage errors
        }
      })
      .catch(() => {});
    refreshSrsMeta();
  }, [refreshSrsMeta]);

  const handleCheckForUpdate = useCallback(async (silent = false) => {
    if (!window.desktopApi.checkForUpdate) return;
    setUpdateChecking(true);
    try {
      const res = await window.desktopApi.checkForUpdate();
      setUpdateInfo(res);
      if (res.currentVersion) setAppVersion(res.currentVersion);
      if (res.hasUpdate) {
        let skipped = '';
        try {
          skipped = localStorage.getItem('ttsu_skipped_update_ver_v1') || '';
        } catch {
          // ignore
        }
        if (!silent || skipped !== res.latestVersion) {
          setUpdateBannerDismissed(false);
        } else {
          setUpdateBannerDismissed(true);
        }
      }
    } catch {
      // ignore silent offline errors
    } finally {
      setUpdateChecking(false);
    }
  }, []);

  // Silently check GitHub Releases once 3.5s after launch
  useEffect(() => {
    const timer = window.setTimeout(() => {
      handleCheckForUpdate(true);
    }, 3500);
    const unsub = window.desktopApi.onUpdateProgress?.((p) => {
      setUpdateProgress(p);
      if (p.phase === 'error' || p.phase === 'completed') {
        setUpdateInstalling(false);
      }
    });
    return () => {
      window.clearTimeout(timer);
      unsub?.();
    };
  }, [handleCheckForUpdate]);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo || updateInstalling) return;
    const isPortable = updateInfo.isPortableRuntime;
    const asset = isPortable
      ? updateInfo.portableAsset || updateInfo.setupAsset
      : updateInfo.setupAsset || updateInfo.portableAsset;
    if (!asset) {
      window.desktopApi.openReleasePage?.(updateInfo.releaseUrl);
      return;
    }
    setUpdateInstalling(true);
    setUpdateProgress({
      phase: 'downloading',
      receivedBytes: 0,
      totalBytes: asset.size || 0,
      percent: 0,
    });
    try {
      const res = await window.desktopApi.downloadAndInstallUpdate({
        url: asset.url,
        fileName: asset.name,
        mode: isPortable ? 'portable' : 'setup',
      });
      if (!res.launched && res.filePath) {
        showAnkiToast(
          'ok',
          settings.language === 'vi'
            ? `Đã tải bản Portable mới vào thư mục: ${res.filePath}`
            : `Downloaded Portable update: ${res.filePath}`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showAnkiToast(
        'err',
        settings.language === 'vi' ? `Lỗi tải cập nhật: ${msg}` : `Update download failed: ${msg}`
      );
      setUpdateInstalling(false);
    }
  }, [updateInfo, updateInstalling, settings.language, showAnkiToast]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.language;
  }, [settings.theme, settings.language]);

  const handleAnimeSessionSummaryChange = useCallback(
    (sum: { title: string; url: string; hasEpisode: boolean }) => {
      setAnimeSessionBadge((prev) =>
        prev.title === sum.title && prev.hasEpisode === sum.hasEpisode
          ? prev
          : { title: sum.title, hasEpisode: sum.hasEpisode }
      );
    },
    []
  );

  const openDictionary = useCallback((initialQuery?: string) => {
    const sel = (window.getSelection?.()?.toString() || '').trim().slice(0, 48);
    const seed = initialQuery !== undefined ? initialQuery : sel;
    if (seed) setDictInitialQuery(seed);
    setDictOpen(true);
  }, []);

  // Global Ctrl+K shortcut to open/toggle Offline Jisho Pro Dictionary from anywhere
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDictOpen((wasOpen) => {
          if (!wasOpen) {
            const sel = (window.getSelection?.()?.toString() || '').trim().slice(0, 48);
            if (sel) setDictInitialQuery(sel);
            return true;
          }
          return false;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
    screenshotBase64?: string;
    customSentenceAudioBase64?: string;
    customSentenceAudioExt?: 'wav' | 'webm' | 'mp3';
    skipSentenceAudio?: boolean;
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
      setAnkiPendingKeys((prev) => {
        const next = new Set(prev);
        next.add(input.sourceKey);
        return next;
      });
      try {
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
          screenshotBase64: input.screenshotBase64,
          customSentenceAudioBase64: input.customSentenceAudioBase64,
          customSentenceAudioExt: input.customSentenceAudioExt,
          skipSentenceAudio: input.skipSentenceAudio,
        });

        const deckLabel = settings.ankiConnect?.deckName || 'Anki';
        if (ankiRes.status === 'added') {
          markAnkiAdded(input.sourceKey);
          const audioInfo =
            ankiRes.wordAudioFile && ankiRes.sentenceAudioFile
              ? isVi
                ? ' • 🔊 Từ + Câu'
                : ' • 🔊 Word + Sent'
              : ankiRes.wordAudioFile
                ? isVi
                  ? ' • 🔊 Từ'
                  : ' • 🔊 Word'
                : ankiRes.sentenceAudioFile
                  ? isVi
                    ? ' • 🔊 Câu'
                    : ' • 🔊 Sent'
                  : '';
          const msg = isVi
            ? `✓ Đã add「${input.expression}」vào Anki (${deckLabel})${audioInfo}${target === 'both' ? ' + Deck' : ''}`
            : `✓ Added "${input.expression}" to Anki (${deckLabel})${audioInfo}${target === 'both' ? ' + Deck' : ''}`;
          showAnkiToast('ok', msg);
          triggerCompanion('happy', msg);
        } else if (ankiRes.status === 'duplicate') {
          markAnkiAdded(input.sourceKey);
          const msg = isVi
            ? `✓ 「${input.expression}」đã có sẵn trong Anki (${deckLabel})`
            : `✓ "${input.expression}" is already in Anki (${deckLabel})`;
          showAnkiToast('info', msg);
          triggerCompanion('encourage', msg);
        } else {
          const msg = isVi
            ? `Lỗi AnkiConnect: ${ankiRes.error || 'Hãy mở Anki Desktop'}`
            : `AnkiConnect error: ${ankiRes.error || 'Make sure Anki Desktop is open'}`;
          showAnkiToast('err', msg);
          triggerCompanion('encourage', msg);
        }
      } finally {
        setAnkiPendingKeys((prev) => {
          const next = new Set(prev);
          next.delete(input.sourceKey);
          return next;
        });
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
      <CustomBackgroundLayer settings={settings} paused={videoStudioOpen} />

      <div className="app-foreground">
        {updateInfo?.hasUpdate && !updateBannerDismissed && (
          <div className="app-update-banner" role="status">
            <div className="app-update-left">
              <span className="app-update-badge">NEW v{updateInfo.latestVersion}</span>
              <span className="app-update-text">
                {updateInstalling && updateProgress
                  ? updateProgress.phase === 'launching'
                    ? settings.language === 'vi'
                      ? 'Đang mở trình cài đặt & khởi động lại app (dữ liệu của bạn được giữ nguyên 100%)...'
                      : 'Launching installer & restarting app (all your data is preserved)...'
                    : settings.language === 'vi'
                      ? `Đang tải bản cập nhật v${updateInfo.latestVersion}... ${updateProgress.percent}% (${(updateProgress.receivedBytes / 1048576).toFixed(1)} / ${(Math.max(updateProgress.totalBytes, 1) / 1048576).toFixed(1)} MB)`
                      : `Downloading v${updateInfo.latestVersion}... ${updateProgress.percent}% (${(updateProgress.receivedBytes / 1048576).toFixed(1)} / ${(Math.max(updateProgress.totalBytes, 1) / 1048576).toFixed(1)} MB)`
                  : settings.language === 'vi'
                    ? `Có bản cập nhật mới v${updateInfo.latestVersion} (hiện tại v${updateInfo.currentVersion}) — dữ liệu sách & SRS giữ nguyên 100%.`
                    : `New version v${updateInfo.latestVersion} available (current v${updateInfo.currentVersion}) — all books & SRS data are preserved.`}
              </span>
            </div>

            {updateInstalling && updateProgress && (
              <div className="app-update-progress-track">
                <div
                  className="app-update-progress-fill"
                  style={{ width: `${Math.max(4, updateProgress.percent)}%` }}
                />
              </div>
            )}

            <div className="app-update-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={updateInstalling}
                onClick={handleInstallUpdate}
              >
                {updateInstalling
                  ? settings.language === 'vi'
                    ? 'Đang tải...'
                    : 'Downloading...'
                  : updateInfo.isPortableRuntime
                    ? settings.language === 'vi'
                      ? '⬇️ Tải bản Portable mới'
                      : '⬇️ Download Portable'
                    : settings.language === 'vi'
                      ? '⬇️ Cập nhật 1-Click'
                      : '⬇️ 1-Click Update'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setChangelogOpen(true)}
              >
                {settings.language === 'vi' ? '📜 Xem nhật ký cập nhật' : '📜 Update Logs'}
              </button>
              {!updateInstalling && (
                <button
                  type="button"
                  className="anki-toast-close"
                  title={settings.language === 'vi' ? 'Ẩn thông báo bản này' : 'Dismiss for this version'}
                  onClick={() => {
                    setUpdateBannerDismissed(true);
                    try {
                      localStorage.setItem('ttsu_skipped_update_ver_v1', updateInfo.latestVersion);
                    } catch {
                      // ignore
                    }
                  }}
                >
                  ×
                </button>
              )}
            </div>
          </div>
        )}

        {/* Keep-Alive Anime Studio Layer: preserves AnikotoTV tab, episode, subtitles & offset instantly! */}
        {hasOpenedVideoStudio && (
          <div
            className="asb-keepalive-layer"
            style={{ display: videoStudioOpen ? 'flex' : 'none' }}
            aria-hidden={!videoStudioOpen}
          >
            <Suspense fallback={<LazyViewFallback />}>
              <VideoImmersionView
                active={videoStudioOpen}
                settings={settings}
                studyStatuses={studyStatuses}
                vocabStatuses={vocabStatuses}
                dictReady={Boolean(dictInfo?.loaded)}
                vocabReady={Boolean(vocabDictInfo?.loaded)}
                minedKeys={minedKeys}
                ankiAddedKeys={ankiAddedKeys}
                ankiPendingKeys={ankiPendingKeys}
                onSessionSummaryChange={handleAnimeSessionSummaryChange}
                onBack={() => {
                  setVideoStudioOpen(false);
                  refreshSrsMeta();
                }}
                onUpdateSettings={handleUpdateSettings}
                onSetStudyStatus={handleSetStudyStatus}
                onSetVocabStatus={handleSetVocabStatus}
                onMineCard={handleMineCard}
                onCompanionReact={triggerCompanion}
              />
            </Suspense>
          </div>
        )}

        {!videoStudioOpen && (
        <Suspense fallback={<LazyViewFallback />}>
        {vnOpen ? (
          <VnTexthookerView
            settings={settings}
            studyStatuses={studyStatuses}
            vocabStatuses={vocabStatuses}
            dictReady={Boolean(dictInfo?.loaded)}
            vocabReady={Boolean(vocabDictInfo?.loaded)}
            minedKeys={minedKeys}
            ankiAddedKeys={ankiAddedKeys}
            ankiPendingKeys={ankiPendingKeys}
            onBack={() => {
              setVnOpen(false);
              refreshSrsMeta();
            }}
            onOpenDictionary={() => openDictionary()}
            onUpdateSettings={handleUpdateSettings}
            onSetStudyStatus={handleSetStudyStatus}
            onSetVocabStatus={handleSetVocabStatus}
            onMineCard={handleMineCard}
            onCompanionReact={triggerCompanion}
          />
        ) : gamesOpen ? (
          <MiniGamesView
            settings={settings}
            initialGame={gamesLaunch.game}
            initialSource={gamesLaunch.source}
            studyStatuses={studyStatuses}
            ankiAddedKeys={ankiAddedKeys}
            ankiPendingKeys={ankiPendingKeys}
            onSetStudyStatus={handleSetStudyStatus}
            onBack={() => {
              setGamesOpen(false);
              setGamesLaunch({});
              refreshSrsMeta();
            }}
            onMineCard={handleMineCard}
            onCompanionReact={triggerCompanion}
          />
        ) : jlptOpen ? (
          <JlptGrammarLibraryView
            settings={settings}
            studyStatuses={studyStatuses}
            minedKeys={minedKeys}
            ankiAddedKeys={ankiAddedKeys}
            ankiPendingKeys={ankiPendingKeys}
            onBack={() => {
              setJlptOpen(false);
              refreshSrsMeta();
            }}
            onSetStudyStatus={handleSetStudyStatus}
            onLaunchClozeDrill={(jlpt) => {
              setJlptOpen(false);
              setGamesLaunch({
                game: 'cloze',
                source: jlpt === 'other' ? 'all' : jlpt,
              });
              setGamesOpen(true);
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
            ankiAddedKeys={ankiAddedKeys}
            ankiPendingKeys={ankiPendingKeys}
            dueCardsCount={dueCardsCount}
            onBackToLibrary={() => {
              setActiveBook(null);
              window.desktopApi.getLibrary().then(setBooks).catch(console.error);
            }}
            onOpenSrs={() => setSrsOpen(true)}
            onOpenDictionary={() => openDictionary()}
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
            appVersion={appVersion}
            hasUpdate={Boolean(updateInfo?.hasUpdate)}
            latestVersion={updateInfo?.latestVersion}
            animeResumeActive={hasOpenedVideoStudio || animeSessionBadge.hasEpisode}
            animeResumeTitle={animeSessionBadge.title}
            onOpenBook={setActiveBook}
            onOpenDictionary={() => openDictionary('')}
            onOpenVideoStudio={() => {
              setHasOpenedVideoStudio(true);
              setVideoStudioOpen(true);
            }}
            onOpenVnTexthooker={() => setVnOpen(true)}
            onOpenSrs={() => setSrsOpen(true)}
            onOpenJlptLibrary={() => setJlptOpen(true)}
            onOpenMiniGames={() => {
              setGamesLaunch({});
              setGamesOpen(true);
            }}
            onAddEpubDialog={handleAddEpubDialog}
            onAddEpubFiles={handleAddEpubFiles}
            onImportSample={handleImportSample}
            onDeleteBook={handleDeleteBook}
            onOpenSettings={() => setSettingsOpen(true)}
            onOpenChangelog={() => setChangelogOpen(true)}
            onToggleLanguage={() =>
              handleUpdateSettings({ language: settings.language === 'vi' ? 'en' : 'vi' })
            }
          />
        )}
        </Suspense>
        )}
      </div>

      <div style={videoStudioOpen ? { display: 'none' } : undefined}>
        <Live2DCompanion
          settings={settings}
          mood={companionMood}
          bubbleText={companionBubble}
          paused={videoStudioOpen}
          onHide={() => handleUpdateSettings({ l2dEnabled: false })}
        />
      </div>

      {dictOpen && (
        <div className="jisho-overlay-layer">
          <Suspense fallback={<LazyViewFallback />}>
            <DictionaryView
              settings={settings}
              initialQuery={dictInitialQuery}
              dictReady={Boolean(dictInfo?.loaded)}
              vocabReady={Boolean(vocabDictInfo?.loaded)}
              minedKeys={minedKeys}
              ankiAddedKeys={ankiAddedKeys}
              ankiPendingKeys={ankiPendingKeys}
              onBack={() => {
                setDictOpen(false);
                refreshSrsMeta();
              }}
              onUpdateSettings={handleUpdateSettings}
              onMineCard={handleMineCard}
              onCompanionReact={triggerCompanion}
            />
          </Suspense>
        </div>
      )}

      <AudioControlBar language={settings.language} />

      {ankiToast && (
        <div className={`anki-toast-banner toast-${ankiToast.kind}`} role="status">
          <span>{ankiToast.text}</span>
          <button
            type="button"
            className="anki-toast-close"
            onClick={() => setAnkiToast(null)}
            aria-label="Close"
          >
            ×
          </button>
        </div>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            settings={settings}
            dictInfo={dictInfo}
            vocabDictInfo={vocabDictInfo}
            appVersion={appVersion}
            updateInfo={updateInfo}
            updateChecking={updateChecking}
            updateInstalling={updateInstalling}
            updateProgress={updateProgress}
            onCheckForUpdate={() => handleCheckForUpdate(false)}
            onInstallUpdate={handleInstallUpdate}
            onOpenChangelog={() => setChangelogOpen(true)}
            onUpdateSettings={handleUpdateSettings}
            onImportDictionary={handleImportDictionary}
            onResetDictionary={handleResetDictionary}
            onBackupImported={reloadUserData}
            onClose={() => setSettingsOpen(false)}
          />
        </Suspense>
      )}

      {changelogOpen && (
        <Suspense fallback={null}>
          <ChangelogModal
            language={settings.language}
            appVersion={appVersion}
            updateInfo={updateInfo}
            updateChecking={updateChecking}
            updateInstalling={updateInstalling}
            updateProgress={updateProgress}
            onCheckForUpdate={() => handleCheckForUpdate(false)}
            onInstallUpdate={handleInstallUpdate}
            onClose={() => setChangelogOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default App;
