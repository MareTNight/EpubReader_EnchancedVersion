import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  Gauge,
  Hash,
  Loader2,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import type { KanjiWritingInfo } from '../types';

interface KanjiWritingPanelProps {
  word: string;
  initialChar?: string;
  language: 'vi' | 'en';
  compact?: boolean;
  onClose?: () => void;
}

/** Extracts starting (x, y) point from a KanjiVG SVG path `M x,y ...` for stroke numbering */
function getStrokeStartPoint(d: string): { x: number; y: number } | null {
  const m = d.match(/[Mm]\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

export const KanjiWritingPanel: React.FC<KanjiWritingPanelProps> = ({
  word,
  initialChar,
  language,
  compact = false,
  onClose,
}) => {
  const isVi = language === 'vi';
  const [items, setItems] = useState<KanjiWritingInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const [peerDetail, setPeerDetail] = useState<KanjiWritingInfo | null>(null);
  const [loadingPeer, setLoadingPeer] = useState(false);

  // Animator state
  const [mode, setMode] = useState<'animate' | 'practice'>('animate');
  const [playing, setPlaying] = useState(true);
  const [strokeStep, setStrokeStep] = useState(0); // number of fully completed strokes
  const [strokeProgress, setStrokeProgress] = useState(0); // 0..1 progress of active stroke
  const [speed, setSpeed] = useState<0.6 | 1 | 1.6>(1);
  const [showNumbers, setShowNumbers] = useState(true);

  // Trace practice canvas state
  const [showGuide, setShowGuide] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const userStrokesRef = useRef<Array<Array<{ x: number; y: number }>>>([]);
  const [drawnCount, setDrawnCount] = useState(0);

  // Load stroke order + recognition info for the whole word
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPeerDetail(null);
    window.desktopApi
      .lookupKanjiWriting(word)
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        if (initialChar) {
          const idx = list.findIndex((x) => x.char === initialChar);
          setActiveIdx(idx >= 0 ? idx : 0);
        } else {
          setActiveIdx(0);
        }
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [word, initialChar]);

  const current: KanjiWritingInfo | null = peerDetail || items[activeIdx] || null;
  const totalStrokes = current?.strokes.length || 0;

  // Reset animation & practice canvas whenever current character changes
  useEffect(() => {
    setStrokeStep(0);
    setStrokeProgress(0);
    setPlaying(true);
    userStrokesRef.current = [];
    setDrawnCount(0);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [current?.char]);

  // Smooth 60fps stroke-by-stroke animation loop
  useEffect(() => {
    if (mode !== 'animate' || !playing || !current || totalStrokes === 0) return;

    let raf = 0;
    let lastTs = performance.now();
    let curStep = strokeStep >= totalStrokes ? 0 : strokeStep;
    let curProg = strokeStep >= totalStrokes ? 0 : strokeProgress;
    let pauseTimer = 0;

    if (strokeStep >= totalStrokes) {
      setStrokeStep(0);
      setStrokeProgress(0);
    }

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;

      if (pauseTimer > 0) {
        pauseTimer -= dt;
        raf = requestAnimationFrame(tick);
        return;
      }

      // Draw each stroke in ~0.58s / speed, with brief 0.16s pause between strokes
      curProg += (dt * speed) / 0.58;
      if (curProg >= 1) {
        curStep += 1;
        curProg = 0;
        setStrokeStep(curStep);
        setStrokeProgress(0);
        if (curStep >= totalStrokes) {
          // Hold finished character for 1.1s then loop cleanly
          pauseTimer = 1.1;
          curStep = 0;
          setTimeout(() => {
            // keep displaying full strokes during pause
          }, 0);
        } else {
          pauseTimer = 0.16 / speed;
        }
      } else {
        setStrokeStep(curStep);
        setStrokeProgress(curProg);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, playing, speed, current?.char, totalStrokes]);

  const strokeStartPoints = useMemo(
    () => (current?.strokes || []).map((d) => getStrokeStartPoint(d)),
    [current?.strokes]
  );

  // Redraw user trace strokes on practice canvas
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(5, canvas.width * 0.04);
    ctx.strokeStyle = '#0d9488';

    for (const stroke of userStrokesRef.current) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.1, stroke[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.length; i++) {
          ctx.lineTo(stroke[i].x, stroke[i].y);
        }
      }
      ctx.stroke();
    }
  }, []);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    userStrokesRef.current.push([pt]);
    setDrawnCount(userStrokesRef.current.length);
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e);
    const cur = userStrokesRef.current[userStrokesRef.current.length - 1];
    if (cur) {
      cur.push(pt);
      redrawCanvas();
    }
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
  };

  const clearPractice = () => {
    userStrokesRef.current = [];
    setDrawnCount(0);
    redrawCanvas();
  };

  const undoPracticeStroke = () => {
    userStrokesRef.current.pop();
    setDrawnCount(userStrokesRef.current.length);
    redrawCanvas();
  };

  const inspectPeer = async (peerChar: string) => {
    setLoadingPeer(true);
    try {
      const list = await window.desktopApi.lookupKanjiWriting(peerChar);
      if (list[0]) setPeerDetail(list[0]);
    } finally {
      setLoadingPeer(false);
    }
  };

  const cycleSpeed = () => {
    setSpeed((s) => (s === 1 ? 1.6 : s === 1.6 ? 0.6 : 1));
  };

  if (loading) {
    return (
      <div className={`kanji-studio-box ${compact ? 'is-compact' : ''}`}>
        <div className="kanji-studio-loading">
          <Loader2 size={16} className="spin" />
          <span>{isVi ? 'Đang tải dữ liệu nét viết KanjiVG...' : 'Loading KanjiVG strokes...'}</span>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div className={`kanji-studio-box ${compact ? 'is-compact' : ''}`}>
        <div className="kanji-studio-empty">
          <span>
            {isVi
              ? 'Không có dữ liệu thứ tự nét cho ký tự này.'
              : 'No stroke order data available for this word.'}
          </span>
          {onClose && (
            <button type="button" className="popup-close-btn" onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </div>
      </div>
    );
  }

  const shownCompleted = playing ? strokeStep : strokeStep;

  return (
    <div
      className={`kanji-studio-box ${compact ? 'is-compact' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header: Character selector pills + close */}
      <div className="kanji-studio-header">
        <div className="kanji-char-tabs">
          {items.map((item, idx) => {
            const isActive = !peerDetail && idx === activeIdx;
            return (
              <button
                key={item.char}
                type="button"
                className={`kanji-char-tab ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setPeerDetail(null);
                  setActiveIdx(idx);
                }}
              >
                <span className="kct-char">{item.char}</span>
                {item.hanViet && (
                  <span className="kct-hv">{item.hanViet.split(',')[0]}</span>
                )}
              </button>
            );
          })}
          {peerDetail && (
            <button
              type="button"
              className="kanji-char-tab active peer-tab"
              onClick={() => setPeerDetail(null)}
              title={isVi ? 'Bấm để quay lại từ gốc' : 'Back to original word'}
            >
              <span className="kct-char">{peerDetail.char}</span>
              <span className="kct-hv">↩</span>
            </button>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            className="popup-close-btn"
            onClick={onClose}
            title={isVi ? 'Đóng bảng cách viết' : 'Close writing panel'}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Mode Switcher: Stroke Order Animation vs Interactive Trace Canvas */}
      <div className="kanji-mode-row">
        <button
          type="button"
          className={`kanji-mode-btn ${mode === 'animate' ? 'active' : ''}`}
          onClick={() => setMode('animate')}
        >
          <Play size={12} />
          <span>{isVi ? 'Thứ tự nét' : 'Stroke Order'}</span>
        </button>
        <button
          type="button"
          className={`kanji-mode-btn ${mode === 'practice' ? 'active' : ''}`}
          onClick={() => {
            setPlaying(false);
            setMode('practice');
          }}
        >
          <PenTool size={12} />
          <span>{isVi ? 'Tập viết thử' : 'Draw Practice'}</span>
        </button>
        <span className="kanji-stroke-counter">
          {mode === 'animate'
            ? `${Math.min(totalStrokes, shownCompleted + (playing && strokeProgress > 0 ? 1 : 0))}/${totalStrokes} ${isVi ? 'nét' : 'str'}`
            : `${drawnCount}/${totalStrokes} ${isVi ? 'nét' : 'str'}`}
        </span>
      </div>

      {/* Main Split: SVG/Canvas Stage + Recognition Breakdown */}
      <div className="kanji-studio-body">
        <div className="kanji-stage-col">
          <div className="kanji-canvas-wrap">
            {/* SVG Stroke Stage (109x109 KanjiVG coordinate space) */}
            <svg viewBox="0 0 109 109" className="kanji-svg-board" aria-label={current.char}>
              {/* Calligraphy 十字 guide grid */}
              <line x1="54.5" y1="0" x2="54.5" y2="109" className="kanji-grid-line" />
              <line x1="0" y1="54.5" x2="109" y2="54.5" className="kanji-grid-line" />
              <rect x="1" y="1" width="107" height="107" rx="6" className="kanji-grid-border" />

              {/* Faint background template strokes */}
              {(mode === 'animate' || showGuide) &&
                current.strokes.map((d, i) => (
                  <path key={`bg-${i}`} d={d} className="kanji-stroke-ghost" />
                ))}

              {/* Animated strokes in Stroke Order mode */}
              {mode === 'animate' &&
                current.strokes.map((d, i) => {
                  const isDone = i < shownCompleted;
                  const isCurrent = playing && i === shownCompleted && strokeProgress > 0;
                  if (!isDone && !isCurrent) return null;
                  return (
                    <path
                      key={`fg-${i}`}
                      d={d}
                      pathLength={100}
                      className={`kanji-stroke-ink ${isCurrent ? 'is-drawing' : ''}`}
                      style={
                        isCurrent
                          ? {
                              strokeDasharray: '100 100',
                              strokeDashoffset: `${Math.max(0, 100 - strokeProgress * 100)}`,
                            }
                          : undefined
                      }
                    />
                  );
                })}

              {/* Glowing dot on the start of the active stroke */}
              {mode === 'animate' &&
                playing &&
                strokeStartPoints[shownCompleted] && (
                  <circle
                    cx={strokeStartPoints[shownCompleted]!.x}
                    cy={strokeStartPoints[shownCompleted]!.y}
                    r="3.8"
                    className="kanji-start-dot"
                  />
                )}

              {/* Numbered Stroke Order Labels */}
              {mode === 'animate' &&
                showNumbers &&
                strokeStartPoints.map((pt, i) => {
                  if (!pt) return null;
                  const isActive = playing && i === shownCompleted;
                  const isDone = i < shownCompleted;
                  return (
                    <g key={`num-${i}`} className={`kanji-num-badge ${isActive ? 'active' : isDone ? 'done' : ''}`}>
                      <circle cx={pt.x} cy={pt.y} r="4.6" />
                      <text x={pt.x} y={pt.y + 1.9} textAnchor="middle">
                        {i + 1}
                      </text>
                    </g>
                  );
                })}
            </svg>

            {/* Interactive Pointer/Touch/S-Pen Trace Canvas */}
            {mode === 'practice' && (
              <canvas
                ref={canvasRef}
                width={320}
                height={320}
                className="kanji-practice-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
            )}
          </div>

          {/* Stage Controls */}
          {mode === 'animate' ? (
            <div className="kanji-ctrl-bar">
              <button
                type="button"
                className="kanji-ctrl-btn"
                onClick={() => {
                  setPlaying(false);
                  setStrokeProgress(0);
                  setStrokeStep((s) => Math.max(0, s - 1));
                }}
                title={isVi ? 'Lùi 1 nét' : 'Prev stroke'}
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn primary"
                onClick={() => {
                  if (strokeStep >= totalStrokes) {
                    setStrokeStep(0);
                    setStrokeProgress(0);
                  }
                  setPlaying((p) => !p);
                }}
                title={playing ? 'Pause' : 'Play'}
              >
                {playing ? <Pause size={13} /> : <Play size={13} />}
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn"
                onClick={() => {
                  setPlaying(false);
                  setStrokeProgress(0);
                  setStrokeStep((s) => Math.min(totalStrokes, s + 1));
                }}
                title={isVi ? 'Tới 1 nét' : 'Next stroke'}
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn"
                onClick={() => {
                  setStrokeStep(0);
                  setStrokeProgress(0);
                  setPlaying(true);
                }}
                title={isVi ? 'Vẽ lại từ đầu' : 'Replay'}
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className={`kanji-ctrl-btn ${showNumbers ? 'active' : ''}`}
                onClick={() => setShowNumbers((v) => !v)}
                title={isVi ? 'Bật/tắt số thứ tự nét' : 'Toggle stroke numbers'}
              >
                <Hash size={13} />
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn speed"
                onClick={cycleSpeed}
                title={isVi ? 'Tốc độ vẽ' : 'Playback speed'}
              >
                <Gauge size={12} />
                <span>{speed}x</span>
              </button>
            </div>
          ) : (
            <div className="kanji-ctrl-bar">
              <button
                type="button"
                className={`kanji-ctrl-btn ${showGuide ? 'active' : ''}`}
                onClick={() => setShowGuide((v) => !v)}
                title={isVi ? 'Hiện/ẩn nét mờ mẫu' : 'Toggle faint guide'}
              >
                {showGuide ? <Eye size={13} /> : <EyeOff size={13} />}
                <span>{isVi ? 'Nét mờ' : 'Guide'}</span>
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn"
                onClick={undoPracticeStroke}
                disabled={drawnCount === 0}
                title={isVi ? 'Hoàn tác 1 nét' : 'Undo stroke'}
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="kanji-ctrl-btn"
                onClick={clearPractice}
                disabled={drawnCount === 0}
                title={isVi ? 'Xóa vẽ lại' : 'Clear canvas'}
              >
                <Eraser size={13} />
                <span>{isVi ? 'Xóa' : 'Clear'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Recognition & Radical Breakdown Column */}
        <div className="kanji-info-col">
          <div className="kanji-id-row">
            {current.hanViet && (
              <span className="kanji-hv-badge" title={isVi ? 'Âm Hán Việt' : 'Sino-Vietnamese'}>
                {current.hanViet}
              </span>
            )}
            {current.jlpt && current.jlpt !== 'other' && (
              <span className={`jlpt-badge jlpt-${current.jlpt.toLowerCase()}`}>
                {current.jlpt}
              </span>
            )}
            <span className="kanji-strokes-pill">
              {current.strokeCount} {isVi ? 'nét' : 'strokes'}
            </span>
          </div>

          {current.meanings.length > 0 && (
            <div className="kanji-meaning-line">{current.meanings.slice(0, 4).join('; ')}</div>
          )}

          {(current.on || current.kun) && (
            <div className="kanji-readings-line">
              {current.on && (
                <span>
                  <strong>On:</strong> {current.on}
                </span>
              )}
              {current.kun && (
                <span>
                  <strong>Kun:</strong> {current.kun}
                </span>
              )}
            </div>
          )}

          {/* Radical + Component Decomposition ("Cách nhận diện") */}
          {(current.radical || current.components.length > 0) && (
            <div className="kanji-parts-box">
              <div className="kanji-sub-label">
                <Sparkles size={11} />
                <span>{isVi ? 'Bộ thủ & Cấu tạo nhận diện' : 'Radical & Components'}</span>
              </div>
              <div className="kanji-parts-pills">
                {current.radical && (
                  <span className="kanji-part-pill is-radical">
                    <strong>{current.radical.char}</strong>{' '}
                    <span>{isVi ? current.radical.nameVi : current.radical.nameEn}</span>
                  </span>
                )}
                {current.components
                  .filter((c) => c.char !== current.radical?.char)
                  .slice(0, 4)
                  .map((c) => (
                    <span key={c.char} className="kanji-part-pill">
                      <strong>{c.char}</strong>{' '}
                      <span>{isVi ? c.nameVi : c.nameEn}</span>
                    </span>
                  ))}
              </div>
            </div>
          )}

          {/* Visual Recognition Cue */}
          <div className="kanji-tip-box">
            💡 {isVi ? current.recognitionTipVi : current.recognitionTipEn}
          </div>

          {/* Visually Confusable Kanji Peers */}
          {current.similarKanji.length > 0 && (
            <div className="kanji-similar-box">
              <div className="kanji-sub-label">
                <span>
                  {isVi
                    ? '👀 Chữ hình dáng dễ nhầm (bấm để so sánh):'
                    : '👀 Visually similar Kanji (tap to compare):'}
                </span>
                {loadingPeer && <Loader2 size={11} className="spin" />}
              </div>
              <div className="kanji-similar-list">
                {current.similarKanji.map((peer) => (
                  <button
                    key={peer.char}
                    type="button"
                    className="kanji-similar-chip"
                    onClick={() => inspectPeer(peer.char)}
                    title={isVi ? peer.diffNoteVi : peer.diffNoteEn}
                  >
                    <span className="ks-char">{peer.char}</span>
                    <span className="ks-meta">
                      <strong>{peer.hanViet || peer.meaning.split(',')[0] || peer.char}</strong>
                      <small>{isVi ? peer.diffNoteVi : peer.diffNoteEn}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
