import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  BookMarked,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  EyeOff,
  Gauge,
  Grid2x2,
  Hash,
  History,
  Languages,
  Loader2,
  MessageSquareQuote,
  Moon,
  Pause,
  PenTool,
  Play,
  PlusCircle,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  GrammarEntryDetail,
  JishoKanjiCard,
  JishoRadicalGroup,
  JishoRadicalMatchResult,
  JishoSearchResponse,
  JishoSentenceHit,
  JlptLevel,
  ThemeMode,
  VocabEntryResult,
} from '../types';
import { SpeakButton } from './SpeakButton';
import { KanjiWritingPanel } from './KanjiWritingPanel';
import { BunproGrammarCard } from './BunproGrammarCard';
import { romajiToHiragana } from '../utils/romajiToKana';

interface DictionaryViewProps {
  settings: AppSettings;
  initialQuery?: string;
  dictReady: boolean;
  vocabReady: boolean;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onBack: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onMineCard: (input: {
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
  }) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

type ResultTab = 'all' | 'kanji' | 'words' | 'sentences' | 'grammar';

const HISTORY_KEY = 'ttsu_jisho_history_v1';
const SMALL_KANA = new Set(['ゃ', 'ゅ', 'ょ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'ャ', 'ュ', 'ョ', 'ァ', 'ィ', 'ゥ', 'ェ', 'ォ']);
const THEME_CYCLE: ThemeMode[] = ['light', 'sepia', 'dark'];

const QUICK_EXAMPLES = [
  {
    query: '心配 #kanji',
    vi: 'Phân tích từng chữ Kanji (nét viết, Hán Việt, bộ thủ, từ ghép)',
    en: 'Full #kanji breakdown (strokes, radicals, compounds, confusables)',
  },
  {
    query: 'tâm phối',
    vi: 'Tra trực tiếp bằng âm Hán Việt (tự khớp 心配)',
    en: 'Search by Sino-Vietnamese (Hán Việt → 心配)',
  },
  {
    query: '図書館',
    vi: 'Từ vựng + Pitch Accent Tokyo + Ví dụ + Kanji Sidebar',
    en: 'Words + Tokyo Pitch Accent + Tatoeba + Kanji Sidebar',
  },
  {
    query: '*する #verb #jlpt-n4',
    vi: 'Wildcard * kết hợp lọc từ loại & cấp độ JLPT',
    en: 'Wildcard * combined with #verb & #jlpt-n4 filters',
  },
  {
    query: '#kanji #jlpt-n5',
    vi: 'Duyệt toàn bộ bảng Kanji N5 theo nét viết',
    en: 'Browse all JLPT N5 Kanji with stroke animation',
  },
  {
    query: 'てしまう #grammar',
    vi: 'Tra ngữ pháp Bunpro / Bee’s 17 nguồn từ điển',
    en: 'Search Bee’s 17-source / Bunpro Grammar Dictionary',
  },
];

const QUICK_FILTER_TAGS = [
  { tag: '#kanji', labelVi: '#kanji', labelEn: '#kanji' },
  { tag: '#words', labelVi: '#words', labelEn: '#words' },
  { tag: '#sentences', labelVi: '#ví dụ', labelEn: '#sentences' },
  { tag: '#grammar', labelVi: '#ngữ pháp', labelEn: '#grammar' },
  { tag: '#common', labelVi: '#thông dụng', labelEn: '#common' },
  { tag: '#jlpt-n5', labelVi: 'N5', labelEn: 'N5' },
  { tag: '#jlpt-n4', labelVi: 'N4', labelEn: 'N4' },
  { tag: '#jlpt-n3', labelVi: 'N3', labelEn: 'N3' },
  { tag: '#jlpt-n2', labelVi: 'N2', labelEn: 'N2' },
  { tag: '#jlpt-n1', labelVi: 'N1', labelEn: 'N1' },
  { tag: '#verb', labelVi: 'Động từ', labelEn: 'Verb' },
  { tag: '#adj', labelVi: 'Tính từ', labelEn: 'Adj' },
  { tag: '#noun', labelVi: 'Danh từ', labelEn: 'Noun' },
];

function splitMorae(reading: string): string[] {
  const chars = Array.from(reading || '');
  const out: string[] = [];
  for (const ch of chars) {
    if (SMALL_KANA.has(ch) && out.length > 0) {
      out[out.length - 1] += ch;
    } else {
      out.push(ch);
    }
  }
  return out;
}

function getPitchType(downstep: number, moraCount: number): {
  kind: 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';
  label: string;
} {
  if (downstep === 0) return { kind: 'heiban', label: '平板' };
  if (downstep === 1) return { kind: 'atamadaka', label: '頭高' };
  if (downstep >= moraCount) return { kind: 'odaka', label: '尾高' };
  return { kind: 'nakadaka', label: '中高' };
}

/** Visual Tokyo Pitch Accent contour chip (H/L overline + downstep drop) */
const PitchAccentBadge: React.FC<{ reading: string; pitch: number[] }> = ({ reading, pitch }) => {
  if (!reading || !pitch || pitch.length === 0) return null;
  const downstep = pitch[0];
  const morae = splitMorae(reading);
  if (morae.length === 0) return null;

  const { kind, label } = getPitchType(downstep, morae.length);
  const isHigh = (idx: number): boolean => {
    if (downstep === 0) return idx > 0;
    if (downstep === 1) return idx === 0;
    return idx > 0 && idx < downstep;
  };

  return (
    <span className={`jisho-pitch-pill pitch-${kind}`} title={`${label} [${downstep}]`}>
      <span className="jisho-pitch-morae">
        {morae.map((m, idx) => {
          const high = isHigh(idx);
          const dropAfter = downstep > 0 && idx === downstep - 1;
          return (
            <span
              key={`${m}-${idx}`}
              className={`jisho-mora ${high ? 'is-high' : 'is-low'} ${dropAfter ? 'has-drop' : ''}`}
            >
              {m}
            </span>
          );
        })}
        <span className={`jisho-mora is-particle ${downstep === 0 ? 'is-high' : 'is-low'}`}>
          が
        </span>
      </span>
      <span className="jisho-pitch-num">
        {label} [{downstep}]
      </span>
    </span>
  );
};

function getStrokeStartPoint(d: string): { x: number; y: number } | null {
  const m = d.match(/[Mm]\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * Sleek Inline KanjiVG Stroke Order + Draw Practice stage embedded directly inside
 * each Jisho #kanji breakdown card (so 心 and 配 each have their own live animator!).
 */
const InlineKanjiStage: React.FC<{
  kanji: JishoKanjiCard;
  autoPlay: boolean;
  isVi: boolean;
}> = ({ kanji, autoPlay, isVi }) => {
  const totalStrokes = kanji.strokes.length;
  const [mode, setMode] = useState<'animate' | 'practice'>('animate');
  const [playing, setPlaying] = useState(autoPlay);
  const [strokeStep, setStrokeStep] = useState(autoPlay ? 0 : totalStrokes);
  const [strokeProgress, setStrokeProgress] = useState(0);
  const [speed, setSpeed] = useState<0.6 | 1 | 1.6>(1);
  const [showNumbers, setShowNumbers] = useState(true);
  const [showGuide, setShowGuide] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const userStrokesRef = useRef<Array<Array<{ x: number; y: number }>>>([]);
  const [drawnCount, setDrawnCount] = useState(0);

  useEffect(() => {
    setMode('animate');
    setPlaying(autoPlay);
    setStrokeStep(autoPlay ? 0 : kanji.strokes.length);
    setStrokeProgress(0);
    userStrokesRef.current = [];
    setDrawnCount(0);
  }, [kanji.char, autoPlay, kanji.strokes.length]);

  useEffect(() => {
    if (mode !== 'animate' || !playing || totalStrokes === 0) return;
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

      curProg += (dt * speed) / 0.56;
      if (curProg >= 1) {
        curStep += 1;
        curProg = 0;
        setStrokeStep(curStep);
        setStrokeProgress(0);
        if (curStep >= totalStrokes) {
          pauseTimer = 1.2;
          curStep = 0;
        } else {
          pauseTimer = 0.14 / speed;
        }
      } else {
        setStrokeStep(curStep);
        setStrokeProgress(curProg);
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, playing, speed, kanji.char, totalStrokes]);

  const strokeStartPoints = useMemo(
    () => kanji.strokes.map((d) => getStrokeStartPoint(d)),
    [kanji.strokes]
  );

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(5, canvas.width * 0.042);
    ctx.strokeStyle = '#14b8a6';

    for (const stroke of userStrokesRef.current) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.1, stroke[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i].x, stroke[i].y);
      }
      ctx.stroke();
    }
  }, []);

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * c.width) / Math.max(1, r.width),
      y: ((e.clientY - r.top) * c.height) / Math.max(1, r.height),
    };
  };

  return (
    <div className="jisho-kanji-stage">
      <div className="jisho-stage-tabs">
        <button
          type="button"
          className={`jisho-stage-tab ${mode === 'animate' ? 'active' : ''}`}
          onClick={() => setMode('animate')}
        >
          <Play size={11} />
          <span>{isVi ? 'Nét viết' : 'Strokes'}</span>
        </button>
        <button
          type="button"
          className={`jisho-stage-tab ${mode === 'practice' ? 'active' : ''}`}
          onClick={() => {
            setPlaying(false);
            setMode('practice');
          }}
        >
          <PenTool size={11} />
          <span>{isVi ? 'Tập viết' : 'Practice'}</span>
        </button>
        <span className="jisho-stage-count">
          {mode === 'animate'
            ? `${Math.min(totalStrokes, strokeStep + (playing && strokeProgress > 0 ? 1 : 0))}/${totalStrokes}`
            : `${drawnCount}/${totalStrokes}`}
        </span>
      </div>

      <div className="jisho-svg-wrap">
        <svg viewBox="0 0 109 109" className="kanji-svg-board" aria-label={kanji.char}>
          <line x1="54.5" y1="0" x2="54.5" y2="109" className="kanji-grid-line" />
          <line x1="0" y1="54.5" x2="109" y2="54.5" className="kanji-grid-line" />
          <rect x="1" y="1" width="107" height="107" rx="6" className="kanji-grid-border" />

          {(mode === 'animate' || showGuide) &&
            kanji.strokes.map((d, i) => (
              <path key={`bg-${i}`} d={d} className="kanji-stroke-ghost" />
            ))}

          {mode === 'animate' &&
            kanji.strokes.map((d, i) => {
              const isDone = i < strokeStep;
              const isCurrent = playing && i === strokeStep && strokeProgress > 0;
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

          {mode === 'animate' && playing && strokeStartPoints[strokeStep] && (
            <circle
              cx={strokeStartPoints[strokeStep]!.x}
              cy={strokeStartPoints[strokeStep]!.y}
              r="3.8"
              className="kanji-start-dot"
            />
          )}

          {mode === 'animate' &&
            showNumbers &&
            strokeStartPoints.map((pt, i) => {
              if (!pt) return null;
              const isActive = playing && i === strokeStep;
              const isDone = i < strokeStep;
              return (
                <g
                  key={`num-${i}`}
                  className={`kanji-num-badge ${isActive ? 'active' : isDone ? 'done' : ''}`}
                >
                  <circle cx={pt.x} cy={pt.y} r="4.6" />
                  <text x={pt.x} y={pt.y + 1.9} textAnchor="middle">
                    {i + 1}
                  </text>
                </g>
              );
            })}
        </svg>

        {mode === 'practice' && (
          <canvas
            ref={canvasRef}
            width={280}
            height={280}
            className="kanji-practice-canvas"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              drawingRef.current = true;
              userStrokesRef.current.push([getPt(e)]);
              setDrawnCount(userStrokesRef.current.length);
              redrawCanvas();
            }}
            onPointerMove={(e) => {
              if (!drawingRef.current) return;
              e.preventDefault();
              const cur = userStrokesRef.current[userStrokesRef.current.length - 1];
              if (cur) {
                cur.push(getPt(e));
                redrawCanvas();
              }
            }}
            onPointerUp={() => {
              drawingRef.current = false;
            }}
            onPointerCancel={() => {
              drawingRef.current = false;
            }}
          />
        )}
      </div>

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
            <ChevronLeft size={13} />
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
            {playing ? <Pause size={12} /> : <Play size={12} />}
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
            <ChevronRight size={13} />
          </button>
          <button
            type="button"
            className="kanji-ctrl-btn"
            onClick={() => {
              setStrokeStep(0);
              setStrokeProgress(0);
              setPlaying(true);
            }}
            title={isVi ? 'Vẽ lại' : 'Replay'}
          >
            <RotateCcw size={12} />
          </button>
          <button
            type="button"
            className={`kanji-ctrl-btn ${showNumbers ? 'active' : ''}`}
            onClick={() => setShowNumbers((v) => !v)}
            title={isVi ? 'Số thứ tự nét' : 'Stroke numbers'}
          >
            <Hash size={12} />
          </button>
          <button
            type="button"
            className="kanji-ctrl-btn speed"
            onClick={() => setSpeed((s) => (s === 1 ? 1.6 : s === 1.6 ? 0.6 : 1))}
            title={isVi ? 'Tốc độ' : 'Speed'}
          >
            <Gauge size={11} />
            <span>{speed}x</span>
          </button>
        </div>
      ) : (
        <div className="kanji-ctrl-bar">
          <button
            type="button"
            className={`kanji-ctrl-btn ${showGuide ? 'active' : ''}`}
            onClick={() => setShowGuide((v) => !v)}
          >
            {showGuide ? <Eye size={12} /> : <EyeOff size={12} />}
            <span>{isVi ? 'Mẫu' : 'Guide'}</span>
          </button>
          <button
            type="button"
            className="kanji-ctrl-btn"
            disabled={drawnCount === 0}
            onClick={() => {
              userStrokesRef.current.pop();
              setDrawnCount(userStrokesRef.current.length);
              redrawCanvas();
            }}
          >
            <Undo2 size={12} />
          </button>
          <button
            type="button"
            className="kanji-ctrl-btn"
            disabled={drawnCount === 0}
            onClick={() => {
              userStrokesRef.current = [];
              setDrawnCount(0);
              redrawCanvas();
            }}
          >
            <Eraser size={12} />
            <span>{isVi ? 'Xóa' : 'Clear'}</span>
          </button>
        </div>
      )}
    </div>
  );
};

function highlightMatch(text: string, term: string) {
  if (!term || !text) return text;
  const idx = text.indexOf(term);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="jisho-mark">{text.slice(idx, idx + term.length)}</mark>
      {text.slice(idx + term.length)}
    </>
  );
}

export const DictionaryView: React.FC<DictionaryViewProps> = ({
  settings,
  initialQuery = '',
  dictReady,
  vocabReady,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onBack,
  onUpdateSettings,
  onMineCard,
  onCompanionReact,
}) => {
  const isVi = settings.language === 'vi';
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [query, setQuery] = useState(initialQuery);
  const [result, setResult] = useState<JishoSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTab>('all');

  // Search history persisted locally
  const [history, setHistory] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw) return JSON.parse(raw) as string[];
    } catch {
      // ignore
    }
    return [];
  });

  // Radical Picker state
  const [radicalOpen, setRadicalOpen] = useState(false);
  const [radicalCatalog, setRadicalCatalog] = useState<JishoRadicalGroup[]>([]);
  const [selectedRadicals, setSelectedRadicals] = useState<string[]>([]);
  const [radicalMatches, setRadicalMatches] = useState<JishoRadicalMatchResult | null>(null);

  // Per-card interactive state
  const [expandedWritingId, setExpandedWritingId] = useState<string | null>(null);
  const [expandedExamplesId, setExpandedExamplesId] = useState<string | null>(null);
  const [viTranslations, setViTranslations] = useState<Record<string, string>>({});
  const [viLoadingKeys, setViLoadingKeys] = useState<Set<string>>(new Set());

  // Expanded grammar detail (BunproGrammarCard)
  const [expandedGrammarKey, setExpandedGrammarKey] = useState<string | null>(null);
  const [grammarDetailCache, setGrammarDetailCache] = useState<Record<string, GrammarEntryDetail>>({});
  const [grammarLoadingKey, setGrammarLoadingKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  // Focus search input on open & handle Esc
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Load Radical Catalog lazily when picker opens
  useEffect(() => {
    if (!radicalOpen || radicalCatalog.length > 0 || !vocabReady) return;
    window.desktopApi
      .getRadicalCatalog()
      .then(setRadicalCatalog)
      .catch(console.error);
  }, [radicalOpen, radicalCatalog.length, vocabReady]);

  // Recompute Kanji matching selected radicals live
  useEffect(() => {
    if (selectedRadicals.length === 0) {
      setRadicalMatches(null);
      return;
    }
    window.desktopApi
      .findKanjiByRadicals(selectedRadicals)
      .then(setRadicalMatches)
      .catch(console.error);
  }, [selectedRadicals]);

  const recordHistory = useCallback((q: string) => {
    const clean = q.trim();
    if (!clean || clean.length < 1) return;
    setHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item !== clean)].slice(0, 14);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Debounced Jisho Pro live search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult(null);
      setSearching(false);
      return;
    }
    if (!vocabReady && !dictReady) return;

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      window.desktopApi
        .jishoSearch(trimmed)
        .then((res) => {
          if (cancelled) return;
          setResult(res);
          // Smart tab auto-selection matching Jisho.org (#kanji, #words, #sentences, #grammar)
          if (res.parsed.mode === 'kanji') {
            setActiveTab('kanji');
          } else if (res.parsed.mode === 'words') {
            setActiveTab('words');
          } else if (res.parsed.mode === 'sentences') {
            setActiveTab('sentences');
          } else if (res.parsed.mode === 'grammar') {
            setActiveTab('grammar');
          } else if (res.words.length === 0 && res.kanji.length > 0) {
            setActiveTab('kanji');
          } else if (res.words.length === 0 && res.grammar.length > 0) {
            setActiveTab('grammar');
          } else {
            setActiveTab('all');
          }
        })
        .catch(console.error)
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 140);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, vocabReady, dictReady]);

  const runImmediateQuery = useCallback(
    (nextQ: string) => {
      setQuery(nextQ);
      recordHistory(nextQ);
      inputRef.current?.focus();
    },
    [recordHistory]
  );

  const toggleHashtag = (tag: string) => {
    const lower = tag.toLowerCase();
    const re = new RegExp(`(?:^|\\s)${lower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i');
    let next: string;
    if (re.test(query)) {
      next = query.replace(re, ' ').replace(/\s+/g, ' ').trim();
    } else {
      // Mutually exclusive mode/JLPT replacement for clean UX
      let base = query;
      if (['#kanji', '#words', '#sentences', '#grammar'].includes(lower)) {
        base = base.replace(/(?:^|\s)#(?:kanji|words|sentences|grammar)(?=\s|$)/gi, ' ');
      } else if (/^#jlpt-n[1-5]$/.test(lower)) {
        base = base.replace(/(?:^|\s)#(?:jlpt-?)?n[1-5](?=\s|$)/gi, ' ');
      } else if (['#verb', '#adj', '#noun'].includes(lower)) {
        base = base.replace(/(?:^|\s)#(?:verb|adj|noun|adv|exp)(?=\s|$)/gi, ' ');
      }
      next = `${base.trim()} ${tag}`.trim();
    }
    setQuery(next);
    inputRef.current?.focus();
  };

  const toggleRadical = (rad: string) => {
    setSelectedRadicals((prev) =>
      prev.includes(rad) ? prev.filter((r) => r !== rad) : [...prev, rad]
    );
  };

  const openRadicalWithChar = (radChar: string) => {
    setRadicalOpen(true);
    setSelectedRadicals([radChar]);
  };

  const handleTranslateVi = async (cacheKey: string, sourceText: string) => {
    if (!sourceText.trim() || viTranslations[cacheKey]) return;
    setViLoadingKeys((prev) => new Set(prev).add(cacheKey));
    try {
      const tr = await window.desktopApi.translateParagraph(sourceText, 'vi');
      const translated = tr.translatedVi || tr.translatedText;
      if (translated) {
        setViTranslations((prev) => ({ ...prev, [cacheKey]: translated }));
      }
    } catch {
      setViTranslations((prev) => ({
        ...prev,
        [cacheKey]: isVi ? 'Không thể dịch lúc này (kiểm tra mạng).' : 'Translation unavailable.',
      }));
    } finally {
      setViLoadingKeys((prev) => {
        const next = new Set(prev);
        next.delete(cacheKey);
        return next;
      });
    }
  };

  const handleToggleGrammarDetail = async (key: string) => {
    if (expandedGrammarKey === key) {
      setExpandedGrammarKey(null);
      return;
    }
    setExpandedGrammarKey(key);
    if (grammarDetailCache[key]) return;
    setGrammarLoadingKey(key);
    try {
      const detail = await window.desktopApi.getGrammarDetail(key);
      if (detail) {
        setGrammarDetailCache((prev) => ({ ...prev, [key]: detail }));
      }
    } finally {
      setGrammarLoadingKey(null);
    }
  };

  const handleMineWord = (w: VocabEntryResult, target?: 'local' | 'anki') => {
    const meaning = w.senses
      .slice(0, 2)
      .map((s) => s.glosses.slice(0, 3).join(', '))
      .join(' | ');
    const firstEx = w.examples[0];
    onMineCard({
      kind: 'vocab',
      sourceKey: `vocab:${w.id}`,
      expression: w.headword,
      reading: w.reading,
      jlpt: w.jlpt,
      pitch: w.pitch,
      meaning,
      sentenceJp: firstEx?.jp || '',
      extraExamples: w.examples.slice(0, 3).map((e) => ({ jp: e.jp, en: e.en })),
      bookTitle: 'Jisho Pro Dictionary',
      target,
    });
  };

  const handleMineKanji = (k: JishoKanjiCard, target?: 'local' | 'anki') => {
    const hvPrefix = k.hanViet ? `[${k.hanViet}] ` : '';
    const meaning = `${hvPrefix}${k.meanings.slice(0, 4).join('; ')}`;
    const firstComp = k.compounds[0];
    onMineCard({
      kind: 'vocab',
      sourceKey: `kanji:${k.char}`,
      expression: k.char,
      reading: [k.on, k.kun].filter(Boolean).join(' / '),
      jlpt: (['N1', 'N2', 'N3', 'N4', 'N5'].includes(k.jlpt) ? k.jlpt : 'other') as JlptLevel,
      meaning,
      sentenceJp: firstComp ? `${firstComp.headword}（${firstComp.reading}）— ${firstComp.meaning}` : '',
      bookTitle: 'Jisho Pro #kanji',
      target,
    });
  };

  const handleMineSentence = (s: JishoSentenceHit, target?: 'local' | 'anki') => {
    onMineCard({
      kind: 'vocab',
      sourceKey: `sent:${s.headword}:${s.jp.slice(0, 18)}`,
      expression: s.headword,
      reading: s.reading,
      jlpt: s.jlpt,
      meaning: s.en,
      sentenceJp: s.jp,
      bookTitle: 'Jisho Pro Sentences',
      target,
    });
  };

  // Live Romaji hint inside search bar when user types ASCII romaji
  const liveRomajiPreview = useMemo(() => {
    const stripped = query.replace(/[#＃][a-zA-Z0-9_:-]+/g, '').trim();
    if (!stripped || !/^[a-zA-Z'\-\s]+$/.test(stripped) || stripped.length < 2) return '';
    const hira = romajiToHiragana(stripped, true);
    if (!hira || /[a-z]/i.test(hira)) return '';
    return hira;
  }, [query]);

  const availableRadicalSet = useMemo(() => {
    if (!radicalMatches || selectedRadicals.length === 0) return null;
    return new Set(radicalMatches.availableRadicals);
  }, [radicalMatches, selectedRadicals.length]);

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(settings.theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    onUpdateSettings({ theme: next });
  };

  const renderWordCard = (w: VocabEntryResult) => {
    const srcKey = `vocab:${w.id}`;
    const isMined = minedKeys.has(srcKey);
    const isAnkiAdded = Boolean(ankiAddedKeys?.has(srcKey));
    const isAnkiPending = Boolean(ankiPendingKeys?.has(srcKey));
    const ankiEnabled = Boolean(settings.ankiConnect?.enabled);
    const showWriting = expandedWritingId === w.id;
    const showExamples = expandedExamplesId === w.id;
    const viKey = `word:${w.id}`;
    const englishGlossText = w.senses
      .slice(0, 3)
      .map((s) => s.glosses.slice(0, 3).join(', '))
      .join('; ');
    const hasKanji = /[\u4E00-\u9FFF\u3400-\u4DBF]/.test(w.headword);

    return (
      <article key={w.id} className="jisho-word-card">
        <div className="jisho-word-head">
          <div className="jisho-word-title-group">
            <div className="jisho-word-reading">{w.reading}</div>
            <div className="jisho-word-hw-row">
              <h3 className="jisho-word-hw">{w.headword}</h3>
              <SpeakButton
                text={w.headword}
                reading={w.reading}
                isSingleWord
                size={15}
                className="jisho-speak-btn"
              />
            </div>
          </div>

          <div className="jisho-word-badges">
            {w.common && (
              <span className="jisho-badge jisho-badge-common">
                {isVi ? 'Thông dụng' : 'Common'}
              </span>
            )}
            {w.jlpt !== 'other' && (
              <span className={`jlpt-badge jlpt-${w.jlpt.toLowerCase()}`}>{w.jlpt}</span>
            )}
            <PitchAccentBadge reading={w.reading} pitch={w.pitch} />
          </div>
        </div>

        <ol className="jisho-sense-list">
          {w.senses.slice(0, 5).map((sense, idx) => (
            <li key={idx} className="jisho-sense-item">
              {sense.pos.length > 0 && (
                <span className="jisho-pos-tag">{sense.pos.slice(0, 2).join(', ')}</span>
              )}
              <span className="jisho-gloss-text">{sense.glosses.join('; ')}</span>
            </li>
          ))}
        </ol>

        {viTranslations[viKey] && (
          <div className="jisho-vi-box">
            <span className="jisho-vi-pill">VI</span>
            <span>{viTranslations[viKey]}</span>
          </div>
        )}

        <div className="jisho-word-actions">
          <button
            type="button"
            className="btn btn-subtle btn-xs"
            disabled={viLoadingKeys.has(viKey)}
            onClick={() => handleTranslateVi(viKey, englishGlossText)}
          >
            {viLoadingKeys.has(viKey) ? (
              <Loader2 size={12} className="spin" />
            ) : (
              <Languages size={12} />
            )}
            <span>{isVi ? 'Dịch Việt' : 'Translate VI'}</span>
          </button>

          {hasKanji && (
            <>
              <button
                type="button"
                className={`btn btn-subtle btn-xs ${showWriting ? 'active' : ''}`}
                onClick={() => setExpandedWritingId(showWriting ? null : w.id)}
              >
                <PenTool size={12} />
                <span>{isVi ? 'Cách viết' : 'Strokes'}</span>
              </button>
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={() => runImmediateQuery(`${w.headword} #kanji`)}
                title={isVi ? 'Phân tích từng chữ Kanji (#kanji)' : 'Inspect each Kanji (#kanji)'}
              >
                <Hash size={12} />
                <span>#kanji</span>
              </button>
            </>
          )}

          {w.examples.length > 0 && (
            <button
              type="button"
              className={`btn btn-subtle btn-xs ${showExamples ? 'active' : ''}`}
              onClick={() => setExpandedExamplesId(showExamples ? null : w.id)}
            >
              <MessageSquareQuote size={12} />
              <span>
                {isVi ? 'Ví dụ' : 'Examples'} ({w.examples.length})
              </span>
            </button>
          )}

          <div className="jisho-word-mine-group">
            <button
              type="button"
              className={`btn btn-xs ${isMined ? 'btn-subtle' : 'btn-secondary'}`}
              onClick={() => handleMineWord(w, 'local')}
            >
              {isMined ? <Check size={12} /> : <PlusCircle size={12} />}
              <span>{isMined ? (isVi ? 'Đã thêm Deck' : 'In Deck') : '+ Deck'}</span>
            </button>

            {ankiEnabled && (
              <button
                type="button"
                className={`btn btn-xs ${isAnkiAdded ? 'btn-subtle' : 'btn-primary'}`}
                disabled={isAnkiPending}
                onClick={() => handleMineWord(w, 'anki')}
              >
                {isAnkiPending ? (
                  <Loader2 size={12} className="spin" />
                ) : isAnkiAdded ? (
                  <Check size={12} />
                ) : (
                  <Send size={12} />
                )}
                <span>{isAnkiAdded ? 'Anki ✓' : '+ Anki'}</span>
              </button>
            )}
          </div>
        </div>

        {showWriting && (
          <div className="jisho-inline-writing">
            <KanjiWritingPanel
              word={w.headword}
              language={settings.language}
              compact
              onClose={() => setExpandedWritingId(null)}
            />
          </div>
        )}

        {showExamples && w.examples.length > 0 && (
          <div className="jisho-word-examples">
            {w.examples.map((ex, idx) => (
              <div key={idx} className="jisho-mini-example">
                <div className="jisho-mini-ex-jp">
                  <span>{highlightMatch(ex.jp, ex.highlightTerm || w.headword)}</span>
                  <SpeakButton text={ex.jp} size={13} className="jisho-speak-btn-sm" />
                </div>
                {ex.en && <div className="jisho-mini-ex-en">{ex.en}</div>}
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  const renderKanjiCard = (k: JishoKanjiCard, index: number) => {
    const srcKey = `kanji:${k.char}`;
    const isMined = minedKeys.has(srcKey);
    const isAnkiAdded = Boolean(ankiAddedKeys?.has(srcKey));
    const isAnkiPending = Boolean(ankiPendingKeys?.has(srcKey));
    const ankiEnabled = Boolean(settings.ankiConnect?.enabled);
    const viKey = `kanji:${k.char}`;
    const onList = (k.on || '')
      .split(/[、,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const kunList = (k.kun || '')
      .split(/[、,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    return (
      <article key={k.char} className="jisho-kanji-card">
        {/* Left column: Inline animated KanjiVG stroke order + trace practice */}
        <InlineKanjiStage kanji={k} autoPlay={index === 0} isVi={isVi} />

        {/* Right column: Full Jisho #kanji breakdown + Vietnamese Hán Việt + Compounds + Confusables */}
        <div className="jisho-kanji-body">
          <div className="jisho-kanji-hero">
            <div className="jisho-kanji-hero-left">
              <span className="jisho-kanji-glyph">{k.char}</span>
              <div className="jisho-kanji-hero-meta">
                <div className="jisho-kanji-badges">
                  {k.hanViet && (
                    <span
                      className="jisho-hv-hero-badge"
                      title={isVi ? 'Âm Hán Việt chuẩn Unihan' : 'Sino-Vietnamese (Hán Việt)'}
                    >
                      {k.hanViet}
                    </span>
                  )}
                  {k.jlpt && k.jlpt !== 'other' && (
                    <span className={`jlpt-badge jlpt-${k.jlpt.toLowerCase()}`}>
                      JLPT {k.jlpt}
                    </span>
                  )}
                  <span className="jisho-stroke-pill">
                    {k.strokeCount} {isVi ? 'nét' : 'strokes'}
                  </span>
                </div>

                {k.meanings.length > 0 && (
                  <div className="jisho-kanji-meanings">{k.meanings.join(', ')}</div>
                )}
              </div>
            </div>

            <div className="jisho-kanji-hero-actions">
              <SpeakButton
                text={k.char}
                reading={kunList[0]?.replace(/[.-].*$/, '') || onList[0]}
                isSingleWord
                size={15}
                className="jisho-speak-btn"
              />
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={() => runImmediateQuery(`*${k.char}* #words`)}
                title={isVi ? `Tìm tất cả từ chứa「${k.char}」` : `Find words containing ${k.char}`}
              >
                <Search size={12} />
                <span>*{k.char}*</span>
              </button>
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                disabled={viLoadingKeys.has(viKey) || k.meanings.length === 0}
                onClick={() => {
                  const cleanMeanings = k.meanings
                    .filter((m) => !/\bradical\s*\(no\.\s*\d+\)/i.test(m))
                    .slice(0, 6);
                  handleTranslateVi(viKey, (cleanMeanings.length > 0 ? cleanMeanings : k.meanings).join(', '));
                }}
              >
                {viLoadingKeys.has(viKey) ? (
                  <Loader2 size={12} className="spin" />
                ) : (
                  <Languages size={12} />
                )}
                <span>{isVi ? 'Dịch Việt' : 'VI'}</span>
              </button>
              <button
                type="button"
                className={`btn btn-xs ${isMined ? 'btn-subtle' : 'btn-secondary'}`}
                onClick={() => handleMineKanji(k, 'local')}
              >
                {isMined ? <Check size={12} /> : <PlusCircle size={12} />}
                <span>{isMined ? (isVi ? 'Đã thêm' : 'In Deck') : '+ Deck'}</span>
              </button>
              {ankiEnabled && (
                <button
                  type="button"
                  className={`btn btn-xs ${isAnkiAdded ? 'btn-subtle' : 'btn-primary'}`}
                  disabled={isAnkiPending}
                  onClick={() => handleMineKanji(k, 'anki')}
                >
                  {isAnkiPending ? (
                    <Loader2 size={12} className="spin" />
                  ) : isAnkiAdded ? (
                    <Check size={12} />
                  ) : (
                    <Send size={12} />
                  )}
                  <span>{isAnkiAdded ? 'Anki ✓' : '+ Anki'}</span>
                </button>
              )}
            </div>
          </div>

          {viTranslations[viKey] && (
            <div className="jisho-vi-box">
              <span className="jisho-vi-pill">VI</span>
              <span>{viTranslations[viKey]}</span>
            </div>
          )}

          {/* Readings: On'yomi & Kun'yomi (clickable!) */}
          {(onList.length > 0 || kunList.length > 0) && (
            <div className="jisho-readings-grid">
              {kunList.length > 0 && (
                <div className="jisho-reading-row">
                  <span className="jisho-reading-label">Kun:</span>
                  <div className="jisho-reading-chips">
                    {kunList.map((r) => (
                      <button
                        key={`kun-${r}`}
                        type="button"
                        className="jisho-reading-chip is-kun"
                        onClick={() => runImmediateQuery(r.replace(/[.-]/g, ''))}
                        title={isVi ? `Tra từ đọc là ${r}` : `Search reading ${r}`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {onList.length > 0 && (
                <div className="jisho-reading-row">
                  <span className="jisho-reading-label">On:</span>
                  <div className="jisho-reading-chips">
                    {onList.map((r) => (
                      <button
                        key={`on-${r}`}
                        type="button"
                        className="jisho-reading-chip is-on"
                        onClick={() => runImmediateQuery(r)}
                        title={isVi ? `Tra từ đọc là ${r}` : `Search reading ${r}`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Radical & Structural Parts (clickable -> opens Radical Picker!) */}
          {(k.radical || k.components.length > 0) && (
            <div className="jisho-kanji-section">
              <div className="jisho-section-kicker">
                <Sparkles size={12} />
                <span>
                  {isVi
                    ? 'Bộ thủ & Cấu tạo (bấm vào bộ để tra ngược theo bộ thủ)'
                    : 'Radical & Parts (click any radical to search by radicals)'}
                </span>
              </div>
              <div className="jisho-parts-row">
                {k.radical && (
                  <button
                    type="button"
                    className="jisho-part-chip is-radical"
                    onClick={() => openRadicalWithChar(k.radical!.char)}
                  >
                    <strong>{k.radical.char}</strong>
                    <span>{isVi ? k.radical.nameVi : k.radical.nameEn}</span>
                  </button>
                )}
                {k.components
                  .filter((c) => c.char !== k.radical?.char)
                  .map((c) => (
                    <button
                      key={c.char}
                      type="button"
                      className="jisho-part-chip"
                      onClick={() => openRadicalWithChar(c.char)}
                    >
                      <strong>{c.char}</strong>
                      <span>{isVi ? c.nameVi : c.nameEn}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}

          {/* Recognition Tip */}
          <div className="jisho-kanji-tip">
            💡 {isVi ? k.recognitionTipVi : k.recognitionTipEn}
          </div>

          {/* Common Compound Words (just like Jisho.org On/Kun compounds!) */}
          {k.compounds.length > 0 && (
            <div className="jisho-kanji-section">
              <div className="jisho-section-kicker">
                <BookA size={12} />
                <span>
                  {isVi
                    ? `Từ ghép thông dụng chứa「${k.char}」`
                    : `Common Compound Words with「${k.char}」`}
                </span>
              </div>
              <div className="jisho-compounds-grid">
                {k.compounds.map((comp) => (
                  <div
                    key={comp.id}
                    className="jisho-compound-chip"
                    onClick={() => runImmediateQuery(comp.headword)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') runImmediateQuery(comp.headword);
                    }}
                  >
                    <div className="jisho-comp-top">
                      <span className="jisho-comp-hw">{comp.headword}</span>
                      <span className="jisho-comp-rd">{comp.reading}</span>
                      {comp.jlpt !== 'other' && (
                        <span className={`jlpt-badge jlpt-${comp.jlpt.toLowerCase()} is-mini`}>
                          {comp.jlpt}
                        </span>
                      )}
                      <SpeakButton
                        text={comp.headword}
                        reading={comp.reading}
                        isSingleWord
                        size={12}
                        className="jisho-speak-btn-sm"
                        stopPropagation
                      />
                    </div>
                    <div className="jisho-comp-mean">{comp.meaning}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Visually Confusable Kanji Peers */}
          {k.similarKanji.length > 0 && (
            <div className="jisho-kanji-section">
              <div className="jisho-section-kicker">
                <span>
                  {isVi
                    ? '👀 Kanji hình dáng dễ nhầm (bấm để xem chi tiết):'
                    : '👀 Visually Confusable Kanji (click to inspect):'}
                </span>
              </div>
              <div className="jisho-similar-row">
                {k.similarKanji.map((peer) => (
                  <button
                    key={peer.char}
                    type="button"
                    className="jisho-similar-pill"
                    onClick={() => runImmediateQuery(`${peer.char} #kanji`)}
                  >
                    <span className="jisho-sim-char">{peer.char}</span>
                    <span className="jisho-sim-info">
                      <strong>{peer.hanViet || peer.meaning.split(',')[0] || peer.char}</strong>
                      <small>{isVi ? peer.diffNoteVi : peer.diffNoteEn}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </article>
    );
  };

  const wordCount = result?.words.length || 0;
  const kanjiCount = result?.kanji.length || 0;
  const sentCount = result?.sentences.length || 0;
  const gramCount = result?.grammar.length || 0;

  return (
    <div className="jisho-shell">
      {/* Slim Top Navigation Bar */}
      <header className="jisho-topbar">
        <div className="jisho-topbar-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>{isVi ? 'Quay lại' : 'Back'}</span>
          </button>
          <div className="jisho-brand">
            <span className="jisho-brand-mark">辞</span>
            <div>
              <h1 className="jisho-brand-title">
                Jisho Pro <span className="jisho-offline-pill">100% Offline</span>
              </h1>
              <p className="jisho-brand-sub">
                {isVi
                  ? '219k JMdict • 242k Pitch Accent • 6.5k KanjiVG & Hán Việt • 28k Ví dụ • Bee’s Grammar'
                  : '219k JMdict • 242k Pitch Accent • 6.5k KanjiVG & Hán Việt • 28k Sentences • Bee’s Grammar'}
              </p>
            </div>
          </div>
        </div>

        <div className="jisho-topbar-right">
          <kbd className="jisho-kbd-hint" title="Global shortcut">
            Ctrl + K
          </kbd>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              onUpdateSettings({ language: settings.language === 'vi' ? 'en' : 'vi' })
            }
          >
            <Languages size={15} />
            <span>{isVi ? 'VI' : 'EN'}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={cycleTheme}
            title={isVi ? 'Đổi giao diện Sáng / Sepia / Tối' : 'Cycle Light / Sepia / Dark theme'}
          >
            {settings.theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
        </div>
      </header>

      {/* Hero Search Header */}
      <section className="jisho-search-hero">
        <div className="jisho-search-container">
          <form
            className="jisho-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              recordHistory(query);
            }}
          >
            <button
              type="button"
              className={`jisho-radical-toggle ${radicalOpen ? 'active' : ''}`}
              onClick={() => setRadicalOpen((v) => !v)}
              title={
                isVi
                  ? 'Mở bảng tra Kanji theo nhiều Bộ thủ (giống Jisho.org)'
                  : 'Toggle Jisho Multi-Radical Kanji Picker'
              }
            >
              <Grid2x2 size={16} />
              <span>{isVi ? 'Bộ thủ' : 'Radicals'}</span>
              {selectedRadicals.length > 0 && (
                <span className="jisho-rad-count">{selectedRadicals.length}</span>
              )}
            </button>

            <div className="jisho-input-wrap">
              <Search size={17} className="jisho-input-icon" />
              <input
                ref={inputRef}
                type="text"
                className="jisho-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isVi
                    ? 'Nhập Kanji, Kana, Romaji, English, âm Hán Việt... vd: 心配 #kanji, tâm phối, *する #n4'
                    : 'Search Kanji, Kana, Romaji, English, Hán Việt... e.g. 心配 #kanji, *する #n4'
                }
              />
              {liveRomajiPreview && (
                <span className="jisho-romaji-preview">→ {liveRomajiPreview}</span>
              )}
              {searching && <Loader2 size={15} className="spin jisho-input-spinner" />}
              {query && (
                <button
                  type="button"
                  className="jisho-clear-btn"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <button type="submit" className="btn btn-primary jisho-search-submit">
              <Search size={15} />
              <span>{isVi ? 'Tra từ' : 'Search'}</span>
            </button>
          </form>

          {/* Quick Hashtag Filter Chips */}
          <div className="jisho-filter-strip">
            {QUICK_FILTER_TAGS.map((item) => {
              const active = new RegExp(
                `(?:^|\\s)${item.tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`,
                'i'
              ).test(query);
              return (
                <button
                  key={item.tag}
                  type="button"
                  className={`jisho-filter-chip ${active ? 'active' : ''}`}
                  onClick={() => toggleHashtag(item.tag)}
                >
                  {isVi ? item.labelVi : item.labelEn}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Interactive Jisho Multi-Radical Picker Drawer */}
      {radicalOpen && (
        <section className="jisho-radical-drawer">
          <div className="jisho-radical-inner">
            <div className="jisho-radical-header">
              <div className="jisho-rad-selected">
                <strong>
                  {isVi ? 'Tra Kanji theo Bộ thủ:' : 'Multi-Radical Kanji Finder:'}
                </strong>
                {selectedRadicals.length === 0 ? (
                  <span className="muted-inline">
                    {isVi
                      ? 'Chọn 1 hoặc nhiều bộ thủ (vd: 酉 + 己 → tìm ra 配)'
                      : 'Select 1+ radicals (e.g. 酉 + 己 → finds 配)'}
                  </span>
                ) : (
                  <>
                    {selectedRadicals.map((r) => (
                      <button
                        key={r}
                        type="button"
                        className="jisho-selected-rad-pill"
                        onClick={() => toggleRadical(r)}
                      >
                        <span>{r}</span>
                        <X size={11} />
                      </button>
                    ))}
                    <button
                      type="button"
                      className="btn btn-subtle btn-xs"
                      onClick={() => setSelectedRadicals([])}
                    >
                      {isVi ? 'Xóa chọn' : 'Reset'}
                    </button>
                  </>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setRadicalOpen(false)}
                aria-label="Close radical picker"
              >
                <X size={15} />
              </button>
            </div>

            {/* Matched Kanji Results Strip */}
            {radicalMatches && selectedRadicals.length > 0 && (
              <div className="jisho-rad-matches">
                <div className="jisho-rad-matches-label">
                  {isVi
                    ? `Tìm thấy ${radicalMatches.totalCount} chữ Kanji khớp (bấm để xem #kanji, bấm + để nối vào ô tìm kiếm):`
                    : `${radicalMatches.totalCount} matching Kanji (click to inspect #kanji, or + to append):`}
                </div>
                {radicalMatches.kanji.length === 0 ? (
                  <div className="muted-inline">
                    {isVi ? 'Không có Kanji nào chứa đồng thời các bộ này.' : 'No Kanji match all selected radicals.'}
                  </div>
                ) : (
                  <div className="jisho-rad-kanji-grid">
                    {radicalMatches.kanji.slice(0, 96).map((hit) => (
                      <div key={hit.char} className="jisho-rad-kanji-tile">
                        <button
                          type="button"
                          className="jisho-rad-kanji-main"
                          onClick={() => {
                            runImmediateQuery(`${hit.char} #kanji`);
                            setRadicalOpen(false);
                          }}
                          title={`${hit.char} — ${hit.hanViet || hit.meaning} (${hit.strokes} ${isVi ? 'nét' : 'str'})`}
                        >
                          <span className="jrk-char">{hit.char}</span>
                          {hit.hanViet && (
                            <span className="jrk-hv">{hit.hanViet.split(',')[0]}</span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="jrk-append"
                          title={isVi ? 'Thêm vào ô tìm kiếm' : 'Append to search box'}
                          onClick={() => {
                            setQuery((prev) => `${prev.replace(/#kanji/gi, '').trim()}${hit.char}`);
                          }}
                        >
                          +
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Radical Grid Grouped by Stroke Count */}
            <div className="jisho-rad-grid-scroll">
              {radicalCatalog.map((group) => (
                <div key={group.strokes} className="jisho-rad-stroke-group">
                  <span className="jisho-rad-stroke-num" title={`${group.strokes} strokes`}>
                    {group.strokes}
                  </span>
                  {group.radicals.map((rad) => {
                    const isSelected = selectedRadicals.includes(rad.char);
                    const isDisabled =
                      !isSelected &&
                      availableRadicalSet !== null &&
                      !availableRadicalSet.has(rad.char);
                    return (
                      <button
                        key={rad.char}
                        type="button"
                        disabled={isDisabled}
                        className={`jisho-rad-btn ${isSelected ? 'selected' : ''} ${
                          isDisabled ? 'disabled' : ''
                        }`}
                        onClick={() => toggleRadical(rad.char)}
                        title={`${rad.char} — ${isVi ? rad.nameVi : rad.nameEn} (${rad.count} Kanji)`}
                      >
                        {rad.char}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Main Content Scroll Area */}
      <main className="jisho-main">
        {!query.trim() ? (
          /* Clean Landing / Discovery View */
          <div className="jisho-landing">
            {history.length > 0 && (
              <div className="jisho-landing-block">
                <div className="jisho-landing-head">
                  <span className="jisho-landing-title">
                    <History size={15} />
                    <span>{isVi ? 'Lịch sử tra gần đây' : 'Recent Searches'}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      setHistory([]);
                      try {
                        localStorage.removeItem(HISTORY_KEY);
                      } catch {
                        // ignore
                      }
                    }}
                  >
                    {isVi ? 'Xóa lịch sử' : 'Clear'}
                  </button>
                </div>
                <div className="jisho-history-chips">
                  {history.map((h) => (
                    <button
                      key={h}
                      type="button"
                      className="jisho-history-chip"
                      onClick={() => runImmediateQuery(h)}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="jisho-landing-block">
              <div className="jisho-landing-head">
                <span className="jisho-landing-title">
                  <Sparkles size={15} />
                  <span>
                    {isVi
                      ? 'Tính năng độc quyền — Bấm để dùng thử ngay'
                      : 'Signature Power Queries — Click to Try'}
                  </span>
                </span>
              </div>
              <div className="jisho-examples-grid">
                {QUICK_EXAMPLES.map((ex) => (
                  <button
                    key={ex.query}
                    type="button"
                    className="jisho-example-card"
                    onClick={() => runImmediateQuery(ex.query)}
                  >
                    <div className="jisho-ex-query">{ex.query}</div>
                    <div className="jisho-ex-desc">{isVi ? ex.vi : ex.en}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="jisho-landing-block">
              <div className="jisho-landing-head">
                <span className="jisho-landing-title">
                  <BookMarked size={15} />
                  <span>{isVi ? 'Khám phá nhanh theo cấp độ JLPT' : 'Quick JLPT Explorer'}</span>
                </span>
              </div>
              <div className="jisho-jlpt-quick-row">
                {(['N5', 'N4', 'N3', 'N2', 'N1'] as const).map((lvl) => (
                  <div key={lvl} className="jisho-jlpt-pair">
                    <button
                      type="button"
                      className={`jisho-jlpt-explore-btn jlpt-btn-${lvl.toLowerCase()}`}
                      onClick={() => runImmediateQuery(`#kanji #jlpt-${lvl.toLowerCase()}`)}
                    >
                      Kanji {lvl}
                    </button>
                    <button
                      type="button"
                      className="btn btn-subtle btn-xs"
                      onClick={() => runImmediateQuery(`#words #common #jlpt-${lvl.toLowerCase()}`)}
                    >
                      {isVi ? `Từ ${lvl}` : `${lvl} Words`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Active Search Results */
          <div className="jisho-results-wrap">
            {/* Result Tabs Bar */}
            <div className="jisho-tabs-bar">
              <div className="jisho-tabs-left">
                <button
                  type="button"
                  className={`jisho-tab ${activeTab === 'all' ? 'active' : ''}`}
                  onClick={() => setActiveTab('all')}
                >
                  {isVi ? 'Tất cả' : 'All'}
                </button>
                <button
                  type="button"
                  className={`jisho-tab ${activeTab === 'kanji' ? 'active' : ''}`}
                  onClick={() => setActiveTab('kanji')}
                >
                  Kanji <span className="jisho-tab-badge">{kanjiCount}</span>
                </button>
                <button
                  type="button"
                  className={`jisho-tab ${activeTab === 'words' ? 'active' : ''}`}
                  onClick={() => setActiveTab('words')}
                >
                  {isVi ? 'Từ vựng' : 'Words'} <span className="jisho-tab-badge">{wordCount}</span>
                </button>
                <button
                  type="button"
                  className={`jisho-tab ${activeTab === 'sentences' ? 'active' : ''}`}
                  onClick={() => setActiveTab('sentences')}
                >
                  {isVi ? 'Ví dụ' : 'Sentences'}{' '}
                  <span className="jisho-tab-badge">{sentCount}</span>
                </button>
                <button
                  type="button"
                  className={`jisho-tab ${activeTab === 'grammar' ? 'active' : ''}`}
                  onClick={() => setActiveTab('grammar')}
                >
                  {isVi ? 'Ngữ pháp' : 'Grammar'}{' '}
                  <span className="jisho-tab-badge">{gramCount}</span>
                </button>
              </div>

              {result && (
                <div className="jisho-speed-meta">
                  <span>⚡ {result.elapsedMs}ms offline</span>
                  {result.parsed.romajiKana && (
                    <span className="jisho-parsed-pill">
                      Romaji → {result.parsed.romajiKana}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Tab 1: ALL — Jisho Classic 2-Column Layout (Words Left + Kanji Sidebar Right) */}
            {activeTab === 'all' && result && (
              <div className="jisho-all-grid">
                <div className="jisho-all-words">
                  {result.words.length === 0 ? (
                    <div className="jisho-empty-state">
                      <p>
                        {isVi
                          ? `Không tìm thấy từ vựng cho "${result.parsed.raw}".`
                          : `No words found for "${result.parsed.raw}".`}
                      </p>
                      {result.kanji.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setActiveTab('kanji')}
                        >
                          {isVi
                            ? `Xem ${result.kanji.length} kết quả Kanji →`
                            : `View ${result.kanji.length} Kanji results →`}
                        </button>
                      )}
                    </div>
                  ) : (
                    result.words.map(renderWordCard)
                  )}
                </div>

                {/* Right Jisho-style Kanji Sidebar */}
                {result.kanji.length > 0 && (
                  <aside className="jisho-kanji-sidebar">
                    <div className="jisho-sidebar-head">
                      <strong>
                        {isVi
                          ? `Kanji liên quan (${result.kanji.length})`
                          : `Kanji Breakdown (${result.kanji.length})`}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-subtle btn-xs"
                        onClick={() => setActiveTab('kanji')}
                      >
                        {isVi ? 'Xem chi tiết #kanji →' : 'Full #kanji →'}
                      </button>
                    </div>
                    <div className="jisho-sidebar-list">
                      {result.kanji.slice(0, 8).map((k) => (
                        <div
                          key={k.char}
                          className="jisho-sidebar-kanji"
                          onClick={() => runImmediateQuery(`${k.char} #kanji`)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') runImmediateQuery(`${k.char} #kanji`);
                          }}
                        >
                          <div className="jsk-glyph">{k.char}</div>
                          <div className="jsk-info">
                            <div className="jsk-top">
                              {k.hanViet && (
                                <span className="jsk-hv">{k.hanViet.split(',')[0]}</span>
                              )}
                              {k.jlpt !== 'other' && (
                                <span className={`jlpt-badge jlpt-${k.jlpt.toLowerCase()} is-mini`}>
                                  {k.jlpt}
                                </span>
                              )}
                              <span className="jsk-strokes">
                                {k.strokeCount} {isVi ? 'nét' : 'str'}
                              </span>
                            </div>
                            <div className="jsk-mean">{k.meanings.slice(0, 3).join(', ')}</div>
                            <div className="jsk-readings">
                              {[k.kun, k.on].filter(Boolean).join(' • ')}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </aside>
                )}
              </div>
            )}

            {/* Tab 2: Signature #kanji Deep Breakdown Cards */}
            {activeTab === 'kanji' && result && (
              <div className="jisho-kanji-list">
                {result.kanji.length === 0 ? (
                  <div className="jisho-empty-state">
                    <p>
                      {isVi
                        ? 'Không tìm thấy chữ Kanji phù hợp. Hãy thử gõ Kanji (vd: 心配 #kanji), âm Hán Việt (tâm), hoặc mở bảng Bộ thủ!'
                        : 'No matching Kanji found. Try entering Kanji (e.g. 心配 #kanji), readings, meanings, or use the Radical Picker!'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setRadicalOpen(true)}
                    >
                      <Grid2x2 size={14} />
                      <span>{isVi ? 'Mở bảng Bộ thủ' : 'Open Radical Picker'}</span>
                    </button>
                  </div>
                ) : (
                  result.kanji.map((k, idx) => renderKanjiCard(k, idx))
                )}
              </div>
            )}

            {/* Tab 3: Words Only */}
            {activeTab === 'words' && result && (
              <div className="jisho-words-only">
                {result.words.length === 0 ? (
                  <div className="jisho-empty-state">
                    <p>
                      {isVi ? 'Không tìm thấy từ vựng phù hợp.' : 'No matching words found.'}
                    </p>
                  </div>
                ) : (
                  result.words.map(renderWordCard)
                )}
              </div>
            )}

            {/* Tab 4: Bilingual Tatoeba Sentences */}
            {activeTab === 'sentences' && result && (
              <div className="jisho-sentences-list">
                {result.sentences.length === 0 ? (
                  <div className="jisho-empty-state">
                    <p>
                      {isVi
                        ? 'Không tìm thấy câu ví dụ Tatoeba cho từ khóa này.'
                        : 'No Tatoeba example sentences matched this query.'}
                    </p>
                  </div>
                ) : (
                  result.sentences.map((s, idx) => {
                    const viKey = `sent:${idx}:${s.jp.slice(0, 12)}`;
                    const srcKey = `sent:${s.headword}:${s.jp.slice(0, 18)}`;
                    const isMined = minedKeys.has(srcKey);
                    return (
                      <article key={`${s.jp}-${idx}`} className="jisho-sentence-card">
                        <div className="jisho-sent-jp-row">
                          <div className="jisho-sent-jp">
                            {highlightMatch(s.jp, s.highlightTerm)}
                          </div>
                          <SpeakButton text={s.jp} size={15} className="jisho-speak-btn" />
                        </div>
                        {s.en && <div className="jisho-sent-en">{s.en}</div>}
                        {viTranslations[viKey] && (
                          <div className="jisho-vi-box">
                            <span className="jisho-vi-pill">VI</span>
                            <span>{viTranslations[viKey]}</span>
                          </div>
                        )}
                        <div className="jisho-sent-footer">
                          <button
                            type="button"
                            className="jisho-sent-word-tag"
                            onClick={() => runImmediateQuery(s.headword)}
                          >
                            {s.headword} ({s.reading})
                          </button>
                          {s.jlpt !== 'other' && (
                            <span className={`jlpt-badge jlpt-${s.jlpt.toLowerCase()} is-mini`}>
                              {s.jlpt}
                            </span>
                          )}
                          <button
                            type="button"
                            className="btn btn-subtle btn-xs"
                            disabled={viLoadingKeys.has(viKey)}
                            onClick={() => handleTranslateVi(viKey, s.jp)}
                          >
                            {viLoadingKeys.has(viKey) ? (
                              <Loader2 size={12} className="spin" />
                            ) : (
                              <Languages size={12} />
                            )}
                            <span>{isVi ? 'Dịch Việt' : 'VI'}</span>
                          </button>
                          <button
                            type="button"
                            className={`btn btn-xs ${isMined ? 'btn-subtle' : 'btn-secondary'}`}
                            onClick={() => handleMineSentence(s, 'local')}
                          >
                            {isMined ? <Check size={12} /> : <PlusCircle size={12} />}
                            <span>{isMined ? (isVi ? 'Đã thêm' : 'In Deck') : '+ Deck'}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 5: Bee's 17-Source / Bunpro Grammar Dictionary */}
            {activeTab === 'grammar' && result && (
              <div className="jisho-grammar-list">
                {result.grammar.length === 0 ? (
                  <div className="jisho-empty-state">
                    <p>
                      {isVi
                        ? 'Không tìm thấy điểm ngữ pháp khớp trong Bee’s Grammar Dictionary.'
                        : 'No matching grammar points in Bee’s Grammar Dictionary.'}
                    </p>
                  </div>
                ) : (
                  result.grammar.map((g) => {
                    const isOpen = expandedGrammarKey === g.key;
                    const detail = grammarDetailCache[g.key];
                    const isLoading = grammarLoadingKey === g.key;
                    return (
                      <article key={g.key} className="jisho-grammar-card">
                        <div
                          className="jisho-grammar-head"
                          onClick={() => handleToggleGrammarDetail(g.key)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleToggleGrammarDetail(g.key);
                          }}
                        >
                          <div className="jisho-grammar-title-row">
                            <span className={`jlpt-badge jlpt-${g.jlpt.toLowerCase()}`}>
                              {g.jlpt}
                            </span>
                            <strong className="jisho-grammar-hw">{g.headword}</strong>
                            {g.reading && g.reading !== g.headword && (
                              <span className="jisho-grammar-rd">{g.reading}</span>
                            )}
                          </div>
                          <div className="jisho-grammar-meaning">{g.shortMeaning}</div>
                          <div className="jisho-grammar-meta">
                            <span>{g.sources.slice(0, 3).join(' • ')}</span>
                            <span className="jisho-expand-cue">
                              {isOpen
                                ? isVi
                                  ? 'Thu gọn ▲'
                                  : 'Collapse ▲'
                                : isVi
                                  ? 'Xem giải thích & ví dụ Bunpro ▼'
                                  : 'View Bunpro explanation & examples ▼'}
                            </span>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="jisho-grammar-detail">
                            {isLoading ? (
                              <div className="jisho-loading-inline">
                                <Loader2 size={15} className="spin" />
                                <span>{isVi ? 'Đang tải chi tiết...' : 'Loading details...'}</span>
                              </div>
                            ) : detail ? (
                              <BunproGrammarCard
                                detail={detail}
                                settings={settings}
                                ankiAddedKeys={ankiAddedKeys}
                                ankiPendingKeys={ankiPendingKeys}
                                onNavigateQuery={(q) => runImmediateQuery(`${q} #grammar`)}
                                onMineExample={(ex) => {
                                  onMineCard({
                                    kind: 'grammar',
                                    sourceKey: `grammar:${ex.key}`,
                                    expression: ex.headword,
                                    reading: ex.reading,
                                    jlpt: ex.jlpt,
                                    meaning: ex.meaning,
                                    sentenceJp: ex.sentenceJp,
                                    bookTitle: 'Jisho Pro Grammar',
                                    target: ex.target,
                                  });
                                  onCompanionReact('happy');
                                }}
                              />
                            ) : null}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
