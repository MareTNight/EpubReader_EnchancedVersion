import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpenCheck,
  Brain,
  Check,
  Gamepad2,
  Loader2,
  PlusCircle,
  Search,
  Send,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  GrammarEntryDetail,
  JlptGrammarListItem,
  JlptLevel,
  StudyStatus,
} from '../types';
import { BunproGrammarCard } from './BunproGrammarCard';
import { GrammarQuizPanel } from './GrammarQuizPanel';
import { SpeakButton } from './SpeakButton';
import { parseGrammarDetailRich } from '../utils/grammarRichParser';

interface JlptGrammarLibraryViewProps {
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onBack: () => void;
  onSetStudyStatus: (grammarKey: string, status: StudyStatus) => void;
  onLaunchClozeDrill: (jlpt: JlptLevel | 'all') => void;
  onMineCard: (input: {
    kind: 'vocab' | 'grammar';
    sourceKey: string;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    meaning: string;
    sentenceJp?: string;
    bookTitle?: string;
    target?: 'local' | 'anki' | 'both';
  }) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

const JLPT_TIERS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];

export const JlptGrammarLibraryView: React.FC<JlptGrammarLibraryViewProps> = ({
  settings,
  studyStatuses,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onBack,
  onSetStudyStatus,
  onLaunchClozeDrill,
  onMineCard,
  onCompanionReact,
}) => {
  const isVi = settings.language === 'vi';
  const ankiEnabled = Boolean(settings.ankiConnect?.enabled);

  const [selectedTier, setSelectedTier] = useState<JlptLevel | 'all'>('N3');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'learning' | 'saved' | 'known'>('all');
  const [bunproOnly, setBunproOnly] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [allItems, setAllItems] = useState<JlptGrammarListItem[]>([]);
  const [tierCounts, setTierCounts] = useState<Record<JlptLevel, number>>({
    N5: 0,
    N4: 0,
    N3: 0,
    N2: 0,
    N1: 0,
    other: 0,
  });
  const [loadingList, setLoadingList] = useState(true);

  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<GrammarEntryDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showQuiz, setShowQuiz] = useState(false);

  // Load full JLPT N5-N1 grammar index once (<15ms offline!)
  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    window.desktopApi
      .listJlptGrammar({ jlpt: 'all' })
      .then((res) => {
        if (cancelled) return;
        setAllItems(res.items);
        setTierCounts(res.counts);
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load full detail when a grammar point is selected
  useEffect(() => {
    setShowQuiz(false);
    if (!activeKey) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    window.desktopApi
      .getGrammarDetail(activeKey)
      .then((d) => {
        if (!cancelled) setDetail(d);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeKey]);

  // Compute live JLPT N5-N1 mastery stats synced directly with studyStatuses!
  const tierStats = useMemo(() => {
    const map: Record<JlptLevel, { total: number; known: number; learning: number }> = {
      N5: { total: 0, known: 0, learning: 0 },
      N4: { total: 0, known: 0, learning: 0 },
      N3: { total: 0, known: 0, learning: 0 },
      N2: { total: 0, known: 0, learning: 0 },
      N1: { total: 0, known: 0, learning: 0 },
      other: { total: 0, known: 0, learning: 0 },
    };
    for (const item of allItems) {
      if (bunproOnly && !item.hasBunpro) continue;
      const b = map[item.jlpt];
      if (!b) continue;
      b.total++;
      const st = studyStatuses[item.key] || 'none';
      if (st === 'known') b.known++;
      else if (st === 'learning') b.learning++;
    }
    return map;
  }, [allItems, studyStatuses, bunproOnly]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedTier !== 'all' && item.jlpt !== selectedTier) return false;
      if (bunproOnly && !item.hasBunpro) return false;
      const st = studyStatuses[item.key] || 'none';
      if (statusFilter === 'unmarked' && st !== 'none') return false;
      if (statusFilter === 'learning' && st !== 'learning') return false;
      if (statusFilter === 'saved' && st !== 'saved') return false;
      if (statusFilter === 'known' && st !== 'known') return false;
      if (q) {
        return (
          item.headword.toLowerCase().includes(q) ||
          item.reading.toLowerCase().includes(q) ||
          item.shortMeaning.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allItems, selectedTier, bunproOnly, studyStatuses, statusFilter, searchQuery]);

  // Auto-select first entry on Desktop split pane
  useEffect(() => {
    if (!activeKey && filteredItems.length > 0) {
      setActiveKey(filteredItems[0].key);
    }
  }, [filteredItems, activeKey]);

  const toggleStatus = (key: string, target: StudyStatus) => {
    const cur = studyStatuses[key] || 'none';
    onSetStudyStatus(key, cur === target ? 'none' : target);
  };

  const activeRich = useMemo(() => (detail ? parseGrammarDetailRich(detail) : null), [detail]);

  const handleMineActive = (target: 'local' | 'anki') => {
    if (!detail) return;
    const firstEx = activeRich?.examples[0];
    onMineCard({
      kind: 'grammar',
      sourceKey: `grammar:${detail.key}`,
      expression: detail.headword,
      reading: detail.reading,
      jlpt: detail.jlpt,
      meaning: activeRich?.summaryMeaning || '',
      sentenceJp: firstEx?.jp || '',
      bookTitle: `JLPT ${detail.jlpt} Bunpro Grammar`,
      target,
    });
  };

  const activeKeyFull = activeKey ? `grammar:${activeKey}` : '';
  const activeStatus = activeKey ? studyStatuses[activeKey] || 'none' : 'none';
  const activeIsMined = activeKeyFull ? minedKeys.has(activeKeyFull) : false;
  const activeAnkiAdded = activeKeyFull ? Boolean(ankiAddedKeys?.has(activeKeyFull)) : false;
  const activeAnkiPending = activeKeyFull ? Boolean(ankiPendingKeys?.has(activeKeyFull)) : false;

  return (
    <div className="jlpt-lib-shell">
      <header className="srs-topbar">
        <div className="topbar-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>{isVi ? 'Quay lại' : 'Back'}</span>
          </button>
          <div className="srs-brand-title">
            <BookOpenCheck size={18} />
            <span>{isVi ? 'Thư viện Ngữ pháp JLPT (Bunpro + DoJG)' : 'JLPT Grammar Dojo (Bunpro + DoJG)'}</span>
          </div>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onLaunchClozeDrill(selectedTier)}
          >
            <Gamepad2 size={15} />
            <span>
              {isVi
                ? `Luyện Bunpro Cloze (${selectedTier === 'all' ? 'Tất cả' : selectedTier})`
                : `Bunpro Cloze Drill (${selectedTier === 'all' ? 'All' : selectedTier})`}
            </span>
          </button>
        </div>
      </header>

      {/* JLPT N5 -> N1 Path Progress Strip */}
      <section className="jlpt-path-strip">
        {JLPT_TIERS.map((lvl) => {
          const st = tierStats[lvl];
          const pct = st.total > 0 ? Math.round((st.known / st.total) * 100) : 0;
          const active = selectedTier === lvl;
          return (
            <button
              key={lvl}
              type="button"
              className={`jlpt-path-card jlpt-path-${lvl.toLowerCase()} ${active ? 'active' : ''}`}
              onClick={() => {
                setSelectedTier(lvl);
                setActiveKey(null);
              }}
            >
              <div className="jlpt-path-top">
                <span className={`jlpt-badge jlpt-${lvl.toLowerCase()}`}>{lvl}</span>
                <span className="jlpt-path-pct">{pct}%</span>
              </div>
              <div className="jlpt-path-bar">
                <div className="jlpt-path-fill" style={{ width: `${pct}%` }} />
              </div>
              <div className="jlpt-path-meta">
                <span>
                  {st.known}/{st.total || tierCounts[lvl]} {isVi ? 'thuộc' : 'known'}
                </span>
              </div>
            </button>
          );
        })}
        <button
          type="button"
          className={`jlpt-path-card ${selectedTier === 'all' ? 'active' : ''}`}
          onClick={() => {
            setSelectedTier('all');
            setActiveKey(null);
          }}
        >
          <div className="jlpt-path-top">
            <strong>{isVi ? 'Tất cả' : 'All'}</strong>
            <span className="jlpt-path-pct">N5–N1</span>
          </div>
          <div className="jlpt-path-meta" style={{ marginTop: 8 }}>
            <span>
              {JLPT_TIERS.reduce((sum, l) => sum + tierStats[l].total, 0)}{' '}
              {isVi ? 'mẫu' : 'points'}
            </span>
          </div>
        </button>
      </section>

      {/* Filter Toolbar */}
      <div className="jlpt-filter-toolbar">
        <div className="sidebar-search" style={{ flex: 1, minWidth: 180 }}>
          <Search size={14} />
          <input
            type="text"
            placeholder={
              isVi
                ? 'Tìm mẫu ngữ pháp (vd: にもかかわらず, わけ, despite...)'
                : 'Search JLPT grammar (JP, kana, or meaning)...'
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button type="button" className="clear-search" onClick={() => setSearchQuery('')}>
              <X size={13} />
            </button>
          )}
        </div>

        <select
          className="mini-select"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'unmarked' | 'learning' | 'saved' | 'known')
          }
        >
          <option value="all">{isVi ? 'Tất cả trạng thái' : 'All Status'}</option>
          <option value="unmarked">{isVi ? 'Chưa học' : 'Unstudied'}</option>
          <option value="learning">{isVi ? 'Đang học' : 'Learning'}</option>
          <option value="saved">{isVi ? 'Đã lưu' : 'Saved'}</option>
          <option value="known">{isVi ? 'Đã thuộc' : 'Known'}</option>
        </select>

        <button
          type="button"
          className={`mini-toggle ${bunproOnly ? 'active' : ''}`}
          onClick={() => setBunproOnly((v) => !v)}
          title={
            isVi
              ? 'Chỉ hiện các điểm ngữ pháp cốt lõi có giải thích chi tiết từ Bunpro Grammar'
              : 'Show core JLPT points with Bunpro Grammar Reference'
          }
        >
          <Sparkles size={12} />
          <span>{bunproOnly ? 'Bunpro Core ✓' : 'All 17 Sources'}</span>
        </button>
      </div>

      {/* Main Split Workspace: List (Left) + Rich Bunpro Explanation & Quiz (Right) */}
      <div className="jlpt-lib-workspace">
        <div className="jlpt-lib-list">
          {loadingList ? (
            <div className="sidebar-loading">
              <Loader2 size={20} className="spin" />
              <span>Loading JLPT Grammar...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="sidebar-empty">
              {isVi ? 'Không tìm thấy điểm ngữ pháp khớp bộ lọc.' : 'No grammar points match.'}
            </div>
          ) : (
            filteredItems.slice(0, 350).map((item) => {
              const st = studyStatuses[item.key] || 'none';
              const isSelected = activeKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`jlpt-list-item status-${st} ${isSelected ? 'selected' : ''}`}
                  onClick={() => setActiveKey(item.key)}
                >
                  <div className="jlpt-item-head">
                    <span className="jlpt-item-hw">{item.headword}</span>
                    <div className="jlpt-item-badges">
                      {st === 'known' && <Check size={13} className="accent-green" />}
                      {st === 'learning' && <Star size={13} className="accent-amber" />}
                      {item.hasBunpro && <span className="bunpro-dot" title="Bunpro Reference">B</span>}
                      <span className={`jlpt-badge jlpt-${item.jlpt.toLowerCase()}`}>{item.jlpt}</span>
                    </div>
                  </div>
                  {item.shortMeaning && <div className="jlpt-item-meaning">{item.shortMeaning}</div>}
                </button>
              );
            })
          )}
        </div>

        <div className="jlpt-lib-detail">
          {!activeKey ? (
            <div className="sidebar-empty">
              {isVi
                ? 'Chọn một điểm ngữ pháp bên trái để xem giải thích chi tiết chuẩn Bunpro!'
                : 'Select a grammar point on the left to inspect its Bunpro-style breakdown.'}
            </div>
          ) : loadingDetail ? (
            <div className="sidebar-loading">
              <Loader2 size={22} className="spin" />
              <span>Loading Bunpro & DoJG...</span>
            </div>
          ) : detail ? (
            <div className="jlpt-detail-inner">
              <div className="jlpt-detail-header">
                <div>
                  <div className="detail-title-audio">
                    <h2 className="detail-headword">{detail.headword}</h2>
                    <SpeakButton
                      text={detail.headword}
                      reading={detail.reading}
                      isSingleWord
                      size={15}
                    />
                    <span className={`jlpt-badge jlpt-${detail.jlpt.toLowerCase()}`}>
                      {detail.jlpt}
                    </span>
                  </div>
                  {detail.reading && detail.reading !== detail.headword && (
                    <div className="detail-reading">【{detail.reading}】</div>
                  )}
                </div>

                <div className="status-action-group">
                  <button
                    type="button"
                    className={`status-chip ${showQuiz ? 'active-saved' : ''}`}
                    onClick={() => setShowQuiz((v) => !v)}
                  >
                    <Brain size={13} />
                    <span>Quiz</span>
                  </button>
                  <button
                    type="button"
                    className={`status-chip ${activeIsMined ? 'active-known' : ''}`}
                    onClick={() => handleMineActive('local')}
                  >
                    <PlusCircle size={13} />
                    <span>{activeIsMined ? 'Deck ✓' : '+ Deck'}</span>
                  </button>
                  {ankiEnabled && (
                    <button
                      type="button"
                      className={`status-chip anki-push-chip ${activeAnkiAdded ? 'anki-added' : ''}`}
                      disabled={activeAnkiPending}
                      onClick={() => handleMineActive('anki')}
                    >
                      {activeAnkiPending ? (
                        <Loader2 size={12} className="spin" />
                      ) : activeAnkiAdded ? (
                        <Check size={12} />
                      ) : (
                        <Send size={12} />
                      )}
                      <span>
                        {activeAnkiPending
                          ? '...'
                          : activeAnkiAdded
                            ? isVi
                              ? 'Đã add Anki'
                              : 'Added'
                            : 'Anki'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`status-chip ${activeStatus === 'known' ? 'active-known' : ''}`}
                    onClick={() => toggleStatus(detail.key, 'known')}
                    title={isVi ? 'Đã thuộc' : 'Known'}
                  >
                    <Check size={13} />
                    <span>{isVi ? 'Thuộc' : 'Known'}</span>
                  </button>
                  <button
                    type="button"
                    className={`status-chip ${activeStatus === 'learning' ? 'active-learning' : ''}`}
                    onClick={() => toggleStatus(detail.key, 'learning')}
                    title={isVi ? 'Đang học' : 'Learning'}
                  >
                    <Star size={13} />
                  </button>
                  <button
                    type="button"
                    className={`status-chip ${activeStatus === 'saved' ? 'active-saved' : ''}`}
                    onClick={() => toggleStatus(detail.key, 'saved')}
                    title={isVi ? 'Lưu lại' : 'Saved'}
                  >
                    <Bookmark size={13} />
                  </button>
                </div>
              </div>

              {showQuiz && (
                <GrammarQuizPanel
                  detail={detail}
                  siblingPool={[]}
                  language={settings.language}
                  alreadyMined={activeIsMined}
                  onAddToDeck={() => handleMineActive('local')}
                  onCompanionReact={onCompanionReact}
                />
              )}

              <BunproGrammarCard
                detail={detail}
                settings={settings}
                ankiAddedKeys={ankiAddedKeys}
                ankiPendingKeys={ankiPendingKeys}
                onNavigateQuery={(q) => setActiveKey(q)}
                onMineExample={(ex) =>
                  onMineCard({
                    kind: 'grammar',
                    sourceKey: `grammar:${ex.key}`,
                    expression: ex.headword,
                    reading: ex.reading,
                    jlpt: ex.jlpt,
                    meaning: ex.meaning,
                    sentenceJp: ex.sentenceJp,
                    bookTitle: `JLPT ${ex.jlpt} Bunpro Grammar`,
                    target: ex.target,
                  })
                }
              />
            </div>
          ) : (
            <div className="sidebar-empty">Entry not found.</div>
          )}
        </div>
      </div>
    </div>
  );
};
