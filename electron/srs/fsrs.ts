/**
 * Official FSRS-6 (Free Spaced Repetition Scheduler v6 — Anki 25.07+ / 2026) Memory Engine
 *
 * Implements the 21-parameter DSR memory model (Difficulty D, Stability S, Retrievability R)
 * introduced in Anki 25.07+:
 * - 21 default weights (w0..w20) trained on hundreds of millions of real Anki reviews
 * - Personalizable forgetting-curve decay parameter w20 (decay = -w20, factor = 0.9^(-1/w20) - 1)
 * - FSRS-6 same-day review stability damping (w17, w18, w19) with monotonic recall invariant (S' >= S for Good/Easy)
 * - Supports pasting custom 21-parameter FSRS-6 weights optimized in Anki Desktop!
 */

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export type Rating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy
export type AutoReorderMode = 'created' | 'jlpt-asc' | 'shortest-sentence' | 'common-first';

export const FSRS_VERSION = 'FSRS-6';

// Official FSRS-6 default 21 parameters (Anki 25.07+ / open-spaced-repetition)
export const DEFAULT_FSRS6_WEIGHTS: readonly number[] = [
  0.212, 1.2931, 2.3065, 8.2956, // w0..w3: initial stability for Again / Hard / Good / Easy
  6.4133, 0.8334, 3.0194, 0.001, // w4..w7: initial & updated difficulty + mean reversion
  1.8722, 0.1666, 0.796,         // w8..w10: recall stability growth
  1.4835, 0.0614, 0.2629, 1.6483,// w11..w14: post-lapse forget stability
  0.6014, 1.8729,                // w15: hard penalty, w16: easy bonus
  0.5425, 0.0912, 0.0658,        // w17..w19: FSRS-6 same-day short-term stability + damping
  0.1542,                        // w20: FSRS-6 trainable forgetting-curve decay
];

export interface FsrsParams {
  /** Target retention rate (0.70 - 0.99, default 0.90) */
  desiredRetention: number;
  /** Maximum review interval in days (default 36500 = 100 years, Anki standard) */
  maximumInterval: number;
  /** Learning steps in minutes for new cards (default [1, 10]) */
  learningStepsMin: number[];
  /** Relearning steps in minutes after a lapse (default [10]) */
  relearningStepsMin: number[];
  /** Lapse count threshold to flag card as Leech (default 4) */
  leechThreshold: number;
  /** Enable slight interval fuzzing to prevent review spikes */
  enableFuzz: boolean;
  /** Optional custom 21-parameter FSRS-6 weights (defaults to official Anki FSRS-6 weights) */
  weights?: number[];
  /** AutoReorder add-on strategy for New cards */
  autoReorderMode?: AutoReorderMode;
}

export const DEFAULT_FSRS_PARAMS: FsrsParams = {
  desiredRetention: 0.9,
  maximumInterval: 36500,
  learningStepsMin: [1, 10],
  relearningStepsMin: [10],
  leechThreshold: 4,
  enableFuzz: true,
  weights: [...DEFAULT_FSRS6_WEIGHTS],
};

export interface FsrsCardSchedule {
  state: CardState;
  due: number; // epoch ms
  stability: number; // days
  difficulty: number; // 1..10
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  stepIndex: number;
  lastReview: number | null;
  suspended: boolean;
  buriedUntil: number | null;
  isLeech: boolean;
}

export function createInitialSchedule(now = Date.now()): FsrsCardSchedule {
  return {
    state: 'new',
    due: now,
    stability: 0,
    difficulty: 5,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    stepIndex: 0,
    lastReview: null,
    suspended: false,
    buriedUntil: null,
    isLeech: false,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function resolveWeights(params?: Partial<FsrsParams>): readonly number[] {
  const custom = params?.weights;
  if (
    Array.isArray(custom) &&
    custom.length === 21 &&
    custom.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    return custom;
  }
  return DEFAULT_FSRS6_WEIGHTS;
}

function decayAndFactor(w: readonly number[]): { decay: number; factor: number } {
  const w20 = clamp(w[20], 0.05, 0.8);
  const decay = -w20;
  const factor = Math.pow(0.9, 1 / decay) - 1;
  return { decay, factor };
}

/**
 * Computes real-time FSRS-6 Retrievability R(t, S) in [0, 1]:
 * probability the learner still recalls this card right now.
 */
export function computeRetrievability(
  card: FsrsCardSchedule,
  now = Date.now(),
  params?: Partial<FsrsParams>
): number {
  if (card.state === 'new' || card.stability <= 0 || !card.lastReview) return 0;
  const elapsedDays = Math.max(0, (now - card.lastReview) / 86_400_000);
  const w = resolveWeights(params);
  const { decay, factor } = decayAndFactor(w);
  return Math.pow(1 + (factor * elapsedDays) / card.stability, decay);
}

function nextIntervalDays(
  stability: number,
  desiredRetention: number,
  maxInterval: number,
  fuzz: boolean,
  w: readonly number[]
): number {
  const dr = clamp(desiredRetention, 0.7, 0.99);
  const { decay, factor } = decayAndFactor(w);
  const raw = (stability / factor) * (Math.pow(dr, 1 / decay) - 1);
  let days = Math.max(1, Math.round(raw));
  if (fuzz && days >= 4) {
    const delta = Math.max(1, Math.round(days * 0.05));
    const offset = Math.floor(Math.random() * (delta * 2 + 1)) - delta;
    days = Math.max(1, days + offset);
  }
  return clamp(days, 1, maxInterval);
}

function initStability(rating: Rating, w: readonly number[]): number {
  return Math.max(0.1, w[rating - 1]);
}

function initDifficulty(rating: Rating, w: readonly number[]): number {
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10);
}

function nextDifficulty(d: number, rating: Rating, w: readonly number[]): number {
  const deltaD = -w[6] * (rating - 3);
  const dNext = d + deltaD * ((10 - d) / 9);
  // Mean reversion toward initial Easy difficulty (FSRS-5/6)
  const d0Easy = initDifficulty(4, w);
  return clamp(w[7] * d0Easy + (1 - w[7]) * dNext, 1, 10);
}

/**
 * FSRS-6 Same-Day / Short-Term Stability Update with w19 damping & Good/Easy monotonic invariant
 */
function shortTermStability(s: number, rating: Rating, w: readonly number[]): number {
  const safeS = Math.max(0.1, s);
  const sInc = Math.exp(w[17] * (rating - 3 + w[18])) * Math.pow(safeS, -w[19]);
  const sNext = safeS * (rating >= 3 ? Math.max(1, sInc) : sInc);
  return Math.max(0.1, sNext);
}

function nextRecallStability(
  d: number,
  s: number,
  r: number,
  rating: Rating,
  w: readonly number[]
): number {
  const hardPenalty = rating === 2 ? w[15] : 1;
  const easyBonus = rating === 4 ? w[16] : 1;
  const growth =
    Math.exp(w[8]) *
    (11 - d) *
    Math.pow(s, -w[9]) *
    (Math.exp((1 - r) * w[10]) - 1) *
    hardPenalty *
    easyBonus;
  const sNext = s * (1 + growth);
  return Math.max(0.1, rating >= 3 ? Math.max(s, sNext) : sNext);
}

function nextForgetStability(d: number, s: number, r: number, w: readonly number[]): number {
  const sNew =
    w[11] *
    Math.pow(d, -w[12]) *
    (Math.pow(s + 1, w[13]) - 1) *
    Math.exp((1 - r) * w[14]);
  return Math.max(0.1, Math.min(sNew, s));
}

export interface ReviewOutcome {
  schedule: FsrsCardSchedule;
  intervalLabel: string;
}

export function formatIntervalMs(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(ms / 86_400_000);
  if (days < 30) return `${days}d`;
  if (days < 365) return `${(days / 30).toFixed(1).replace(/\.0$/, '')}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}

/**
 * Computes the next FSRS-6 schedule for a card given a Rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 * Deterministic when `previewMode = true` (disables fuzzing so interval labels don't jitter).
 */
export function scheduleReview(
  prev: FsrsCardSchedule,
  rating: Rating,
  params: FsrsParams = DEFAULT_FSRS_PARAMS,
  now = Date.now(),
  previewMode = false
): ReviewOutcome {
  const w = resolveWeights(params);
  const fuzz = params.enableFuzz && !previewMode;
  const next: FsrsCardSchedule = { ...prev };
  const elapsedDays = prev.lastReview ? Math.max(0, (now - prev.lastReview) / 86_400_000) : 0;

  next.elapsedDays = elapsedDays;
  next.lastReview = now;
  next.reps = prev.reps + 1;
  next.buriedUntil = null;

  const learnSteps = params.learningStepsMin.length > 0 ? params.learningStepsMin : [1, 10];
  const relearnSteps = params.relearningStepsMin.length > 0 ? params.relearningStepsMin : [10];

  if (prev.state === 'new') {
    next.difficulty = initDifficulty(rating, w);
    next.stability = initStability(rating, w);

    if (rating === 1) {
      next.state = 'learning';
      next.stepIndex = 0;
      const ms = learnSteps[0] * 60_000;
      next.due = now + ms;
      next.scheduledDays = 0;
      return { schedule: next, intervalLabel: formatIntervalMs(ms) };
    }
    if (rating === 2) {
      next.state = 'learning';
      next.stepIndex = 0;
      const avgMin =
        learnSteps.length > 1
          ? Math.round((learnSteps[0] + learnSteps[1]) / 2)
          : Math.round(learnSteps[0] * 1.5);
      const ms = Math.max(1, avgMin) * 60_000;
      next.due = now + ms;
      next.scheduledDays = 0;
      return { schedule: next, intervalLabel: formatIntervalMs(ms) };
    }
    if (rating === 3) {
      if (learnSteps.length > 1) {
        next.state = 'learning';
        next.stepIndex = 1;
        const ms = learnSteps[1] * 60_000;
        next.due = now + ms;
        next.scheduledDays = 0;
        return { schedule: next, intervalLabel: formatIntervalMs(ms) };
      }
      next.state = 'review';
      const days = nextIntervalDays(
        next.stability,
        params.desiredRetention,
        params.maximumInterval,
        fuzz,
        w
      );
      next.scheduledDays = days;
      next.due = now + days * 86_400_000;
      return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
    }
    // Easy (4): graduate immediately with FSRS-6 Easy stability
    next.state = 'review';
    const days = nextIntervalDays(
      next.stability,
      params.desiredRetention,
      params.maximumInterval,
      fuzz,
      w
    );
    next.scheduledDays = days;
    next.due = now + days * 86_400_000;
    return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
  }

  if (prev.state === 'learning' || prev.state === 'relearning') {
    const steps = prev.state === 'learning' ? learnSteps : relearnSteps;
    next.stability = shortTermStability(Math.max(0.1, prev.stability), rating, w);
    next.difficulty = nextDifficulty(prev.difficulty, rating, w);

    if (rating === 1) {
      next.stepIndex = 0;
      const ms = steps[0] * 60_000;
      next.due = now + ms;
      next.scheduledDays = 0;
      return { schedule: next, intervalLabel: formatIntervalMs(ms) };
    }
    if (rating === 2) {
      const curMin = steps[Math.min(prev.stepIndex, steps.length - 1)];
      const ms = Math.max(1, Math.round(curMin * 1.3)) * 60_000;
      next.due = now + ms;
      next.scheduledDays = 0;
      return { schedule: next, intervalLabel: formatIntervalMs(ms) };
    }
    if (rating === 3) {
      const nextStep = prev.stepIndex + 1;
      if (nextStep < steps.length) {
        next.stepIndex = nextStep;
        const ms = steps[nextStep] * 60_000;
        next.due = now + ms;
        next.scheduledDays = 0;
        return { schedule: next, intervalLabel: formatIntervalMs(ms) };
      }
      next.state = 'review';
      next.stepIndex = 0;
      const days = nextIntervalDays(
        next.stability,
        params.desiredRetention,
        params.maximumInterval,
        fuzz,
        w
      );
      next.scheduledDays = days;
      next.due = now + days * 86_400_000;
      return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
    }
    // Easy: graduate immediately with bonus
    next.state = 'review';
    next.stepIndex = 0;
    const days = Math.max(
      2,
      nextIntervalDays(
        next.stability * 1.3,
        params.desiredRetention,
        params.maximumInterval,
        fuzz,
        w
      )
    );
    next.scheduledDays = days;
    next.due = now + days * 86_400_000;
    return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
  }

  // Review state (Full FSRS-6 DSR update)
  const r = computeRetrievability(prev, now, params);
  next.difficulty = nextDifficulty(prev.difficulty, rating, w);

  if (rating === 1) {
    // Lapse -> Relearning + Leech check!
    next.lapses = prev.lapses + 1;
    next.isLeech = next.lapses >= params.leechThreshold;
    next.stability = nextForgetStability(next.difficulty, Math.max(0.1, prev.stability), r, w);
    next.state = 'relearning';
    next.stepIndex = 0;
    const ms = relearnSteps[0] * 60_000;
    next.due = now + ms;
    next.scheduledDays = 0;
    return { schedule: next, intervalLabel: formatIntervalMs(ms) };
  }

  // Successful recall (Hard / Good / Easy)
  if (elapsedDays < 1) {
    next.stability = shortTermStability(Math.max(0.1, prev.stability), rating, w);
  } else {
    next.stability = nextRecallStability(next.difficulty, Math.max(0.1, prev.stability), r, rating, w);
  }
  next.state = 'review';
  let days = nextIntervalDays(
    next.stability,
    params.desiredRetention,
    params.maximumInterval,
    fuzz,
    w
  );

  // Enforce monotonic ordering: Hard <= Good < Easy
  if (rating === 2 && days > Math.max(1, Math.round(prev.scheduledDays * 1.2))) {
    days = Math.max(1, Math.round(prev.scheduledDays * 1.2));
  }
  if (rating === 4 && days <= prev.scheduledDays) {
    days = Math.min(params.maximumInterval, prev.scheduledDays + 1);
  }

  next.scheduledDays = days;
  next.due = now + days * 86_400_000;
  return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
}

export function previewAllRatings(
  card: FsrsCardSchedule,
  params: FsrsParams = DEFAULT_FSRS_PARAMS,
  now = Date.now()
): Record<Rating, string> {
  return {
    1: scheduleReview(card, 1, params, now, true).intervalLabel,
    2: scheduleReview(card, 2, params, now, true).intervalLabel,
    3: scheduleReview(card, 3, params, now, true).intervalLabel,
    4: scheduleReview(card, 4, params, now, true).intervalLabel,
  };
}
