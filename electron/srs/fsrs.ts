/**
 * True FSRS-5 (Free Spaced Repetition Scheduler v5) Memory Engine
 *
 * Implements the three-component memory model (Difficulty D, Stability S, Retrievability R)
 * proven to achieve higher retention with fewer reviews than legacy Anki SM-2,
 * plus Japanese immersion-specific features (Leech detection, fuzzing, retention analytics).
 */

export type CardState = 'new' | 'learning' | 'review' | 'relearning';
export type Rating = 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy

export interface FsrsParams {
  /** Target retention rate (0.80 - 0.97, default 0.90) */
  desiredRetention: number;
  /** Maximum review interval in days (default 36500 = 100 years) */
  maximumInterval: number;
  /** Learning steps in minutes for new cards (default [1, 10]) */
  learningStepsMin: number[];
  /** Relearning steps in minutes after a lapse (default [10]) */
  relearningStepsMin: number[];
  /** Lapse count threshold to flag card as Leech (default 4) */
  leechThreshold: number;
  /** Enable slight interval fuzzing to prevent review spikes */
  enableFuzz: boolean;
}

export const DEFAULT_FSRS_PARAMS: FsrsParams = {
  desiredRetention: 0.9,
  maximumInterval: 3650,
  learningStepsMin: [1, 10],
  relearningStepsMin: [10],
  leechThreshold: 4,
  enableFuzz: true,
};

// Official FSRS-5 default 19 weights (trained on hundreds of millions of real Anki reviews)
const W = [
  0.40255, 1.18385, 3.173, 15.69105, // w0..w3: initial stability for Again/Hard/Good/Easy
  7.1949, 0.5345, 1.4604, 0.0046,    // w4..w7: initial & updated difficulty
  1.54575, 0.1192, 1.01925,          // w8..w10: recall stability growth
  1.9395, 0.11, 0.29605, 2.2698,     // w11..w14: forget stability
  0.2315, 2.9898,                    // w15: hard penalty, w16: easy bonus
  0.51655, 0.6621,                   // w17..w18: same-day short-term stability
];

const DECAY = -0.5;
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1; // 19/81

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

/**
 * Computes real-time Retrievability R(t, S) in [0, 1]:
 * probability the learner still recalls this card right now.
 */
export function computeRetrievability(card: FsrsCardSchedule, now = Date.now()): number {
  if (card.state === 'new' || card.stability <= 0 || !card.lastReview) return 0;
  const elapsedDays = Math.max(0, (now - card.lastReview) / 86_400_000);
  return Math.pow(1 + (FACTOR * elapsedDays) / card.stability, DECAY);
}

function nextIntervalDays(stability: number, desiredRetention: number, maxInterval: number, fuzz: boolean): number {
  const raw = (stability / FACTOR) * (Math.pow(desiredRetention, 1 / DECAY) - 1);
  let days = Math.max(1, Math.round(raw));
  if (fuzz && days >= 4) {
    const delta = Math.max(1, Math.round(days * 0.05));
    const offset = Math.floor(Math.random() * (delta * 2 + 1)) - delta;
    days = Math.max(1, days + offset);
  }
  return clamp(days, 1, maxInterval);
}

function initStability(rating: Rating): number {
  return Math.max(0.1, W[rating - 1]);
}

function initDifficulty(rating: Rating): number {
  return clamp(W[4] - Math.exp(W[5] * (rating - 1)) + 1, 1, 10);
}

function nextDifficulty(d: number, rating: Rating): number {
  const deltaD = -W[6] * (rating - 3);
  const dNext = d + deltaD * ((10 - d) / 9);
  // Mean reversion toward initial Easy difficulty (FSRS-5)
  const d0Easy = initDifficulty(4);
  return clamp(W[7] * d0Easy + (1 - W[7]) * dNext, 1, 10);
}

function shortTermStability(s: number, rating: Rating): number {
  return Math.max(0.1, s * Math.exp(W[17] * (rating - 3 + W[18])));
}

function nextRecallStability(d: number, s: number, r: number, rating: Rating): number {
  const hardPenalty = rating === 2 ? W[15] : 1;
  const easyBonus = rating === 4 ? W[16] : 1;
  const growth =
    Math.exp(W[8]) *
    (11 - d) *
    Math.pow(s, -W[9]) *
    (Math.exp((1 - r) * W[10]) - 1) *
    hardPenalty *
    easyBonus;
  return Math.max(0.1, s * (1 + growth));
}

function nextForgetStability(d: number, s: number, r: number): number {
  const sNew =
    W[11] *
    Math.pow(d, -W[12]) *
    (Math.pow(s + 1, W[13]) - 1) *
    Math.exp((1 - r) * W[14]);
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
 * Computes the next schedule for a card given a Rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 * Deterministic when `previewMode = true` (disables fuzzing so interval labels don't jitter).
 */
export function scheduleReview(
  prev: FsrsCardSchedule,
  rating: Rating,
  params: FsrsParams = DEFAULT_FSRS_PARAMS,
  now = Date.now(),
  previewMode = false
): ReviewOutcome {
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
    next.difficulty = initDifficulty(rating);
    next.stability = initStability(rating);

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
      const avgMin = learnSteps.length > 1 ? Math.round((learnSteps[0] + learnSteps[1]) / 2) : learnSteps[0] * 1.5;
      const ms = avgMin * 60_000;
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
      const days = nextIntervalDays(next.stability, params.desiredRetention, params.maximumInterval, fuzz);
      next.scheduledDays = days;
      next.due = now + days * 86_400_000;
      return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
    }
    // Easy (4): graduate immediately with FSRS Easy stability
    next.state = 'review';
    const days = nextIntervalDays(next.stability, params.desiredRetention, params.maximumInterval, fuzz);
    next.scheduledDays = days;
    next.due = now + days * 86_400_000;
    return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
  }

  if (prev.state === 'learning' || prev.state === 'relearning') {
    const steps = prev.state === 'learning' ? learnSteps : relearnSteps;
    next.stability = shortTermStability(Math.max(0.1, prev.stability), rating);
    next.difficulty = nextDifficulty(prev.difficulty, rating);

    if (rating === 1) {
      next.stepIndex = 0;
      const ms = steps[0] * 60_000;
      next.due = now + ms;
      next.scheduledDays = 0;
      return { schedule: next, intervalLabel: formatIntervalMs(ms) };
    }
    if (rating === 2) {
      const curMin = steps[Math.min(prev.stepIndex, steps.length - 1)];
      const ms = Math.round(curMin * 1.3) * 60_000;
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
      // Graduate to review!
      next.state = 'review';
      next.stepIndex = 0;
      const days = nextIntervalDays(next.stability, params.desiredRetention, params.maximumInterval, fuzz);
      next.scheduledDays = days;
      next.due = now + days * 86_400_000;
      return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
    }
    // Easy: graduate immediately with bonus
    next.state = 'review';
    next.stepIndex = 0;
    const days = Math.max(
      2,
      nextIntervalDays(next.stability * 1.3, params.desiredRetention, params.maximumInterval, fuzz)
    );
    next.scheduledDays = days;
    next.due = now + days * 86_400_000;
    return { schedule: next, intervalLabel: formatIntervalMs(days * 86_400_000) };
  }

  // Review state (Full FSRS-5 DSR update)
  const r = computeRetrievability(prev, now);
  next.difficulty = nextDifficulty(prev.difficulty, rating);

  if (rating === 1) {
    // Lapse -> Relearning + Leech check!
    next.lapses = prev.lapses + 1;
    next.isLeech = next.lapses >= params.leechThreshold;
    next.stability = nextForgetStability(next.difficulty, Math.max(0.1, prev.stability), r);
    next.state = 'relearning';
    next.stepIndex = 0;
    const ms = relearnSteps[0] * 60_000;
    next.due = now + ms;
    next.scheduledDays = 0;
    return { schedule: next, intervalLabel: formatIntervalMs(ms) };
  }

  // Successful recall (Hard / Good / Easy)
  if (elapsedDays < 1) {
    next.stability = shortTermStability(Math.max(0.1, prev.stability), rating);
  } else {
    next.stability = nextRecallStability(next.difficulty, Math.max(0.1, prev.stability), r, rating);
  }
  next.state = 'review';
  let days = nextIntervalDays(next.stability, params.desiredRetention, params.maximumInterval, fuzz);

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
