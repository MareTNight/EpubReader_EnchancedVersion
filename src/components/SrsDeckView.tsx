import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Brain,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Download,
  Edit3,
  EyeOff,
  Flame,
  FolderInput,
  Gamepad2,
  Layers,
  Link2,
  Package,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Send,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Volume2,
} from 'lucide-react';
import type {
  AppSettings,
  AutoReorderMode,
  CompanionMood,
  DueQueueItem,
  JlptLevel,
  RetentionAnalytics,
  SrsCard,
  SrsCardMode,
  SrsDeckSummary,
  SrsRating,
  TrueRetentionBucket,
} from '../types';
import { stopJapaneseAudio, toggleJapaneseAudio } from '../utils/audioPlayer';
import { cleanTextForSpeech, extractFocusedSentence } from '../utils/contextSnippet';
import { SpeakButton } from './SpeakButton';

interface SrsDeckViewProps {
  settings: AppSettings;
  onBack: () => void;
  onSelectActiveDeck: (deckId: string) => void;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
  onOpenSettings?: () => void;
  onOpenMiniGames?: () => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
  onCardsChanged: () => void;
}

const JLPT_LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
const ALL_JLPT: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1', 'other'];
const JLPT_RANK: Record<JlptLevel, number> = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5, other: 6 };

type BrowseFilter =
  | 'all'
  | 'vocab'
  | 'grammar'
  | 'new'
  | 'learning'
  | 'young'
  | 'mature'
  | 'leech'
  | 'suspended'
  | 'long';

type BrowseSort =
  | 'created-desc'
  | 'due-asc'
  | 'stability-desc'
  | 'stability-asc'
  | 'difficulty-desc'
  | 'retrievability-asc'
  | 'lapses-desc'
  | 'reps-desc'
  | 'jlpt-asc'
  | 'sentence-len-desc';

function estimateCardR(card: SrsCard): number | null {
  if (card.schedule.state === 'new' || card.schedule.stability <= 0 || !card.schedule.lastReview) {
    return null;
  }
  const elapsedDays = Math.max(0, (Date.now() - card.schedule.lastReview) / 86_400_000);
  const decay = -0.1542;
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const r = Math.pow(1 + (factor * elapsedDays) / card.schedule.stability, decay);
  return Math.round(Math.max(0, Math.min(1, r)) * 100);
}

function formatRetentionCell(b: TrueRetentionBucket): string {
  if (b.total === 0 || b.rate === null) return '—';
  return `${b.rate.toFixed(1)}% (${b.passed}/${b.total})`;
}

function renderSentenceWithTarget(sentence: string, target: string, cloze: boolean) {
  if (!sentence) return null;
  if (!target) return sentence;
  const idx = sentence.indexOf(target);
  if (idx < 0) {
    return cloze ? `${sentence}  ［　　　］` : sentence;
  }
  return (
    <>
      {sentence.slice(0, idx)}
      {cloze ? (
        <span className="srs-cloze-blank">［　　　］</span>
      ) : (
        <strong className="anki-target-red">{sentence.slice(idx, idx + target.length)}</strong>
      )}
      {sentence.slice(idx + target.length)}
    </>
  );
}

export const SrsDeckView: React.FC<SrsDeckViewProps> = ({
  settings,
  onBack,
  onSelectActiveDeck,
  onUpdateSettings,
  onOpenSettings,
  onOpenMiniGames,
  onCompanionReact,
  onCardsChanged,
}) => {
  const isVi = settings.language === 'vi';
  const passFailMode = Boolean(settings.passFailMode);
  const [subView, setSubView] = useState<'decks' | 'review' | 'browse' | 'analytics'>('decks');
  const [decks, setDecks] = useState<SrsDeckSummary[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    settings.activeDeckId || 'default-immersion'
  );
  const [analytics, setAnalytics] = useState<RetentionAnalytics | null>(null);
  const [cards, setCards] = useState<SrsCard[]>([]);

  // Review session state (STRICTLY NO AUTO-PLAY AUDIO — playback only on explicit user click / R key!)
  const [queue, setQueue] = useState<DueQueueItem[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [expandFullSentence, setExpandFullSentence] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const [cramMode, setCramMode] = useState(false);
  const cardStartRef = useRef<number>(Date.now());

  // Live matched translation for trimmed clauses of legacy long cards
  const [trimmedTrans, setTrimmedTrans] = useState<{
    key: string;
    vi?: string;
    en?: string;
  } | null>(null);
  const trimmedTransCacheRef = useRef<Map<string, { vi?: string; en?: string }>>(new Map());

  // Deck creation & full editing modal
  const [newDeckName, setNewDeckName] = useState('');
  const [editingDeck, setEditingDeck] = useState<SrsDeckSummary | null>(null);
  const [weightsDraft, setWeightsDraft] = useState<string>('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  // Card editing & Advanced Browser selection/sorting
  const [editingCard, setEditingCard] = useState<SrsCard | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(new Set());
  const [bulkMoveDeckId, setBulkMoveDeckId] = useState<string>('');
  const [trimmingBusy, setTrimmingBusy] = useState(false);
  const [ankiSyncing, setAnkiSyncing] = useState(false);

  const handleSyncToExternalAnki = async (cardIds?: string[]) => {
    const cfg = settings.ankiConnect;
    if (!cfg?.enabled || !cfg.deckName || !cfg.modelName) {
      setExportMsg(
        isVi
          ? 'Hãy vào Cài đặt → AnkiConnect để kết nối Anki Desktop và chọn Deck đích trước nhé!'
          : 'Open Settings → AnkiConnect to connect Anki Desktop and pick a target deck first!'
      );
      onOpenSettings?.();
      return;
    }
    setAnkiSyncing(true);
    try {
      const res = await window.desktopApi.ankiSyncCards({
        deckId: selectedDeckId,
        cardIds,
      });
      setExportMsg(
        isVi
          ? `🔗 AnkiConnect (${cfg.deckName}): Đã thêm +${res.added} thẻ mới${
              res.duplicates > 0 ? `, bỏ qua ${res.duplicates} thẻ trùng` : ''
            }${res.failed > 0 ? `, lỗi ${res.failed} (${res.errors[0] || ''})` : ''}!`
          : `🔗 AnkiConnect (${cfg.deckName}): Added +${res.added}${
              res.duplicates > 0 ? `, skipped ${res.duplicates} duplicates` : ''
            }${res.failed > 0 ? `, failed ${res.failed}` : ''}!`
      );
      if (res.added > 0) {
        onCompanionReact(
          'happy',
          isVi
            ? `Đã đồng bộ +${res.added} thẻ thẳng sang Anki Desktop!`
            : `Synced +${res.added} cards straight to Anki Desktop!`
        );
      }
    } catch (err) {
      setExportMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setAnkiSyncing(false);
    }
  };

  // Advanced Browser filters & sort
  const [browseSearch, setBrowseSearch] = useState('');
  const [browseFilter, setBrowseFilter] = useState<BrowseFilter>('all');
  const [browseSort, setBrowseSort] = useState<BrowseSort>('created-desc');

  const refreshData = useCallback(
    async (deckId = selectedDeckId) => {
      const [dList, stats, cList] = await Promise.all([
        window.desktopApi.srsGetDecks(),
        window.desktopApi.srsGetAnalytics(deckId),
        window.desktopApi.srsGetCards(deckId),
      ]);
      setDecks(dList);
      setAnalytics(stats);
      setCards(cList);
      setSelectedCardIds((prev) => {
        const validIds = new Set(cList.map((c) => c.id));
        const next = new Set<string>();
        for (const id of prev) {
          if (validIds.has(id)) next.add(id);
        }
        return next;
      });
      if (dList.length > 0 && !dList.some((d) => d.id === deckId)) {
        setSelectedDeckId(dList[0].id);
      }
    },
    [selectedDeckId]
  );

  useEffect(() => {
    refreshData(selectedDeckId).catch(console.error);
  }, [selectedDeckId, refreshData]);

  // Stop any playing audio when leaving SRS view or switching subviews
  useEffect(() => {
    return () => {
      stopJapaneseAudio();
    };
  }, []);

  const switchSubView = (next: 'decks' | 'review' | 'browse' | 'analytics') => {
    stopJapaneseAudio();
    setMoreMenuOpen(false);
    setSubView(next);
  };

  const startReview = async (deckId: string, cram = false) => {
    stopJapaneseAudio();
    setMoreMenuOpen(false);
    setSelectedDeckId(deckId);
    onSelectActiveDeck(deckId);
    const due = await window.desktopApi.srsGetDueQueue(deckId, cram);
    setQueue(due);
    setCramMode(cram);
    setRevealed(false);
    setExpandFullSentence(false);
    setSessionDoneCount(0);
    cardStartRef.current = Date.now();
    setSubView('review');
  };

  const currentItem = queue[0] ?? null;

  useEffect(() => {
    setExpandFullSentence(false);
    setMoreMenuOpen(false);
    setTrimmedTrans(null);
  }, [currentItem?.card.id]);

  const focusedReviewSentence = useMemo(() => {
    if (!currentItem?.card.sentenceJp) return { text: '', trimmed: false };
    return extractFocusedSentence(currentItem.card.sentenceJp, currentItem.card.expression, 50);
  }, [currentItem?.card.sentenceJp, currentItem?.card.expression]);

  const displayReviewSentence = expandFullSentence
    ? currentItem?.card.sentenceJp || ''
    : focusedReviewSentence.text;

  // Exact speech text synchronized 1:1 with what is visible on screen (never the hidden full paragraph!)
  const reviewSpeechText = useMemo(() => {
    if (!currentItem) return '';
    if (currentItem.card.mode === 'word' || !displayReviewSentence) {
      return cleanTextForSpeech(currentItem.card.expression);
    }
    return cleanTextForSpeech(displayReviewSentence);
  }, [currentItem, displayReviewSentence]);

  // When an older saved card has a long paragraph that was auto-trimmed to a clause,
  // fetch the cached translation for the trimmed clause so the meaning matches the displayed Japanese 1:1.
  useEffect(() => {
    if (
      subView !== 'review' ||
      !revealed ||
      !currentItem ||
      !focusedReviewSentence.trimmed ||
      expandFullSentence
    ) {
      return;
    }
    const cleanClause = cleanTextForSpeech(focusedReviewSentence.text);
    if (!cleanClause) return;
    const cacheKey = `${currentItem.card.id}:${cleanClause}:${settings.translationTargetLang}`;
    const cached = trimmedTransCacheRef.current.get(cacheKey);
    if (cached) {
      setTrimmedTrans({ key: cacheKey, ...cached });
      return;
    }
    let cancelled = false;
    window.desktopApi
      .translateParagraph(cleanClause, settings.translationTargetLang || 'both')
      .then((res) => {
        if (cancelled) return;
        const entry = {
          vi:
            res.translatedVi ||
            (settings.translationTargetLang === 'vi' ? res.translatedText : undefined),
          en:
            res.translatedEn ||
            (settings.translationTargetLang === 'en' ? res.translatedText : undefined),
        };
        trimmedTransCacheRef.current.set(cacheKey, entry);
        setTrimmedTrans({ key: cacheKey, ...entry });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    subView,
    revealed,
    currentItem?.card.id,
    focusedReviewSentence.trimmed,
    focusedReviewSentence.text,
    expandFullSentence,
    settings.translationTargetLang,
  ]);

  const activeClauseKey =
    currentItem && focusedReviewSentence.trimmed && !expandFullSentence
      ? `${currentItem.card.id}:${cleanTextForSpeech(focusedReviewSentence.text)}:${settings.translationTargetLang}`
      : '';

  const shownSentenceVi =
    !expandFullSentence && focusedReviewSentence.trimmed && trimmedTrans?.key === activeClauseKey
      ? trimmedTrans.vi || ''
      : currentItem?.card.sentenceVi || '';

  const shownSentenceEn =
    !expandFullSentence && focusedReviewSentence.trimmed && trimmedTrans?.key === activeClauseKey
      ? trimmedTrans.en || ''
      : currentItem?.card.sentenceEn || '';

  // Live Anki queue breakdown counts (New = blue, Learning/Relearning = red, Review = green)
  const queueBreakdown = useMemo(() => {
    let qNew = 0;
    let qLearn = 0;
    let qRev = 0;
    for (const item of queue) {
      const st = item.card.schedule.state;
      if (st === 'new') qNew++;
      else if (st === 'learning' || st === 'relearning') qLearn++;
      else qRev++;
    }
    return { qNew, qLearn, qRev };
  }, [queue]);

  const handleRate = useCallback(
    async (rating: SrsRating) => {
      if (!currentItem) return;
      stopJapaneseAudio();
      setMoreMenuOpen(false);
      const elapsed = Date.now() - cardStartRef.current;
      await window.desktopApi.srsSubmitReview(currentItem.card.id, rating, elapsed);

      if (rating >= 3) {
        onCompanionReact(
          'happy',
          rating === 4
            ? isVi
              ? 'Nhớ cực nhanh! Easy!'
              : 'Instant recall! Easy!'
            : isVi
              ? 'Tốt lắm! Trí nhớ đang bền vững hơn!'
              : 'Great recall! Stability boosted!'
        );
      } else if (rating === 1) {
        onCompanionReact(
          'encourage',
          isVi ? 'Lặp lại ngay sau 10 phút để khóa trí nhớ nhé!' : 'Lapsed — relearning step queued!'
        );
      }

      setSessionDoneCount((c) => c + 1);
      setCanUndo(true);
      setRevealed(false);
      cardStartRef.current = Date.now();

      if (cramMode) {
        setQueue((prev) => prev.slice(1));
      } else {
        const refreshedQueue = await window.desktopApi.srsGetDueQueue(selectedDeckId, false);
        setQueue(refreshedQueue);
      }
      refreshData(selectedDeckId).catch(() => {});
      onCardsChanged();
    },
    [currentItem, cramMode, selectedDeckId, isVi, onCompanionReact, refreshData, onCardsChanged]
  );

  const handleUndoReview = useCallback(async () => {
    stopJapaneseAudio();
    setMoreMenuOpen(false);
    const restored = await window.desktopApi.srsUndoReview();
    if (!restored) {
      setCanUndo(false);
      return;
    }
    setRevealed(false);
    setSessionDoneCount((c) => Math.max(0, c - 1));
    const refreshedQueue = await window.desktopApi.srsGetDueQueue(selectedDeckId, cramMode);
    setQueue(refreshedQueue);
    await refreshData(selectedDeckId);
    onCardsChanged();
  }, [selectedDeckId, cramMode, refreshData, onCardsChanged]);

  const handleBuryCurrent = useCallback(async () => {
    if (!currentItem) return;
    stopJapaneseAudio();
    setMoreMenuOpen(false);
    await window.desktopApi.srsBuryCard(currentItem.card.id);
    setRevealed(false);
    setQueue((prev) => prev.slice(1));
    await refreshData(selectedDeckId);
    onCardsChanged();
  }, [currentItem, selectedDeckId, refreshData, onCardsChanged]);

  const handleSuspendCurrent = useCallback(async () => {
    if (!currentItem) return;
    stopJapaneseAudio();
    setMoreMenuOpen(false);
    await window.desktopApi.srsUpdateCard(currentItem.card.id, { suspended: true });
    setRevealed(false);
    setQueue((prev) => prev.slice(1));
    await refreshData(selectedDeckId);
    onCardsChanged();
  }, [currentItem, selectedDeckId, refreshData, onCardsChanged]);

  // Keyboard shortcuts during Review (matching real Anki + PassFail 2)
  useEffect(() => {
    if (subView !== 'review' || editingCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndoReview().catch(() => {});
        return;
      }
      if (!currentItem) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (!revealed) setRevealed(true);
        else handleRate(3);
      } else if (revealed && passFailMode && (e.key === '1' || e.key === '2')) {
        e.preventDefault();
        handleRate(e.key === '1' ? 1 : 3);
      } else if (
        revealed &&
        !passFailMode &&
        (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')
      ) {
        e.preventDefault();
        handleRate(Number(e.key) as SrsRating);
      } else if (e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setEditingCard({ ...currentItem.card });
      } else if (e.key.toLowerCase() === 'b' || e.key === '-') {
        e.preventDefault();
        handleBuryCurrent().catch(() => {});
      } else if (e.key === '@') {
        e.preventDefault();
        handleSuspendCurrent().catch(() => {});
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        if (reviewSpeechText) {
          toggleJapaneseAudio(reviewSpeechText, {
            reading: currentItem.card.reading,
            isSingleWord: currentItem.card.mode === 'word' || !displayReviewSentence,
          });
        }
      } else if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        stopJapaneseAudio();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    subView,
    currentItem,
    revealed,
    editingCard,
    passFailMode,
    reviewSpeechText,
    displayReviewSentence,
    handleRate,
    handleUndoReview,
    handleBuryCurrent,
    handleSuspendCurrent,
  ]);

  const handleCreateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckName.trim()) return;
    const created = await window.desktopApi.srsCreateDeck({ name: newDeckName.trim() });
    setNewDeckName('');
    setSelectedDeckId(created.id);
    onSelectActiveDeck(created.id);
    await refreshData(created.id);
  };

  const handleExportAnki = async () => {
    const out = await window.desktopApi.srsExportAnkiDialog(selectedDeckId);
    if (out) {
      setExportMsg(isVi ? `Đã xuất file Anki TSV tại: ${out}` : `Exported Anki TSV to: ${out}`);
    }
  };

  const handleExportApkg = async () => {
    try {
      const out = await window.desktopApi.srsExportApkgDialog(selectedDeckId);
      if (out) {
        setExportMsg(
          isVi
            ? `Đã xuất Deck Anki chuẩn (.apkg) gồm ${out.cardCount} thẻ${
                out.mediaCount > 0 ? ` + ${out.mediaCount} file âm thanh` : ''
              } tại: ${out.filePath} (Nhấp đúp để mở thẳng trong Anki!)`
            : `Exported native Anki Deck (.apkg) with ${out.cardCount} cards${
                out.mediaCount > 0 ? ` + ${out.mediaCount} audio clips` : ''
              } to: ${out.filePath}`
        );
      }
    } catch (err) {
      setExportMsg(
        isVi
          ? `Lỗi xuất .apkg: ${err instanceof Error ? err.message : String(err)}`
          : `APKG export error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleDeleteSingleCard = async (card: SrsCard, fromReview = false) => {
    const ok = window.confirm(
      isVi
        ? `Xóa vĩnh viễn thẻ 「${card.expression}」 và toàn bộ lịch sử ôn tập của thẻ này? (Không thể hoàn tác)`
        : `Permanently delete card "${card.expression}" and all its review history? (Cannot be undone)`
    );
    if (!ok) return;
    stopJapaneseAudio();
    await window.desktopApi.srsDeleteCard(card.id);
    if (fromReview) {
      setRevealed(false);
      setQueue((prev) => prev.filter((q) => q.card.id !== card.id));
    }
    await refreshData(selectedDeckId);
    onCardsChanged();
  };

  const handleBulkDeleteSelected = async () => {
    const ids = Array.from(selectedCardIds);
    if (ids.length === 0) return;
    const ok = window.confirm(
      isVi
        ? `Bạn có chắc chắn muốn XÓA VĨNH VIỄN ${ids.length} thẻ đã chọn (bao gồm lịch sử FSRS)? Hành động này không thể hoàn tác.`
        : `Permanently delete ${ids.length} selected cards (including FSRS logs)? This cannot be undone.`
    );
    if (!ok) return;
    await window.desktopApi.srsDeleteCards(ids);
    setSelectedCardIds(new Set());
    await refreshData(selectedDeckId);
    onCardsChanged();
  };

  const handleBulkMoveSelected = async () => {
    const ids = Array.from(selectedCardIds);
    if (ids.length === 0 || !bulkMoveDeckId || bulkMoveDeckId === selectedDeckId) return;
    await window.desktopApi.srsMoveCards(ids, bulkMoveDeckId);
    setSelectedCardIds(new Set());
    setBulkMoveDeckId('');
    await refreshData(selectedDeckId);
    onCardsChanged();
  };

  const handleBulkSuspend = async (suspended: boolean) => {
    const ids = Array.from(selectedCardIds);
    if (ids.length === 0) return;
    await window.desktopApi.srsSetSuspendedBulk(ids, suspended);
    setSelectedCardIds(new Set());
    await refreshData(selectedDeckId);
    onCardsChanged();
  };

  const handleTrimLongCards = async (onlySelected = false) => {
    const pool = onlySelected
      ? cards.filter((c) => selectedCardIds.has(c.id))
      : cards;
    const targets = pool.filter((c) => c.sentenceJp && c.sentenceJp.length > 50);
    if (targets.length === 0) {
      setExportMsg(
        isVi
          ? 'Không có thẻ nào có câu dài trên 50 ký tự cần rút gọn!'
          : 'No cards with sentences longer than 50 characters found.'
      );
      return;
    }
    setTrimmingBusy(true);
    let fixed = 0;
    try {
      for (const c of targets) {
        const focused = extractFocusedSentence(c.sentenceJp, c.expression, 50);
        if (!focused.trimmed) continue;
        const cleanClause = cleanTextForSpeech(focused.text);
        let nextVi = c.sentenceVi || '';
        let nextEn = c.sentenceEn || '';
        try {
          const tr = await window.desktopApi.translateParagraph(cleanClause, 'both');
          if (tr.translatedVi) nextVi = tr.translatedVi;
          if (tr.translatedEn) nextEn = tr.translatedEn;
        } catch {
          // offline fallback: keep existing translations if network unavailable
        }
        await window.desktopApi.srsUpdateCard(c.id, {
          sentenceJp: focused.text,
          sentenceVi: nextVi,
          sentenceEn: nextEn,
        });
        fixed++;
      }
      await refreshData(selectedDeckId);
      onCardsChanged();
      setExportMsg(
        isVi
          ? `Đã rút gọn & đồng bộ bản dịch chuẩn cho ${fixed} thẻ câu dài!`
          : `Trimmed & re-synced translations for ${fixed} long-sentence cards!`
      );
    } finally {
      setTrimmingBusy(false);
    }
  };

  // Advanced Browser: multi-filter + sortable FSRS telemetry
  const filteredBrowseCards = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    const list = cards.filter((c) => {
      if (browseFilter === 'vocab' && c.kind !== 'vocab') return false;
      if (browseFilter === 'grammar' && c.kind !== 'grammar') return false;
      if (browseFilter === 'new' && c.schedule.state !== 'new') return false;
      if (
        browseFilter === 'learning' &&
        c.schedule.state !== 'learning' &&
        c.schedule.state !== 'relearning'
      ) {
        return false;
      }
      if (
        browseFilter === 'young' &&
        !(c.schedule.state === 'review' && c.schedule.scheduledDays < 21)
      ) {
        return false;
      }
      if (
        browseFilter === 'mature' &&
        !(c.schedule.state === 'review' && c.schedule.scheduledDays >= 21)
      ) {
        return false;
      }
      if (browseFilter === 'leech' && !c.schedule.isLeech) return false;
      if (browseFilter === 'suspended' && !c.schedule.suspended) return false;
      if (browseFilter === 'long' && (!c.sentenceJp || c.sentenceJp.length <= 50)) return false;
      if (q) {
        return (
          c.expression.toLowerCase().includes(q) ||
          c.reading.toLowerCase().includes(q) ||
          c.meaning.toLowerCase().includes(q) ||
          c.sentenceJp.toLowerCase().includes(q) ||
          (c.sentenceVi || '').toLowerCase().includes(q) ||
          (c.sentenceEn || '').toLowerCase().includes(q) ||
          (c.bookTitle || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (browseSort) {
        case 'due-asc':
          return a.schedule.due - b.schedule.due;
        case 'stability-desc':
          return b.schedule.stability - a.schedule.stability;
        case 'stability-asc':
          return a.schedule.stability - b.schedule.stability;
        case 'difficulty-desc':
          return b.schedule.difficulty - a.schedule.difficulty;
        case 'retrievability-asc':
          return (estimateCardR(a) ?? 101) - (estimateCardR(b) ?? 101);
        case 'lapses-desc':
          return b.schedule.lapses - a.schedule.lapses;
        case 'reps-desc':
          return b.schedule.reps - a.schedule.reps;
        case 'jlpt-asc':
          return (JLPT_RANK[a.jlpt] || 6) - (JLPT_RANK[b.jlpt] || 6);
        case 'sentence-len-desc':
          return (b.sentenceJp?.length || 0) - (a.sentenceJp?.length || 0);
        case 'created-desc':
        default:
          return b.createdAt - a.createdAt;
      }
    });
  }, [cards, browseSearch, browseFilter, browseSort]);

  const longCardCount = useMemo(
    () => cards.filter((c) => c.sentenceJp && c.sentenceJp.length > 50).length,
    [cards]
  );

  const allFilteredSelected =
    filteredBrowseCards.length > 0 &&
    filteredBrowseCards.every((c) => selectedCardIds.has(c.id));

  const toggleSelectCard = (id: string) => {
    setSelectedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedCardIds((prev) => {
        const next = new Set(prev);
        for (const c of filteredBrowseCards) next.delete(c.id);
        return next;
      });
    } else {
      setSelectedCardIds((prev) => {
        const next = new Set(prev);
        for (const c of filteredBrowseCards) next.add(c.id);
        return next;
      });
    }
  };

  const activeDeck = decks.find((d) => d.id === selectedDeckId) || decks[0];
  const autoReorderLabel = (mode?: AutoReorderMode) => {
    switch (mode) {
      case 'jlpt-asc':
        return 'AutoReorder: JLPT N5→N1';
      case 'shortest-sentence':
        return isVi ? 'AutoReorder: Câu ngắn i+1' : 'AutoReorder: Shortest i+1';
      case 'common-first':
        return isVi ? 'AutoReorder: Phổ biến trước' : 'AutoReorder: Common First';
      default:
        return null;
    }
  };

  return (
    <div className={`srs-shell ${subView === 'review' ? 'srs-shell-review' : ''}`}>
      <header className="srs-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              stopJapaneseAudio();
              onBack();
            }}
          >
            <ArrowLeft size={16} />
            <span>{isVi ? 'Quay lại' : 'Back'}</span>
          </button>
          <div className="srs-brand-title">
            <Brain size={18} />
            <span>FSRS-6 Immersion SRS Deck</span>
          </div>
        </div>

        <nav className="srs-nav-tabs">
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${subView === 'decks' ? 'active' : ''}`}
            onClick={() => switchSubView('decks')}
          >
            <Layers size={15} />
            <span>{isVi ? 'Bộ thẻ (Decks)' : 'Decks'}</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${subView === 'review' ? 'active' : ''}`}
            onClick={() => startReview(selectedDeckId, false)}
          >
            <Play size={15} />
            <span>{isVi ? 'Ôn tập ngay' : 'Review'}</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${subView === 'browse' ? 'active' : ''}`}
            onClick={() => switchSubView('browse')}
          >
            <Search size={15} />
            <span>{isVi ? `Advanced Browser (${cards.length})` : `Browser (${cards.length})`}</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${subView === 'analytics' ? 'active' : ''}`}
            onClick={() => switchSubView('analytics')}
          >
            <BarChart3 size={15} />
            <span>True Retention</span>
          </button>
        </nav>

        <div className="topbar-right">
          {onOpenMiniGames && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenMiniGames}
              title={isVi ? 'Chơi 4 Mini-Game tiếng Nhật từ Deck & JLPT' : 'Play 4 Japanese Immersion Mini-Games'}
            >
              <Gamepad2 size={14} />
              <span>Mini-Games</span>
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${settings.ankiConnect?.enabled ? 'btn-primary' : 'btn-secondary'}`}
            disabled={ankiSyncing}
            onClick={() => handleSyncToExternalAnki()}
            title={
              isVi
                ? 'Đẩy toàn bộ thẻ Deck này sang Anki Desktop qua AnkiConnect (127.0.0.1:8765)'
                : 'Push all cards in this deck straight to external Anki via AnkiConnect'
            }
          >
            <Link2 size={14} />
            <span>
              {ankiSyncing
                ? isVi
                  ? 'Đang đẩy Anki...'
                  : 'Syncing...'
                : settings.ankiConnect?.enabled
                  ? isVi
                    ? 'Đẩy sang Anki'
                    : 'Push to Anki'
                  : 'AnkiConnect'}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleExportApkg}
            title={
              isVi
                ? 'Xuất file .apkg chuẩn Anki Desktop/AnkiDroid kèm mẫu thẻ tối ưu nhớ lâu + Pitch Accent + Audio'
                : 'Export native .apkg Anki package with retention-optimized templates, pitch accent & audio'
            }
          >
            <Package size={14} />
            <span>.apkg</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleExportAnki}>
            <Download size={14} />
            <span>TSV</span>
          </button>
        </div>
      </header>

      {exportMsg && (
        <div className="srs-banner-msg">
          <span>{exportMsg}</span>
          <button type="button" className="icon-btn" onClick={() => setExportMsg(null)}>
            ×
          </button>
        </div>
      )}

      <main className={`srs-main ${subView === 'review' ? 'srs-main-anki-review' : ''}`}>
        {/* ======================== DECKS VIEW ======================== */}
        {subView === 'decks' && (
          <div className="srs-container">
            {analytics && (
              <div className="srs-hero-stats">
                <div className="srs-stat-card">
                  <div className="srs-stat-label">{isVi ? 'Chuỗi ngày học' : 'Study Streak'}</div>
                  <div className="srs-stat-value accent-amber">
                    <Flame size={20} /> {analytics.streakDays} {isVi ? 'ngày' : 'days'}
                  </div>
                </div>
                <div className="srs-stat-card">
                  <div className="srs-stat-label">
                    {isVi ? 'True Retention (30 ngày)' : 'True Retention (30d)'}
                  </div>
                  <div className="srs-stat-value accent-green">{analytics.trueRetention30d}%</div>
                </div>
                <div className="srs-stat-card">
                  <div className="srs-stat-label">
                    {isVi ? 'Độ nhớ trung bình (R)' : 'Avg Retrievability (R)'}
                  </div>
                  <div className="srs-stat-value accent-teal">{analytics.avgRetrievability}%</div>
                </div>
                <div className="srs-stat-card">
                  <div className="srs-stat-label">{isVi ? 'Đã ôn hôm nay' : 'Reviewed Today'}</div>
                  <div className="srs-stat-value">{analytics.reviewedToday}</div>
                </div>
              </div>
            )}

            {/* Quick Anki Add-on Strip */}
            <div className="anki-addons-strip">
              <div className="anki-addons-title">
                <Sparkles size={14} />
                <span>{isVi ? 'Anki Add-ons tích hợp sẵn:' : 'Built-in Anki Add-ons:'}</span>
              </div>
              <div className="anki-addons-pills">
                <span className="addon-chip active">✓ True Retention</span>
                <span className="addon-chip active">✓ Advanced Browser</span>
                <span className="addon-chip active">✓ AutoReorder</span>
                <span className="addon-chip active">✓ Local Audio Cache</span>
                <button
                  type="button"
                  className={`addon-chip clickable ${passFailMode ? 'active' : ''}`}
                  onClick={() => onUpdateSettings?.({ passFailMode: !passFailMode })}
                  title={
                    isVi
                      ? 'Bật/Tắt chế độ PassFail 2 (chỉ còn 2 nút Fail / Pass như Add-on Anki)'
                      : 'Toggle PassFail 2 (2 buttons: Fail / Pass)'
                  }
                >
                  {passFailMode ? '✓' : '○'} PassFail 2 ({passFailMode ? 'ON' : 'OFF'})
                </button>
              </div>
            </div>

            <div className="srs-deck-list">
              {decks.map((d) => {
                const dueTotal = d.newCount + d.learningCount + d.dueReviewCount;
                const isDefault = d.id === selectedDeckId;
                const reorderTag = autoReorderLabel(d.params.autoReorderMode);
                return (
                  <div
                    key={d.id}
                    className={`srs-deck-card ${isDefault ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedDeckId(d.id);
                      onSelectActiveDeck(d.id);
                    }}
                  >
                    <div className="srs-deck-head">
                      <div>
                        <h3>
                          {d.name}
                          {isDefault && (
                            <span className="active-deck-tag">
                              {isVi ? 'Deck Mining mặc định' : 'Active Mining Deck'}
                            </span>
                          )}
                          {reorderTag && <span className="fsrs-pill">{reorderTag}</span>}
                        </h3>
                        {d.description && <p className="deck-desc-line">{d.description}</p>}
                        <p className="muted-note">
                          FSRS-6 • Target Retention:{' '}
                          <strong>{Math.round(d.params.desiredRetention * 100)}%</strong> •{' '}
                          {isVi ? 'Tổng' : 'Total'}: <strong>{d.totalCards}</strong> •{' '}
                          {isVi ? 'Thuộc sâu (Mature)' : 'Mature'}: <strong>{d.matureCount}</strong>
                          {d.leechCount > 0 && (
                            <span className="leech-inline"> • ⚠ {d.leechCount} Leeches</span>
                          )}
                        </p>
                      </div>

                      <div className="srs-deck-counts">
                        <span className="due-pill due-new" title="New">
                          {d.newCount} {isVi ? 'Mới' : 'New'}
                        </span>
                        <span className="due-pill due-learn" title="Learning">
                          {d.learningCount} {isVi ? 'Đang học' : 'Learn'}
                        </span>
                        <span className="due-pill due-rev" title="Due Review">
                          {d.dueReviewCount} {isVi ? 'Cần ôn' : 'Due'}
                        </span>
                      </div>
                    </div>

                    <div className="srs-deck-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          startReview(d.id, false);
                        }}
                        disabled={dueTotal === 0}
                      >
                        <Play size={14} />
                        <span>
                          {dueTotal > 0
                            ? isVi
                              ? `Ôn ngay (${dueTotal})`
                              : `Study Now (${dueTotal})`
                            : isVi
                              ? 'Đã xong hôm nay!'
                              : 'All Caught Up!'}
                        </span>
                      </button>

                      {d.totalCards > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            startReview(d.id, true);
                          }}
                        >
                          <Sparkles size={14} />
                          <span>{isVi ? 'Ôn luyện thêm (Cram)' : 'Custom Cram'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingDeck({ ...d, params: { ...d.params } });
                        }}
                      >
                        <Sliders size={14} />
                        <span>{isVi ? 'Cài đặt Deck & FSRS-6' : 'Deck Options & FSRS-6'}</span>
                      </button>

                      {decks.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title={isVi ? 'Xóa vĩnh viễn Deck' : 'Delete Deck'}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (
                              window.confirm(
                                isVi
                                  ? `Xóa vĩnh viễn Deck "${d.name}" và toàn bộ ${d.totalCards} thẻ bên trong?`
                                  : `Delete deck "${d.name}" and all ${d.totalCards} cards inside?`
                              )
                            ) {
                              window.desktopApi.srsDeleteDeck(d.id).then(() => {
                                refreshData();
                                onCardsChanged();
                              });
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <form className="srs-create-deck-form" onSubmit={handleCreateDeck}>
              <input
                type="text"
                placeholder={
                  isVi
                    ? 'Tạo Deck mới (vd: Light Novel N2, Grammar JLPT N3...)'
                    : 'Create a new deck (e.g., Light Novel N2, JLPT N3 Grammar...)'
                }
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!newDeckName.trim()}>
                <Plus size={15} />
                <span>{isVi ? 'Tạo Deck' : 'Create Deck'}</span>
              </button>
            </form>
          </div>
        )}

        {/* ======================== AUTHENTIC ANKI REVIEW SESSION VIEW ======================== */}
        {subView === 'review' && (
          <div className="anki-review-layout">
            {!currentItem ? (
              <div className="anki-review-scroll">
                <div className="srs-done-box">
                  <CheckCircle2 size={44} className="accent-green" />
                  <h2>{isVi ? 'Hoàn thành phiên ôn tập!' : 'Congratulations! Finished for now.'}</h2>
                  <p className="muted-note">
                    {isVi
                      ? `Bạn đã hoàn thành ${sessionDoneCount} thẻ trong phiên này. FSRS-6 đã tính tối ưu lịch ôn lại cho từng thẻ.`
                      : `You completed ${sessionDoneCount} cards this session. FSRS-6 has scheduled optimal next intervals.`}
                  </p>
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => switchSubView('decks')}
                    >
                      {isVi ? 'Về danh sách Deck' : 'Back to Decks'}
                    </button>
                    {cards.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startReview(selectedDeckId, true)}
                      >
                        <Sparkles size={15} />
                        <span>{isVi ? 'Ôn luyện thêm (Cram Mode)' : 'Practice More (Cram)'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="anki-review-scroll" onClick={() => setMoreMenuOpen(false)}>
                  {/* Minimal unobtrusive FSRS metadata header */}
                  <div className="anki-top-strip">
                    <span className="anki-deck-crumb">{activeDeck?.name}</span>
                    <div className="srs-fsrs-pills">
                      <span className={`jlpt-badge jlpt-${currentItem.card.jlpt.toLowerCase()}`}>
                        {currentItem.card.jlpt === 'other' ? 'Other' : currentItem.card.jlpt}
                      </span>
                      <span className="fsrs-pill">
                        {currentItem.card.kind.toUpperCase()} • {currentItem.card.mode}
                      </span>
                      {currentItem.card.schedule.stability > 0 && (
                        <span className="fsrs-pill" title="FSRS-6 Memory Stability & Retrievability">
                          S={currentItem.card.schedule.stability.toFixed(1)}d • R=
                          {currentItem.retrievability}%
                        </span>
                      )}
                      {currentItem.card.schedule.isLeech && (
                        <span className="leech-pill">
                          <AlertTriangle size={12} /> Leech ({currentItem.card.schedule.lapses})
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Authentic Centered Anki Card Surface */}
                  <div className="anki-card-surface">
                    <div className="anki-card-front">
                      {currentItem.card.mode === 'cloze' && displayReviewSentence ? (
                        <>
                          <div className="anki-front-sentence">
                            {renderSentenceWithTarget(
                              displayReviewSentence,
                              currentItem.card.expression,
                              !revealed
                            )}
                          </div>
                          {!revealed && currentItem.card.meaning && (
                            <div className="anki-front-hint">Hint: {currentItem.card.meaning}</div>
                          )}
                        </>
                      ) : currentItem.card.mode === 'sentence' && displayReviewSentence ? (
                        <>
                          <div className="anki-front-expression">{currentItem.card.expression}</div>
                          <div className="anki-front-sentence">
                            {renderSentenceWithTarget(
                              displayReviewSentence,
                              currentItem.card.expression,
                              false
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="anki-front-expression">{currentItem.card.expression}</div>
                      )}

                      <div className="anki-front-tools">
                        <SpeakButton
                          text={reviewSpeechText}
                          reading={currentItem.card.reading}
                          isSingleWord={
                            currentItem.card.mode === 'word' || !displayReviewSentence
                          }
                          size={14}
                          className="anki-tool-pill"
                          label={isVi ? 'Nghe (R)' : 'Audio (R)'}
                          stopLabel={isVi ? 'Dừng (R)' : 'Stop (R)'}
                        />
                        {focusedReviewSentence.trimmed && (
                          <button
                            type="button"
                            className="anki-tool-pill"
                            onClick={() => setExpandFullSentence((v) => !v)}
                          >
                            {expandFullSentence
                              ? isVi
                                ? 'Thu gọn câu'
                                : 'Compact clause'
                              : isVi
                                ? 'Xem cả đoạn'
                                : 'Full context'}
                          </button>
                        )}
                        {currentItem.card.bookTitle && (
                          <span className="anki-book-tag">📖 {currentItem.card.bookTitle}</span>
                        )}
                      </div>
                    </div>

                    {revealed && (
                      <div className="anki-card-back">
                        <hr className="anki-divider" />

                        <div className="anki-back-head">
                          <span className="anki-back-expr">{currentItem.card.expression}</span>
                          {currentItem.card.reading && (
                            <span className="anki-back-reading">
                              【{currentItem.card.reading}】
                            </span>
                          )}
                          {currentItem.card.pitch.length > 0 && (
                            <span className="pitch-pill">
                              Pitch [{currentItem.card.pitch.join(', ')}]
                            </span>
                          )}
                          <SpeakButton
                            text={cleanTextForSpeech(currentItem.card.expression)}
                            reading={currentItem.card.reading}
                            isSingleWord
                            size={13}
                          />
                        </div>

                        <div className="anki-back-meaning">{currentItem.card.meaning}</div>

                        {displayReviewSentence && (
                          <div className="anki-back-sentence-box">
                            <div className="anki-back-jp">
                              {renderSentenceWithTarget(
                                displayReviewSentence,
                                currentItem.card.expression,
                                false
                              )}
                              <SpeakButton
                                text={cleanTextForSpeech(displayReviewSentence)}
                                size={12}
                                style={{ marginLeft: 8 }}
                              />
                            </div>
                            {shownSentenceVi && (
                              <div className="anki-back-vi">🇻🇳 {shownSentenceVi}</div>
                            )}
                            {shownSentenceEn && (
                              <div className="anki-back-en">🇬🇧 {shownSentenceEn}</div>
                            )}
                          </div>
                        )}

                        {currentItem.card.notes && (
                          <div className="srs-notes-box">📝 {currentItem.card.notes}</div>
                        )}

                        {currentItem.card.extraExamples.length > 0 && (
                          <div className="srs-extra-examples">
                            <div className="popup-sub-heading">
                              {isVi ? 'Câu ví dụ bổ sung (Tatoeba)' : 'Additional Real Examples'}
                            </div>
                            {currentItem.card.extraExamples.slice(0, 2).map((ex, i) => (
                              <div key={i} className="popup-example-item">
                                <div className="popup-example-jp">
                                  {ex.jp}
                                  <SpeakButton
                                    text={cleanTextForSpeech(ex.jp)}
                                    size={11}
                                    style={{ marginLeft: 6 }}
                                  />
                                </div>
                                {ex.en && <div className="popup-example-en">{ex.en}</div>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Authentic Anki Pinned Bottom Action Bar: Edit | Counters + Show Answer / Ratings | More ▼ */}
                <footer className="anki-bottom-bar">
                  <div className="anki-bottom-left">
                    <button
                      type="button"
                      className="anki-pill-btn"
                      onClick={() => setEditingCard({ ...currentItem.card })}
                      title={isVi ? 'Chỉnh sửa thẻ (E)' : 'Edit Card (E)'}
                    >
                      {isVi ? 'Chỉnh sửa' : 'Edit'}
                    </button>
                  </div>

                  <div className="anki-bottom-center">
                    <div
                      className="anki-queue-counters"
                      title={
                        isVi
                          ? 'Mới (Xanh dương) + Đang học (Đỏ) + Cần ôn (Xanh lá)'
                          : 'New (Blue) + Learning (Red) + Review (Green)'
                      }
                    >
                      <span
                        className={`anki-q-new ${
                          currentItem.card.schedule.state === 'new' ? 'active' : ''
                        }`}
                      >
                        {queueBreakdown.qNew}
                      </span>
                      <span className="anki-q-sep">+</span>
                      <span
                        className={`anki-q-learn ${
                          currentItem.card.schedule.state === 'learning' ||
                          currentItem.card.schedule.state === 'relearning'
                            ? 'active'
                            : ''
                        }`}
                      >
                        {queueBreakdown.qLearn}
                      </span>
                      <span className="anki-q-sep">+</span>
                      <span
                        className={`anki-q-rev ${
                          currentItem.card.schedule.state === 'review' ? 'active' : ''
                        }`}
                      >
                        {queueBreakdown.qRev}
                      </span>
                    </div>

                    {!revealed ? (
                      <button
                        type="button"
                        className="anki-show-answer-btn"
                        onClick={() => setRevealed(true)}
                      >
                        {isVi ? 'Show Answer' : 'Show Answer'}
                      </button>
                    ) : passFailMode ? (
                      <div className="anki-rating-row anki-rating-passfail">
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-again"
                          onClick={() => handleRate(1)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[1]}</span>
                          <span className="anki-rate-label">
                            {isVi ? 'Fail (1)' : 'Fail'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-good"
                          onClick={() => handleRate(3)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[3]}</span>
                          <span className="anki-rate-label">
                            {isVi ? 'Pass (Space)' : 'Pass'}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="anki-rating-row">
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-again"
                          onClick={() => handleRate(1)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[1]}</span>
                          <span className="anki-rate-label">Again</span>
                        </button>
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-hard"
                          onClick={() => handleRate(2)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[2]}</span>
                          <span className="anki-rate-label">Hard</span>
                        </button>
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-good"
                          onClick={() => handleRate(3)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[3]}</span>
                          <span className="anki-rate-label">Good</span>
                        </button>
                        <button
                          type="button"
                          className="anki-rate-btn anki-rate-easy"
                          onClick={() => handleRate(4)}
                        >
                          <span className="anki-rate-int">{currentItem.previews[4]}</span>
                          <span className="anki-rate-label">Easy</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="anki-bottom-right">
                    <div className="anki-more-wrap">
                      <button
                        type="button"
                        className="anki-pill-btn"
                        onClick={() => setMoreMenuOpen((v) => !v)}
                      >
                        <span>More</span>
                        <ChevronDown size={13} />
                      </button>

                      {moreMenuOpen && (
                        <div className="anki-more-menu" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              if (reviewSpeechText) {
                                toggleJapaneseAudio(reviewSpeechText, {
                                  reading: currentItem.card.reading,
                                  isSingleWord:
                                    currentItem.card.mode === 'word' || !displayReviewSentence,
                                });
                              }
                            }}
                          >
                            <Volume2 size={14} />
                            <span>{isVi ? 'Phát âm câu (R)' : 'Replay Audio (R)'}</span>
                          </button>

                          {canUndo && (
                            <button type="button" onClick={handleUndoReview}>
                              <Undo2 size={14} />
                              <span>{isVi ? 'Hoàn tác (Ctrl+Z)' : 'Undo Review (Ctrl+Z)'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              onUpdateSettings?.({ passFailMode: !passFailMode });
                              setMoreMenuOpen(false);
                            }}
                          >
                            <Sliders size={14} />
                            <span>
                              {isVi
                                ? passFailMode
                                  ? 'Chế độ Đạt/Trượt: BẬT (2 nút)'
                                  : 'Chế độ Đạt/Trượt: TẮT (4 nút)'
                                : passFailMode
                                  ? 'Pass/Fail Mode: ON (2 buttons)'
                                  : 'Pass/Fail Mode: OFF (4 buttons)'}
                            </span>
                          </button>

                          <button type="button" onClick={handleBuryCurrent}>
                            <EyeOff size={14} />
                            <span>{isVi ? 'Ẩn đến ngày mai (-)' : 'Bury Card (-)'}</span>
                          </button>

                          <button type="button" onClick={handleSuspendCurrent}>
                            <PauseCircle size={14} />
                            <span>{isVi ? 'Tạm đình chỉ (@)' : 'Suspend Card (@)'}</span>
                          </button>

                          <hr />

                          <button
                            type="button"
                            className="danger-item"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              handleDeleteSingleCard(currentItem.card, true);
                            }}
                          >
                            <Trash2 size={14} />
                            <span>{isVi ? 'Xóa vĩnh viễn thẻ' : 'Delete Card Permanently'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </footer>
              </>
            )}
          </div>
        )}

        {/* ======================== ADVANCED CARD BROWSER VIEW ======================== */}
        {subView === 'browse' && (
          <div className="srs-container">
            <div className="srs-browse-toolbar">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={toggleSelectAllFiltered}
                disabled={filteredBrowseCards.length === 0}
              >
                {allFilteredSelected ? <CheckSquare size={15} /> : <Square size={15} />}
                <span>
                  {allFilteredSelected
                    ? isVi
                      ? 'Bỏ chọn tất cả'
                      : 'Deselect All'
                    : isVi
                      ? `Chọn (${filteredBrowseCards.length})`
                      : `Select (${filteredBrowseCards.length})`}
                </span>
              </button>

              <div className="sidebar-search" style={{ flex: 1 }}>
                <Search size={14} />
                <input
                  type="text"
                  placeholder={
                    isVi ? 'Tìm theo từ, nghĩa, câu JP/VI/EN, tên sách...' : 'Search cards, book...'
                  }
                  value={browseSearch}
                  onChange={(e) => setBrowseSearch(e.target.value)}
                />
              </div>

              <select
                className="select-input"
                value={selectedDeckId}
                onChange={(e) => {
                  setSelectedDeckId(e.target.value);
                  setSelectedCardIds(new Set());
                }}
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.totalCards})
                  </option>
                ))}
              </select>

              <select
                className="select-input"
                value={browseFilter}
                onChange={(e) => setBrowseFilter(e.target.value as BrowseFilter)}
              >
                <option value="all">{isVi ? 'Tất cả thẻ' : 'All Cards'}</option>
                <option value="vocab">{isVi ? 'Từ vựng' : 'Vocab'}</option>
                <option value="grammar">{isVi ? 'Ngữ pháp' : 'Grammar'}</option>
                <option value="new">{isVi ? 'Thẻ mới' : 'New'}</option>
                <option value="learning">{isVi ? 'Đang học' : 'Learning'}</option>
                <option value="young">{isVi ? 'Thẻ trẻ (<21 ngày)' : 'Young (<21d)'}</option>
                <option value="mature">{isVi ? 'Thuộc sâu (≥21 ngày)' : 'Mature (≥21d)'}</option>
                <option value="leech">{isVi ? 'Thẻ khó nhớ ⚠' : 'Leeches ⚠'}</option>
                <option value="suspended">{isVi ? 'Đã tạm ẩn' : 'Suspended'}</option>
                <option value="long">
                  {isVi ? `Câu dài >50 ký tự (${longCardCount})` : `Long >50 chars (${longCardCount})`}
                </option>
              </select>

              <div className="adv-sort-wrap">
                <ArrowUpDown size={13} />
                <select
                  className="select-input"
                  value={browseSort}
                  onChange={(e) => setBrowseSort(e.target.value as BrowseSort)}
                  title="Advanced Browser Sort"
                >
                  <option value="created-desc">{isVi ? 'Mới thêm nhất' : 'Newest First'}</option>
                  <option value="due-asc">{isVi ? 'Đến hạn sớm nhất (Due)' : 'Due Soonest'}</option>
                  <option value="retrievability-asc">
                    {isVi ? 'Dễ quên nhất (R% ↑)' : 'Lowest R% First'}
                  </option>
                  <option value="stability-desc">
                    {isVi ? 'Độ bền cao nhất (S ↓)' : 'Highest Stability (S)'}
                  </option>
                  <option value="stability-asc">
                    {isVi ? 'Độ bền thấp nhất (S ↑)' : 'Lowest Stability (S)'}
                  </option>
                  <option value="difficulty-desc">
                    {isVi ? 'Độ khó cao nhất (D ↓)' : 'Highest Difficulty (D)'}
                  </option>
                  <option value="lapses-desc">
                    {isVi ? 'Hay quên nhất (Lapses ↓)' : 'Most Lapses'}
                  </option>
                  <option value="reps-desc">{isVi ? 'Ôn nhiều nhất (Reps ↓)' : 'Most Reps'}</option>
                  <option value="jlpt-asc">JLPT N5 → N1</option>
                  <option value="sentence-len-desc">
                    {isVi ? 'Câu dài nhất trước' : 'Longest Sentence First'}
                  </option>
                </select>
              </div>

              {longCardCount > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={trimmingBusy}
                  onClick={() => handleTrimLongCards(false)}
                  title={
                    isVi
                      ? 'Rút gọn tất cả thẻ câu dài (>50 ký tự) về 1 mệnh đề ngắn gọn & đồng bộ lại bản dịch'
                      : 'Trim all cards with >50-char sentences into concise clauses & sync translations'
                  }
                >
                  <Scissors size={14} />
                  <span>
                    {trimmingBusy
                      ? isVi
                        ? 'Đang rút gọn...'
                        : 'Trimming...'
                      : isVi
                        ? `Rút gọn ${longCardCount} thẻ dài`
                        : `Trim ${longCardCount} long`}
                  </span>
                </button>
              )}
            </div>

            {/* Bulk Selection Action Bar */}
            {selectedCardIds.size > 0 && (
              <div className="srs-bulk-bar">
                <div className="bulk-count-label">
                  {isVi
                    ? `Đã chọn ${selectedCardIds.size} thẻ`
                    : `${selectedCardIds.size} cards selected`}
                </div>
                <div className="bulk-actions">
                  {decks.length > 1 && (
                    <div className="bulk-move-group">
                      <select
                        className="mini-select"
                        value={bulkMoveDeckId}
                        onChange={(e) => setBulkMoveDeckId(e.target.value)}
                      >
                        <option value="">{isVi ? 'Chuyển tới Deck...' : 'Move to deck...'}</option>
                        {decks
                          .filter((d) => d.id !== selectedDeckId)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!bulkMoveDeckId}
                        onClick={handleBulkMoveSelected}
                      >
                        <FolderInput size={14} />
                        <span>{isVi ? 'Chuyển' : 'Move'}</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={ankiSyncing}
                    onClick={() => handleSyncToExternalAnki(Array.from(selectedCardIds))}
                  >
                    <Send size={14} />
                    <span>
                      {isVi
                        ? `Đẩy sang Anki (${selectedCardIds.size})`
                        : `Push to Anki (${selectedCardIds.size})`}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={trimmingBusy}
                    onClick={() => handleTrimLongCards(true)}
                  >
                    <Scissors size={14} />
                    <span>{isVi ? 'Rút gọn câu' : 'Trim Sentences'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleBulkSuspend(true)}
                  >
                    <PauseCircle size={14} />
                    <span>{isVi ? 'Tạm ẩn' : 'Suspend'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleBulkSuspend(false)}
                  >
                    <Play size={14} />
                    <span>{isVi ? 'Bỏ ẩn' : 'Unsuspend'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleBulkDeleteSelected}
                  >
                    <Trash2 size={14} />
                    <span>
                      {isVi
                        ? `Xóa vĩnh viễn (${selectedCardIds.size})`
                        : `Delete Permanently (${selectedCardIds.size})`}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setSelectedCardIds(new Set())}
                  >
                    {isVi ? 'Bỏ chọn' : 'Clear'}
                  </button>
                </div>
              </div>
            )}

            <div className="srs-browse-list">
              {filteredBrowseCards.length === 0 ? (
                <div className="sidebar-empty">
                  {isVi
                    ? 'Chưa có thẻ nào khớp bộ lọc. Hãy bấm nút "+ Deck" khi đọc EPUB!'
                    : 'No cards match this filter. Click "+ Deck" while reading EPUBs!'}
                </div>
              ) : (
                filteredBrowseCards.map((c) => {
                  const checked = selectedCardIds.has(c.id);
                  const rPct = estimateCardR(c);
                  const browseSnippet = c.sentenceJp
                    ? extractFocusedSentence(c.sentenceJp, c.expression, 50).text
                    : '';
                  return (
                    <div
                      key={c.id}
                      className={`srs-browse-row ${c.schedule.suspended ? 'suspended' : ''} ${
                        checked ? 'checked-row' : ''
                      }`}
                    >
                      <button
                        type="button"
                        className="card-check-btn"
                        onClick={() => toggleSelectCard(c.id)}
                        title={isVi ? 'Chọn thẻ này' : 'Select card'}
                      >
                        {checked ? <CheckSquare size={17} /> : <Square size={17} />}
                      </button>

                      <div className="srs-browse-main">
                        <div className="srs-browse-head">
                          <strong>{c.expression}</strong>
                          {c.reading && <span className="grammar-reading">【{c.reading}】</span>}
                          <span className={`jlpt-badge jlpt-${c.jlpt.toLowerCase()}`}>{c.jlpt}</span>
                          <span className="fsrs-pill">{c.kind}</span>
                          <span className="fsrs-pill">
                            {c.schedule.state} • {c.schedule.scheduledDays}d
                          </span>
                          {c.schedule.stability > 0 && (
                            <span className="fsrs-pill">
                              S={c.schedule.stability.toFixed(1)}d • D=
                              {c.schedule.difficulty.toFixed(1)}
                              {rPct !== null ? ` • R=${rPct}%` : ''}
                            </span>
                          )}
                          <span className="fsrs-pill">
                            Reps:{c.schedule.reps} / L:{c.schedule.lapses}
                          </span>
                          {c.schedule.isLeech && <span className="leech-pill">Leech</span>}
                        </div>
                        <div className="grammar-meaning">{c.meaning}</div>
                        {browseSnippet && <div className="srs-browse-sent">{browseSnippet}</div>}
                        {c.sentenceVi && <div className="srs-browse-sub">🇻🇳 {c.sentenceVi}</div>}
                      </div>

                      <div className="srs-browse-actions">
                        <select
                          className="mini-select"
                          value={c.mode}
                          onChange={async (e) => {
                            await window.desktopApi.srsUpdateCard(c.id, {
                              mode: e.target.value as SrsCardMode,
                            });
                            refreshData();
                          }}
                        >
                          <option value="sentence">Sentence</option>
                          <option value="cloze">Cloze</option>
                          <option value="word">Word</option>
                        </select>
                        <button
                          type="button"
                          className="icon-btn"
                          title={isVi ? 'Đẩy thẻ này sang Anki Desktop (AnkiConnect)' : 'Push this card to external Anki'}
                          onClick={() => handleSyncToExternalAnki([c.id])}
                        >
                          <Send size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={isVi ? 'Chỉnh sửa thẻ' : 'Edit card'}
                          onClick={() => setEditingCard({ ...c })}
                        >
                          <Edit3 size={15} />
                        </button>
                        <SpeakButton
                          text={cleanTextForSpeech(browseSnippet || c.expression)}
                          reading={c.reading}
                          isSingleWord={!browseSnippet}
                          size={15}
                          className="icon-btn"
                          title={isVi ? 'Nghe / Dừng phát âm' : 'Play / Stop audio'}
                        />
                        <button
                          type="button"
                          className="icon-btn"
                          title={c.schedule.suspended ? 'Unsuspend' : 'Suspend'}
                          onClick={async () => {
                            await window.desktopApi.srsUpdateCard(c.id, {
                              suspended: !c.schedule.suspended,
                            });
                            refreshData();
                          }}
                        >
                          <PauseCircle size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Reset FSRS"
                          onClick={async () => {
                            await window.desktopApi.srsUpdateCard(c.id, { resetSchedule: true });
                            refreshData();
                          }}
                        >
                          <RotateCcw size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger-icon-btn"
                          title={isVi ? 'Xóa vĩnh viễn thẻ này' : 'Permanently delete card'}
                          onClick={() => handleDeleteSingleCard(c, false)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ======================== TRUE RETENTION & ANALYTICS VIEW ======================== */}
        {subView === 'analytics' && analytics && (
          <div className="srs-container">
            <div className="srs-hero-stats">
              <div className="srs-stat-card">
                <div className="srs-stat-label">True Retention (7d / 30d / All)</div>
                <div className="srs-stat-value accent-green">
                  {analytics.trueRetention7d}% / {analytics.trueRetention30d}% /{' '}
                  {analytics.trueRetentionAll}%
                </div>
              </div>
              <div className="srs-stat-card">
                <div className="srs-stat-label">Avg Retrievability (R)</div>
                <div className="srs-stat-value accent-teal">{analytics.avgRetrievability}%</div>
              </div>
              <div className="srs-stat-card">
                <div className="srs-stat-label">Mature / Young / Learn / New</div>
                <div className="srs-stat-value">
                  {analytics.matureCards} / {analytics.youngCards} / {analytics.learningCards} /{' '}
                  {analytics.newCards}
                </div>
              </div>
              <div className="srs-stat-card">
                <div className="srs-stat-label">Leeches / Suspended</div>
                <div className="srs-stat-value accent-amber">
                  {analytics.leechCards} / {analytics.suspendedCards}
                </div>
              </div>
            </div>

            {/* Official Anki True Retention Add-on Matrix */}
            {analytics.trueRetentionTable && analytics.trueRetentionTable.length > 0 && (
              <div className="analytics-panel">
                <div className="tr-panel-head">
                  <h3>True Retention (Anki Add-on Matrix)</h3>
                  {activeDeck && (
                    <span className="fsrs-pill">
                      FSRS-6 Target: {Math.round(activeDeck.params.desiredRetention * 100)}%
                    </span>
                  )}
                </div>
                <div className="tr-table-scroll">
                  <table className="tr-table">
                    <thead>
                      <tr>
                        <th>{isVi ? 'Khoảng thời gian' : 'Period'}</th>
                        <th>{isVi ? 'Đạt (Pass)' : 'Passed'}</th>
                        <th>{isVi ? 'Quên (Fail)' : 'Failed'}</th>
                        <th>Young (&lt;21d)</th>
                        <th>Mature (≥21d)</th>
                        <th>True Retention</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.trueRetentionTable.map((row) => {
                        const targetPct = Math.round(
                          (activeDeck?.params.desiredRetention ?? 0.9) * 100
                        );
                        const rate = row.total.rate;
                        const statusCls =
                          rate === null
                            ? ''
                            : rate >= targetPct
                              ? 'tr-good'
                              : rate >= targetPct - 6
                                ? 'tr-warn'
                                : 'tr-low';
                        const labelMap = {
                          today: isVi ? 'Hôm nay' : 'Today',
                          yesterday: isVi ? 'Hôm qua' : 'Yesterday',
                          week: isVi ? '7 ngày qua' : 'Past Week',
                          month: isVi ? '30 ngày qua' : 'Past Month',
                          all: isVi ? 'Toàn bộ' : 'All Time',
                        };
                        return (
                          <tr key={row.key}>
                            <td className="tr-period">{labelMap[row.key]}</td>
                            <td className="tr-pass">{row.total.passed}</td>
                            <td className="tr-fail">{row.total.failed}</td>
                            <td>{formatRetentionCell(row.young)}</td>
                            <td>{formatRetentionCell(row.mature)}</td>
                            <td className={`tr-total ${statusCls}`}>
                              {rate === null ? '—' : `${rate.toFixed(1)}%`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="analytics-panel">
              <h3>{isVi ? 'Tiến độ làm chủ JLPT trong Deck' : 'JLPT Deck Mastery Progress'}</h3>
              <div className="jlpt-mastery-grid">
                {JLPT_LEVELS.map((lvl) => {
                  const m = analytics.jlptMastery[lvl];
                  const maturePct = m.total > 0 ? Math.round((m.mature / m.total) * 100) : 0;
                  const learnPct = m.total > 0 ? Math.round((m.learning / m.total) * 100) : 0;
                  return (
                    <div key={lvl} className="jlpt-mastery-row">
                      <span className={`jlpt-badge jlpt-${lvl.toLowerCase()}`}>{lvl}</span>
                      <div className="mastery-bar">
                        <div className="mastery-mature" style={{ width: `${maturePct}%` }} />
                        <div className="mastery-learn" style={{ width: `${learnPct}%` }} />
                      </div>
                      <span className="mastery-num">
                        {m.mature} mature / {m.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="analytics-panel">
              <h3>{isVi ? 'Dự báo khối lượng ôn 14 ngày tới' : '14-Day Review Forecast'}</h3>
              <div className="forecast-chart">
                {analytics.forecast14d.map((f) => {
                  const maxVal = Math.max(1, ...analytics.forecast14d.map((x) => x.count));
                  const hPct = Math.round((f.count / maxVal) * 100);
                  return (
                    <div key={f.dayOffset} className="forecast-col" title={`${f.label}: ${f.count}`}>
                      <span className="forecast-num">{f.count > 0 ? f.count : ''}</span>
                      <div className="forecast-bar-track">
                        <div className="forecast-bar-fill" style={{ height: `${hPct}%` }} />
                      </div>
                      <span className="forecast-lbl">{f.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="analytics-panel">
              <h3>{isVi ? 'Biểu đồ nhiệt 60 ngày ôn tập' : '60-Day Study Heatmap'}</h3>
              <div className="heatmap-grid">
                {analytics.heatmap60d.map((cell) => {
                  const lvl =
                    cell.count === 0
                      ? 0
                      : cell.count < 10
                        ? 1
                        : cell.count < 30
                          ? 2
                          : cell.count < 60
                            ? 3
                            : 4;
                  return (
                    <div
                      key={cell.date}
                      className={`heat-cell heat-${lvl}`}
                      title={`${cell.date}: ${cell.count} reviews`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ======================== FULL DECK EDIT MODAL (FSRS-6 + AutoReorder) ======================== */}
      {editingDeck && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setEditingDeck(null);
            setWeightsDraft('');
          }}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{isVi ? 'Cài đặt Deck & FSRS-6 (Anki 25.07+)' : 'Deck Options & FSRS-6'}</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setEditingDeck(null);
                  setWeightsDraft('');
                }}
              >
                ×
              </button>
            </div>
            <div className="modal-body settings-stack">
              <div className="setting-row">
                <label>{isVi ? 'Tên Deck' : 'Deck Name'}</label>
                <input
                  type="text"
                  className="select-input"
                  value={editingDeck.name}
                  onChange={(e) => setEditingDeck({ ...editingDeck, name: e.target.value })}
                />
              </div>

              <div className="setting-row">
                <label>{isVi ? 'Mô tả Deck' : 'Description'}</label>
                <textarea
                  rows={2}
                  className="select-input"
                  value={editingDeck.description}
                  onChange={(e) => setEditingDeck({ ...editingDeck, description: e.target.value })}
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi
                    ? 'AutoReorder (Thứ tự ưu tiên thẻ mới — Add-on Anki)'
                    : 'AutoReorder (New Card Queue Priority)'}
                </label>
                <select
                  className="select-input"
                  value={editingDeck.params.autoReorderMode || 'created'}
                  onChange={(e) =>
                    setEditingDeck({
                      ...editingDeck,
                      params: {
                        ...editingDeck.params,
                        autoReorderMode: e.target.value as AutoReorderMode,
                      },
                    })
                  }
                >
                  <option value="created">
                    {isVi ? 'Thứ tự thêm thẻ (Mặc định)' : 'Mining Order (Default)'}
                  </option>
                  <option value="jlpt-asc">
                    {isVi ? 'JLPT N5 → N1 (Ưu tiên từ dễ / cốt lõi)' : 'JLPT N5 → N1 (Core First)'}
                  </option>
                  <option value="shortest-sentence">
                    {isVi ? 'Câu ngắn i+1 trước (Dễ nhớ nhanh)' : 'Shortest i+1 Sentence First'}
                  </option>
                  <option value="common-first">
                    {isVi
                      ? 'Từ phổ biến + câu ngắn (Tối ưu Immersion)'
                      : 'Common JLPT + Short Sentence'}
                  </option>
                </select>
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Mục tiêu Retention (FSRS-6)' : 'Desired Retention (FSRS-6)'}:{' '}
                  <strong>{Math.round(editingDeck.params.desiredRetention * 100)}%</strong>
                </label>
                <input
                  type="range"
                  min={0.7}
                  max={0.99}
                  step={0.01}
                  value={editingDeck.params.desiredRetention}
                  onChange={(e) =>
                    setEditingDeck({
                      ...editingDeck,
                      params: { ...editingDeck.params, desiredRetention: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Giới hạn thẻ mới / ngày' : 'Daily New Cards Limit'}:{' '}
                  <strong>{editingDeck.dailyNewLimit}</strong>
                </label>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={editingDeck.dailyNewLimit}
                  onChange={(e) =>
                    setEditingDeck({ ...editingDeck, dailyNewLimit: Number(e.target.value) })
                  }
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Giới hạn thẻ ôn / ngày' : 'Daily Review Limit'}:{' '}
                  <strong>{editingDeck.dailyReviewLimit}</strong>
                </label>
                <input
                  type="range"
                  min={20}
                  max={500}
                  step={20}
                  value={editingDeck.dailyReviewLimit}
                  onChange={(e) =>
                    setEditingDeck({ ...editingDeck, dailyReviewLimit: Number(e.target.value) })
                  }
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi ? 'Ngưỡng cảnh báo Leech (số lần quên)' : 'Leech Threshold (lapses)'}:{' '}
                  <strong>{editingDeck.params.leechThreshold}</strong>
                </label>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={editingDeck.params.leechThreshold}
                  onChange={(e) =>
                    setEditingDeck({
                      ...editingDeck,
                      params: { ...editingDeck.params, leechThreshold: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="setting-row">
                <label>
                  {isVi
                    ? '21 tham số FSRS-6 (tùy chọn — dán trực tiếp từ Anki Deck Options)'
                    : 'FSRS-6 21 Parameters (optional — paste directly from Anki Deck Options)'}
                </label>
                <textarea
                  rows={2}
                  className="select-input"
                  placeholder="0.212, 1.2931, 2.3065, 8.2956, ..."
                  value={
                    weightsDraft ||
                    (editingDeck.params.weights && editingDeck.params.weights.length === 21
                      ? editingDeck.params.weights.join(', ')
                      : '')
                  }
                  onChange={(e) => setWeightsDraft(e.target.value)}
                />
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  const parsedWeights = weightsDraft
                    ? weightsDraft
                        .split(/[,\s]+/)
                        .map((s) => Number(s.trim()))
                        .filter((n) => Number.isFinite(n))
                    : editingDeck.params.weights;
                  await window.desktopApi.srsUpdateDeck(editingDeck.id, {
                    name: editingDeck.name.trim() || 'Deck',
                    description: editingDeck.description.trim(),
                    dailyNewLimit: editingDeck.dailyNewLimit,
                    dailyReviewLimit: editingDeck.dailyReviewLimit,
                    desiredRetention: editingDeck.params.desiredRetention,
                    leechThreshold: editingDeck.params.leechThreshold,
                    autoReorderMode: editingDeck.params.autoReorderMode || 'created',
                    ...(parsedWeights && parsedWeights.length === 21
                      ? { weights: parsedWeights }
                      : {}),
                  });
                  setWeightsDraft('');
                  setEditingDeck(null);
                  refreshData(editingDeck.id);
                }}
              >
                {isVi ? 'Lưu thay đổi Deck' : 'Save Deck Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================== FULL CARD EDITOR MODAL ======================== */}
      {editingCard && (
        <div className="modal-backdrop" onClick={() => setEditingCard(null)}>
          <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {isVi ? `Chỉnh sửa thẻ: ${editingCard.expression}` : `Edit Card: ${editingCard.expression}`}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setEditingCard(null)}>
                ×
              </button>
            </div>
            <div className="modal-body settings-stack">
              <div className="edit-grid-2">
                <div className="setting-row">
                  <label>{isVi ? 'Từ / Mẫu ngữ pháp (Expression)' : 'Expression'}</label>
                  <input
                    type="text"
                    className="select-input"
                    value={editingCard.expression}
                    onChange={(e) => setEditingCard({ ...editingCard, expression: e.target.value })}
                  />
                </div>
                <div className="setting-row">
                  <label>{isVi ? 'Cách đọc (Reading)' : 'Reading'}</label>
                  <input
                    type="text"
                    className="select-input"
                    value={editingCard.reading}
                    onChange={(e) => setEditingCard({ ...editingCard, reading: e.target.value })}
                  />
                </div>
              </div>

              <div className="edit-grid-3">
                <div className="setting-row">
                  <label>JLPT</label>
                  <select
                    className="select-input"
                    value={editingCard.jlpt}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, jlpt: e.target.value as JlptLevel })
                    }
                  >
                    {ALL_JLPT.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="setting-row">
                  <label>{isVi ? 'Chế độ thẻ' : 'Card Mode'}</label>
                  <select
                    className="select-input"
                    value={editingCard.mode}
                    onChange={(e) =>
                      setEditingCard({ ...editingCard, mode: e.target.value as SrsCardMode })
                    }
                  >
                    <option value="sentence">Sentence (i+1)</option>
                    <option value="cloze">Cloze (Điền khuyết)</option>
                    <option value="word">Word (Từ đơn)</option>
                  </select>
                </div>
                <div className="setting-row">
                  <label>Deck</label>
                  <select
                    className="select-input"
                    value={editingCard.deckId}
                    onChange={(e) => setEditingCard({ ...editingCard, deckId: e.target.value })}
                  >
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="setting-row">
                <label>{isVi ? 'Giải nghĩa (Meaning)' : 'Meaning'}</label>
                <textarea
                  rows={2}
                  className="select-input"
                  value={editingCard.meaning}
                  onChange={(e) => setEditingCard({ ...editingCard, meaning: e.target.value })}
                />
              </div>

              <div className="setting-row">
                <label>{isVi ? 'Câu ngữ cảnh tiếng Nhật (Sentence JP)' : 'Context Sentence (JP)'}</label>
                <textarea
                  rows={2}
                  className="select-input"
                  value={editingCard.sentenceJp}
                  onChange={(e) => setEditingCard({ ...editingCard, sentenceJp: e.target.value })}
                />
              </div>

              <div className="edit-grid-2">
                <div className="setting-row">
                  <label>🇻🇳 {isVi ? 'Bản dịch Tiếng Việt' : 'Vietnamese Translation'}</label>
                  <textarea
                    rows={2}
                    className="select-input"
                    value={editingCard.sentenceVi || ''}
                    onChange={(e) => setEditingCard({ ...editingCard, sentenceVi: e.target.value })}
                  />
                </div>
                <div className="setting-row">
                  <label>🇬🇧 {isVi ? 'Bản dịch Tiếng Anh' : 'English Translation'}</label>
                  <textarea
                    rows={2}
                    className="select-input"
                    value={editingCard.sentenceEn || ''}
                    onChange={(e) => setEditingCard({ ...editingCard, sentenceEn: e.target.value })}
                  />
                </div>
              </div>

              <div className="setting-row">
                <label>{isVi ? 'Ghi chú cá nhân (Notes)' : 'Personal Notes'}</label>
                <textarea
                  rows={2}
                  className="select-input"
                  value={editingCard.notes || ''}
                  onChange={(e) => setEditingCard({ ...editingCard, notes: e.target.value })}
                />
              </div>

              <div className="modal-footer-split">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    const target = editingCard;
                    setEditingCard(null);
                    await handleDeleteSingleCard(target, subView === 'review');
                  }}
                >
                  <Trash2 size={14} />
                  <span>{isVi ? 'Xóa vĩnh viễn thẻ này' : 'Delete Card Permanently'}</span>
                </button>

                <div className="dict-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditingCard(null)}
                  >
                    {isVi ? 'Hủy' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      const updated = await window.desktopApi.srsUpdateCard(editingCard.id, {
                        expression: editingCard.expression.trim(),
                        reading: editingCard.reading.trim(),
                        jlpt: editingCard.jlpt,
                        mode: editingCard.mode,
                        deckId: editingCard.deckId,
                        meaning: editingCard.meaning.trim(),
                        sentenceJp: editingCard.sentenceJp.trim(),
                        sentenceEn: editingCard.sentenceEn.trim(),
                        sentenceVi: (editingCard.sentenceVi || '').trim(),
                        notes: (editingCard.notes || '').trim(),
                      });
                      if (updated && subView === 'review') {
                        setQueue((prev) =>
                          prev.map((item) =>
                            item.card.id === updated.id ? { ...item, card: updated } : item
                          )
                        );
                      }
                      setEditingCard(null);
                      refreshData(selectedDeckId);
                    }}
                  >
                    {isVi ? 'Lưu chỉnh sửa thẻ' : 'Save Card'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
