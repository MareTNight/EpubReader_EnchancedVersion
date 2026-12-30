import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  Camera,
  Check,
  Clipboard,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Filter,
  FolderOpen,
  Gamepad2,
  Languages,
  Link2,
  Loader2,
  Merge,
  Minimize2,
  Maximize2,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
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
  '「放課後の図書館って、こんなに静かなんだな……」',
  '窓の外では強い雨が降り続いているにもかかわらず、彼女の声だけは不思議とはっきり聞こえた。',
  '諦めるわけにはいかない。今日のうちに真相を突き止めることにした。',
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

function createEmptySession(name = 'Visual Novel Session'): VnSessionRecord {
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
  const [editingGameName, setEditingGameName] = useState(false);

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

  // ---------------- Drawers, Overlay & Sidebar ----------------
  const [connectDrawerOpen, setConnectDrawerOpen] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [sessionsMenuOpen, setSessionsMenuOpen] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [miniOverlay, setMiniOverlay] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<'grammar' | 'vocab' | 'translate'>('grammar');

  // New Regex rule draft
  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleReplace, setNewRuleReplace] = useState('');
  const [newRuleLabel, setNewRuleLabel] = useState('');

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
    }, 650);
  }, []);

  // Load saved VN sessions, Textractor status & running status on mount
  useEffect(() => {
    let cancelled = false;
    window.desktopApi
      .vnGetSessions()
      .then((list) => {
        if (cancelled) return;
        setSessions(list);
        if (list.length > 0) {
          setActiveSession(list[0]);
          const last = list[0].lines[list[0].lines.length - 1];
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
      // Atomic dedup guard against simultaneous dual-source bursts (e.g., WS + Clipboard)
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
        const nextName =
          prev.gameName === 'Visual Novel Session' && gameHint ? gameHint : prev.gameName;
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
      if (!timerRunning || activeSessionRef.current.lines.length === 0) return;
      const idleSec = (Date.now() - lastActivityRef.current) / 1000;
      const afkLimit = Math.max(15, vnCfgRef.current.afkTimeoutSec || 60);
      if (idleSec >= afkLimit) {
        setIsAfkPaused(true);
        return;
      }
      setActiveSession((prev) => {
        const next = { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 };
        if (next.elapsedSeconds % 15 === 0) {
          persistSessionDebounced(next);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, persistSessionDebounced]);

  // ---------------- Live Kuromoji Furigana Generation for Visible Recent Lines ----------------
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
            setFuriganaMap((prev) => ({ ...prev, [ln.id]: res.rubyHtml }));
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
      return; // User highlighted a range manually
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

  // Close lookup on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHoverPopup(null);
        lastScannedSliceRef.current = '';
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  const handleOpenConnectDrawer = () => {
    const next = !connectDrawerOpen;
    setConnectDrawerOpen(next);
    if (next) {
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
          isVi ? `Đã chọn thư mục Textractor: ${det.rootDir}` : `Selected Textractor folder: ${det.rootDir}`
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
          ? `✓ Đã cài plugin WebSocket (${res.installed.join(', ')}) và thêm vào SavedExtensions.txt!`
          : `✓ Installed WebSocket plugin (${res.installed.join(', ')}) and updated SavedExtensions.txt!`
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
          ? 'Hãy chọn thư mục Textractor trước (chứa x86/ và x64/).'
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
          ? `✓ Đã gắn vào「${winInfo.windowTitle}」(${winInfo.arch}). Hãy click 1 câu thoại trong game để hiện luồng text!`
          : `✓ Attached to "${winInfo.windowTitle}" (${winInfo.arch}). Click a line in the game to populate threads!`
      );
      setActiveSession((prev) => {
        if (prev.lines.length === 0 && prev.gameName === 'Visual Novel Session') {
          const updated = {
            ...prev,
            gameName: winInfo.windowTitle.slice(0, 48),
            exeName: winInfo.processName,
          };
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

  const handleAddRegexRule = () => {
    if (!newRulePattern.trim()) return;
    const rule: VnRegexRule = {
      id: `rx-${Date.now()}`,
      label: newRuleLabel.trim() || newRulePattern.trim(),
      pattern: newRulePattern.trim(),
      replacement: newRuleReplace,
      flags: 'g',
      enabled: true,
    };
    updateVnCfg({ regexRules: [...vnCfg.regexRules, rule] });
    setNewRulePattern('');
    setNewRuleReplace('');
    setNewRuleLabel('');
  };

  // ---------------- Derived Stats & Filtered Lines ----------------
  const charsPerHour = useMemo(() => {
    if (activeSession.elapsedSeconds < 10) return 0;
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
    return miniOverlay ? list.slice(-4) : list;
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

  return (
    <div className={`vn-studio-shell ${miniOverlay ? 'vn-mini-overlay' : ''}`}>
      {/* ==================== TOP HEADER BAR ==================== */}
      <header className="vn-topbar">
        <div className="vn-topbar-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              window.desktopApi.setAlwaysOnTop(false).catch(() => {});
              onBack();
            }}
          >
            <ArrowLeft size={16} />
            {!miniOverlay && <span>{isVi ? 'Thư viện' : 'Library'}</span>}
          </button>

          <div className="vn-brand-pill">
            <Gamepad2 size={16} />
            {editingGameName ? (
              <input
                className="vn-game-name-input"
                value={activeSession.gameName}
                autoFocus
                onChange={(e) =>
                  setActiveSession((prev) => ({ ...prev, gameName: e.target.value }))
                }
                onBlur={() => {
                  setEditingGameName(false);
                  persistSessionDebounced(activeSessionRef.current);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setEditingGameName(false);
                    persistSessionDebounced(activeSessionRef.current);
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="vn-game-name-btn"
                onClick={() => setEditingGameName(true)}
                title={isVi ? 'Bấm để đổi tên game / phiên' : 'Click to rename VN session'}
              >
                <span>{activeSession.gameName}</span>
                <Edit3 size={12} />
              </button>
            )}
          </div>

          {!miniOverlay && (
            <div className="vn-session-picker-wrap">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSessionsMenuOpen((v) => !v)}
              >
                <span>
                  {isVi ? 'Phiên' : 'Sessions'} ({Math.max(1, sessions.length)})
                </span>
              </button>
              {sessionsMenuOpen && (
                <div className="vn-dropdown-menu" onClick={(e) => e.stopPropagation()}>
                  <div className="vn-dropdown-head">
                    <strong>{isVi ? 'Lịch sử phiên Visual Novel' : 'VN Reading Sessions'}</strong>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      onClick={() => {
                        const fresh = createEmptySession();
                        setActiveSession(fresh);
                        setSelectedLineId(null);
                        setSessionsMenuOpen(false);
                      }}
                    >
                      <Plus size={12} /> {isVi ? 'Phiên mới' : 'New'}
                    </button>
                  </div>
                  <div className="vn-dropdown-list">
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        className={`vn-session-item ${s.id === activeSession.id ? 'active' : ''}`}
                      >
                        <button
                          type="button"
                          className="vn-session-select"
                          onClick={() => {
                            setActiveSession(s);
                            setSelectedLineId(s.lines[s.lines.length - 1]?.id ?? null);
                            setSessionsMenuOpen(false);
                          }}
                        >
                          <span className="vn-session-name">{s.gameName}</span>
                          <span className="vn-session-meta">
                            {s.totalChars.toLocaleString()} {isVi ? 'ký tự' : 'chars'} •{' '}
                            {formatDuration(s.elapsedSeconds)}
                          </span>
                        </button>
                        {sessions.length > 1 && (
                          <button
                            type="button"
                            className="icon-btn"
                            title={isVi ? 'Xóa phiên' : 'Delete session'}
                            onClick={() => {
                              window.desktopApi.vnDeleteSession(s.id);
                              setSessions((prev) => prev.filter((x) => x.id !== s.id));
                              if (s.id === activeSession.id) {
                                const next = sessions.find((x) => x.id !== s.id) || createEmptySession();
                                setActiveSession(next);
                              }
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Source Connection Pills + Controls */}
        <div className="vn-topbar-right">
          {/* Mode 2: WebSocket 6677 status pill */}
          <button
            type="button"
            className={`vn-conn-pill ${
              wsPrimaryState === 'connected'
                ? 'is-live'
                : wsPrimaryState === 'connecting'
                  ? 'is-wait'
                  : ''
            }`}
            onClick={() => setWsEnabled((v) => !v)}
            title={
              wsPrimaryState === 'connected'
                ? `WebSocket Connected: ${vnCfg.wsPrimaryUrl}`
                : `WebSocket (${vnCfg.wsPrimaryUrl}) — click to toggle`
            }
          >
            {wsPrimaryState === 'connected' ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span>
              WS {vnCfg.wsPrimaryUrl.split(':').pop() || '6677'}
              {wsPrimaryState === 'connected' ? ' ●' : wsEnabled ? ' …' : ''}
            </span>
          </button>

          {/* Mode 1: Direct Game Hooker (TextractorCLI) */}
          <button
            type="button"
            className={`vn-conn-pill ${cliStatus.attached ? 'is-live' : ''} ${
              connectDrawerOpen ? 'active' : ''
            }`}
            onClick={handleOpenConnectDrawer}
            title={
              isVi
                ? 'Kết nối trực tiếp tiến trình Visual Novel & cài Textractor WebSocket'
                : 'Attach directly to a running Visual Novel & Textractor setup'
            }
          >
            <Link2 size={14} />
            <span>
              {cliStatus.attached
                ? `${cliStatus.processName || 'VN'} ●`
                : isVi
                  ? 'Kết nối Game'
                  : 'Connect VN'}
            </span>
          </button>

          {/* Mode 3: Native Clipboard Watcher */}
          <button
            type="button"
            className={`vn-conn-pill ${cliStatus.clipboardWatching ? 'is-live' : ''}`}
            onClick={handleToggleClipboard}
            title={isVi ? 'Bắt chữ từ Clipboard hệ thống (OCR / Copy)' : 'Watch OS Clipboard for Japanese text'}
          >
            <Clipboard size={14} />
            {!miniOverlay && <span>Clipboard</span>}
          </button>

          {!miniOverlay && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={cycleLookupMode}
                title={isVi ? 'Chế độ kích hoạt tra từ' : 'Word lookup trigger mode'}
              >
                <span>
                  {vnCfg.clickLookupMode === 'click'
                    ? '👆 1-Click'
                    : vnCfg.clickLookupMode === 'shift-click'
                      ? 'Shift+Click'
                      : 'Shift+Hover'}
                </span>
              </button>

              <button
                type="button"
                className={`btn btn-ghost btn-sm ${vnCfg.showFurigana ? 'active' : ''}`}
                onClick={() => updateVnCfg({ showFurigana: !vnCfg.showFurigana })}
                title="Kuromoji Ruby Furigana"
              >
                <span>ふりがな</span>
              </button>

              <button
                type="button"
                className={`btn btn-ghost btn-sm ${vnCfg.autoTranslateNewLine ? 'active' : ''}`}
                onClick={() =>
                  updateVnCfg({ autoTranslateNewLine: !vnCfg.autoTranslateNewLine })
                }
                title={isVi ? 'Tự động dịch câu thoại mới nhất' : 'Auto-translate each new VN line'}
              >
                <Languages size={14} />
                <span>{isVi ? 'Tự dịch' : 'Auto-Tr'}</span>
              </button>

              <button
                type="button"
                className={`btn btn-ghost btn-sm ${vnCfg.captureScreenshotOnAnki ? 'active' : ''}`}
                onClick={() =>
                  updateVnCfg({ captureScreenshotOnAnki: !vnCfg.captureScreenshotOnAnki })
                }
                title={
                  isVi
                    ? 'Tự chụp ảnh cửa sổ Visual Novel đính kèm khi bấm + Anki (thay ShareX)'
                    : 'Auto-attach VN window screenshot when mining to Anki'
                }
              >
                <Camera size={14} />
                <span>Anki</span>
              </button>

              <button
                type="button"
                className={`icon-btn ${filterDrawerOpen ? 'active' : ''}`}
                onClick={() => setFilterDrawerOpen((v) => !v)}
                title={isVi ? 'Bộ lọc lặp chữ, Regex & Cài đặt WebSocket' : 'Cleaning filters, Regex & WS settings'}
              >
                <Filter size={16} />
              </button>
            </>
          )}

          <button
            type="button"
            className={`icon-btn ${alwaysOnTop ? 'active' : ''}`}
            onClick={handleToggleAlwaysOnTop}
            title={isVi ? 'Ghim cửa sổ nổi lên trên game (Always-on-Top)' : 'Pin window Always-on-Top over game'}
          >
            {alwaysOnTop ? <Pin size={16} /> : <PinOff size={16} />}
          </button>

          <button
            type="button"
            className={`icon-btn ${miniOverlay ? 'active' : ''}`}
            onClick={() => {
              const next = !miniOverlay;
              setMiniOverlay(next);
              if (next && !alwaysOnTop) {
                window.desktopApi.setAlwaysOnTop(true).then(setAlwaysOnTop).catch(() => {});
              }
            }}
            title={isVi ? 'Chế độ Mini-Overlay gọn nhẹ cho 1 màn hình' : 'Compact Mini-Overlay mode'}
          >
            {miniOverlay ? <Maximize2 size={16} /> : <Minimize2 size={16} />}
          </button>

          {!miniOverlay && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm ${sidebarOpen ? 'active' : ''}`}
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Sparkles size={14} />
              <span>{isVi ? 'Phân tích' : 'Analysis'}</span>
            </button>
          )}
        </div>
      </header>

      {/* ==================== STATS & EXSTATIC TIMER BAR ==================== */}
      <div className="vn-stats-bar">
        <div className="vn-stats-left">
          <div className="vn-stat-chip">
            <strong>{activeSession.totalChars.toLocaleString()}</strong>
            <span>{isVi ? 'ký tự' : 'chars'}</span>
          </div>
          <div className="vn-stat-chip">
            <strong>{activeSession.totalLines.toLocaleString()}</strong>
            <span>{isVi ? 'câu' : 'lines'}</span>
          </div>
          <button
            type="button"
            className={`vn-stat-chip vn-timer-chip ${isAfkPaused ? 'is-afk' : timerRunning ? 'is-run' : ''}`}
            onClick={() => {
              lastActivityRef.current = Date.now();
              setIsAfkPaused(false);
              setTimerRunning((v) => !v);
            }}
            title={isVi ? 'Bấm để Tạm dừng / Tiếp tục đồng hồ đọc' : 'Toggle reading timer'}
          >
            {timerRunning && !isAfkPaused ? <Pause size={12} /> : <Play size={12} />}
            <Clock size={12} />
            <strong>{formatDuration(activeSession.elapsedSeconds)}</strong>
            {isAfkPaused && <span className="vn-afk-badge">AFK</span>}
          </button>
          <div className="vn-stat-chip">
            <strong>{charsPerHour.toLocaleString()}</strong>
            <span>{isVi ? 'ký tự/giờ' : 'chars/hr'}</span>
          </div>
        </div>

        {!miniOverlay && (
          <div className="vn-stats-right">
            <div className="vn-search-box">
              <Search size={13} />
              <input
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder={isVi ? 'Tìm trong log thoại...' : 'Search VN log...'}
              />
              {logSearch && (
                <button type="button" className="icon-btn" onClick={() => setLogSearch('')}>
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="vn-font-step">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => updateVnCfg({ fontSize: Math.max(14, vnCfg.fontSize - 1) })}
              >
                A-
              </button>
              <span>{vnCfg.fontSize}px</span>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => updateVnCfg({ fontSize: Math.min(40, vnCfg.fontSize + 1) })}
              >
                A+
              </button>
            </div>

            <button
              type="button"
              className={`btn btn-ghost btn-xs ${autoScroll ? 'active' : ''}`}
              onClick={() => setAutoScroll((v) => !v)}
            >
              {isVi ? 'Tự cuộn' : 'Auto-scroll'}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={handleExportTxt}
              disabled={activeSession.lines.length === 0}
              title={isVi ? 'Xuất toàn bộ log thoại ra file .txt' : 'Export session log (.txt)'}
            >
              <Download size={13} /> .txt
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => {
                setActiveSession((prev) => {
                  const cleared = { ...prev, lines: [], totalChars: 0, totalLines: 0, elapsedSeconds: 0 };
                  persistSessionDebounced(cleared);
                  return cleared;
                });
                setSelectedLineId(null);
              }}
              disabled={activeSession.lines.length === 0}
              title={isVi ? 'Xóa log phiên hiện tại' : 'Clear current session log'}
            >
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>

      {/* ==================== DIRECT VN HOOKER & TEXTRACTOR DRAWER ==================== */}
      {connectDrawerOpen && (
        <div className="vn-drawer-panel">
          <div className="vn-drawer-head">
            <div className="vn-drawer-title">
              <Link2 size={16} />
              <strong>
                {isVi
                  ? 'Kết nối trực tiếp Visual Novel (TextractorCLI) & Cài đặt WebSocket'
                  : 'Direct Visual Novel Hooker (TextractorCLI) & WebSocket Setup'}
              </strong>
            </div>
            <button type="button" className="icon-btn" onClick={() => setConnectDrawerOpen(false)}>
              <X size={16} />
            </button>
          </div>

          {/* Textractor Folder & 1-Click WebSocket DLL Installer */}
          <div className="vn-textractor-row">
            <div className="vn-tr-status">
              <span className={`vn-dot ${textractorInfo?.found ? 'ok' : 'warn'}`} />
              <div>
                <strong>
                  {textractorInfo?.found
                    ? `Textractor: ${textractorInfo.rootDir}`
                    : isVi
                      ? 'Chưa tìm thấy thư mục Textractor trên máy'
                      : 'Textractor directory not detected yet'}
                </strong>
                <div className="vn-tr-sub">
                  {textractorInfo?.found ? (
                    <>
                      <span>CLI x86: {textractorInfo.hasX86Cli ? '✓' : '✗'}</span>
                      <span>• CLI x64: {textractorInfo.hasX64Cli ? '✓' : '✗'}</span>
                      <span>
                        • WebSocket DLL:{' '}
                        {textractorInfo.hasX86WsPlugin || textractorInfo.hasX64WsPlugin ? '✓ Sẵn sàng' : 'Chưa cài'}
                      </span>
                    </>
                  ) : (
                    <span>
                      {isVi
                        ? 'Chọn thư mục giải nén Textractor (có x86/ và x64/) hoặc chỉ dùng chế độ WebSocket / Clipboard.'
                        : 'Select your extracted Textractor folder (x86/ & x64/), or use WebSocket / Clipboard directly.'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="vn-tr-actions">
              <button type="button" className="btn btn-subtle btn-xs" onClick={handlePickTextractorDir}>
                <FolderOpen size={13} /> {isVi ? 'Chọn thư mục' : 'Pick Folder'}
              </button>
              {textractorInfo?.found && (
                <>
                  <button type="button" className="btn btn-primary btn-xs" onClick={handleInstallWsPlugin}>
                    <Wrench size={13} />{' '}
                    {isVi ? 'Cài plugin WebSocket (1-Click)' : 'Install WebSocket DLL'}
                  </button>
                  {textractorInfo.hasX86Gui && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() =>
                        window.desktopApi.vnLaunchTextractor({ rootDir: textractorInfo.rootDir, arch: 'x86' })
                      }
                    >
                      <ExternalLink size={12} /> GUI x86
                    </button>
                  )}
                  {textractorInfo.hasX64Gui && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() =>
                        window.desktopApi.vnLaunchTextractor({ rootDir: textractorInfo.rootDir, arch: 'x64' })
                      }
                    >
                      <ExternalLink size={12} /> GUI x64
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {installNotice && <div className="vn-notice-bar">{installNotice}</div>}

          <div className="vn-hook-grid">
            {/* Left: Running Game Windows Picker */}
            <div className="vn-hook-col">
              <div className="vn-hook-col-head">
                <strong>{isVi ? '1. Chọn cửa sổ Visual Novel đang chạy' : '1. Pick Running Visual Novel'}</strong>
                <div className="vn-hook-col-actions">
                  {cliStatus.attached && (
                    <button
                      type="button"
                      className="btn btn-danger btn-xs"
                      onClick={() => window.desktopApi.vnDetachProcess()}
                    >
                      <Unplug size={12} /> {isVi ? 'Ngắt game' : 'Detach'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={refreshWindows}
                    disabled={loadingWindows}
                  >
                    <RefreshCw size={12} className={loadingWindows ? 'spin' : ''} />{' '}
                    {isVi ? 'Quét lại' : 'Refresh'}
                  </button>
                </div>
              </div>

              <div className="vn-window-list">
                {loadingWindows ? (
                  <div className="vn-empty-mini">
                    <Loader2 size={15} className="spin" /> {isVi ? 'Đang quét tiến trình Windows...' : 'Scanning windows...'}
                  </div>
                ) : runningWindows.length === 0 ? (
                  <div className="vn-empty-mini">
                    {isVi
                      ? 'Chưa thấy cửa sổ nào. Hãy mở Visual Novel rồi bấm Quét lại.'
                      : 'No windows found. Launch your Visual Novel and click Refresh.'}
                  </div>
                ) : (
                  runningWindows.map((w) => {
                    const isCurrent = cliStatus.attached && cliStatus.pid === w.pid;
                    return (
                      <div key={w.pid} className={`vn-window-row ${isCurrent ? 'attached' : ''}`}>
                        <div className="vn-window-meta">
                          <div className="vn-window-title" title={w.windowTitle}>
                            {w.windowTitle}
                          </div>
                          <div className="vn-window-sub">
                            <span>{w.processName}.exe</span>
                            <span>• PID {w.pid}</span>
                            <span className="vn-arch-badge">{w.arch}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`btn btn-xs ${isCurrent ? 'btn-subtle' : 'btn-primary'}`}
                          onClick={() => handleAttachWindow(w)}
                        >
                          {isCurrent ? (
                            <>
                              <Check size={12} /> {isVi ? 'Đang gắn' : 'Attached'}
                            </>
                          ) : isVi ? (
                            'Attach'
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

            {/* Right: Live Hook Thread Picker + Custom Hook Code */}
            <div className="vn-hook-col">
              <div className="vn-hook-col-head">
                <strong>
                  {isVi ? '2. Chọn luồng thoại tiếng Nhật (Thread)' : '2. Pick Japanese Dialogue Thread'}
                </strong>
                <span className="vn-thread-count">
                  {cliThreads.filter((t) => !t.isSystem).length} {isVi ? 'luồng' : 'threads'}
                </span>
              </div>

              <div className="vn-thread-list">
                {cliThreads.filter((t) => !t.isSystem).length === 0 ? (
                  <div className="vn-empty-mini">
                    {cliStatus.attached
                      ? isVi
                        ? 'Đã gắn game! Hãy bấm qua 1–2 câu thoại trong Visual Novel để luồng text xuất hiện ở đây.'
                        : 'Attached! Advance 1–2 lines in your Visual Novel to see text threads here.'
                      : isVi
                        ? 'Chọn game bên trái và bấm Attach — hoặc dùng Textractor + WebSocket 6677 (tự chảy thẳng vào đây!).'
                        : 'Attach a game on the left — or use Textractor WebSocket 6677.'}
                  </div>
                ) : (
                  cliThreads
                    .filter((t) => !t.isSystem)
                    .map((th) => {
                      const active = cliStatus.selectedThreadKey === th.threadKey;
                      return (
                        <button
                          key={th.threadKey}
                          type="button"
                          className={`vn-thread-row ${active ? 'active' : ''}`}
                          onClick={() => window.desktopApi.vnSelectThread(th.threadKey)}
                        >
                          <div className="vn-thread-top">
                            <span className="vn-thread-name">
                              {active && '✓ '}
                              {th.name}
                            </span>
                            <span className="vn-thread-score">
                              JP {th.score}% • {th.lineCount} ln
                            </span>
                          </div>
                          <div className="vn-thread-preview" lang="ja">
                            {th.latestText.slice(0, 90)}
                          </div>
                        </button>
                      );
                    })
                )}
              </div>

              {/* Custom Hook Code injector */}
              <div className="vn-hookcode-bar">
                <input
                  value={hookCodeInput}
                  onChange={(e) => setHookCodeInput(e.target.value)}
                  placeholder={
                    isVi
                      ? 'Nhập Hook Code tùy chọn (vd: HS-4@401234)...'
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
                      setInstallNotice(isVi ? `Đã bơm Hook Code: ${hookCodeInput}` : `Injected: ${hookCodeInput}`);
                      setHookCodeInput('');
                    } else {
                      setInstallNotice(r.error || 'Failed to inject hook code');
                    }
                  }}
                >
                  {isVi ? 'Bơm Hook' : 'Inject'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TEXT CLEANING, REGEX & WS SETTINGS DRAWER ==================== */}
      {filterDrawerOpen && (
        <div className="vn-drawer-panel vn-filter-drawer">
          <div className="vn-drawer-head">
            <div className="vn-drawer-title">
              <Filter size={16} />
              <strong>
                {isVi ? 'Bộ lọc làm sạch thoại VN, Regex & Cổng WebSocket' : 'VN Text Cleaner, Regex & WebSocket'}
              </strong>
            </div>
            <button type="button" className="icon-btn" onClick={() => setFilterDrawerOpen(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="vn-filter-grid">
            <div className="vn-filter-block">
              <h4>{isVi ? 'Kết nối WebSocket & AFK' : 'WebSocket URLs & AFK Timer'}</h4>
              <label className="vn-field-row">
                <span>Primary WS (textractor_websocket)</span>
                <input
                  value={vnCfg.wsPrimaryUrl}
                  onChange={(e) => updateVnCfg({ wsPrimaryUrl: e.target.value })}
                  placeholder="ws://127.0.0.1:6677"
                />
              </label>
              <label className="vn-field-row">
                <span className="vn-check-inline">
                  <input
                    type="checkbox"
                    checked={vnCfg.wsSecondaryEnabled}
                    onChange={(e) => updateVnCfg({ wsSecondaryEnabled: e.target.checked })}
                  />
                  Secondary WS (TextractorSender / Agent)
                  {wsSecondaryState === 'connected' && <em className="vn-live-tag"> ● Live</em>}
                </span>
                <input
                  value={vnCfg.wsSecondaryUrl}
                  onChange={(e) => updateVnCfg({ wsSecondaryUrl: e.target.value })}
                  placeholder="ws://127.0.0.1:9001"
                  disabled={!vnCfg.wsSecondaryEnabled}
                />
              </label>
              <label className="vn-field-row">
                <span>{isVi ? 'Tự tạm dừng AFK sau (giây)' : 'AFK Auto-Pause after (seconds)'}</span>
                <input
                  type="number"
                  min={15}
                  max={600}
                  value={vnCfg.afkTimeoutSec}
                  onChange={(e) =>
                    updateVnCfg({ afkTimeoutSec: Math.max(15, Number(e.target.value) || 60) })
                  }
                />
              </label>
            </div>

            <div className="vn-filter-block">
              <h4>{isVi ? 'Lọc rác thoại tự động' : 'Automatic Text Cleaners'}</h4>
              <label className="vn-check-row">
                <input
                  type="checkbox"
                  checked={vnCfg.removeRepeatedPhrases}
                  onChange={(e) => updateVnCfg({ removeRepeatedPhrases: e.target.checked })}
                />
                <span>{isVi ? 'Xóa cụm câu bị lặp đôi (VD: おはよう。おはよう。)' : 'Remove repeated phrases'}</span>
              </label>
              <label className="vn-check-row">
                <input
                  type="checkbox"
                  checked={vnCfg.removeRepeatedChars}
                  onChange={(e) => updateVnCfg({ removeRepeatedChars: e.target.checked })}
                />
                <span>{isVi ? 'Xóa ký tự lặp từ engine lỗi (VD: ここんんににちちはは)' : 'Remove repeated characters'}</span>
              </label>
              <label className="vn-check-row">
                <input
                  type="checkbox"
                  checked={vnCfg.deduplicateConsecutive}
                  onChange={(e) => updateVnCfg({ deduplicateConsecutive: e.target.checked })}
                />
                <span>{isVi ? 'Chống lặp 2 câu giống hệt nhau liên tiếp' : 'Skip identical consecutive lines'}</span>
              </label>
              <label className="vn-check-row">
                <input
                  type="checkbox"
                  checked={vnCfg.requireJapanese}
                  onChange={(e) => updateVnCfg({ requireJapanese: e.target.checked })}
                />
                <span>{isVi ? 'Chỉ nhận dòng có ký tự tiếng Nhật' : 'Require Japanese characters'}</span>
              </label>
              <label className="vn-check-row">
                <input
                  type="checkbox"
                  checked={vnCfg.stripWhitespace}
                  onChange={(e) => updateVnCfg({ stripWhitespace: e.target.checked })}
                />
                <span>{isVi ? 'Xóa khoảng trắng thừa giữa chữ Nhật' : 'Strip internal whitespace'}</span>
              </label>
            </div>

            <div className="vn-filter-block">
              <h4>{isVi ? 'Regex Replacer tùy chỉnh' : 'Custom Regex Replacer'}</h4>
              <div className="vn-regex-add">
                <input
                  value={newRulePattern}
                  onChange={(e) => setNewRulePattern(e.target.value)}
                  placeholder="Regex (vd: 《[^》]+》)"
                />
                <input
                  value={newRuleReplace}
                  onChange={(e) => setNewRuleReplace(e.target.value)}
                  placeholder={isVi ? 'Thay bằng (để trống = xóa)' : 'Replace with'}
                />
                <button type="button" className="btn btn-primary btn-xs" onClick={handleAddRegexRule}>
                  <Plus size={12} /> {isVi ? 'Thêm' : 'Add'}
                </button>
              </div>
              <div className="vn-regex-presets">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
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
                  className="btn btn-ghost btn-xs"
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
                <div className="vn-regex-list">
                  {vnCfg.regexRules.map((r) => (
                    <div key={r.id} className="vn-regex-item">
                      <label className="vn-check-inline">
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
        </div>
      )}

      {/* ==================== MAIN SPLIT WORKSPACE ==================== */}
      <div className="vn-workspace">
        {/* Left: Live Dialogue Stream */}
        <section className="vn-stream-pane" onWheel={handleStreamWheel}>
          <div ref={streamWrapRef} className="vn-stream-scroll">
            {displayedLines.length === 0 ? (
              <div className="vn-empty-hero">
                <div className="vn-empty-icon">🎮</div>
                <h2>
                  {isVi
                    ? 'Sẵn sàng nhận thoại từ Visual Novel (Không cần trình duyệt!)'
                    : 'Ready for Live Visual Novel Text (No Web Browser Needed!)'}
                </h2>
                <p className="vn-empty-sub">
                  {isVi
                    ? 'Mọi câu thoại chảy trực tiếp vào đây để tra 219k JMdict, xem thứ tự nét KanjiVG + Hán Việt, phân tích ngữ pháp Bunpro JLPT và đẩy thẳng vào Anki / FSRS-6.'
                    : 'Dialogue streams directly here for instant 219k JMdict lookup, KanjiVG stroke order, Bunpro JLPT grammar breakdowns, and 1-click Anki / FSRS-6 mining.'}
                </p>

                <div className="vn-onboarding-cards">
                  <div className="vn-ob-card">
                    <strong>1. 🔌 WebSocket ({vnCfg.wsPrimaryUrl})</strong>
                    <p>
                      {wsPrimaryState === 'connected'
                        ? isVi
                          ? '🟢 Đã kết nối! Hãy click thoại trong game để hiện ngay.'
                          : '🟢 Connected! Click dialogue in your VN to stream live.'
                        : isVi
                          ? 'App đang tự lắng nghe cổng 6677 (tương thích 100% textractor_websocket, LunaTranslator, Agent).'
                          : 'Auto-listening on port 6677 (compatible with textractor_websocket, LunaTranslator, Agent).'}
                    </p>
                  </div>
                  <div className="vn-ob-card">
                    <strong>2. 🎯 {isVi ? 'Gắn thẳng vào game trong app' : 'Direct In-App Game Hook'}</strong>
                    <p>
                      {isVi
                        ? 'Bấm "Kết nối Game" phía trên để chọn cửa sổ Visual Novel đang chạy qua TextractorCLI mà không cần mở cửa sổ ngoài.'
                        : 'Click "Connect VN" above to attach directly to any running Visual Novel via TextractorCLI.'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      onClick={handleOpenConnectDrawer}
                    >
                      <Link2 size={12} /> {isVi ? 'Mở chọn Game & Cài Plugin' : 'Open Game Picker'}
                    </button>
                  </div>
                  <div className="vn-ob-card">
                    <strong>3. 📋 {isVi ? 'Clipboard / OCR dự phòng' : 'Native Clipboard / OCR'}</strong>
                    <p>
                      {isVi
                        ? 'Bật nút Clipboard phía trên để nhận thoại từ bất kỳ game khó hook hoặc phần mềm OCR (OwOCR / YomiNinja).'
                        : 'Toggle Clipboard above to capture text from any game or OCR tool cleanly.'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-subtle btn-xs"
                      onClick={() => {
                        for (const sample of SAMPLE_VN_LINES) {
                          ingestIncomingLine(sample, 'manual', 'Sample Visual Novel');
                        }
                      }}
                    >
                      <Sparkles size={12} /> {isVi ? 'Chèn 3 câu VN mẫu để thử ngay' : 'Load 3 Sample VN Lines'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="vn-lines-list">
                {displayedLines.map((line, idx) => {
                  const isActive = activeLine?.id === line.id;
                  const isNewest = idx === displayedLines.length - 1;
                  const rubyHtml = vnCfg.showFurigana ? furiganaMap[line.id] : undefined;
                  return (
                    <article
                      key={line.id}
                      className={`vn-line-card ${isActive ? 'is-active' : ''} ${
                        isNewest ? 'is-newest' : ''
                      }`}
                      onClick={() => setSelectedLineId(line.id)}
                    >
                      {editingLineId === line.id ? (
                        <div className="vn-edit-box" onClick={(e) => e.stopPropagation()}>
                          <textarea
                            value={editingDraft}
                            onChange={(e) => setEditingDraft(e.target.value)}
                            rows={2}
                            autoFocus
                          />
                          <div className="vn-edit-actions">
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => handleSaveLineEdit(line.id)}
                            >
                              <Check size={12} /> {isVi ? 'Lưu' : 'Save'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => setEditingLineId(null)}
                            >
                              {isVi ? 'Hủy' : 'Cancel'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`vn-line-text ${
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
                        <div className="vn-line-trans">
                          {line.translationVi && <div>🇻🇳 {line.translationVi}</div>}
                          {line.translationEn && <div>🇬🇧 {line.translationEn}</div>}
                        </div>
                      )}

                      {!miniOverlay && (
                        <div className="vn-line-actions" onClick={(e) => e.stopPropagation()}>
                          <SpeakButton text={line.text} size={13} />
                          <button
                            type="button"
                            className="icon-btn"
                            title={isVi ? 'Dịch câu này' : 'Translate this line'}
                            onClick={() => handleTranslateLineInline(line)}
                          >
                            <Languages size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            title={isVi ? 'Phân tích ngữ pháp & từ vựng câu này' : 'Analyze this line'}
                            onClick={() => {
                              setSelectedLineId(line.id);
                              setSidebarOpen(true);
                            }}
                          >
                            <Sparkles size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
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
                              className="icon-btn"
                              title={isVi ? 'Gộp với câu phía trên' : 'Merge with previous line'}
                              onClick={() => handleMergeWithPrevious(line.id)}
                            >
                              <Merge size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            title={isVi ? 'Xóa dòng này' : 'Delete line'}
                            onClick={() => handleDeleteLine(line.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick manual paste bar (hidden in Mini-Overlay) */}
          {!miniOverlay && (
            <form
              className="vn-manual-bar"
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
                    ? 'Dán thử hoặc gõ câu thoại tiếng Nhật bất kỳ để tra & phân tích ngay (Enter)...'
                    : 'Paste or type any Japanese dialogue line to look up & analyze (Enter)...'
                }
              />
              <button type="submit" className="btn btn-subtle btn-sm" disabled={!manualInput.trim()}>
                <Plus size={14} /> {isVi ? 'Thêm dòng' : 'Add'}
              </button>
            </form>
          )}
        </section>

        {/* Right: Full Ttsu Grammar / Vocab / Translation Sidebar */}
        {!miniOverlay && sidebarOpen && (
          <div className="sidebar-container vn-sidebar-container" style={{ width: 440 }}>
            <div className="sidebar-shell">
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
                <span>{isVi ? 'Phạm vi phân tích:' : 'Analyze scope:'}</span>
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
