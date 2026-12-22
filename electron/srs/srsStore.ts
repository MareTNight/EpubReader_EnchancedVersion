import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  computeRetrievability,
  createInitialSchedule,
  DEFAULT_FSRS_PARAMS,
  previewAllRatings,
  scheduleReview,
  type AutoReorderMode,
  type FsrsCardSchedule,
  type FsrsParams,
  type Rating,
} from './fsrs';
import type { JlptLevel } from '../grammar/types';

export type SrsCardKind = 'vocab' | 'grammar';
export type SrsCardMode = 'sentence' | 'cloze' | 'word';

export interface SrsDeck {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  params: FsrsParams;
  dailyNewLimit: number;
  dailyReviewLimit: number;
}

export interface SrsCard {
  id: string;
  deckId: string;
  kind: SrsCardKind;
  mode: SrsCardMode;
  /** Unique dedup key (e.g., "vocab:12345" or "grammar:にもかかわらず") */
  sourceKey: string;
  expression: string;
  reading: string;
  jlpt: JlptLevel;
  pitch: number[];
  meaning: string;
  /** Real immersion sentence from the EPUB book */
  sentenceJp: string;
  sentenceEn: string;
  sentenceVi?: string;
  /** Extra real Tatoeba / Bee's Dictionary examples */
  extraExamples: Array<{ jp: string; en: string }>;
  bookTitle?: string;
  notes?: string;
  tags: string[];
  createdAt: number;
  schedule: FsrsCardSchedule;
}

export interface SrsReviewLog {
  cardId: string;
  deckId: string;
  rating: Rating;
  reviewedAt: number;
  elapsedDays: number;
  scheduledDays: number;
  prevIntervalDays?: number;
  prevState: string;
  newState: string;
  retrievability: number;
  durationMs: number;
}

export interface TrueRetentionBucket {
  passed: number;
  failed: number;
  total: number;
  rate: number | null;
}

export interface TrueRetentionPeriod {
  key: 'today' | 'yesterday' | 'week' | 'month' | 'all';
  young: TrueRetentionBucket;
  mature: TrueRetentionBucket;
  total: TrueRetentionBucket;
}

export interface DeckSummary extends SrsDeck {
  totalCards: number;
  newCount: number;
  learningCount: number;
  dueReviewCount: number;
  matureCount: number;
  leechCount: number;
  avgRetrievability: number;
}

export interface RetentionAnalytics {
  totalCards: number;
  newCards: number;
  learningCards: number;
  youngCards: number;
  matureCards: number;
  leechCards: number;
  suspendedCards: number;
  dueNow: number;
  reviewedToday: number;
  trueRetention7d: number;
  trueRetention30d: number;
  trueRetentionAll: number;
  trueRetentionTable: TrueRetentionPeriod[];
  avgRetrievability: number;
  streakDays: number;
  jlptMastery: Record<JlptLevel, { total: number; mature: number; learning: number }>;
  /** Daily review counts for the past 60 days: YYYY-MM-DD -> count */
  heatmap60d: Array<{ date: string; count: number }>;
  /** Forecast of due cards for the next 14 days */
  forecast14d: Array<{ dayOffset: number; label: string; count: number }>;
}

interface SrsDatabasePayload {
  version: number;
  decks: SrsDeck[];
  cards: SrsCard[];
  logs: SrsReviewLog[];
}

function dayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfToday(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

interface UndoReviewEntry {
  cardId: string;
  prevSchedule: FsrsCardSchedule;
  prevMode: SrsCardMode;
  reviewedAt: number;
  buriedSiblings: Array<{ cardId: string; prevBuriedUntil: number | null }>;
}

export class SrsStore {
  private readonly dbPath: string;
  private decks: SrsDeck[] = [];
  private cards: SrsCard[] = [];
  private logs: SrsReviewLog[] = [];
  private undoStack: UndoReviewEntry[] = [];

  constructor(userDataDir: string) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.dbPath = path.join(userDataDir, 'srs-immersion-db.json');
    this.load();
    this.ensureDefaultDeck();
  }

  private load(): void {
    if (!fs.existsSync(this.dbPath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.dbPath, 'utf8')) as SrsDatabasePayload;
      if (Array.isArray(parsed.decks)) this.decks = parsed.decks;
      if (Array.isArray(parsed.cards)) this.cards = parsed.cards;
      if (Array.isArray(parsed.logs)) this.logs = parsed.logs;
    } catch {
      this.decks = [];
      this.cards = [];
      this.logs = [];
    }
  }

  private save(): void {
    const payload: SrsDatabasePayload = {
      version: 1,
      decks: this.decks,
      cards: this.cards,
      logs: this.logs.slice(-50_000),
    };
    fs.writeFileSync(this.dbPath, JSON.stringify(payload, null, 2), 'utf8');
  }

  private ensureDefaultDeck(): void {
    if (this.decks.length === 0) {
      this.decks.push({
        id: 'default-immersion',
        name: 'Japanese Immersion Deck',
        description: 'FSRS-5 mined sentences, JLPT vocab & grammar points from your EPUB books',
        createdAt: Date.now(),
        params: { ...DEFAULT_FSRS_PARAMS },
        dailyNewLimit: 20,
        dailyReviewLimit: 200,
      });
      this.save();
    }
  }

  getDecks(now = Date.now()): DeckSummary[] {
    const todayStart = startOfToday(now);
    return this.decks.map((deck) => {
      const dc = this.cards.filter((c) => c.deckId === deck.id && !c.schedule.suspended);
      const newCount = dc.filter((c) => c.schedule.state === 'new').length;
      const learningCount = dc.filter(
        (c) =>
          (c.schedule.state === 'learning' || c.schedule.state === 'relearning') &&
          c.schedule.due <= now + 20 * 60_000
      ).length;
      const dueReviewCount = dc.filter(
        (c) =>
          c.schedule.state === 'review' &&
          c.schedule.due <= now &&
          (!c.schedule.buriedUntil || c.schedule.buriedUntil <= todayStart)
      ).length;
      const matureCount = dc.filter(
        (c) => c.schedule.state === 'review' && c.schedule.scheduledDays >= 21
      ).length;
      const leechCount = dc.filter((c) => c.schedule.isLeech).length;
      const activeReviewCards = dc.filter((c) => c.schedule.state === 'review' && c.schedule.stability > 0);
      const avgRet =
        activeReviewCards.length > 0
          ? activeReviewCards.reduce((sum, c) => sum + computeRetrievability(c.schedule, now), 0) /
            activeReviewCards.length
          : 1;

      return {
        ...deck,
        totalCards: dc.length,
        newCount,
        learningCount,
        dueReviewCount,
        matureCount,
        leechCount,
        avgRetrievability: Math.round(avgRet * 100),
      };
    });
  }

  createDeck(input: {
    name: string;
    description?: string;
    desiredRetention?: number;
    dailyNewLimit?: number;
    dailyReviewLimit?: number;
  }): SrsDeck {
    const deck: SrsDeck = {
      id: crypto.randomUUID(),
      name: input.name.trim() || 'New Deck',
      description: input.description?.trim() || '',
      createdAt: Date.now(),
      params: {
        ...DEFAULT_FSRS_PARAMS,
        desiredRetention: input.desiredRetention ?? DEFAULT_FSRS_PARAMS.desiredRetention,
      },
      dailyNewLimit: input.dailyNewLimit ?? 20,
      dailyReviewLimit: input.dailyReviewLimit ?? 200,
    };
    this.decks.push(deck);
    this.save();
    return deck;
  }

  updateDeck(
    deckId: string,
    patch: Partial<Pick<SrsDeck, 'name' | 'description' | 'dailyNewLimit' | 'dailyReviewLimit'>> & {
      desiredRetention?: number;
      leechThreshold?: number;
      maximumInterval?: number;
      weights?: number[];
      learningStepsMin?: number[];
      relearningStepsMin?: number[];
      autoReorderMode?: AutoReorderMode;
    }
  ): SrsDeck | null {
    const idx = this.decks.findIndex((d) => d.id === deckId);
    if (idx === -1) return null;
    const cur = this.decks[idx];
    const updated: SrsDeck = {
      ...cur,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.dailyNewLimit !== undefined ? { dailyNewLimit: patch.dailyNewLimit } : {}),
      ...(patch.dailyReviewLimit !== undefined ? { dailyReviewLimit: patch.dailyReviewLimit } : {}),
      params: {
        ...cur.params,
        ...(patch.desiredRetention !== undefined
          ? { desiredRetention: Math.max(0.7, Math.min(0.99, patch.desiredRetention)) }
          : {}),
        ...(patch.leechThreshold !== undefined ? { leechThreshold: patch.leechThreshold } : {}),
        ...(patch.maximumInterval !== undefined ? { maximumInterval: patch.maximumInterval } : {}),
        ...(Array.isArray(patch.weights) && patch.weights.length === 21
          ? { weights: [...patch.weights] }
          : {}),
        ...(Array.isArray(patch.learningStepsMin) && patch.learningStepsMin.length > 0
          ? { learningStepsMin: patch.learningStepsMin }
          : {}),
        ...(Array.isArray(patch.relearningStepsMin) && patch.relearningStepsMin.length > 0
          ? { relearningStepsMin: patch.relearningStepsMin }
          : {}),
        ...(patch.autoReorderMode !== undefined ? { autoReorderMode: patch.autoReorderMode } : {}),
      },
    };
    this.decks[idx] = updated;
    this.save();
    return updated;
  }

  deleteDeck(deckId: string): void {
    if (this.decks.length <= 1) return; // keep at least 1 deck
    this.decks = this.decks.filter((d) => d.id !== deckId);
    this.cards = this.cards.filter((c) => c.deckId !== deckId);
    this.save();
  }

  addCard(input: {
    deckId?: string;
    kind: SrsCardKind;
    mode?: SrsCardMode;
    sourceKey: string;
    expression: string;
    reading?: string;
    jlpt?: JlptLevel;
    pitch?: number[];
    meaning: string;
    sentenceJp?: string;
    sentenceEn?: string;
    sentenceVi?: string;
    extraExamples?: Array<{ jp: string; en: string }>;
    bookTitle?: string;
    notes?: string;
    tags?: string[];
  }): { card: SrsCard; alreadyExisted: boolean } {
    const deckId =
      input.deckId && this.decks.some((d) => d.id === input.deckId)
        ? input.deckId
        : this.decks[0].id;

    // Prevent exact duplicates in the same deck
    const existing = this.cards.find(
      (c) => c.deckId === deckId && c.sourceKey === input.sourceKey
    );
    if (existing) {
      // Enrich existing card if new sentence/translation arrived
      if (input.sentenceJp && !existing.sentenceJp) existing.sentenceJp = input.sentenceJp;
      if (input.sentenceEn && !existing.sentenceEn) existing.sentenceEn = input.sentenceEn;
      if (input.sentenceVi && !existing.sentenceVi) existing.sentenceVi = input.sentenceVi;
      this.save();
      return { card: existing, alreadyExisted: true };
    }

    const defaultMode: SrsCardMode =
      input.mode || (input.kind === 'grammar' && input.sentenceJp ? 'cloze' : input.sentenceJp ? 'sentence' : 'word');

    const card: SrsCard = {
      id: crypto.randomUUID(),
      deckId,
      kind: input.kind,
      mode: defaultMode,
      sourceKey: input.sourceKey,
      expression: input.expression,
      reading: input.reading || '',
      jlpt: input.jlpt || 'other',
      pitch: input.pitch || [],
      meaning: input.meaning,
      sentenceJp: input.sentenceJp || '',
      sentenceEn: input.sentenceEn || '',
      sentenceVi: input.sentenceVi || '',
      extraExamples: input.extraExamples || [],
      bookTitle: input.bookTitle,
      notes: input.notes || '',
      tags: input.tags || [input.kind, ...(input.jlpt && input.jlpt !== 'other' ? [input.jlpt] : [])],
      createdAt: Date.now(),
      schedule: createInitialSchedule(),
    };

    this.cards.unshift(card);
    this.save();
    return { card, alreadyExisted: false };
  }

  getCards(deckId?: string): SrsCard[] {
    return deckId ? this.cards.filter((c) => c.deckId === deckId) : [...this.cards];
  }

  getMinedSourceKeys(): string[] {
    return Array.from(new Set(this.cards.map((c) => c.sourceKey)));
  }

  updateCard(
    cardId: string,
    patch: Partial<
      Pick<
        SrsCard,
        | 'expression'
        | 'reading'
        | 'jlpt'
        | 'mode'
        | 'meaning'
        | 'sentenceJp'
        | 'sentenceEn'
        | 'sentenceVi'
        | 'notes'
        | 'tags'
        | 'deckId'
      >
    > & { suspended?: boolean; resetSchedule?: boolean }
  ): SrsCard | null {
    const idx = this.cards.findIndex((c) => c.id === cardId);
    if (idx === -1) return null;
    const cur = this.cards[idx];
    const updated: SrsCard = {
      ...cur,
      ...(patch.expression !== undefined ? { expression: patch.expression } : {}),
      ...(patch.reading !== undefined ? { reading: patch.reading } : {}),
      ...(patch.jlpt !== undefined ? { jlpt: patch.jlpt } : {}),
      ...(patch.mode !== undefined ? { mode: patch.mode } : {}),
      ...(patch.meaning !== undefined ? { meaning: patch.meaning } : {}),
      ...(patch.sentenceJp !== undefined ? { sentenceJp: patch.sentenceJp } : {}),
      ...(patch.sentenceEn !== undefined ? { sentenceEn: patch.sentenceEn } : {}),
      ...(patch.sentenceVi !== undefined ? { sentenceVi: patch.sentenceVi } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
      ...(patch.deckId !== undefined ? { deckId: patch.deckId } : {}),
      schedule: patch.resetSchedule
        ? createInitialSchedule()
        : {
            ...cur.schedule,
            ...(patch.suspended !== undefined ? { suspended: patch.suspended } : {}),
          },
    };
    this.cards[idx] = updated;
    this.save();
    return updated;
  }

  deleteCard(cardId: string): void {
    this.cards = this.cards.filter((c) => c.id !== cardId);
    this.logs = this.logs.filter((l) => l.cardId !== cardId);
    this.save();
  }

  deleteCards(cardIds: string[]): number {
    const idSet = new Set(cardIds);
    const before = this.cards.length;
    this.cards = this.cards.filter((c) => !idSet.has(c.id));
    this.logs = this.logs.filter((l) => !idSet.has(l.cardId));
    const removed = before - this.cards.length;
    if (removed > 0) this.save();
    return removed;
  }

  moveCards(cardIds: string[], targetDeckId: string): number {
    if (!this.decks.some((d) => d.id === targetDeckId)) return 0;
    const idSet = new Set(cardIds);
    let moved = 0;
    for (const c of this.cards) {
      if (idSet.has(c.id) && c.deckId !== targetDeckId) {
        c.deckId = targetDeckId;
        moved++;
      }
    }
    if (moved > 0) this.save();
    return moved;
  }

  setSuspendedBulk(cardIds: string[], suspended: boolean): number {
    const idSet = new Set(cardIds);
    let changed = 0;
    for (const c of this.cards) {
      if (idSet.has(c.id) && c.schedule.suspended !== suspended) {
        c.schedule.suspended = suspended;
        changed++;
      }
    }
    if (changed > 0) this.save();
    return changed;
  }

  /**
   * Builds the optimal FSRS-5 review queue for a deck (or all decks):
   * 1. Due learning / relearning cards (highest urgency)
   * 2. Due review cards sorted by lowest Retrievability R first (saves memories right before forgetting!)
   * 3. New cards up to dailyNewLimit (minus new cards already introduced today)
   */
  getDueQueue(
    deckId?: string,
    now = Date.now(),
    cramMode = false
  ): Array<{ card: SrsCard; previews: Record<Rating, string>; retrievability: number }> {
    const todayStart = startOfToday(now);
    const targetDeck = deckId ? this.decks.find((d) => d.id === deckId) : this.decks[0];
    const params = targetDeck?.params || DEFAULT_FSRS_PARAMS;

    const pool = this.cards.filter(
      (c) => (!deckId || c.deckId === deckId) && !c.schedule.suspended
    );

    if (cramMode) {
      return pool.slice(0, 50).map((card) => ({
        card,
        previews: previewAllRatings(card.schedule, params, now),
        retrievability: Math.round(computeRetrievability(card.schedule, now) * 100),
      }));
    }

    const introducedToday = this.logs.filter(
      (l) =>
        l.reviewedAt >= todayStart &&
        l.prevState === 'new' &&
        (!deckId || l.deckId === deckId)
    ).length;

    const reviewedToday = this.logs.filter(
      (l) =>
        l.reviewedAt >= todayStart &&
        l.prevState === 'review' &&
        (!deckId || l.deckId === deckId)
    ).length;

    const learning = pool
      .filter(
        (c) =>
          (c.schedule.state === 'learning' || c.schedule.state === 'relearning') &&
          c.schedule.due <= now + 15 * 60_000 &&
          (!c.schedule.buriedUntil || c.schedule.buriedUntil <= todayStart)
      )
      .sort((a, b) => a.schedule.due - b.schedule.due);

    const remainingReviewQuota = Math.max(0, (targetDeck?.dailyReviewLimit ?? 200) - reviewedToday);
    const reviews = pool
      .filter(
        (c) =>
          c.schedule.state === 'review' &&
          c.schedule.due <= now &&
          (!c.schedule.buriedUntil || c.schedule.buriedUntil <= todayStart)
      )
      // FSRS-6 superpower: prioritize cards with lowest Retrievability R (closest to forgetting!)
      .sort(
        (a, b) =>
          computeRetrievability(a.schedule, now, params) -
          computeRetrievability(b.schedule, now, params)
      )
      .slice(0, remainingReviewQuota);

    const remainingNewQuota = Math.max(0, (targetDeck?.dailyNewLimit ?? 20) - introducedToday);
    const jlptOrder: Record<JlptLevel, number> = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5, other: 6 };
    const reorderMode: AutoReorderMode = params.autoReorderMode || 'created';
    const news = pool
      .filter(
        (c) =>
          c.schedule.state === 'new' &&
          (!c.schedule.buriedUntil || c.schedule.buriedUntil <= todayStart)
      )
      .sort((a, b) => {
        if (reorderMode === 'jlpt-asc') {
          const d = (jlptOrder[a.jlpt] || 6) - (jlptOrder[b.jlpt] || 6);
          return d !== 0 ? d : a.createdAt - b.createdAt;
        }
        if (reorderMode === 'shortest-sentence') {
          const la = a.sentenceJp ? a.sentenceJp.length : 999;
          const lb = b.sentenceJp ? b.sentenceJp.length : 999;
          return la !== lb ? la - lb : (jlptOrder[a.jlpt] || 6) - (jlptOrder[b.jlpt] || 6);
        }
        if (reorderMode === 'common-first') {
          const sa = (jlptOrder[a.jlpt] || 6) * 20 + Math.min(80, a.sentenceJp.length || 40);
          const sb = (jlptOrder[b.jlpt] || 6) * 20 + Math.min(80, b.sentenceJp.length || 40);
          return sa !== sb ? sa - sb : a.createdAt - b.createdAt;
        }
        return a.createdAt - b.createdAt;
      })
      .slice(0, remainingNewQuota);

    const ordered = [...learning, ...reviews, ...news];

    return ordered.map((card) => {
      const deckParams = this.decks.find((d) => d.id === card.deckId)?.params || params;
      return {
        card,
        previews: previewAllRatings(card.schedule, deckParams, now),
        retrievability: Math.round(computeRetrievability(card.schedule, now, deckParams) * 100),
      };
    });
  }

  submitReview(
    cardId: string,
    rating: Rating,
    durationMs = 0,
    now = Date.now()
  ): { card: SrsCard; intervalLabel: string } | null {
    const idx = this.cards.findIndex((c) => c.id === cardId);
    if (idx === -1) return null;
    const card = this.cards[idx];
    const deck = this.decks.find((d) => d.id === card.deckId);
    const params = deck?.params || DEFAULT_FSRS_PARAMS;

    const prevScheduleSnapshot: FsrsCardSchedule = { ...card.schedule };
    const prevModeSnapshot: SrsCardMode = card.mode;
    const prevState = card.schedule.state;
    const prevR = computeRetrievability(card.schedule, now, params);
    const outcome = scheduleReview(card.schedule, rating, params, now, false);

    // Auto-switch Leech cards to Cloze mode if they have a real sentence to boost active recall!
    let nextMode = card.mode;
    if (outcome.schedule.isLeech && card.sentenceJp && card.mode === 'word') {
      nextMode = 'cloze';
    }

    const updated: SrsCard = {
      ...card,
      mode: nextMode,
      schedule: outcome.schedule,
    };
    this.cards[idx] = updated;

    // Sibling burying: bury other cards from the exact same book sentence until tomorrow
    const buriedSiblings: Array<{ cardId: string; prevBuriedUntil: number | null }> = [];
    if (card.sentenceJp && card.sentenceJp.length > 8) {
      const tomorrowStart = startOfToday(now) + 86_400_000;
      for (const other of this.cards) {
        if (
          other.id !== card.id &&
          other.deckId === card.deckId &&
          other.sentenceJp === card.sentenceJp &&
          other.schedule.state === 'review'
        ) {
          buriedSiblings.push({ cardId: other.id, prevBuriedUntil: other.schedule.buriedUntil });
          other.schedule.buriedUntil = tomorrowStart;
        }
      }
    }

    this.undoStack.push({
      cardId: card.id,
      prevSchedule: prevScheduleSnapshot,
      prevMode: prevModeSnapshot,
      reviewedAt: now,
      buriedSiblings,
    });
    if (this.undoStack.length > 25) this.undoStack.shift();

    this.logs.push({
      cardId: card.id,
      deckId: card.deckId,
      rating,
      reviewedAt: now,
      elapsedDays: outcome.schedule.elapsedDays,
      scheduledDays: outcome.schedule.scheduledDays,
      prevIntervalDays: prevScheduleSnapshot.scheduledDays,
      prevState,
      newState: outcome.schedule.state,
      retrievability: prevR,
      durationMs: Math.min(durationMs, 120_000),
    });

    this.save();
    return { card: updated, intervalLabel: outcome.intervalLabel };
  }

  /** Anki-style Undo (Ctrl+Z): restores the exact previous FSRS-6 schedule & removes revlog */
  undoLastReview(): SrsCard | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    const idx = this.cards.findIndex((c) => c.id === entry.cardId);
    if (idx === -1) return null;

    const restored: SrsCard = {
      ...this.cards[idx],
      mode: entry.prevMode,
      schedule: { ...entry.prevSchedule },
    };
    this.cards[idx] = restored;

    for (const sib of entry.buriedSiblings) {
      const other = this.cards.find((c) => c.id === sib.cardId);
      if (other) other.schedule.buriedUntil = sib.prevBuriedUntil;
    }

    // Remove the matching revlog entry
    for (let i = this.logs.length - 1; i >= 0; i--) {
      if (this.logs[i].cardId === entry.cardId && this.logs[i].reviewedAt === entry.reviewedAt) {
        this.logs.splice(i, 1);
        break;
      }
    }

    this.save();
    return restored;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** Anki-style Bury Card (B key): skips card until tomorrow midnight without penalizing FSRS stability */
  buryCard(cardId: string, now = Date.now()): boolean {
    const card = this.cards.find((c) => c.id === cardId);
    if (!card) return false;
    card.schedule.buriedUntil = startOfToday(now) + 86_400_000;
    this.save();
    return true;
  }

  unburyAll(deckId?: string): number {
    let count = 0;
    for (const c of this.cards) {
      if ((!deckId || c.deckId === deckId) && c.schedule.buriedUntil) {
        c.schedule.buriedUntil = null;
        count++;
      }
    }
    if (count > 0) this.save();
    return count;
  }

  getAnalytics(deckId?: string, now = Date.now()): RetentionAnalytics {
    const cards = deckId ? this.cards.filter((c) => c.deckId === deckId) : this.cards;
    const logs = deckId ? this.logs.filter((l) => l.deckId === deckId) : this.logs;
    const todayStart = startOfToday(now);

    const active = cards.filter((c) => !c.schedule.suspended);
    const newCards = active.filter((c) => c.schedule.state === 'new').length;
    const learningCards = active.filter(
      (c) => c.schedule.state === 'learning' || c.schedule.state === 'relearning'
    ).length;
    const youngCards = active.filter(
      (c) => c.schedule.state === 'review' && c.schedule.scheduledDays < 21
    ).length;
    const matureCards = active.filter(
      (c) => c.schedule.state === 'review' && c.schedule.scheduledDays >= 21
    ).length;
    const leechCards = active.filter((c) => c.schedule.isLeech).length;
    const suspendedCards = cards.length - active.length;
    const dueNow = active.filter(
      (c) =>
        c.schedule.state === 'new' ||
        c.schedule.due <= now
    ).length;

    const reviewedToday = logs.filter((l) => l.reviewedAt >= todayStart).length;

    // True Retention = % of review-state cards answered Hard/Good/Easy (rating >= 2)
    const buildBucket = (subset: SrsReviewLog[]): TrueRetentionBucket => {
      const passed = subset.filter((l) => l.rating >= 2).length;
      const total = subset.length;
      const failed = total - passed;
      return {
        passed,
        failed,
        total,
        rate: total > 0 ? Math.round((passed / total) * 1000) / 10 : null,
      };
    };

    const buildPeriod = (
      key: TrueRetentionPeriod['key'],
      fromTs: number,
      toTs: number
    ): TrueRetentionPeriod => {
      const rev = logs.filter(
        (l) => l.prevState === 'review' && l.reviewedAt >= fromTs && l.reviewedAt < toTs
      );
      const young = rev.filter((l) => (l.prevIntervalDays ?? l.elapsedDays ?? 0) < 21);
      const mature = rev.filter((l) => (l.prevIntervalDays ?? l.elapsedDays ?? 0) >= 21);
      return {
        key,
        young: buildBucket(young),
        mature: buildBucket(mature),
        total: buildBucket(rev),
      };
    };

    const trueRetentionTable: TrueRetentionPeriod[] = [
      buildPeriod('today', todayStart, now + 1),
      buildPeriod('yesterday', todayStart - 86_400_000, todayStart),
      buildPeriod('week', now - 7 * 86_400_000, now + 1),
      buildPeriod('month', now - 30 * 86_400_000, now + 1),
      buildPeriod('all', 0, now + 1),
    ];

    const calcRetention = (sinceTs: number) => {
      const subset = logs.filter((l) => l.reviewedAt >= sinceTs && l.prevState === 'review');
      if (subset.length === 0) return 100;
      const passed = subset.filter((l) => l.rating >= 2).length;
      return Math.round((passed / subset.length) * 1000) / 10;
    };

    const reviewCards = active.filter((c) => c.schedule.state === 'review' && c.schedule.stability > 0);
    const avgRetrievability =
      reviewCards.length > 0
        ? Math.round(
            (reviewCards.reduce((s, c) => s + computeRetrievability(c.schedule, now), 0) /
              reviewCards.length) *
              1000
          ) / 10
        : 100;

    // Study streak
    const daysWithReviews = new Set(logs.map((l) => dayKey(l.reviewedAt)));
    let streakDays = 0;
    for (let offset = 0; offset < 3650; offset++) {
      const k = dayKey(now - offset * 86_400_000);
      if (daysWithReviews.has(k)) {
        streakDays++;
      } else if (offset === 0) {
        continue; // allow today not yet reviewed if yesterday had a streak
      } else {
        break;
      }
    }

    // JLPT mastery breakdown
    const jlptMastery: RetentionAnalytics['jlptMastery'] = {
      N1: { total: 0, mature: 0, learning: 0 },
      N2: { total: 0, mature: 0, learning: 0 },
      N3: { total: 0, mature: 0, learning: 0 },
      N4: { total: 0, mature: 0, learning: 0 },
      N5: { total: 0, mature: 0, learning: 0 },
      other: { total: 0, mature: 0, learning: 0 },
    };
    for (const c of active) {
      const bucket = jlptMastery[c.jlpt] || jlptMastery.other;
      bucket.total++;
      if (c.schedule.state === 'review' && c.schedule.scheduledDays >= 21) bucket.mature++;
      else if (c.schedule.state !== 'new') bucket.learning++;
    }

    // 60-day heatmap
    const dayCounts = new Map<string, number>();
    for (const l of logs) {
      const k = dayKey(l.reviewedAt);
      dayCounts.set(k, (dayCounts.get(k) || 0) + 1);
    }
    const heatmap60d: Array<{ date: string; count: number }> = [];
    for (let i = 59; i >= 0; i--) {
      const k = dayKey(now - i * 86_400_000);
      heatmap60d.push({ date: k, count: dayCounts.get(k) || 0 });
    }

    // 14-day due forecast
    const forecast14d: Array<{ dayOffset: number; label: string; count: number }> = [];
    for (let d = 0; d < 14; d++) {
      const dayStart = todayStart + d * 86_400_000;
      const dayEnd = dayStart + 86_400_000;
      const count = active.filter((c) => {
        if (c.schedule.state === 'new') return false;
        if (d === 0) return c.schedule.due < dayEnd;
        return c.schedule.due >= dayStart && c.schedule.due < dayEnd;
      }).length;
      const dt = new Date(dayStart);
      forecast14d.push({
        dayOffset: d,
        label: d === 0 ? 'Today' : `${dt.getMonth() + 1}/${dt.getDate()}`,
        count,
      });
    }

    return {
      totalCards: cards.length,
      newCards,
      learningCards,
      youngCards,
      matureCards,
      leechCards,
      suspendedCards,
      dueNow,
      reviewedToday,
      trueRetention7d: calcRetention(now - 7 * 86_400_000),
      trueRetention30d: calcRetention(now - 30 * 86_400_000),
      trueRetentionAll: calcRetention(0),
      trueRetentionTable,
      avgRetrievability,
      streakDays,
      jlptMastery,
      heatmap60d,
      forecast14d,
    };
  }

  exportRawData(): SrsDatabasePayload {
    return {
      version: 1,
      decks: this.decks.map((d) => ({ ...d, params: { ...d.params } })),
      cards: this.cards.map((c) => ({ ...c, schedule: { ...c.schedule } })),
      logs: this.logs.map((l) => ({ ...l })),
    };
  }

  importMergeData(incoming: {
    decks?: SrsDeck[];
    cards?: SrsCard[];
    logs?: SrsReviewLog[];
  }): { addedDecks: number; addedCards: number; updatedCards: number; addedLogs: number } {
    let addedDecks = 0;
    let addedCards = 0;
    let updatedCards = 0;
    let addedLogs = 0;

    const deckIds = new Set(this.decks.map((d) => d.id));
    for (const d of incoming.decks || []) {
      if (!d || !d.id || deckIds.has(d.id)) continue;
      this.decks.push({
        ...d,
        params: { ...DEFAULT_FSRS_PARAMS, ...(d.params || {}) },
      });
      deckIds.add(d.id);
      addedDecks++;
    }

    const defaultDeckId = this.decks[0]?.id || 'default-immersion';
    const cardById = new Map<string, SrsCard>(this.cards.map((c) => [c.id, c]));
    const cardBySourceKey = new Map<string, SrsCard>(this.cards.map((c) => [c.sourceKey, c]));

    for (const inc of incoming.cards || []) {
      if (!inc || !inc.id || !inc.expression) continue;
      const existing =
        cardById.get(inc.id) || (inc.sourceKey ? cardBySourceKey.get(inc.sourceKey) : undefined);
      if (!existing) {
        const cloned: SrsCard = {
          ...inc,
          deckId: deckIds.has(inc.deckId) ? inc.deckId : defaultDeckId,
          schedule: { ...createInitialSchedule(), ...(inc.schedule || {}) },
        };
        this.cards.push(cloned);
        cardById.set(cloned.id, cloned);
        if (cloned.sourceKey) cardBySourceKey.set(cloned.sourceKey, cloned);
        addedCards++;
      } else {
        const incLast = inc.schedule?.lastReview || 0;
        const curLast = existing.schedule?.lastReview || 0;
        const incReps = inc.schedule?.reps || 0;
        const curReps = existing.schedule?.reps || 0;
        let changed = false;
        if (incLast > curLast || (incLast === curLast && incReps > curReps)) {
          existing.schedule = { ...existing.schedule, ...inc.schedule };
          changed = true;
        }
        if (!existing.sentenceVi && inc.sentenceVi) {
          existing.sentenceVi = inc.sentenceVi;
          changed = true;
        }
        if (!existing.sentenceEn && inc.sentenceEn) {
          existing.sentenceEn = inc.sentenceEn;
          changed = true;
        }
        if (!existing.notes && inc.notes) {
          existing.notes = inc.notes;
          changed = true;
        }
        if (changed) updatedCards++;
      }
    }

    const logKeys = new Set(this.logs.map((l) => `${l.cardId}:${l.reviewedAt}`));
    for (const l of incoming.logs || []) {
      if (!l || !l.cardId || !l.reviewedAt) continue;
      const key = `${l.cardId}:${l.reviewedAt}`;
      if (logKeys.has(key)) continue;
      this.logs.push({ ...l });
      logKeys.add(key);
      addedLogs++;
    }
    if (addedLogs > 0) {
      this.logs.sort((a, b) => a.reviewedAt - b.reviewedAt);
      if (this.logs.length > 50_000) {
        this.logs = this.logs.slice(-50_000);
      }
    }

    this.save();
    return { addedDecks, addedCards, updatedCards, addedLogs };
  }

  /** Exports Anki-ready TSV (importable directly into Anki Desktop with VI+EN+Examples!) */
  exportAnkiTsv(deckId?: string): string {
    const cards = this.getCards(deckId);
    const esc = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
    const lines = [
      '#separator:tab',
      '#html:true',
      '#columns:Expression\tReading\tMeaning\tSentenceJP\tSentenceVI\tSentenceEN\tExtraExamples\tJLPT\tPitch\tBook\tNotes\tTags',
    ];
    for (const c of cards) {
      const exHtml = c.extraExamples
        .slice(0, 3)
        .map((e) => `${e.jp}${e.en ? ` — <i>${e.en}</i>` : ''}`)
        .join('<br>');
      const richTags = Array.from(
        new Set([
          ...c.tags,
          `ttsu::${c.kind}`,
          c.jlpt !== 'other' ? `jlpt::${c.jlpt}` : '',
        ].filter(Boolean))
      );
      lines.push(
        [
          esc(c.expression),
          esc(c.reading),
          esc(c.meaning),
          esc(c.sentenceJp),
          esc(c.sentenceVi || ''),
          esc(c.sentenceEn || ''),
          esc(exHtml),
          c.jlpt,
          c.pitch.join(','),
          esc(c.bookTitle || ''),
          esc(c.notes || ''),
          richTags.join(' '),
        ].join('\t')
      );
    }
    return lines.join('\n');
  }
}
