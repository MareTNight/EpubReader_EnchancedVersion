import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  BookMarked,
  Camera,
  Check,
  ChevronDown,
  Clipboard,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FolderOpen,
  Gamepad2,
  Languages,
  Link2,
  Loader2,
  Maximize2,
  Merge,
  Minimize2,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unplug,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  HoverLookupMatch,
  HoverLookupResult,
  JlptLevel,
  PageAnalysisResult,
  PageVocabAnalysisResult,
  RunningWindowInfo,
  StudyStatus,
  TextractorDetectResult,
  VnAttachedStatus,
  VnHookThread,
  VnRegexRule,
  VnSessionRecord,
  VnStoredLine,
  VnTexthookerSettings,
  VocabEntryResult,
} from '../types';
import {
  cleanVnLine,
  countVnChars,
  parseIncomingWsPayload,
} from '../../electron/vn/textCleaner';
import { scanTextAtPoint, selectScannedRange } from '../epub/pageExtractor';
import { HoverVocabPopup } from './HoverVocabPopup';
import { GrammarSidebar } from './GrammarSidebar';
import { VocabTab } from './VocabTab';
import { TranslationTab } from './TranslationTab';
import { SpeakButton } from './SpeakButton';

interface VnTexthookerViewProps {
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  vocabStatuses: Record<string, StudyStatus>;
  dictReady: boolean;
  vocabReady: boolean;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onBack: () => void;
  onOpenDictionary?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSetStudyStatus: (key: string, status: StudyStatus) => void;
  onSetVocabStatus: (vocabId: string, status: StudyStatus) => void;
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
    screenshotBase64?: string;
    target?: 'local' | 'anki' | 'both';
  }) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

const DEFAULT_VN_CFG: VnTexthookerSettings = {
  wsPrimaryUrl: 'ws://127.0.0.1:6677',
  wsSecondaryUrl: 'ws://127.0.0.1:9001',
  wsSecondaryEnabled: false,
  textractorDir: '',
  clickLookupMode: 'click',
  showFurigana: true,
  autoTranslateNewLine: false,
  captureScreenshotOnAnki: false,
  removeRepeatedChars: false,
  removeRepeatedPhrases: true,
  deduplicateConsecutive: true,
  requireJapanese: false,
  stripWhitespace: false,
  afkTimeoutSec: 60,
  fontSize: 22,
  regexRules: [],
};

const SAMPLE_VN_LINES = [
  '「放課後の古い図書館って、こんなに静かなんだな……」',
  '窓の外では強い雨が降り続いているにもかかわらず、彼女の声だけは不思議とはっきり聞こえた。',
  '「約束を破るわけにはいかない。今日のうちに真相を突き止めることにしたの。」',
];

function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatClockTime(ts: number): string {
  try {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function createEmptySession(name = 'Visual Novel'): VnSessionRecord {
  const now = Date.now();
  return {
    id: `vn-${now}-${Math.random().toString(36).slice(2, 7)}`,
    gameName: name,
    createdAt: now,
    updatedAt: now,
    totalChars: 0,
    totalLines: 0,
    elapsedSeconds: 0,
    lines: [],
  };
}

export const VnTexthookerView: React.FC<VnTexthookerViewProps> = ({
  settings,
  studyStatuses,
  vocabStatuses,
  dictReady,
  vocabReady,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onBack,
  onOpenDictionary,
  onUpdateSettings,
  onSetStudyStatus,
  onSetVocabStatus,
  onMineCard,
  onCompanionReact,
}) => {
  const isVi = settings.language === 'vi';
  const vnCfg = useMemo<VnTexthookerSettings>(
    () => ({ ...DEFAULT_VN_CFG, ...(settings.vnSettings || {}) }),
    [settings.vnSettings]
  );

  const updateVnCfg = useCallback(
    (patch: Partial<VnTexthookerSettings>) => {
      onUpdateSettings({
        vnSettings: {
          ...vnCfg,
          ...patch,
        },
      });
    },
    [vnCfg, onUpdateSettings]
  );

  // ---------------- Sessions & Dialogue Stream ----------------
  const [sessions, setSessions] = useState<VnSessionRecord[]>([]);
  const [activeSession, setActiveSession] = useState<VnSessionRecord>(() => createEmptySession());
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [analyzeScope, setAnalyzeScope] = useState<'active' | 'recent5'>('active');
  const [autoScroll, setAutoScroll] = useState(true);
  const [logSearch, setLogSearch] = useState('');
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [renameDraft, setRenameDraft] = useState('');

  // Ruby Furigana cache per line id
  const [furiganaMap, setFuriganaMap] = useState<Record<string, string>>({});
  const furiPendingRef = useRef<Set<string>>(new Set());

  // ---------------- Timer & AFK Stats ----------------
  const [timerRunning, setTimerRunning] = useState(true);
  const [isAfkPaused, setIsAfkPaused] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());

  // ---------------- Connection Modes ----------------
  const [wsEnabled, setWsEnabled] = useState(true);
  const [wsPrimaryState, setWsPrimaryState] = useState<'off' | 'connecting' | 'connected'>('connecting');
  const [wsSecondaryState, setWsSecondaryState] = useState<'off' | 'connecting' | 'connected'>('off');
  const [cliStatus, setCliStatus] = useState<VnAttachedStatus>({
    attached: false,
    clipboardWatching: false,
  });
  const [cliThreads, setCliThreads] = useState<VnHookThread[]>([]);
  const [runningWindows, setRunningWindows] = useState<RunningWindowInfo[]>([]);
  const [loadingWindows, setLoadingWindows] = useState(false);
  const [textractorInfo, setTextractorInfo] = useState<TextractorDetectResult | null>(null);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [hookCodeInput, setHookCodeInput] = useState('');

  // ---------------- Unified Popovers, Overlay & Resizable Sidebar ----------------
  const [openMenu, setOpenMenu] = useState<'none' | 'game' | 'connect' | 'options'>('none');
  const [connectTab, setConnectTab] = useState<'direct' | 'websocket' | 'clipboard'>('direct');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [miniOverlay, setMiniOverlay] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'grammar' | 'vocab' | 'translate'>('grammar');
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    Math.max(320, Math.min(640, settings.sidebarWidth || 430))
  );
  const [sidebarZoom, setSidebarZoom] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('ttsu_sidebar_zoom_v1'));
      if (Number.isFinite(saved) && saved >= 0.8 && saved <= 1.6) return saved;
    } catch {
      // ignore
    }
    return 1.0;
  });

  // New Regex rule draft
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleReplace, setNewRuleReplace] = useState('');

  // ---------------- Grammar / Vocab / Translation Analysis ----------------
  const [analysis, setAnalysis] = useState<PageAnalysisResult | null>(null);
  const [vocabAnalysis, setVocabAnalysis] = useState<PageVocabAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedJlpt, setSelectedJlpt] = useState<Set<JlptLevel>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'learning' | 'saved' | 'known'>('all');
  const [activeGrammarKey, setActiveGrammarKey] = useState<string | null>(null);
  const [requestedPassage, setRequestedPassage] = useState<string | null>(null);
  const analyzeSeqRef = useRef(0);

  // ---------------- Pinned Lookup Popup + KanjiVG Studio ----------------
  const [hoverPopup, setHoverPopup] = useState<{
    result: HoverLookupResult;
    anchorRect: DOMRect;
    contextSentence: string;
  } | null>(null);
  const [popupPinned, setPopupPinned] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('ttsu_hover_popup_pinned_v1');
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  const hoverSeqRef = useRef(0);
  const hoverThrottleRef = useRef(0);
  const pointerInPopupRef = useRef(false);
  const lastScannedSliceRef = useRef('');

  const streamWrapRef = useRef<HTMLDivElement | null>(null);
  const sidebarContainerRef = useRef<HTMLDivElement | null>(null);
  const activeSessionRef = useRef<VnSessionRecord>(activeSession);
  activeSessionRef.current = activeSession;
  const vnCfgRef = useRef<VnTexthookerSettings>(vnCfg);
  vnCfgRef.current = vnCfg;
  const translationTargetLangRef = useRef(settings.translationTargetLang);
  translationTargetLangRef.current = settings.translationTargetLang;
  const lastIngestedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const saveTimerRef = useRef<number | null>(null);

  const persistSessionDebounced = useCallback((sess: VnSessionRecord) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      window.desktopApi
        .vnSaveSession(sess)
        .then((saved) => {
          setSessions((prev) => {
            const exists = prev.some((s) => s.id === saved.id);
            const next = exists
              ? prev.map((s) => (s.id === saved.id ? saved : s))
              : [saved, ...prev];
            return next.sort((a, b) => b.updatedAt - a.updatedAt);
          });
        })
        .catch(() => {});
    }, 600);
  }, []);

  // Load saved VN sessions, Textractor status & running status on mount
  useEffect(() => {
    let cancelled = false;
    window.desktopApi
      .vnGetSessions()
      .then((list) => {
        if (cancelled) return;
        // Clean up any accidental stale empty-lines timer from earlier version
        const normalized = list.map((s) =>
          s.lines.length === 0 && s.totalChars === 0 && s.elapsedSeconds > 0
            ? { ...s, elapsedSeconds: 0 }
            : s
        );
        setSessions(normalized);
        if (normalized.length > 0) {
          setActiveSession(normalized[0]);
          setRenameDraft(normalized[0].gameName);
          const last = normalized[0].lines[normalized[0].lines.length - 1];
          if (last) setSelectedLineId(last.id);
        }
      })
      .catch(() => {});

    window.desktopApi
      .vnDetectTextractor(vnCfgRef.current.textractorDir || undefined)
      .then((det) => {
        if (cancelled) return;
        setTextractorInfo(det);
        if (det.found && !vnCfgRef.current.textractorDir) {
          updateVnCfg({ textractorDir: det.rootDir });
        }
      })
      .catch(() => {});

    window.desktopApi
      .vnGetStatus()
      .then((st) => {
        if (!cancelled) setCliStatus(st);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      window.desktopApi.setAlwaysOnTop(false).catch(() => {});
    };
  }, []);

  // ---------------- Core Line Ingestion Pipeline ----------------
  const ingestIncomingLine = useCallback(
    (rawText: string, source: 'ws' | 'cli' | 'clipboard' | 'manual', gameHint?: string) => {
      const cfg = vnCfgRef.current;
      const curSess = activeSessionRef.current;
      const prevText =
        lastIngestedRef.current.text || curSess.lines[curSess.lines.length - 1]?.text;
      const cleaned = cleanVnLine(
        rawText,
        {
          removeRepeatedChars: cfg.removeRepeatedChars,
          removeRepeatedPhrases: cfg.removeRepeatedPhrases,
          deduplicateConsecutive: cfg.deduplicateConsecutive,
          requireJapanese: source === 'clipboard' ? true : cfg.requireJapanese,
          stripWhitespace: cfg.stripWhitespace,
          regexRules: cfg.regexRules,
        },
        prevText
      );
      if (!cleaned) return;

      const now = Date.now();
      if (
        cfg.deduplicateConsecutive &&
        cleaned === lastIngestedRef.current.text &&
        now - lastIngestedRef.current.at < 8000
      ) {
        return;
      }
      lastIngestedRef.current = { text: cleaned, at: now };
      lastActivityRef.current = now;
      setIsAfkPaused(false);
      setTimerRunning(true);

      const newLine: VnStoredLine = {
        id: `ln-${now}-${Math.random().toString(36).slice(2, 6)}`,
        text: cleaned,
        timestamp: now,
        source,
      };
      const addedChars = countVnChars(cleaned);

      setActiveSession((prev) => {
        if (
          cfg.deduplicateConsecutive &&
          prev.lines.length > 0 &&
          prev.lines[prev.lines.length - 1].text === cleaned
        ) {
          return prev;
        }
        const nextLines = [...prev.lines, newLine].slice(-600);
        const isGenericName =
          prev.gameName === 'Visual Novel' ||
          prev.gameName === 'Visual Novel Session' ||
          prev.gameName === 'Sample Visual Novel';
        const nextName = isGenericName && gameHint ? gameHint : prev.gameName;
        const updated: VnSessionRecord = {
          ...prev,
          gameName: nextName,
          updatedAt: now,
          totalChars: prev.totalChars + addedChars,
          totalLines: prev.totalLines + 1,
          lines: nextLines,
        };
        persistSessionDebounced(updated);
        return updated;
      });
      setSelectedLineId(newLine.id);

      // Optional Auto-Translate newest line
      if (cfg.autoTranslateNewLine) {
        const targetLang = translationTargetLangRef.current === 'en' ? 'en' : 'vi';
        window.desktopApi
          .translateParagraph(cleaned, targetLang)
          .then((res) => {
            const trText =
              (targetLang === 'en' ? res?.translatedEn : res?.translatedVi) || res?.translatedText;
            if (!trText) return;
            setActiveSession((prev) => {
              const updatedLines = prev.lines.map((l) =>
                l.id === newLine.id
                  ? targetLang === 'en'
                    ? { ...l, translationEn: trText }
                    : { ...l, translationVi: trText }
                  : l
              );
              const updated = { ...prev, lines: updatedLines };
              persistSessionDebounced(updated);
              return updated;
            });
          })
          .catch(() => {});
      }
    },
    [persistSessionDebounced]
  );

  // ---------------- Main Process IPC Subscriptions (TextractorCLI + Clipboard) ----------------
  useEffect(() => {
    const offLine = window.desktopApi.onVnLine((ev) => {
      if (ev?.text) {
        ingestIncomingLine(ev.text, ev.source === 'clipboard' ? 'clipboard' : 'cli', ev.gameName);
      }
    });
    const offThreads = window.desktopApi.onVnThreads((payload) => {
      if (Array.isArray(payload?.threads)) {
        setCliThreads(payload.threads);
      }
      if (payload && 'selectedThreadKey' in payload) {
        setCliStatus((prev) => ({ ...prev, selectedThreadKey: payload.selectedThreadKey }));
      }
    });
    const offStatus = window.desktopApi.onVnStatus((st) => {
      setCliStatus(st);
    });
    return () => {
      offLine();
      offThreads();
      offStatus();
    };
  }, [ingestIncomingLine]);

  // ---------------- Native WebSocket Clients (Primary 6677 + Optional Secondary 9001) ----------------
  useEffect(() => {
    if (!wsEnabled || !vnCfg.wsPrimaryUrl.trim()) {
      setWsPrimaryState('off');
      return;
    }
    let alive = true;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (!alive) return;
      setWsPrimaryState('connecting');
      try {
        socket = new WebSocket(vnCfg.wsPrimaryUrl.trim());
        socket.onopen = () => {
          if (alive) setWsPrimaryState('connected');
        };
        socket.onmessage = (event) => {
          if (!alive) return;
          const handleRaw = (txt: string) => {
            const parsed = parseIncomingWsPayload(txt);
            if (parsed?.text) {
              ingestIncomingLine(parsed.text, 'ws', parsed.sourceTag);
            }
          };
          if (typeof event.data === 'string') {
            handleRaw(event.data);
          } else if (event.data instanceof Blob) {
            event.data.text().then(handleRaw).catch(() => {});
          }
        };
        socket.onerror = () => {
          // handled on close
        };
        socket.onclose = () => {
          if (!alive) return;
          setWsPrimaryState('connecting');
          retryTimer = window.setTimeout(connect, 2400);
        };
      } catch {
        setWsPrimaryState('connecting');
        retryTimer = window.setTimeout(connect, 3000);
      }
    };

    connect();
    return () => {
      alive = false;
      if (retryTimer) window.clearTimeout(retryTimer);
      try {
        socket?.close();
      } catch {
        // ignore
      }
    };
  }, [wsEnabled, vnCfg.wsPrimaryUrl, ingestIncomingLine]);

  useEffect(() => {
    if (!wsEnabled || !vnCfg.wsSecondaryEnabled || !vnCfg.wsSecondaryUrl.trim()) {
      setWsSecondaryState('off');
      return;
    }
    let alive = true;
    let socket: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (!alive) return;
      setWsSecondaryState('connecting');
      try {
        socket = new WebSocket(vnCfg.wsSecondaryUrl.trim());
        socket.onopen = () => {
          if (alive) setWsSecondaryState('connected');
        };
        socket.onmessage = (event) => {
          if (!alive || typeof event.data !== 'string') return;
          const parsed = parseIncomingWsPayload(event.data);
          if (parsed?.text) {
            ingestIncomingLine(parsed.text, 'ws', parsed.sourceTag);
          }
        };
        socket.onclose = () => {
          if (!alive) return;
          setWsSecondaryState('connecting');
          retryTimer = window.setTimeout(connect, 3000);
        };
      } catch {
        setWsSecondaryState('connecting');
        retryTimer = window.setTimeout(connect, 3500);
      }
    };

    connect();
    return () => {
      alive = false;
      if (retryTimer) window.clearTimeout(retryTimer);
      try {
        socket?.close();
      } catch {
        // ignore
      }
    };
  }, [wsEnabled, vnCfg.wsSecondaryEnabled, vnCfg.wsSecondaryUrl, ingestIncomingLine]);

  // ---------------- Active Reading Timer + AFK Auto-Pause ----------------
  useEffect(() => {
    const id = window.setInterval(() => {
      // Never count reading time on an empty log
      if (!timerRunning || activeSessionRef.current.lines.length === 0) return;
      const idleSec = (Date.now() - lastActivityRef.current) / 1000;
      const afkLimit = Math.max(15, vnCfgRef.current.afkTimeoutSec || 60);
      if (idleSec >= afkLimit) {
        setIsAfkPaused(true);
        return;
      }
      setActiveSession((prev) => {
        if (prev.lines.length === 0) return prev;
        const next = { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 };
        if (next.elapsedSeconds % 15 === 0) {
          persistSessionDebounced(next);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, persistSessionDebounced]);

  // ---------------- Live Kuromoji Furigana Generation ----------------
  useEffect(() => {
    if (!vnCfg.showFurigana || !vocabReady) return;
    const recent = activeSession.lines.slice(-30);
    for (const ln of recent) {
      if (furiganaMap[ln.id] || furiPendingRef.current.has(ln.id)) continue;
      if (!/[\u4E00-\u9FFF]/.test(ln.text)) continue;
      furiPendingRef.current.add(ln.id);
      window.desktopApi
        .buildSentenceFurigana(ln.text)
        .then((res) => {
          if (res?.rubyHtml) {
            setFuriganaMap((prev) => {
              const keys = Object.keys(prev);
              if (keys.length >= 480) {
                const trimmed: Record<string, string> = {};
                for (let i = keys.length - 400; i < keys.length; i++) {
                  trimmed[keys[i]] = prev[keys[i]];
                }
                trimmed[ln.id] = res.rubyHtml;
                return trimmed;
              }
              return { ...prev, [ln.id]: res.rubyHtml };
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          furiPendingRef.current.delete(ln.id);
        });
    }
  }, [activeSession.lines, vnCfg.showFurigana, vocabReady, furiganaMap]);

  // Auto-scroll stream to latest line
  useEffect(() => {
    if (!autoScroll || !streamWrapRef.current) return;
    streamWrapRef.current.scrollTop = streamWrapRef.current.scrollHeight;
  }, [activeSession.lines.length, autoScroll, miniOverlay]);

  // ---------------- Grammar & Vocab Analysis for Active Line / Recent 5 Lines ----------------
  const activeLine = useMemo(() => {
    if (activeSession.lines.length === 0) return null;
    if (selectedLineId) {
      const found = activeSession.lines.find((l) => l.id === selectedLineId);
      if (found) return found;
    }
    return activeSession.lines[activeSession.lines.length - 1];
  }, [activeSession.lines, selectedLineId]);

  const analyzedTexts = useMemo(() => {
    if (!activeLine) return [] as string[];
    if (analyzeScope === 'recent5') {
      return activeSession.lines.slice(-5).map((l) => l.text);
    }
    return [activeLine.text];
  }, [activeLine, analyzeScope, activeSession.lines]);

  useEffect(() => {
    if (!dictReady || analyzedTexts.length === 0) {
      setAnalysis(null);
      setVocabAnalysis(null);
      return;
    }
    const seq = ++analyzeSeqRef.current;
    setAnalyzing(true);
    let offset = 0;
    const sentences = analyzedTexts.map((text, idx) => {
      const item = { index: idx, text, pageStart: offset };
      offset += text.length + 1;
      return item;
    });

    Promise.all([
      window.desktopApi.analyzePage(sentences),
      vocabReady ? window.desktopApi.analyzePageVocab(sentences) : Promise.resolve(null),
    ])
      .then(([gRes, vRes]) => {
        if (seq !== analyzeSeqRef.current) return;
        setAnalysis(gRes);
        setVocabAnalysis(vRes);
      })
      .catch(() => {})
      .finally(() => {
        if (seq === analyzeSeqRef.current) setAnalyzing(false);
      });
  }, [analyzedTexts, dictReady, vocabReady]);

  // ---------------- Sidebar Drag Resize & Ctrl+Scroll Zoom ----------------
  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setSidebarResizing(true);
    const startX = e.clientX;
    const startW = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(320, Math.min(680, startW + (startX - ev.clientX)));
      setSidebarWidth(next);
    };
    const onUp = (ev: MouseEvent) => {
      setSidebarResizing(false);
      const finalW = Math.max(320, Math.min(680, startW + (startX - ev.clientX)));
      onUpdateSettings({ sidebarWidth: finalW });
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const el = sidebarContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setSidebarZoom((prev) => {
        const next = Math.max(0.8, Math.min(1.6, Number((prev + (e.deltaY < 0 ? 0.06 : -0.06)).toFixed(2))));
        try {
          localStorage.setItem('ttsu_sidebar_zoom_v1', String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [sidebarOpen, miniOverlay]);

  // ---------------- Lookup Scanning on VN Dialogue Lines ----------------
  const performVnLookupAt = useCallback(
    (clientX: number, clientY: number, lineText: string, force: boolean) => {
      if (!vocabReady || !streamWrapRef.current) return;
      const scan = scanTextAtPoint(clientX, clientY, streamWrapRef.current, 20);
      if (!scan || !scan.textSlice) return;
      const cacheKey = scan.textSlice.slice(0, 12);
      if (!force && cacheKey === lastScannedSliceRef.current && hoverPopup) return;
      lastScannedSliceRef.current = cacheKey;

      const seq = ++hoverSeqRef.current;
      window.desktopApi
        .hoverLookup(scan.textSlice, lineText || scan.contextSentence)
        .then((res) => {
          if (seq !== hoverSeqRef.current) return;
          if (res.matches.length === 0 && !res.grammarHint) return;
          if (res.matchLength > 0) {
            selectScannedRange(scan.positions, res.matchLength);
          }
          setHoverPopup({
            result: res,
            anchorRect: scan.anchorRect,
            contextSentence: lineText || scan.contextSentence,
          });
        })
        .catch(() => {});
    },
    [vocabReady, hoverPopup]
  );

  const handleLineTextClick = (e: React.MouseEvent, line: VnStoredLine) => {
    setSelectedLineId(line.id);
    if (editingLineId === line.id) return;

    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().length >= 2) {
      return;
    }

    if (vnCfg.clickLookupMode === 'click' || e.shiftKey) {
      e.preventDefault();
      performVnLookupAt(e.clientX, e.clientY, line.text, true);
    }
  };

  const handleLineTextMouseMove = (e: React.MouseEvent, line: VnStoredLine) => {
    if (vnCfg.clickLookupMode !== 'shift-hover' || !e.shiftKey) return;
    if (pointerInPopupRef.current) return;
    const now = performance.now();
    if (now - hoverThrottleRef.current < 55) return;
    hoverThrottleRef.current = now;
    performVnLookupAt(e.clientX, e.clientY, line.text, false);
  };

  // Close lookup or menus on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (openMenu !== 'none') {
          setOpenMenu('none');
        } else {
          setHoverPopup(null);
          lastScannedSliceRef.current = '';
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openMenu]);

  // ---------------- Mining (with optional automatic VN Window Screenshot!) ----------------
  const mineWithOptionalScreenshot = useCallback(
    async (payload: Parameters<VnTexthookerViewProps['onMineCard']>[0]) => {
      let screenshotBase64: string | undefined;
      if (
        vnCfg.captureScreenshotOnAnki &&
        (payload.target === 'anki' || payload.target === 'both')
      ) {
        try {
          const shot = await window.desktopApi.vnCaptureGameScreenshot(
            cliStatus.windowTitle || activeSession.gameName
          );
          if (shot) screenshotBase64 = shot;
        } catch {
          // non-fatal
        }
      }
      onMineCard({
        ...payload,
        bookTitle: payload.bookTitle || activeSession.gameName || 'Visual Novel',
        screenshotBase64,
      });
    },
    [vnCfg.captureScreenshotOnAnki, cliStatus.windowTitle, activeSession.gameName, onMineCard]
  );

  const handleMineHoverMatch = (
    match: HoverLookupMatch,
    contextSentence: string,
    target: 'local' | 'anki' | 'both' = 'local'
  ) => {
    mineWithOptionalScreenshot({
      kind: 'vocab',
      sourceKey: `vocab:${match.id || match.headword}`,
      expression: match.headword,
      reading: match.reading,
      jlpt: match.jlpt,
      pitch: match.pitch,
      meaning: match.senses
        .slice(0, 2)
        .map((s) => s.glosses.slice(0, 3).join('; '))
        .join(' | '),
      sentenceJp: contextSentence || match.examples[0]?.jp,
      extraExamples: match.examples
        .filter((e) => e.source === 'tatoeba')
        .slice(0, 3)
        .map((e) => ({ jp: e.jp, en: e.en })),
      bookTitle: activeSession.gameName,
      target,
    });
  };

  const handleMineVocab = (item: VocabEntryResult, target: 'local' | 'anki' | 'both' = 'local') => {
    mineWithOptionalScreenshot({
      kind: 'vocab',
      sourceKey: `vocab:${item.id || item.headword}`,
      expression: item.headword,
      reading: item.reading,
      jlpt: item.jlpt,
      pitch: item.pitch,
      meaning: item.senses
        .slice(0, 2)
        .map((s) => s.glosses.slice(0, 3).join('; '))
        .join(' | '),
      sentenceJp: activeLine?.text || item.examples[0]?.jp,
      extraExamples: item.examples
        .filter((e) => e.source === 'tatoeba')
        .slice(0, 3)
        .map((e) => ({ jp: e.jp, en: e.en })),
      bookTitle: activeSession.gameName,
      target,
    });
  };

  const handleMineGrammar = (
    gp: {
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      meaning: string;
      sentenceJp?: string;
    },
    target: 'local' | 'anki' | 'both' = 'local'
  ) => {
    mineWithOptionalScreenshot({
      kind: 'grammar',
      sourceKey: `grammar:${gp.key}`,
      expression: gp.headword,
      reading: gp.reading,
      jlpt: gp.jlpt,
      meaning: gp.meaning,
      sentenceJp: gp.sentenceJp || activeLine?.text,
      bookTitle: activeSession.gameName,
      target,
    });
  };

  // ---------------- Line Edit / Merge / Delete / Translate Actions ----------------
  const handleTranslateLineInline = async (line: VnStoredLine) => {
    const targetLang = settings.translationTargetLang === 'en' ? 'en' : 'vi';
    try {
      const res = await window.desktopApi.translateParagraph(line.text, targetLang);
      const trText =
        (targetLang === 'en' ? res?.translatedEn : res?.translatedVi) || res?.translatedText;
      if (!trText) return;
      setActiveSession((prev) => {
        const updatedLines = prev.lines.map((l) =>
          l.id === line.id
            ? targetLang === 'en'
              ? { ...l, translationEn: trText }
              : { ...l, translationVi: trText }
            : l
        );
        const updated = { ...prev, lines: updatedLines };
        persistSessionDebounced(updated);
        return updated;
      });
    } catch {
      // ignore
    }
  };

  const handleDeleteLine = (lineId: string) => {
    setActiveSession((prev) => {
      const target = prev.lines.find((l) => l.id === lineId);
      const removedChars = target ? countVnChars(target.text) : 0;
      const nextLines = prev.lines.filter((l) => l.id !== lineId);
      const updated: VnSessionRecord = {
        ...prev,
        totalChars: Math.max(0, prev.totalChars - removedChars),
        totalLines: Math.max(0, prev.totalLines - 1),
        elapsedSeconds: nextLines.length === 0 ? 0 : prev.elapsedSeconds,
        lines: nextLines,
      };
      persistSessionDebounced(updated);
      return updated;
    });
  };

  const handleMergeWithPrevious = (lineId: string) => {
    setActiveSession((prev) => {
      const idx = prev.lines.findIndex((l) => l.id === lineId);
      if (idx <= 0) return prev;
      const cur = prev.lines[idx];
      const above = prev.lines[idx - 1];
      const merged: VnStoredLine = {
        ...above,
        text: `${above.text}${cur.text}`,
        translationVi: undefined,
        translationEn: undefined,
      };
      const nextLines = [...prev.lines.slice(0, idx - 1), merged, ...prev.lines.slice(idx + 1)];
      setFuriganaMap((fm) => {
        const copy = { ...fm };
        delete copy[above.id];
        return copy;
      });
      setSelectedLineId(merged.id);
      const updated: VnSessionRecord = {
        ...prev,
        totalLines: Math.max(1, prev.totalLines - 1),
        lines: nextLines,
      };
      persistSessionDebounced(updated);
      return updated;
    });
  };

  const handleSaveLineEdit = (lineId: string) => {
    const clean = editingDraft.trim();
    if (!clean) {
      setEditingLineId(null);
      return;
    }
    setActiveSession((prev) => {
      const old = prev.lines.find((l) => l.id === lineId);
      const diff = countVnChars(clean) - (old ? countVnChars(old.text) : 0);
      const nextLines = prev.lines.map((l) =>
        l.id === lineId ? { ...l, text: clean, translationVi: undefined, translationEn: undefined } : l
      );
      setFuriganaMap((fm) => {
        const copy = { ...fm };
        delete copy[lineId];
        return copy;
      });
      const updated: VnSessionRecord = {
        ...prev,
        totalChars: Math.max(0, prev.totalChars + diff),
        lines: nextLines,
      };
      persistSessionDebounced(updated);
      return updated;
    });
    setEditingLineId(null);
  };

  // ---------------- Direct Game Hooker / Textractor Helpers ----------------
  const refreshWindows = useCallback(async () => {
    setLoadingWindows(true);
    try {
      const list = await window.desktopApi.vnListWindows();
      setRunningWindows(list);
    } finally {
      setLoadingWindows(false);
    }
  }, []);

  const openConnectMenu = (tab?: 'direct' | 'websocket' | 'clipboard') => {
    if (tab) setConnectTab(tab);
    const willOpen = openMenu !== 'connect' || Boolean(tab);
    setOpenMenu(willOpen ? 'connect' : 'none');
    if (willOpen) {
      refreshWindows();
      window.desktopApi
        .vnDetectTextractor(vnCfg.textractorDir || undefined)
        .then(setTextractorInfo)
        .catch(() => {});
    }
  };

  const handlePickTextractorDir = async () => {
    const det = await window.desktopApi.vnPickTextractorDir();
    if (det) {
      setTextractorInfo(det);
      if (det.found) {
        updateVnCfg({ textractorDir: det.rootDir });
        setInstallNotice(
          isVi ? `✓ Đã chọn Textractor: ${det.rootDir}` : `✓ Selected Textractor: ${det.rootDir}`
        );
      }
    }
  };

  const handleInstallWsPlugin = async () => {
    setInstallNotice(null);
    const res = await window.desktopApi.vnInstallWebsocketPlugin(
      textractorInfo?.rootDir || vnCfg.textractorDir || undefined
    );
    setTextractorInfo(res.detect);
    if (res.ok) {
      setInstallNotice(
        isVi
          ? `✓ Đã cài plugin WebSocket (${res.installed.join(', ')}) vào Textractor!`
          : `✓ Installed WebSocket plugin (${res.installed.join(', ')}) into Textractor!`
      );
    } else {
      setInstallNotice(res.error || 'Installation failed');
    }
  };

  const handleAttachWindow = async (winInfo: RunningWindowInfo) => {
    const rootDir = textractorInfo?.rootDir || vnCfg.textractorDir;
    if (!rootDir) {
      setInstallNotice(
        isVi
          ? 'Hãy bấm "Chọn thư mục" Textractor trước (chứa x86/ và x64/).'
          : 'Please pick your Textractor folder first (containing x86/ and x64/).'
      );
      return;
    }
    const res = await window.desktopApi.vnAttachProcess({
      pid: winInfo.pid,
      arch: winInfo.arch,
      processName: winInfo.processName,
      windowTitle: winInfo.windowTitle,
      rootDir,
    });
    if (res.ok) {
      setInstallNotice(
        isVi
          ? `✓ Đã gắn vào「${winInfo.windowTitle}」(${winInfo.arch}). Hãy chuyển sang game và bấm qua 1–2 câu thoại!`
          : `✓ Attached to "${winInfo.windowTitle}" (${winInfo.arch}). Advance 1–2 lines in the game!`
      );
      setActiveSession((prev) => {
        const isGeneric =
          prev.gameName === 'Visual Novel' ||
          prev.gameName === 'Visual Novel Session' ||
          prev.gameName === 'Sample Visual Novel';
        if (prev.lines.length === 0 && isGeneric) {
          const updated = {
            ...prev,
            gameName: winInfo.windowTitle.slice(0, 48),
            exeName: winInfo.processName,
          };
          setRenameDraft(updated.gameName);
          persistSessionDebounced(updated);
          return updated;
        }
        return prev;
      });
    } else {
      setInstallNotice(res.error || 'Attach failed');
    }
  };

  const handleToggleAlwaysOnTop = async () => {
    const next = !alwaysOnTop;
    const applied = await window.desktopApi.setAlwaysOnTop(next);
    setAlwaysOnTop(applied);
  };

  const handleToggleClipboard = async () => {
    const next = !cliStatus.clipboardWatching;
    await window.desktopApi.vnSetClipboardWatch(next);
  };

  const handleExportTxt = async () => {
    const txt = activeSession.lines.map((l) => l.text).join('\n');
    await window.desktopApi.vnExportSessionTxt({
      gameName: activeSession.gameName,
      content: txt,
    });
  };

  const handleClearCurrentLog = () => {
    lastIngestedRef.current = { text: '', at: 0 };
    setActiveSession((prev) => {
      const cleared: VnSessionRecord = {
        ...prev,
        lines: [],
        totalChars: 0,
        totalLines: 0,
        elapsedSeconds: 0,
      };
      persistSessionDebounced(cleared);
      return cleared;
    });
    setSelectedLineId(null);
    setIsAfkPaused(false);
  };

  const handleAddRegexRule = () => {
    if (!newRulePattern.trim()) return;
    const rule: VnRegexRule = {
      id: `rx-${Date.now()}`,
      label: newRulePattern.trim(),
      pattern: newRulePattern.trim(),
      replacement: newRuleReplace,
      flags: 'g',
      enabled: true,
    };
    updateVnCfg({ regexRules: [...vnCfg.regexRules, rule] });
    setNewRulePattern('');
    setNewRuleReplace('');
  };

  // ---------------- Derived Connection Status & Stats ----------------
  const connectionSummary = useMemo(() => {
    const wsPort = vnCfg.wsPrimaryUrl.split(':').pop() || '6677';
    if (cliStatus.attached) {
      return {
        tone: 'live' as const,
        label: `${cliStatus.processName || 'VN'} (${cliStatus.arch || 'x86'})`,
      };
    }
    if (wsPrimaryState === 'connected') {
      return {
        tone: 'live' as const,
        label: isVi ? `WS ${wsPort} • Đang nhận` : `WS ${wsPort} • Live`,
      };
    }
    if (wsSecondaryState === 'connected') {
      return {
        tone: 'live' as const,
        label: isVi ? 'WS Phụ • Đang nhận' : 'WS 2 • Live',
      };
    }
    if (cliStatus.clipboardWatching) {
      return {
        tone: 'live' as const,
        label: isVi ? 'Clipboard • Đang nghe' : 'Clipboard • Live',
      };
    }
    if (wsEnabled) {
      return {
        tone: 'wait' as const,
        label: isVi ? `Kết nối VN (Chờ WS ${wsPort})` : `Connect VN (WS ${wsPort}…)`,
      };
    }
    return {
      tone: 'idle' as const,
      label: isVi ? 'Kết nối Visual Novel' : 'Connect Visual Novel',
    };
  }, [cliStatus, wsPrimaryState, wsSecondaryState, wsEnabled, vnCfg.wsPrimaryUrl, isVi]);

  const charsPerHour = useMemo(() => {
    if (activeSession.elapsedSeconds < 10 || activeSession.totalChars === 0) return 0;
    return Math.round((activeSession.totalChars / activeSession.elapsedSeconds) * 3600);
  }, [activeSession.totalChars, activeSession.elapsedSeconds]);

  const displayedLines = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const list = q
      ? activeSession.lines.filter(
          (l) =>
            l.text.toLowerCase().includes(q) ||
            (l.translationVi || '').toLowerCase().includes(q) ||
            (l.translationEn || '').toLowerCase().includes(q)
        )
      : activeSession.lines;
    return miniOverlay ? list.slice(-3) : list;
  }, [activeSession.lines, logSearch, miniOverlay]);

  const cycleLookupMode = () => {
    const order: Array<'click' | 'shift-click' | 'shift-hover'> = [
      'click',
      'shift-click',
      'shift-hover',
    ];
    const next = order[(order.indexOf(vnCfg.clickLookupMode) + 1) % order.length];
    updateVnCfg({ clickLookupMode: next });
  };

  const togglePopupPinned = () => {
    setPopupPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ttsu_hover_popup_pinned_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleStreamWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1 : -1;
      updateVnCfg({ fontSize: Math.max(14, Math.min(40, vnCfg.fontSize + delta)) });
    }
  };

  const gameThreads = useMemo(
    () => cliThreads.filter((t) => !t.isSystem),
    [cliThreads]
  );

  return (
    <div className={`vn-studio-shell ${miniOverlay ? 'vn-mini-overlay' : ''}`}>
      {/* ==================== CLEAN SINGLE-ROW TOPBAR ==================== */}
      <header className="vn-topbar">
        {/* Left: Back + Unified VN Game / Log Switcher */}
        <div className="vn-topbar-left">
          <button
            type="button"
            className="icon-btn vn-back-btn"
            onClick={() => {
              window.desktopApi.setAlwaysOnTop(false).catch(() => {});
              onBack();
            }}
            title={isVi ? 'Quay lại Thư viện' : 'Back to Library'}
          >
            <ArrowLeft size={17} />
          </button>

          <button
            type="button"
            className={`vn-game-switcher ${openMenu === 'game' ? 'active' : ''}`}
            onClick={() => {
              setRenameDraft(activeSession.gameName);
              setOpenMenu((cur) => (cur === 'game' ? 'none' : 'game'));
            }}
            title={
              isVi
                ? 'Sổ nhật ký từng game VN — bấm để đổi tên, chuyển game, xuất .txt hoặc tạo mới'
                : 'VN Game Logs — rename, switch games, export .txt or start new log'
            }
          >
            <Gamepad2 size={15} className="vn-game-icon" />
            <span className="vn-game-label">{activeSession.gameName}</span>
            {sessions.length > 1 && <span className="vn-game-badge">{sessions.length}</span>}
            <ChevronDown size={14} className="vn-caret" />
          </button>
        </div>

        {/* Center: Single Unified Live Connection Hub Pill */}
        <div className="vn-topbar-center">
          <button
            type="button"
            className={`vn-hub-pill tone-${connectionSummary.tone} ${
              openMenu === 'connect' ? 'active' : ''
            }`}
            onClick={() => openConnectMenu()}
            title={
              isVi
                ? 'Mở bảng kết nối Visual Novel (Gắn trực tiếp Game / WebSocket 6677 / Clipboard)'
                : 'Open Visual Novel Connection Hub (Direct Hook / WebSocket 6677 / Clipboard)'
            }
          >
            <span className={`vn-live-dot tone-${connectionSummary.tone}`} />
            <span>{connectionSummary.label}</span>
            <ChevronDown size={13} className="vn-caret" />
          </button>
        </div>

        {/* Right: Essential Reading Controls + Options + Overlay + Sidebar */}
        <div className="vn-topbar-right">
          {!miniOverlay && (
            <>
              <div className="vn-seg-group" role="group">
                <button
                  type="button"
                  className={`vn-seg-btn ${vnCfg.showFurigana ? 'active' : ''}`}
                  onClick={() => updateVnCfg({ showFurigana: !vnCfg.showFurigana })}
                  title={isVi ? 'Bật/tắt Furigana trên câu thoại VN' : 'Toggle live Ruby Furigana'}
                >
                  ふりがな
                </button>
                <button
                  type="button"
                  className={`vn-seg-btn ${vnCfg.autoTranslateNewLine ? 'active' : ''}`}
                  onClick={() =>
                    updateVnCfg({ autoTranslateNewLine: !vnCfg.autoTranslateNewLine })
                  }
                  title={isVi ? 'Tự động dịch câu thoại mới nhất' : 'Auto-translate newest VN line'}
                >
                  <Languages size={13} />
                  <span>{isVi ? 'Tự dịch' : 'Auto-Tr'}</span>
                </button>
                <button
                  type="button"
                  className="vn-seg-btn"
                  onClick={cycleLookupMode}
                  title={
                    isVi
                      ? 'Cách tra từ: 1-Click / Shift+Click / Shift+Hover (bấm để đổi)'
                      : 'Lookup trigger: 1-Click / Shift+Click / Shift+Hover'
                  }
                >
                  {vnCfg.clickLookupMode === 'click'
                    ? '👆 1-Click'
                    : vnCfg.clickLookupMode === 'shift-click'
                      ? 'Shift+Click'
                      : 'Shift+Hover'}
                </button>
              </div>

              {onOpenDictionary && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={onOpenDictionary}
                  title={
                    isVi
                      ? 'Mở Từ điển Jisho Pro Offline (Ctrl+K)'
                      : 'Open Offline Jisho Pro Dictionary (Ctrl+K)'
                  }
                >
                  <BookMarked size={16} />
                </button>
              )}

              <button
                type="button"
                className={`icon-btn ${openMenu === 'options' ? 'active' : ''}`}
                onClick={() => setOpenMenu((cur) => (cur === 'options' ? 'none' : 'options'))}
                title={
                  isVi
                    ? 'Tùy chỉnh hiển thị, lọc lặp thoại, Regex & chụp ảnh Anki'
                    : 'Display, Text Cleaners, Regex & Anki Screenshot Options'
                }
              >
                <SlidersHorizontal size={16} />
              </button>
            </>
          )}

          <button
            type="button"
            className={`icon-btn ${alwaysOnTop ? 'active' : ''}`}
            onClick={handleToggleAlwaysOnTop}
            title={isVi ? 'Ghim nổi cửa sổ lên trên game (Always-on-Top)' : 'Pin Always-on-Top'}
          >
            {alwaysOnTop ? <Pin size={16} /> : <PinOff size={16} />}
          </button>

          <button
            type="button"
            className={`icon-btn ${miniOverlay ? 'active' : ''}`}
            onClick={() => {
              const next = !miniOverlay;
              setMiniOverlay(next);
              setOpenMenu('none');
              if (next && !alwaysOnTop) {
                window.desktopApi.setAlwaysOnTop(true).then(setAlwaysOnTop).catch(() => {});
              }
            }}
            title={
              isVi
                ? 'Chế độ Mini-Overlay gọn nhẹ cho người chơi 1 màn hình'
                : 'Compact Mini-Overlay mode'
            }
          >
            {miniOverlay ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
          </button>

          {!miniOverlay && (
            <button
              type="button"
              className={`vn-analysis-toggle ${sidebarOpen ? 'active' : ''}`}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Sparkles size={14} />
              <span>{isVi ? 'Phân tích' : 'Analysis'}</span>
            </button>
          )}
        </div>
      </header>

      {/* ==================== WHISPER-QUIET STATS & SEARCH BAR ==================== */}
      <div className="vn-telemetry-bar">
        <div className="vn-telemetry-left">
          <span className="vn-metric">
            <strong>{activeSession.totalChars.toLocaleString()}</strong>{' '}
            {isVi ? 'ký tự' : 'chars'}
          </span>
          <span className="vn-sep">·</span>
          <span className="vn-metric">
            <strong>{activeSession.totalLines.toLocaleString()}</strong>{' '}
            {isVi ? 'câu' : 'lines'}
          </span>
          <span className="vn-sep">·</span>
          <button
            type="button"
            className={`vn-timer-inline ${isAfkPaused ? 'is-afk' : timerRunning && activeSession.lines.length > 0 ? 'is-run' : ''}`}
            onClick={() => {
              lastActivityRef.current = Date.now();
              setIsAfkPaused(false);
              setTimerRunning((v) => !v);
            }}
            title={isVi ? 'Bấm để Tạm dừng / Tiếp tục đồng hồ đọc' : 'Pause / Resume reading timer'}
          >
            {timerRunning && !isAfkPaused && activeSession.lines.length > 0 ? (
              <Pause size={11} />
            ) : (
              <Play size={11} />
            )}
            <Clock size={11} />
            <strong>{formatDuration(activeSession.elapsedSeconds)}</strong>
            {isAfkPaused && <span className="vn-afk-pill">AFK</span>}
          </button>
          {charsPerHour > 0 && (
            <>
              <span className="vn-sep">·</span>
              <span className="vn-metric vn-speed-metric">
                <strong>{charsPerHour.toLocaleString()}</strong> {isVi ? 'ký tự/giờ' : 'chars/hr'}
              </span>
            </>
          )}
          {vnCfg.captureScreenshotOnAnki && (
            <span
              className="vn-anki-cam-badge"
              title={isVi ? 'Đang bật tự chụp ảnh game khi + Anki' : 'Auto VN screenshot on + Anki'}
            >
              <Camera size={11} /> Anki
            </span>
          )}
        </div>

        {!miniOverlay && (
          <div className="vn-telemetry-right">
            <div className="vn-search-pill">
              <Search size={13} />
              <input
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder={isVi ? 'Tìm câu thoại...' : 'Search log...'}
              />
              {logSearch && (
                <button type="button" className="vn-micro-clear" onClick={() => setLogSearch('')}>
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="vn-font-stepper" title={isVi ? 'Cỡ chữ (hoặc Ctrl + Lăn chuột)' : 'Font size (or Ctrl + Scroll)'}>
              <button
                type="button"
                onClick={() => updateVnCfg({ fontSize: Math.max(14, vnCfg.fontSize - 1) })}
              >
                A-
              </button>
              <span>{vnCfg.fontSize}</span>
              <button
                type="button"
                onClick={() => updateVnCfg({ fontSize: Math.min(40, vnCfg.fontSize + 1) })}
              >
                A+
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ==================== BACKDROP & POPOVERS (CLICK OUTSIDE TO CLOSE) ==================== */}
      {openMenu !== 'none' && (
        <div className="vn-popover-backdrop" onClick={() => setOpenMenu('none')}>
          {/* 1. UNIFIED GAME / LOG SWITCHER POPOVER */}
          {openMenu === 'game' && (
            <div
              className="vn-popover-card vn-game-popover"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="vn-pop-header">
                <div>
                  <strong>{isVi ? 'Sổ nhật ký từng game VN' : 'Visual Novel Game Logs'}</strong>
                  <p className="vn-pop-desc">
                    {isVi
                      ? 'Mỗi bộ Visual Novel lưu riêng lịch sử câu thoại, số ký tự và thời gian đọc.'
                      : 'Each Visual Novel keeps its own dialogue history, character count & reading timer.'}
                  </p>
                </div>
                <button type="button" className="icon-btn" onClick={() => setOpenMenu('none')}>
                  <X size={15} />
                </button>
              </div>

              {/* Rename Active Game */}
              <div className="vn-rename-row">
                <input
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder={isVi ? 'Đặt tên bộ Visual Novel...' : 'Name this Visual Novel...'}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renameDraft.trim()) {
                      setActiveSession((prev) => {
                        const updated = { ...prev, gameName: renameDraft.trim() };
                        persistSessionDebounced(updated);
                        return updated;
                      });
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={() => {
                    if (!renameDraft.trim()) return;
                    setActiveSession((prev) => {
                      const updated = { ...prev, gameName: renameDraft.trim() };
                      persistSessionDebounced(updated);
                      return updated;
                    });
                  }}
                >
                  <Check size={13} /> {isVi ? 'Lưu tên' : 'Save'}
                </button>
              </div>

              {/* Quick Session Actions */}
              <div className="vn-pop-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => {
                    const fresh = createEmptySession();
                    setActiveSession(fresh);
                    setRenameDraft(fresh.gameName);
                    setSelectedLineId(null);
                    setOpenMenu('none');
                  }}
                >
                  <Plus size={13} /> {isVi ? 'Tạo sổ game mới' : 'New Game Log'}
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={handleExportTxt}
                  disabled={activeSession.lines.length === 0}
                >
                  <Download size={13} /> {isVi ? 'Xuất .txt' : 'Export .txt'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={() => {
                    handleClearCurrentLog();
                    setOpenMenu('none');
                  }}
                  disabled={activeSession.lines.length === 0}
                >
                  <Trash2 size={13} /> {isVi ? 'Xóa log' : 'Clear'}
                </button>
              </div>

              {/* Saved Games List */}
              <div className="vn-saved-list">
                {(sessions.length > 0 ? sessions : [activeSession]).map((s) => {
                  const isCurrent = s.id === activeSession.id;
                  return (
                    <div key={s.id} className={`vn-saved-row ${isCurrent ? 'active' : ''}`}>
                      <button
                        type="button"
                        className="vn-saved-btn"
                        onClick={() => {
                          setActiveSession(s);
                          setRenameDraft(s.gameName);
                          setSelectedLineId(s.lines[s.lines.length - 1]?.id ?? null);
                          setOpenMenu('none');
                        }}
                      >
                        <span className="vn-saved-title">
                          {isCurrent && <Check size={13} className="vn-accent-icon" />}
                          {s.gameName}
                        </span>
                        <span className="vn-saved-meta">
                          {s.totalChars.toLocaleString()} {isVi ? 'ký tự' : 'chars'} · {s.totalLines}{' '}
                          {isVi ? 'câu' : 'lines'} · {formatDuration(s.elapsedSeconds)}
                        </span>
                      </button>
                      {sessions.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn"
                          title={isVi ? 'Xóa sổ game này' : 'Delete this game log'}
                          onClick={() => {
                            window.desktopApi.vnDeleteSession(s.id);
                            const remaining = sessions.filter((x) => x.id !== s.id);
                            setSessions(remaining);
                            if (isCurrent) {
                              const next = remaining[0] || createEmptySession();
                              setActiveSession(next);
                              setRenameDraft(next.gameName);
                            }
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. UNIFIED CONNECTION HUB POPOVER (3 CLEAN TABS) */}
          {openMenu === 'connect' && (
            <div
              className="vn-popover-card vn-connect-popover"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="vn-pop-header">
                <div className="vn-connect-tabs">
                  <button
                    type="button"
                    className={`vn-ctab ${connectTab === 'direct' ? 'active' : ''}`}
                    onClick={() => setConnectTab('direct')}
                  >
                    <Link2 size={14} />
                    <span>{isVi ? 'Gắn trực tiếp Game' : 'Direct Game Hook'}</span>
                    {cliStatus.attached && <span className="vn-live-dot tone-live" />}
                  </button>
                  <button
                    type="button"
                    className={`vn-ctab ${connectTab === 'websocket' ? 'active' : ''}`}
                    onClick={() => setConnectTab('websocket')}
                  >
                    <Wifi size={14} />
                    <span>WebSocket 6677</span>
                    {wsPrimaryState === 'connected' && <span className="vn-live-dot tone-live" />}
                  </button>
                  <button
                    type="button"
                    className={`vn-ctab ${connectTab === 'clipboard' ? 'active' : ''}`}
                    onClick={() => setConnectTab('clipboard')}
                  >
                    <Clipboard size={14} />
                    <span>Clipboard / OCR</span>
                    {cliStatus.clipboardWatching && <span className="vn-live-dot tone-live" />}
                  </button>
                </div>
                <button type="button" className="icon-btn" onClick={() => setOpenMenu('none')}>
                  <X size={16} />
                </button>
              </div>

              {installNotice && <div className="vn-notice-banner">{installNotice}</div>}

              {/* TAB A: DIRECT TEXTRACTOR CLI HOOKER */}
              {connectTab === 'direct' && (
                <div className="vn-ctab-body">
                  <div className="vn-tr-strip">
                    <div className="vn-tr-info">
                      <span className={`vn-live-dot ${textractorInfo?.found ? 'tone-live' : 'tone-wait'}`} />
                      <div className="vn-tr-text">
                        <strong>
                          {textractorInfo?.found
                            ? textractorInfo.rootDir
                            : isVi
                              ? 'Chưa chọn thư mục Textractor'
                              : 'Textractor folder not set'}
                        </strong>
                        <span>
                          {textractorInfo?.found
                            ? `CLI x86 ${textractorInfo.hasX86Cli ? '✓' : '✗'} · CLI x64 ${textractorInfo.hasX64Cli ? '✓' : '✗'} · WebSocket DLL ${textractorInfo.hasX86WsPlugin || textractorInfo.hasX64WsPlugin ? '✓' : '✗'}`
                            : isVi
                              ? 'Chọn thư mục giải nén Textractor (có x86/ và x64/)'
                              : 'Pick your extracted Textractor folder (x86/ & x64/)'}
                        </span>
                      </div>
                    </div>
                    <div className="vn-tr-btns">
                      <button
                        type="button"
                        className="btn btn-subtle btn-xs"
                        onClick={handlePickTextractorDir}
                      >
                        <FolderOpen size={13} /> {isVi ? 'Chọn thư mục' : 'Folder'}
                      </button>
                      {textractorInfo?.hasX86Gui && (
                        <button
                          type="button"
                          className="btn btn-subtle btn-xs"
                          onClick={() =>
                            window.desktopApi.vnLaunchTextractor({
                              rootDir: textractorInfo.rootDir,
                              arch: 'x86',
                            })
                          }
                          title={isVi ? 'Mở Textractor GUI x86 (khi cần Search for hooks)' : 'Launch Textractor GUI x86'}
                        >
                          <ExternalLink size={12} /> GUI x86
                        </button>
                      )}
                      {textractorInfo?.hasX64Gui && (
                        <button
                          type="button"
                          className="btn btn-subtle btn-xs"
                          onClick={() =>
                            window.desktopApi.vnLaunchTextractor({
                              rootDir: textractorInfo.rootDir,
                              arch: 'x64',
                            })
                          }
                          title={isVi ? 'Mở Textractor GUI x64' : 'Launch Textractor GUI x64'}
                        >
                          <ExternalLink size={12} /> GUI x64
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="vn-hook-columns">
                    {/* Running Windows */}
                    <div className="vn-hook-box">
                      <div className="vn-hook-box-head">
                        <span>{isVi ? '1. Chọn cửa sổ Visual Novel' : '1. Running Game Windows'}</span>
                        <div className="vn-inline-btns">
                          {cliStatus.attached && (
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              onClick={() => window.desktopApi.vnDetachProcess()}
                            >
                              <Unplug size={12} /> {isVi ? 'Ngắt' : 'Detach'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-subtle btn-xs"
                            onClick={refreshWindows}
                            disabled={loadingWindows}
                          >
                            <RefreshCw size={12} className={loadingWindows ? 'spin' : ''} />{' '}
                            {isVi ? 'Quét' : 'Refresh'}
                          </button>
                        </div>
                      </div>

                      <div className="vn-scroll-box">
                        {loadingWindows ? (
                          <div className="vn-muted-center">
                            <Loader2 size={14} className="spin" /> {isVi ? 'Đang quét...' : 'Scanning...'}
                          </div>
                        ) : runningWindows.length === 0 ? (
                          <div className="vn-muted-center">
                            {isVi
                              ? 'Hãy mở Visual Novel rồi bấm Quét.'
                              : 'Launch your Visual Novel and click Refresh.'}
                          </div>
                        ) : (
                          runningWindows.map((w) => {
                            const isCurrent = cliStatus.attached && cliStatus.pid === w.pid;
                            return (
                              <div key={w.pid} className={`vn-item-row ${isCurrent ? 'is-attached' : ''}`}>
                                <div className="vn-item-text">
                                  <div className="vn-item-title" title={w.windowTitle}>
                                    {w.windowTitle}
                                  </div>
                                  <div className="vn-item-sub">
                                    <span>{w.processName}.exe</span>
                                    <span>· PID {w.pid}</span>
                                    <span className="vn-arch-tag">{w.arch}</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  className={`btn btn-xs ${isCurrent ? 'btn-subtle' : 'btn-primary'}`}
                                  onClick={() => handleAttachWindow(w)}
                                >
                                  {isCurrent ? (
                                    <>
                                      <Check size={12} /> {isVi ? 'Đã gắn' : 'Attached'}
                                    </>
                                  ) : (
                                    'Attach'
                                  )}
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>

                    {/* Dialogue Threads */}
                    <div className="vn-hook-box">
                      <div className="vn-hook-box-head">
                        <span>{isVi ? '2. Chọn luồng thoại tiếng Nhật' : '2. Japanese Dialogue Thread'}</span>
                        <span className="vn-count-tag">
                          {gameThreads.length} {isVi ? 'luồng' : 'threads'}
                        </span>
                      </div>

                      <div className="vn-scroll-box">
                        {gameThreads.length === 0 ? (
                          <div className="vn-muted-center">
                            {cliStatus.attached
                              ? isVi
                                ? 'Đã gắn game! Quay sang game bấm qua 1–2 câu thoại. (Nếu game cần Search hooks, bấm GUI x86/x64 ở trên — thoại sẽ tự chạy qua WebSocket 6677!)'
                                : 'Attached! Advance 1–2 lines in the game. (For engines needing Hook Search, click GUI x86/x64 above to stream via WS 6677!)'
                              : isVi
                                ? 'Chọn game bên trái và bấm Attach, hoặc dùng tab WebSocket 6677.'
                                : 'Pick a game on the left and click Attach, or use the WebSocket 6677 tab.'}
                          </div>
                        ) : (
                          gameThreads.map((th) => {
                            const active = cliStatus.selectedThreadKey === th.threadKey;
                            return (
                              <button
                                key={th.threadKey}
                                type="button"
                                className={`vn-thread-btn ${active ? 'active' : ''}`}
                                onClick={() => {
                                  window.desktopApi.vnSelectThread(th.threadKey);
                                }}
                              >
                                <div className="vn-thread-meta">
                                  <strong>
                                    {active ? '✓ ' : ''}
                                    {th.name}
                                  </strong>
                                  <span>
                                    JP {th.score}% · {th.lineCount} ln
                                  </span>
                                </div>
                                <div className="vn-thread-sample" lang="ja">
                                  {th.latestText.slice(0, 88)}
                                </div>
                              </button>
                            );
                          })
                        )}
                      </div>

                      <div className="vn-hookcode-row">
                        <input
                          value={hookCodeInput}
                          onChange={(e) => setHookCodeInput(e.target.value)}
                          placeholder={
                            isVi
                              ? 'Hook Code tùy chọn (vd: HS-4@401234)...'
                              : 'Optional Hook Code (e.g. HS-4@401234)...'
                          }
                          disabled={!cliStatus.attached}
                        />
                        <button
                          type="button"
                          className="btn btn-subtle btn-xs"
                          disabled={!cliStatus.attached || !hookCodeInput.trim()}
                          onClick={async () => {
                            const r = await window.desktopApi.vnInjectHookCode(hookCodeInput);
                            if (r.ok) {
                              setInstallNotice(
                                isVi ? `✓ Đã bơm Hook Code: ${hookCodeInput}` : `✓ Injected: ${hookCodeInput}`
                              );
                              setHookCodeInput('');
                            } else {
                              setInstallNotice(r.error || 'Failed to inject hook code');
                            }
                          }}
                        >
                          {isVi ? 'Bơm' : 'Inject'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB B: WEBSOCKET 6677 / 9001 */}
              {connectTab === 'websocket' && (
                <div className="vn-ctab-body">
                  <div className="vn-ws-card">
                    <div className="vn-ws-card-head">
                      <div>
                        <strong>
                          {isVi
                            ? 'Lắng nghe WebSocket tự động (chuẩn learnjapanese.moe)'
                            : 'Auto-Reconnect WebSocket Listener'}
                        </strong>
                        <p className="vn-pop-desc">
                          {isVi
                            ? 'Tương thích 100% với textractor_websocket (cổng 6677), LunaTranslator, Agent & TextractorSender (9001).'
                            : 'Compatible with textractor_websocket (6677), LunaTranslator, Agent & TextractorSender (9001).'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-xs ${wsEnabled ? 'btn-primary' : 'btn-subtle'}`}
                        onClick={() => setWsEnabled((v) => !v)}
                      >
                        {wsEnabled ? (
                          <>
                            <Wifi size={13} /> {isVi ? 'Đang bật' : 'Enabled'}
                          </>
                        ) : (
                          <>
                            <WifiOff size={13} /> {isVi ? 'Đang tắt' : 'Paused'}
                          </>
                        )}
                      </button>
                    </div>

                    <div className="vn-ws-inputs">
                      <label className="vn-input-group">
                        <span>
                          Primary URL (textractor_websocket)
                          {wsPrimaryState === 'connected' && <em className="vn-live-badge"> ● Connected</em>}
                        </span>
                        <input
                          value={vnCfg.wsPrimaryUrl}
                          onChange={(e) => updateVnCfg({ wsPrimaryUrl: e.target.value })}
                          placeholder="ws://127.0.0.1:6677"
                        />
                      </label>

                      <label className="vn-input-group">
                        <span className="vn-inline-check">
                          <input
                            type="checkbox"
                            checked={vnCfg.wsSecondaryEnabled}
                            onChange={(e) => updateVnCfg({ wsSecondaryEnabled: e.target.checked })}
                          />
                          Secondary URL (TextractorSender / Agent)
                          {wsSecondaryState === 'connected' && <em className="vn-live-badge"> ● Connected</em>}
                        </span>
                        <input
                          value={vnCfg.wsSecondaryUrl}
                          onChange={(e) => updateVnCfg({ wsSecondaryUrl: e.target.value })}
                          placeholder="ws://127.0.0.1:9001"
                          disabled={!vnCfg.wsSecondaryEnabled}
                        />
                      </label>
                    </div>

                    {textractorInfo?.found && (
                      <div className="vn-ws-installer-row">
                        <span>
                          {isVi
                            ? 'Cài sẵn 2 file plugin textractor_websocket (x86 & x64) vào Textractor chỉ với 1 bấm:'
                            : 'One-click install bundled textractor_websocket DLLs into your Textractor folder:'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
                          onClick={handleInstallWsPlugin}
                        >
                          <Wrench size={13} /> {isVi ? 'Cài plugin WebSocket' : 'Install WebSocket DLL'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB C: CLIPBOARD / OCR */}
              {connectTab === 'clipboard' && (
                <div className="vn-ctab-body">
                  <div className="vn-ws-card">
                    <div className="vn-ws-card-head">
                      <div>
                        <strong>{isVi ? 'Theo dõi Clipboard hệ thống (Native Electron)' : 'OS Clipboard Watcher'}</strong>
                        <p className="vn-pop-desc">
                          {isVi
                            ? 'Tự động bắt mọi câu tiếng Nhật được copy vào Clipboard — cực kỳ ổn định cho game khó hook hoặc công cụ OCR (OwOCR, YomiNinja, ShareX).'
                            : 'Automatically captures copied Japanese text — ideal fallback for unhookable engines or OCR tools (OwOCR, YomiNinja).'}
                        </p>
                      </div>
                      <button
                        type="button"
                        className={`btn btn-xs ${cliStatus.clipboardWatching ? 'btn-primary' : 'btn-subtle'}`}
                        onClick={handleToggleClipboard}
                      >
                        <Clipboard size={13} />{' '}
                        {cliStatus.clipboardWatching
                          ? isVi
                            ? 'Đang bật ●'
                            : 'Watching ●'
                          : isVi
                            ? 'Bật Clipboard'
                            : 'Start Watching'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. VN DISPLAY, CLEANER, REGEX & ANKI OPTIONS POPOVER */}
          {openMenu === 'options' && (
            <div
              className="vn-popover-card vn-options-popover"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="vn-pop-header">
                <strong>{isVi ? 'Tùy chỉnh & Bộ lọc thoại VN' : 'VN Display & Text Cleaners'}</strong>
                <button type="button" className="icon-btn" onClick={() => setOpenMenu('none')}>
                  <X size={15} />
                </button>
              </div>

              <div className="vn-opt-section">
                <div className="vn-opt-slider-row">
                  <span>{isVi ? 'Cỡ chữ thoại' : 'Dialogue Font Size'}</span>
                  <div className="vn-slider-ctrl">
                    <input
                      type="range"
                      min={14}
                      max={40}
                      value={vnCfg.fontSize}
                      onChange={(e) => updateVnCfg({ fontSize: Number(e.target.value) })}
                    />
                    <strong>{vnCfg.fontSize}px</strong>
                  </div>
                </div>

                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.captureScreenshotOnAnki}
                    onChange={(e) => updateVnCfg({ captureScreenshotOnAnki: e.target.checked })}
                  />
                  <span>
                    <Camera size={13} className="vn-inline-ic" />{' '}
                    {isVi
                      ? 'Tự chụp ảnh cửa sổ game VN đính kèm khi bấm + Anki'
                      : 'Auto-capture VN window screenshot on + Anki'}
                  </span>
                </label>

                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={autoScroll}
                    onChange={(e) => setAutoScroll(e.target.checked)}
                  />
                  <span>{isVi ? 'Tự cuộn xuống câu thoại mới nhất' : 'Auto-scroll to newest line'}</span>
                </label>

                <div className="vn-opt-slider-row">
                  <span>{isVi ? 'Tự dừng đồng hồ khi AFK (giây)' : 'AFK Auto-Pause (sec)'}</span>
                  <input
                    type="number"
                    className="vn-num-input"
                    min={15}
                    max={600}
                    value={vnCfg.afkTimeoutSec}
                    onChange={(e) =>
                      updateVnCfg({ afkTimeoutSec: Math.max(15, Number(e.target.value) || 60) })
                    }
                  />
                </div>
              </div>

              <div className="vn-opt-section">
                <div className="vn-opt-heading">{isVi ? 'Lọc rác thoại tự động' : 'Auto Text Cleaners'}</div>
                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.removeRepeatedPhrases}
                    onChange={(e) => updateVnCfg({ removeRepeatedPhrases: e.target.checked })}
                  />
                  <span>{isVi ? 'Xóa cụm câu bị lặp đôi (おはよう。おはよう。)' : 'Remove repeated phrases'}</span>
                </label>
                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.removeRepeatedChars}
                    onChange={(e) => updateVnCfg({ removeRepeatedChars: e.target.checked })}
                  />
                  <span>{isVi ? 'Xóa ký tự lặp do engine lỗi (ここんんににちちはは)' : 'Remove repeated characters'}</span>
                </label>
                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.deduplicateConsecutive}
                    onChange={(e) => updateVnCfg({ deduplicateConsecutive: e.target.checked })}
                  />
                  <span>{isVi ? 'Chống lặp 2 dòng giống hệt nhau liên tiếp' : 'Skip identical consecutive lines'}</span>
                </label>
                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.requireJapanese}
                    onChange={(e) => updateVnCfg({ requireJapanese: e.target.checked })}
                  />
                  <span>{isVi ? 'Chỉ nhận dòng có ký tự tiếng Nhật' : 'Require Japanese characters'}</span>
                </label>
                <label className="vn-switch-row">
                  <input
                    type="checkbox"
                    checked={vnCfg.stripWhitespace}
                    onChange={(e) => updateVnCfg({ stripWhitespace: e.target.checked })}
                  />
                  <span>{isVi ? 'Xóa khoảng trắng thừa giữa chữ Nhật' : 'Strip extra spaces'}</span>
                </label>
              </div>

              <div className="vn-opt-section">
                <div className="vn-opt-heading">{isVi ? 'Regex lọc thoại tùy chỉnh' : 'Custom Regex Replacer'}</div>
                <div className="vn-regex-inputs">
                  <input
                    value={newRulePattern}
                    onChange={(e) => setNewRulePattern(e.target.value)}
                    placeholder="Regex (vd: 《[^》]+》)"
                  />
                  <input
                    value={newRuleReplace}
                    onChange={(e) => setNewRuleReplace(e.target.value)}
                    placeholder={isVi ? 'Thay bằng' : 'Replace'}
                  />
                  <button type="button" className="btn btn-primary btn-xs" onClick={handleAddRegexRule}>
                    <Plus size={12} />
                  </button>
                </div>
                <div className="vn-inline-btns">
                  <button
                    type="button"
                    className="btn btn-subtle btn-xs"
                    onClick={() =>
                      updateVnCfg({
                        regexRules: [
                          ...vnCfg.regexRules,
                          {
                            id: `rx-${Date.now()}`,
                            label: 'Strip 《ruby》',
                            pattern: '《[^》]+》',
                            replacement: '',
                            flags: 'g',
                            enabled: true,
                          },
                        ],
                      })
                    }
                  >
                    + {isVi ? 'Xóa 《ruby》' : 'Strip 《ruby》'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle btn-xs"
                    onClick={() =>
                      updateVnCfg({
                        regexRules: [
                          ...vnCfg.regexRules,
                          {
                            id: `rx-${Date.now()}`,
                            label: 'Strip [tags]',
                            pattern: '\\[[^\\]]+\\]',
                            replacement: '',
                            flags: 'g',
                            enabled: true,
                          },
                        ],
                      })
                    }
                  >
                    + {isVi ? 'Xóa [tag]' : 'Strip [tags]'}
                  </button>
                </div>
                {vnCfg.regexRules.length > 0 && (
                  <div className="vn-regex-items">
                    {vnCfg.regexRules.map((r) => (
                      <div key={r.id} className="vn-regex-row">
                        <label className="vn-inline-check">
                          <input
                            type="checkbox"
                            checked={r.enabled}
                            onChange={() =>
                              updateVnCfg({
                                regexRules: vnCfg.regexRules.map((x) =>
                                  x.id === r.id ? { ...x, enabled: !x.enabled } : x
                                ),
                              })
                            }
                          />
                          <code>/{r.pattern}/</code> → <code>"{r.replacement}"</code>
                        </label>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() =>
                            updateVnCfg({
                              regexRules: vnCfg.regexRules.filter((x) => x.id !== r.id),
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== MAIN SPLIT WORKSPACE ==================== */}
      <div className="vn-workspace">
        {/* Left: Live Dialogue Stream */}
        <section className="vn-stream-pane" onWheel={handleStreamWheel}>
          <div ref={streamWrapRef} className="vn-stream-scroll">
            {displayedLines.length === 0 ? (
              <div className="vn-zen-empty">
                <div className="vn-zen-status">
                  <span className={`vn-live-dot tone-${connectionSummary.tone}`} />
                  <span>
                    {wsPrimaryState === 'connected'
                      ? isVi
                        ? 'Đã kết nối WebSocket 6677 — hãy bấm thoại trong game!'
                        : 'Connected to WebSocket 6677 — advance a line in your game!'
                      : cliStatus.attached
                        ? isVi
                          ? `Đã gắn vào ${cliStatus.processName} — bấm qua 1–2 câu thoại trong game!`
                          : `Attached to ${cliStatus.processName} — click a line in your game!`
                        : isVi
                          ? `Đang chờ thoại Visual Novel (${vnCfg.wsPrimaryUrl})`
                          : `Listening for Visual Novel dialogue (${vnCfg.wsPrimaryUrl})`}
                  </span>
                </div>

                <h2>{isVi ? 'Visual Novel Texthooker Studio' : 'Visual Novel Texthooker Studio'}</h2>
                <p>
                  {isVi
                    ? 'Đọc Visual Novel và tra 219k JMdict, thứ tự nét KanjiVG + Hán Việt, ngữ pháp Bunpro JLPT & mine thẻ Anki ngay tại đây — không cần trình duyệt web.'
                    : 'Read Visual Novels with 1-Click 219k JMdict lookup, KanjiVG stroke order, Bunpro JLPT grammar analysis & Anki mining — completely browser-free.'}
                </p>

                <div className="vn-zen-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => openConnectMenu('direct')}
                  >
                    <Link2 size={15} /> {isVi ? 'Kết nối Visual Novel' : 'Connect Visual Novel'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-subtle"
                    onClick={() => {
                      for (const sample of SAMPLE_VN_LINES) {
                        ingestIncomingLine(sample, 'manual', 'Sample Visual Novel');
                      }
                    }}
                  >
                    <Sparkles size={15} /> {isVi ? 'Thử 3 câu VN mẫu' : 'Try 3 Sample Lines'}
                  </button>
                </div>

                <div className="vn-zen-methods">
                  <button type="button" onClick={() => openConnectMenu('direct')}>
                    🎯 TextractorCLI
                  </button>
                  <button type="button" onClick={() => openConnectMenu('websocket')}>
                    🔌 WebSocket 6677
                  </button>
                  <button type="button" onClick={() => openConnectMenu('clipboard')}>
                    📋 Clipboard / OCR
                  </button>
                </div>
              </div>
            ) : (
              <div className="vn-lines-feed">
                {displayedLines.map((line, idx) => {
                  const isActive = activeLine?.id === line.id;
                  const isNewest = idx === displayedLines.length - 1;
                  const rubyHtml = vnCfg.showFurigana ? furiganaMap[line.id] : undefined;
                  return (
                    <article
                      key={line.id}
                      className={`vn-card ${isActive ? 'is-active' : ''} ${
                        isNewest ? 'is-newest' : ''
                      }`}
                      onClick={() => setSelectedLineId(line.id)}
                    >
                      {/* Dedicated Zero-Overlap Header Strip (Index/Time Left, Subtle Hover Actions Right) */}
                      {!miniOverlay && (
                        <div className="vn-card-top" onClick={(e) => e.stopPropagation()}>
                          <span className="vn-card-index">
                            #{idx + 1}
                            {line.timestamp ? ` · ${formatClockTime(line.timestamp)}` : ''}
                          </span>
                          <div className="vn-card-tools">
                            <SpeakButton text={line.text} size={13} />
                            <button
                              type="button"
                              className="vn-tool-btn"
                              title={isVi ? 'Dịch câu này' : 'Translate line'}
                              onClick={() => handleTranslateLineInline(line)}
                            >
                              <Languages size={13} />
                            </button>
                            <button
                              type="button"
                              className="vn-tool-btn"
                              title={isVi ? 'Phân tích ngữ pháp & từ vựng' : 'Analyze grammar & vocab'}
                              onClick={() => {
                                setSelectedLineId(line.id);
                                setSidebarOpen(true);
                              }}
                            >
                              <Sparkles size={13} />
                            </button>
                            <button
                              type="button"
                              className="vn-tool-btn"
                              title={isVi ? 'Sửa text' : 'Edit text'}
                              onClick={() => {
                                setEditingLineId(line.id);
                                setEditingDraft(line.text);
                              }}
                            >
                              <Edit3 size={13} />
                            </button>
                            {idx > 0 && (
                              <button
                                type="button"
                                className="vn-tool-btn"
                                title={isVi ? 'Gộp với câu phía trên' : 'Merge with previous'}
                                onClick={() => handleMergeWithPrevious(line.id)}
                              >
                                <Merge size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="vn-tool-btn is-del"
                              title={isVi ? 'Xóa dòng này' : 'Delete line'}
                              onClick={() => handleDeleteLine(line.id)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      )}

                      {editingLineId === line.id ? (
                        <div className="vn-edit-box" onClick={(e) => e.stopPropagation()}>
                          <textarea
                            value={editingDraft}
                            onChange={(e) => setEditingDraft(e.target.value)}
                            rows={2}
                            autoFocus
                          />
                          <div className="vn-inline-btns">
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => handleSaveLineEdit(line.id)}
                            >
                              <Check size={12} /> {isVi ? 'Lưu' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-subtle btn-xs"
                              onClick={() => setEditingLineId(null)}
                            >
                              {isVi ? 'Hủy' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`vn-dialogue-text ${
                            vnCfg.clickLookupMode === 'click' ? 'vn-click-cursor' : ''
                          }`}
                          lang="ja"
                          style={{
                            fontSize: `${vnCfg.fontSize}px`,
                            fontFamily: settings.fontFamily,
                          }}
                          onClick={(e) => handleLineTextClick(e, line)}
                          onMouseMove={(e) => handleLineTextMouseMove(e, line)}
                        >
                          {rubyHtml ? (
                            <span dangerouslySetInnerHTML={{ __html: rubyHtml }} />
                          ) : (
                            line.text
                          )}
                        </div>
                      )}

                      {(line.translationVi || line.translationEn) && (
                        <div className="vn-card-trans">
                          {line.translationVi && <div>🇻🇳 {line.translationVi}</div>}
                          {line.translationEn && <div>🇬🇧 {line.translationEn}</div>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sleek Manual Paste Bar */}
          {!miniOverlay && (
            <form
              className="vn-paste-bar"
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualInput.trim()) return;
                ingestIncomingLine(manualInput, 'manual');
                setManualInput('');
              }}
            >
              <input
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={
                  isVi
                    ? 'Dán hoặc gõ câu tiếng Nhật bất kỳ để tra & phân tích ngay (Enter)...'
                    : 'Paste or type any Japanese dialogue line to look up & analyze (Enter)...'
                }
              />
              <button type="submit" className="btn btn-subtle btn-xs" disabled={!manualInput.trim()}>
                <Plus size={13} /> {isVi ? 'Thêm' : 'Add'}
              </button>
            </form>
          )}
        </section>

        {/* Right: Resizable Analysis Sidebar */}
        {!miniOverlay && sidebarOpen && (
          <>
            <div
              className={`split-resizer ${sidebarResizing ? 'resizing' : ''}`}
              onMouseDown={startSidebarResize}
              title={isVi ? 'Kéo để chỉnh độ rộng bảng phân tích' : 'Drag to resize sidebar'}
            />
            <div
              ref={sidebarContainerRef}
              className="sidebar-container vn-sidebar-container"
              style={{ width: `${sidebarWidth}px` }}
            >
              <div className="sidebar-shell" style={{ zoom: sidebarZoom }}>
                <nav className="sidebar-mode-tabs">
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'grammar' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('grammar')}
                  >
                    <Sparkles size={14} />
                    <span>{isVi ? 'Ngữ pháp' : 'Grammar'}</span>
                    <span className="tab-count">{analysis?.uniqueGrammarCount ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'vocab' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('vocab')}
                  >
                    <BookA size={14} />
                    <span>{isVi ? 'Từ vựng' : 'Vocab'}</span>
                    <span className="tab-count">{vocabAnalysis?.totalUniqueVocab ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'translate' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('translate')}
                  >
                    <Languages size={14} />
                    <span>{isVi ? 'Dịch' : 'Translate'}</span>
                  </button>
                </nav>

                <div className="vn-scope-strip">
                  <span>{isVi ? 'Phân tích:' : 'Scope:'}</span>
                  <div className="vn-scope-pills">
                    <button
                      type="button"
                      className={analyzeScope === 'active' ? 'active' : ''}
                      onClick={() => setAnalyzeScope('active')}
                    >
                      {isVi ? 'Câu đang chọn' : 'Active line'}
                    </button>
                    <button
                      type="button"
                      className={analyzeScope === 'recent5' ? 'active' : ''}
                      onClick={() => setAnalyzeScope('recent5')}
                    >
                      {isVi ? '5 câu gần nhất' : 'Last 5 lines'}
                    </button>
                  </div>
                </div>

                {sidebarTab === 'grammar' ? (
                  <GrammarSidebar
                    settings={settings}
                    analysis={analysis}
                    analyzing={analyzing}
                    dictReady={dictReady}
                    studyStatuses={studyStatuses}
                    selectedJlpt={selectedJlpt}
                    onToggleJlpt={(lv) =>
                      setSelectedJlpt((prev) => {
                        const next = new Set(prev);
                        if (next.has(lv)) next.delete(lv);
                        else next.add(lv);
                        return next;
                      })
                    }
                    statusFilter={statusFilter}
                    onChangeStatusFilter={setStatusFilter}
                    activeGrammarKey={activeGrammarKey}
                    onSelectGrammar={setActiveGrammarKey}
                    onSetStudyStatus={onSetStudyStatus}
                    onUpdateSettings={onUpdateSettings}
                    minedKeys={minedKeys}
                    ankiAddedKeys={ankiAddedKeys}
                    ankiPendingKeys={ankiPendingKeys}
                    onMineGrammar={handleMineGrammar}
                    onCompanionReact={onCompanionReact}
                  />
                ) : sidebarTab === 'vocab' ? (
                  <VocabTab
                    settings={settings}
                    vocabAnalysis={vocabAnalysis}
                    analyzing={analyzing}
                    dictReady={vocabReady}
                    vocabStatuses={vocabStatuses}
                    minedKeys={minedKeys}
                    ankiAddedKeys={ankiAddedKeys}
                    ankiPendingKeys={ankiPendingKeys}
                    onSetVocabStatus={onSetVocabStatus}
                    onUpdateSettings={onUpdateSettings}
                    onMineVocab={handleMineVocab}
                  />
                ) : (
                  <TranslationTab
                    settings={settings}
                    paragraphs={analyzedTexts}
                    requestedPassage={requestedPassage}
                    onClearRequestedPassage={() => setRequestedPassage(null)}
                    onChangeTargetLang={(lang) =>
                      onUpdateSettings({ translationTargetLang: lang })
                    }
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* ==================== PINNED LOOKUP + KANJIVG STROKE STUDIO ==================== */}
      {hoverPopup && (
        <HoverVocabPopup
          result={hoverPopup.result}
          anchorRect={hoverPopup.anchorRect}
          contextSentence={hoverPopup.contextSentence}
          settings={settings}
          vocabStatuses={vocabStatuses}
          minedKeys={minedKeys}
          ankiAddedKeys={ankiAddedKeys}
          ankiPendingKeys={ankiPendingKeys}
          pinned={popupPinned}
          lookupTriggerMode={vnCfg.clickLookupMode === 'shift-hover' ? 'hover' : 'click'}
          onTogglePinned={togglePopupPinned}
          onToggleLookupTriggerMode={cycleLookupMode}
          onSetVocabStatus={onSetVocabStatus}
          onMineHoverMatch={handleMineHoverMatch}
          onOpenGrammar={(key) => {
            setHoverPopup(null);
            setSidebarTab('grammar');
            setSidebarOpen(true);
            setActiveGrammarKey(key);
          }}
          onTranslateSentence={(sentence) => {
            setHoverPopup(null);
            setRequestedPassage(sentence);
            setSidebarTab('translate');
            setSidebarOpen(true);
          }}
          onClose={() => {
            setHoverPopup(null);
            lastScannedSliceRef.current = '';
          }}
          onMouseEnter={() => {
            pointerInPopupRef.current = true;
          }}
          onMouseLeave={() => {
            pointerInPopupRef.current = false;
          }}
        />
      )}
    </div>
  );
};
