import {
  computeRetrievability,
  createInitialSchedule,
  DEFAULT_FSRS_PARAMS,
  previewAllRatings,
  scheduleReview,
  type FsrsCardSchedule,
  type FsrsParams,
  type Rating,
} from '../../electron/srs/fsrs';
import type {
  DueQueueItem,
  JlptLevel,
  RetentionAnalytics,
  SrsCard,
  SrsCardKind,
  SrsCardMode,
  SrsDeckSummary,
  SrsRating,
} from '../types';
import { idbGet, idbSet } from './idbStore';

export interface SrsDeckRecord {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  params: FsrsParams;
  dailyNewLimit: number;
  dailyReviewLimit: number;
}

export interface SrsReviewLogRecord {
  cardId: string;
  deckId: string;
  rating: Rating;
  reviewedAt: number;
  elapsedDays: number;
  scheduledDays: number;
  prevState: string;
  newState: string;
  retrievability: number;
  durationMs: number;
}

interface SrsDbPayload {
  version: number;
  decks: SrsDeckRecord[];
  cards: SrsCard[];
  logs: SrsReviewLogRecord[];
}

const SRS_KV_KEY = 'srs_database_v1';

function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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

function defaultDb(): SrsDbPayload {
  return {
    version: 1,
    decks: [
      {
        id: 'default-immersion',
        name: 'Japanese Immersion Deck',
        description: 'Sentence mining from EPUB books (Vocab & Grammar • FSRS-5)',
        createdAt: Date.now(),
        params: { ...DEFAULT_FSRS_PARAMS },
        dailyNewLimit: 25,
        dailyReviewLimit: 200,
      },
    ],
    cards: [],
    logs: [],
  };
}

export class MobileSrsStore {
  private db: SrsDbPayload = defaultDb();
  private loaded = false;

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    try {
      const stored = await idbGet<SrsDbPayload>('kv', SRS_KV_KEY);
      if (stored && Array.isArray(stored.decks) && stored.decks.length > 0) {
        this.db = {
          version: stored.version || 1,
          decks: stored.decks.map((d) => ({
            ...d,
            params: { ...DEFAULT_FSRS_PARAMS, ...(d.params || {}) },
          })),
          cards: Array.isArray(stored.cards) ? stored.cards : [],
          logs: Array.isArray(stored.logs) ? stored.logs : [],
        };
      }
    } catch {
      this.db = defaultDb();
    }
    this.loaded = true;
  }

  private async save(): Promise<void> {
    await idbSet('kv', SRS_KV_KEY, this.db);
  }

  async getDecks(now = Date.now()): Promise<SrsDeckSummary[]> {
    await this.ensureLoaded();
    return this.db.decks.map((d) => {
      const deckCards = this.db.cards.filter((c) => c.deckId === d.id);
      const active = deckCards.filter(
        (c) => !c.schedule.suspended && (!c.schedule.buriedUntil || c.schedule.buriedUntil <= now)
      );
      let newCount = 0;
      let learningCount = 0;
      let dueReviewCount = 0;
      let matureCount = 0;
      let leechCount = 0;
      let rSum = 0;
      let rCount = 0;

      for (const c of active) {
        if (c.schedule.isLeech) leechCount++;
        if (c.schedule.state === 'new') {
          newCount++;
        } else if (c.schedule.state === 'learning' || c.schedule.state === 'relearning') {
          if (c.schedule.due <= now) learningCount++;
        } else if (c.schedule.state === 'review') {
          if (c.schedule.due <= now) dueReviewCount++;
          if (c.schedule.scheduledDays >= 21) matureCount++;
        }
        if (c.schedule.state !== 'new' && c.schedule.stability > 0 && c.schedule.lastReview) {
          rSum += computeRetrievability(c.schedule, now);
          rCount++;
        }
      }

      return {
        ...d,
        totalCards: deckCards.length,
        newCount,
        learningCount,
        dueReviewCount,
        matureCount,
        leechCount,
        avgRetrievability: rCount > 0 ? Math.round((rSum / rCount) * 1000) / 10 : 100,
      };
    });
  }

  async createDeck(input: {
    name: string;
    description?: string;
    desiredRetention?: number;
    dailyNewLimit?: number;
    dailyReviewLimit?: number;
  }): Promise<SrsDeckSummary> {
    await this.ensureLoaded();
    const deck: SrsDeckRecord = {
      id: makeId('deck'),
      name: input.name.trim() || 'New Deck',
      description: input.description?.trim() || '',
      createdAt: Date.now(),
      params: {
        ...DEFAULT_FSRS_PARAMS,
        desiredRetention: Math.max(0.75, Math.min(0.97, input.desiredRetention ?? 0.9)),
      },
      dailyNewLimit: input.dailyNewLimit ?? 25,
      dailyReviewLimit: input.dailyReviewLimit ?? 200,
    };
    this.db.decks.push(deck);
    await this.save();
    return (await this.getDecks()).find((d) => d.id === deck.id)!;
  }

  async updateDeck(deckId: string, patch: Record<string, unknown>): Promise<SrsDeckSummary | null> {
    await this.ensureLoaded();
    const deck = this.db.decks.find((d) => d.id === deckId);
    if (!deck) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) deck.name = patch.name.trim();
    if (typeof patch.description === 'string') deck.description = patch.description.trim();
    if (typeof patch.desiredRetention === 'number') {
      deck.params.desiredRetention = Math.max(0.75, Math.min(0.97, patch.desiredRetention));
    }
    if (typeof patch.maximumInterval === 'number') {
      deck.params.maximumInterval = Math.max(30, Math.min(36500, patch.maximumInterval));
    }
    if (typeof patch.leechThreshold === 'number') {
      deck.params.leechThreshold = Math.max(2, Math.min(20, patch.leechThreshold));
    }
    if (typeof patch.dailyNewLimit === 'number') deck.dailyNewLimit = Math.max(0, patch.dailyNewLimit);
    if (typeof patch.dailyReviewLimit === 'number') {
      deck.dailyReviewLimit = Math.max(1, patch.dailyReviewLimit);
    }
    await this.save();
    return (await this.getDecks()).find((d) => d.id === deckId) || null;
  }

  async deleteDeck(deckId: string): Promise<void> {
    await this.ensureLoaded();
    if (this.db.decks.length <= 1) return;
    this.db.decks = this.db.decks.filter((d) => d.id !== deckId);
    this.db.cards = this.db.cards.filter((c) => c.deckId !== deckId);
    this.db.logs = this.db.logs.filter((l) => l.deckId !== deckId);
    await this.save();
  }

  async addCard(input: {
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
  }): Promise<{ card: SrsCard; alreadyExisted: boolean }> {
    await this.ensureLoaded();
    const deckId =
      input.deckId && this.db.decks.some((d) => d.id === input.deckId)
        ? input.deckId
        : this.db.decks[0].id;

    const existing = this.db.cards.find(
      (c) => c.sourceKey === input.sourceKey && c.deckId === deckId
    );
    if (existing) {
      return { card: existing, alreadyExisted: true };
    }

    const now = Date.now();
    const card: SrsCard = {
      id: makeId('card'),
      deckId,
      kind: input.kind,
      mode: input.mode || (input.sentenceJp ? 'sentence' : 'word'),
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
      tags: input.tags || [input.kind, input.jlpt || 'other'].filter(Boolean),
      createdAt: now,
      schedule: createInitialSchedule(now),
    };
    this.db.cards.unshift(card);
    await this.save();
    return { card, alreadyExisted: false };
  }

  async getCards(deckId?: string): Promise<SrsCard[]> {
    await this.ensureLoaded();
    if (!deckId) return [...this.db.cards];
    return this.db.cards.filter((c) => c.deckId === deckId);
  }

  async getMinedSourceKeys(): Promise<string[]> {
    await this.ensureLoaded();
    return Array.from(new Set(this.db.cards.map((c) => c.sourceKey)));
  }

  async updateCard(cardId: string, patch: Record<string, unknown>): Promise<SrsCard | null> {
    await this.ensureLoaded();
    const card = this.db.cards.find((c) => c.id === cardId);
    if (!card) return null;
    if (typeof patch.deckId === 'string' && this.db.decks.some((d) => d.id === patch.deckId)) {
      card.deckId = patch.deckId;
    }
    if (patch.mode === 'sentence' || patch.mode === 'cloze' || patch.mode === 'word') {
      card.mode = patch.mode;
    }
    if (typeof patch.expression === 'string' && patch.expression.trim()) {
      card.expression = patch.expression.trim();
    }
    if (typeof patch.reading === 'string') card.reading = patch.reading;
    if (typeof patch.jlpt === 'string') card.jlpt = patch.jlpt as JlptLevel;
    if (typeof patch.meaning === 'string') card.meaning = patch.meaning;
    if (typeof patch.sentenceJp === 'string') card.sentenceJp = patch.sentenceJp;
    if (typeof patch.sentenceEn === 'string') card.sentenceEn = patch.sentenceEn;
    if (typeof patch.sentenceVi === 'string') card.sentenceVi = patch.sentenceVi;
    if (typeof patch.notes === 'string') card.notes = patch.notes;
    if (Array.isArray(patch.tags)) card.tags = patch.tags as string[];
    if (typeof patch.suspended === 'boolean') card.schedule.suspended = patch.suspended;
    if (patch.resetProgress === true) {
      card.schedule = createInitialSchedule(Date.now());
    }
    await this.save();
    return { ...card };
  }

  async deleteCard(cardId: string): Promise<void> {
    await this.ensureLoaded();
    this.db.cards = this.db.cards.filter((c) => c.id !== cardId);
    this.db.logs = this.db.logs.filter((l) => l.cardId !== cardId);
    await this.save();
  }

  async deleteCards(cardIds: string[]): Promise<number> {
    await this.ensureLoaded();
    const idSet = new Set(cardIds);
    const before = this.db.cards.length;
    this.db.cards = this.db.cards.filter((c) => !idSet.has(c.id));
    this.db.logs = this.db.logs.filter((l) => !idSet.has(l.cardId));
    const removed = before - this.db.cards.length;
    if (removed > 0) await this.save();
    return removed;
  }

  async moveCards(cardIds: string[], targetDeckId: string): Promise<number> {
    await this.ensureLoaded();
    if (!this.db.decks.some((d) => d.id === targetDeckId)) return 0;
    const idSet = new Set(cardIds);
    let moved = 0;
    for (const c of this.db.cards) {
      if (idSet.has(c.id) && c.deckId !== targetDeckId) {
        c.deckId = targetDeckId;
        moved++;
      }
    }
    if (moved > 0) await this.save();
    return moved;
  }

  async setSuspendedBulk(cardIds: string[], suspended: boolean): Promise<number> {
    await this.ensureLoaded();
    const idSet = new Set(cardIds);
    let count = 0;
    for (const c of this.db.cards) {
      if (idSet.has(c.id) && c.schedule.suspended !== suspended) {
        c.schedule.suspended = suspended;
        count++;
      }
    }
    if (count > 0) await this.save();
    return count;
  }

  async getDueQueue(deckId?: string, cramMode = false, now = Date.now()): Promise<DueQueueItem[]> {
    await this.ensureLoaded();
    const deck =
      (deckId ? this.db.decks.find((d) => d.id === deckId) : this.db.decks[0]) || this.db.decks[0];
    const pool = this.db.cards.filter((c) => {
      if (deckId && c.deckId !== deckId) return false;
      if (c.schedule.suspended) return false;
      if (!cramMode && c.schedule.buriedUntil && c.schedule.buriedUntil > now) return false;
      return true;
    });

    const todayStart = startOfToday(now);
    const introducedToday = this.db.logs.filter(
      (l) => (!deckId || l.deckId === deckId) && l.prevState === 'new' && l.reviewedAt >= todayStart
    ).length;
    const reviewsToday = this.db.logs.filter(
      (l) =>
        (!deckId || l.deckId === deckId) &&
        l.prevState === 'review' &&
        l.reviewedAt >= todayStart
    ).length;

    const remainingNew = cramMode ? 999 : Math.max(0, deck.dailyNewLimit - introducedToday);
    const remainingRev = cramMode ? 999 : Math.max(0, deck.dailyReviewLimit - reviewsToday);

    const learningDue = pool
      .filter(
        (c) =>
          (c.schedule.state === 'learning' || c.schedule.state === 'relearning') &&
          (cramMode || c.schedule.due <= now)
      )
      .sort((a, b) => a.schedule.due - b.schedule.due);

    const reviewDue = pool
      .filter((c) => c.schedule.state === 'review' && (cramMode || c.schedule.due <= now))
      .sort((a, b) => a.schedule.due - b.schedule.due)
      .slice(0, remainingRev);

    const newCards = pool
      .filter((c) => c.schedule.state === 'new')
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, remainingNew);

    const ordered = cramMode
      ? [...learningDue, ...reviewDue, ...newCards]
      : [...learningDue, ...reviewDue, ...newCards];

    return ordered.map((card) => {
      const cardDeck = this.db.decks.find((d) => d.id === card.deckId) || deck;
      const r =
        card.schedule.state === 'new'
          ? 100
          : Math.round(computeRetrievability(card.schedule, now) * 100);
      return {
        card,
        previews: previewAllRatings(card.schedule, cardDeck.params, now),
        retrievability: r,
      };
    });
  }

  async submitReview(
    cardId: string,
    rating: SrsRating,
    durationMs = 0,
    now = Date.now()
  ): Promise<{ card: SrsCard; intervalLabel: string } | null> {
    await this.ensureLoaded();
    const card = this.db.cards.find((c) => c.id === cardId);
    if (!card) return null;
    const deck = this.db.decks.find((d) => d.id === card.deckId) || this.db.decks[0];

    const prevState = card.schedule.state;
    const prevRetrievability = computeRetrievability(card.schedule, now);
    const res = scheduleReview(card.schedule, rating, deck.params, now);
    card.schedule = res.schedule;

    this.db.logs.push({
      cardId: card.id,
      deckId: card.deckId,
      rating,
      reviewedAt: now,
      elapsedDays: res.schedule.elapsedDays,
      scheduledDays: res.schedule.scheduledDays,
      prevState,
      newState: res.schedule.state,
      retrievability: prevRetrievability,
      durationMs,
    });
    if (this.db.logs.length > 100_000) {
      this.db.logs = this.db.logs.slice(-100_000);
    }

    await this.save();
    return { card: { ...card }, intervalLabel: res.intervalLabel };
  }

  async getAnalytics(deckId?: string, now = Date.now()): Promise<RetentionAnalytics> {
    await this.ensureLoaded();
    const cards = deckId ? this.db.cards.filter((c) => c.deckId === deckId) : this.db.cards;
    const logs = deckId ? this.db.logs.filter((l) => l.deckId === deckId) : this.db.logs;

    const active = cards.filter((c) => !c.schedule.suspended);
    const todayStart = startOfToday(now);

    let newCards = 0;
    let learningCards = 0;
    let youngCards = 0;
    let matureCards = 0;
    let leechCards = 0;
    let dueNow = 0;
    let rSum = 0;
    let rCount = 0;

    for (const c of active) {
      if (c.schedule.isLeech) leechCards++;
      if (c.schedule.state === 'new') {
        newCards++;
        dueNow++;
      } else if (c.schedule.state === 'learning' || c.schedule.state === 'relearning') {
        learningCards++;
        if (c.schedule.due <= now) dueNow++;
      } else {
        if (c.schedule.scheduledDays >= 21) matureCards++;
        else youngCards++;
        if (c.schedule.due <= now) dueNow++;
      }

      if (c.schedule.state !== 'new' && c.schedule.stability > 0 && c.schedule.lastReview) {
        rSum += computeRetrievability(c.schedule, now);
        rCount++;
      }
    }

    const suspendedCards = cards.length - active.length;
    const avgRetrievability = rCount > 0 ? Math.round((rSum / rCount) * 1000) / 10 : 100;
    const reviewedToday = logs.filter((l) => l.reviewedAt >= todayStart).length;

    const calcRetention = (sinceTs: number) => {
      const reviewLogs = logs.filter((l) => l.prevState === 'review' && l.reviewedAt >= sinceTs);
      if (reviewLogs.length === 0) return 100;
      const passed = reviewLogs.filter((l) => l.rating >= 2).length;
      return Math.round((passed / reviewLogs.length) * 1000) / 10;
    };

    const activeDays = new Set(logs.map((l) => dayKey(l.reviewedAt)));
    let streakDays = 0;
    let checkTs = activeDays.has(dayKey(now)) ? now : now - 86_400_000;
    while (activeDays.has(dayKey(checkTs))) {
      streakDays++;
      checkTs -= 86_400_000;
    }

    const jlptMastery: RetentionAnalytics['jlptMastery'] = {
      N5: { total: 0, mature: 0, learning: 0 },
      N4: { total: 0, mature: 0, learning: 0 },
      N3: { total: 0, mature: 0, learning: 0 },
      N2: { total: 0, mature: 0, learning: 0 },
      N1: { total: 0, mature: 0, learning: 0 },
      other: { total: 0, mature: 0, learning: 0 },
    };
    for (const c of active) {
      const bucket = jlptMastery[c.jlpt] || jlptMastery.other;
      bucket.total++;
      if (c.schedule.state === 'review' && c.schedule.scheduledDays >= 21) bucket.mature++;
      else if (c.schedule.state !== 'new') bucket.learning++;
    }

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
      avgRetrievability,
      streakDays,
      jlptMastery,
      heatmap60d,
      forecast14d,
    };
  }

  async exportAnkiTsv(deckId?: string): Promise<string> {
    const cards = await this.getCards(deckId);
    const esc = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
    const lines = [
      '#separator:tab',
      '#html:true',
      '#columns:Expression\tReading\tMeaning\tSentenceJP\tSentenceEN\tJLPT\tPitch\tTags',
    ];
    for (const c of cards) {
      lines.push(
        [
          esc(c.expression),
          esc(c.reading),
          esc(c.meaning),
          esc(c.sentenceJp),
          esc(c.sentenceEn),
          c.jlpt,
          c.pitch.join(','),
          c.tags.join(' '),
        ].join('\t')
      );
    }
    return lines.join('\n');
  }

  async exportRawData(): Promise<SrsDbPayload> {
    await this.ensureLoaded();
    return {
      version: this.db.version,
      decks: this.db.decks.map((d) => ({ ...d, params: { ...d.params } })),
      cards: this.db.cards.map((c) => ({ ...c, schedule: { ...c.schedule } })),
      logs: this.db.logs.map((l) => ({ ...l })),
    };
  }

  async importMergeData(incoming: {
    decks?: SrsDeckRecord[];
    cards?: SrsCard[];
    logs?: SrsReviewLogRecord[];
  }): Promise<{ addedDecks: number; addedCards: number; updatedCards: number; addedLogs: number }> {
    await this.ensureLoaded();
    let addedDecks = 0;
    let addedCards = 0;
    let updatedCards = 0;
    let addedLogs = 0;

    const deckIds = new Set(this.db.decks.map((d) => d.id));
    for (const d of incoming.decks || []) {
      if (!d || !d.id || deckIds.has(d.id)) continue;
      this.db.decks.push({
        ...d,
        params: { ...DEFAULT_FSRS_PARAMS, ...(d.params || {}) },
      });
      deckIds.add(d.id);
      addedDecks++;
    }

    const defaultDeckId = this.db.decks[0]?.id || 'default-immersion';
    const cardById = new Map(this.db.cards.map((c) => [c.id, c]));
    const cardBySourceKey = new Map(this.db.cards.map((c) => [c.sourceKey, c]));

    for (const inc of incoming.cards || []) {
      if (!inc || !inc.id || !inc.expression) continue;
      const existing =
        cardById.get(inc.id) || (inc.sourceKey ? cardBySourceKey.get(inc.sourceKey) : undefined);
      if (!existing) {
        const cloned: SrsCard = {
          ...inc,
          deckId: deckIds.has(inc.deckId) ? inc.deckId : defaultDeckId,
          schedule: { ...createInitialSchedule(), ...(inc.schedule || {}) } as FsrsCardSchedule,
        };
        this.db.cards.push(cloned);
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

    const logKeys = new Set(this.db.logs.map((l) => `${l.cardId}:${l.reviewedAt}`));
    for (const l of incoming.logs || []) {
      if (!l || !l.cardId || !l.reviewedAt) continue;
      const key = `${l.cardId}:${l.reviewedAt}`;
      if (logKeys.has(key)) continue;
      this.db.logs.push({ ...l });
      logKeys.add(key);
      addedLogs++;
    }
    if (addedLogs > 0) {
      this.db.logs.sort((a, b) => a.reviewedAt - b.reviewedAt);
      if (this.db.logs.length > 100_000) {
        this.db.logs = this.db.logs.slice(-100_000);
      }
    }

    await this.save();
    return { addedDecks, addedCards, updatedCards, addedLogs };
  }
}
