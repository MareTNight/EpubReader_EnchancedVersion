import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Flame,
  Gamepad2,
  Ghost,
  GraduationCap,
  Heart,
  HelpCircle,
  Keyboard,
  Lightbulb,
  ListChecks,
  Loader2,
  Music,
  PenTool,
  Play,
  PlusCircle,
  Puzzle,
  RotateCcw,
  Send,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  Volume2,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  BunproClozeQuestion,
  CompanionMood,
  GameGrammarItem,
  GameVocabItem,
  GrammarEntryDetail,
  JlptLevel,
  SrsCard,
  StudyStatus,
} from '../types';
import { playJapaneseAudio, stopJapaneseAudio } from '../utils/audioPlayer';
import {
  katakanaToHiragana,
  normalizeReadingAnswer,
  romajiToHiragana,
} from '../utils/romajiToKana';
import {
  buildConjugationDrillPool,
  evaluateBunproNearMiss,
  type ConjugationDrillQuestion,
} from '../utils/grammarConjugationDrill';
import { SpeakButton } from './SpeakButton';
import { BunproGrammarCard } from './BunproGrammarCard';
import { KanjiWritingPanel } from './KanjiWritingPanel';

interface MiniGamesViewProps {
  settings: AppSettings;
  initialGame?: GameId;
  initialSource?: SourceMode;
  studyStatuses?: Record<string, StudyStatus>;
  ankiAddedKeys?: Set<string>;
  ankiPendingKeys?: Set<string>;
  onSetStudyStatus?: (grammarKey: string, status: StudyStatus) => void;
  onBack: () => void;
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

export type GameId = 'hub' | 'cloze' | 'conjugate' | 'blitz' | 'pitch' | 'scramble' | 'sniper';
export type SourceMode = 'deck' | 'all' | 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
type PitchCategory = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';

interface ArcadeProfile {
  xp: number;
  bestCombo: number;
  highScores: Record<'cloze' | 'conjugate' | 'blitz' | 'pitch' | 'scramble' | 'sniper', number>;
}

const PROFILE_STORAGE_KEY = 'ttsu_arcade_profile_v1';

function loadProfile(): ArcadeProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ArcadeProfile>;
      return {
        xp: Number(p.xp) || 0,
        bestCombo: Number(p.bestCombo) || 0,
        highScores: {
          cloze: Number(p.highScores?.cloze) || 0,
          conjugate: Number(p.highScores?.conjugate) || 0,
          blitz: Number(p.highScores?.blitz) || 0,
          pitch: Number(p.highScores?.pitch) || 0,
          scramble: Number(p.highScores?.scramble) || 0,
          sniper: Number(p.highScores?.sniper) || 0,
        },
      };
    }
  } catch {
    // ignore
  }
  return {
    xp: 0,
    bestCombo: 0,
    highScores: { cloze: 0, conjugate: 0, blitz: 0, pitch: 0, scramble: 0, sniper: 0 },
  };
}

function saveProfile(p: ArcadeProfile) {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(p));
  } catch {
    // ignore
  }
}

function splitMorae(reading: string): string[] {
  const small = new Set([
    'ゃ', 'ゅ', 'ょ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ',
    'ャ', 'ュ', 'ョ', 'ァ', 'ィ', 'ゥ', 'ェ', 'ォ',
  ]);
  const out: string[] = [];
  for (const ch of reading) {
    if (small.has(ch) && out.length > 0) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

function classifyPitch(reading: string, downstep: number): PitchCategory {
  const n = splitMorae(reading).length;
  if (downstep === 0) return 'heiban';
  if (downstep === 1) return 'atamadaka';
  if (n > 0 && downstep >= n) return 'odaka';
  return 'nakadaka';
}

function shuffleArr<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

interface FallingWord {
  uid: number;
  item: GameVocabItem;
  xPct: number;
  yPct: number;
  speed: number;
}

interface ScramblePuzzle {
  sentence: string;
  translation: string;
  targetWord: string;
  reading?: string;
  jlpt: JlptLevel;
  meaning: string;
  chunks: string[];
  scrambled: Array<{ id: number; text: string }>;
}

interface SniperQuestion {
  item: GameGrammarItem;
  promptIsMeaning: boolean;
  options: GameGrammarItem[];
}

export const MiniGamesView: React.FC<MiniGamesViewProps> = ({
  settings,
  initialGame,
  initialSource,
  studyStatuses,
  ankiAddedKeys,
  ankiPendingKeys,
  onSetStudyStatus,
  onBack,
  onMineCard,
  onCompanionReact,
}) => {
  const isVi = settings.language === 'vi';
  const ankiEnabled = Boolean(settings.ankiConnect?.enabled);

  const [game, setGame] = useState<GameId>(initialGame || 'hub');
  const [source, setSource] = useState<SourceMode>(initialSource || 'all');
  const [profile, setProfile] = useState<ArcadeProfile>(() => loadProfile());
  const [loadingPool, setLoadingPool] = useState(false);

  const [deckCards, setDeckCards] = useState<SrsCard[]>([]);
  const [vocabPool, setVocabPool] = useState<GameVocabItem[]>([]);
  const [grammarPool, setGrammarPool] = useState<GameGrammarItem[]>([]);

  // Shared XP/High-score updater
  const recordPoints = useCallback(
    (
      gameKey: 'cloze' | 'conjugate' | 'blitz' | 'pitch' | 'scramble' | 'sniper',
      score: number,
      combo: number,
      xpGain: number
    ) => {
      setProfile((prev) => {
        const next: ArcadeProfile = {
          xp: prev.xp + xpGain,
          bestCombo: Math.max(prev.bestCombo, combo),
          highScores: {
            ...prev.highScores,
            [gameKey]: Math.max(prev.highScores[gameKey], score),
          },
        };
        saveProfile(next);
        return next;
      });
    },
    []
  );

  // Load user's SRS cards + offline dictionary pool whenever source changes
  const reloadPools = useCallback(async (src: SourceMode) => {
    setLoadingPool(true);
    try {
      const [cards, pool] = await Promise.all([
        window.desktopApi.srsGetCards(),
        window.desktopApi.gamesGetPool({
          jlpt: src === 'deck' ? 'all' : src,
          limit: 60,
        }),
      ]);
      setDeckCards(cards);

      if (src === 'deck' && cards.length >= 4) {
        const deckVocab: GameVocabItem[] = cards
          .filter((c) => c.kind === 'vocab' && c.reading && c.expression)
          .map((c) => ({
            id: c.id,
            headword: c.expression,
            reading: c.reading,
            jlpt: c.jlpt,
            pitch: c.pitch || [],
            meaning: c.meaning,
            exampleJp: c.sentenceJp || c.extraExamples?.[0]?.jp,
            exampleEn: c.sentenceVi || c.sentenceEn || c.extraExamples?.[0]?.en,
          }));
        const deckGrammar: GameGrammarItem[] = cards
          .filter((c) => c.kind === 'grammar' && c.meaning)
          .map((c) => ({
            key: c.sourceKey.replace(/^grammar:/, ''),
            headword: c.expression,
            reading: c.reading,
            jlpt: c.jlpt,
            shortMeaning: c.meaning,
          }));
        setVocabPool(deckVocab.length >= 4 ? deckVocab : pool.vocab);
        setGrammarPool(deckGrammar.length >= 4 ? deckGrammar : pool.grammar);
      } else {
        setVocabPool(pool.vocab);
        setGrammarPool(pool.grammar);
      }
    } finally {
      setLoadingPool(false);
    }
  }, []);

  useEffect(() => {
    reloadPools(source).catch(console.error);
  }, [source, reloadPools]);

  useEffect(() => {
    return () => stopJapaneseAudio();
  }, []);

  const level = Math.floor(profile.xp / 250) + 1;
  const xpInLevel = profile.xp % 250;

  // =========================================================================
  // GAME 0 (FEATURED): 🎓 BUNPRO CLOZE DRILL (Ghost Retry + Smart Orange Shake + Furigana + Formula Drawer)
  // =========================================================================
  const [clozeQueue, setClozeQueue] = useState<Array<BunproClozeQuestion & { isGhost?: boolean }>>([]);
  const [clozeIdx, setClozeIdx] = useState(0);
  const [clozeLoading, setClozeLoading] = useState(false);
  const [clozeChoiceMode, setClozeChoiceMode] = useState(false);
  const [clozeSkipKnown, setClozeSkipKnown] = useState(false);
  const [clozeShowFuri, setClozeShowFuri] = useState(true);
  const [clozeFuriParts, setClozeFuriParts] = useState<{ before: string; after: string } | null>(null);
  const [clozeInput, setClozeInput] = useState('');
  const [clozeHintLevel, setClozeHintLevel] = useState<0 | 1 | 2>(0);
  const [clozeResult, setClozeResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [clozeNearMiss, setClozeNearMiss] = useState<string | null>(null);
  const [clozePickedChoice, setClozePickedChoice] = useState<string | null>(null);
  const [clozeScore, setClozeScore] = useState(0);
  const [clozeCombo, setClozeCombo] = useState(0);
  const [clozeCorrect, setClozeCorrect] = useState(0);
  const [clozeMissed, setClozeMissed] = useState<BunproClozeQuestion[]>([]);
  const [clozeViMap, setClozeViMap] = useState<Record<string, string>>({});
  const [clozeTranslatingVi, setClozeTranslatingVi] = useState(false);
  const [clozeDetailOpen, setClozeDetailOpen] = useState(false);
  const [clozeDetailData, setClozeDetailData] = useState<GrammarEntryDetail | null>(null);
  const [clozeDetailLoading, setClozeDetailLoading] = useState(false);
  const clozeInputRef = useRef<HTMLInputElement | null>(null);

  const startBunproCloze = useCallback(
    async (overrideSrc?: SourceMode, overrideSkipKnown?: boolean) => {
      stopJapaneseAudio();
      const targetSrc = overrideSrc ?? source;
      const shouldSkipKnown = overrideSkipKnown ?? clozeSkipKnown;
      setClozeLoading(true);
      setClozeIdx(0);
      setClozeInput('');
      setClozeHintLevel(0);
      setClozeResult('idle');
      setClozeNearMiss(null);
      setClozeDetailOpen(false);
      setClozeDetailData(null);
      setClozePickedChoice(null);
      setClozeScore(0);
      setClozeCombo(0);
      setClozeCorrect(0);
      setClozeMissed([]);
      try {
        const knownSet =
          shouldSkipKnown && studyStatuses
            ? new Set(
                Object.entries(studyStatuses)
                  .filter(([, st]) => st === 'known')
                  .map(([k]) => k)
              )
            : null;
        const deckGrammarKeys =
          targetSrc === 'deck'
            ? deckCards
                .filter((c) => c.kind === 'grammar')
                .map((c) => c.sourceKey.replace(/^grammar:/, ''))
            : [];
        const qs = await window.desktopApi.getBunproClozePool({
          jlpt: targetSrc === 'deck' ? 'all' : targetSrc,
          limit: shouldSkipKnown ? 32 : 12,
          keys: deckGrammarKeys.length >= 3 ? deckGrammarKeys : undefined,
        });
        const filtered = knownSet ? qs.filter((q) => !knownSet.has(q.grammarKey)) : qs;
        setClozeQueue((filtered.length > 0 ? filtered : qs).slice(0, 12));
        setTimeout(() => clozeInputRef.current?.focus(), 80);
      } catch (err) {
        console.error('[BunproCloze] load failed:', err);
        setClozeQueue([]);
      } finally {
        setClozeLoading(false);
      }
    },
    [source, clozeSkipKnown, studyStatuses, deckCards]
  );

  // Auto-launch if opened directly into Bunpro Cloze from JLPT Grammar Library
  const didAutoStartClozeRef = useRef(false);
  useEffect(() => {
    if (initialGame === 'cloze' && !didAutoStartClozeRef.current) {
      didAutoStartClozeRef.current = true;
      startBunproCloze(initialSource || 'all');
    }
  }, [initialGame, initialSource, startBunproCloze]);

  const currentCloze = clozeQueue[clozeIdx] ?? null;
  const clozeDone = !clozeLoading && clozeQueue.length > 0 && clozeIdx >= clozeQueue.length;

  const clozeChoices = useMemo(() => {
    if (!currentCloze) return [];
    const seen = new Set<string>([currentCloze.blankAnswer]);
    const opts: string[] = [currentCloze.blankAnswer];
    for (const d of currentCloze.distractors) {
      const clean = d.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        opts.push(clean);
      }
      if (opts.length >= 4) break;
    }
    return shuffleArr(opts);
  }, [currentCloze?.id, clozeIdx]);

  const clozeSplit = useMemo(() => {
    if (!currentCloze) return { before: '', after: '' };
    const idx = currentCloze.clozePrompt.indexOf('［　　　］');
    if (idx >= 0) {
      return {
        before: currentCloze.clozePrompt.slice(0, idx),
        after: currentCloze.clozePrompt.slice(idx + '［　　　］'.length),
      };
    }
    const ansIdx = currentCloze.sentenceJp.indexOf(currentCloze.blankAnswer);
    if (ansIdx >= 0) {
      return {
        before: currentCloze.sentenceJp.slice(0, ansIdx),
        after: currentCloze.sentenceJp.slice(ansIdx + currentCloze.blankAnswer.length),
      };
    }
    return { before: currentCloze.clozePrompt, after: '' };
  }, [currentCloze]);

  // Build live Kuromoji Ruby Furigana on before/after slices of the Cloze sentence
  useEffect(() => {
    if (!currentCloze || !clozeShowFuri || !window.desktopApi.buildSentenceFurigana) {
      setClozeFuriParts(null);
      return;
    }
    let cancelled = false;
    Promise.all([
      clozeSplit.before
        ? window.desktopApi.buildSentenceFurigana(clozeSplit.before)
        : Promise.resolve({ rubyHtml: '', ankiBracket: '' }),
      clozeSplit.after
        ? window.desktopApi.buildSentenceFurigana(clozeSplit.after)
        : Promise.resolve({ rubyHtml: '', ankiBracket: '' }),
    ])
      .then(([b, a]) => {
        if (!cancelled) setClozeFuriParts({ before: b.rubyHtml, after: a.rubyHtml });
      })
      .catch(() => {
        if (!cancelled) setClozeFuriParts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentCloze?.id, clozeIdx, clozeShowFuri, clozeSplit.before, clozeSplit.after]);

  const toggleClozeDetailDrawer = useCallback(async () => {
    if (!currentCloze) return;
    if (clozeDetailOpen) {
      setClozeDetailOpen(false);
      return;
    }
    setClozeDetailOpen(true);
    if (clozeDetailData?.key === currentCloze.grammarKey) return;
    setClozeDetailLoading(true);
    try {
      const d = await window.desktopApi.getGrammarDetail(currentCloze.grammarKey);
      setClozeDetailData(d);
    } catch {
      setClozeDetailData(null);
    } finally {
      setClozeDetailLoading(false);
    }
  }, [currentCloze, clozeDetailOpen, clozeDetailData?.key]);

  const evaluateClozeSubmission = useCallback(
    (rawSubmitted: string, fromChoice = false) => {
      if (!currentCloze || clozeResult !== 'idle') return;
      const trimmed = rawSubmitted.trim();
      if (!trimmed) return;
      if (fromChoice) setClozePickedChoice(trimmed);

      const normSub = normalizeReadingAnswer(trimmed);
      const isHit = currentCloze.acceptedAnswers.some((acc) => {
        const a = acc.trim();
        if (!a) return false;
        return (
          a === trimmed ||
          katakanaToHiragana(a) === katakanaToHiragana(trimmed) ||
          normalizeReadingAnswer(a) === normSub
        );
      });

      if (isHit) {
        setClozeNearMiss(null);
        setClozeResult('correct');
        const nc = clozeCombo + 1;
        const hintPenalty = clozeHintLevel * 10;
        const pts = Math.max(15, 45 - hintPenalty) + nc * 5;
        const ns = clozeScore + pts;
        setClozeCombo(nc);
        setClozeScore(ns);
        setClozeCorrect((c) => c + 1);
        recordPoints('cloze', ns, nc, 18);
        if (nc === 3 || nc === 6 || nc === 10) {
          onCompanionReact(
            'happy',
            isVi
              ? `🎓 Bunpro Combo ×${nc}! Phản xạ ngữ pháp cực chuẩn!`
              : `🎓 Bunpro ${nc}x Combo! Crisp grammar recall!`
          );
        }
      } else {
        // Bunpro-style Orange "Almost there!" shake when typing a near-miss (1st retry chance!)
        if (!fromChoice) {
          const near = evaluateBunproNearMiss(
            trimmed,
            currentCloze.acceptedAnswers,
            currentCloze.blankAnswer
          );
          if (near.isNearMiss) {
            setClozeNearMiss(isVi ? near.messageVi : near.messageEn);
            window.setTimeout(() => clozeInputRef.current?.focus(), 40);
            return;
          }
        }
        setClozeNearMiss(null);
        setClozeResult('wrong');
        setClozeCombo(0);
        setClozeMissed((m) =>
          m.some((x) => x.grammarKey === currentCloze.grammarKey) ? m : [...m, currentCloze]
        );
        // Ghost Retry: re-queue wrong question at the end of the session (up to 2 retries per item)
        setClozeQueue((prev) => {
          const ghostCount = prev.filter(
            (q) => q.grammarKey === currentCloze.grammarKey && q.isGhost
          ).length;
          if (ghostCount >= 2) return prev;
          return [
            ...prev,
            {
              ...currentCloze,
              id: `${currentCloze.id}-ghost-${prev.length}`,
              isGhost: true,
            },
          ];
        });
      }
    },
    [
      currentCloze,
      clozeResult,
      clozeCombo,
      clozeHintLevel,
      clozeScore,
      isVi,
      onCompanionReact,
      recordPoints,
    ]
  );

  const nextClozeQuestion = useCallback(() => {
    stopJapaneseAudio();
    setClozeIdx((i) => i + 1);
    setClozeInput('');
    setClozeHintLevel(0);
    setClozeResult('idle');
    setClozeNearMiss(null);
    setClozeDetailOpen(false);
    setClozeDetailData(null);
    setClozePickedChoice(null);
    setTimeout(() => clozeInputRef.current?.focus(), 60);
  }, []);

  // =========================================================================
  // GAME 0B: 🔧 CONJUGATION & FORMULA CONNECT DRILL (Chia & nối từ vào công thức)
  // =========================================================================
  const [conjQueue, setConjQueue] = useState<Array<ConjugationDrillQuestion & { isGhost?: boolean }>>([]);
  const [conjIdx, setConjIdx] = useState(0);
  const [conjChoiceMode, setConjChoiceMode] = useState(false);
  const [conjInput, setConjInput] = useState('');
  const [conjShowFormula, setConjShowFormula] = useState(false);
  const [conjResult, setConjResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [conjNearMiss, setConjNearMiss] = useState<string | null>(null);
  const [conjScore, setConjScore] = useState(0);
  const [conjCombo, setConjCombo] = useState(0);
  const [conjCorrect, setConjCorrect] = useState(0);
  const [conjMissed, setConjMissed] = useState<ConjugationDrillQuestion[]>([]);
  const [conjWritingWord, setConjWritingWord] = useState<string | null>(null);
  const conjInputRef = useRef<HTMLInputElement | null>(null);

  const startConjugationDrill = useCallback(
    (overrideSrc?: SourceMode) => {
      stopJapaneseAudio();
      const src = overrideSrc ?? source;
      const pool = buildConjugationDrillPool(src === 'deck' ? 'all' : src, 12);
      setConjQueue(pool);
      setConjIdx(0);
      setConjInput('');
      setConjShowFormula(false);
      setConjResult('idle');
      setConjNearMiss(null);
      setConjScore(0);
      setConjCombo(0);
      setConjCorrect(0);
      setConjMissed([]);
      setConjWritingWord(null);
      setTimeout(() => conjInputRef.current?.focus(), 60);
    },
    [source]
  );

  const currentConj = conjQueue[conjIdx] ?? null;
  const conjDone = conjQueue.length > 0 && conjIdx >= conjQueue.length;

  const conjChoices = useMemo(() => {
    if (!currentConj) return [];
    return shuffleArr([currentConj.correctAnswer, ...currentConj.distractors.slice(0, 3)]);
  }, [currentConj?.id, conjIdx]);

  const evaluateConjSubmission = useCallback(
    (rawSubmitted: string, fromChoice = false) => {
      if (!currentConj || conjResult !== 'idle') return;
      const trimmed = rawSubmitted.trim();
      if (!trimmed) return;
      const normSub = normalizeReadingAnswer(trimmed);
      const isHit = currentConj.acceptedAnswers.some((acc) => {
        const a = acc.trim();
        return (
          a === trimmed ||
          katakanaToHiragana(a) === katakanaToHiragana(trimmed) ||
          normalizeReadingAnswer(a) === normSub
        );
      });

      if (isHit) {
        setConjNearMiss(null);
        setConjResult('correct');
        const nc = conjCombo + 1;
        const pts = (conjShowFormula ? 30 : 45) + nc * 5;
        const ns = conjScore + pts;
        setConjCombo(nc);
        setConjScore(ns);
        setConjCorrect((c) => c + 1);
        recordPoints('conjugate', ns, nc, 18);
        playJapaneseAudio(currentConj.correctAnswer).catch(() => {});
      } else {
        if (!fromChoice) {
          const near = evaluateBunproNearMiss(
            trimmed,
            currentConj.acceptedAnswers,
            currentConj.correctAnswer
          );
          if (near.isNearMiss) {
            setConjNearMiss(isVi ? near.messageVi : near.messageEn);
            window.setTimeout(() => conjInputRef.current?.focus(), 40);
            return;
          }
        }
        setConjNearMiss(null);
        setConjResult('wrong');
        setConjCombo(0);
        setConjMissed((m) =>
          m.some((x) => x.grammarKey === currentConj.grammarKey && x.baseWord === currentConj.baseWord)
            ? m
            : [...m, currentConj]
        );
        setConjQueue((prev) => {
          const ghostCount = prev.filter(
            (q) => q.grammarKey === currentConj.grammarKey && q.baseWord === currentConj.baseWord && q.isGhost
          ).length;
          if (ghostCount >= 2) return prev;
          return [
            ...prev,
            { ...currentConj, id: `${currentConj.id}-ghost-${prev.length}`, isGhost: true },
          ];
        });
      }
    },
    [currentConj, conjResult, conjCombo, conjShowFormula, conjScore, isVi, recordPoints]
  );

  const nextConjQuestion = useCallback(() => {
    stopJapaneseAudio();
    setConjIdx((i) => i + 1);
    setConjInput('');
    setConjShowFormula(false);
    setConjResult('idle');
    setConjNearMiss(null);
    setConjWritingWord(null);
    setTimeout(() => conjInputRef.current?.focus(), 60);
  }, []);

  // Keyboard shortcuts for Conjugation Connect Drill
  useEffect(() => {
    if (game !== 'conjugate' || !currentConj || conjDone) return;
    const onKey = (e: KeyboardEvent) => {
      if (conjResult !== 'idle' && e.key === 'Enter') {
        e.preventDefault();
        nextConjQuestion();
        return;
      }
      if (conjResult === 'idle' && conjChoiceMode && e.key >= '1' && e.key <= '4') {
        const opt = conjChoices[Number(e.key) - 1];
        if (opt) evaluateConjSubmission(opt, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, currentConj, conjDone, conjResult, conjChoiceMode, conjChoices, nextConjQuestion, evaluateConjSubmission]);

  const translateClozeSentenceVi = useCallback(async () => {
    if (!currentCloze || clozeTranslatingVi || clozeViMap[currentCloze.id]) return;
    setClozeTranslatingVi(true);
    try {
      const res = await window.desktopApi.translateParagraph(currentCloze.sentenceJp, 'vi');
      const viText = res.translatedVi || res.translatedText;
      if (viText) {
        setClozeViMap((prev) => ({ ...prev, [currentCloze.id]: viText }));
      }
    } catch {
      // ignore if offline
    } finally {
      setClozeTranslatingVi(false);
    }
  }, [currentCloze, clozeTranslatingVi, clozeViMap]);

  // Keyboard shortcuts for Bunpro Cloze Drill (1-4 in choice mode, Enter to advance)
  useEffect(() => {
    if (game !== 'cloze' || !currentCloze || clozeDone) return;
    const onKey = (e: KeyboardEvent) => {
      if (clozeResult !== 'idle' && e.key === 'Enter') {
        e.preventDefault();
        nextClozeQuestion();
        return;
      }
      if (clozeResult === 'idle' && clozeChoiceMode && e.key >= '1' && e.key <= '4') {
        const opt = clozeChoices[Number(e.key) - 1];
        if (opt) evaluateClozeSubmission(opt, true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    game,
    currentCloze,
    clozeDone,
    clozeResult,
    clozeChoiceMode,
    clozeChoices,
    nextClozeQuestion,
    evaluateClozeSubmission,
  ]);

  // =========================================================================
  // GAME 1: ⚔️ KANJI READING BLITZ (Typing Romaji->Kana OR 4-Choice Rush)
  // =========================================================================
  const [blitzActive, setBlitzActive] = useState(false);
  const [blitzOver, setBlitzOver] = useState(false);
  const [blitzChoiceMode, setBlitzChoiceMode] = useState(false);
  const [blitzWords, setBlitzWords] = useState<FallingWord[]>([]);
  const [blitzInput, setBlitzInput] = useState('');
  const [blitzScore, setBlitzScore] = useState(0);
  const [blitzCombo, setBlitzCombo] = useState(0);
  const [blitzLives, setBlitzLives] = useState(3);
  const [blitzMissed, setBlitzMissed] = useState<GameVocabItem[]>([]);
  const [blitzFlash, setBlitzFlash] = useState<string | null>(null);
  const blitzUidRef = useRef(1);
  const blitzInputRef = useRef<HTMLInputElement | null>(null);
  const blitzPoolRef = useRef<GameVocabItem[]>([]);
  blitzPoolRef.current = vocabPool;

  const startBlitz = () => {
    stopJapaneseAudio();
    setBlitzWords([]);
    setBlitzInput('');
    setBlitzScore(0);
    setBlitzCombo(0);
    setBlitzLives(3);
    setBlitzMissed([]);
    setBlitzOver(false);
    setBlitzFlash(null);
    setBlitzActive(true);
    setTimeout(() => blitzInputRef.current?.focus(), 60);
  };

  // Animation & Spawner loop for Kanji Blitz
  useEffect(() => {
    if (game !== 'blitz' || !blitzActive || blitzOver) return;
    let raf = 0;
    let lastTs = performance.now();
    let spawnAcc = 1800; // spawn first word quickly

    const tick = (now: number) => {
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      spawnAcc += dt * 1000;

      setBlitzWords((prev) => {
        const next: FallingWord[] = [];
        const dropped: GameVocabItem[] = [];
        for (const w of prev) {
          const ny = w.yPct + w.speed * dt;
          if (ny >= 88) {
            dropped.push(w.item);
          } else {
            next.push({ ...w, yPct: ny });
          }
        }

        if (dropped.length > 0) {
          setBlitzCombo(0);
          setBlitzMissed((m) => [...m, ...dropped]);
          setBlitzLives((hp) => {
            const left = Math.max(0, hp - dropped.length);
            if (left === 0) {
              setBlitzActive(false);
              setBlitzOver(true);
            }
            return left;
          });
        }

        const spawnInterval = Math.max(1350, 2600 - Math.min(1100, blitzScore * 2));
        if (spawnAcc >= spawnInterval && next.length < 4 && blitzPoolRef.current.length > 0) {
          spawnAcc = 0;
          const activeIds = new Set(next.map((n) => n.item.id));
          const candidates = blitzPoolRef.current.filter((v) => !activeIds.has(v.id));
          const pick =
            candidates[Math.floor(Math.random() * candidates.length)] || blitzPoolRef.current[0];
          next.push({
            uid: blitzUidRef.current++,
            item: pick,
            xPct: 12 + Math.random() * 68,
            yPct: 0,
            speed: 7.5 + Math.random() * 3.8 + Math.min(6, blitzScore / 180),
          });
        }
        return next;
      });

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [game, blitzActive, blitzOver, blitzScore]);

  const hitBlitzWord = useCallback(
    (target: FallingWord) => {
      setBlitzWords((prev) => prev.filter((w) => w.uid !== target.uid));
      setBlitzInput('');
      setBlitzCombo((c) => {
        const nc = c + 1;
        const mult = nc >= 10 ? 5 : nc >= 5 ? 3 : nc >= 3 ? 2 : 1;
        const pts = 25 * mult;
        setBlitzScore((sc) => {
          const ns = sc + pts;
          recordPoints('blitz', ns, nc, 10);
          return ns;
        });
        if (nc === 5 || nc === 10) {
          onCompanionReact(
            'happy',
            isVi ? `🔥 Combo ×${nc}! Tốc độ đọc Kanji quá đỉnh!` : `🔥 ${nc}x Combo! Insane reading speed!`
          );
        }
        return nc;
      });
      setBlitzFlash(`${target.item.headword} 【${target.item.reading}】 +OK!`);
      playJapaneseAudio(target.item.headword, {
        reading: target.item.reading,
        isSingleWord: true,
      }).catch(() => {});
    },
    [isVi, onCompanionReact, recordPoints]
  );

  const handleBlitzInputChange = (val: string) => {
    const converted = romajiToHiragana(val, false);
    setBlitzInput(converted);
    const normLive = normalizeReadingAnswer(converted);
    if (!normLive) return;
    const hit = blitzWords.find((w) => katakanaToHiragana(w.item.reading) === normLive);
    if (hit) {
      hitBlitzWord(hit);
    }
  };

  // Bottom-most target word for 4-choice blitz mode
  const lowestBlitzWord = useMemo(() => {
    if (blitzWords.length === 0) return null;
    return [...blitzWords].sort((a, b) => b.yPct - a.yPct)[0];
  }, [blitzWords]);

  const blitzChoiceOptions = useMemo(() => {
    if (!lowestBlitzWord) return [];
    const distractors = shuffleArr(
      vocabPool.filter((v) => v.reading !== lowestBlitzWord.item.reading)
    )
      .slice(0, 3)
      .map((v) => v.reading);
    return shuffleArr([lowestBlitzWord.item.reading, ...distractors]);
  }, [lowestBlitzWord?.uid, vocabPool]);

  // =========================================================================
  // GAME 2: 🎵 PITCH ACCENT DOJO (Tokyo Pitch Ear-Training)
  // =========================================================================
  const [pitchQueue, setPitchQueue] = useState<GameVocabItem[]>([]);
  const [pitchIdx, setPitchIdx] = useState(0);
  const [pitchPicked, setPitchPicked] = useState<PitchCategory | null>(null);
  const [pitchScore, setPitchScore] = useState(0);
  const [pitchCombo, setPitchCombo] = useState(0);
  const [pitchCorrect, setPitchCorrect] = useState(0);
  const [pitchMissed, setPitchMissed] = useState<GameVocabItem[]>([]);

  const startPitchDojo = async () => {
    stopJapaneseAudio();
    const withPitch = vocabPool.filter((v) => v.pitch && v.pitch.length > 0 && v.reading.length >= 2);
    let q = shuffleArr(withPitch).slice(0, 10);
    if (q.length < 6) {
      const fresh = await window.desktopApi.gamesGetPool({
        jlpt: source === 'deck' ? 'all' : source,
        limit: 24,
        requirePitch: true,
      });
      q = shuffleArr(fresh.vocab).slice(0, 10);
    }
    setPitchQueue(q);
    setPitchIdx(0);
    setPitchPicked(null);
    setPitchScore(0);
    setPitchCombo(0);
    setPitchCorrect(0);
    setPitchMissed([]);
    if (q[0]) {
      playJapaneseAudio(q[0].headword, { reading: q[0].reading, isSingleWord: true }).catch(() => {});
    }
  };

  const currentPitchItem = pitchQueue[pitchIdx] ?? null;
  const pitchDone = pitchQueue.length > 0 && pitchIdx >= pitchQueue.length;

  const handlePitchGuess = (cat: PitchCategory) => {
    if (!currentPitchItem || pitchPicked) return;
    setPitchPicked(cat);
    const actual = classifyPitch(currentPitchItem.reading, currentPitchItem.pitch[0]);
    if (cat === actual) {
      const nc = pitchCombo + 1;
      const ns = pitchScore + 30 + nc * 5;
      setPitchCombo(nc);
      setPitchScore(ns);
      setPitchCorrect((c) => c + 1);
      recordPoints('pitch', ns, nc, 15);
    } else {
      setPitchCombo(0);
      setPitchMissed((m) => [...m, currentPitchItem]);
    }
  };

  const nextPitchQuestion = () => {
    const nextI = pitchIdx + 1;
    setPitchIdx(nextI);
    setPitchPicked(null);
    const nextItem = pitchQueue[nextI];
    if (nextItem) {
      playJapaneseAudio(nextItem.headword, {
        reading: nextItem.reading,
        isSingleWord: true,
      }).catch(() => {});
    }
  };

  // =========================================================================
  // GAME 3: 🧩 SENTENCE SCRAMBLE (Light Novel / Tatoeba Phrase Builder)
  // =========================================================================
  const [scramblePuzzles, setScramblePuzzles] = useState<ScramblePuzzle[]>([]);
  const [scrambleIdx, setScrambleIdx] = useState(0);
  const [placedTileIds, setPlacedTileIds] = useState<number[]>([]);
  const [scrambleStatus, setScrambleStatus] = useState<'playing' | 'correct' | 'wrong'>('playing');
  const [scrambleScore, setScrambleScore] = useState(0);
  const [scrambleCombo, setScrambleCombo] = useState(0);

  const startScramble = async () => {
    stopJapaneseAudio();
    let pool = vocabPool.filter((v) => v.exampleJp && v.exampleJp.length >= 10 && v.exampleJp.length <= 46);
    if (pool.length < 5) {
      const fresh = await window.desktopApi.gamesGetPool({
        jlpt: source === 'deck' ? 'all' : source,
        limit: 24,
        requireExamples: true,
      });
      pool = fresh.vocab.filter((v) => v.exampleJp && v.exampleJp.length >= 10 && v.exampleJp.length <= 46);
    }
    const picked = shuffleArr(pool).slice(0, 8);
    const built: ScramblePuzzle[] = [];
    for (const item of picked) {
      const sent = (item.exampleJp || '').trim();
      const chunks = await window.desktopApi.gamesChunkSentence(sent);
      if (chunks.length >= 3 && chunks.length <= 8) {
        const indexed = chunks.map((text, idx) => ({ id: idx, text }));
        let scrambled = shuffleArr(indexed);
        if (scrambled.every((t, i) => t.id === i) && scrambled.length > 1) {
          [scrambled[0], scrambled[1]] = [scrambled[1], scrambled[0]];
        }
        built.push({
          sentence: sent,
          translation: item.exampleEn || item.meaning,
          targetWord: item.headword,
          reading: item.reading,
          jlpt: item.jlpt,
          meaning: item.meaning,
          chunks,
          scrambled,
        });
      }
    }
    setScramblePuzzles(built);
    setScrambleIdx(0);
    setPlacedTileIds([]);
    setScrambleStatus('playing');
    setScrambleScore(0);
    setScrambleCombo(0);
  };

  const currentPuzzle = scramblePuzzles[scrambleIdx] ?? null;
  const scrambleDone = scramblePuzzles.length > 0 && scrambleIdx >= scramblePuzzles.length;

  const checkScrambleAnswer = (ids: number[]) => {
    if (!currentPuzzle) return;
    const builtStr = ids.map((id) => currentPuzzle.chunks[id]).join('');
    const targetStr = currentPuzzle.chunks.join('');
    if (builtStr === targetStr) {
      setScrambleStatus('correct');
      const nc = scrambleCombo + 1;
      const ns = scrambleScore + 50 + nc * 10;
      setScrambleCombo(nc);
      setScrambleScore(ns);
      recordPoints('scramble', ns, nc, 20);
      playJapaneseAudio(currentPuzzle.sentence).catch(() => {});
    } else {
      setScrambleStatus('wrong');
      setScrambleCombo(0);
    }
  };

  // =========================================================================
  // GAME 4: ⚡ GRAMMAR SNIPER (60s JLPT Grammar Blitz)
  // =========================================================================
  const [sniperRunning, setSniperRunning] = useState(false);
  const [sniperOver, setSniperOver] = useState(false);
  const [sniperTimeLeft, setSniperTimeLeft] = useState(60);
  const [sniperQuestion, setSniperQuestion] = useState<SniperQuestion | null>(null);
  const [sniperFeedback, setSniperFeedback] = useState<'none' | 'hit' | 'miss'>('none');
  const [sniperScore, setSniperScore] = useState(0);
  const [sniperCombo, setSniperCombo] = useState(0);
  const [sniperHits, setSniperHits] = useState(0);
  const [sniperTotal, setSniperTotal] = useState(0);
  const [sniperMissed, setSniperMissed] = useState<GameGrammarItem[]>([]);

  const makeNextSniperQ = useCallback(
    (pool: GameGrammarItem[]): SniperQuestion | null => {
      if (pool.length < 4) return null;
      const shuffled = shuffleArr(pool);
      const item = shuffled[0];
      const sameTier = shuffled.slice(1).filter((g) => g.jlpt === item.jlpt && g.key !== item.key);
      const distractors = [...sameTier, ...shuffled.slice(1)]
        .filter((g, idx, arr) => g.key !== item.key && arr.findIndex((x) => x.key === g.key) === idx)
        .slice(0, 3);
      return {
        item,
        promptIsMeaning: Math.random() > 0.35,
        options: shuffleArr([item, ...distractors]),
      };
    },
    []
  );

  const startSniper = () => {
    stopJapaneseAudio();
    setSniperScore(0);
    setSniperCombo(0);
    setSniperHits(0);
    setSniperTotal(0);
    setSniperMissed([]);
    setSniperTimeLeft(60);
    setSniperFeedback('none');
    setSniperOver(false);
    setSniperQuestion(makeNextSniperQ(grammarPool));
    setSniperRunning(true);
  };

  useEffect(() => {
    if (game !== 'sniper' || !sniperRunning || sniperOver) return;
    const timer = window.setInterval(() => {
      setSniperTimeLeft((t) => {
        if (t <= 1) {
          setSniperRunning(false);
          setSniperOver(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [game, sniperRunning, sniperOver]);

  const answerSniper = useCallback(
    (choice: GameGrammarItem) => {
      if (!sniperQuestion || !sniperRunning || sniperFeedback !== 'none') return;
      setSniperTotal((t) => t + 1);
      if (choice.key === sniperQuestion.item.key) {
        setSniperFeedback('hit');
        const nc = sniperCombo + 1;
        const ns = sniperScore + 30 + nc * 5;
        setSniperCombo(nc);
        setSniperScore(ns);
        setSniperHits((h) => h + 1);
        recordPoints('sniper', ns, nc, 12);
      } else {
        setSniperFeedback('miss');
        setSniperCombo(0);
        setSniperMissed((m) =>
          m.some((x) => x.key === sniperQuestion.item.key) ? m : [...m, sniperQuestion.item]
        );
      }
      window.setTimeout(() => {
        setSniperFeedback('none');
        setSniperQuestion(makeNextSniperQ(grammarPool));
      }, 420);
    },
    [
      sniperQuestion,
      sniperRunning,
      sniperFeedback,
      sniperCombo,
      sniperScore,
      grammarPool,
      makeNextSniperQ,
      recordPoints,
    ]
  );

  // Keyboard shortcuts 1-4 for Grammar Sniper
  useEffect(() => {
    if (game !== 'sniper' || !sniperRunning || !sniperQuestion) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '1' && e.key <= '4') {
        const opt = sniperQuestion.options[Number(e.key) - 1];
        if (opt) answerSniper(opt);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, sniperRunning, sniperQuestion, answerSniper]);

  const enterGame = (id: GameId) => {
    stopJapaneseAudio();
    setGame(id);
    if (id === 'cloze') startBunproCloze();
    else if (id === 'conjugate') startConjugationDrill();
    else if (id === 'blitz') startBlitz();
    else if (id === 'pitch') startPitchDojo();
    else if (id === 'scramble') startScramble();
    else if (id === 'sniper') startSniper();
  };

  return (
    <div className="arcade-shell">
      <header className="srs-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              stopJapaneseAudio();
              if (game !== 'hub') setGame('hub');
              else onBack();
            }}
          >
            <ArrowLeft size={16} />
            <span>{game !== 'hub' ? (isVi ? 'Sảnh Mini-Games' : 'Arcade Hub') : isVi ? 'Quay lại' : 'Back'}</span>
          </button>
          <div className="srs-brand-title">
            <Gamepad2 size={18} />
            <span>Immersion Arcade</span>
          </div>
        </div>

        <div className="arcade-source-bar">
          <span className="muted-note" style={{ fontSize: 12 }}>
            {isVi ? 'Nguồn từ:' : 'Pool:'}
          </span>
          <select
            className="select-input"
            value={source}
            onChange={(e) => setSource(e.target.value as SourceMode)}
            style={{ padding: '4px 10px', fontSize: 12.5 }}
          >
            <option value="all">{isVi ? 'Tất cả JLPT (219k JMdict)' : 'All JLPT (219k JMdict)'}</option>
            <option value="deck">
              {isVi ? `Thẻ SRS Deck của tôi (${deckCards.length})` : `My SRS Deck (${deckCards.length})`}
            </option>
            <option value="N5">JLPT N5</option>
            <option value="N4">JLPT N4</option>
            <option value="N3">JLPT N3</option>
            <option value="N2">JLPT N2</option>
            <option value="N1">JLPT N1</option>
          </select>
        </div>

        <div className="arcade-xp-hud">
          <span className="arcade-lvl-badge">Lv.{level}</span>
          <div className="arcade-xp-bar" title={`${xpInLevel} / 250 XP`}>
            <div className="arcade-xp-fill" style={{ width: `${Math.round((xpInLevel / 250) * 100)}%` }} />
          </div>
          <span className="arcade-stat-pill">
            <Flame size={13} /> Max {profile.bestCombo}x
          </span>
        </div>
      </header>

      <main className="arcade-main">
        {/* ======================== HUB ======================== */}
        {game === 'hub' && (
          <div className="arcade-hub">
            <div className="arcade-hero">
              <h2>
                <Sparkles size={22} />
                <span>
                  {isVi
                    ? 'Luyện phản xạ tiếng Nhật cực vui — không nhàm chán!'
                    : 'Japanese Immersion Mini-Games Arcade'}
                </span>
              </h2>
              <p className="muted-note">
                {isVi
                  ? 'Dữ liệu lấy trực tiếp từ thẻ SRS Deck bạn đã mine + 219.000 từ JMdict + Kanjium Pitch Accent + 7.795 ngữ pháp Bee\'s Grammar (100% offline). Gặp từ chưa thuộc bấm + Deck hoặc + Anki ngay!'
                  : 'Powered by your mined SRS Deck + offline 219k JMdict + Kanjium Pitch Accent + 7,795 Bee\'s Grammar points. Mine any missed word straight to Deck or Anki!'}
              </p>
            </div>

            <div className="arcade-grid">
              <div
                className="arcade-card arcade-card-cloze arcade-card-featured"
                onClick={() => enterGame('cloze')}
              >
                <div className="arcade-card-icon">
                  <GraduationCap size={28} />
                </div>
                <div className="arcade-card-body">
                  <div className="arcade-featured-head">
                    <h3>Bunpro Cloze Drill (JLPT N5–N1)</h3>
                    <span className="arcade-new-pill">BUNPRO STYLE</span>
                  </div>
                  <p>
                    {isVi
                      ? 'Điền mẫu ngữ pháp vào chỗ trống ［　　　］ trong câu ví dụ thực tế của Bunpro & DoJG! Gõ Romaji tự đổi Hiragana hoặc chọn 4 đáp án, kèm gợi ý 2 tầng (nghĩa + cấu trúc → dịch câu) và đồng bộ trực tiếp vào JLPT Library / Deck / Anki.'
                      : 'Authentic Bunpro fill-in-the-blank grammar drills from Bunpro & DoJG real sentences! Type Romaji→Hiragana or pick 4 choices with 2-tier hints and 1-tap sync to JLPT Library, SRS Deck & Anki.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.cloze}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Luyện Bunpro Cloze' : 'Start Cloze Drill'}
                    </span>
                  </div>
                </div>
              </div>

              <div
                className="arcade-card arcade-card-conjugate"
                onClick={() => enterGame('conjugate')}
              >
                <div className="arcade-card-icon">
                  <Wrench size={26} />
                </div>
                <div className="arcade-card-body">
                  <div className="arcade-featured-head">
                    <h3>{isVi ? 'Luyện Chia & Nối Công Thức' : 'Conjugation & Connect Drill'}</h3>
                    <span className="arcade-new-pill conj-pill">NEW</span>
                  </div>
                  <p>
                    {isVi
                      ? 'Luyện ghép từ vựng thông dụng (食べる・行く・静か・雨...) vào công thức JLPT N5–N1! Bắt trọn lỗi hay quên な/の/nhóm động từ kèm giải thích từng bước & Ghost Retry.'
                      : 'Practice conjugating high-frequency Japanese words directly into JLPT N5–N1 formulas with smart learner-trap choices, orange near-miss hints & step-by-step explanations.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.conjugate}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Luyện chia công thức' : 'Start Drill'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="arcade-card arcade-card-blitz" onClick={() => enterGame('blitz')}>
                <div className="arcade-card-icon">
                  <Swords size={26} />
                </div>
                <div className="arcade-card-body">
                  <h3>Kanji Reading Blitz</h3>
                  <p>
                    {isVi
                      ? 'Mưa Kanji tốc độ! Gõ trực tiếp Romaji tự đổi Hiragana (không cần chuyển bộ gõ) hoặc chọn nhanh 4 đáp án trước khi rơi chạm đáy.'
                      : 'Fast falling Kanji! Type Romaji (auto-converts to Hiragana live) or click 4 choices before words hit the floor.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.blitz}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Chơi ngay' : 'Play'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="arcade-card arcade-card-pitch" onClick={() => enterGame('pitch')}>
                <div className="arcade-card-icon">
                  <Music size={26} />
                </div>
                <div className="arcade-card-body">
                  <h3>Pitch Accent Dojo</h3>
                  <p>
                    {isVi
                      ? 'Nghe giọng chuẩn Tokyo & đoán đúng cao độ (Heiban / Atamadaka / Nakadaka / Odaka) kèm biểu đồ đường lên xuống từng mora.'
                      : 'Listen to Tokyo neural audio and identify Heiban, Atamadaka, Nakadaka, or Odaka with visual mora pitch curves.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.pitch}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Chơi ngay' : 'Play'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="arcade-card arcade-card-scramble" onClick={() => enterGame('scramble')}>
                <div className="arcade-card-icon">
                  <Puzzle size={26} />
                </div>
                <div className="arcade-card-body">
                  <h3>Sentence Scramble</h3>
                  <p>
                    {isVi
                      ? 'Ghép các cụm từ bị xáo trộn thành câu Light Novel / Tatoeba hoàn chỉnh đúng trật tự ngữ pháp Nhật & nghe phát âm toàn câu.'
                      : 'Reassemble Kuromoji-chunked phrase tiles into natural Japanese sentences with translation cues and audio.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.scramble}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Chơi ngay' : 'Play'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="arcade-card arcade-card-sniper" onClick={() => enterGame('sniper')}>
                <div className="arcade-card-icon">
                  <Zap size={26} />
                </div>
                <div className="arcade-card-body">
                  <h3>Grammar Sniper (60s)</h3>
                  <p>
                    {isVi
                      ? 'Thử thách bắn tỉa ngữ pháp JLPT trong 60 giây! Phân biệt nhanh các mẫu dễ nhầm cùng cấp độ (phím tắt 1–4 siêu tốc).'
                      : '60-second JLPT grammar speed challenge! Distinguish tricky same-tier patterns with 1-4 hotkeys.'}
                  </p>
                  <div className="arcade-card-footer">
                    <span className="arcade-hi">
                      <Trophy size={13} /> Best: {profile.highScores.sniper}
                    </span>
                    <span className="arcade-play-pill">
                      <Play size={13} /> {isVi ? 'Chơi ngay' : 'Play'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================== GAME 0: BUNPRO CLOZE DRILL ======================== */}
        {game === 'cloze' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <span>
                {isVi ? 'Câu' : 'Drill'}:{' '}
                <strong>
                  {clozeQueue.length > 0 ? Math.min(clozeIdx + 1, clozeQueue.length) : 0} /{' '}
                  {clozeQueue.length}
                </strong>
              </span>
              <div className="arcade-hud-scores">
                <span>
                  Score: <strong>{clozeScore}</strong>
                </span>
                <span className={clozeCombo >= 3 ? 'combo-fever' : ''}>
                  Combo: <strong>{clozeCombo}x</strong>
                </span>
              </div>
              <div className="arcade-hud-controls">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setClozeChoiceMode((v) => !v)}
                  title={isVi ? 'Chuyển chế độ nhập' : 'Switch input mode'}
                >
                  {clozeChoiceMode ? <Keyboard size={14} /> : <ListChecks size={14} />}
                  <span>
                    {clozeChoiceMode
                      ? isVi
                        ? 'Gõ Romaji'
                        : 'Type IME'
                      : isVi
                        ? '4 Đáp án'
                        : '4-Choice'}
                  </span>
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${clozeSkipKnown ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => {
                    const next = !clozeSkipKnown;
                    setClozeSkipKnown(next);
                    startBunproCloze(source, next);
                  }}
                  title={isVi ? 'Ẩn các mẫu bạn đã đánh dấu Đã thuộc' : 'Skip grammar marked Known'}
                >
                  <BookOpenCheck size={14} />
                  <span>{isVi ? 'Bỏ qua đã thuộc' : 'Skip Known'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => startBunproCloze()}
                  title={isVi ? 'Bộ 12 câu mới' : 'New 12-question drill'}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            {clozeLoading ? (
              <div className="sidebar-empty">
                {isVi
                  ? 'Đang tạo bộ câu Bunpro Cloze từ 66.000 ví dụ thực tế...'
                  : 'Building Bunpro Cloze drill from 66k real examples...'}
              </div>
            ) : clozeDone ? (
              <div className="arcade-summary-card">
                <GraduationCap size={42} className="accent-teal" />
                <h2>
                  {isVi ? 'Hoàn thành Bunpro Cloze Drill!' : 'Bunpro Cloze Drill Complete!'}
                </h2>
                <p className="arcade-big-score">
                  {clozeCorrect} / {clozeQueue.length} • {clozeScore} pts
                </p>
                {clozeMissed.length > 0 && (
                  <div className="arcade-missed-list">
                    <h4>
                      {isVi
                        ? 'Ngữ pháp cần ôn kỹ (bấm lưu Deck / Anki ngay):'
                        : 'Grammar to review (mine straight to Deck / Anki):'}
                    </h4>
                    {clozeMissed.map((m) => {
                      const sKey = `grammar:${m.grammarKey}`;
                      const isAnkiDone = Boolean(ankiAddedKeys?.has(sKey));
                      const isAnkiBusy = Boolean(ankiPendingKeys?.has(sKey));
                      return (
                        <div key={m.id} className="arcade-missed-row">
                          <div>
                            <span className={`jlpt-badge jlpt-${m.jlpt.toLowerCase()}`}>
                              {m.jlpt}
                            </span>{' '}
                            <strong>{m.headword}</strong> ({m.blankAnswer}) —{' '}
                            <span className="muted-note">{m.meaning}</span>
                            <div className="cloze-missed-sent">{m.sentenceJp}</div>
                          </div>
                          <div className="arcade-missed-btns">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                onMineCard({
                                  kind: 'grammar',
                                  sourceKey: sKey,
                                  expression: m.headword,
                                  reading: m.reading,
                                  jlpt: m.jlpt,
                                  meaning: m.meaning,
                                  sentenceJp: m.sentenceJp,
                                  extraExamples: [{ jp: m.sentenceJp, en: m.sentenceEn }],
                                  bookTitle: `JLPT ${m.jlpt} Bunpro Cloze`,
                                  target: 'local',
                                })
                              }
                            >
                              <PlusCircle size={13} /> Deck
                            </button>
                            {ankiEnabled && (
                              <button
                                type="button"
                                className={`btn btn-sm ${isAnkiDone ? 'btn-secondary' : 'btn-primary'}`}
                                disabled={isAnkiBusy}
                                onClick={() =>
                                  onMineCard({
                                    kind: 'grammar',
                                    sourceKey: sKey,
                                    expression: m.headword,
                                    reading: m.reading,
                                    jlpt: m.jlpt,
                                    meaning: m.meaning,
                                    sentenceJp: m.sentenceJp,
                                    extraExamples: [{ jp: m.sentenceJp, en: m.sentenceEn }],
                                    bookTitle: `JLPT ${m.jlpt} Bunpro Cloze`,
                                    target: 'anki',
                                  })
                                }
                              >
                                {isAnkiDone ? <Check size={13} /> : <Send size={13} />}
                                {isAnkiDone ? (isVi ? 'Đã thêm' : 'Added') : 'Anki'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => startBunproCloze()}
                >
                  <Play size={15} /> {isVi ? 'Luyện tiếp 12 câu mới' : 'Start 12 New Cloze Drills'}
                </button>
              </div>
            ) : currentCloze ? (
              <div
                className={`cloze-card ${
                  clozeResult === 'correct'
                    ? 'is-correct'
                    : clozeResult === 'wrong'
                      ? 'is-wrong'
                      : ''
                }`}
              >
                <div className="cloze-meta-row">
                  <div className="cloze-meta-left">
                    <span className={`jlpt-badge jlpt-${currentCloze.jlpt.toLowerCase()}`}>
                      {currentCloze.jlpt}
                    </span>
                    <span className="cloze-source-pill">{currentCloze.source}</span>
                    {currentCloze.isGhost && (
                      <span className="cloze-ghost-pill">
                        <Ghost size={12} /> {isVi ? 'Ôn lại câu sai' : 'Ghost Retry'}
                      </span>
                    )}
                  </div>
                  <div className="cloze-meta-right">
                    <button
                      type="button"
                      className={`mini-toggle ${clozeShowFuri ? 'active' : ''}`}
                      onClick={() => setClozeShowFuri((v) => !v)}
                      title={isVi ? 'Bật/tắt Furigana' : 'Toggle Furigana'}
                    >
                      <span>ふりがな</span>
                    </button>
                    <SpeakButton
                      text={currentCloze.sentenceJp}
                      label={isVi ? 'Nghe câu' : 'Audio'}
                      size={13}
                    />
                  </div>
                </div>

                {/* Japanese sentence with live Kuromoji Ruby Furigana + blank slot */}
                <div className="cloze-sentence-box" lang="ja">
                  {clozeShowFuri && clozeFuriParts?.before ? (
                    <span dangerouslySetInnerHTML={{ __html: clozeFuriParts.before }} />
                  ) : (
                    <span>{clozeSplit.before}</span>
                  )}
                  {clozeResult === 'idle' ? (
                    <span className={`cloze-blank-slot ${clozeNearMiss ? 'is-near-miss' : ''}`}>
                      {clozeInput.trim() || '　　　　'}
                    </span>
                  ) : (
                    <span
                      className={`cloze-blank-filled ${
                        clozeResult === 'correct' ? 'hit' : 'miss'
                      }`}
                    >
                      {currentCloze.blankAnswer}
                    </span>
                  )}
                  {clozeShowFuri && clozeFuriParts?.after ? (
                    <span dangerouslySetInnerHTML={{ __html: clozeFuriParts.after }} />
                  ) : (
                    <span>{clozeSplit.after}</span>
                  )}
                </div>

                {/* Bunpro Orange "Almost there!" Smart Feedback Banner */}
                {clozeNearMiss && clozeResult === 'idle' && (
                  <div className="cloze-near-miss-banner">
                    <span>🟠 {clozeNearMiss}</span>
                  </div>
                )}

                {/* Bunpro 2-Tier Hint Box */}
                <div className="cloze-hints-zone">
                  <div className="cloze-hint-tier1">
                    <strong>{isVi ? 'Nghĩa cần điền:' : 'Target meaning:'}</strong>{' '}
                    <span>{currentCloze.meaning}</span>
                  </div>

                  {clozeHintLevel >= 1 && currentCloze.structure && (
                    <div className="cloze-hint-pill">
                      <Lightbulb size={13} />
                      <span>
                        <strong>{isVi ? 'Cấu trúc:' : 'Structure:'}</strong>{' '}
                        {currentCloze.structure}
                      </span>
                    </div>
                  )}

                  {(clozeHintLevel >= 2 || clozeResult !== 'idle') && (
                    <div className="cloze-hint-translation">
                      <div>🇬🇧 {currentCloze.sentenceEn}</div>
                      {clozeViMap[currentCloze.id] ? (
                        <div className="cloze-hint-vi">🇻🇳 {clozeViMap[currentCloze.id]}</div>
                      ) : (
                        <button
                          type="button"
                          className="bunpro-inline-link"
                          onClick={translateClozeSentenceVi}
                          disabled={clozeTranslatingVi}
                        >
                          {clozeTranslatingVi
                            ? isVi
                              ? 'Đang dịch...'
                              : 'Translating...'
                            : isVi
                              ? '🇻🇳 Dịch câu sang Tiếng Việt'
                              : '🇻🇳 Translate sentence to VI'}
                        </button>
                      )}
                    </div>
                  )}

                  {clozeResult === 'idle' && clozeHintLevel < 2 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm cloze-hint-btn"
                      onClick={() =>
                        setClozeHintLevel((lvl) => (lvl < 2 ? ((lvl + 1) as 0 | 1 | 2) : 2))
                      }
                    >
                      <HelpCircle size={13} />
                      <span>
                        {clozeHintLevel === 0
                          ? isVi
                            ? 'Gợi ý 1: Xem cấu trúc chia'
                            : 'Hint 1: Show Structure'
                          : isVi
                            ? 'Gợi ý 2: Xem nghĩa câu ví dụ'
                            : 'Hint 2: Show Sentence Translation'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Input Area: Live Romaji->Hiragana IME OR 4-Choice */}
                {clozeResult === 'idle' ? (
                  !clozeChoiceMode ? (
                    <form
                      className="cloze-input-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        evaluateClozeSubmission(clozeInput, false);
                      }}
                    >
                      <input
                        ref={clozeInputRef}
                        type="text"
                        className="blitz-input cloze-input"
                        value={clozeInput}
                        onChange={(e) => setClozeInput(romajiToHiragana(e.target.value, false))}
                        placeholder={
                          isVi
                            ? 'Gõ Romaji (vd: nakerebanaranai → なければならない) hoặc tiếng Nhật rồi Enter...'
                            : 'Type Romaji (auto-converts to Hiragana) or Japanese & press Enter...'
                        }
                      />
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={!clozeInput.trim()}
                      >
                        {isVi ? 'Kiểm tra' : 'Check'}
                      </button>
                    </form>
                  ) : (
                    <div className="sniper-options cloze-choices-grid">
                      {clozeChoices.map((opt, idx) => (
                        <button
                          key={opt}
                          type="button"
                          className="arcade-choice-btn sniper-opt"
                          onClick={() => evaluateClozeSubmission(opt, true)}
                        >
                          <span className="sniper-key">{idx + 1}</span>
                          <span lang="ja">{opt}</span>
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="cloze-feedback-panel">
                    <div className={`cloze-verdict ${clozeResult}`}>
                      {clozeResult === 'correct' ? (
                        <>
                          <CheckCircle2 size={18} />
                          <span>
                            {isVi
                              ? `Chính xác! 「${currentCloze.headword}」`
                              : `Correct! 「${currentCloze.headword}」`}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            {isVi
                              ? `Chưa đúng${clozePickedChoice ? ` (bạn chọn: ${clozePickedChoice})` : ''} — Đáp án đúng: `
                              : `Not quite — Answer: `}
                            <strong lang="ja">{currentCloze.blankAnswer}</strong> (
                            {currentCloze.headword})
                          </span>
                        </>
                      )}
                    </div>

                    {currentCloze.nuanceHint && (
                      <p className="cloze-nuance-note">{currentCloze.nuanceHint}</p>
                    )}

                    <div className="cloze-sync-actions">
                      <button
                        type="button"
                        className={`btn btn-sm ${clozeDetailOpen ? 'btn-primary' : 'btn-secondary'}`}
                        onClick={toggleClozeDetailDrawer}
                      >
                        <BookOpen size={14} />
                        <span>
                          {isVi
                            ? clozeDetailOpen
                              ? 'Ẩn công thức'
                              : 'Xem công thức & giải thích'
                            : clozeDetailOpen
                              ? 'Hide Formula'
                              : 'Formula & Breakdown'}
                        </span>
                      </button>
                      {onSetStudyStatus && (
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            studyStatuses?.[currentCloze.grammarKey] === 'known'
                              ? 'btn-primary'
                              : 'btn-secondary'
                          }`}
                          onClick={() =>
                            onSetStudyStatus(
                              currentCloze.grammarKey,
                              studyStatuses?.[currentCloze.grammarKey] === 'known'
                                ? 'learning'
                                : 'known'
                            )
                          }
                        >
                          <Check size={14} />
                          <span>
                            {studyStatuses?.[currentCloze.grammarKey] === 'known'
                              ? isVi
                                ? 'Đã thuộc ✓'
                                : 'Known ✓'
                              : isVi
                                ? 'Đánh dấu Đã thuộc'
                                : 'Mark Known'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onMineCard({
                            kind: 'grammar',
                            sourceKey: `grammar:${currentCloze.grammarKey}`,
                            expression: currentCloze.headword,
                            reading: currentCloze.reading,
                            jlpt: currentCloze.jlpt,
                            meaning: currentCloze.meaning,
                            sentenceJp: currentCloze.sentenceJp,
                            extraExamples: [
                              { jp: currentCloze.sentenceJp, en: currentCloze.sentenceEn },
                            ],
                            bookTitle: `JLPT ${currentCloze.jlpt} Bunpro Cloze`,
                            target: 'local',
                          })
                        }
                      >
                        <PlusCircle size={14} /> + Deck
                      </button>
                      {ankiEnabled && (
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            ankiAddedKeys?.has(`grammar:${currentCloze.grammarKey}`)
                              ? 'btn-secondary'
                              : 'btn-primary'
                          }`}
                          disabled={ankiPendingKeys?.has(`grammar:${currentCloze.grammarKey}`)}
                          onClick={() =>
                            onMineCard({
                              kind: 'grammar',
                              sourceKey: `grammar:${currentCloze.grammarKey}`,
                              expression: currentCloze.headword,
                              reading: currentCloze.reading,
                              jlpt: currentCloze.jlpt,
                              meaning: currentCloze.meaning,
                              sentenceJp: currentCloze.sentenceJp,
                              extraExamples: [
                                { jp: currentCloze.sentenceJp, en: currentCloze.sentenceEn },
                              ],
                              bookTitle: `JLPT ${currentCloze.jlpt} Bunpro Cloze`,
                              target: 'anki',
                            })
                          }
                        >
                          {ankiAddedKeys?.has(`grammar:${currentCloze.grammarKey}`) ? (
                            <Check size={14} />
                          ) : (
                            <Send size={14} />
                          )}
                          <span>
                            {ankiPendingKeys?.has(`grammar:${currentCloze.grammarKey}`)
                              ? isVi
                                ? 'Đang add...'
                                : 'Adding...'
                              : ankiAddedKeys?.has(`grammar:${currentCloze.grammarKey}`)
                                ? isVi
                                  ? 'Đã add Anki'
                                  : 'In Anki'
                                : '+ Anki'}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm cloze-next-btn"
                        onClick={nextClozeQuestion}
                      >
                        {isVi ? 'Câu tiếp theo (Enter) →' : 'Next (Enter) →'}
                      </button>
                    </div>

                    {clozeDetailOpen && (
                      <div className="cloze-inline-breakdown">
                        {clozeDetailLoading ? (
                          <div className="sidebar-loading">
                            <Loader2 size={16} className="spin" />
                            <span>{isVi ? 'Đang mở giải thích chuẩn Bunpro...' : 'Loading Bunpro guide...'}</span>
                          </div>
                        ) : clozeDetailData ? (
                          <BunproGrammarCard
                            detail={clozeDetailData}
                            settings={settings}
                            ankiAddedKeys={ankiAddedKeys}
                            ankiPendingKeys={ankiPendingKeys}
                            onNavigateQuery={() => {}}
                          />
                        ) : null}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="sidebar-empty">
                {isVi
                  ? 'Không tìm thấy câu Cloze cho bộ lọc này. Hãy đổi cấp độ JLPT ở góc trên!'
                  : 'No Cloze drills found for this filter. Try another JLPT level above!'}
              </div>
            )}
          </div>
        )}

        {/* ======================== GAME 0B: CONJUGATION & FORMULA CONNECT DRILL ======================== */}
        {game === 'conjugate' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <span>
                {isVi ? 'Câu' : 'Drill'}:{' '}
                <strong>
                  {conjQueue.length > 0 ? Math.min(conjIdx + 1, conjQueue.length) : 0} /{' '}
                  {conjQueue.length}
                </strong>
              </span>
              <div className="arcade-hud-scores">
                <span>
                  Score: <strong>{conjScore}</strong>
                </span>
                <span className={conjCombo >= 3 ? 'combo-fever' : ''}>
                  Combo: <strong>{conjCombo}x</strong>
                </span>
              </div>
              <div className="arcade-hud-controls">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConjChoiceMode((v) => !v)}
                >
                  {conjChoiceMode ? <Keyboard size={14} /> : <ListChecks size={14} />}
                  <span>
                    {conjChoiceMode
                      ? isVi
                        ? 'Gõ Romaji'
                        : 'Type IME'
                      : isVi
                        ? '4 Đáp án'
                        : '4-Choice'}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => startConjugationDrill()}
                  title={isVi ? 'Bộ 12 câu chia mới' : 'New 12 conjugation drills'}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            {conjDone ? (
              <div className="arcade-summary-card">
                <Wrench size={42} className="accent-teal" />
                <h2>
                  {isVi
                    ? 'Hoàn thành Luyện Chia & Nối Công Thức!'
                    : 'Conjugation & Connect Drill Complete!'}
                </h2>
                <p className="arcade-big-score">
                  {conjCorrect} / {conjQueue.length} • {conjScore} pts
                </p>
                {conjMissed.length > 0 && (
                  <div className="arcade-missed-list">
                    <h4>{isVi ? 'Các dạng nối cần lưu ý:' : 'Connections to review:'}</h4>
                    {conjMissed.map((m) => (
                      <div key={m.id} className="arcade-missed-row">
                        <div>
                          <span className={`jlpt-badge jlpt-${m.jlpt.toLowerCase()}`}>
                            {m.jlpt}
                          </span>{' '}
                          <strong lang="ja">
                            {m.baseWord} + {m.grammarHeadword} → {m.correctAnswer}
                          </strong>
                          <div className="cloze-missed-sent">{m.stepExplanationVi}</div>
                        </div>
                        <div className="arcade-missed-btns">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              onMineCard({
                                kind: 'grammar',
                                sourceKey: `grammar:${m.grammarKey}`,
                                expression: m.grammarHeadword,
                                jlpt: m.jlpt,
                                meaning: `${m.grammarMeaningVi} (${m.formulaLabel})`,
                                sentenceJp: m.sampleSentenceJp,
                                bookTitle: `JLPT ${m.jlpt} Formula Drill`,
                                target: 'local',
                              })
                            }
                          >
                            <PlusCircle size={13} /> Deck
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => startConjugationDrill()}
                >
                  <Play size={15} /> {isVi ? 'Luyện bộ 12 câu mới' : 'Play 12 New Drills'}
                </button>
              </div>
            ) : currentConj ? (
              <div
                className={`cloze-card ${
                  conjResult === 'correct'
                    ? 'is-correct'
                    : conjResult === 'wrong'
                      ? 'is-wrong'
                      : ''
                }`}
              >
                <div className="cloze-meta-row">
                  <div className="cloze-meta-left">
                    <span className={`jlpt-badge jlpt-${currentConj.jlpt.toLowerCase()}`}>
                      {currentConj.jlpt}
                    </span>
                    <span className="cloze-source-pill">
                      {isVi ? 'Chia & nối công thức' : 'Formula Connect'}
                    </span>
                    {currentConj.isGhost && (
                      <span className="cloze-ghost-pill">
                        <Ghost size={12} /> {isVi ? 'Ôn lại câu sai' : 'Ghost Retry'}
                      </span>
                    )}
                  </div>
                  <div className="cloze-meta-right">
                    <SpeakButton
                      text={currentConj.baseWord}
                      reading={currentConj.baseReading}
                      isSingleWord
                      label={isVi ? 'Từ gốc' : 'Word'}
                      size={12}
                    />
                    <button
                      type="button"
                      className={`mini-deck-btn ${conjWritingWord === currentConj.baseWord ? 'mined' : ''}`}
                      onClick={() =>
                        setConjWritingWord((cur) =>
                          cur === currentConj.baseWord ? null : currentConj.baseWord
                        )
                      }
                      title={isVi ? 'Xem thứ tự nét chữ của từ gốc' : 'Kanji stroke order'}
                    >
                      <PenTool size={12} />
                      <span>{isVi ? 'Viết' : 'Write'}</span>
                    </button>
                  </div>
                </div>

                {/* Visual Equation: [Useful Base Word] + [Target Grammar] = ? */}
                <div className="conj-equation-stage">
                  <div className="conj-block conj-word-block">
                    <span className="conj-pos-tag">
                      {isVi ? currentConj.basePosLabelVi : currentConj.basePosLabelEn}
                    </span>
                    <div className="conj-big-jp" lang="ja">
                      {currentConj.baseWord}
                    </div>
                    <div className="conj-sub-rd">
                      【{currentConj.baseReading}】 •{' '}
                      {isVi ? currentConj.baseMeaningVi : currentConj.baseMeaningEn}
                    </div>
                  </div>

                  <div className="conj-plus-op">+</div>

                  <div className="conj-block conj-grammar-block">
                    <span className="conj-pos-tag">
                      {isVi ? 'Mẫu ngữ pháp' : 'Grammar'} ({currentConj.jlpt})
                    </span>
                    <div className="conj-big-jp" lang="ja">
                      {currentConj.grammarHeadword}
                    </div>
                    <div className="conj-sub-rd">
                      {isVi ? currentConj.grammarMeaningVi : currentConj.grammarMeaningEn}
                    </div>
                  </div>
                </div>

                {conjWritingWord && (
                  <KanjiWritingPanel
                    word={conjWritingWord}
                    language={settings.language}
                    compact
                    onClose={() => setConjWritingWord(null)}
                  />
                )}

                <div className="cloze-hints-zone">
                  {(conjShowFormula || conjResult !== 'idle') ? (
                    <div className="cloze-hint-pill">
                      <Lightbulb size={13} />
                      <span>
                        <strong>{isVi ? 'Công thức:' : 'Formula:'}</strong>{' '}
                        {currentConj.formulaLabel}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConjShowFormula(true)}
                    >
                      <HelpCircle size={13} />
                      <span>{isVi ? 'Gợi ý: Xem công thức nối' : 'Hint: Show Formula'}</span>
                    </button>
                  )}
                </div>

                {conjNearMiss && conjResult === 'idle' && (
                  <div className="cloze-near-miss-banner">
                    <span>🟠 {conjNearMiss}</span>
                  </div>
                )}

                {conjResult === 'idle' ? (
                  !conjChoiceMode ? (
                    <form
                      className="cloze-input-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        evaluateConjSubmission(conjInput, false);
                      }}
                    >
                      <input
                        ref={conjInputRef}
                        type="text"
                        className="blitz-input cloze-input"
                        value={conjInput}
                        onChange={(e) => setConjInput(romajiToHiragana(e.target.value, false))}
                        placeholder={
                          isVi
                            ? 'Gõ kết quả sau khi chia nối (Romaji tự đổi Hiragana) rồi Enter...'
                            : 'Type the conjugated & connected form (Romaji → Hiragana)...'
                        }
                      />
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={!conjInput.trim()}
                      >
                        {isVi ? 'Kiểm tra' : 'Check'}
                      </button>
                    </form>
                  ) : (
                    <div className="sniper-options cloze-choices-grid">
                      {conjChoices.map((opt, idx) => (
                        <button
                          key={opt}
                          type="button"
                          className="arcade-choice-btn sniper-opt"
                          onClick={() => evaluateConjSubmission(opt, true)}
                        >
                          <span className="sniper-key">{idx + 1}</span>
                          <span lang="ja">{opt}</span>
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  <div className="cloze-feedback-panel">
                    <div className={`cloze-verdict ${conjResult}`}>
                      {conjResult === 'correct' ? (
                        <>
                          <CheckCircle2 size={18} />
                          <span lang="ja">
                            {isVi ? 'Chuẩn xác! → ' : 'Exact! → '}
                            <strong>{currentConj.correctAnswer}</strong>
                          </span>
                        </>
                      ) : (
                        <span lang="ja">
                          {isVi ? 'Chưa đúng — Cách nối đúng là: ' : 'Correct form: '}
                          <strong>{currentConj.correctAnswer}</strong>
                        </span>
                      )}
                    </div>

                    <p className="cloze-nuance-note">
                      👉 {isVi ? currentConj.stepExplanationVi : currentConj.stepExplanationEn}
                    </p>

                    <div className="conj-sample-row">
                      <span lang="ja">💬 {currentConj.sampleSentenceJp}</span>
                      <SpeakButton text={currentConj.sampleSentenceJp} size={13} />
                    </div>

                    <div className="cloze-sync-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onMineCard({
                            kind: 'grammar',
                            sourceKey: `grammar:${currentConj.grammarKey}`,
                            expression: currentConj.grammarHeadword,
                            jlpt: currentConj.jlpt,
                            meaning: `${currentConj.grammarMeaningVi} (${currentConj.formulaLabel})`,
                            sentenceJp: currentConj.sampleSentenceJp,
                            bookTitle: `JLPT ${currentConj.jlpt} Formula Drill`,
                            target: 'local',
                          })
                        }
                      >
                        <PlusCircle size={14} /> + Deck
                      </button>
                      {ankiEnabled && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            onMineCard({
                              kind: 'grammar',
                              sourceKey: `grammar:${currentConj.grammarKey}`,
                              expression: currentConj.grammarHeadword,
                              jlpt: currentConj.jlpt,
                              meaning: `${currentConj.grammarMeaningVi} (${currentConj.formulaLabel})`,
                              sentenceJp: currentConj.sampleSentenceJp,
                              bookTitle: `JLPT ${currentConj.jlpt} Formula Drill`,
                              target: 'anki',
                            })
                          }
                        >
                          <Send size={14} /> + Anki
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm cloze-next-btn"
                        onClick={nextConjQuestion}
                      >
                        {isVi ? 'Câu tiếp theo (Enter) →' : 'Next (Enter) →'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        {/* ======================== GAME 1: KANJI READING BLITZ ======================== */}
        {game === 'blitz' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <div className="arcade-hearts">
                {[0, 1, 2].map((i) => (
                  <Heart
                    key={i}
                    size={18}
                    fill={i < blitzLives ? '#ef4444' : 'transparent'}
                    color={i < blitzLives ? '#ef4444' : 'var(--text-soft)'}
                  />
                ))}
              </div>
              <div className="arcade-hud-scores">
                <span>Score: <strong>{blitzScore}</strong></span>
                <span className={blitzCombo >= 5 ? 'combo-fever' : ''}>
                  Combo: <strong>{blitzCombo}x</strong>
                </span>
              </div>
              <div className="arcade-hud-controls">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setBlitzChoiceMode((v) => !v)}
                >
                  {blitzChoiceMode
                    ? isVi ? 'Chuyển sang Gõ Romaji' : 'Switch to Typing'
                    : isVi ? 'Chuyển sang 4 Đáp án' : 'Switch to 4-Choice'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={startBlitz}>
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            {blitzOver ? (
              <div className="arcade-summary-card">
                <Trophy size={40} className="accent-amber" />
                <h2>{isVi ? 'Hết lượt! Tổng kết Kanji Blitz' : 'Game Over — Kanji Blitz Summary'}</h2>
                <p className="arcade-big-score">{blitzScore} pts</p>
                {blitzMissed.length > 0 && (
                  <div className="arcade-missed-list">
                    <h4>{isVi ? 'Từ bị lọt (bấm để lưu ôn ngay):' : 'Missed words (mine immediately):'}</h4>
                    {blitzMissed.map((m, idx) => (
                      <div key={`${m.id}-${idx}`} className="arcade-missed-row">
                        <div>
                          <strong>{m.headword}</strong> 【{m.reading}】{' '}
                          <span className="muted-note">— {m.meaning}</span>
                        </div>
                        <div className="arcade-missed-btns">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              onMineCard({
                                kind: 'vocab',
                                sourceKey: `vocab:${m.id}`,
                                expression: m.headword,
                                reading: m.reading,
                                jlpt: m.jlpt,
                                pitch: m.pitch,
                                meaning: m.meaning,
                                sentenceJp: m.exampleJp,
                                target: 'local',
                              })
                            }
                          >
                            <PlusCircle size={13} /> Deck
                          </button>
                          {ankiEnabled && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                onMineCard({
                                  kind: 'vocab',
                                  sourceKey: `vocab:${m.id}`,
                                  expression: m.headword,
                                  reading: m.reading,
                                  jlpt: m.jlpt,
                                  pitch: m.pitch,
                                  meaning: m.meaning,
                                  sentenceJp: m.exampleJp,
                                  target: 'anki',
                                })
                              }
                            >
                              <PlusCircle size={13} /> Anki
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className="btn btn-primary" onClick={startBlitz}>
                  <Play size={15} /> {isVi ? 'Chơi ván mới' : 'Play Again'}
                </button>
              </div>
            ) : (
              <>
                <div className="blitz-arena">
                  {blitzWords.map((w) => {
                    const isLowest = lowestBlitzWord?.uid === w.uid;
                    return (
                      <div
                        key={w.uid}
                        className={`blitz-meteor ${isLowest ? 'target-lock' : ''} ${
                          w.yPct > 65 ? 'danger-zone' : ''
                        }`}
                        style={{ left: `${w.xPct}%`, top: `${w.yPct}%` }}
                      >
                        <span className={`jlpt-badge jlpt-${w.item.jlpt.toLowerCase()}`}>
                          {w.item.jlpt}
                        </span>
                        <div className="blitz-kanji">{w.item.headword}</div>
                        <div className="blitz-meaning">{w.item.meaning}</div>
                      </div>
                    );
                  })}
                  {blitzFlash && <div className="blitz-flash-banner">{blitzFlash}</div>}
                  <div className="blitz-danger-line" />
                </div>

                {!blitzChoiceMode ? (
                  <div className="blitz-input-bar">
                    <input
                      ref={blitzInputRef}
                      type="text"
                      className="blitz-input"
                      value={blitzInput}
                      onChange={(e) => handleBlitzInputChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const norm = normalizeReadingAnswer(blitzInput);
                          const hit = blitzWords.find(
                            (w) => katakanaToHiragana(w.item.reading) === norm
                          );
                          if (hit) hitBlitzWord(hit);
                          else setBlitzInput('');
                        }
                      }}
                      placeholder={
                        isVi
                          ? 'Gõ cách đọc bằng Romaji (vd: toshokan → としょかん) hoặc Hiragana...'
                          : 'Type reading in Romaji (e.g. toshokan → としょかん) or Hiragana...'
                      }
                    />
                  </div>
                ) : (
                  <div className="blitz-choices-grid">
                    {blitzChoiceOptions.map((rd) => (
                      <button
                        key={rd}
                        type="button"
                        className="arcade-choice-btn"
                        onClick={() => {
                          if (!lowestBlitzWord) return;
                          if (rd === lowestBlitzWord.item.reading) {
                            hitBlitzWord(lowestBlitzWord);
                          } else {
                            setBlitzCombo(0);
                          }
                        }}
                      >
                        {rd}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ======================== GAME 2: PITCH ACCENT DOJO ======================== */}
        {game === 'pitch' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <span>
                {isVi ? 'Câu' : 'Round'}:{' '}
                <strong>
                  {Math.min(pitchIdx + 1, pitchQueue.length)} / {pitchQueue.length}
                </strong>
              </span>
              <div className="arcade-hud-scores">
                <span>Score: <strong>{pitchScore}</strong></span>
                <span>Combo: <strong>{pitchCombo}x</strong></span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={startPitchDojo}>
                <RotateCcw size={14} /> {isVi ? 'Làm mới' : 'Restart'}
              </button>
            </div>

            {pitchDone ? (
              <div className="arcade-summary-card">
                <Music size={40} className="accent-teal" />
                <h2>{isVi ? 'Hoàn thành Pitch Accent Dojo!' : 'Pitch Accent Dojo Complete!'}</h2>
                <p className="arcade-big-score">
                  {pitchCorrect} / {pitchQueue.length} ({pitchScore} pts)
                </p>
                {pitchMissed.length > 0 && (
                  <div className="arcade-missed-list">
                    <h4>{isVi ? 'Từ nghe nhầm cao độ:' : 'Missed Pitch Words:'}</h4>
                    {pitchMissed.map((m) => (
                      <div key={m.id} className="arcade-missed-row">
                        <div>
                          <strong>{m.headword}</strong> 【{m.reading}】 Pitch [{m.pitch[0]}] —{' '}
                          <span className="muted-note">{m.meaning}</span>
                        </div>
                        <div className="arcade-missed-btns">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              onMineCard({
                                kind: 'vocab',
                                sourceKey: `vocab:${m.id}`,
                                expression: m.headword,
                                reading: m.reading,
                                jlpt: m.jlpt,
                                pitch: m.pitch,
                                meaning: m.meaning,
                                sentenceJp: m.exampleJp,
                                target: 'local',
                              })
                            }
                          >
                            <PlusCircle size={13} /> Deck
                          </button>
                          {ankiEnabled && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                onMineCard({
                                  kind: 'vocab',
                                  sourceKey: `vocab:${m.id}`,
                                  expression: m.headword,
                                  reading: m.reading,
                                  jlpt: m.jlpt,
                                  pitch: m.pitch,
                                  meaning: m.meaning,
                                  sentenceJp: m.exampleJp,
                                  target: 'anki',
                                })
                              }
                            >
                              <PlusCircle size={13} /> Anki
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className="btn btn-primary" onClick={startPitchDojo}>
                  <Play size={15} /> {isVi ? 'Luyện tiếp 10 từ mới' : 'Play 10 More Words'}
                </button>
              </div>
            ) : currentPitchItem ? (
              <div className="dojo-card">
                <span className={`jlpt-badge jlpt-${currentPitchItem.jlpt.toLowerCase()}`}>
                  {currentPitchItem.jlpt}
                </span>
                <div className="dojo-word">{currentPitchItem.headword}</div>
                <div className="dojo-reading">【{currentPitchItem.reading}】</div>
                <div className="muted-note">{currentPitchItem.meaning}</div>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    playJapaneseAudio(currentPitchItem.headword, {
                      reading: currentPitchItem.reading,
                      isSingleWord: true,
                    })
                  }
                >
                  <Volume2 size={16} />
                  <span>{isVi ? 'Nghe phát âm chuẩn Tokyo' : 'Listen (Tokyo Pitch)'}</span>
                </button>

                <div className="dojo-options">
                  {(
                    [
                      { id: 'heiban', jp: '平板 Heiban [0]', desc: 'L→H→H (không hạ)' },
                      { id: 'atamadaka', jp: '頭高 Atamadaka [1]', desc: 'H↓L→L (hạ ngay mora 1)' },
                      { id: 'nakadaka', jp: '中高 Nakadaka [2..N-1]', desc: 'L→H↓L (hạ ở giữa)' },
                      { id: 'odaka', jp: '尾高 Odaka [N]', desc: 'L→H→H↓(が) (hạ ở trợ từ)' },
                    ] as Array<{ id: PitchCategory; jp: string; desc: string }>
                  ).map((opt) => {
                    const actual = classifyPitch(
                      currentPitchItem.reading,
                      currentPitchItem.pitch[0]
                    );
                    let cls = 'arcade-choice-btn';
                    if (pitchPicked) {
                      if (opt.id === actual) cls += ' is-correct';
                      else if (opt.id === pitchPicked) cls += ' is-wrong';
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={cls}
                        disabled={Boolean(pitchPicked)}
                        onClick={() => handlePitchGuess(opt.id)}
                      >
                        <strong>{opt.jp}</strong>
                        <span className="choice-sub">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>

                {pitchPicked && (
                  <div className="dojo-reveal-box">
                    <div className="mora-diagram">
                      {splitMorae(currentPitchItem.reading).map((m, idx) => {
                        const downstep = currentPitchItem.pitch[0];
                        const pos = idx + 1;
                        const isHigh =
                          downstep === 0
                            ? pos >= 2
                            : downstep === 1
                              ? pos === 1
                              : pos >= 2 && pos <= downstep;
                        const hasDrop = downstep > 0 && pos === downstep;
                        return (
                          <span
                            key={idx}
                            className={`mora-node ${isHigh ? 'mora-hi' : 'mora-lo'} ${
                              hasDrop ? 'mora-drop' : ''
                            }`}
                          >
                            {m}
                          </span>
                        );
                      })}
                      <span
                        className={`mora-node mora-particle ${
                          currentPitchItem.pitch[0] === 0 ? 'mora-hi' : 'mora-lo'
                        }`}
                      >
                        が
                      </span>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={nextPitchQuestion}>
                      {isVi ? 'Từ tiếp theo →' : 'Next Word →'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="sidebar-empty">
                {loadingPool ? 'Loading...' : 'Không đủ từ có Pitch Accent trong nguồn này.'}
              </div>
            )}
          </div>
        )}

        {/* ======================== GAME 3: SENTENCE SCRAMBLE ======================== */}
        {game === 'scramble' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <span>
                {isVi ? 'Câu' : 'Puzzle'}:{' '}
                <strong>
                  {Math.min(scrambleIdx + 1, scramblePuzzles.length)} / {scramblePuzzles.length}
                </strong>
              </span>
              <div className="arcade-hud-scores">
                <span>Score: <strong>{scrambleScore}</strong></span>
                <span>Combo: <strong>{scrambleCombo}x</strong></span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={startScramble}>
                <RotateCcw size={14} /> {isVi ? 'Bộ câu mới' : 'New Set'}
              </button>
            </div>

            {scrambleDone ? (
              <div className="arcade-summary-card">
                <Puzzle size={40} className="accent-green" />
                <h2>{isVi ? 'Xuất sắc! Hoàn thành bộ Sentence Scramble!' : 'Sentence Scramble Cleared!'}</h2>
                <p className="arcade-big-score">{scrambleScore} pts</p>
                <button type="button" className="btn btn-primary" onClick={startScramble}>
                  <Play size={15} /> {isVi ? 'Chơi bộ 8 câu mới' : 'Play 8 New Sentences'}
                </button>
              </div>
            ) : currentPuzzle ? (
              <div className="scramble-card">
                <div className="scramble-hint-bar">
                  <span className={`jlpt-badge jlpt-${currentPuzzle.jlpt.toLowerCase()}`}>
                    {currentPuzzle.jlpt}
                  </span>
                  <span className="scramble-translation">💡 {currentPuzzle.translation}</span>
                </div>

                <div
                  className={`scramble-answer-zone ${
                    scrambleStatus === 'correct'
                      ? 'is-correct'
                      : scrambleStatus === 'wrong'
                        ? 'is-wrong'
                        : ''
                  }`}
                >
                  {placedTileIds.length === 0 ? (
                    <span className="muted-note">
                      {isVi
                        ? 'Bấm các mảnh cụm từ bên dưới theo đúng trật tự câu tiếng Nhật...'
                        : 'Click phrase tiles below in natural Japanese order...'}
                    </span>
                  ) : (
                    placedTileIds.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className="scramble-tile placed"
                        disabled={scrambleStatus === 'correct'}
                        onClick={() => {
                          setScrambleStatus('playing');
                          setPlacedTileIds((prev) => prev.filter((x) => x !== id));
                        }}
                      >
                        {currentPuzzle.chunks[id]}
                      </button>
                    ))
                  )}
                </div>

                <div className="scramble-pool-zone">
                  {currentPuzzle.scrambled.map((tile) => {
                    const used = placedTileIds.includes(tile.id);
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        className={`scramble-tile ${used ? 'used' : ''}`}
                        disabled={used || scrambleStatus === 'correct'}
                        onClick={() => {
                          const nextIds = [...placedTileIds, tile.id];
                          setPlacedTileIds(nextIds);
                          setScrambleStatus('playing');
                          if (nextIds.length === currentPuzzle.chunks.length) {
                            checkScrambleAnswer(nextIds);
                          }
                        }}
                      >
                        {tile.text}
                      </button>
                    );
                  })}
                </div>

                <div className="scramble-footer">
                  {scrambleStatus !== 'correct' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          // Auto-place the next correct chunk as a hint
                          const nextExpectedId = placedTileIds.length;
                          if (nextExpectedId < currentPuzzle.chunks.length) {
                            const cleaned = placedTileIds.filter((id, idx) => id === idx);
                            const nextIds = [...cleaned, cleaned.length];
                            setPlacedTileIds(nextIds);
                            setScrambleStatus('playing');
                            if (nextIds.length === currentPuzzle.chunks.length) {
                              checkScrambleAnswer(nextIds);
                            }
                          }
                        }}
                      >
                        <HelpCircle size={14} /> {isVi ? 'Gợi ý 1 mảnh' : 'Hint'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setPlacedTileIds([]);
                          setScrambleStatus('playing');
                        }}
                      >
                        {isVi ? 'Xếp lại' : 'Clear'}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => playJapaneseAudio(currentPuzzle.sentence)}
                      >
                        <Volume2 size={14} /> {isVi ? 'Nghe lại câu' : 'Replay'}
                      </button>
                      {ankiEnabled && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            onMineCard({
                              kind: 'vocab',
                              sourceKey: `scramble:${currentPuzzle.targetWord}`,
                              expression: currentPuzzle.targetWord,
                              reading: currentPuzzle.reading,
                              jlpt: currentPuzzle.jlpt,
                              meaning: currentPuzzle.meaning,
                              sentenceJp: currentPuzzle.sentence,
                              target: 'anki',
                            })
                          }
                        >
                          <PlusCircle size={14} /> + Anki
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setScrambleIdx((i) => i + 1);
                          setPlacedTileIds([]);
                          setScrambleStatus('playing');
                        }}
                      >
                        {isVi ? 'Câu tiếp theo →' : 'Next Sentence →'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="sidebar-empty">Loading sentences...</div>
            )}
          </div>
        )}

        {/* ======================== GAME 4: GRAMMAR SNIPER (60s) ======================== */}
        {game === 'sniper' && (
          <div className="arcade-stage">
            <div className="arcade-hud-row">
              <span className={`sniper-timer ${sniperTimeLeft <= 10 ? 'low' : ''}`}>
                <Timer size={16} /> <strong>{sniperTimeLeft}s</strong>
              </span>
              <div className="arcade-hud-scores">
                <span>Score: <strong>{sniperScore}</strong></span>
                <span>Combo: <strong>{sniperCombo}x</strong></span>
                <span>
                  Acc:{' '}
                  <strong>
                    {sniperTotal > 0 ? Math.round((sniperHits / sniperTotal) * 100) : 100}%
                  </strong>
                </span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={startSniper}>
                <RotateCcw size={14} />
              </button>
            </div>

            {sniperOver ? (
              <div className="arcade-summary-card">
                <Zap size={40} className="accent-amber" />
                <h2>{isVi ? 'Hết 60 giây! Kết quả Grammar Sniper' : 'Time Up! Grammar Sniper Results'}</h2>
                <p className="arcade-big-score">
                  {sniperScore} pts • {sniperHits}/{sniperTotal}
                </p>
                {sniperMissed.length > 0 && (
                  <div className="arcade-missed-list">
                    <h4>{isVi ? 'Mẫu ngữ pháp trả lời nhầm:' : 'Missed Grammar Points:'}</h4>
                    {sniperMissed.map((g) => (
                      <div key={g.key} className="arcade-missed-row">
                        <div>
                          <span className={`jlpt-badge jlpt-${g.jlpt.toLowerCase()}`}>{g.jlpt}</span>{' '}
                          <strong>{g.headword}</strong> —{' '}
                          <span className="muted-note">{g.shortMeaning}</span>
                        </div>
                        <div className="arcade-missed-btns">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              onMineCard({
                                kind: 'grammar',
                                sourceKey: `grammar:${g.key}`,
                                expression: g.headword,
                                reading: g.reading,
                                jlpt: g.jlpt,
                                meaning: g.shortMeaning,
                                target: 'local',
                              })
                            }
                          >
                            <PlusCircle size={13} /> Deck
                          </button>
                          {ankiEnabled && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                onMineCard({
                                  kind: 'grammar',
                                  sourceKey: `grammar:${g.key}`,
                                  expression: g.headword,
                                  reading: g.reading,
                                  jlpt: g.jlpt,
                                  meaning: g.shortMeaning,
                                  target: 'anki',
                                })
                              }
                            >
                              <PlusCircle size={13} /> Anki
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className="btn btn-primary" onClick={startSniper}>
                  <Play size={15} /> {isVi ? 'Bắn tỉa ván mới (60s)' : 'Play 60s Again'}
                </button>
              </div>
            ) : sniperQuestion ? (
              <div
                className={`sniper-card ${
                  sniperFeedback === 'hit'
                    ? 'is-correct'
                    : sniperFeedback === 'miss'
                      ? 'is-wrong'
                      : ''
                }`}
              >
                <div className="sniper-timer-track">
                  <div
                    className="sniper-timer-fill"
                    style={{ width: `${Math.round((sniperTimeLeft / 60) * 100)}%` }}
                  />
                </div>
                <span className={`jlpt-badge jlpt-${sniperQuestion.item.jlpt.toLowerCase()}`}>
                  {sniperQuestion.item.jlpt}
                </span>

                {sniperQuestion.promptIsMeaning ? (
                  <>
                    <div className="muted-note">
                      {isVi ? 'Chọn mẫu ngữ pháp đúng với nghĩa:' : 'Pick the matching grammar pattern:'}
                    </div>
                    <div className="sniper-prompt-meaning">{sniperQuestion.item.shortMeaning}</div>
                  </>
                ) : (
                  <>
                    <div className="muted-note">
                      {isVi ? 'Chọn nghĩa đúng của mẫu ngữ pháp:' : 'Pick the exact meaning:'}
                    </div>
                    <div className="sniper-prompt-jp">{sniperQuestion.item.headword}</div>
                  </>
                )}

                <div className="sniper-options">
                  {sniperQuestion.options.map((opt, idx) => (
                    <button
                      key={opt.key}
                      type="button"
                      className="arcade-choice-btn sniper-opt"
                      onClick={() => answerSniper(opt)}
                    >
                      <span className="sniper-key">{idx + 1}</span>
                      <span>
                        {sniperQuestion.promptIsMeaning ? opt.headword : opt.shortMeaning}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="sidebar-empty">
                {loadingPool
                  ? isVi
                    ? 'Đang tải kho ngữ pháp...'
                    : 'Loading grammar pool...'
                  : isVi
                    ? 'Chưa đủ dữ liệu ngữ pháp cho bộ lọc này.'
                    : 'Not enough grammar entries for this filter.'}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
