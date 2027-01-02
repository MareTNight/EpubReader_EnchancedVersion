import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Loader2,
  PlusCircle,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  GrammarEntryDetail,
  GrammarPointResult,
  JlptLevel,
  PageAnalysisResult,
  StudyStatus,
} from '../types';
import { useT } from '../i18n';
import { BunproGrammarCard } from './BunproGrammarCard';
import { GrammarQuizPanel } from './GrammarQuizPanel';
import { SpeakButton } from './SpeakButton';

interface GrammarSidebarProps {
  settings: AppSettings;
  analysis: PageAnalysisResult | null;
  analyzing: boolean;
  dictReady: boolean;
  studyStatuses: Record<string, StudyStatus>;
  selectedJlpt: Set<JlptLevel>;
  onToggleJlpt: (level: JlptLevel) => void;
  statusFilter: 'all' | 'unmarked' | 'learning' | 'saved' | 'known';
  onChangeStatusFilter: (val: 'all' | 'unmarked' | 'learning' | 'saved' | 'known') => void;
  activeGrammarKey: string | null;
  onSelectGrammar: (key: string | null) => void;
  onSetStudyStatus: (key: string, status: StudyStatus) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onMineGrammar: (
    gp: {
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      meaning: string;
      sentenceJp?: string;
    },
    target?: 'local' | 'anki' | 'both'
  ) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

const JLPT_ORDER: JlptLevel[] = ['N1', 'N2', 'N3', 'N4', 'N5', 'other'];

function renderHighlightedSentence(sentence: string, start: number, end: number) {
  const safeStart = Math.max(0, Math.min(sentence.length, start));
  const safeEnd = Math.max(safeStart, Math.min(sentence.length, end));
  return (
    <>
      {sentence.slice(0, safeStart)}
      <strong className="snippet-hit">{sentence.slice(safeStart, safeEnd)}</strong>
      {sentence.slice(safeEnd)}
    </>
  );
}

export const GrammarSidebar: React.FC<GrammarSidebarProps> = ({
  settings,
  analysis,
  analyzing,
  dictReady,
  studyStatuses,
  selectedJlpt,
  onToggleJlpt,
  statusFilter,
  onChangeStatusFilter,
  activeGrammarKey,
  onSelectGrammar,
  onSetStudyStatus,
  onUpdateSettings,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onMineGrammar,
  onCompanionReact,
}) => {
  const t = useT(settings.language);
  const isVi = settings.language === 'vi';
  const [searchQuery, setSearchQuery] = useState('');
  const [detail, setDetail] = useState<GrammarEntryDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [showQuiz, setShowQuiz] = useState(false);
  const [basicOpen, setBasicOpen] = useState(false);
  const [globalResults, setGlobalResults] = useState<
    Array<{
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      shortMeaning: string;
      sources: string[];
    }>
  >([]);

  useEffect(() => {
    setShowQuiz(false);
    if (!activeGrammarKey) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    window.desktopApi
      .getGrammarDetail(activeGrammarKey)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGrammarKey]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || q.length < 1 || !dictReady) {
      setGlobalResults([]);
      return;
    }
    const timer = setTimeout(() => {
      window.desktopApi.searchDictionary(q, 15).then(setGlobalResults).catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, dictReady]);

  const matchesFilters = (gp: GrammarPointResult): boolean => {
    const st = studyStatuses[gp.key] || 'none';
    if (settings.hideKnown && st === 'known' && statusFilter !== 'known') return false;
    if (selectedJlpt.size > 0 && !selectedJlpt.has(gp.jlpt)) return false;
    if (statusFilter === 'unmarked' && st !== 'none') return false;
    if (statusFilter === 'learning' && st !== 'learning') return false;
    if (statusFilter === 'saved' && st !== 'saved') return false;
    if (statusFilter === 'known' && st !== 'known') return false;

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const hitText =
        gp.headword.toLowerCase().includes(q) ||
        gp.reading.toLowerCase().includes(q) ||
        gp.shortMeaning.toLowerCase().includes(q) ||
        gp.occurrences.some((o) => o.matchedText.toLowerCase().includes(q));
      if (!hitText) return false;
    }
    return true;
  };

  const filteredGrammar = useMemo(() => {
    if (!analysis) return [];
    const list = analysis.grammarPoints.filter(matchesFilters);
    if (settings.groupMode === 'order') {
      return [...list].sort(
        (a, b) => (a.occurrences[0]?.pageStart ?? 0) - (b.occurrences[0]?.pageStart ?? 0)
      );
    }
    return [...list].sort(
      (a, b) =>
        b.occurrences.length - a.occurrences.length ||
        JLPT_ORDER.indexOf(a.jlpt) - JLPT_ORDER.indexOf(b.jlpt)
    );
  }, [analysis, studyStatuses, settings.hideKnown, settings.groupMode, selectedJlpt, statusFilter, searchQuery]);

  const filteredBasic = useMemo(() => {
    if (!analysis) return [];
    return analysis.basicParticles.filter(matchesFilters);
  }, [analysis, studyStatuses, settings.hideKnown, selectedJlpt, statusFilter, searchQuery]);

  const toggleStatus = (key: string, target: StudyStatus, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const cur = studyStatuses[key] || 'none';
    onSetStudyStatus(key, cur === target ? 'none' : target);
  };

  // Detail View Mode with Instant Grammar Quiz + Pronunciation + Add to FSRS-5 Deck!
  if (activeGrammarKey) {
    const activeFromPage =
      analysis?.grammarPoints.find((g) => g.key === activeGrammarKey) ||
      analysis?.basicParticles.find((g) => g.key === activeGrammarKey);
    const st = studyStatuses[activeGrammarKey] || 'none';
    const srcKey = `grammar:${activeGrammarKey}`;
    const isMined = minedKeys.has(srcKey);
    const isAnkiAdded = Boolean(ankiAddedKeys?.has(srcKey));
    const isAnkiPending = Boolean(ankiPendingKeys?.has(srcKey));

    const handleMineCurrent = (target: 'local' | 'anki' | 'both' = 'local') => {
      onMineGrammar(
        {
          key: activeGrammarKey,
          headword: detail?.headword || activeFromPage?.headword || activeGrammarKey,
          reading: detail?.reading || activeFromPage?.reading || '',
          jlpt: detail?.jlpt || activeFromPage?.jlpt || 'other',
          meaning: activeFromPage?.shortMeaning || '',
          sentenceJp: activeFromPage?.occurrences[0]?.sentenceText || '',
        },
        target
      );
    };

    return (
      <aside className="grammar-sidebar">
        <div className="detail-top-bar">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onSelectGrammar(null)}
          >
            <ArrowLeft size={15} />
            <span>{t('backToList')}</span>
          </button>

          <div className="status-action-group">
            <button
              type="button"
              className={`status-chip ${showQuiz ? 'active-saved' : ''}`}
              onClick={() => setShowQuiz((v) => !v)}
              title={isVi ? 'Làm Quiz ôn ngay ngữ pháp này' : 'Practice quick grammar quiz'}
            >
              <Brain size={13} />
              <span>Quiz</span>
            </button>
            <button
              type="button"
              className={`status-chip ${isMined ? 'active-known' : ''}`}
              onClick={() => handleMineCurrent('local')}
              title={isVi ? 'Thêm vào Deck FSRS-6' : 'Add to FSRS-6 Deck'}
            >
              <PlusCircle size={13} />
              <span>{isMined ? 'Deck ✓' : '+ Deck'}</span>
            </button>
            {settings.ankiConnect?.enabled && (
              <button
                type="button"
                className={`status-chip anki-push-chip ${isAnkiAdded ? 'anki-added' : ''}`}
                disabled={isAnkiPending}
                onClick={() => handleMineCurrent('anki')}
                title={isVi ? 'Đẩy trực tiếp sang Anki Desktop' : 'Push directly to external Anki'}
              >
                {isAnkiPending ? (
                  <Loader2 size={13} className="spin" />
                ) : isAnkiAdded ? (
                  <Check size={13} />
                ) : (
                  <PlusCircle size={13} />
                )}
                <span>
                  {isAnkiPending
                    ? '...'
                    : isAnkiAdded
                      ? isVi
                        ? 'Đã add Anki'
                        : 'Anki ✓'
                      : '+ Anki'}
                </span>
              </button>
            )}
            <button
              type="button"
              className={`status-chip ${st === 'known' ? 'active-known' : ''}`}
              onClick={() => toggleStatus(activeGrammarKey, 'known')}
              title={t('statusKnown')}
            >
              <Check size={13} />
            </button>
            <button
              type="button"
              className={`status-chip ${st === 'learning' ? 'active-learning' : ''}`}
              onClick={() => toggleStatus(activeGrammarKey, 'learning')}
              title={t('statusLearning')}
            >
              <Star size={13} />
            </button>
          </div>
        </div>

        <div className="detail-scroll">
          <div className="detail-head-card">
            <div className="detail-head-row">
              <div className="detail-title-audio">
                <h2 className="detail-headword">{detail?.headword || activeGrammarKey}</h2>
                <SpeakButton
                  text={detail?.headword || activeGrammarKey}
                  reading={detail?.reading}
                  isSingleWord
                  size={14}
                  title={isVi ? 'Đọc / Dừng phát âm' : 'Play / Stop pronunciation'}
                />
              </div>
              {(detail?.jlpt || activeFromPage?.jlpt) && (
                <span
                  className={`jlpt-badge jlpt-${(detail?.jlpt || activeFromPage?.jlpt || 'other').toLowerCase()}`}
                >
                  {(detail?.jlpt || activeFromPage?.jlpt) === 'other'
                    ? t('jlptOther')
                    : detail?.jlpt || activeFromPage?.jlpt}
                </span>
              )}
            </div>
            {detail?.reading && <div className="detail-reading">{detail.reading}</div>}

            {activeFromPage && activeFromPage.occurrences.length > 0 && (
              <div className="detail-page-contexts">
                {activeFromPage.occurrences.map((occ) => (
                  <div key={occ.id} className="context-quote">
                    {renderHighlightedSentence(occ.sentenceText, occ.startOffset, occ.endOffset)}
                    <SpeakButton
                      text={occ.sentenceText}
                      size={12}
                      style={{ marginLeft: 6 }}
                      title={isVi ? 'Nghe / Dừng cả câu' : 'Play / Stop sentence'}
                    />
                    {occ.normalizedFrom && (
                      <span className="norm-pill">
                        {occ.matchedText} → {occ.normalizedFrom}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Instant Grammar Quiz Panel right when inspecting any grammar point! */}
          {detail && showQuiz && (
            <GrammarQuizPanel
              detail={detail}
              pageItem={activeFromPage}
              siblingPool={analysis?.grammarPoints || []}
              language={settings.language}
              alreadyMined={isMined}
              onAddToDeck={handleMineCurrent}
              onCompanionReact={onCompanionReact}
            />
          )}

          {loadingDetail ? (
            <div className="sidebar-loading">
              <Loader2 size={20} className="spin" />
              <span>{isVi ? 'Đang tải...' : 'Loading...'}</span>
            </div>
          ) : detail ? (
            <>
              {!showQuiz && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm quiz-launch-banner"
                  onClick={() => setShowQuiz(true)}
                >
                  <Brain size={14} />
                  <span>
                    {isVi
                      ? `Làm Quiz ôn ngay mẫu "${detail.headword}"`
                      : `Take Quick Recall Quiz for "${detail.headword}"`}
                  </span>
                </button>
              )}
              <BunproGrammarCard
                detail={detail}
                settings={settings}
                ankiAddedKeys={ankiAddedKeys}
                ankiPendingKeys={ankiPendingKeys}
                onNavigateQuery={(q) => onSelectGrammar(q)}
                onMineExample={(ex) =>
                  onMineGrammar(
                    {
                      key: ex.key,
                      headword: ex.headword,
                      reading: ex.reading,
                      jlpt: ex.jlpt,
                      meaning: ex.meaning,
                      sentenceJp: ex.sentenceJp,
                    },
                    ex.target
                  )
                }
              />
            </>
          ) : (
            <div className="sidebar-empty">Entry not found in dictionary.</div>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside className="grammar-sidebar">
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <div className="sidebar-title">
            <Sparkles size={16} />
            <h2>{t('pageGrammarAnalysis')}</h2>
          </div>
          {analysis && !analyzing && (
            <span className="analysis-speed">{analysis.elapsedMs}ms</span>
          )}
        </div>

        <div className="summary-metrics">
          <div className="metric-box">
            <span className="metric-val">{filteredGrammar.length}</span>
            <span className="metric-lbl">{t('uniqueGrammar')}</span>
          </div>
          <div className="metric-box">
            <span className="metric-val">{analysis?.totalMatches ?? 0}</span>
            <span className="metric-lbl">{t('totalHits')}</span>
          </div>
        </div>

        <div className="jlpt-filter-row">
          {JLPT_ORDER.map((lvl) => {
            const count = analysis?.jlptCounts[lvl] ?? 0;
            const active = selectedJlpt.has(lvl);
            return (
              <button
                key={lvl}
                type="button"
                className={`jlpt-pill jlpt-${lvl.toLowerCase()} ${active ? 'selected' : ''} ${
                  count === 0 ? 'zero' : ''
                }`}
                onClick={() => onToggleJlpt(lvl)}
              >
                <span>{lvl === 'other' ? t('jlptOther') : lvl}</span>
                <strong>{count}</strong>
              </button>
            );
          })}
        </div>

        <div className="sidebar-search">
          <Search size={14} />
          <input
            type="text"
            placeholder={t('searchGrammar')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button type="button" className="clear-search" onClick={() => setSearchQuery('')}>
              <X size={13} />
            </button>
          )}
        </div>

        <div className="sidebar-controls-row">
          <select
            className="mini-select"
            value={statusFilter}
            onChange={(e) =>
              onChangeStatusFilter(
                e.target.value as 'all' | 'unmarked' | 'learning' | 'saved' | 'known'
              )
            }
          >
            <option value="all">{t('filterAll')}</option>
            <option value="unmarked">{t('filterUnmarked')}</option>
            <option value="learning">{t('filterLearning')}</option>
            <option value="saved">{t('filterSaved')}</option>
            <option value="known">{t('filterKnown')}</option>
          </select>

          <button
            type="button"
            className={`mini-toggle ${settings.hideKnown ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ hideKnown: !settings.hideKnown })}
            title={t('hideKnownLabel')}
          >
            <EyeOff size={12} />
            <span>{t('hideKnown')}</span>
          </button>

          <button
            type="button"
            className={`mini-toggle ${settings.groupMode === 'order' ? 'active' : ''}`}
            onClick={() =>
              onUpdateSettings({
                groupMode: settings.groupMode === 'grouped' ? 'order' : 'grouped',
              })
            }
          >
            {settings.groupMode === 'grouped' ? t('groupByPoint') : t('sortByOrder')}
          </button>
        </div>
      </div>

      <div className="sidebar-list">
        {!dictReady ? (
          <div className="sidebar-loading">
            <Loader2 size={20} className="spin" />
            <span>{t('dictLoading')}</span>
          </div>
        ) : analyzing ? (
          <div className="sidebar-loading">
            <Loader2 size={18} className="spin" />
            <span>{t('analyzingPage')}</span>
          </div>
        ) : (
          <>
            {filteredGrammar.length === 0 ? (
              <div className="sidebar-empty">{t('noGrammarOnPage')}</div>
            ) : (
              filteredGrammar.map((gp) => {
                const st = studyStatuses[gp.key] || 'none';
                const firstOcc = gp.occurrences[0];
                const isMined = minedKeys.has(`grammar:${gp.key}`);
                return (
                  <div
                    key={gp.key}
                    className={`grammar-card status-${st}`}
                    onClick={() => onSelectGrammar(gp.key)}
                  >
                    <div className="grammar-card-head">
                      <div className="grammar-card-title-group">
                        <span className="grammar-headword">{gp.headword}</span>
                        <SpeakButton
                          text={gp.headword}
                          reading={gp.reading}
                          isSingleWord
                          size={12}
                          stopPropagation
                          title={isVi ? 'Đọc / Dừng phát âm' : 'Play / Stop pronunciation'}
                        />
                        {gp.reading && gp.reading !== gp.headword && (
                          <span className="grammar-reading">{gp.reading}</span>
                        )}
                      </div>
                      <div className="grammar-card-badges">
                        <span className={`jlpt-badge jlpt-${gp.jlpt.toLowerCase()}`}>
                          {gp.jlpt === 'other' ? t('jlptOther') : gp.jlpt}
                        </span>
                        {gp.occurrences.length > 1 && (
                          <span className="occ-count">×{gp.occurrences.length}</span>
                        )}
                      </div>
                    </div>

                    {gp.shortMeaning && <p className="grammar-meaning">{gp.shortMeaning}</p>}

                    {firstOcc && (
                      <div className="grammar-snippet">
                        {renderHighlightedSentence(
                          firstOcc.sentenceText,
                          firstOcc.startOffset,
                          firstOcc.endOffset
                        )}
                        {firstOcc.normalizedFrom && (
                          <span className="norm-pill">
                            {firstOcc.matchedText} → {firstOcc.normalizedFrom}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="grammar-card-footer">
                      <div className="card-sources">
                        {gp.sources.slice(0, 2).join(' • ')}
                        {gp.sources.length > 2 ? ` +${gp.sources.length - 2}` : ''}
                      </div>
                      <div className="card-actions">
                        <button
                          type="button"
                          className={`mini-deck-btn ${isMined ? 'mined' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMineGrammar({
                              key: gp.key,
                              headword: gp.headword,
                              reading: gp.reading,
                              jlpt: gp.jlpt,
                              meaning: gp.shortMeaning,
                              sentenceJp: firstOcc?.sentenceText,
                            });
                          }}
                          title={isVi ? 'Thêm vào Deck FSRS-5' : 'Add to FSRS-5 Deck'}
                        >
                          <PlusCircle size={12} />
                          <span>{isMined ? '✓' : 'Deck'}</span>
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'known' ? 'active-known' : ''}`}
                          onClick={(e) => toggleStatus(gp.key, 'known', e)}
                          title={t('statusKnown')}
                        >
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'learning' ? 'active-learning' : ''}`}
                          onClick={(e) => toggleStatus(gp.key, 'learning', e)}
                          title={t('statusLearning')}
                        >
                          <Star size={13} />
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'saved' ? 'active-saved' : ''}`}
                          onClick={(e) => toggleStatus(gp.key, 'saved', e)}
                          title={t('statusSaved')}
                        >
                          <Bookmark size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {analysis && analysis.basicParticles.length > 0 && (
              <div className="basic-particles-section">
                <button
                  type="button"
                  className="basic-particles-toggle"
                  onClick={() => {
                    const next = !basicOpen;
                    setBasicOpen(next);
                    if (next !== settings.showBasicParticles) {
                      onUpdateSettings({ showBasicParticles: next });
                    }
                  }}
                >
                  {basicOpen || settings.showBasicParticles ? (
                    <ChevronDown size={15} />
                  ) : (
                    <ChevronRight size={15} />
                  )}
                  <span>
                    {t('basicParticlesGroup')} ({filteredBasic.length})
                  </span>
                </button>

                {(basicOpen || settings.showBasicParticles) && (
                  <div className="basic-particles-chips">
                    {filteredBasic.map((bp) => (
                      <button
                        key={bp.key}
                        type="button"
                        className="particle-chip"
                        onClick={() => onSelectGrammar(bp.key)}
                        title={bp.shortMeaning}
                      >
                        <span className="particle-hw">{bp.headword}</span>
                        <span className="particle-cnt">×{bp.occurrences.length}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {searchQuery.trim().length > 0 && globalResults.length > 0 && (
              <div className="global-search-section">
                <div className="global-search-heading">{t('globalSearchResults')}</div>
                {globalResults.map((item) => (
                  <div
                    key={`global-${item.key}`}
                    className="grammar-card global-card"
                    onClick={() => onSelectGrammar(item.key)}
                  >
                    <div className="grammar-card-head">
                      <span className="grammar-headword">{item.headword}</span>
                      <span className={`jlpt-badge jlpt-${item.jlpt.toLowerCase()}`}>
                        {item.jlpt === 'other' ? t('jlptOther') : item.jlpt}
                      </span>
                    </div>
                    {item.shortMeaning && <p className="grammar-meaning">{item.shortMeaning}</p>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
