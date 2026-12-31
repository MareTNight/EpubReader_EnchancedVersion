import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  GripHorizontal,
  Languages,
  Loader2,
  MousePointerClick,
  PenTool,
  Pin,
  PinOff,
  PlusCircle,
  RotateCcw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { AppSettings, HoverLookupMatch, HoverLookupResult, StudyStatus } from '../types';
import { useT } from '../i18n';
import { SpeakButton } from './SpeakButton';
import { KanjiWritingPanel } from './KanjiWritingPanel';

interface HoverVocabPopupProps {
  result: HoverLookupResult;
  anchorRect: DOMRect;
  contextSentence: string;
  settings: AppSettings;
  vocabStatuses: Record<string, StudyStatus>;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  pinned: boolean;
  lookupTriggerMode: 'click' | 'hover';
  onTogglePinned: () => void;
  onToggleLookupTriggerMode: () => void;
  onSetVocabStatus: (vocabId: string, status: StudyStatus) => void;
  onMineHoverMatch: (
    match: HoverLookupMatch,
    contextSentence: string,
    target?: 'local' | 'anki' | 'both'
  ) => void;
  onOpenGrammar: (grammarKey: string) => void;
  onTranslateSentence: (sentence: string) => void;
  onClose: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const SIZE_STORAGE_KEY = 'ttsu_hover_popup_size_v1';
const POS_STORAGE_KEY = 'ttsu_hover_popup_pos_v2';
const ZOOM_STORAGE_KEY = 'ttsu_hover_popup_zoom_v1';
const DEFAULT_W = 470;
const DEFAULT_H = 500;
const MIN_W = 310;
const MIN_H = 240;
const MIN_ZOOM = 0.75;
const MAX_ZOOM = 1.9;
const MARGIN = 12;

function loadSavedPos(): { left: number; top: number } | null {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { left?: number; top?: number };
      if (typeof p.left === 'number' && typeof p.top === 'number') {
        return { left: p.left, top: p.top };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function savePos(left: number, top: number) {
  try {
    localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({ left: Math.round(left), top: Math.round(top) }));
  } catch {
    // ignore
  }
}

function clampBoxToViewport(left: number, top: number, width: number, height: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(MIN_W, Math.min(width, vw - MARGIN * 2));
  const h = Math.max(MIN_H, Math.min(height, vh - MARGIN * 2));
  const l = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
  const t = Math.max(MARGIN, Math.min(top, vh - h - MARGIN));
  return { left: Math.round(l), top: Math.round(t), width: Math.round(w), height: Math.round(h) };
}

function loadSavedZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_STORAGE_KEY);
    if (raw) {
      const z = Number(raw);
      if (Number.isFinite(z)) return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    }
  } catch {
    // ignore
  }
  return 1.0;
}

function saveZoom(z: number) {
  try {
    localStorage.setItem(ZOOM_STORAGE_KEY, String(Math.round(z * 100) / 100));
  } catch {
    // ignore
  }
}

function loadSavedSize(): { width: number; height: number } {
  try {
    const raw = localStorage.getItem(SIZE_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { width?: number; height?: number };
      if (typeof p.width === 'number' && typeof p.height === 'number') {
        return {
          width: Math.max(MIN_W, Math.min(960, p.width)),
          height: Math.max(MIN_H, Math.min(860, p.height)),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { width: DEFAULT_W, height: DEFAULT_H };
}

function saveSize(width: number, height: number) {
  try {
    localStorage.setItem(SIZE_STORAGE_KEY, JSON.stringify({ width: Math.round(width), height: Math.round(height) }));
  } catch {
    // ignore
  }
}

function computeClampedRect(anchorRect: DOMRect, prefW: number, prefH: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.max(MIN_W, Math.min(prefW, vw - MARGIN * 2));
  const height = Math.max(MIN_H, Math.min(prefH, vh - MARGIN * 2));
  const gap = 12;

  let left = anchorRect.left;
  if (left + width > vw - MARGIN) {
    left = vw - width - MARGIN;
  }
  if (left < MARGIN) left = MARGIN;

  let top = anchorRect.bottom + gap;
  if (top + height > vh - MARGIN) {
    const aboveTop = anchorRect.top - height - gap;
    top = aboveTop >= MARGIN ? aboveTop : Math.max(MARGIN, vh - height - MARGIN);
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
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
  ankiAddedKeys,
  ankiPendingKeys,
  pinned,
  lookupTriggerMode,
  onTogglePinned,
  onToggleLookupTriggerMode,
  onSetVocabStatus,
  onMineHoverMatch,
  onOpenGrammar,
  onTranslateSentence,
  onClose,
  onMouseEnter,
  onMouseLeave,
}) => {
  const t = useT(settings.language);
  const isVi = settings.language === 'vi';

  const [box, setBox] = useState(() => {
    const savedSize = loadSavedSize();
    if (pinned) {
      const savedPos = loadSavedPos();
      if (savedPos) {
        return clampBoxToViewport(savedPos.left, savedPos.top, savedSize.width, savedSize.height);
      }
      // First-time pinned placement: dock cleanly at bottom-left so it avoids covering right sidebar & top text
      return clampBoxToViewport(
        22,
        Math.max(66, window.innerHeight - savedSize.height - 56),
        savedSize.width,
        savedSize.height
      );
    }
    return computeClampedRect(anchorRect, savedSize.width, savedSize.height);
  });
  const [popupZoom, setPopupZoom] = useState<number>(() => loadSavedZoom());
  const [interacting, setInteracting] = useState(false);
  const [writingTarget, setWritingTarget] = useState<{
    matchId: string;
    word: string;
    char?: string;
  } | null>(null);
  const [swapPulse, setSwapPulse] = useState(false);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef(box);
  boxRef.current = box;

  // Native non-passive wheel listener for smooth Ctrl + Mouse Wheel zoom on the lookup popup!
  useEffect(() => {
    const el = popupRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.stopPropagation();
      if (e.ctrlKey) {
        e.preventDefault();
        const step = e.deltaY < 0 ? 0.08 : -0.08;
        setPopupZoom((prev) => {
          const next = Math.round(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev + step)) * 100) / 100;
          saveZoom(next);
          return next;
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // When a new word is looked up:
  // - If pinned (DEFAULT): keep window 100% stationary at user's chosen spot, only swap content smoothly!
  // - If unpinned: float near the newly clicked/hovered word.
  useEffect(() => {
    setWritingTarget(null);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setSwapPulse(true);
    const timer = window.setTimeout(() => setSwapPulse(false), 260);
    if (!pinned) {
      const saved = loadSavedSize();
      setBox(computeClampedRect(anchorRect, saved.width, saved.height));
    }
    return () => window.clearTimeout(timer);
  }, [result, anchorRect, pinned]);

  // Keep popup clamped if window resizes
  useEffect(() => {
    const onWinResize = () => {
      setBox((prev) => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.max(MIN_W, Math.min(prev.width, vw - MARGIN * 2));
        const height = Math.max(MIN_H, Math.min(prev.height, vh - MARGIN * 2));
        const left = Math.max(MARGIN, Math.min(prev.left, vw - width - MARGIN));
        const top = Math.max(MARGIN, Math.min(prev.top, vh - height - MARGIN));
        return { left, top, width, height };
      });
    };
    window.addEventListener('resize', onWinResize);
    return () => window.removeEventListener('resize', onWinResize);
  }, []);

  const startDragMove = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...boxRef.current };
    setInteracting(true);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';

    const onMove = (ev: MouseEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const left = Math.max(MARGIN, Math.min(vw - orig.width - MARGIN, orig.left + (ev.clientX - startX)));
      const top = Math.max(MARGIN, Math.min(vh - orig.height - MARGIN, orig.top + (ev.clientY - startY)));
      const next = { ...orig, left: Math.round(left), top: Math.round(top) };
      setBox(next);
      savePos(next.left, next.top);
    };

    const onUp = () => {
      setInteracting(false);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (dir: ResizeDir) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...boxRef.current };
    setInteracting(true);
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      let { left, top, width, height } = orig;

      if (dir.includes('e')) {
        const maxW = Math.min(960, vw - left - MARGIN);
        width = Math.max(MIN_W, Math.min(maxW, orig.width + dx));
      }
      if (dir.includes('s')) {
        const maxH = Math.min(860, vh - top - MARGIN);
        height = Math.max(MIN_H, Math.min(maxH, orig.height + dy));
      }
      if (dir.includes('w')) {
        const rightEdge = orig.left + orig.width;
        const nextLeft = Math.max(MARGIN, Math.min(rightEdge - MIN_W, orig.left + dx));
        const nextW = Math.min(960, rightEdge - nextLeft);
        left = rightEdge - nextW;
        width = nextW;
      }
      if (dir.includes('n')) {
        const bottomEdge = orig.top + orig.height;
        const nextTop = Math.max(MARGIN, Math.min(bottomEdge - MIN_H, orig.top + dy));
        const nextH = Math.min(860, bottomEdge - nextTop);
        top = bottomEdge - nextH;
        height = nextH;
      }

      const next = {
        left: Math.round(left),
        top: Math.round(top),
        width: Math.round(width),
        height: Math.round(height),
      };
      setBox(next);
      saveSize(next.width, next.height);
      savePos(next.left, next.top);
    };

    const onUp = () => {
      setInteracting(false);
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resetPopupSize = () => {
    saveSize(DEFAULT_W, DEFAULT_H);
    saveZoom(1.0);
    setPopupZoom(1.0);
    setBox(computeClampedRect(anchorRect, DEFAULT_W, DEFAULT_H));
  };

  const toggleStatus = (id: string, target: StudyStatus) => {
    const cur = vocabStatuses[id] || 'none';
    onSetVocabStatus(id, cur === target ? 'none' : target);
  };

  return (
    <div
      ref={popupRef}
      className={`hover-vocab-popup ${interacting ? 'is-resizing' : ''}`}
      style={{
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={() => {
        if (!interacting) onMouseLeave();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 8-Direction Resize Handles (4 edges + 4 corners like a native resizable tab/window) */}
      <div className="popup-resize-edge edge-n" onMouseDown={startResize('n')} />
      <div className="popup-resize-edge edge-s" onMouseDown={startResize('s')} />
      <div className="popup-resize-edge edge-e" onMouseDown={startResize('e')} />
      <div className="popup-resize-edge edge-w" onMouseDown={startResize('w')} />
      <div className="popup-resize-corner corner-nw" onMouseDown={startResize('nw')} />
      <div className="popup-resize-corner corner-ne" onMouseDown={startResize('ne')} />
      <div className="popup-resize-corner corner-sw" onMouseDown={startResize('sw')} />
      <div
        className="popup-resize-corner corner-se"
        onMouseDown={startResize('se')}
        onDoubleClick={resetPopupSize}
        title={isVi ? 'Kéo góc để chỉnh kích thước (nhấp đúp đặt lại)' : 'Drag corner to resize (double-click to reset)'}
      />

      <div
        className="popup-topbar popup-topbar-draggable"
        onMouseDown={startDragMove}
        title={
          isVi
            ? 'Giữ chuột kéo để đặt vị trí cố định • Kéo cạnh/góc để mở rộng bảng tra'
            : 'Drag header to place permanently • Drag any edge/corner to resize'
        }
      >
        <span className="popup-topbar-label">
          <GripHorizontal size={13} className="popup-drag-grip" />
          <Sparkles size={13} />
          <span>JMdict + KanjiVG</span>
        </span>
        <div className="popup-topbar-actions">
          <button
            type="button"
            className={`popup-mini-btn ${pinned ? 'is-pinned' : ''}`}
            onClick={onTogglePinned}
            title={
              pinned
                ? isVi
                  ? 'Đang ghim cố định vị trí (Shift+Click chỉ đổi nội dung, không che chữ). Bấm để bỏ ghim.'
                  : 'Position pinned (Shift+Click updates in-place). Click to float near cursor.'
                : isVi
                  ? 'Đang nổi theo vị trí chữ. Bấm để ghim cố định.'
                  : 'Floating near word. Click to pin position.'
            }
          >
            {pinned ? <Pin size={12} /> : <PinOff size={12} />}
            <span>{pinned ? (isVi ? 'Ghim' : 'Pin') : isVi ? 'Nổi' : 'Float'}</span>
          </button>
          <button
            type="button"
            className="popup-mini-btn"
            onClick={onToggleLookupTriggerMode}
            title={
              lookupTriggerMode === 'click'
                ? isVi
                  ? 'Chế độ hiện tại: Shift + Click để đổi từ. Bấm để chuyển sang Shift + Rê chuột.'
                  : 'Current mode: Shift + Click. Click to switch to Shift + Hover.'
                : isVi
                  ? 'Chế độ hiện tại: Shift + Rê chuột. Bấm để chuyển sang Shift + Click.'
                  : 'Current mode: Shift + Hover. Click to switch to Shift + Click.'
            }
          >
            <MousePointerClick size={12} />
            <span>{lookupTriggerMode === 'click' ? 'Shift+Click' : 'Shift+Hover'}</span>
          </button>
          {Math.round(popupZoom * 100) !== 100 && (
            <button
              type="button"
              className="popup-zoom-pill"
              onClick={() => {
                setPopupZoom(1.0);
                saveZoom(1.0);
              }}
              title={
                isVi
                  ? 'Ctrl + Cuộn chuột để phóng to/thu nhỏ • Bấm để về 100%'
                  : 'Ctrl + Scroll to zoom • Click to reset 100%'
              }
            >
              {Math.round(popupZoom * 100)}%
            </button>
          )}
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
          <button
            type="button"
            className="popup-close-btn"
            onClick={resetPopupSize}
            title={isVi ? 'Đặt lại kích thước mặc định' : 'Reset popup size'}
          >
            <RotateCcw size={12} />
          </button>
          <button type="button" className="popup-close-btn" onClick={onClose} title={t('close')}>
            <X size={14} />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className={`popup-scroll ${swapPulse ? 'popup-swap-pulse' : ''}`} style={{ zoom: popupZoom }}>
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
          const srcKey = `vocab:${m.id}`;
          const isMined = minedKeys.has(srcKey);
          const isAnkiAdded = Boolean(ankiAddedKeys?.has(srcKey));
          const isAnkiPending = Boolean(ankiPendingKeys?.has(srcKey));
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
                      <span
                        className="norm-pill inflection-chain-pill"
                        title={
                          isVi
                            ? `Nhận diện dạng chia:「${m.matchedSurface}」từ thể gốc「${m.deinflectedFrom}」`
                            : `Deinflected "${m.matchedSurface}" from dictionary root "${m.deinflectedFrom}"`
                        }
                      >
                        <strong>{m.matchedSurface}</strong>
                        <span> ← {m.deinflectedFrom}</span>
                        {m.inflectionSteps && m.inflectionSteps.length > 0 && (
                          <span className="inflection-steps-tag">
                            {' • '}
                            {m.inflectionSteps.map((st) => (isVi ? st.vi : st.en)).join(' → ')}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="card-actions">
                  <button
                    type="button"
                    className={`mini-deck-btn ${writingTarget?.matchId === m.id ? 'mined' : ''}`}
                    onClick={() =>
                      setWritingTarget((cur) =>
                        cur?.matchId === m.id
                          ? null
                          : { matchId: m.id, word: m.headword || m.reading }
                      )
                    }
                    title={
                      isVi
                        ? 'Xem thứ tự nét viết, tập vẽ & cách nhận diện Kanji'
                        : 'View stroke order, draw practice & Kanji recognition'
                    }
                  >
                    <PenTool size={12} />
                    <span>{isVi ? 'Viết' : 'Write'}</span>
                  </button>
                  <button
                    type="button"
                    className={`mini-deck-btn ${isMined ? 'mined' : ''}`}
                    onClick={() => onMineHoverMatch(m, contextSentence, 'local')}
                    title="Add to FSRS-6 Deck"
                  >
                    <PlusCircle size={12} />
                    <span>{isMined ? '✓' : 'Deck'}</span>
                  </button>
                  {settings.ankiConnect?.enabled && (
                    <button
                      type="button"
                      className={`mini-deck-btn mini-anki-btn ${isAnkiAdded ? 'anki-added' : ''}`}
                      disabled={isAnkiPending}
                      onClick={() => onMineHoverMatch(m, contextSentence, 'anki')}
                      title={
                        isAnkiAdded
                          ? isVi
                            ? 'Đã thêm vào Anki Desktop'
                            : 'Added to external Anki'
                          : isVi
                            ? `Đẩy trực tiếp vào Anki Desktop (${settings.ankiConnect.deckName || 'AnkiConnect'})`
                            : `Push directly to external Anki (${settings.ankiConnect.deckName || 'AnkiConnect'})`
                      }
                    >
                      {isAnkiPending ? (
                        <Loader2 size={12} className="spin" />
                      ) : isAnkiAdded ? (
                        <Check size={12} />
                      ) : (
                        <PlusCircle size={12} />
                      )}
                      <span>
                        {isAnkiPending
                          ? isVi
                            ? 'Đang add...'
                            : 'Adding...'
                          : isAnkiAdded
                            ? isVi
                              ? 'Đã add Anki'
                              : 'Added Anki'
                            : 'Anki'}
                      </span>
                    </button>
                  )}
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

              {writingTarget?.matchId === m.id && (
                <KanjiWritingPanel
                  word={writingTarget.word}
                  initialChar={writingTarget.char}
                  language={settings.language}
                  compact
                  onClose={() => setWritingTarget(null)}
                />
              )}

              {idx === 0 && m.kanjiBreakdown.length > 0 && (
                <div className="popup-kanji-strip">
                  {m.kanjiBreakdown.map((k) => (
                    <button
                      key={k.char}
                      type="button"
                      className={`kanji-mini-chip kanji-mini-btn ${
                        writingTarget?.matchId === m.id && writingTarget?.char === k.char
                          ? 'active'
                          : ''
                      }`}
                      onClick={() =>
                        setWritingTarget({
                          matchId: m.id,
                          word: m.headword,
                          char: k.char,
                        })
                      }
                      title={
                        isVi
                          ? `${k.char} (${k.on} / ${k.kun}) — Bấm để xem thứ tự nét & cách nhận diện`
                          : `${k.char} (${k.on} / ${k.kun}) — Click for stroke order & recognition`
                      }
                    >
                      <span className="kanji-char">{k.char}</span>
                      <span className="kanji-mean">{k.meanings.slice(0, 2).join(', ')}</span>
                    </button>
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
