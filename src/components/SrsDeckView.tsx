import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Brain,
  CheckCircle2,
  CheckSquare,
  Download,
  Edit3,
  EyeOff,
  Flame,
  FolderInput,
  Layers,
  Package,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  DueQueueItem,
  JlptLevel,
  RetentionAnalytics,
  SrsCard,
  SrsCardMode,
  SrsDeckSummary,
  SrsRating,
} from '../types';
import { playJapaneseAudio, stopJapaneseAudio, toggleJapaneseAudio } from '../utils/audioPlayer';
import { extractFocusedSentence } from '../utils/contextSnippet';
import { SpeakButton } from './SpeakButton';

interface SrsDeckViewProps {
  settings: AppSettings;
  onBack: () => void;
  onSelectActiveDeck: (deckId: string) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
  onCardsChanged: () => void;
}

const JLPT_LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
const ALL_JLPT: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1', 'other'];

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
        <strong className="srs-target-highlight">{sentence.slice(idx, idx + target.length)}</strong>
      )}
      {sentence.slice(idx + target.length)}
    </>
  );
}

export const SrsDeckView: React.FC<SrsDeckViewProps> = ({
  settings,
  onBack,
  onSelectActiveDeck,
  onCompanionReact,
  onCardsChanged,
}) => {
  const isVi = settings.language === 'vi';
  const [subView, setSubView] = useState<'decks' | 'review' | 'browse' | 'analytics'>('decks');
  const [decks, setDecks] = useState<SrsDeckSummary[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    settings.activeDeckId || 'default-immersion'
  );
  const [analytics, setAnalytics] = useState<RetentionAnalytics | null>(null);
  const [cards, setCards] = useState<SrsCard[]>([]);

  // Review session state
  const [queue, setQueue] = useState<DueQueueItem[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [expandFullSentence, setExpandFullSentence] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const [cramMode, setCramMode] = useState(false);
  const cardStartRef = useRef<number>(Date.now());

  // Deck creation & full editing modal
  const [newDeckName, setNewDeckName] = useState('');
  const [editingDeck, setEditingDeck] = useState<SrsDeckSummary | null>(null);
  const [weightsDraft, setWeightsDraft] = useState<string>('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);

  // Card editing & bulk selection/permanent deletion
  const [editingCard, setEditingCard] = useState<SrsCard | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(new Set());
  const [bulkMoveDeckId, setBulkMoveDeckId] = useState<string>('');

  // Browser filters
  const [browseSearch, setBrowseSearch] = useState('');
  const [browseFilter, setBrowseFilter] = useState<'all' | 'vocab' | 'grammar' | 'leech' | 'suspended'>('all');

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

  const startReview = async (deckId: string, cram = false) => {
    setSelectedDeckId(deckId);
    onSelectActiveDeck(deckId);
    const due = await window.desktopApi.srsGetDueQueue(deckId, cram);
    setQueue(due);
    setCramMode(cram);
    setRevealed(false);
    setSessionDoneCount(0);
    cardStartRef.current = Date.now();
    setSubView('review');
  };

  const currentItem = queue[0] ?? null;

  useEffect(() => {
    setExpandFullSentence(false);
  }, [currentItem?.card.id]);

  const focusedReviewSentence = useMemo(() => {
    if (!currentItem?.card.sentenceJp) return { text: '', trimmed: false };
    return extractFocusedSentence(currentItem.card.sentenceJp, currentItem.card.expression, 50);
  }, [currentItem?.card.sentenceJp, currentItem?.card.expression]);

  const displayReviewSentence = expandFullSentence
    ? currentItem?.card.sentenceJp || ''
    : focusedReviewSentence.text;

  useEffect(() => {
    if (subView !== 'review' || !currentItem || !settings.autoPlaySrsAudio) return;
    if (revealed) {
      const text = currentItem.card.sentenceJp || currentItem.card.expression;
      playJapaneseAudio(text, {
        reading: currentItem.card.reading,
        isSingleWord: !currentItem.card.sentenceJp,
      }).catch(() => {});
    }
  }, [subView, currentItem?.card.id, revealed, settings.autoPlaySrsAudio]);

  const handleRate = useCallback(
    async (rating: SrsRating) => {
      if (!currentItem) return;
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
    await window.desktopApi.srsBuryCard(currentItem.card.id);
    setRevealed(false);
    setQueue((prev) => prev.slice(1));
    await refreshData(selectedDeckId);
    onCardsChanged();
  }, [currentItem, selectedDeckId, refreshData, onCardsChanged]);

  // Keyboard shortcuts during Review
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
      } else if (revealed && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        handleRate(Number(e.key) as SrsRating);
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleBuryCurrent().catch(() => {});
      } else if (e.key.toLowerCase() === 'r') {
        const text = currentItem.card.sentenceJp || currentItem.card.expression;
        toggleJapaneseAudio(text, { reading: currentItem.card.reading });
      } else if (e.key === 'Escape') {
        stopJapaneseAudio();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [subView, currentItem, revealed, editingCard, handleRate, handleUndoReview, handleBuryCurrent]);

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

  const filteredBrowseCards = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    return cards.filter((c) => {
      if (browseFilter === 'vocab' && c.kind !== 'vocab') return false;
      if (browseFilter === 'grammar' && c.kind !== 'grammar') return false;
      if (browseFilter === 'leech' && !c.schedule.isLeech) return false;
      if (browseFilter === 'suspended' && !c.schedule.suspended) return false;
      if (q) {
        return (
          c.expression.toLowerCase().includes(q) ||
          c.reading.toLowerCase().includes(q) ||
          c.meaning.toLowerCase().includes(q) ||
          c.sentenceJp.toLowerCase().includes(q) ||
          (c.sentenceVi || '').toLowerCase().includes(q) ||
          (c.sentenceEn || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [cards, browseSearch, browseFilter]);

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

  return (
    <div className="srs-shell">
      <header className="srs-topbar">
        <div className="topbar-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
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
            onClick={() => setSubView('decks')}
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
            onClick={() => setSubView('browse')}
          >
            <Search size={15} />
            <span>{isVi ? `Kho thẻ (${cards.length})` : `Cards (${cards.length})`}</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${subView === 'analytics' ? 'active' : ''}`}
            onClick={() => setSubView('analytics')}
          >
            <BarChart3 size={15} />
            <span>Retention Analytics</span>
          </button>
        </nav>

        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleExportApkg}
            title={
              isVi
                ? 'Xuất file .apkg chuẩn Anki Desktop/AnkiDroid kèm mẫu thẻ tối ưu nhớ lâu + Pitch Accent + Audio'
                : 'Export native .apkg Anki package with retention-optimized templates, pitch accent & audio'
            }
          >
            <Package size={14} />
            <span>{isVi ? 'Xuất Anki (.apkg)' : 'Export Anki (.apkg)'}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportAnki}>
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

      <main className="srs-main">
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

            <div className="srs-deck-list">
              {decks.map((d) => {
                const dueTotal = d.newCount + d.learningCount + d.dueReviewCount;
                const isDefault = d.id === selectedDeckId;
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
                        </h3>
                        {d.description && <p className="deck-desc-line">{d.description}</p>}
                        <p className="muted-note">
                          FSRS-5 • Target Retention:{' '}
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
                        <span>{isVi ? 'Chỉnh sửa Deck & FSRS-5' : 'Edit Deck & FSRS-5'}</span>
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

        {/* ======================== REVIEW SESSION VIEW ======================== */}
        {subView === 'review' && (
          <div className="srs-review-stage">
            {!currentItem ? (
              <div className="srs-done-box">
                <CheckCircle2 size={44} className="accent-green" />
                <h2>{isVi ? 'Hoàn thành phiên ôn tập!' : 'Review Session Complete!'}</h2>
                <p className="muted-note">
                  {isVi
                    ? `Bạn đã hoàn thành ${sessionDoneCount} thẻ trong phiên này. FSRS-5 đã tính tối ưu lịch ôn lại cho từng thẻ.`
                    : `You completed ${sessionDoneCount} cards this session. FSRS-5 has scheduled optimal next intervals.`}
                </p>
                <div className="empty-actions">
                  <button type="button" className="btn btn-primary" onClick={() => setSubView('decks')}>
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
            ) : (
              <div className="srs-flashcard-wrap">
                <div className="srs-review-meta-bar">
                  <span>
                    {activeDeck?.name} • {isVi ? 'Còn lại' : 'Remaining'}:{' '}
                    <strong>{queue.length}</strong>
                  </span>
                  <div className="srs-fsrs-pills">
                    <span className={`jlpt-badge jlpt-${currentItem.card.jlpt.toLowerCase()}`}>
                      {currentItem.card.jlpt === 'other' ? 'Other' : currentItem.card.jlpt}
                    </span>
                    <span className="fsrs-pill">
                      {currentItem.card.kind.toUpperCase()} • {currentItem.card.mode}
                    </span>
                    {currentItem.card.schedule.stability > 0 && (
                      <span className="fsrs-pill" title="FSRS-5 Memory Stability & Retrievability">
                        S={currentItem.card.schedule.stability.toFixed(1)}d • R=
                        {currentItem.retrievability}%
                      </span>
                    )}
                    {currentItem.card.schedule.isLeech && (
                      <span className="leech-pill">
                        <AlertTriangle size={12} /> Leech ({currentItem.card.schedule.lapses})
                      </span>
                    )}
                    {canUndo && (
                      <button
                        type="button"
                        className="icon-btn"
                        title={isVi ? 'Hoàn tác lượt ôn vừa rồi (Ctrl+Z)' : 'Undo last review (Ctrl+Z)'}
                        onClick={handleUndoReview}
                      >
                        <Undo2 size={14} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      title={isVi ? 'Ẩn thẻ đến ngày mai — Bury (B)' : 'Bury card until tomorrow (B)'}
                      onClick={handleBuryCurrent}
                    >
                      <EyeOff size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title={isVi ? 'Chỉnh sửa thẻ này' : 'Edit this card'}
                      onClick={() => setEditingCard({ ...currentItem.card })}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger-icon-btn"
                      title={isVi ? 'Xóa vĩnh viễn thẻ này' : 'Permanently delete this card'}
                      onClick={() => handleDeleteSingleCard(currentItem.card, true)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="srs-flashcard">
                  <div className="srs-card-front">
                    {currentItem.card.mode === 'cloze' && displayReviewSentence ? (
                      <>
                        <div className="srs-front-sentence">
                          {renderSentenceWithTarget(
                            displayReviewSentence,
                            currentItem.card.expression,
                            !revealed
                          )}
                        </div>
                        {!revealed && currentItem.card.meaning && (
                          <div className="srs-front-hint">Hint: {currentItem.card.meaning}</div>
                        )}
                      </>
                    ) : currentItem.card.mode === 'sentence' && displayReviewSentence ? (
                      <>
                        <div className="srs-front-sentence">
                          {renderSentenceWithTarget(
                            displayReviewSentence,
                            currentItem.card.expression,
                            false
                          )}
                        </div>
                        <div className="srs-front-target-sub">{currentItem.card.expression}</div>
                      </>
                    ) : (
                      <div className="srs-front-word">{currentItem.card.expression}</div>
                    )}

                    <div className="srs-audio-row">
                      <SpeakButton
                        text={
                          currentItem.card.mode === 'word'
                            ? currentItem.card.expression
                            : displayReviewSentence || currentItem.card.expression
                        }
                        reading={currentItem.card.reading}
                        isSingleWord={currentItem.card.mode === 'word'}
                        size={15}
                        className="btn btn-secondary btn-sm"
                        label={isVi ? 'Nghe phát âm (R)' : 'Play Audio (R)'}
                        stopLabel={isVi ? 'Dừng phát âm (R)' : 'Stop Audio (R)'}
                      />
                      {focusedReviewSentence.trimmed && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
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
                        <span className="srs-book-source">📖 {currentItem.card.bookTitle}</span>
                      )}
                    </div>
                  </div>

                  {revealed && (
                    <div className="srs-card-back">
                      <div className="srs-back-head">
                        <span className="srs-back-expr">{currentItem.card.expression}</span>
                        {currentItem.card.reading && (
                          <span className="srs-back-reading">【{currentItem.card.reading}】</span>
                        )}
                        {currentItem.card.pitch.length > 0 && (
                          <span className="pitch-pill">
                            Pitch [{currentItem.card.pitch.join(', ')}]
                          </span>
                        )}
                        <SpeakButton
                          text={currentItem.card.expression}
                          reading={currentItem.card.reading}
                          isSingleWord
                          size={13}
                        />
                      </div>

                      <div className="srs-back-meaning">{currentItem.card.meaning}</div>

                      {displayReviewSentence && (
                        <div className="srs-back-sentence-box">
                          <div className="srs-back-jp">
                            {renderSentenceWithTarget(
                              displayReviewSentence,
                              currentItem.card.expression,
                              false
                            )}
                            <SpeakButton
                              text={displayReviewSentence}
                              size={12}
                              style={{ marginLeft: 8 }}
                            />
                          </div>
                          {currentItem.card.sentenceVi && (
                            <div className="srs-back-vi">🇻🇳 {currentItem.card.sentenceVi}</div>
                          )}
                          {currentItem.card.sentenceEn && (
                            <div className="srs-back-en">🇬🇧 {currentItem.card.sentenceEn}</div>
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
                                  text={ex.jp}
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

                {!revealed ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-lg srs-reveal-btn"
                    onClick={() => setRevealed(true)}
                  >
                    {isVi ? 'Hiện đáp án (Space)' : 'Show Answer (Space)'}
                  </button>
                ) : (
                  <div className="srs-rating-grid">
                    <button type="button" className="rate-btn rate-again" onClick={() => handleRate(1)}>
                      <span className="rate-key">1</span>
                      <strong>{isVi ? 'Quên (Again)' : 'Again'}</strong>
                      <span className="rate-int">{currentItem.previews[1]}</span>
                    </button>
                    <button type="button" className="rate-btn rate-hard" onClick={() => handleRate(2)}>
                      <span className="rate-key">2</span>
                      <strong>{isVi ? 'Khó (Hard)' : 'Hard'}</strong>
                      <span className="rate-int">{currentItem.previews[2]}</span>
                    </button>
                    <button type="button" className="rate-btn rate-good" onClick={() => handleRate(3)}>
                      <span className="rate-key">3</span>
                      <strong>{isVi ? 'Nhớ tốt (Good)' : 'Good'}</strong>
                      <span className="rate-int">{currentItem.previews[3]}</span>
                    </button>
                    <button type="button" className="rate-btn rate-easy" onClick={() => handleRate(4)}>
                      <span className="rate-key">4</span>
                      <strong>{isVi ? 'Rất dễ (Easy)' : 'Easy'}</strong>
                      <span className="rate-int">{currentItem.previews[4]}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ======================== CARD BROWSER VIEW ======================== */}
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
                      ? `Chọn tất cả (${filteredBrowseCards.length})`
                      : `Select All (${filteredBrowseCards.length})`}
                </span>
              </button>

              <div className="sidebar-search" style={{ flex: 1 }}>
                <Search size={14} />
                <input
                  type="text"
                  placeholder={isVi ? 'Tìm thẻ theo từ, nghĩa, câu JP/VI/EN...' : 'Search cards...'}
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
                onChange={(e) =>
                  setBrowseFilter(
                    e.target.value as 'all' | 'vocab' | 'grammar' | 'leech' | 'suspended'
                  )
                }
              >
                <option value="all">{isVi ? 'Tất cả thẻ' : 'All Cards'}</option>
                <option value="vocab">Vocab</option>
                <option value="grammar">Grammar</option>
                <option value="leech">Leeches ⚠</option>
                <option value="suspended">{isVi ? 'Đã tạm ẩn' : 'Suspended'}</option>
              </select>
            </div>

            {/* Bulk Selection Action Bar for Permanent Delete / Move / Suspend */}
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
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleBulkSuspend(true)}
                  >
                    <PauseCircle size={14} />
                    <span>{isVi ? 'Tạm ẩn' : 'Suspend'}</span>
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
                    ? 'Chưa có thẻ nào. Hãy bấm nút "+ Deck" khi đọc EPUB (Shift+Quét, tab Vocab hoặc Grammar)!'
                    : 'No cards yet. Click "+ Deck" while reading EPUBs (Shift+Hover, Vocab, or Grammar)!'}
                </div>
              ) : (
                filteredBrowseCards.map((c) => {
                  const checked = selectedCardIds.has(c.id);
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
                          {c.schedule.isLeech && <span className="leech-pill">Leech</span>}
                        </div>
                        <div className="grammar-meaning">{c.meaning}</div>
                        {c.sentenceJp && <div className="srs-browse-sent">{c.sentenceJp}</div>}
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
                          title={isVi ? 'Chỉnh sửa thẻ' : 'Edit card'}
                          onClick={() => setEditingCard({ ...c })}
                        >
                          <Edit3 size={15} />
                        </button>
                        <SpeakButton
                          text={c.sentenceJp || c.expression}
                          reading={c.reading}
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

        {/* ======================== RETENTION ANALYTICS VIEW ======================== */}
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

      {/* ======================== FULL DECK EDIT MODAL ======================== */}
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
              <h2>{isVi ? 'Chỉnh sửa Deck & Cấu hình FSRS-6 (Anki 25.07+)' : 'Edit Deck & FSRS-6 Settings'}</h2>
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
                    ? '21 tham số FSRS-6 (tùy chọn — có thể dán trực tiếp từ Anki Deck Options)'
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
