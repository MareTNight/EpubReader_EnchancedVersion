import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  BookMarked,
  Brain,
  ChevronLeft,
  ChevronRight,
  Columns2,
  HelpCircle,
  Highlighter,
  Languages,
  List,
  Loader2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Settings,
  Sparkles,
  Sun,
  Type,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BookMeta,
  CompanionMood,
  HoverLookupMatch,
  HoverLookupResult,
  JlptLevel,
  PageAnalysisResult,
  PageVocabAnalysisResult,
  StudyStatus,
  ThemeMode,
  VocabEntryResult,
} from '../types';
import { useT } from '../i18n';
import { parseEpubBuffer, type ParsedEpub } from '../epub/epubParser';
import { computeVerticalPages } from '../epub/verticalPaginator';
import {
  applyHighlights,
  clearHighlights,
  extractVisiblePageContent,
  scanTextAtPoint,
  selectScannedRange,
  type ExtractedPageContent,
  type HighlightSpanInput,
} from '../epub/pageExtractor';
import { GrammarSidebar } from './GrammarSidebar';
import { VocabTab } from './VocabTab';
import { TranslationTab } from './TranslationTab';
import { HoverVocabPopup } from './HoverVocabPopup';

interface ReaderViewProps {
  book: BookMeta;
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  vocabStatuses: Record<string, StudyStatus>;
  dictReady: boolean;
  vocabReady: boolean;
  minedKeys: Set<string>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  dueCardsCount: number;
  onBackToLibrary: () => void;
  onOpenSrs: () => void;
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
    target?: 'local' | 'anki' | 'both';
  }) => void;
  onCompanionReact: (mood: CompanionMood, message?: string) => void;
  onOpenSettings: () => void;
  onProgressSaved: (updated: BookMeta) => void;
}

const THEME_CYCLE: ThemeMode[] = ['light', 'sepia', 'dark'];

export const ReaderView: React.FC<ReaderViewProps> = ({
  book,
  settings,
  studyStatuses,
  vocabStatuses,
  dictReady,
  vocabReady,
  minedKeys,
  ankiAddedKeys,
  ankiPendingKeys,
  dueCardsCount,
  onBackToLibrary,
  onOpenSrs,
  onOpenDictionary,
  onUpdateSettings,
  onSetStudyStatus,
  onSetVocabStatus,
  onMineCard,
  onCompanionReact,
  onOpenSettings,
  onProgressSaved,
}) => {
  const t = useT(settings.language);

  const [epub, setEpub] = useState<ParsedEpub | null>(null);
  const [loadingBook, setLoadingBook] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [chapterIndex, setChapterIndex] = useState(book.chapterIndex || 0);
  const [pageIndex, setPageIndex] = useState(book.pageInChapter || 0);
  const [totalPages, setTotalPages] = useState(1);
  const [readCharsInBook, setReadCharsInBook] = useState(0);
  const [tocOpen, setTocOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const isVi = settings.language === 'vi';

  const [sidebarZoom, setSidebarZoom] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('ttsu_sidebar_zoom_v1'));
      if (Number.isFinite(saved) && saved >= 0.8 && saved <= 1.6) return saved;
    } catch {
      // ignore
    }
    return 1.0;
  });

  // Sidebar tabs: Grammar | Vocab | Translate EN
  const [sidebarTab, setSidebarTab] = useState<'grammar' | 'vocab' | 'translate'>('grammar');

  // Grammar & Vocab page analysis state
  const [analysis, setAnalysis] = useState<PageAnalysisResult | null>(null);
  const [vocabAnalysis, setVocabAnalysis] = useState<PageVocabAnalysisResult | null>(null);
  const [pageParagraphs, setPageParagraphs] = useState<string[]>([]);
  const [analyzing, setAnalyzing] = useState(false);

  const [selectedJlpt, setSelectedJlpt] = useState<Set<JlptLevel>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | 'unmarked' | 'learning' | 'saved' | 'known'>('all');
  const [activeGrammarKey, setActiveGrammarKey] = useState<string | null>(null);

  // Translation selection / request state
  const [requestedPassage, setRequestedPassage] = useState<string | null>(null);
  const [selectionBtn, setSelectionBtn] = useState<{ text: string; x: number; y: number } | null>(null);

  // Shift + Hover Yomitan popup state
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
  const [lookupTriggerMode, setLookupTriggerMode] = useState<'click' | 'hover'>(() => {
    try {
      const raw = localStorage.getItem('ttsu_lookup_trigger_v1');
      return raw === 'hover' ? 'hover' : 'click';
    } catch {
      return 'click';
    }
  });

  const togglePopupPinned = useCallback(() => {
    setPopupPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ttsu_hover_popup_pinned_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleLookupTriggerMode = useCallback(() => {
    setLookupTriggerMode((prev) => {
      const next = prev === 'click' ? 'hover' : 'click';
      try {
        localStorage.setItem('ttsu_lookup_trigger_v1', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const sidebarContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const extractedRef = useRef<ExtractedPageContent | null>(null);
  const activeClipLeftRef = useRef(0);
  const analyzeSeqRef = useRef(0);
  const pendingLastPageRef = useRef(false);
  const resizingRef = useRef(false);
  const [sidebarResizing, setSidebarResizing] = useState(false);

  // Shift+Hover tracking refs
  const lastMouseRef = useRef<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
  const lastScannedSliceRef = useRef<string>('');
  const hoverSeqRef = useRef(0);
  const hoverThrottleRef = useRef(0);
  const pointerInPopupRef = useRef(false);

  // Load and parse EPUB binary from Electron storage
  useEffect(() => {
    let cancelled = false;
    setLoadingBook(true);
    setLoadError(null);

    window.desktopApi
      .readBookBuffer(book.id)
      .then((buf) => parseEpubBuffer(buf))
      .then((parsed) => {
        if (cancelled) return;
        setEpub(parsed);
        const safeCh = Math.min(book.chapterIndex || 0, Math.max(0, parsed.chapters.length - 1));
        setChapterIndex(safeCh);
        setPageIndex(book.pageInChapter || 0);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingBook(false);
      });

    return () => {
      cancelled = true;
    };
  }, [book.id]);

  // Observe reader viewport dimensions
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setViewportSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loadingBook]);

  const currentChapter = epub?.chapters[chapterIndex] ?? null;

  useLayoutEffect(() => {
    const contentEl = contentRef.current;
    if (!contentEl || !currentChapter) return;
    contentEl.innerHTML = currentChapter.bodyHtml;
  }, [currentChapter]);

  const computeLayoutAndScroll = useCallback(
    (targetPage: number) => {
      const scroller = scrollerRef.current;
      const contentEl = contentRef.current;
      if (!scroller || !contentEl) return { clampedPage: 0, pages: 1, clipLeftPx: 0 };

      clearHighlights(contentEl);

      if (settings.writingMode === 'vertical') {
        const slices = computeVerticalPages(scroller, contentEl);
        const pages = Math.max(1, slices.length);
        const clampedPage = pendingLastPageRef.current
          ? pages - 1
          : Math.max(0, Math.min(targetPage, pages - 1));
        pendingLastPageRef.current = false;

        const slice = slices[clampedPage] || { scrollOffset: 0, clipLeftPx: 0, visibleWidth: scroller.clientWidth };
        scroller.scrollLeft = -slice.scrollOffset;
        scroller.style.clipPath =
          slice.clipLeftPx > 0 ? `inset(0 0 0 ${slice.clipLeftPx}px)` : '';
        activeClipLeftRef.current = slice.clipLeftPx;

        return { clampedPage, pages, clipLeftPx: slice.clipLeftPx };
      }

      scroller.style.clipPath = '';
      activeClipLeftRef.current = 0;
      const w = Math.max(1, scroller.clientWidth);
      const sw = scroller.scrollWidth;
      const pages = Math.max(1, Math.round(sw / w));
      const clampedPage = pendingLastPageRef.current
        ? pages - 1
        : Math.max(0, Math.min(targetPage, pages - 1));
      pendingLastPageRef.current = false;

      scroller.scrollLeft = clampedPage * w;
      return { clampedPage, pages, clipLeftPx: 0 };
    },
    [settings.writingMode]
  );

  const refreshHighlights = useCallback(
    (currentAnalysis: PageAnalysisResult | null) => {
      const contentEl = contentRef.current;
      const extracted = extractedRef.current;
      if (!contentEl) return;

      clearHighlights(contentEl);
      if (!settings.showHighlights || !currentAnalysis || !extracted) return;

      const spans: HighlightSpanInput[] = [];

      const shouldInclude = (key: string, jlpt: JlptLevel) => {
        const st = studyStatuses[key] || 'none';
        if (settings.hideKnown && st === 'known' && statusFilter !== 'known') return false;
        if (selectedJlpt.size > 0 && !selectedJlpt.has(jlpt)) return false;
        if (statusFilter === 'unmarked' && st !== 'none') return false;
        if (statusFilter === 'learning' && st !== 'learning') return false;
        if (statusFilter === 'saved' && st !== 'saved') return false;
        if (statusFilter === 'known' && st !== 'known') return false;
        return true;
      };

      for (const gp of currentAnalysis.grammarPoints) {
        if (!shouldInclude(gp.key, gp.jlpt)) continue;
        for (const occ of gp.occurrences) {
          spans.push({
            pageStart: occ.pageStart,
            pageEnd: occ.pageEnd,
            grammarKey: gp.key,
            jlpt: gp.jlpt,
            occurrenceId: occ.id,
            isBasicParticle: false,
            isActive: activeGrammarKey === gp.key,
          });
        }
      }

      if (settings.showBasicParticles) {
        for (const bp of currentAnalysis.basicParticles) {
          if (!shouldInclude(bp.key, bp.jlpt)) continue;
          for (const occ of bp.occurrences) {
            spans.push({
              pageStart: occ.pageStart,
              pageEnd: occ.pageEnd,
              grammarKey: bp.key,
              jlpt: bp.jlpt,
              occurrenceId: occ.id,
              isBasicParticle: true,
              isActive: activeGrammarKey === bp.key,
            });
          }
        }
      }

      const viewportEl = viewportRef.current;
      if (!viewportEl) return;
      const freshExtracted = extractVisiblePageContent(
        contentEl,
        viewportEl,
        activeClipLeftRef.current
      );
      extractedRef.current = freshExtracted;
      applyHighlights(freshExtracted.charMap, spans);
    },
    [
      settings.showHighlights,
      settings.hideKnown,
      settings.showBasicParticles,
      studyStatuses,
      selectedJlpt,
      statusFilter,
      activeGrammarKey,
    ]
  );

  // Trigger layout + visible-page extraction + offline Grammar & Vocab analysis on every page turn
  useEffect(() => {
    if (!currentChapter || loadingBook) return;

    const seq = ++analyzeSeqRef.current;
    const rafId = requestAnimationFrame(() => {
      const { clampedPage, pages } = computeLayoutAndScroll(pageIndex);
      setTotalPages(pages);
      if (clampedPage !== pageIndex) {
        setPageIndex(clampedPage);
        return;
      }

      const contentEl = contentRef.current;
      const viewportEl = viewportRef.current;
      if (!contentEl || !viewportEl) return;

      const extracted = extractVisiblePageContent(
        contentEl,
        viewportEl,
        activeClipLeftRef.current
      );
      extractedRef.current = extracted;
      setPageParagraphs(extracted.paragraphs);

      // Compute exact ttsu-style cumulative book character progress (e.g. 118 / 175276 0.07%)
      if (epub) {
        const chOffset = currentChapter.charOffsetStart || 0;
        const chChars =
          extracted.chapterCharsThroughPageEnd > 0
            ? extracted.chapterCharsThroughPageEnd
            : Math.round(((clampedPage + 1) / Math.max(1, pages)) * (currentChapter.charCount || 0));
        const totalChars = Math.max(0, epub.totalChars || 0);
        const curChars = Math.min(totalChars, chOffset + chChars);
        setReadCharsInBook(curChars);

        const totalCh = Math.max(1, epub.chapters.length);
        const progressPercent =
          totalChars > 0
            ? (curChars / totalChars) * 100
            : ((chapterIndex + (clampedPage + 1) / Math.max(1, pages)) / totalCh) * 100;
        window.desktopApi
          .updateBookProgress(book.id, {
            chapterIndex,
            pageInChapter: clampedPage,
            totalChapters: totalCh,
            progressPercent,
            title: epub.title,
            author: epub.author,
            coverDataUrl: epub.coverDataUrl,
          })
          .then((updated) => {
            if (updated) onProgressSaved(updated);
          })
          .catch(() => {});
      }

      if (extracted.sentences.length === 0) {
        setAnalysis({
          totalMatches: 0,
          uniqueGrammarCount: 0,
          basicParticleCount: 0,
          jlptCounts: { N1: 0, N2: 0, N3: 0, N4: 0, N5: 0, other: 0 },
          grammarPoints: [],
          basicParticles: [],
          elapsedMs: 0,
        });
        setVocabAnalysis({
          totalUniqueVocab: 0,
          totalVocabHits: 0,
          jlptCounts: { N1: 0, N2: 0, N3: 0, N4: 0, N5: 0, other: 0 },
          vocabItems: [],
          elapsedMs: 0,
        });
        return;
      }

      if (!dictReady && !vocabReady) return;

      setAnalyzing(true);
      Promise.all([
        dictReady ? window.desktopApi.analyzePage(extracted.sentences) : Promise.resolve(null),
        vocabReady ? window.desktopApi.analyzePageVocab(extracted.sentences) : Promise.resolve(null),
      ])
        .then(([grRes, vocRes]) => {
          if (seq !== analyzeSeqRef.current) return;
          if (grRes) {
            setAnalysis(grRes);
            refreshHighlights(grRes);
          }
          if (vocRes) {
            setVocabAnalysis(vocRes);
          }
        })
        .catch((err) => {
          console.error('Page analysis failed:', err);
        })
        .finally(() => {
          if (seq === analyzeSeqRef.current) setAnalyzing(false);
        });
    });

    return () => cancelAnimationFrame(rafId);
  }, [
    currentChapter,
    chapterIndex,
    pageIndex,
    loadingBook,
    dictReady,
    vocabReady,
    viewportSize.width,
    viewportSize.height,
    settings.writingMode,
    settings.fontSize,
    settings.lineHeight,
    settings.fontFamily,
    settings.showFurigana,
    computeLayoutAndScroll,
  ]);

  useEffect(() => {
    if (!analysis || analyzing) return;
    refreshHighlights(analysis);
  }, [
    analysis,
    analyzing,
    settings.showHighlights,
    settings.hideKnown,
    settings.showBasicParticles,
    studyStatuses,
    selectedJlpt,
    statusFilter,
    activeGrammarKey,
    refreshHighlights,
  ]);

  // Perform Shift+Click (default) or Shift+Hover Yomitan scan at coordinates (x, y)
  const triggerHoverScan = useCallback(
    (clientX: number, clientY: number, force = false) => {
      if (!settings.shiftHoverLookup || !vocabReady) return;
      const contentEl = contentRef.current;
      const viewportEl = viewportRef.current;
      if (!contentEl) return;

      // Never scan hidden next-page text sitting inside the clipped left margin
      if (viewportEl && activeClipLeftRef.current > 0) {
        const vpRect = viewportEl.getBoundingClientRect();
        if (clientX < vpRect.left + activeClipLeftRef.current) return;
      }

      const scan = scanTextAtPoint(clientX, clientY, contentEl, 24);
      if (!scan || !scan.textSlice) return;

      const cacheKey = scan.textSlice.slice(0, 12);
      if (!force && cacheKey === lastScannedSliceRef.current && hoverPopup) return;
      lastScannedSliceRef.current = cacheKey;

      const seq = ++hoverSeqRef.current;
      window.desktopApi
        .hoverLookup(scan.textSlice, scan.contextSentence)
        .then((res) => {
          if (seq !== hoverSeqRef.current) return;
          if (res.matches.length === 0 && !res.grammarHint) return;
          if (res.matchLength > 0) {
            selectScannedRange(scan.positions, res.matchLength);
          }
          setHoverPopup({
            result: res,
            anchorRect: scan.anchorRect,
            contextSentence: scan.contextSentence,
          });
        })
        .catch(() => {});
    },
    [settings.shiftHoverLookup, vocabReady, hoverPopup]
  );

  const handleReaderMouseMove = (e: React.MouseEvent) => {
    lastMouseRef.current = { x: e.clientX, y: e.clientY, inside: true };
    if (lookupTriggerMode !== 'hover') return;
    if (!e.shiftKey || !settings.shiftHoverLookup) return;
    if (pointerInPopupRef.current) return;

    const now = Date.now();
    if (now - hoverThrottleRef.current < 55) return;
    hoverThrottleRef.current = now;
    triggerHoverScan(e.clientX, e.clientY);
  };

  // Detect drag-selection inside reader to show floating "Translate EN" pill
  const handleReaderMouseUp = (e: React.MouseEvent) => {
    if (e.shiftKey) return;
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() || '';
      if (text.length >= 2 && sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        if (contentRef.current?.contains(range.commonAncestorContainer)) {
          const rect = range.getBoundingClientRect();
          setSelectionBtn({
            text,
            x: Math.min(window.innerWidth - 220, Math.max(16, rect.left + rect.width / 2 - 90)),
            y: Math.max(56, rect.top - 42),
          });
          return;
        }
      }
      setSelectionBtn(null);
    }, 10);
  };

  const goNextPage = useCallback(() => {
    setActiveGrammarKey(null);
    if (!popupPinned) setHoverPopup(null);
    setSelectionBtn(null);
    if (pageIndex < totalPages - 1) {
      setPageIndex((p) => p + 1);
    } else if (epub && chapterIndex < epub.chapters.length - 1) {
      setChapterIndex((c) => c + 1);
      setPageIndex(0);
    }
  }, [pageIndex, totalPages, epub, chapterIndex, popupPinned]);

  const goPrevPage = useCallback(() => {
    setActiveGrammarKey(null);
    if (!popupPinned) setHoverPopup(null);
    setSelectionBtn(null);
    if (pageIndex > 0) {
      setPageIndex((p) => p - 1);
    } else if (chapterIndex > 0) {
      pendingLastPageRef.current = true;
      setChapterIndex((c) => c - 1);
      setPageIndex(0);
    }
  }, [pageIndex, chapterIndex, popupPinned]);

  // Keyboard shortcuts + optional Shift-hover scan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHoverPopup(null);
        setSelectionBtn(null);
        lastScannedSliceRef.current = '';
        return;
      }

      if (
        lookupTriggerMode === 'hover' &&
        e.key === 'Shift' &&
        !e.repeat &&
        lastMouseRef.current.inside &&
        settings.shiftHoverLookup
      ) {
        triggerHoverScan(lastMouseRef.current.x, lastMouseRef.current.y);
        return;
      }

      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (settings.writingMode === 'vertical') goNextPage();
        else goPrevPage();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (settings.writingMode === 'vertical') goPrevPage();
        else goNextPage();
      } else if (e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNextPage();
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        goPrevPage();
      } else if (e.key.toLowerCase() === 'f') {
        onUpdateSettings({ showFurigana: !settings.showFurigana });
      } else if (e.key.toLowerCase() === 'h') {
        onUpdateSettings({ showHighlights: !settings.showHighlights });
      } else if (e.key.toLowerCase() === 'g') {
        onUpdateSettings({ sidebarOpen: !settings.sidebarOpen });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    settings.writingMode,
    settings.showFurigana,
    settings.showHighlights,
    settings.sidebarOpen,
    settings.shiftHoverLookup,
    lookupTriggerMode,
    goNextPage,
    goPrevPage,
    onUpdateSettings,
    triggerHoverScan,
  ]);

  // Ctrl + Mouse Wheel zoom on EPUB Reader Canvas (adjusts Japanese font size cleanly!)
  const fontSizeRef = useRef(settings.fontSize);
  fontSizeRef.current = settings.fontSize;

  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const onCanvasWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 2 : -2;
      const nextSize = Math.max(14, Math.min(44, fontSizeRef.current + delta));
      if (nextSize !== fontSizeRef.current) {
        onUpdateSettings({ fontSize: nextSize });
      }
    };
    el.addEventListener('wheel', onCanvasWheel, { passive: false });
    return () => el.removeEventListener('wheel', onCanvasWheel);
  }, [loadingBook, onUpdateSettings]);

  // Ctrl + Mouse Wheel zoom on Analysis Sidebar (Grammar / Vocab / Translation)
  useEffect(() => {
    const el = sidebarContainerRef.current;
    if (!el) return;
    const onSidebarWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      const step = e.deltaY < 0 ? 0.06 : -0.06;
      setSidebarZoom((prev) => {
        const next = Math.round(Math.max(0.8, Math.min(1.6, prev + step)) * 100) / 100;
        try {
          localStorage.setItem('ttsu_sidebar_zoom_v1', String(next));
        } catch {
          // ignore
        }
        return next;
      });
    };
    el.addEventListener('wheel', onSidebarWheel, { passive: false });
    return () => el.removeEventListener('wheel', onSidebarWheel);
  }, [settings.sidebarOpen]);

  const wheelLockRef = useRef(0);
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || pointerInPopupRef.current) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 160) return;
    if (Math.abs(e.deltaY) < 10 && Math.abs(e.deltaX) < 10) return;
    wheelLockRef.current = now;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (delta > 0) goNextPage();
    else goPrevPage();
  };

  const handleContentClick = (e: React.MouseEvent) => {
    // Shift + Click: update the pinned lookup window seamlessly in-place without moving/re-spawning!
    if (e.shiftKey && settings.shiftHoverLookup) {
      e.preventDefault();
      e.stopPropagation();
      triggerHoverScan(e.clientX, e.clientY, true);
      return;
    }

    if (!popupPinned) {
      setHoverPopup(null);
      lastScannedSliceRef.current = '';
    }
    const target = e.target as HTMLElement | null;
    const mark = target?.closest('mark[data-gr-key]') as HTMLElement | null;
    if (mark && mark.dataset.grKey) {
      e.stopPropagation();
      setActiveGrammarKey(mark.dataset.grKey);
      setSidebarTab('grammar');
      if (!settings.sidebarOpen) {
        onUpdateSettings({ sidebarOpen: true });
      }
    }
  };

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    resizingRef.current = true;
    setSidebarResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const maxW = Math.max(380, Math.min(920, window.innerWidth - 320));
      const newWidth = Math.max(280, Math.min(maxW, window.innerWidth - ev.clientX));
      onUpdateSettings({ sidebarWidth: newWidth });
    };
    const onUp = () => {
      resizingRef.current = false;
      setSidebarResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleToggleJlpt = (lvl: JlptLevel) => {
    setSelectedJlpt((prev) => {
      const next = new Set(prev);
      if (next.has(lvl)) next.delete(lvl);
      else next.add(lvl);
      return next;
    });
  };

  const handleTranslatePassage = (text: string) => {
    setRequestedPassage(text);
    setSidebarTab('translate');
    setSelectionBtn(null);
    setHoverPopup(null);
    if (!settings.sidebarOpen) {
      onUpdateSettings({ sidebarOpen: true });
    }
  };

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(settings.theme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    onUpdateSettings({ theme: next });
  };

  const isVertical = settings.writingMode === 'vertical';

  return (
    <div className="reader-shell">
      {/* Top Toolbar */}
      <header className="reader-topbar">
        <div className="topbar-left">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBackToLibrary}>
            <ArrowLeft size={16} />
            <span>{t('backToLibrary')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${tocOpen ? 'active' : ''}`}
            onClick={() => setTocOpen((v) => !v)}
            title={t('toc')}
          >
            <List size={16} />
            <span>{t('toc')}</span>
          </button>

          <div className="topbar-book-title" title={epub?.title || book.title}>
            {epub?.title || book.title}
          </div>
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() =>
              onUpdateSettings({ writingMode: isVertical ? 'horizontal' : 'vertical' })
            }
          >
            <Columns2 size={15} />
            <span>{isVertical ? t('writingVertical') : t('writingHorizontal')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${settings.showFurigana ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ showFurigana: !settings.showFurigana })}
          >
            <Type size={15} />
            <span>{t('furigana')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${settings.showHighlights ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ showHighlights: !settings.showHighlights })}
          >
            <Highlighter size={15} />
            <span>{t('highlights')}</span>
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${sidebarTab === 'translate' && settings.sidebarOpen ? 'active' : ''}`}
            onClick={() => {
              setSidebarTab('translate');
              if (!settings.sidebarOpen) onUpdateSettings({ sidebarOpen: true });
            }}
            title={t('translatePageHeading')}
          >
            <Languages size={15} />
            <span>{t('tabTranslate')}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenSrs}
            title="FSRS-5 Immersion SRS Deck"
          >
            <Brain size={15} />
            <span>SRS</span>
            {dueCardsCount > 0 && <span className="due-badge-pill">{dueCardsCount}</span>}
          </button>

          {onOpenDictionary && (
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenDictionary}
              title={
                isVi
                  ? 'Tra từ điển Jisho Pro Offline (Ctrl+K)'
                  : 'Offline Jisho Pro Dictionary (Ctrl+K)'
              }
            >
              <BookMarked size={16} />
            </button>
          )}

          <button type="button" className="icon-btn" onClick={cycleTheme} title={t('themeLabel')}>
            {settings.theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          </button>

          <button
            type="button"
            className={`icon-btn ${guideOpen ? 'active' : ''}`}
            onClick={() => setGuideOpen((v) => !v)}
            title={isVi ? 'Hướng dẫn & Phím tắt' : 'Guide & Shortcuts'}
          >
            <HelpCircle size={16} />
          </button>

          <button type="button" className="icon-btn" onClick={onOpenSettings} title={t('settings')}>
            <Settings size={16} />
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${settings.sidebarOpen ? 'active' : ''}`}
            onClick={() => onUpdateSettings({ sidebarOpen: !settings.sidebarOpen })}
            title={t('grammarPanel')}
          >
            {settings.sidebarOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            <span>{t('grammarPanel')}</span>
          </button>
        </div>
      </header>

      {guideOpen && (
        <div className="reader-guide-backdrop" onClick={() => setGuideOpen(false)}>
          <div className="reader-guide-popover" onClick={(e) => e.stopPropagation()}>
            <div className="reader-guide-head">
              <strong>{isVi ? 'Hướng dẫn & Phím tắt' : 'Reader Guide & Shortcuts'}</strong>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setGuideOpen(false)}
                aria-label="Close"
              >
                <X size={15} />
              </button>
            </div>
            <div className="reader-guide-list">
              <div className="reader-guide-row">
                <kbd>{lookupTriggerMode === 'click' ? 'Shift + Click' : 'Shift + Hover'}</kbd>
                <span>
                  {isVi
                    ? 'Tra từ vựng & tự cập nhật trong cửa sổ ghim cố định'
                    : 'Lookup word in-place inside pinned popup'}
                </span>
              </div>
              <div className="reader-guide-row">
                <kbd>✍️ Viết / Kanji</kbd>
                <span>
                  {isVi
                    ? 'Xem hoạt ảnh thứ tự nét, tập viết, Hán Việt & Kanji dễ nhầm'
                    : 'Stroke-order animation, trace pad, Hán Việt & confusable Kanji'}
                </span>
              </div>
              <div className="reader-guide-row">
                <kbd>Ctrl + Scroll</kbd>
                <span>
                  {isVi
                    ? 'Phóng to / thu nhỏ vùng đọc hoặc bảng tra bên phải'
                    : 'Zoom reader text or right analysis sidebar'}
                </span>
              </div>
              <div className="reader-guide-row">
                <kbd>← / →</kbd>
                <span>{isVi ? 'Chuyển trang trước / sau (hoặc lăn chuột)' : 'Turn pages (or mouse wheel)'}</span>
              </div>
              <div className="reader-guide-row">
                <kbd>{isVi ? 'Bôi đen chữ' : 'Select Text'}</kbd>
                <span>{isVi ? 'Dịch nhanh cả đoạn sang Tiếng Việt / Tiếng Anh' : 'Translate highlighted passage (VI / EN)'}</span>
              </div>
              <div className="reader-guide-row">
                <kbd>Esc</kbd>
                <span>{isVi ? 'Đóng cửa sổ tra từ đang mở' : 'Close open lookup window'}</span>
              </div>
            </div>
            <div className="reader-guide-toggles">
              <button type="button" className="btn btn-subtle btn-sm" onClick={toggleLookupTriggerMode}>
                {isVi ? 'Kích hoạt:' : 'Trigger:'}{' '}
                <strong>{lookupTriggerMode === 'click' ? 'Shift + Click' : 'Shift + Hover'}</strong>
              </button>
              <button type="button" className="btn btn-subtle btn-sm" onClick={togglePopupPinned}>
                {isVi ? 'Vị trí bảng tra:' : 'Window:'}{' '}
                <strong>
                  {popupPinned
                    ? isVi
                      ? '📌 Ghim cố định'
                      : '📌 Pinned'
                    : isVi
                      ? '🪟 Nổi theo chữ'
                      : '🪟 Floating'}
                </strong>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="reader-workspace">
        {tocOpen && epub && (
          <div className="toc-drawer">
            <div className="toc-header">
              <strong>{t('toc')}</strong>
              <button type="button" className="icon-btn" onClick={() => setTocOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="toc-list">
              {epub.toc.map((item, idx) => (
                <button
                  key={`${item.chapterIndex}-${idx}`}
                  type="button"
                  className={`toc-item ${item.chapterIndex === chapterIndex ? 'active' : ''}`}
                  onClick={() => {
                    setChapterIndex(item.chapterIndex);
                    setPageIndex(0);
                    setActiveGrammarKey(null);
                    setHoverPopup(null);
                    setTocOpen(false);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Left / Center EPUB Reading Stage */}
        <section className="reader-stage">
          {loadingBook ? (
            <div className="stage-center">
              <Loader2 size={28} className="spin" />
              <p>{t('loadingBook')}</p>
            </div>
          ) : loadError ? (
            <div className="stage-center error-text">{loadError}</div>
          ) : (
            <>
              <div
                ref={canvasWrapRef}
                className="reader-canvas-wrap"
                onWheel={handleWheel}
                onMouseMove={handleReaderMouseMove}
                onMouseUp={handleReaderMouseUp}
                onMouseLeave={() => {
                  lastMouseRef.current.inside = false;
                }}
              >
                <button
                  type="button"
                  className="edge-nav edge-nav-left"
                  onClick={isVertical ? goNextPage : goPrevPage}
                  title={isVertical ? t('nextPage') : t('prevPage')}
                >
                  <ChevronLeft size={24} />
                </button>

                <div
                  ref={viewportRef}
                  className={`epub-viewport ${settings.showFurigana ? '' : 'hide-furigana'}`}
                >
                  <div
                    ref={scrollerRef}
                    className={`epub-scroller ${isVertical ? 'mode-vertical' : 'mode-horizontal'}`}
                  >
                    <div
                      ref={contentRef}
                      className={`epub-content ${isVertical ? 'content-vertical' : 'content-horizontal'}`}
                      onClick={handleContentClick}
                      style={{
                        fontFamily: settings.fontFamily,
                        fontSize: `${settings.fontSize}px`,
                        lineHeight: settings.lineHeight,
                        ...(isVertical
                          ? { height: `${viewportSize.height}px` }
                          : {
                              height: `${viewportSize.height}px`,
                              columnWidth: `${viewportSize.width}px`,
                              columnGap: '0px',
                            }),
                      }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="edge-nav edge-nav-right"
                  onClick={isVertical ? goPrevPage : goNextPage}
                  title={isVertical ? t('prevPage') : t('nextPage')}
                >
                  <ChevronRight size={24} />
                </button>
              </div>

              <footer className="reader-footer">
                <div className="footer-hint-left" />

                <div className="footer-slider-wrap">
                  <button type="button" className="icon-btn" onClick={goPrevPage} title={t('prevPage')}>
                    <ChevronLeft size={16} />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, totalPages - 1)}
                    value={pageIndex}
                    onChange={(e) => {
                      setActiveGrammarKey(null);
                      setHoverPopup(null);
                      setPageIndex(Number(e.target.value));
                    }}
                    className="page-slider"
                  />
                  <button type="button" className="icon-btn" onClick={goNextPage} title={t('nextPage')}>
                    <ChevronRight size={16} />
                  </button>
                </div>

                <div
                  className="footer-char-counter"
                  title={`${t('chapterOf')} ${chapterIndex + 1} / ${epub?.chapters.length ?? 1} • ${t('pageOf')} ${pageIndex + 1} / ${totalPages}`}
                >
                  {(() => {
                    const total = epub?.totalChars ?? 0;
                    const pct = total > 0 ? ((readCharsInBook / total) * 100).toFixed(2) : '0.00';
                    return `${readCharsInBook} / ${total} ${pct}%`;
                  })()}
                </div>
              </footer>
            </>
          )}
        </section>

        {/* Resizable Split Handle & Multi-Tab Analysis Sidebar */}
        {settings.sidebarOpen && (
          <>
            <div
              className={`split-resizer ${sidebarResizing ? 'resizing' : ''}`}
              onMouseDown={startSidebarResize}
              title={
                settings.language === 'vi'
                  ? 'Giữ chuột kéo để thay đổi độ rộng bảng phân tích'
                  : 'Drag to resize the analysis panel'
              }
            />
            <div
              ref={sidebarContainerRef}
              className="sidebar-container"
              style={{ width: `${settings.sidebarWidth}px` }}
            >
              <div className="sidebar-shell" style={{ zoom: sidebarZoom }}>
                <nav className="sidebar-mode-tabs">
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'grammar' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('grammar')}
                  >
                    <Sparkles size={14} />
                    <span>{t('tabGrammar')}</span>
                    <span className="tab-count">{analysis?.uniqueGrammarCount ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'vocab' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('vocab')}
                  >
                    <BookA size={14} />
                    <span>{t('tabVocab')}</span>
                    <span className="tab-count">{vocabAnalysis?.totalUniqueVocab ?? 0}</span>
                  </button>
                  <button
                    type="button"
                    className={`sidebar-mode-tab ${sidebarTab === 'translate' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('translate')}
                  >
                    <Languages size={14} />
                    <span>{t('tabTranslate')}</span>
                    <span className="tab-count">{pageParagraphs.length}</span>
                  </button>
                </nav>

                {sidebarTab === 'grammar' && (
                  <GrammarSidebar
                    settings={settings}
                    analysis={analysis}
                    analyzing={analyzing}
                    dictReady={dictReady}
                    studyStatuses={studyStatuses}
                    selectedJlpt={selectedJlpt}
                    onToggleJlpt={handleToggleJlpt}
                    statusFilter={statusFilter}
                    onChangeStatusFilter={setStatusFilter}
                    activeGrammarKey={activeGrammarKey}
                    onSelectGrammar={setActiveGrammarKey}
                    onSetStudyStatus={onSetStudyStatus}
                    onUpdateSettings={onUpdateSettings}
                    minedKeys={minedKeys}
                    ankiAddedKeys={ankiAddedKeys}
                    ankiPendingKeys={ankiPendingKeys}
                    onMineGrammar={(gp, target) =>
                      onMineCard({
                        kind: 'grammar',
                        sourceKey: `grammar:${gp.key}`,
                        expression: gp.headword,
                        reading: gp.reading,
                        jlpt: gp.jlpt,
                        meaning: gp.meaning,
                        sentenceJp: gp.sentenceJp,
                        bookTitle: epub?.title || book.title,
                        target,
                      })
                    }
                    onCompanionReact={onCompanionReact}
                  />
                )}

                {sidebarTab === 'vocab' && (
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
                    onMineVocab={(v: VocabEntryResult, target) =>
                      onMineCard({
                        kind: 'vocab',
                        sourceKey: `vocab:${v.id}`,
                        expression: v.headword,
                        reading: v.reading,
                        jlpt: v.jlpt,
                        pitch: v.pitch,
                        meaning: v.senses
                          .slice(0, 2)
                          .map((s) => s.glosses.slice(0, 3).join('; '))
                          .join(' | '),
                        sentenceJp: v.occurrences[0]?.sentenceText || v.examples[0]?.jp || '',
                        extraExamples: v.examples
                          .filter((e) => e.source === 'tatoeba')
                          .slice(0, 3)
                          .map((e) => ({ jp: e.jp, en: e.en })),
                        bookTitle: epub?.title || book.title,
                        target,
                      })
                    }
                  />
                )}

                {sidebarTab === 'translate' && (
                  <TranslationTab
                    settings={settings}
                    paragraphs={pageParagraphs}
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

      {/* Floating Translate Button on Text Selection */}
      {selectionBtn && !hoverPopup && (
        <button
          type="button"
          className="floating-translate-btn"
          style={{ left: `${selectionBtn.x}px`, top: `${selectionBtn.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleTranslatePassage(selectionBtn.text)}
        >
          <Languages size={14} />
          <span>{t('translateSelectionBtn')}</span>
        </button>
      )}

      {/* Persistent Pinned Shift + Click / Shift + Hover Lookup Window */}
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
          lookupTriggerMode={lookupTriggerMode}
          onTogglePinned={togglePopupPinned}
          onToggleLookupTriggerMode={toggleLookupTriggerMode}
          onSetVocabStatus={onSetVocabStatus}
          onMineHoverMatch={(m: HoverLookupMatch, sentence: string, target) =>
            onMineCard({
              kind: 'vocab',
              sourceKey: `vocab:${m.id}`,
              expression: m.headword,
              reading: m.reading,
              jlpt: m.jlpt,
              pitch: m.pitch,
              meaning: m.senses
                .slice(0, 2)
                .map((s) => s.glosses.slice(0, 3).join('; '))
                .join(' | '),
              sentenceJp: sentence || m.examples[0]?.jp || '',
              extraExamples: m.examples
                .filter((e) => e.source === 'tatoeba')
                .slice(0, 3)
                .map((e) => ({ jp: e.jp, en: e.en })),
              bookTitle: epub?.title || book.title,
              target,
            })
          }
          onOpenGrammar={(gKey) => {
            setActiveGrammarKey(gKey);
            setSidebarTab('grammar');
            if (!settings.sidebarOpen) onUpdateSettings({ sidebarOpen: true });
          }}
          onTranslateSentence={handleTranslatePassage}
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
