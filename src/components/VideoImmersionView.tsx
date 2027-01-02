import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDownUp,
  ArrowLeft,
  BookA,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Home,
  Languages,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Subtitles,
  Target,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  CompanionMood,
  FfmpegDetectResult,
  HoverLookupMatch,
  HoverLookupResult,
  JlptLevel,
  KitsunekkoDownloadResult,
  KitsunekkoZipEntryInfo,
  LocalMediaRegistration,
  PageAnalysisResult,
  PageVocabAnalysisResult,
  ParsedSubtitleTrack,
  StudyStatus,
  SubtitleCue,
  VideoStudioSettings,
  VocabEntryResult,
  WebVideoHeartbeat,
} from '../types';
import {
  computeOffsetForCue,
  computeOverlayBoxFromPlayerRect,
  filterCuesByExcludedStyles,
  findActiveCues,
  findNextCondensedJump,
  formatTimestampDisplay,
  getEpisodeRouteKey,
  isLikelyNonDialogueStyle,
} from '../../electron/media/subtitleParser';
import { scanTextAtPoint, selectScannedRange } from '../epub/pageExtractor';
import { VideoAudioRingBuffer } from '../utils/audioRingBuffer';
import {
  isAnimeEpisodeUrl,
  isPersistableAnimeUrl,
  loadPersistedAnimeSession,
  sanitizeAnimeTitle,
  savePersistedAnimeSession,
} from '../utils/animeSessionStorage';
import { HoverVocabPopup } from './HoverVocabPopup';
import { GrammarSidebar } from './GrammarSidebar';
import { VocabTab } from './VocabTab';
import { TranslationTab } from './TranslationTab';
import { KitsunekkoSubModal } from './KitsunekkoSubModal';
import { AnkiVideoMineModal, type VideoMineSeed } from './AnkiVideoMineModal';

interface ElectronWebviewHandle extends HTMLElement {
  getWebContentsId: () => number;
  getURL: () => string;
  getTitle: () => string;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  loadURL: (url: string) => Promise<void> | void;
}

interface VideoImmersionViewProps {
  active?: boolean;
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  vocabStatuses: Record<string, StudyStatus>;
  dictReady: boolean;
  vocabReady: boolean;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onBack: () => void;
  onSessionSummaryChange?: (summary: { title: string; url: string; hasEpisode: boolean }) => void;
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
    customSentenceAudioBase64?: string;
    customSentenceAudioExt?: 'wav' | 'webm' | 'mp3';
    skipSentenceAudio?: boolean;
    target?: 'local' | 'anki' | 'both';
  }) => Promise<void> | void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
}

const DEFAULT_VIDEO_CFG: VideoStudioSettings = {
  homeUrl: 'https://anikototv.bz/',
  adPopupGuard: true,
  subFontSize: 28,
  subBgOpacity: 0.78,
  subBottomPct: 12,
  showFurigana: true,
  hideNonDialogueStyles: true,
  autoPauseOnLookup: true,
  autoPauseMode: 'off',
  condensedMode: false,
  condensedMinGapMs: 1600,
  fastForwardGaps: false,
  fastForwardRate: 2.25,
  lookupMode: 'click',
  audioPadBeforeMs: 150,
  audioPadAfterMs: 250,
  defaultSentenceAudioSource: 'clip',
  ffmpegPath: '',
  jimakuApiKey: '',
};

const EMPTY_VIDEO_STATE: WebVideoHeartbeat = {
  hasVideo: false,
  currentTime: 0,
  duration: 0,
  paused: true,
  ended: false,
  playbackRate: 1,
  muted: false,
  volume: 1,
  readyState: 0,
  videoWidth: 0,
  videoHeight: 0,
  frameUrl: '',
  isTopFrame: true,
  rect: { x: 0, y: 0, width: 0, height: 0 },
  playerRect: null,
  ts: 0,
};

const VIDEO_EXTS = new Set([
  '.mp4',
  '.mkv',
  '.webm',
  '.m4v',
  '.mov',
  '.mp3',
  '.m4a',
  '.wav',
  '.ogg',
  '.flac',
]);

const SUB_EXTS = new Set(['.srt', '.ass', '.ssa', '.vtt', '.zip']);

function getExtLower(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'https://anikototv.bz/';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

interface SubtitleScriptListProps {
  listRef: React.RefObject<HTMLDivElement | null>;
  items: Array<{ cue: SubtitleCue; index: number }>;
  activeCueIdx: number;
  focusedCueIndex: number;
  loopCueId: number | null;
  offsetMs: number;
  fontFamily: string;
  isVi: boolean;
  onSelectCue: (index: number) => void;
  onJumpCue: (index: number) => void;
  onSyncCue: (index: number) => void;
  onToggleLoopCue: (cueId: number, index: number) => void;
  onAnalyzeCue: (index: number) => void;
  onMineCue: (index: number) => void;
  onSubClick: (e: React.MouseEvent<HTMLElement>, text: string, cueIndex: number) => void;
  onSubMouseMove: (e: React.MouseEvent<HTMLElement>, text: string, cueIndex: number) => void;
}

const SubtitleScriptList = React.memo<SubtitleScriptListProps>(
  ({
    listRef,
    items,
    activeCueIdx,
    focusedCueIndex,
    loopCueId,
    offsetMs,
    fontFamily,
    isVi,
    onSelectCue,
    onJumpCue,
    onSyncCue,
    onToggleLoopCue,
    onAnalyzeCue,
    onMineCue,
    onSubClick,
    onSubMouseMove,
  }) => (
    <div ref={listRef} className="asb-script-list">
      {items.map(({ cue, index }) => {
        const isActive = index === activeCueIdx;
        const isSelected = index === focusedCueIndex;
        const isLooping = loopCueId === cue.id;
        const effStartMs = Math.max(0, cue.startMs + offsetMs);
        return (
          <div
            key={cue.id}
            data-cue-idx={index}
            className={`asb-cue-row ${isActive ? 'is-active' : ''} ${isSelected && !isActive ? 'is-selected' : ''} ${isLooping ? 'is-looping' : ''}`}
            onClick={() => onSelectCue(index)}
          >
            <div className="asb-cue-head">
              <button
                type="button"
                className="asb-cue-time"
                onClick={(e) => {
                  e.stopPropagation();
                  onJumpCue(index);
                }}
                title={isVi ? 'Nhảy video tới câu này' : 'Jump video to this line'}
              >
                ▶ {formatTimestampDisplay(effStartMs)}
              </button>
              <div className="asb-cue-actions">
                <button
                  type="button"
                  className="asb-cue-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSyncCue(index);
                  }}
                  title={
                    isVi
                      ? 'Khớp câu này vào đúng giây hiện tại của video'
                      : 'Sync subtitle offset to this line'
                  }
                >
                  <Target size={12} />
                </button>
                <button
                  type="button"
                  className={`asb-cue-act-btn ${isLooping ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLoopCue(cue.id, index);
                  }}
                  title={isVi ? 'Lặp câu này' : 'Loop this line'}
                >
                  <Repeat size={12} />
                </button>
                <button
                  type="button"
                  className="asb-cue-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAnalyzeCue(index);
                  }}
                  title={
                    isVi ? 'Phân tích Ngữ pháp & Từ vựng câu này' : 'Analyze grammar & vocab'
                  }
                >
                  <Sparkles size={12} />
                </button>
                <button
                  type="button"
                  className="asb-cue-act-btn is-mine"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMineCue(index);
                  }}
                  title={
                    isVi ? 'Tạo thẻ Anki câu này (Ảnh + Audio gốc)' : 'Mine this line to Anki'
                  }
                >
                  <Camera size={12} />
                </button>
              </div>
            </div>
            <div
              className="asb-cue-text"
              style={{ fontFamily }}
              onClick={(e) => onSubClick(e, cue.text, index)}
              onMouseMove={(e) => onSubMouseMove(e, cue.text, index)}
            >
              {cue.text}
            </div>
          </div>
        );
      })}
    </div>
  )
);
SubtitleScriptList.displayName = 'SubtitleScriptList';

export const VideoImmersionView: React.FC<VideoImmersionViewProps> = ({
  active = true,
  settings,
  studyStatuses,
  vocabStatuses,
  dictReady,
  vocabReady,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  onBack,
  onSessionSummaryChange,
  onUpdateSettings,
  onSetStudyStatus,
  onSetVocabStatus,
  onMineCard,
  onCompanionReact,
}) => {
  const isVi = settings.language === 'vi';
  const cfg: VideoStudioSettings = useMemo(
    () => ({ ...DEFAULT_VIDEO_CFG, ...(settings.videoStudioSettings || {}) }),
    [settings.videoStudioSettings]
  );

  // Restore last AnikotoTV / Web anime session (localStorage + crash-proof study-state.json fallback)
  const restoredSessionRef = useRef(loadPersistedAnimeSession());
  const initialSession = restoredSessionRef.current;
  const initialHomeUrl = cfg.homeUrl || 'https://anikototv.bz/';
  const initialUrl =
    initialSession && isPersistableAnimeUrl(initialSession.url)
      ? initialSession.url
      : cfg.lastSessionUrl && isPersistableAnimeUrl(cfg.lastSessionUrl)
        ? cfg.lastSessionUrl
        : initialHomeUrl;
  const initialTitle =
    initialSession?.title ||
    (cfg.lastSessionTitle ? sanitizeAnimeTitle(cfg.lastSessionTitle, initialUrl) : 'AnikotoTV');
  const initialOffsetMs =
    typeof initialSession?.offsetMs === 'number'
      ? initialSession.offsetMs
      : typeof cfg.lastSessionOffsetMs === 'number'
        ? cfg.lastSessionOffsetMs
        : 0;

  const patchCfg = useCallback(
    (patch: Partial<VideoStudioSettings>) => {
      onUpdateSettings({
        videoStudioSettings: { ...cfg, ...patch },
      });
    },
    [cfg, onUpdateSettings]
  );
  const patchCfgRef = useRef(patchCfg);
  patchCfgRef.current = patchCfg;
  const lastSyncedDiskMetaRef = useRef(
    `${cfg.lastSessionUrl || ''}|${cfg.lastSessionTitle || ''}|${cfg.lastSessionOffsetMs ?? 0}`
  );

  // Source Mode: Web Anime Streaming vs Local Video/Audio
  const [sourceMode, setSourceMode] = useState<'web' | 'local'>('web');
  const [webviewUrl, setWebviewUrl] = useState(initialUrl);
  const [urlBarInput, setUrlBarInput] = useState(initialUrl);
  const [pageTitle, setPageTitle] = useState(initialTitle);
  const [webviewReady, setWebviewReady] = useState(false);
  const [blockedPopups, setBlockedPopups] = useState(0);

  // Local media state
  const [localMedia, setLocalMedia] = useState<LocalMediaRegistration | null>(null);
  const [ffmpegInfo, setFfmpegInfo] = useState<FfmpegDetectResult>({ found: false, ffmpegPath: '' });

  // Unified playback clock (from webview subframe heartbeat OR local <video>)
  const [videoState, setVideoState] = useState<WebVideoHeartbeat>(EMPTY_VIDEO_STATE);
  const videoStateRef = useRef(videoState);
  videoStateRef.current = videoState;

  // In-app Cinema / Theater Mode (fills app window cleanly while keeping Windows titlebar - □ ×!)
  const [cinemaMode, setCinemaMode] = useState(false);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 600,
  });

  // Subtitles: Primary (Japanese) + Optional Secondary (seeded from saved session if matching episode)
  const [primaryTrack, setPrimaryTrack] = useState<ParsedSubtitleTrack | null>(
    () => initialSession?.primaryTrack ?? null
  );
  const [secondaryTrack, setSecondaryTrack] = useState<ParsedSubtitleTrack | null>(
    () => initialSession?.secondaryTrack ?? null
  );
  const [offsetMs, setOffsetMs] = useState(() => initialOffsetMs);
  const [blurPrimarySub, setBlurPrimarySub] = useState(false);
  const [showSecondarySub, setShowSecondarySub] = useState(true);
  const [loopCueId, setLoopCueId] = useState<number | null>(null);
  const [scriptSearch, setScriptSearch] = useState('');
  const [autoScrollScript, setAutoScrollScript] = useState(true);
  const [selectedCueIndex, setSelectedCueIndex] = useState<number>(() =>
    initialSession?.primaryTrack ? 0 : -1
  );

  // Track which anime/episode route the loaded subtitles belong to (for Bug 4 auto-clear!)
  const loadedSubRouteRef = useRef<string>(
    initialSession?.primaryTrack || initialSession?.secondaryTrack
      ? initialSession.routeKey || getEpisodeRouteKey(initialUrl)
      : ''
  );
  const suppressAutoClearUntilRef = useRef<number>(
    initialSession?.primaryTrack || initialSession?.secondaryTrack ? Date.now() + 4500 : 0
  );
  const liveUrlRef = useRef<string>(initialUrl);
  liveUrlRef.current = urlBarInput;
  const pageTitleRef = useRef<string>(pageTitle);
  pageTitleRef.current = pageTitle;
  const offsetMsRef = useRef<number>(offsetMs);
  offsetMsRef.current = offsetMs;
  const prevActiveRef = useRef<boolean>(active);
  const primaryTrackRef = useRef<ParsedSubtitleTrack | null>(null);
  primaryTrackRef.current = primaryTrack;
  const secondaryTrackRef = useRef<ParsedSubtitleTrack | null>(null);
  secondaryTrackRef.current = secondaryTrack;
  const [undoClearedSubs, setUndoClearedSubs] = useState<{
    primary: ParsedSubtitleTrack | null;
    secondary: ParsedSubtitleTrack | null;
    offsetMs: number;
  } | null>(null);

  // Local zip picker modal
  const [localZipPicker, setLocalZipPicker] = useState<{
    zipCacheKey: string;
    fileName: string;
    entries: KitsunekkoZipEntryInfo[];
    slot: 'primary' | 'secondary';
  } | null>(null);

  // Modals & Popovers
  const [kitsuOpen, setKitsuOpen] = useState(false);
  const [kitsuSlot, setKitsuSlot] = useState<'primary' | 'secondary'>('primary');
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false);
  const [mineModalSeed, setMineModalSeed] = useState<VideoMineSeed | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Audio Ring Buffer state
  const audioRingRef = useRef<VideoAudioRingBuffer>(new VideoAudioRingBuffer(35, 24000));
  const [audioBufferActive, setAudioBufferActive] = useState(false);
  const userDisabledAudioRef = useRef(false);
  const autoStartAttemptedRef = useRef(false);

  // Furigana cache per cue text
  const [furiganaMap, setFuriganaMap] = useState<Record<string, string>>({});
  const furiganaPendingRef = useRef<Set<string>>(new Set());

  // Right Studio Drawer (4 tabs: Script | Grammar | Vocab | Translate)
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'script' | 'grammar' | 'vocab' | 'translate'>('script');
  const [drawerWidth, setDrawerWidth] = useState(400);
  const [drawerResizing, setDrawerResizing] = useState(false);

  // Grammar/Vocab/Translation analysis state
  const [analysis, setAnalysis] = useState<PageAnalysisResult | null>(null);
  const [vocabAnalysis, setVocabAnalysis] = useState<PageVocabAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedJlpt, setSelectedJlpt] = useState<Set<JlptLevel>>(
    () => new Set<JlptLevel>(['N5', 'N4', 'N3', 'N2', 'N1', 'other'])
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'learning' | 'saved' | 'known'>('all');
  const [activeGrammarKey, setActiveGrammarKey] = useState<string | null>(null);
  const [requestedPassage, setRequestedPassage] = useState<string | null>(null);

  // HoverVocabPopup state
  const [hoverPopup, setHoverPopup] = useState<{
    result: HoverLookupResult;
    anchorRect: DOMRect;
    contextSentence: string;
    cueIndex: number;
  } | null>(null);
  const [popupPinned, setPopupPinned] = useState(true);
  const pointerInPopupRef = useRef(false);
  const lastScannedSliceRef = useRef('');
  const wasPlayingBeforePopupRef = useRef(false);

  // DOM & automation refs
  const stageRef = useRef<HTMLDivElement | null>(null);
  const webviewRef = useRef<ElectronWebviewHandle | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const scriptListRef = useRef<HTMLDivElement | null>(null);
  const autoPausedCueIdRef = useRef<number | null>(null);
  const lastJumpAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, keepUndo = false) => {
    setStatusToast(msg);
    if (!keepUndo) setUndoClearedSubs(null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setStatusToast(null);
        setUndoClearedSubs(null);
      },
      keepUndo ? 6000 : 3000
    );
  }, []);

  // Measure `.asb-video-stage` dimensions live so subtitle overlay stays locked to `playerRect`
  useEffect(() => {
    if (!active) return;
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [active, drawerOpen, cinemaMode, sourceMode]);

  // Filtered active subtitle cues (optionally hiding Sign/OP/ED styles in .ass)
  const visibleCues = useMemo<SubtitleCue[]>(() => {
    if (!primaryTrack) return [];
    if (!cfg.hideNonDialogueStyles || primaryTrack.styles.length === 0) {
      return primaryTrack.cues;
    }
    const excluded = new Set(primaryTrack.styles.filter((s) => isLikelyNonDialogueStyle(s)));
    const filtered = filterCuesByExcludedStyles(primaryTrack.cues, excluded);
    return filtered.length > 0 ? filtered : primaryTrack.cues;
  }, [primaryTrack, cfg.hideNonDialogueStyles]);

  const secondaryCues = useMemo<SubtitleCue[]>(() => secondaryTrack?.cues || [], [secondaryTrack]);

  // Active cue lookup at current playback timestamp
  const currentTimeMs = Math.round(videoState.currentTime * 1000);
  const primaryLookup = useMemo(
    () => findActiveCues(visibleCues, currentTimeMs, offsetMs),
    [visibleCues, currentTimeMs, offsetMs]
  );
  const secondaryLookup = useMemo(
    () => findActiveCues(secondaryCues, currentTimeMs, offsetMs),
    [secondaryCues, currentTimeMs, offsetMs]
  );

  const activePrimaryCues = primaryLookup.activeCues;
  const activeCueIdx = primaryLookup.primaryIndex;
  const activePrimaryKey = useMemo(
    () => activePrimaryCues.map((c) => c.id).join(','),
    [activePrimaryCues]
  );
  const loopCue = useMemo(
    () => (loopCueId !== null ? visibleCues.find((c) => c.id === loopCueId) ?? null : null),
    [visibleCues, loopCueId]
  );
  const loopCueIdRef = useRef(loopCueId);
  loopCueIdRef.current = loopCueId;
  const hoverPopupRef = useRef(hoverPopup);
  hoverPopupRef.current = hoverPopup;
  const lastMirrorKeyRef = useRef('');

  // Exact Subtitle Overlay box anchored INSIDE the actual video player frame (Fixes Bugs 1, 2, 5!)
  const overlayBox = useMemo(
    () =>
      computeOverlayBoxFromPlayerRect({
        hasVideo: videoState.hasVideo,
        sourceMode,
        cinemaMode,
        stageWidth: stageSize.width,
        stageHeight: stageSize.height,
        playerRect: videoState.playerRect,
        subBottomPct: cfg.subBottomPct,
      }),
    [
      videoState.hasVideo,
      videoState.playerRect,
      sourceMode,
      cinemaMode,
      stageSize.width,
      stageSize.height,
      cfg.subBottomPct,
    ]
  );

  // Cue targeted for Analysis / Mining
  const focusedCueIndex = useMemo(() => {
    if (activeCueIdx >= 0) return activeCueIdx;
    if (selectedCueIndex >= 0 && selectedCueIndex < visibleCues.length) return selectedCueIndex;
    if (primaryLookup.prevIndex >= 0) return primaryLookup.prevIndex;
    return visibleCues.length > 0 ? 0 : -1;
  }, [activeCueIdx, selectedCueIndex, primaryLookup.prevIndex, visibleCues.length]);

  const focusedCue = focusedCueIndex >= 0 ? visibleCues[focusedCueIndex] : null;

  // Unified Video Control Command Dispatcher
  const sendVideoCmd = useCallback(
    (
      action:
        | 'play'
        | 'pause'
        | 'togglePlay'
        | 'seek'
        | 'seekDelta'
        | 'setRate'
        | 'setMuted'
        | 'probe',
      value?: number | boolean
    ) => {
      if (sourceMode === 'local') {
        const el = localVideoRef.current;
        if (!el) return;
        switch (action) {
          case 'play':
            el.play().catch(() => {});
            break;
          case 'pause':
            el.pause();
            break;
          case 'togglePlay':
            if (el.paused) el.play().catch(() => {});
            else el.pause();
            break;
          case 'seek':
            if (typeof value === 'number' && Number.isFinite(value)) {
              el.currentTime = Math.max(0, Math.min(el.duration || 1e9, value));
            }
            break;
          case 'seekDelta':
            if (typeof value === 'number' && Number.isFinite(value)) {
              el.currentTime = Math.max(0, Math.min(el.duration || 1e9, el.currentTime + value));
            }
            break;
          case 'setRate':
            if (typeof value === 'number') el.playbackRate = value;
            break;
          case 'setMuted':
            el.muted = Boolean(value);
            break;
          default:
            break;
        }
        return;
      }
      window.desktopApi.asbSendVideoCommand({ action, value }).catch(() => {});
    },
    [sourceMode]
  );

  // Toggle In-App Cinema Mode (Works for BOTH Web iframe fullscreen button & our button — NEVER traps OS fullscreen!)
  const toggleCinemaMode = useCallback(
    (target?: boolean) => {
      const next = typeof target === 'boolean' ? target : !cinemaMode;
      setCinemaMode(next);
      if (sourceMode === 'web') {
        window.desktopApi.asbSetCinemaMode(next).catch(() => {});
      }
      if (!next) {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        window.desktopApi.exitNativeFullscreen().catch(() => {});
      }
    },
    [cinemaMode, sourceMode]
  );

  // Clear / Unload subtitles cleanly (Bug 4 fix!)
  const clearSubtitles = useCallback(
    (slot: 'primary' | 'secondary' | 'all', reason?: string, allowUndo = false) => {
      const prevPrimary = primaryTrackRef.current;
      const prevSecondary = secondaryTrackRef.current;
      const prevOffset = offsetMs;

      if (slot === 'primary' || slot === 'all') {
        setPrimaryTrack(null);
        setOffsetMs(0);
        setLoopCueId(null);
        setSelectedCueIndex(-1);
        setAnalysis(null);
        setVocabAnalysis(null);
        loadedSubRouteRef.current = '';
      }
      if (slot === 'secondary' || slot === 'all') {
        setSecondaryTrack(null);
      }
      if (allowUndo && (prevPrimary || prevSecondary)) {
        setUndoClearedSubs({ primary: prevPrimary, secondary: prevSecondary, offsetMs: prevOffset });
      }
      if (reason) {
        showToast(reason, allowUndo);
      }
    },
    [offsetMs, showToast]
  );

  // Sync Ad-Popup Guard & optional FFmpeg detection independently (never re-probe FFmpeg on Ad Guard toggle)
  useEffect(() => {
    window.desktopApi.asbSetAdPopupGuard(cfg.adPopupGuard).catch(() => {});
  }, [cfg.adPopupGuard]);

  useEffect(() => {
    window.desktopApi
      .asbDetectFfmpeg(cfg.ffmpegPath)
      .then((res) => setFfmpegInfo(res))
      .catch(() => {});
  }, [cfg.ffmpegPath]);

  // Listen for Main Process video heartbeats, popup guard counts & Cinema Mode changes
  useEffect(() => {
    const unsubState = window.desktopApi.onAsbVideoState((st) => {
      if (sourceMode !== 'web') return;
      setVideoState(st);
    });
    const unsubPopup = window.desktopApi.onAsbPopupBlocked((info) => {
      setBlockedPopups(info.count);
    });
    const unsubCinema = window.desktopApi.onAsbCinemaChanged((enabled) => {
      setCinemaMode(enabled);
      if (!enabled) {
        window.desktopApi.exitNativeFullscreen().catch(() => {});
      }
    });
    return () => {
      unsubState();
      unsubPopup();
      unsubCinema();
    };
  }, [sourceMode]);

  // Mirror active subtitle into guest video frame ONLY when visible & changed
  useEffect(() => {
    if (sourceMode !== 'web' || !active) return;
    const primaryText = activePrimaryCues.map((c) => c.text).join('\n');
    const primaryHtml = cfg.showFurigana
      ? activePrimaryCues.map((c) => furiganaMap[c.text] || c.text).join('<br>')
      : '';
    const secondaryText = showSecondarySub
      ? secondaryLookup.activeCues.map((c) => c.text).join('\n')
      : '';
    const visible = videoState.hasVideo && !blurPrimarySub && Boolean(primaryText || secondaryText);
    const mirrorKey = `${visible ? '1' : '0'}|${primaryText}|${primaryHtml}|${secondaryText}`;
    if (mirrorKey === lastMirrorKeyRef.current) return;
    lastMirrorKeyRef.current = mirrorKey;
    window.desktopApi
      .asbMirrorSubtitle({
        primaryHtml,
        primaryText,
        secondaryText,
        visible,
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active,
    sourceMode,
    activePrimaryCues,
    secondaryLookup.activeCues,
    showSecondarySub,
    cfg.showFurigana,
    furiganaMap,
    videoState.hasVideo,
    blurPrimarySub,
  ]);

  // Handle route change on Webview -> reset stale videoState (Bug 2) & auto-clear old episode subs (Bug 4)!
  const handleWebRouteChanged = useCallback(
    (newUrl: string, isFullNavigation: boolean) => {
      if (!newUrl) return;
      setUrlBarInput(newUrl);

      if (isFullNavigation) {
        setVideoState(EMPTY_VIDEO_STATE);
        setCinemaMode(false);
        audioRingRef.current.clear();
      }

      const nextRouteKey = getEpisodeRouteKey(newUrl);
      const prevSubRoute = loadedSubRouteRef.current;
      if (Date.now() < suppressAutoClearUntilRef.current) {
        loadedSubRouteRef.current = nextRouteKey;
        return;
      }
      if (
        prevSubRoute &&
        nextRouteKey &&
        nextRouteKey !== prevSubRoute &&
        (primaryTrackRef.current || secondaryTrackRef.current)
      ) {
        clearSubtitles(
          'all',
          isVi
            ? 'Đã chuyển trang/tập mới — tự động gỡ phụ đề tập trước.'
            : 'Navigated to a new page/episode — cleared previous subtitles.',
          true
        );
      }
    },
    [clearSubtitles, isVi]
  );

  // Bind <webview> lifecycle events when in Web mode
  useEffect(() => {
    if (sourceMode !== 'web') {
      window.desktopApi.asbUnbindGuestWebContents().catch(() => {});
      return;
    }
    const wv = webviewRef.current;
    if (!wv) return;

    const handleDomReady = () => {
      setWebviewReady(true);
      try {
        const wcId = wv.getWebContentsId();
        window.desktopApi.asbBindGuestWebContents(wcId).catch(() => {});
        const curUrl = wv.getURL() || webviewUrl;
        setUrlBarInput(curUrl);
        setPageTitle(sanitizeAnimeTitle(wv.getTitle(), curUrl));
        window.setTimeout(() => {
          window.desktopApi.asbSendVideoCommand({ action: 'probe' }).catch(() => {});
        }, 650);
      } catch {
        // ignore
      }
    };

    const handleStartNav = (e: Event) => {
      const ev = e as unknown as { url?: string; isMainFrame?: boolean; isInPlace?: boolean };
      if (ev.isMainFrame && !ev.isInPlace && ev.url) {
        handleWebRouteChanged(ev.url, true);
      }
    };

    const handleNavigate = (e: Event) => {
      const ev = e as unknown as { url?: string };
      try {
        const curUrl = ev.url || wv.getURL();
        if (curUrl) handleWebRouteChanged(curUrl, true);
        const t = wv.getTitle();
        if (t) setPageTitle(sanitizeAnimeTitle(t, curUrl));
      } catch {
        // ignore
      }
    };

    const handleNavigateInPage = (e: Event) => {
      const ev = e as unknown as { url?: string; isMainFrame?: boolean };
      if (ev.isMainFrame === false) return;
      try {
        const curUrl = ev.url || wv.getURL();
        if (curUrl) handleWebRouteChanged(curUrl, false);
      } catch {
        // ignore
      }
    };

    const handleTitle = (e: Event) => {
      const title = (e as unknown as { title?: string }).title;
      if (title) setPageTitle(sanitizeAnimeTitle(title, liveUrlRef.current));
    };

    wv.addEventListener('dom-ready', handleDomReady);
    wv.addEventListener('did-start-navigation', handleStartNav);
    wv.addEventListener('did-navigate', handleNavigate);
    wv.addEventListener('did-navigate-in-page', handleNavigateInPage);
    wv.addEventListener('page-title-updated', handleTitle);

    return () => {
      wv.removeEventListener('dom-ready', handleDomReady);
      wv.removeEventListener('did-start-navigation', handleStartNav);
      wv.removeEventListener('did-navigate', handleNavigate);
      wv.removeEventListener('did-navigate-in-page', handleNavigateInPage);
      wv.removeEventListener('page-title-updated', handleTitle);
    };
  }, [sourceMode, webviewUrl, handleWebRouteChanged]);

  const onSessionSummaryChangeRef = useRef(onSessionSummaryChange);
  onSessionSummaryChangeRef.current = onSessionSummaryChange;

  // Persist active AnikotoTV / Web anime session (debounced + on hide + on window close)
  const flushPersistedSession = useCallback(() => {
    if (sourceMode !== 'web') return;
    let url = liveUrlRef.current;
    if (!isPersistableAnimeUrl(url)) {
      try {
        const wvUrl = webviewRef.current?.getURL?.();
        if (wvUrl && isPersistableAnimeUrl(wvUrl)) url = wvUrl;
      } catch {
        // ignore if webview not yet dom-ready
      }
    }
    if (!isPersistableAnimeUrl(url)) return;
    const cleanTitle = sanitizeAnimeTitle(pageTitleRef.current, url);
    savePersistedAnimeSession({
      url,
      title: cleanTitle,
      offsetMs: offsetMsRef.current,
      primaryTrack: primaryTrackRef.current,
      secondaryTrack: secondaryTrackRef.current,
    });
    // Also mirror lightweight URL/title/offset synchronously to study-state.json (crash-proof!)
    const diskKey = `${url}|${cleanTitle}|${offsetMsRef.current}`;
    if (diskKey !== lastSyncedDiskMetaRef.current) {
      lastSyncedDiskMetaRef.current = diskKey;
      patchCfgRef.current({
        lastSessionUrl: url,
        lastSessionTitle: cleanTitle,
        lastSessionOffsetMs: offsetMsRef.current,
      });
    }
    onSessionSummaryChangeRef.current?.({
      title: cleanTitle,
      url,
      hasEpisode:
        isAnimeEpisodeUrl(url, cfg.homeUrl || 'https://anikototv.bz/') ||
        Boolean(primaryTrackRef.current),
    });
  }, [sourceMode, cfg.homeUrl]);

  const flushPersistedSessionRef = useRef(flushPersistedSession);
  flushPersistedSessionRef.current = flushPersistedSession;

  useEffect(() => {
    if (sourceMode !== 'web') return;
    const timer = window.setTimeout(() => flushPersistedSessionRef.current(), 450);
    return () => window.clearTimeout(timer);
  }, [sourceMode, urlBarInput, pageTitle, primaryTrack, secondaryTrack, offsetMs]);

  useEffect(() => {
    const onBeforeUnload = () => flushPersistedSessionRef.current();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Show gentle notice once when restoring a previously watched anime episode after restart
  useEffect(() => {
    const s = restoredSessionRef.current;
    if (s && isAnimeEpisodeUrl(s.url, cfg.homeUrl || 'https://anikototv.bz/')) {
      showToast(
        isVi
          ? `▶ Đã khôi phục phiên xem trước: ${s.title}`
          : `▶ Restored previous session: ${s.title}`
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Handle instant Keep-Alive visibility transitions (Leave to Library <-> Return to Anime Studio)
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = active;
    if (wasActive && !active) {
      // Pause playback cleanly so audio never bleeds into Library / EPUB / SRS
      sendVideoCmd('pause');
      setHoverPopup(null);
      setSettingsPopoverOpen(false);
      if (cinemaMode) {
        toggleCinemaMode(false);
      }
      flushPersistedSessionRef.current();
    } else if (!wasActive && active) {
      // Re-probe video geometry immediately after becoming visible again
      const t1 = window.setTimeout(() => sendVideoCmd('probe'), 120);
      const t2 = window.setTimeout(() => sendVideoCmd('probe'), 480);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }
  }, [active, cinemaMode, toggleCinemaMode, sendVideoCmd]);

  // Cleanup ONLY on true unmount (guaranteed exit fullscreen + cinema mode + timers!)
  useEffect(() => {
    return () => {
      flushPersistedSessionRef.current();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      audioRingRef.current.stop();
      window.desktopApi.asbSetCinemaMode(false).catch(() => {});
      window.desktopApi.asbUnbindGuestWebContents().catch(() => {});
      window.desktopApi.exitNativeFullscreen().catch(() => {});
    };
  }, []);

  // Rolling Audio Ring Buffer starter
  const startAudioRingBuffer = useCallback(async (): Promise<boolean> => {
    try {
      const getClock = () => ({
        currentTime: videoStateRef.current.currentTime,
        paused: videoStateRef.current.paused,
        playbackRate: videoStateRef.current.playbackRate || 1,
      });

      if (sourceMode === 'local') {
        const el = localVideoRef.current as (HTMLVideoElement & {
          captureStream?: () => MediaStream;
        }) | null;
        if (!el || typeof el.captureStream !== 'function') {
          return false;
        }
        const stream = el.captureStream();
        await audioRingRef.current.startFromStream(stream, getClock);
      } else {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        await audioRingRef.current.startFromStream(stream, getClock);
      }

      setAudioBufferActive(true);
      userDisabledAudioRef.current = false;
      return true;
    } catch {
      setAudioBufferActive(false);
      return false;
    }
  }, [sourceMode]);

  const stopAudioRingBuffer = useCallback(() => {
    audioRingRef.current.stop();
    setAudioBufferActive(false);
    userDisabledAudioRef.current = true;
  }, []);

  // Auto-start 35s Audio Ring Buffer quietly when a video first starts playing
  useEffect(() => {
    if (
      active &&
      videoState.hasVideo &&
      !videoState.paused &&
      !audioBufferActive &&
      !userDisabledAudioRef.current &&
      !autoStartAttemptedRef.current
    ) {
      autoStartAttemptedRef.current = true;
      startAudioRingBuffer().catch(() => {});
    }
  }, [active, videoState.hasVideo, videoState.paused, audioBufferActive, startAudioRingBuffer]);

  // Reset state cleanly when switching Web <-> Local mode
  useEffect(() => {
    audioRingRef.current.stop();
    setAudioBufferActive(false);
    setCinemaMode(false);
    autoStartAttemptedRef.current = false;
    setVideoState(EMPTY_VIDEO_STATE);
  }, [sourceMode]);

  // Local <video controls> native fullscreen button -> promote cleanly into Cinema Mode so subtitles stay visible!
  useEffect(() => {
    if (sourceMode !== 'local') return;
    const onFsChange = () => {
      const localEl = localVideoRef.current;
      if (localEl && document.fullscreenElement === localEl) {
        document.exitFullscreen().catch(() => {});
        setCinemaMode(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [sourceMode]);

  // Immersion Playback Automations: Loop Cue (R), Auto-Pause (End/Start), Condensed Mode
  useEffect(() => {
    if (!active || !videoState.hasVideo || videoState.paused || visibleCues.length === 0) return;

    const nowMs = Date.now();

    // 1. Repeat / Loop current cue
    if (loopCue) {
      const startSec = Math.max(0, (loopCue.startMs + offsetMs) / 1000);
      const endSec = (loopCue.endMs + offsetMs) / 1000;
      if (videoState.currentTime >= endSec - 0.05 && nowMs - lastJumpAtRef.current > 450) {
        lastJumpAtRef.current = nowMs;
        sendVideoCmd('seek', startSec);
      }
      return;
    }

    // 2. Auto-Pause mode (End or Start of subtitle cue)
    if (cfg.autoPauseMode === 'end' && activePrimaryCues.length > 0) {
      const curCue = activePrimaryCues[activePrimaryCues.length - 1];
      const cueEndMs = curCue.endMs + offsetMs;
      if (
        autoPausedCueIdRef.current !== curCue.id &&
        currentTimeMs >= cueEndMs - 110 &&
        currentTimeMs <= cueEndMs + 260
      ) {
        autoPausedCueIdRef.current = curCue.id;
        sendVideoCmd('pause');
        return;
      }
    } else if (cfg.autoPauseMode === 'start' && activePrimaryCues.length > 0) {
      const curCue = activePrimaryCues[0];
      if (autoPausedCueIdRef.current !== curCue.id) {
        autoPausedCueIdRef.current = curCue.id;
        sendVideoCmd('pause');
        return;
      }
    }

    // 3. Condensed Playback Mode (auto-skip silent gaps > minGapMs)
    if (cfg.condensedMode && nowMs - lastJumpAtRef.current > 750) {
      const jumpTargetMs = findNextCondensedJump(
        visibleCues,
        currentTimeMs,
        offsetMs,
        cfg.condensedMinGapMs,
        280
      );
      if (jumpTargetMs !== null) {
        lastJumpAtRef.current = nowMs;
        sendVideoCmd('seek', jumpTargetMs / 1000);
      }
    }
  }, [
    active,
    videoState.hasVideo,
    videoState.paused,
    videoState.currentTime,
    currentTimeMs,
    visibleCues,
    activePrimaryCues,
    offsetMs,
    loopCue,
    cfg.autoPauseMode,
    cfg.condensedMode,
    cfg.condensedMinGapMs,
    sendVideoCmd,
  ]);

  // Fetch Kuromoji Furigana on-demand for active overlay cues with smooth FIFO cache eviction
  useEffect(() => {
    if (!cfg.showFurigana || !activePrimaryKey) return;
    for (const cue of activePrimaryCues) {
      const text = cue.text;
      if (!text || furiganaMap[text] || furiganaPendingRef.current.has(text)) continue;
      if (!/[\u4e00-\u9fff]/.test(text)) continue;
      furiganaPendingRef.current.add(text);
      window.desktopApi
        .buildSentenceFurigana(text)
        .then((res) => {
          if (res?.rubyHtml) {
            setFuriganaMap((prev) => {
              const keys = Object.keys(prev);
              if (keys.length >= 300) {
                const trimmed: Record<string, string> = {};
                for (let i = keys.length - 240; i < keys.length; i++) {
                  trimmed[keys[i]] = prev[keys[i]];
                }
                trimmed[text] = res.rubyHtml;
                return trimmed;
              }
              return { ...prev, [text]: res.rubyHtml };
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          furiganaPendingRef.current.delete(text);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePrimaryKey, cfg.showFurigana]);

  // Scroll Script drawer cleanly to a specific cue index
  const scrollToCueIndex = useCallback((idx: number) => {
    if (idx < 0) return;
    const container = scriptListRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-cue-idx="${idx}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (!autoScrollScript || drawerTab !== 'script' || activeCueIdx < 0) return;
    scrollToCueIndex(activeCueIdx);
  }, [activeCueIdx, autoScrollScript, drawerTab, scrollToCueIndex]);

  // Analyze focused subtitle cue when Grammar or Vocab tab is open
  const analyzedCueTexts = useMemo(() => {
    if (!focusedCue) return [];
    const idx = focusedCueIndex;
    const start = Math.max(0, idx - 1);
    const end = Math.min(visibleCues.length - 1, idx + 1);
    return visibleCues.slice(start, end + 1).map((c) => c.text);
  }, [focusedCue, focusedCueIndex, visibleCues]);

  useEffect(() => {
    if (drawerTab !== 'grammar' && drawerTab !== 'vocab') return;
    if (!focusedCue || (!dictReady && !vocabReady)) return;
    let cancelled = false;
    setAnalyzing(true);

    const payload = [{ index: 0, text: focusedCue.text, pageStart: 0 }];
    Promise.all([
      dictReady ? window.desktopApi.analyzePage(payload) : Promise.resolve(null),
      vocabReady ? window.desktopApi.analyzePageVocab(payload) : Promise.resolve(null),
    ])
      .then(([gRes, vRes]) => {
        if (cancelled) return;
        if (gRes) setAnalysis(gRes);
        if (vRes) setVocabAnalysis(vRes);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setAnalyzing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [drawerTab, focusedCue, dictReady, vocabReady]);

  // Subtitle jump helpers
  const jumpToCue = useCallback(
    (idx: number) => {
      if (idx < 0 || idx >= visibleCues.length) return;
      const cue = visibleCues[idx];
      const targetSec = Math.max(0, (cue.startMs + offsetMs) / 1000);
      autoPausedCueIdRef.current = null;
      setSelectedCueIndex(idx);
      sendVideoCmd('seek', targetSec);
    },
    [visibleCues, offsetMs, sendVideoCmd]
  );

  const jumpPrevCue = useCallback(() => {
    const target =
      activeCueIdx > 0
        ? activeCueIdx - 1
        : primaryLookup.prevIndex >= 0
          ? primaryLookup.prevIndex
          : 0;
    jumpToCue(target);
  }, [activeCueIdx, primaryLookup.prevIndex, jumpToCue]);

  const jumpNextCue = useCallback(() => {
    const target =
      activeCueIdx >= 0
        ? Math.min(visibleCues.length - 1, activeCueIdx + 1)
        : primaryLookup.nextIndex >= 0
          ? primaryLookup.nextIndex
          : 0;
    jumpToCue(target);
  }, [activeCueIdx, primaryLookup.nextIndex, visibleCues.length, jumpToCue]);

  const toggleLoopCurrentCue = useCallback(() => {
    if (loopCueId !== null) {
      setLoopCueId(null);
      showToast(isVi ? 'Đã tắt lặp câu' : 'Cue loop off');
      return;
    }
    if (!focusedCue) return;
    setLoopCueId(focusedCue.id);
    const startSec = Math.max(0, (focusedCue.startMs + offsetMs) / 1000);
    sendVideoCmd('seek', startSec);
    sendVideoCmd('play');
    showToast(isVi ? '🔁 Đang lặp câu phụ đề hiện tại' : '🔁 Looping current subtitle');
  }, [loopCueId, focusedCue, offsetMs, sendVideoCmd, showToast, isVi]);

  // Capture clean video screenshot (cropped strictly to the video player box!)
  const captureCurrentVideoScreenshot = useCallback(async (): Promise<string | null> => {
    if (sourceMode === 'local') {
      const el = localVideoRef.current;
      if (!el || el.videoWidth === 0 || el.videoHeight === 0) return null;
      try {
        const scale = Math.min(1, 1280 / el.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(el.videoWidth * scale);
        canvas.height = Math.round(el.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.85);
      } catch {
        return null;
      }
    }

    const pRect = videoStateRef.current.playerRect;
    const useCrop =
      !cinemaMode && pRect && pRect.visible && pRect.width >= 200 && pRect.height >= 120
        ? { x: pRect.x, y: pRect.y, width: pRect.width, height: pRect.height }
        : undefined;
    return window.desktopApi.asbCaptureVideoFrame(useCrop);
  }, [sourceMode, cinemaMode]);

  // Slice audio from Ring Buffer (or FFmpeg for Local files if installed)
  const sliceDialogueAudio = useCallback(
    async (
      startSec: number,
      endSec: number,
      padBeforeMs: number,
      padAfterMs: number
    ): Promise<{ base64: string; ext: 'wav' | 'mp3'; durationSec?: number } | null> => {
      if (sourceMode === 'local' && localMedia && ffmpegInfo.found) {
        try {
          const clipStart = Math.max(0, startSec - padBeforeMs / 1000);
          const clipEnd = endSec + padAfterMs / 1000;
          const res = await window.desktopApi.asbClipLocalAudioFfmpeg({
            token: localMedia.token,
            startSec: clipStart,
            endSec: clipEnd,
          });
          return {
            base64: res.base64,
            ext: res.ext,
            durationSec: Number((clipEnd - clipStart).toFixed(2)),
          };
        } catch {
          // fallback to ring buffer
        }
      }

      const sliced = audioRingRef.current.sliceVideoRange(
        startSec,
        endSec,
        padBeforeMs,
        padAfterMs
      );
      if (sliced.available && sliced.wavBase64) {
        return {
          base64: sliced.wavBase64,
          ext: 'wav',
          durationSec: sliced.durationSec,
        };
      }
      return null;
    },
    [sourceMode, localMedia, ffmpegInfo.found]
  );

  // Seek & Record on-demand if a cue isn't in the last 35s ring buffer
  const seekAndRecordAudio = useCallback(
    async (
      startSec: number,
      endSec: number,
      padBeforeMs: number,
      padAfterMs: number
    ): Promise<{ base64: string; ext: 'wav' | 'mp3'; durationSec?: number } | null> => {
      if (!audioRingRef.current.isActive()) {
        const started = await startAudioRingBuffer();
        if (!started) return null;
      }

      const prevTime = videoStateRef.current.currentTime;
      const wasPaused = videoStateRef.current.paused;
      const recStart = Math.max(0, startSec - padBeforeMs / 1000);
      const recEnd = Math.min(recStart + 18, endSec + padAfterMs / 1000);
      const waitMs = Math.max(600, Math.min(18500, Math.round((recEnd - recStart) * 1000) + 420));

      sendVideoCmd('seek', recStart);
      sendVideoCmd('play');

      await new Promise<void>((resolve) => {
        const startedAt = Date.now();
        const check = window.setInterval(() => {
          const elapsed = Date.now() - startedAt;
          if (videoStateRef.current.currentTime >= recEnd + 0.08 || elapsed >= waitMs) {
            window.clearInterval(check);
            resolve();
          }
        }, 90);
      });

      if (wasPaused) {
        sendVideoCmd('pause');
      }
      sendVideoCmd('seek', prevTime);

      const sliced = audioRingRef.current.sliceVideoRange(
        startSec,
        endSec,
        padBeforeMs,
        padAfterMs
      );
      if (sliced.available && sliced.wavBase64) {
        return {
          base64: sliced.wavBase64,
          ext: 'wav',
          durationSec: sliced.durationSec,
        };
      }
      return null;
    },
    [startAudioRingBuffer, sendVideoCmd]
  );

  // Open Anki Video Mine Modal
  const openMineModal = useCallback(
    async (opts?: {
      cueIndex?: number;
      match?: HoverLookupMatch;
      sentenceOverride?: string;
    }) => {
      const idx = opts?.cueIndex ?? focusedCueIndex;
      const cue = idx >= 0 && idx < visibleCues.length ? visibleCues[idx] : null;
      const sentenceJp = opts?.sentenceOverride || cue?.text || '';
      const startSec = cue
        ? Math.max(0, (cue.startMs + offsetMs) / 1000)
        : Math.max(0, videoStateRef.current.currentTime - 2.5);
      const endSec = cue
        ? Math.max(startSec + 0.4, (cue.endMs + offsetMs) / 1000)
        : videoStateRef.current.currentTime + 0.5;

      sendVideoCmd('pause');

      const [shot, clip] = await Promise.all([
        captureCurrentVideoScreenshot(),
        sliceDialogueAudio(startSec, endSec, cfg.audioPadBeforeMs, cfg.audioPadAfterMs),
      ]);

      const sourceTitle =
        sourceMode === 'local'
          ? localMedia?.fileName || (isVi ? 'Video máy tính' : 'Local Video')
          : pageTitle || primaryTrack?.fileName || 'Anime';

      const m = opts?.match;
      const matchGlosses = m ? m.senses.flatMap((s) => s.glosses || []).slice(0, 4).join('; ') : '';
      setMineModalSeed({
        cueStartIndex: idx >= 0 ? idx : 0,
        cueEndIndex: idx >= 0 ? idx : 0,
        sentenceJp,
        startVideoSec: startSec,
        endVideoSec: endSec,
        expression: m ? m.headword || m.reading : '',
        reading: m?.reading || '',
        meaning: matchGlosses,
        jlpt: m?.jlpt || 'other',
        pitch: m?.pitch || [],
        extraExamples: m?.examples?.slice(0, 2) || [],
        screenshotBase64: shot,
        clipAudioBase64: clip?.base64 || null,
        clipAudioExt: clip?.ext || 'wav',
        clipDurationSec: clip?.durationSec,
        sourceTitle,
      });
    },
    [
      focusedCueIndex,
      visibleCues,
      offsetMs,
      sendVideoCmd,
      captureCurrentVideoScreenshot,
      sliceDialogueAudio,
      cfg.audioPadBeforeMs,
      cfg.audioPadAfterMs,
      sourceMode,
      localMedia,
      pageTitle,
      primaryTrack,
      isVi,
    ]
  );

  const openMineModalRef = useRef(openMineModal);
  openMineModalRef.current = openMineModal;

  // Word Lookup on Subtitle Overlay or Side Script
  const triggerSubtitleLookup = useCallback(
    async (
      clientX: number,
      clientY: number,
      containerEl: HTMLElement,
      contextSentence: string,
      cueIndex: number
    ) => {
      const scan = scanTextAtPoint(clientX, clientY, containerEl);
      if (!scan || !scan.textSlice) return;
      if (scan.textSlice === lastScannedSliceRef.current && hoverPopupRef.current) return;
      lastScannedSliceRef.current = scan.textSlice;

      try {
        const res = await window.desktopApi.hoverLookup(scan.textSlice, contextSentence);
        if (!res || res.matches.length === 0) return;

        if (cfg.autoPauseOnLookup && !videoStateRef.current.paused && !hoverPopupRef.current) {
          wasPlayingBeforePopupRef.current = true;
          sendVideoCmd('pause');
        }

        const matchedLen = res.matchLength || res.matches[0]?.matchLength || 1;
        selectScannedRange(scan.positions, matchedLen);
        setHoverPopup({
          result: res,
          anchorRect: scan.anchorRect,
          contextSentence,
          cueIndex,
        });
      } catch {
        // ignore
      }
    },
    [cfg.autoPauseOnLookup, sendVideoCmd]
  );

  const handleCloseHoverPopup = useCallback(() => {
    setHoverPopup(null);
    lastScannedSliceRef.current = '';
    if (wasPlayingBeforePopupRef.current && !mineModalSeed) {
      wasPlayingBeforePopupRef.current = false;
      sendVideoCmd('play');
    }
  }, [mineModalSeed, sendVideoCmd]);

  const handleSubTextClick = useCallback(
    (e: React.MouseEvent<HTMLElement>, text: string, cueIndex: number) => {
      if (cfg.lookupMode === 'shift-click' && !e.shiftKey) return;
      if (cfg.lookupMode === 'shift-hover' && !e.shiftKey) return;
      e.stopPropagation();
      triggerSubtitleLookup(e.clientX, e.clientY, e.currentTarget, text, cueIndex);
    },
    [cfg.lookupMode, triggerSubtitleLookup]
  );

  const handleSubTextMouseMove = useCallback(
    (e: React.MouseEvent<HTMLElement>, text: string, cueIndex: number) => {
      if (cfg.lookupMode !== 'shift-hover' || !e.shiftKey) return;
      triggerSubtitleLookup(e.clientX, e.clientY, e.currentTarget, text, cueIndex);
    },
    [cfg.lookupMode, triggerSubtitleLookup]
  );

  // Load parsed subtitle track into primary or secondary slot & record current episode route
  const applySubtitleTrack = useCallback(
    (track: ParsedSubtitleTrack, slot: 'primary' | 'secondary') => {
      if (sourceMode === 'web') {
        const curUrl = webviewRef.current?.getURL?.() || urlBarInput;
        loadedSubRouteRef.current = getEpisodeRouteKey(curUrl);
        suppressAutoClearUntilRef.current = Date.now() + 1500;
      }
      setUndoClearedSubs(null);
      if (slot === 'primary') {
        setPrimaryTrack(track);
        setOffsetMs(0);
        setLoopCueId(null);
        setSelectedCueIndex(0);
        showToast(
          isVi
            ? `✓ Đã nạp ${track.cues.length} dòng phụ đề (${track.fileName})`
            : `✓ Loaded ${track.cues.length} cues (${track.fileName})`
        );
      } else {
        setSecondaryTrack(track);
        setShowSecondarySub(true);
        showToast(
          isVi
            ? `✓ Đã nạp phụ đề phụ (${track.fileName})`
            : `✓ Loaded secondary subtitles (${track.fileName})`
        );
      }
    },
    [sourceMode, urlBarInput, showToast, isVi]
  );

  const handleSubtitleLoadResult = useCallback(
    (res: KitsunekkoDownloadResult | null, slot: 'primary' | 'secondary') => {
      if (!res) return;
      if (res.kind === 'track') {
        applySubtitleTrack(res.track, slot);
      } else if (res.kind === 'zip') {
        setLocalZipPicker({
          zipCacheKey: res.zipCacheKey,
          fileName: res.fileName,
          entries: res.entries,
          slot,
        });
      }
    },
    [applySubtitleTrack]
  );

  const handleOpenSubtitleDialog = async (slot: 'primary' | 'secondary' = 'primary') => {
    try {
      const res = await window.desktopApi.asbOpenSubtitleDialog();
      handleSubtitleLoadResult(res, slot);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenLocalMediaDialog = async () => {
    try {
      const reg = await window.desktopApi.asbOpenLocalMediaDialog();
      if (!reg) return;
      setSourceMode('local');
      setLocalMedia(reg);
      setPageTitle(reg.fileName);
      showToast(
        isVi
          ? `✓ Đã mở ${reg.fileName}`
          : `✓ Opened ${reg.fileName}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  // Drag & Drop handler
  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;

    for (const file of files) {
      const ext = getExtLower(file.name);
      if (VIDEO_EXTS.has(ext)) {
        const fsPath = window.desktopApi.getPathForFile?.(file);
        if (fsPath) {
          try {
            const reg = await window.desktopApi.asbRegisterLocalMediaPath(fsPath);
            setSourceMode('local');
            setLocalMedia(reg);
            setPageTitle(reg.fileName);
            showToast(isVi ? `✓ Đã mở video: ${reg.fileName}` : `✓ Opened video: ${reg.fileName}`);
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err));
          }
        }
      } else if (SUB_EXTS.has(ext)) {
        try {
          const buf = await file.arrayBuffer();
          const res = await window.desktopApi.asbParseSubtitleBuffer(file.name, buf);
          handleSubtitleLoadResult(res, primaryTrack && e.shiftKey ? 'secondary' : 'primary');
        } catch (err) {
          showToast(err instanceof Error ? err.message : String(err));
        }
      }
    }
  };

  // Keyboard shortcuts (ONLY active when Anime Studio is visible — never collides with Library/Reader!)
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (hoverPopup) {
          handleCloseHoverPopup();
          return;
        }
        if (kitsuOpen) {
          setKitsuOpen(false);
          return;
        }
        if (mineModalSeed) {
          setMineModalSeed(null);
          return;
        }
        if (cinemaMode) {
          toggleCinemaMode(false);
          return;
        }
        window.desktopApi.exitNativeFullscreen().catch(() => {});
        return;
      }

      if (kitsuOpen || mineModalSeed) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.ctrlKey && e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        setOffsetMs((v) => v - 100);
        return;
      }
      if (e.ctrlKey && e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        setOffsetMs((v) => v + 100);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      switch (e.key.toLowerCase()) {
        case ' ':
          e.preventDefault();
          sendVideoCmd('togglePlay');
          break;
        case 'a':
          e.preventDefault();
          jumpPrevCue();
          break;
        case 'd':
          e.preventDefault();
          jumpNextCue();
          break;
        case 'r':
          e.preventDefault();
          toggleLoopCurrentCue();
          break;
        case 's':
          e.preventDefault();
          setBlurPrimarySub((b) => !b);
          break;
        case 'e':
          e.preventDefault();
          setShowSecondarySub((s) => !s);
          break;
        case 'm':
          e.preventDefault();
          openMineModal();
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    active,
    kitsuOpen,
    mineModalSeed,
    cinemaMode,
    toggleCinemaMode,
    sendVideoCmd,
    jumpPrevCue,
    jumpNextCue,
    toggleLoopCurrentCue,
    openMineModal,
    hoverPopup,
    handleCloseHoverPopup,
  ]);

  // Resizable right drawer
  const startDrawerResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setDrawerResizing(true);
    const startX = e.clientX;
    const startW = drawerWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(300, Math.min(640, startW + (startX - ev.clientX)));
      setDrawerWidth(next);
    };
    const onUp = () => {
      setDrawerResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const filteredScriptItems = useMemo(() => {
    const q = scriptSearch.trim().toLowerCase();
    return visibleCues
      .map((cue, index) => ({ cue, index }))
      .filter(({ cue }) => !q || cue.text.toLowerCase().includes(q));
  }, [visibleCues, scriptSearch]);

  const handleNavigateWeb = (targetUrl: string) => {
    const clean = normalizeUrlInput(targetUrl);
    handleWebRouteChanged(clean, true);
    setWebviewUrl(clean);
    if (webviewRef.current && webviewReady) {
      try {
        Promise.resolve(webviewRef.current.loadURL(clean)).catch(() => {});
      } catch {
        // ignore
      }
    }
  };

  const handleMineGrammarFromSidebar = (
    gp: {
      key: string;
      headword: string;
      reading: string;
      jlpt: JlptLevel;
      meaning: string;
      sentenceJp?: string;
    },
    target?: 'local' | 'anki' | 'both'
  ) => {
    onMineCard({
      kind: 'grammar',
      sourceKey: `grammar:${gp.key}`,
      expression: gp.headword,
      reading: gp.reading,
      jlpt: gp.jlpt,
      meaning: gp.meaning,
      sentenceJp: gp.sentenceJp || focusedCue?.text || '',
      bookTitle: pageTitle || primaryTrack?.fileName || 'Anime',
      target,
    });
  };

  const handleMineVocabFromSidebar = (
    entry: VocabEntryResult,
    target?: 'local' | 'anki' | 'both'
  ) => {
    const glosses = entry.senses.flatMap((s) => s.glosses || []).slice(0, 4).join('; ');
    onMineCard({
      kind: 'vocab',
      sourceKey: `vocab:${entry.id}`,
      expression: entry.headword || entry.reading,
      reading: entry.reading,
      jlpt: entry.jlpt,
      pitch: entry.pitch,
      meaning: glosses,
      sentenceJp: focusedCue?.text || entry.occurrences[0]?.sentenceText || '',
      extraExamples: entry.examples.slice(0, 2),
      bookTitle: pageTitle || primaryTrack?.fileName || 'Anime',
      target,
    });
  };

  const cycleAutoPauseMode = () => {
    const order: Array<'off' | 'end' | 'start'> = ['off', 'end', 'start'];
    const next = order[(order.indexOf(cfg.autoPauseMode) + 1) % order.length];
    autoPausedCueIdRef.current = null;
    patchCfg({ autoPauseMode: next });
    showToast(
      next === 'off'
        ? isVi
          ? 'Tự dừng câu: Tắt'
          : 'Auto-Pause: Off'
        : next === 'end'
          ? isVi
            ? '⏸ Tự dừng: Cuối mỗi câu phụ đề'
            : '⏸ Auto-Pause: End of each line'
          : isVi
            ? '⏸ Tự dừng: Đầu mỗi câu phụ đề'
            : '⏸ Auto-Pause: Start of each line'
    );
  };

  const handleSyncToCurrentCue = useCallback(
    (cueIdx: number) => {
      if (cueIdx < 0 || cueIdx >= visibleCues.length) return;
      const cue = visibleCues[cueIdx];
      const liveMs = Math.round(videoStateRef.current.currentTime * 1000);
      const nextOffset = computeOffsetForCue(cue.startMs, liveMs);
      setOffsetMs(nextOffset);
      showToast(
        isVi
          ? `🎯 Đã khớp phụ đề theo câu #${cueIdx + 1} (Lệch: ${nextOffset >= 0 ? '+' : ''}${(nextOffset / 1000).toFixed(2)}s)`
          : `🎯 Synced subtitles to cue #${cueIdx + 1} (Offset: ${nextOffset >= 0 ? '+' : ''}${(nextOffset / 1000).toFixed(2)}s)`
      );
    },
    [visibleCues, showToast, isVi]
  );

  const handleSelectCueAt = useCallback((idx: number) => {
    setSelectedCueIndex(idx);
  }, []);

  const handleToggleLoopCueAt = useCallback(
    (cueId: number, idx: number) => {
      if (loopCueIdRef.current === cueId) {
        setLoopCueId(null);
      } else {
        setLoopCueId(cueId);
        jumpToCue(idx);
        sendVideoCmd('play');
      }
    },
    [jumpToCue, sendVideoCmd]
  );

  const handleAnalyzeCueAt = useCallback((idx: number) => {
    setSelectedCueIndex(idx);
    setDrawerTab('grammar');
  }, []);

  const handleMineCueAt = useCallback((idx: number) => {
    openMineModalRef.current({ cueIndex: idx });
  }, []);

  const handleToggleAutoScroll = () => {
    const next = !autoScrollScript;
    setAutoScrollScript(next);
    if (next) {
      const targetIdx = activeCueIdx >= 0 ? activeCueIdx : focusedCueIndex;
      if (targetIdx >= 0) scrollToCueIndex(targetIdx);
      showToast(isVi ? '↕ Đã bật tự cuộn theo câu đang phát' : '↕ Auto-scroll enabled');
    } else {
      showToast(isVi ? 'Đã tắt tự cuộn danh sách' : 'Auto-scroll paused');
    }
  };

  const handleSafeBack = () => {
    sendVideoCmd('pause');
    flushPersistedSession();
    toggleCinemaMode(false);
    window.desktopApi.exitNativeFullscreen().catch(() => {});
    onBack();
  };

  return (
    <div
      className={`asb-studio-shell ${dragActive ? 'drag-active' : ''} ${cinemaMode ? 'is-cinema' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={handleDropFiles}
    >
      {/* ==================== CLEAN SIMPLIFIED TOPBAR (Hidden in Cinema Mode) ==================== */}
      {!cinemaMode && (
        <header className="asb-topbar">
          <div className="asb-topbar-left">
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleSafeBack}>
              <ArrowLeft size={16} />
              <span>{isVi ? 'Thư viện' : 'Library'}</span>
            </button>

            <div className="asb-mode-segmented">
              <button
                type="button"
                className={sourceMode === 'web' ? 'active' : ''}
                onClick={() => setSourceMode('web')}
              >
                <Globe size={14} />
                <span>{isVi ? 'Xem Web' : 'Web'}</span>
              </button>
              <button
                type="button"
                className={sourceMode === 'local' ? 'active' : ''}
                onClick={() => setSourceMode('local')}
              >
                <Film size={14} />
                <span>{isVi ? 'Tệp máy' : 'Local'}</span>
              </button>
            </div>
          </div>

          {/* Center: Clean URL Bar OR Local Media Bar */}
          <div className="asb-topbar-center">
            {sourceMode === 'web' ? (
              <div className="asb-url-bar-group">
                <button
                  type="button"
                  className="icon-btn"
                  title={isVi ? 'Quay lại trang trước' : 'Back'}
                  onClick={() => {
                    try {
                      if (webviewRef.current?.canGoBack()) webviewRef.current.goBack();
                    } catch {
                      // ignore
                    }
                  }}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title={isVi ? 'Trang tiếp theo' : 'Forward'}
                  onClick={() => {
                    try {
                      if (webviewRef.current?.canGoForward()) webviewRef.current.goForward();
                    } catch {
                      // ignore
                    }
                  }}
                >
                  <ChevronRight size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title={isVi ? 'Tải lại trang' : 'Reload'}
                  onClick={() => {
                    try {
                      webviewRef.current?.reload();
                    } catch {
                      // ignore
                    }
                  }}
                >
                  <RefreshCw size={14} />
                </button>

                <form
                  className="asb-url-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleNavigateWeb(urlBarInput);
                  }}
                >
                  <input
                    value={urlBarInput}
                    onChange={(e) => setUrlBarInput(e.target.value)}
                    placeholder="https://anikototv.bz/"
                  />
                </form>

                <button
                  type="button"
                  className="btn btn-subtle btn-xs asb-home-chip"
                  onClick={() => handleNavigateWeb(cfg.homeUrl || 'https://anikototv.bz/')}
                  title={isVi ? 'Về trang chủ AnikotoTV' : 'Go to AnikotoTV home'}
                >
                  <Home size={13} />
                  <span>AnikotoTV</span>
                </button>
              </div>
            ) : (
              <div className="asb-local-bar">
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={handleOpenLocalMediaDialog}
                >
                  <FolderOpen size={14} />
                  <span>{isVi ? 'Chọn Video / Audio' : 'Open Media'}</span>
                </button>
                <span className="asb-local-filename" title={localMedia?.filePath || ''}>
                  {localMedia
                    ? localMedia.fileName
                    : isVi
                      ? 'Kéo thả file .mp4 / .mkv / .webm / .mp3 + phụ đề vào đây'
                      : 'Drag & drop .mp4 / .mkv / .webm / .mp3 + subtitles here'}
                </span>
                {localMedia && localMedia.nearbySubtitles.length > 0 && !primaryTrack && (
                  <button
                    type="button"
                    className="btn btn-subtle btn-xs"
                    onClick={async () => {
                      const first = localMedia.nearbySubtitles[0];
                      const res = await window.desktopApi.asbLoadSubtitlePath(first.filePath);
                      handleSubtitleLoadResult(res, 'primary');
                    }}
                  >
                    <Subtitles size={13} />
                    <span>
                      {isVi
                        ? `Nạp ${localMedia.nearbySubtitles[0].fileName}`
                        : `Load ${localMedia.nearbySubtitles[0].fileName}`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right Actions: Kitsunekko + Local Sub + Settings + Drawer */}
          <div className="asb-topbar-right">
            <button
              type="button"
              className="btn btn-secondary btn-xs asb-kitsu-btn"
              onClick={() => {
                setKitsuSlot('primary');
                setKitsuOpen(true);
              }}
              title={
                isVi
                  ? 'Tìm & tải phụ đề Nhật 1-chạm từ Kitsunekko.net'
                  : 'Browse & load Japanese subtitles from Kitsunekko.net'
              }
            >
              <Subtitles size={14} />
              <span>Kitsunekko</span>
            </button>

            <button
              type="button"
              className="btn btn-subtle btn-xs"
              onClick={() => handleOpenSubtitleDialog('primary')}
              title={
                isVi
                  ? 'Mở file phụ đề từ máy (.srt, .ass, .vtt, .zip)'
                  : 'Open subtitle file (.srt, .ass, .vtt, .zip)'
              }
            >
              <Upload size={13} />
              <span>{isVi ? 'Mở phụ đề' : 'Open Sub'}</span>
            </button>

            <div className="asb-popover-anchor">
              <button
                type="button"
                className={`icon-btn ${settingsPopoverOpen ? 'active' : ''}`}
                onClick={() => setSettingsPopoverOpen((v) => !v)}
                title={isVi ? 'Cài đặt phụ đề & trình phát' : 'Subtitle & player settings'}
              >
                <Settings2 size={16} />
              </button>

              {settingsPopoverOpen && (
                <div className="asb-settings-popover">
                  <div className="asb-pop-head">
                    <strong>{isVi ? 'Cài đặt xem Anime' : 'Anime Player Settings'}</strong>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setSettingsPopoverOpen(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <label className="asb-pop-range">
                    <span>
                      {isVi ? 'Cỡ chữ phụ đề:' : 'Subtitle size:'} <b>{cfg.subFontSize}px</b>
                    </span>
                    <input
                      type="range"
                      min={16}
                      max={48}
                      value={cfg.subFontSize}
                      onChange={(e) => patchCfg({ subFontSize: Number(e.target.value) })}
                    />
                  </label>

                  <label className="asb-pop-range">
                    <span>
                      {isVi ? 'Độ đậm nền phụ đề:' : 'Subtitle backdrop:'}{' '}
                      <b>{Math.round(cfg.subBgOpacity * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={95}
                      value={Math.round(cfg.subBgOpacity * 100)}
                      onChange={(e) => patchCfg({ subBgOpacity: Number(e.target.value) / 100 })}
                    />
                  </label>

                  <label className="asb-pop-range">
                    <span>
                      {isVi ? 'Độ cao so với đáy video:' : 'Height inside video:'}{' '}
                      <b>{cfg.subBottomPct}%</b>
                    </span>
                    <input
                      type="range"
                      min={6}
                      max={38}
                      value={cfg.subBottomPct}
                      onChange={(e) => patchCfg({ subBottomPct: Number(e.target.value) })}
                    />
                  </label>

                  <label className="asb-pop-check">
                    <input
                      type="checkbox"
                      checked={cfg.showFurigana}
                      onChange={(e) => patchCfg({ showFurigana: e.target.checked })}
                    />
                    <span>{isVi ? 'Hiện phiên âm Furigana' : 'Show Kuromoji Furigana'}</span>
                  </label>

                  <label className="asb-pop-check">
                    <input
                      type="checkbox"
                      checked={cfg.autoPauseOnLookup}
                      onChange={(e) => patchCfg({ autoPauseOnLookup: e.target.checked })}
                    />
                    <span>{isVi ? 'Tự dừng video khi tra từ' : 'Auto-pause video on lookup'}</span>
                  </label>

                  <label className="asb-pop-check">
                    <input
                      type="checkbox"
                      checked={cfg.hideNonDialogueStyles}
                      onChange={(e) => patchCfg({ hideNonDialogueStyles: e.target.checked })}
                    />
                    <span>
                      {isVi ? 'Ẩn dòng bảng hiệu / OP / ED (.ass)' : 'Hide Sign / OP / ED (.ass)'}
                    </span>
                  </label>

                  {sourceMode === 'web' && (
                    <label className="asb-pop-check">
                      <input
                        type="checkbox"
                        checked={cfg.adPopupGuard}
                        onChange={(e) => {
                          const next = e.target.checked;
                          patchCfg({ adPopupGuard: next });
                          window.desktopApi.asbSetAdPopupGuard(next).catch(() => {});
                        }}
                      />
                      <span>
                        {isVi
                          ? `Chặn tab quảng cáo${blockedPopups > 0 ? ` (đã chặn ${blockedPopups})` : ''}`
                          : `Block ad popups${blockedPopups > 0 ? ` (${blockedPopups} blocked)` : ''}`}
                      </span>
                    </label>
                  )}

                  <label className="asb-pop-check">
                    <input
                      type="checkbox"
                      checked={audioBufferActive}
                      onChange={(e) => {
                        if (e.target.checked) startAudioRingBuffer();
                        else stopAudioRingBuffer();
                      }}
                    />
                    <span>
                      {isVi
                        ? 'Tự thu âm thanh 35s cắt giọng gốc'
                        : 'Auto 35s audio buffer for clip mining'}
                    </span>
                  </label>

                  <div className="asb-pop-row">
                    <span>{isVi ? 'Cách tra từ:' : 'Lookup trigger:'}</span>
                    <select
                      value={cfg.lookupMode}
                      onChange={(e) =>
                        patchCfg({
                          lookupMode: e.target.value as 'click' | 'shift-click' | 'shift-hover',
                        })
                      }
                    >
                      <option value="click">{isVi ? 'Bấm trực tiếp' : 'Single Click'}</option>
                      <option value="shift-click">Shift + Click</option>
                      <option value="shift-hover">Shift + Hover</option>
                    </select>
                  </div>

                  <div className="asb-pop-row">
                    <span>{isVi ? 'Audio câu Anki:' : 'Anki sentence audio:'}</span>
                    <select
                      value={cfg.defaultSentenceAudioSource}
                      onChange={(e) =>
                        patchCfg({
                          defaultSentenceAudioSource: e.target.value as 'clip' | 'tts',
                        })
                      }
                    >
                      <option value="clip">
                        {isVi ? 'Giọng anime gốc' : 'Original Video Clip'}
                      </option>
                      <option value="tts">{isVi ? 'Giọng đọc TTS' : 'TTS Voice'}</option>
                    </select>
                  </div>

                  {sourceMode === 'local' && (
                    <div className="asb-pop-ffmpeg">
                      <span>
                        FFmpeg:{' '}
                        {ffmpegInfo.found ? (
                          <b className="ok">✓ {isVi ? 'Sẵn sàng' : 'Ready'}</b>
                        ) : (
                          <span>{isVi ? 'Tùy chọn' : 'Optional'}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        className="btn btn-subtle btn-xs"
                        onClick={async () => {
                          const det = await window.desktopApi.asbPickFfmpegPath();
                          if (det) setFfmpegInfo(det);
                        }}
                      >
                        {isVi ? 'Chọn ffmpeg.exe' : 'Browse'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setDrawerOpen((o) => !o)}
              title={isVi ? 'Ẩn/hiện khung phụ đề & phân tích' : 'Toggle script & analysis drawer'}
            >
              {drawerOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </button>
          </div>
        </header>
      )}

      {/* ==================== MAIN SPLIT WORKSPACE ==================== */}
      <div className="asb-workspace">
        {/* Left: Video Stage + Locked Subtitle Overlay + Clean Immersion Strip */}
        <section className="asb-player-column">
          <div ref={stageRef} className="asb-video-stage">
            {sourceMode === 'web' ? (
              React.createElement('webview', {
                ref: webviewRef,
                src: webviewUrl,
                partition: 'persist:anime-player',
                className: 'asb-webview',
                webpreferences: 'contextIsolation=yes,nodeIntegration=no,nodeIntegrationInSubFrames=yes',
              })
            ) : localMedia ? (
              <video
                ref={localVideoRef}
                className="asb-local-video"
                src={localMedia.streamUrl}
                controls
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setVideoState((prev) => ({
                    ...prev,
                    hasVideo: true,
                    duration: v.duration || 0,
                    currentTime: v.currentTime || 0,
                    paused: v.paused,
                    playbackRate: v.playbackRate || 1,
                    videoWidth: v.videoWidth,
                    videoHeight: v.videoHeight,
                    ts: Date.now(),
                  }));
                }}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  setVideoState((prev) => ({
                    ...prev,
                    hasVideo: true,
                    currentTime: v.currentTime || 0,
                    duration: v.duration || prev.duration,
                    paused: v.paused,
                    playbackRate: v.playbackRate || 1,
                    ts: Date.now(),
                  }));
                }}
                onPlay={(e) => {
                  const v = e.currentTarget;
                  setVideoState((prev) => ({
                    ...prev,
                    hasVideo: true,
                    paused: false,
                    currentTime: v.currentTime,
                    ts: Date.now(),
                  }));
                }}
                onPause={(e) => {
                  const v = e.currentTarget;
                  setVideoState((prev) => ({
                    ...prev,
                    hasVideo: true,
                    paused: true,
                    currentTime: v.currentTime,
                    ts: Date.now(),
                  }));
                }}
              />
            ) : (
              <div className="asb-local-empty">
                <Film size={44} />
                <h3>
                  {isVi ? 'Xem Video / Audio trên máy kèm phụ đề Nhật' : 'Local Video / Audio + Japanese Subtitles'}
                </h3>
                <p>
                  {isVi
                    ? 'Kéo thả file .mp4, .mkv, .webm, .mp3 cùng phụ đề .srt / .ass / .vtt / .zip vào đây — hoặc tải phụ đề trực tiếp từ Kitsunekko.'
                    : 'Drag & drop .mp4, .mkv, .webm, .mp3 with .srt / .ass / .vtt / .zip — or load subtitles from Kitsunekko.'}
                </p>
                <div className="asb-local-empty-btns">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleOpenLocalMediaDialog}
                  >
                    <FolderOpen size={16} />
                    <span>{isVi ? 'Chọn tệp Video / Audio' : 'Choose Video / Audio'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setKitsuSlot('primary');
                      setKitsuOpen(true);
                    }}
                  >
                    <Subtitles size={16} />
                    <span>{isVi ? 'Tìm phụ đề trên Kitsunekko' : 'Browse Kitsunekko'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Floating Cinema Mode Exit Bar (ALWAYS visible on hover / top-right — NEVER trapped!) */}
            {cinemaMode && (
              <div className="asb-cinema-exit-bar">
                <button
                  type="button"
                  className="asb-cinema-btn"
                  onClick={() => openMineModal()}
                  title={isVi ? 'Tạo thẻ Anki (Phím M)' : 'Mine Anki Card (M)'}
                >
                  <Camera size={13} />
                  <span>{isVi ? 'Tạo thẻ (M)' : 'Mine (M)'}</span>
                </button>
                <button
                  type="button"
                  className="asb-cinema-btn is-exit"
                  onClick={() => toggleCinemaMode(false)}
                  title={isVi ? 'Thoát chế độ phóng to (Esc)' : 'Exit Cinema Mode (Esc)'}
                >
                  <Minimize2 size={13} />
                  <span>{isVi ? 'Thoát phóng to (Esc)' : 'Exit Cinema (Esc)'}</span>
                </button>
              </div>
            )}

            {/* Video Hook Status Pill — ONLY shown when a real video is hooked (no stale timer on Google/home pages!) */}
            {sourceMode === 'web' && !cinemaMode && videoState.hasVideo && (
              <div className="asb-hook-pill connected">
                <span className="asb-hook-dot" />
                <span>
                  {formatTimestampDisplay(videoState.currentTime * 1000)}
                  {videoState.duration > 0
                    ? ` / ${formatTimestampDisplay(videoState.duration * 1000)}`
                    : ''}
                </span>
              </div>
            )}

            {/* ==================== INTERACTIVE SUBTITLE OVERLAY (Strictly Locked to Video Frame!) ==================== */}
            {overlayBox.visible &&
              (activePrimaryCues.length > 0 ||
                (showSecondarySub && secondaryLookup.activeCues.length > 0)) && (
                <div
                  className="asb-subtitle-overlay"
                  style={{
                    left: `${overlayBox.leftPx}px`,
                    width: `${overlayBox.widthPx}px`,
                    bottom: `${overlayBox.bottomPx}px`,
                  }}
                >
                  {activePrimaryCues.length > 0 && (
                    <div
                      className={`asb-sub-pill ${blurPrimarySub && !videoState.paused ? 'is-blurred' : ''}`}
                      style={{
                        fontSize: `${cfg.subFontSize}px`,
                        fontFamily: settings.fontFamily,
                        backgroundColor: `rgba(10, 12, 16, ${cfg.subBgOpacity})`,
                      }}
                    >
                      {activePrimaryCues.map((cue) => {
                        const rubyHtml = cfg.showFurigana ? furiganaMap[cue.text] : undefined;
                        return (
                          <div
                            key={cue.id}
                            className="asb-sub-line"
                            onClick={(e) => handleSubTextClick(e, cue.text, activeCueIdx)}
                            onMouseMove={(e) => handleSubTextMouseMove(e, cue.text, activeCueIdx)}
                          >
                            {rubyHtml ? (
                              <span dangerouslySetInnerHTML={{ __html: rubyHtml }} />
                            ) : (
                              cue.text
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {showSecondarySub && secondaryLookup.activeCues.length > 0 && (
                    <div
                      className="asb-sub-pill asb-sub-secondary"
                      style={{
                        fontSize: `${Math.max(14, Math.round(cfg.subFontSize * 0.64))}px`,
                        backgroundColor: `rgba(10, 12, 16, ${Math.min(0.85, cfg.subBgOpacity)})`,
                      }}
                    >
                      {secondaryLookup.activeCues.map((cue) => (
                        <div key={`sec-${cue.id}`}>{cue.text}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

            {/* Status toast (with optional Undo Keep button when auto-clearing old episode subs) */}
            {statusToast && (
              <div className="asb-stage-toast">
                <span>{statusToast}</span>
                {undoClearedSubs && (
                  <button
                    type="button"
                    className="asb-stage-toast-btn"
                    onClick={() => {
                      if (undoClearedSubs.primary) setPrimaryTrack(undoClearedSubs.primary);
                      if (undoClearedSubs.secondary) setSecondaryTrack(undoClearedSubs.secondary);
                      setOffsetMs(undoClearedSubs.offsetMs);
                      if (sourceMode === 'web') {
                        loadedSubRouteRef.current = getEpisodeRouteKey(urlBarInput);
                        suppressAutoClearUntilRef.current = Date.now() + 3500;
                      }
                      setUndoClearedSubs(null);
                      setStatusToast(null);
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>{isVi ? 'Giữ lại' : 'Keep'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* ==================== CLEAN IMMERSION CONTROL STRIP (Hidden in Cinema Mode) ==================== */}
          {!cinemaMode && (
            <div className="asb-control-strip">
              <div className="asb-ctrl-group">
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={jumpPrevCue}
                  disabled={visibleCues.length === 0}
                  title={isVi ? 'Câu phụ đề trước (Phím A)' : 'Previous subtitle (A)'}
                >
                  <ChevronLeft size={14} />
                  <span>A</span>
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={() => sendVideoCmd('togglePlay')}
                  title={isVi ? 'Phát / Tạm dừng (Space)' : 'Play / Pause (Space)'}
                >
                  {videoState.paused ? <Play size={14} /> : <Pause size={14} />}
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${loopCueId !== null ? 'btn-primary' : 'btn-subtle'}`}
                  onClick={toggleLoopCurrentCue}
                  disabled={visibleCues.length === 0}
                  title={isVi ? 'Lặp câu đang nghe (Phím R)' : 'Loop current line (R)'}
                >
                  <Repeat size={13} />
                  <span>R</span>
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  onClick={jumpNextCue}
                  disabled={visibleCues.length === 0}
                  title={isVi ? 'Câu phụ đề sau (Phím D)' : 'Next subtitle (D)'}
                >
                  <span>D</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              <div className="asb-ctrl-group">
                <button
                  type="button"
                  className={`btn btn-xs ${cfg.autoPauseMode !== 'off' ? 'btn-primary' : 'btn-subtle'}`}
                  onClick={cycleAutoPauseMode}
                  title={isVi ? 'Tự động dừng cuối/đầu mỗi câu phụ đề' : 'Auto-pause on each line'}
                >
                  <Pause size={12} />
                  <span>
                    {cfg.autoPauseMode === 'off'
                      ? isVi
                        ? 'Tự dừng'
                        : 'Auto-Pause'
                      : cfg.autoPauseMode === 'end'
                        ? isVi
                          ? 'Dừng: Cuối câu'
                          : 'Pause: End'
                        : isVi
                          ? 'Dừng: Đầu câu'
                          : 'Pause: Start'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`btn btn-xs ${cfg.condensedMode ? 'btn-primary' : 'btn-subtle'}`}
                  onClick={() => patchCfg({ condensedMode: !cfg.condensedMode })}
                  disabled={visibleCues.length === 0}
                  title={
                    isVi
                      ? 'Tự nhảy qua đoạn im lặng không có lời thoại'
                      : 'Auto-skip unsubtitled silent sections'
                  }
                >
                  <Zap size={12} />
                  <span>{isVi ? 'Bỏ lặng' : 'Condensed'}</span>
                </button>

                <button
                  type="button"
                  className={`btn btn-xs ${blurPrimarySub ? 'btn-secondary' : 'btn-subtle'}`}
                  onClick={() => setBlurPrimarySub((b) => !b)}
                  title={
                    isVi
                      ? 'Làm mờ phụ đề khi đang phát để luyện nghe (Phím S)'
                      : 'Blur subtitles while playing (S)'
                  }
                >
                  {blurPrimarySub ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>

              {/* Timing Sync Strip */}
              <div className="asb-ctrl-group asb-sync-group">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setOffsetMs((v) => v - 100)}
                  title={isVi ? 'Lùi phụ đề 0.1 giây (Ctrl+Shift+←)' : 'Shift subtitles -0.1s (Ctrl+Shift+←)'}
                >
                  -0.1s
                </button>
                <button
                  type="button"
                  className="asb-offset-readout"
                  onClick={() => setOffsetMs(0)}
                  title={isVi ? 'Bấm để đặt lại độ lệch về 0.0s' : 'Click to reset offset to 0.0s'}
                >
                  <Clock size={12} />
                  <span>
                    {offsetMs >= 0 ? '+' : ''}
                    {(offsetMs / 1000).toFixed(1)}s
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => setOffsetMs((v) => v + 100)}
                  title={isVi ? 'Tiến phụ đề 0.1 giây (Ctrl+Shift+→)' : 'Shift subtitles +0.1s (Ctrl+Shift+→)'}
                >
                  +0.1s
                </button>
                <button
                  type="button"
                  className="btn btn-subtle btn-xs"
                  disabled={focusedCueIndex < 0}
                  onClick={() => handleSyncToCurrentCue(focusedCueIndex)}
                  title={
                    isVi
                      ? 'Khớp câu phụ đề đang chọn vào đúng giây video hiện tại'
                      : 'Sync selected subtitle line to current video timestamp'
                  }
                >
                  <Target size={13} />
                  <span>{isVi ? 'Khớp giờ' : 'Sync'}</span>
                </button>
              </div>

              <div className="asb-ctrl-group">
                <button
                  type="button"
                  className="btn btn-primary btn-xs asb-mine-cta"
                  onClick={() => openMineModal()}
                  title={
                    isVi
                      ? 'Chụp ảnh khung hình + cắt giọng anime gốc & gửi sang Anki (Phím M)'
                      : 'Capture frame + clip dialogue audio & send to Anki (M)'
                  }
                >
                  <Camera size={13} />
                  <span>{isVi ? 'Tạo thẻ (M)' : 'Mine Card (M)'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Resizable Script + Grammar + Vocab + Translation Drawer (Hidden in Cinema Mode) */}
        {!cinemaMode && drawerOpen && (
          <>
            <div
              className={`split-resizer ${drawerResizing ? 'resizing' : ''}`}
              onMouseDown={startDrawerResize}
            />
            <aside className="asb-drawer" style={{ width: `${drawerWidth}px` }}>
              <nav className="sidebar-mode-tabs asb-drawer-tabs">
                <button
                  type="button"
                  className={`sidebar-mode-tab ${drawerTab === 'script' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('script')}
                >
                  <FileText size={14} />
                  <span>{isVi ? 'Phụ đề' : 'Script'}</span>
                  <span className="tab-count">{visibleCues.length}</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-mode-tab ${drawerTab === 'grammar' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('grammar')}
                >
                  <Sparkles size={14} />
                  <span>{isVi ? 'Ngữ pháp' : 'Grammar'}</span>
                  <span className="tab-count">{analysis?.uniqueGrammarCount ?? 0}</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-mode-tab ${drawerTab === 'vocab' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('vocab')}
                >
                  <BookA size={14} />
                  <span>{isVi ? 'Từ vựng' : 'Vocab'}</span>
                  <span className="tab-count">{vocabAnalysis?.totalUniqueVocab ?? 0}</span>
                </button>
                <button
                  type="button"
                  className={`sidebar-mode-tab ${drawerTab === 'translate' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('translate')}
                >
                  <Languages size={14} />
                  <span>{isVi ? 'Dịch' : 'Trans'}</span>
                </button>
              </nav>

              {drawerTab === 'script' ? (
                <div className="asb-script-panel">
                  <div className="asb-script-toolbar">
                    <div className="asb-search-input-wrap compact">
                      <Search size={14} />
                      <input
                        value={scriptSearch}
                        onChange={(e) => setScriptSearch(e.target.value)}
                        placeholder={isVi ? 'Tìm câu thoại trong tập...' : 'Search dialogue lines...'}
                      />
                      {scriptSearch && (
                        <button type="button" className="icon-btn" onClick={() => setScriptSearch('')}>
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    <div className="asb-script-meta-row">
                      <div className="asb-track-pill-wrap">
                        <span className="asb-track-pill" title={primaryTrack?.fileName || ''}>
                          {primaryTrack
                            ? primaryTrack.fileName
                            : isVi
                              ? 'Chưa nạp phụ đề Nhật'
                              : 'No Japanese subtitles'}
                        </span>
                        {primaryTrack && (
                          <button
                            type="button"
                            className="asb-sub-clear-btn"
                            onClick={() =>
                              clearSubtitles(
                                'primary',
                                isVi ? 'Đã gỡ phụ đề chính' : 'Cleared primary subtitles'
                              )
                            }
                            title={isVi ? 'Gỡ bỏ phụ đề hiện tại' : 'Unload primary subtitles'}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>

                      <div className="asb-script-mini-btns">
                        <button
                          type="button"
                          className={`btn btn-xs asb-autoscroll-pill ${autoScrollScript ? 'is-on' : 'btn-subtle'}`}
                          onClick={handleToggleAutoScroll}
                          title={
                            isVi
                              ? 'Bật/tắt tự động cuộn danh sách thoại theo câu đang phát'
                              : 'Toggle auto-scroll script to active subtitle'
                          }
                        >
                          <ArrowDownUp size={12} />
                          <span>{isVi ? 'Tự cuộn' : 'Auto-scroll'}</span>
                        </button>

                        {secondaryTrack ? (
                          <span className="asb-sec-chip">
                            <span>{isVi ? 'Sub phụ' : 'Sub 2'}</span>
                            <button
                              type="button"
                              className="asb-sub-clear-btn"
                              onClick={() =>
                                clearSubtitles(
                                  'secondary',
                                  isVi ? 'Đã gỡ phụ đề phụ' : 'Cleared secondary subtitles'
                                )
                              }
                              title={isVi ? 'Gỡ phụ đề phụ' : 'Unload secondary subtitles'}
                            >
                              <X size={11} />
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-subtle btn-xs"
                            onClick={() => handleOpenSubtitleDialog('secondary')}
                            title={
                              isVi
                                ? 'Nạp thêm phụ đề phụ (Tiếng Việt / Tiếng Anh)'
                                : 'Load secondary subtitle (VI / EN)'
                            }
                          >
                            {isVi ? '+ Sub phụ' : '+ Sub 2'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {visibleCues.length === 0 ? (
                    <div className="asb-script-empty">
                      <Subtitles size={34} />
                      <h4>
                        {isVi ? 'Chưa có phụ đề tiếng Nhật' : 'No Japanese Subtitles Loaded'}
                      </h4>
                      <p>
                        {isVi
                          ? 'Mở tập anime bên trái, rồi bấm nút bên dưới để tìm & nạp phụ đề từ Kitsunekko.net trong 1 chạm — hoặc kéo thả tệp .srt / .ass / .zip vào đây.'
                          : 'Open an episode on the left, then click below to load subtitles from Kitsunekko.net in 1 click — or drag & drop .srt / .ass / .zip here.'}
                      </p>
                      <div className="asb-script-empty-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setKitsuSlot('primary');
                            setKitsuOpen(true);
                          }}
                        >
                          <Subtitles size={15} />
                          <span>
                            {isVi ? 'Tìm phụ đề trên Kitsunekko' : 'Browse Kitsunekko.net'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleOpenSubtitleDialog('primary')}
                        >
                          <FolderOpen size={15} />
                          <span>
                            {isVi ? 'Mở tệp phụ đề từ máy (.srt / .ass / .zip)' : 'Open Local Subtitle'}
                          </span>
                        </button>
                      </div>
                      <div className="asb-shortcut-card">
                        <strong>{isVi ? 'Phím tắt nhanh:' : 'Quick Shortcuts:'}</strong>
                        {isVi ? (
                          <>
                            <div>
                              <code>Space</code> Phát/Dừng • <code>A</code>/<code>D</code> Câu trước/sau •{' '}
                              <code>R</code> Lặp câu
                            </div>
                            <div>
                              <code>S</code> Mờ phụ đề • <code>M</code> Tạo thẻ Anki • <code>Esc</code> Thoát phóng to
                            </div>
                          </>
                        ) : (
                          <>
                            <div>
                              <code>Space</code> Play/Pause • <code>A</code>/<code>D</code> Prev/Next cue •{' '}
                              <code>R</code> Loop
                            </div>
                            <div>
                              <code>S</code> Blur Sub • <code>M</code> Mine Anki • <code>Esc</code> Exit Cinema
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ) : (
                    <SubtitleScriptList
                      listRef={scriptListRef}
                      items={filteredScriptItems}
                      activeCueIdx={activeCueIdx}
                      focusedCueIndex={focusedCueIndex}
                      loopCueId={loopCueId}
                      offsetMs={offsetMs}
                      fontFamily={settings.fontFamily}
                      isVi={isVi}
                      onSelectCue={handleSelectCueAt}
                      onJumpCue={jumpToCue}
                      onSyncCue={handleSyncToCurrentCue}
                      onToggleLoopCue={handleToggleLoopCueAt}
                      onAnalyzeCue={handleAnalyzeCueAt}
                      onMineCue={handleMineCueAt}
                      onSubClick={handleSubTextClick}
                      onSubMouseMove={handleSubTextMouseMove}
                    />
                  )}
                </div>
              ) : drawerTab === 'grammar' ? (
                <div className="asb-analysis-wrap">
                  {focusedCue && (
                    <div className="asb-focused-banner">
                      <span>{focusedCue.text}</span>
                    </div>
                  )}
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
                    onMineGrammar={handleMineGrammarFromSidebar}
                    onCompanionReact={onCompanionReact}
                  />
                </div>
              ) : drawerTab === 'vocab' ? (
                <div className="asb-analysis-wrap">
                  {focusedCue && (
                    <div className="asb-focused-banner">
                      <span>{focusedCue.text}</span>
                    </div>
                  )}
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
                    onMineVocab={handleMineVocabFromSidebar}
                  />
                </div>
              ) : (
                <div className="asb-analysis-wrap">
                  <TranslationTab
                    settings={settings}
                    paragraphs={analyzedCueTexts}
                    requestedPassage={requestedPassage}
                    onClearRequestedPassage={() => setRequestedPassage(null)}
                    onChangeTargetLang={(lang) => onUpdateSettings({ translationTargetLang: lang })}
                  />
                </div>
              )}
            </aside>
          </>
        )}
      </div>

      {/* Drag & Drop visual overlay */}
      {dragActive && (
        <div className="asb-drop-overlay">
          <div className="asb-drop-card">
            <Upload size={36} />
            <h3>{isVi ? 'Thả tệp Phụ Đề hoặc Video vào đây' : 'Drop Subtitle or Video File Here'}</h3>
            <p>.srt • .ass • .ssa • .vtt • .zip • .mp4 • .mkv • .webm • .mp3</p>
            <small>
              {isVi
                ? '(Giữ Shift khi thả tệp phụ đề để nạp làm Phụ đề phụ)'
                : '(Hold Shift while dropping a subtitle to load as Secondary track)'}
            </small>
          </div>
        </div>
      )}

      {/* ==================== PINNED YOMITAN-GRADE HOVER LOOKUP POPUP ==================== */}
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
          lookupTriggerMode={cfg.lookupMode === 'shift-hover' ? 'hover' : 'click'}
          onTogglePinned={() => setPopupPinned((p) => !p)}
          onToggleLookupTriggerMode={() =>
            patchCfg({ lookupMode: cfg.lookupMode === 'shift-hover' ? 'click' : 'shift-hover' })
          }
          onSetVocabStatus={onSetVocabStatus}
          onMineHoverMatch={(match, ctx) => {
            const cueIdx = hoverPopup.cueIndex;
            setHoverPopup(null);
            lastScannedSliceRef.current = '';
            wasPlayingBeforePopupRef.current = false;
            openMineModal({ cueIndex: cueIdx, match, sentenceOverride: ctx });
          }}
          onOpenGrammar={(key) => {
            handleCloseHoverPopup();
            setCinemaMode(false);
            window.desktopApi.asbSetCinemaMode(false).catch(() => {});
            setDrawerOpen(true);
            setDrawerTab('grammar');
            setActiveGrammarKey(key);
          }}
          onTranslateSentence={(sentence) => {
            handleCloseHoverPopup();
            setCinemaMode(false);
            window.desktopApi.asbSetCinemaMode(false).catch(() => {});
            setRequestedPassage(sentence);
            setDrawerOpen(true);
            setDrawerTab('translate');
          }}
          onClose={handleCloseHoverPopup}
          onMouseEnter={() => {
            pointerInPopupRef.current = true;
          }}
          onMouseLeave={() => {
            pointerInPopupRef.current = false;
          }}
        />
      )}

      {/* ==================== KITSUNEKKO / JIMAKU SUBTITLE EXPLORER MODAL ==================== */}
      {kitsuOpen && (
        <KitsunekkoSubModal
          language={settings.language}
          initialTargetSlot={kitsuSlot}
          jimakuApiKey={cfg.jimakuApiKey || ''}
          onSaveJimakuApiKey={(key) => patchCfg({ jimakuApiKey: key })}
          onLoadedTrack={applySubtitleTrack}
          onClose={() => setKitsuOpen(false)}
        />
      )}

      {/* ==================== LOCAL ZIP EPISODE PICKER MODAL ==================== */}
      {localZipPicker && (
        <div className="modal-backdrop" onClick={() => setLocalZipPicker(null)}>
          <div
            className="modal-card asb-modal-card asb-zip-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="asb-modal-title-group">
                <Archive size={18} />
                <div>
                  <h3>{localZipPicker.fileName}</h3>
                  <p className="asb-modal-sub">
                    {isVi
                      ? `Chọn tập phụ đề trong gói ZIP (${localZipPicker.entries.length} tệp)`
                      : `Choose an episode subtitle inside ZIP (${localZipPicker.entries.length} files)`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setLocalZipPicker(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="asb-kitsu-body">
              <div className="asb-kitsu-file-list">
                {localZipPicker.entries.map((entry) => (
                  <button
                    key={entry.entryPath}
                    type="button"
                    className="asb-kitsu-file-row"
                    onClick={async () => {
                      try {
                        const track = await window.desktopApi.asbExtractZipSubtitle(
                          localZipPicker.zipCacheKey,
                          entry.entryPath
                        );
                        applySubtitleTrack(track, localZipPicker.slot);
                        setLocalZipPicker(null);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : String(err));
                      }
                    }}
                  >
                    <FileText size={15} />
                    <span className="asb-kitsu-file-name">{entry.name}</span>
                    <span className={`asb-ext-badge ext-${entry.ext}`}>
                      {entry.ext.toUpperCase()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ANKI VIDEO MINING MODAL ==================== */}
      {mineModalSeed && (
        <AnkiVideoMineModal
          seed={mineModalSeed}
          cues={visibleCues}
          offsetMs={offsetMs}
          settings={settings}
          audioPadBeforeMs={cfg.audioPadBeforeMs}
          audioPadAfterMs={cfg.audioPadAfterMs}
          defaultAudioMode={cfg.defaultSentenceAudioSource}
          onCaptureScreenshot={captureCurrentVideoScreenshot}
          onResliceAudio={sliceDialogueAudio}
          onSeekAndRecordAudio={seekAndRecordAudio}
          onSubmitMine={onMineCard}
          onClose={() => setMineModalSeed(null)}
        />
      )}
    </div>
  );
};
