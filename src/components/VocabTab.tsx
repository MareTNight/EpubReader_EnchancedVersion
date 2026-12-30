import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookA,
  Check,
  EyeOff,
  Loader2,
  PenTool,
  PlusCircle,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  JlptLevel,
  PageVocabAnalysisResult,
  StudyStatus,
  VocabEntryResult,
} from '../types';
import { useT } from '../i18n';
import { SpeakButton } from './SpeakButton';
import { KanjiWritingPanel } from './KanjiWritingPanel';
import { extractFocusedSentence } from '../utils/contextSnippet';

interface VocabTabProps {
  settings: AppSettings;
  vocabAnalysis: PageVocabAnalysisResult | null;
  analyzing: boolean;
  dictReady: boolean;
  vocabStatuses: Record<string, StudyStatus>;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onSetVocabStatus: (vocabId: string, status: StudyStatus) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onMineVocab: (v: VocabEntryResult, target?: 'local' | 'anki' | 'both') => void;
}

const JLPT_ORDER: JlptLevel[] = ['N1', 'N2', 'N3', 'N4', 'N5', 'other'];

function highlightTerm(text: string, term: string) {
  if (!term) return text;
  const idx = text.indexOf(term);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <strong className="snippet-hit">{text.slice(idx, idx + term.length)}</strong>
      {text.slice(idx + term.length)}
    </>
  );
}

export const VocabTab: React.FC<VocabTabProps> = ({
  settings,
  vocabAnalysis,
  analyzing,
  dictReady,
  vocabStatuses,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onSetVocabStatus,
  onUpdateSettings,
  onMineVocab,
}) => {
  const t = useT(settings.language);
  const [selectedJlpt, setSelectedJlpt] = useState<Set<JlptLevel>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'learning' | 'saved' | 'known'>('all');
  const [commonOnly, setCommonOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeVocab, setActiveVocab] = useState<VocabEntryResult | null>(null);
  const [writingChar, setWritingChar] = useState<string | null>(null);
  const [showWritingStudio, setShowWritingStudio] = useState(false);
  const [globalResults, setGlobalResults] = useState<VocabEntryResult[]>([]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !dictReady) {
      setGlobalResults([]);
      return;
    }
    const timer = setTimeout(() => {
      window.desktopApi.searchVocab(q, 18).then(setGlobalResults).catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, dictReady]);

  const toggleJlpt = (lvl: JlptLevel) => {
    setSelectedJlpt((prev) => {
      const next = new Set(prev);
      if (next.has(lvl)) next.delete(lvl);
      else next.add(lvl);
      return next;
    });
  };

  const toggleStatus = (id: string, target: StudyStatus, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const cur = vocabStatuses[id] || 'none';
    onSetVocabStatus(id, cur === target ? 'none' : target);
  };

  const filteredVocab = useMemo(() => {
    if (!vocabAnalysis) return [];
    const q = searchQuery.trim().toLowerCase();
    return vocabAnalysis.vocabItems
      .filter((v) => {
        const st = vocabStatuses[v.id] || 'none';
        if (settings.hideKnownVocab && st === 'known' && statusFilter !== 'known') return false;
        if (commonOnly && !v.common) return false;
        if (selectedJlpt.size > 0 && !selectedJlpt.has(v.jlpt)) return false;
        if (statusFilter === 'unmarked' && st !== 'none') return false;
        if (statusFilter === 'learning' && st !== 'learning') return false;
        if (statusFilter === 'saved' && st !== 'saved') return false;
        if (statusFilter === 'known' && st !== 'known') return false;
        if (q) {
          const hit =
            v.headword.toLowerCase().includes(q) ||
            v.reading.toLowerCase().includes(q) ||
            v.senses.some((s) => s.glosses.some((g) => g.toLowerCase().includes(q)));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => JLPT_ORDER.indexOf(a.jlpt) - JLPT_ORDER.indexOf(b.jlpt));
  }, [vocabAnalysis, vocabStatuses, settings.hideKnownVocab, commonOnly, selectedJlpt, statusFilter, searchQuery]);

  if (activeVocab) {
    const st = vocabStatuses[activeVocab.id] || 'none';
    const srcKey = `vocab:${activeVocab.id}`;
    const isMined = minedKeys.has(srcKey);
    const isAnkiAdded = Boolean(ankiAddedKeys?.has(srcKey));
    const isAnkiPending = Boolean(ankiPendingKeys?.has(srcKey));
    return (
      <div className="sidebar-tab-body">
        <div className="detail-top-bar">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setActiveVocab(null)}
          >
            <ArrowLeft size={15} />
            <span>{t('backToList')}</span>
          </button>

          <div className="status-action-group">
            <button
              type="button"
              className={`status-chip ${isMined ? 'active-known' : ''}`}
              onClick={() => onMineVocab(activeVocab, 'local')}
            >
              <PlusCircle size={13} />
              <span>{isMined ? 'Deck ✓' : '+ Deck'}</span>
            </button>
            {settings.ankiConnect?.enabled && (
              <button
                type="button"
                className={`status-chip anki-push-chip ${isAnkiAdded ? 'anki-added' : ''}`}
                disabled={isAnkiPending}
                onClick={() => onMineVocab(activeVocab, 'anki')}
                title="Push directly to external Anki via AnkiConnect"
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
                      ? settings.language === 'vi'
                        ? 'Đã add Anki'
                        : 'Anki ✓'
                      : '+ Anki'}
                </span>
              </button>
            )}
            <button
              type="button"
              className={`status-chip ${st === 'known' ? 'active-known' : ''}`}
              onClick={() => toggleStatus(activeVocab.id, 'known')}
            >
              <Check size={13} />
            </button>
            <button
              type="button"
              className={`status-chip ${st === 'learning' ? 'active-learning' : ''}`}
              onClick={() => toggleStatus(activeVocab.id, 'learning')}
            >
              <Star size={13} />
            </button>
          </div>
        </div>

        <div className="detail-scroll">
          <div className="detail-head-card">
            <div className="detail-head-row">
              <div className="detail-title-audio">
                <h2 className="detail-headword">{activeVocab.headword}</h2>
                <SpeakButton
                  text={activeVocab.headword}
                  reading={activeVocab.reading}
                  isSingleWord
                  size={14}
                />
              </div>
              <span className={`jlpt-badge jlpt-${activeVocab.jlpt.toLowerCase()}`}>
                {activeVocab.jlpt === 'other' ? t('jlptOther') : activeVocab.jlpt}
              </span>
            </div>
            <div className="vocab-detail-meta-row">
              {activeVocab.reading && <span className="detail-reading">【{activeVocab.reading}】</span>}
              {activeVocab.common && <span className="common-pill">{t('commonBadge')}</span>}
              {activeVocab.pitch.length > 0 && (
                <span className="pitch-pill">
                  {t('pitchAccentLabel')} [{activeVocab.pitch.join(', ')}]
                </span>
              )}
            </div>

            <ol className="popup-senses" style={{ marginTop: 10 }}>
              {activeVocab.senses.map((s, idx) => (
                <li key={idx}>
                  {s.pos.length > 0 && <span className="pos-tag">{s.pos.join(', ')}</span>}
                  <span>{s.glosses.join('; ')}</span>
                </li>
              ))}
            </ol>
          </div>

          {activeVocab.occurrences.length > 0 && (
            <div className="detail-section-box">
              <div className="popup-sub-heading">{t('inThisPageHeading')}</div>
              {activeVocab.occurrences.map((occ, idx) => {
                const snippet = extractFocusedSentence(occ.sentenceText, occ.surface, 50).text;
                return (
                  <div key={idx} className="context-quote">
                    {highlightTerm(snippet, occ.surface)}
                    <SpeakButton text={snippet} size={12} style={{ marginLeft: 6 }} />
                  </div>
                );
              })}
            </div>
          )}

          <div className="detail-section-box">
            <div className="popup-sub-heading">{t('realExamplesHeading')}</div>
            {activeVocab.examples.length > 0 ? (
              activeVocab.examples.map((ex, idx) => (
                <div key={idx} className="popup-example-item">
                  <div className="popup-example-jp">
                    {highlightTerm(ex.jp, ex.highlightTerm)}
                    <SpeakButton text={ex.jp} size={12} style={{ marginLeft: 6 }} />
                  </div>
                  {ex.en && <div className="popup-example-en">{ex.en}</div>}
                </div>
              ))
            ) : (
              <div className="muted-note">{t('noExamplesFound')}</div>
            )}
          </div>

          <div className="detail-section-box">
            <div className="popup-sub-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>
                {settings.language === 'vi'
                  ? '✍️ Cách viết, Thứ tự nét & Cách nhận diện'
                  : '✍️ Stroke Order & Recognition'}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowWritingStudio((v) => !v)}
              >
                <PenTool size={12} />
                <span>
                  {showWritingStudio
                    ? settings.language === 'vi'
                      ? 'Thu gọn'
                      : 'Hide'
                    : settings.language === 'vi'
                      ? 'Mở bảng viết'
                      : 'Open Studio'}
                </span>
              </button>
            </div>
            {showWritingStudio && (
              <KanjiWritingPanel
                word={activeVocab.headword || activeVocab.reading}
                initialChar={writingChar || undefined}
                language={settings.language}
                compact
                onClose={() => setShowWritingStudio(false)}
              />
            )}
          </div>

          {activeVocab.kanjiBreakdown.length > 0 && (
            <div className="detail-section-box">
              <div className="popup-sub-heading">{t('kanjiBreakdownHeading')}</div>
              <div className="kanji-detail-list">
                {activeVocab.kanjiBreakdown.map((k) => (
                  <button
                    key={k.char}
                    type="button"
                    className="kanji-detail-row kanji-detail-clickable"
                    onClick={() => {
                      setWritingChar(k.char);
                      setShowWritingStudio(true);
                    }}
                  >
                    <div className="kanji-big">{k.char}</div>
                    <div className="kanji-info">
                      <div className="kanji-meanings-line">
                        <strong>{k.meanings.join(', ')}</strong>
                        {k.jlpt && <span className={`jlpt-badge jlpt-${k.jlpt.toLowerCase()}`}>{k.jlpt}</span>}
                      </div>
                      <div className="kanji-readings-line">
                        {k.on && <span>On: {k.on}</span>}
                        {k.kun && <span>Kun: {k.kun}</span>}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="sidebar-tab-body">
      <div className="sidebar-header">
        <div className="sidebar-title-row">
          <div className="sidebar-title">
            <BookA size={16} />
            <h2>{t('pageVocabTitle')}</h2>
          </div>
          {vocabAnalysis && !analyzing && (
            <span className="analysis-speed">{vocabAnalysis.elapsedMs}ms</span>
          )}
        </div>

        <div className="summary-metrics">
          <div className="metric-box">
            <span className="metric-val">{filteredVocab.length}</span>
            <span className="metric-lbl">{t('uniqueVocab')}</span>
          </div>
          <div className="metric-box">
            <span className="metric-val">{vocabAnalysis?.totalVocabHits ?? 0}</span>
            <span className="metric-lbl">{t('totalHits')}</span>
          </div>
        </div>

        <div className="jlpt-filter-row">
          {JLPT_ORDER.map((lvl) => {
            const count = vocabAnalysis?.jlptCounts[lvl] ?? 0;
            const active = selectedJlpt.has(lvl);
            return (
              <button
                key={lvl}
                type="button"
                className={`jlpt-pill jlpt-${lvl.toLowerCase()} ${active ? 'selected' : ''} ${
                  count === 0 ? 'zero' : ''
                }`}
                onClick={() => toggleJlpt(lvl)}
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
            placeholder={t('searchVocabPlaceholder')}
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
              setStatusFilter(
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
            className={`mini-toggle ${settings.hideKnownVocab ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ hideKnownVocab: !settings.hideKnownVocab })}
          >
            <EyeOff size={12} />
            <span>{t('hideKnown')}</span>
          </button>

          <button
            type="button"
            className={`mini-toggle ${commonOnly ? 'active' : ''}`}
            onClick={() => setCommonOnly((v) => !v)}
          >
            {t('commonOnly')}
          </button>
        </div>

        <div className="shift-tip-bar">{t('shiftHoverHint')}</div>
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
            {filteredVocab.length === 0 ? (
              <div className="sidebar-empty">{t('noVocabOnPage')}</div>
            ) : (
              filteredVocab.map((v) => {
                const st = vocabStatuses[v.id] || 'none';
                const isMined = minedKeys.has(`vocab:${v.id}`);
                const topGloss = v.senses[0]?.glosses.slice(0, 3).join('; ') || '';
                const firstEx = v.examples[0];
                return (
                  <div
                    key={v.id}
                    className={`grammar-card status-${st}`}
                    onClick={() => setActiveVocab(v)}
                  >
                    <div className="grammar-card-head">
                      <div className="grammar-card-title-group">
                        <span className="grammar-headword">{v.headword}</span>
                        <SpeakButton
                          text={v.headword}
                          reading={v.reading}
                          isSingleWord
                          size={12}
                          stopPropagation
                        />
                        {v.reading && v.reading !== v.headword && (
                          <span className="grammar-reading">{v.reading}</span>
                        )}
                      </div>
                      <div className="grammar-card-badges">
                        <span className={`jlpt-badge jlpt-${v.jlpt.toLowerCase()}`}>
                          {v.jlpt === 'other' ? t('jlptOther') : v.jlpt}
                        </span>
                        {v.pitch.length > 0 && (
                          <span className="pitch-pill-sm">[{v.pitch[0]}]</span>
                        )}
                      </div>
                    </div>

                    {topGloss && <p className="grammar-meaning">{topGloss}</p>}

                    {firstEx && (
                      <div className="vocab-card-example">
                        <div className="vocab-ex-jp">
                          {highlightTerm(firstEx.jp, firstEx.highlightTerm)}
                        </div>
                        {firstEx.en && <div className="vocab-ex-en">{firstEx.en}</div>}
                      </div>
                    )}

                    <div className="grammar-card-footer">
                      <div className="card-sources">
                        {v.common ? 'Common • ' : ''}
                        {v.examples.length > 0 ? `${v.examples.length} examples` : ''}
                      </div>
                      <div className="card-actions">
                        <button
                          type="button"
                          className={`mini-deck-btn ${isMined ? 'mined' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMineVocab(v);
                          }}
                          title="Add to FSRS-5 Deck"
                        >
                          <PlusCircle size={12} />
                          <span>{isMined ? '✓' : 'Deck'}</span>
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'known' ? 'active-known' : ''}`}
                          onClick={(e) => toggleStatus(v.id, 'known', e)}
                          title={t('statusKnown')}
                        >
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'learning' ? 'active-learning' : ''}`}
                          onClick={(e) => toggleStatus(v.id, 'learning', e)}
                          title={t('statusLearning')}
                        >
                          <Star size={13} />
                        </button>
                        <button
                          type="button"
                          className={`mini-status-btn ${st === 'saved' ? 'active-saved' : ''}`}
                          onClick={(e) => toggleStatus(v.id, 'saved', e)}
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

            {searchQuery.trim().length > 0 && globalResults.length > 0 && (
              <div className="global-search-section">
                <div className="global-search-heading">{t('globalSearchResults')}</div>
                {globalResults.map((v) => (
                  <div
                    key={`gvoc-${v.id}`}
                    className="grammar-card"
                    onClick={() => setActiveVocab(v)}
                  >
                    <div className="grammar-card-head">
                      <div className="grammar-card-title-group">
                        <span className="grammar-headword">{v.headword}</span>
                        {v.reading && <span className="grammar-reading">{v.reading}</span>}
                      </div>
                      <span className={`jlpt-badge jlpt-${v.jlpt.toLowerCase()}`}>
                        {v.jlpt === 'other' ? t('jlptOther') : v.jlpt}
                      </span>
                    </div>
                    <p className="grammar-meaning">
                      {v.senses[0]?.glosses.slice(0, 3).join('; ')}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
