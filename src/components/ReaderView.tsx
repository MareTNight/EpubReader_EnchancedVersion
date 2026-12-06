import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  Brain,
  ChevronLeft,
  ChevronRight,
  Columns2,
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
import { MobileBottomSheet } from './MobileBottomSheet';
import { isMobileMode } from '../platform/env';

interface ReaderViewProps {
  book: BookMeta;
  settings: AppSettings;
  studyStatuses: Record<string, StudyStatus>;
  vocabStatuses: Record<string, StudyStatus>;
  dictReady: boolean;
  vocabReady: boolean;
  minedKeys: Set<string>;
  dueCardsCount: number;
  onBackToLibrary: () => void;
  onOpenSrs: () => void;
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
  dueCardsCount,
  onBackToLibrary,
  onOpenSrs,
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
  const [tocOpen, setTocOpen] = useState(false);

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

  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });
  const [isMobile, setIsMobile] = useState<boolean>(() => isMobileMode());
  const [mobileAnalysisOpen, setMobileAnalysisOpen] = useState(false);

  useEffect(() => {
    const onResize = () => setIsMobile(isMobileMode());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const touchStartRef = useRef<{ x: number; y: number; ts: number } | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const extractedRef = useRef<ExtractedPageContent | null>(null);
  const analyzeSeqRef = useRef(0);
  const pendingLastPageRef = useRef(false);
  const resizingRef = useRef(false);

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
      if (!scroller || !contentEl) return { clampedPage: 0, pages: 1 };

      clearHighlights(contentEl);
      const w = Math.max(1, scroller.clientWidth);
      const sw = scroller.scrollWidth;
      const pages = Math.max(1, Math.round(sw / w));
      const clampedPage = pendingLastPageRef.current
        ? pages - 1
        : Math.max(0, Math.min(targetPage, pages - 1));
      pendingLastPageRef.current = false;

      if (settings.writingMode === 'vertical') {
        scroller.scrollLeft = -clampedPage * w;
      } else {
        scroller.scrollLeft = clampedPage * w;
      }

      return { clampedPage, pages };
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
      const freshExtracted = extractVisiblePageContent(contentEl, viewportEl);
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

      if (epub) {
        const totalCh = Math.max(1, epub.chapters.length);
        const chapterFrac = (clampedPage + 1) / Math.max(1, pages);
        const progressPercent = ((chapterIndex + chapterFrac) / totalCh) * 100;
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

      const contentEl = contentRef.current;
      const viewportEl = viewportRef.current;
      if (!contentEl || !viewportEl) return;

      const extracted = extractVisiblePageContent(contentEl, viewportEl);
      extractedRef.current = extracted;
      setPageParagraphs(extracted.paragraphs);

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

  // Perform Shift+Hover Yomitan scan at coordinates (x, y)
  const triggerHoverScan = useCallback(
    (clientX: number, clientY: number) => {
      if (!settings.shiftHoverLookup || !vocabReady) return;
      const contentEl = contentRef.current;
      if (!contentEl) return;

      const scan = scanTextAtPoint(clientX, clientY, contentEl, 24);
      if (!scan || !scan.textSlice) return;

      const cacheKey = scan.textSlice.slice(0, 12);
      if (cacheKey === lastScannedSliceRef.current && hoverPopup) return;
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
    setHoverPopup(null);
    setSelectionBtn(null);
    if (pageIndex < totalPages - 1) {
      setPageIndex((p) => p + 1);
    } else if (epub && chapterIndex < epub.chapters.length - 1) {
      setChapterIndex((c) => c + 1);
      setPageIndex(0);
    }
  }, [pageIndex, totalPages, epub, chapterIndex]);

  const goPrevPage = useCallback(() => {
    setActiveGrammarKey(null);
    setHoverPopup(null);
    setSelectionBtn(null);
    if (pageIndex > 0) {
      setPageIndex((p) => p - 1);
    } else if (chapterIndex > 0) {
      pendingLastPageRef.current = true;
      setChapterIndex((c) => c - 1);
      setPageIndex(0);
    }
  }, [pageIndex, chapterIndex]);

  // Keyboard shortcuts + pressing Shift while hovering immediately scans!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHoverPopup(null);
        setSelectionBtn(null);
        lastScannedSliceRef.current = '';
        return;
      }

      if (e.key === 'Shift' && !e.repeat && lastMouseRef.current.inside && settings.shiftHoverLookup) {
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
    goNextPage,
    goPrevPage,
    onUpdateSettings,
    triggerHoverScan,
  ]);

  const wheelLockRef = useRef(0);
  const handleWheel = (e: React.WheelEvent) => {
    if (pointerInPopupRef.current) return;
    const now = Date.now();
    if (now - wheelLockRef.current < 160) return;
    if (Math.abs(e.deltaY) < 10 && Math.abs(e.deltaX) < 10) return;
    wheelLockRef.current = now;
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (delta > 0) goNextPage();
    else goPrevPage();
  };

  const handleContentClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    const mark = target?.closest('mark[data-gr-key]') as HTMLElement | null;
    if (mark && mark.dataset.grKey) {
      e.stopPropagation();
      setHoverPopup(null);
      lastScannedSliceRef.current = '';
      setActiveGrammarKey(mark.dataset.grKey);
      setSidebarTab('grammar');
      if (isMobile) {
        setMobileAnalysisOpen(true);
      } else if (!settings.sidebarOpen) {
        onUpdateSettings({ sidebarOpen: true });
      }
      return;
    }

    // Fushi-style One-Tap Word Lookup on Mobile/Android!
    if (isMobile && vocabReady && contentRef.current) {
      const selText = window.getSelection()?.toString().trim() || '';
      if (selText.length > 0) return; // Don't hijack active drag selection

      const scan = scanTextAtPoint(e.clientX, e.clientY, contentRef.current, 24);
      if (scan && scan.textSlice) {
        const seq = ++hoverSeqRef.current;
        window.desktopApi
          .hoverLookup(scan.textSlice, scan.contextSentence)
          .then((res) => {
            if (seq !== hoverSeqRef.current) return;
            if (res.matches.length === 0 && !res.grammarHint) {
              setHoverPopup(null);
              return;
            }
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
        return;
      }
    }

    setHoverPopup(null);
    lastScannedSliceRef.current = '';
  };

  const handleCanvasTouchStart = (e: React.TouchEvent) => {
    if (!isMobile || e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      ts: Date.now(),
    };
  };

  const handleCanvasTouchEnd = (e: React.TouchEvent) => {
    if (!isMobile || !touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.ts;
    touchStartRef.current = null;

    if (dt < 550 && Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      // Swipe left/right respects Japanese Vertical RTL vs Horizontal LTR!
      if (dx < 0) {
        if (settings.writingMode === 'vertical') goPrevPage();
        else goNextPage();
      } else {
        if (settings.writingMode === 'vertical') goNextPage();
        else goPrevPage();
      }
    }
  };

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    resizingRef.current = true;
    const onMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const newWidth = Math.max(320, Math.min(760, window.innerWidth - ev.clientX));
      onUpdateSettings({ sidebarWidth: newWidth });
    };
    const onUp = () => {
      resizingRef.current = false;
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
    if (isMobile) {
      setMobileAnalysisOpen(true);
    } else if (!settings.sidebarOpen) {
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

          <button type="button" className="icon-btn" onClick={cycleTheme} title={t('themeLabel')}>
            {settings.theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          </button>

          <button type="button" className="icon-btn" onClick={onOpenSettings} title={t('settings')}>
            <Settings size={16} />
          </button>

          <button
            type="button"
            className={`btn btn-ghost btn-sm ${
              (isMobile ? mobileAnalysisOpen : settings.sidebarOpen) ? 'active' : ''
            }`}
            onClick={() => {
              if (isMobile) setMobileAnalysisOpen((v) => !v);
              else onUpdateSettings({ sidebarOpen: !settings.sidebarOpen });
            }}
            title={t('grammarPanel')}
          >
            {(isMobile ? mobileAnalysisOpen : settings.sidebarOpen) ? (
              <PanelRightClose size={16} />
            ) : (
              <PanelRightOpen size={16} />
            )}
            <span>{t('grammarPanel')}</span>
          </button>
        </div>
      </header>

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
                className="reader-canvas-wrap"
                onWheel={handleWheel}
                onMouseMove={handleReaderMouseMove}
                onMouseUp={handleReaderMouseUp}
                onTouchStart={handleCanvasTouchStart}
                onTouchEnd={handleCanvasTouchEnd}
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
                <div className="footer-info">
                  <span>
                    {t('chapterOf')} {chapterIndex + 1} / {epub?.chapters.length ?? 1}
                  </span>
                  <span className="dot">•</span>
                  <span>
                    {t('pageOf')} {pageIndex + 1} / {totalPages}
                  </span>
                </div>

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

                {isMobile ? (
                  <button
                    type="button"
                    className="m3-analysis-fab-pill"
                    onClick={() => setMobileAnalysisOpen(true)}
                  >
                    <Sparkles size={14} />
                    <span>
                      {t('tabGrammar')} ({analysis?.uniqueGrammarCount ?? 0}) •{' '}
                      {t('tabVocab')} ({vocabAnalysis?.totalUniqueVocab ?? 0}) • {t('tabTranslate')}
                    </span>
                  </button>
                ) : (
                  <div className="footer-chapter-title" title={t('shiftHoverHint')}>
                    {settings.shiftHoverLookup ? 'Shift + Hover = Vocab' : currentChapter?.title}
                  </div>
                )}
              </footer>
            </>
          )}
        </section>

        {/* Resizable Split Handle & Multi-Tab Analysis Sidebar (Desktop only; Mobile uses Fushi Bottom Sheet below) */}
        {!isMobile && settings.sidebarOpen && (
          <>
            <div className="split-resizer" onMouseDown={startSidebarResize} />
            <div className="sidebar-container" style={{ width: `${settings.sidebarWidth}px` }}>
              <div className="sidebar-shell">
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
                    onMineGrammar={(gp) =>
                      onMineCard({
                        kind: 'grammar',
                        sourceKey: `grammar:${gp.key}`,
                        expression: gp.headword,
                        reading: gp.reading,
                        jlpt: gp.jlpt,
                        meaning: gp.meaning,
                        sentenceJp: gp.sentenceJp,
                        bookTitle: epub?.title || book.title,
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
                    onSetVocabStatus={onSetVocabStatus}
                    onUpdateSettings={onUpdateSettings}
                    onMineVocab={(v: VocabEntryResult) =>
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

      {/* Fushi-Style Mobile Page Analysis Bottom Sheet (Grammar/Quiz | Vocab JLPT | Dịch VI-EN) */}
      {isMobile && (
        <MobileBottomSheet
          open={mobileAnalysisOpen}
          initialDetent="expanded"
          onClose={() => setMobileAnalysisOpen(false)}
          title={
            <div className="m3-sheet-tabs-inline">
              <button
                type="button"
                className={`m3-sheet-tab-chip ${sidebarTab === 'grammar' ? 'active' : ''}`}
                onClick={() => setSidebarTab('grammar')}
              >
                <Sparkles size={13} />
                <span>
                  {t('tabGrammar')} ({analysis?.uniqueGrammarCount ?? 0})
                </span>
              </button>
              <button
                type="button"
                className={`m3-sheet-tab-chip ${sidebarTab === 'vocab' ? 'active' : ''}`}
                onClick={() => setSidebarTab('vocab')}
              >
                <BookA size={13} />
                <span>
                  {t('tabVocab')} ({vocabAnalysis?.totalUniqueVocab ?? 0})
                </span>
              </button>
              <button
                type="button"
                className={`m3-sheet-tab-chip ${sidebarTab === 'translate' ? 'active' : ''}`}
                onClick={() => setSidebarTab('translate')}
              >
                <Languages size={13} />
                <span>{t('tabTranslate')}</span>
              </button>
            </div>
          }
        >
          <div className="m3-analysis-sheet-body">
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
                onMineGrammar={(gp) =>
                  onMineCard({
                    kind: 'grammar',
                    sourceKey: `grammar:${gp.key}`,
                    expression: gp.headword,
                    reading: gp.reading,
                    jlpt: gp.jlpt,
                    meaning: gp.meaning,
                    sentenceJp: gp.sentenceJp,
                    bookTitle: epub?.title || book.title,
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
                onSetVocabStatus={onSetVocabStatus}
                onUpdateSettings={onUpdateSettings}
                onMineVocab={(v: VocabEntryResult) =>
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
                onChangeTargetLang={(lang) => onUpdateSettings({ translationTargetLang: lang })}
              />
            )}
          </div>
        </MobileBottomSheet>
      )}

      {/* Floating Shift+Hover Popup (Desktop) OR Fushi One-Tap Lookup Bottom Sheet (Mobile) */}
      {hoverPopup && isMobile ? (
        <MobileBottomSheet
          open={Boolean(hoverPopup)}
          initialDetent="peek"
          onClose={() => {
            setHoverPopup(null);
            lastScannedSliceRef.current = '';
          }}
          title={
            <span className="popup-topbar-label">
              <Sparkles size={14} />
              <span>JMdict + Tatoeba + Pitch</span>
            </span>
          }
        >
          <HoverVocabPopup
            asSheet
            result={hoverPopup.result}
            anchorRect={hoverPopup.anchorRect}
            contextSentence={hoverPopup.contextSentence}
            settings={settings}
            vocabStatuses={vocabStatuses}
            minedKeys={minedKeys}
            onSetVocabStatus={onSetVocabStatus}
            onMineHoverMatch={(m: HoverLookupMatch, sentence: string) =>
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
              })
            }
            onOpenGrammar={(gKey) => {
              setActiveGrammarKey(gKey);
              setSidebarTab('grammar');
              setHoverPopup(null);
              setMobileAnalysisOpen(true);
            }}
            onTranslateSentence={handleTranslatePassage}
            onClose={() => {
              setHoverPopup(null);
              lastScannedSliceRef.current = '';
            }}
            onMouseEnter={() => {}}
            onMouseLeave={() => {}}
          />
        </MobileBottomSheet>
      ) : hoverPopup ? (
        <HoverVocabPopup
          result={hoverPopup.result}
          anchorRect={hoverPopup.anchorRect}
          contextSentence={hoverPopup.contextSentence}
          settings={settings}
          vocabStatuses={vocabStatuses}
          minedKeys={minedKeys}
          onSetVocabStatus={onSetVocabStatus}
          onMineHoverMatch={(m: HoverLookupMatch, sentence: string) =>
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
      ) : null}
    </div>
  );
};
