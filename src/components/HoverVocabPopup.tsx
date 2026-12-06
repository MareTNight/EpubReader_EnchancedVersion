import React, { useMemo } from 'react';
import { Bookmark, BookOpen, Check, Languages, PlusCircle, Sparkles, Star, X } from 'lucide-react';
import type { AppSettings, HoverLookupMatch, HoverLookupResult, StudyStatus } from '../types';
import { useT } from '../i18n';
import { SpeakButton } from './SpeakButton';

interface HoverVocabPopupProps {
  result: HoverLookupResult;
  anchorRect: DOMRect;
  contextSentence: string;
  settings: AppSettings;
  vocabStatuses: Record<string, StudyStatus>;
  minedKeys: Set<string>;
  asSheet?: boolean;
  onSetVocabStatus: (vocabId: string, status: StudyStatus) => void;
  onMineHoverMatch: (match: HoverLookupMatch, contextSentence: string) => void;
  onOpenGrammar: (grammarKey: string) => void;
  onTranslateSentence: (sentence: string) => void;
  onClose: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

function highlightTermInSentence(sentence: string, term: string) {
  if (!term) return sentence;
  const idx = sentence.indexOf(term);
  if (idx < 0) return sentence;
  return (
    <>
      {sentence.slice(0, idx)}
      <strong className="example-hit">{sentence.slice(idx, idx + term.length)}</strong>
      {sentence.slice(idx + term.length)}
    </>
  );
}

export const HoverVocabPopup: React.FC<HoverVocabPopupProps> = ({
  result,
  anchorRect,
  contextSentence,
  settings,
  vocabStatuses,
  minedKeys,
  asSheet = false,
  onSetVocabStatus,
  onMineHoverMatch,
  onOpenGrammar,
  onTranslateSentence,
  onClose,
  onMouseEnter,
  onMouseLeave,
}) => {
  const t = useT(settings.language);

  const posStyle = useMemo<React.CSSProperties>(() => {
    const popupW = 435;
    const popupMaxH = 460;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 12;

    let left = anchorRect.left;
    if (left + popupW > vw - 16) left = Math.max(12, vw - popupW - 16);
    if (left < 12) left = 12;

    let top = anchorRect.bottom + gap;
    if (top + popupMaxH > vh - 16) {
      const aboveTop = anchorRect.top - popupMaxH - gap;
      top = aboveTop > 12 ? aboveTop : Math.max(12, vh - popupMaxH - 16);
    }

    return {
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${popupW}px`,
      maxHeight: `${popupMaxH}px`,
    };
  }, [anchorRect]);

  const toggleStatus = (id: string, target: StudyStatus) => {
    const cur = vocabStatuses[id] || 'none';
    onSetVocabStatus(id, cur === target ? 'none' : target);
  };

  return (
    <div
      className={asSheet ? 'hover-vocab-popup hover-vocab-sheet' : 'hover-vocab-popup'}
      style={asSheet ? undefined : posStyle}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => e.stopPropagation()}
    >
      {!asSheet && (
        <div className="popup-topbar">
          <span className="popup-topbar-label">
            <Sparkles size={13} />
            <span>JMdict + Tatoeba + Pitch</span>
          </span>
          <div className="popup-topbar-actions">
            {contextSentence && (
              <button
                type="button"
                className="popup-mini-btn"
                onClick={() => onTranslateSentence(contextSentence)}
                title={t('translateParagraphBtn')}
              >
                <Languages size={13} />
                <span>{(settings.translationTargetLang || 'vi').toUpperCase()}</span>
              </button>
            )}
            <button type="button" className="popup-close-btn" onClick={onClose} title={t('close')}>
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {asSheet && contextSentence && (
        <div className="sheet-context-bar">
          <span className="sheet-context-text">{contextSentence}</span>
          <button
            type="button"
            className="popup-mini-btn"
            onClick={() => onTranslateSentence(contextSentence)}
          >
            <Languages size={13} />
            <span>{(settings.translationTargetLang || 'vi').toUpperCase()}</span>
          </button>
        </div>
      )}

      <div className="popup-scroll">
        {result.grammarHint && (
          <div className="popup-grammar-banner">
            <div className="popup-grammar-info">
              <span className="popup-grammar-label">{t('grammarMatchBanner')}:</span>
              <strong>{result.grammarHint.headword}</strong>
              <span className={`jlpt-badge jlpt-${result.grammarHint.jlpt.toLowerCase()}`}>
                {result.grammarHint.jlpt === 'other' ? t('jlptOther') : result.grammarHint.jlpt}
              </span>
            </div>
            {result.grammarHint.shortMeaning && (
              <div className="popup-grammar-meaning">{result.grammarHint.shortMeaning}</div>
            )}
            <button
              type="button"
              className="popup-grammar-open-btn"
              onClick={() => {
                onOpenGrammar(result.grammarHint!.key);
                onClose();
              }}
            >
              <BookOpen size={12} />
              <span>{t('openInGrammarTab')}</span>
            </button>
          </div>
        )}

        {result.matches.map((m, idx) => {
          const st = vocabStatuses[m.id] || 'none';
          const isMined = minedKeys.has(`vocab:${m.id}`);
          return (
            <div key={m.id} className={`popup-entry ${idx > 0 ? 'popup-entry-sep' : ''}`}>
              <div className="popup-entry-head">
                <div className="popup-word-block">
                  <div className="popup-headword-row">
                    <span className="popup-headword">{m.headword}</span>
                    <SpeakButton
                      text={m.headword}
                      reading={m.reading}
                      isSingleWord
                      size={13}
                      title="Play / Stop pronunciation"
                    />
                    {m.reading && m.reading !== m.headword && (
                      <span className="popup-reading">【{m.reading}】</span>
                    )}
                  </div>
                  <div className="popup-badges-row">
                    <span className={`jlpt-badge jlpt-${m.jlpt.toLowerCase()}`}>
                      {m.jlpt === 'other' ? t('jlptOther') : m.jlpt}
                    </span>
                    {m.common && <span className="common-pill">{t('commonBadge')}</span>}
                    {m.pitch.length > 0 && (
                      <span className="pitch-pill">
                        {t('pitchAccentLabel')} [{m.pitch.slice(0, 3).join(',')}]
                      </span>
                    )}
                    {m.deinflectedFrom && (
                      <span className="norm-pill">
                        {m.matchedSurface} → {m.deinflectedFrom}
                      </span>
                    )}
                  </div>
                </div>

                <div className="card-actions">
                  <button
                    type="button"
                    className={`mini-deck-btn ${isMined ? 'mined' : ''}`}
                    onClick={() => onMineHoverMatch(m, contextSentence)}
                    title="Add to FSRS-5 Deck"
                  >
                    <PlusCircle size={12} />
                    <span>{isMined ? '✓' : 'Deck'}</span>
                  </button>
                  <button
                    type="button"
                    className={`mini-status-btn ${st === 'known' ? 'active-known' : ''}`}
                    onClick={() => toggleStatus(m.id, 'known')}
                    title={t('statusKnown')}
                  >
                    <Check size={12} />
                  </button>
                  <button
                    type="button"
                    className={`mini-status-btn ${st === 'learning' ? 'active-learning' : ''}`}
                    onClick={() => toggleStatus(m.id, 'learning')}
                    title={t('statusLearning')}
                  >
                    <Star size={12} />
                  </button>
                  <button
                    type="button"
                    className={`mini-status-btn ${st === 'saved' ? 'active-saved' : ''}`}
                    onClick={() => toggleStatus(m.id, 'saved')}
                    title={t('statusSaved')}
                  >
                    <Bookmark size={12} />
                  </button>
                </div>
              </div>

              <ol className="popup-senses">
                {m.senses.slice(0, 4).map((s, sIdx) => (
                  <li key={sIdx}>
                    {s.pos.length > 0 && <span className="pos-tag">{s.pos.join(', ')}</span>}
                    <span>{s.glosses.join('; ')}</span>
                  </li>
                ))}
              </ol>

              {m.examples.length > 0 && (
                <div className="popup-examples">
                  <div className="popup-sub-heading">{t('realExamplesHeading')}</div>
                  {m.examples.slice(0, 3).map((ex, eIdx) => (
                    <div key={eIdx} className="popup-example-item">
                      <div className="popup-example-jp">
                        {highlightTermInSentence(ex.jp, ex.highlightTerm)}
                        <SpeakButton
                          text={ex.jp}
                          size={11}
                          style={{ marginLeft: 6 }}
                          title="Listen / Stop example"
                        />
                      </div>
                      {ex.en && <div className="popup-example-en">{ex.en}</div>}
                    </div>
                  ))}
                </div>
              )}

              {idx === 0 && m.kanjiBreakdown.length > 0 && (
                <div className="popup-kanji-strip">
                  {m.kanjiBreakdown.map((k) => (
                    <div key={k.char} className="kanji-mini-chip" title={`${k.on} / ${k.kun}`}>
                      <span className="kanji-char">{k.char}</span>
                      <span className="kanji-mean">{k.meanings.slice(0, 2).join(', ')}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
