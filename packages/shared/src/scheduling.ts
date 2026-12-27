import { createEmptyCard, fsrs, type Card as FsrsCard, type FSRS, type Grade } from 'ts-fsrs';
import { clozeNumbers } from './cloze.js';
import { LEARN_AHEAD_MS } from './constants.js';
import type { Card, CardType, RatingLog, ReviewLog, Settings, Unit } from './entities.js';
import { studyDay, studyDayEnd } from './time.js';

export type RatingValue = 1 | 2 | 3 | 4;
export const RATINGS: { value: RatingValue; label: 'Again' | 'Hard' | 'Good' | 'Easy' }[] = [
  { value: 1, label: 'Again' }, { value: 2, label: 'Hard' }, { value: 3, label: 'Good' }, { value: 4, label: 'Easy' },
];

const engines = new Map<number, FSRS>();
/** Fuzz stays off so that every device computes the same schedule from the same logs. */
function engine(retention: number): FSRS {
  let e = engines.get(retention);
  if (!e) {
    e = fsrs({ request_retention: retention, enable_fuzz: false, enable_short_term: true, maximum_interval: 3650 });
    engines.set(retention, e);
  }
  return e;
}

export function newUnit(ord: number, createdAt: number): Unit {
  return { ord, due: createdAt, stability: 0, difficulty: 0, reps: 0, lapses: 0, state: 0, step: 0, scheduledDays: 0, lastReview: null };
}

function toFsrs(u: Unit): FsrsCard {
  const base = createEmptyCard(new Date(u.due));
  return { ...base, stability: u.stability, difficulty: u.difficulty, reps: u.reps, lapses: u.lapses, state: u.state as FsrsCard['state'], learning_steps: u.step, scheduled_days: u.scheduledDays, ...(u.lastReview === null ? {} : { last_review: new Date(u.lastReview) }) };
}
function fromFsrs(ord: number, c: FsrsCard): Unit {
  return { ord, due: c.due.getTime(), stability: c.stability, difficulty: c.difficulty, reps: c.reps, lapses: c.lapses, state: c.state, step: c.learning_steps, scheduledDays: c.scheduled_days, lastReview: c.last_review ? new Date(c.last_review).getTime() : null };
}

export function applyRating(unit: Unit, rating: RatingValue, at: number, retention: number): Unit {
  // A device with a slow clock can log a review "before" the previous one. Time never runs backwards for a card.
  const now = Math.max(at, unit.lastReview ?? 0);
  return fromFsrs(unit.ord, engine(retention).next(toFsrs(unit), new Date(now), rating as Grade).card);
}
export function previewRatings(unit: Unit, at: number, retention: number): Record<RatingValue, number> {
  const out = {} as Record<RatingValue, number>;
  for (const { value } of RATINGS) out[value] = applyRating(unit, value, at, retention).due - at;
  return out;
}
export function retrievability(unit: Unit, at: number): number {
  return unit.state === 0 ? 0 : engine(0.9).retrievability(toFsrs(unit), new Date(Math.max(at, unit.lastReview ?? 0)));
}

/** Ratings that still count, in the one order every device agrees on. */
export function effectiveLogs(logs: readonly ReviewLog[]): RatingLog[] {
  const undone = new Set<string>();
  for (const l of logs) if (l.kind === 'undo') undone.add(l.targetId);
  return logs.filter((l): l is RatingLog => l.kind === 'rating' && !undone.has(l.id)).sort(compareLogs);
}
export const compareLogs = (a: ReviewLog, b: ReviewLog) => a.reviewedAt - b.reviewedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function unitOrds(card: { type: CardType; front: string }): number[] {
  if (card.type === 'reversed') return [0, 1];
  if (card.type === 'cloze') return clozeNumbers(card.front);
  return [0];
}

/** Rebuilds a card's schedule from nothing but its content and its logs. */
export function deriveUnits(card: { type: CardType; front: string; createdAt: number }, logs: readonly ReviewLog[]): Unit[] {
  const byOrd = new Map<number, RatingLog[]>();
  for (const l of effectiveLogs(logs)) (byOrd.get(l.ord) ?? byOrd.set(l.ord, []).get(l.ord)!).push(l);
  return unitOrds(card).map((ord) =>
    (byOrd.get(ord) ?? []).reduce((u, l) => applyRating(u, l.rating as RatingValue, l.reviewedAt, l.retention), newUnit(ord, card.createdAt)),
  );
}

/* ---------- Study queue ---------- */
export interface QueueItem { cardId: string; deckId: string; unit: Unit }
export interface Queue {
  items: QueueItem[];
  counts: { learning: number; review: number; fresh: number; total: number };
  /** Learning cards that become due later in this session. */
  waiting: QueueItem[];
  /** Cards held back by the daily limits. */
  held: { fresh: number; review: number };
}
export interface QueueInput {
  cards: readonly Pick<Card, 'id' | 'deckId' | 'suspended' | 'deletedAt' | 'units' | 'createdAt'>[];
  /** Decks that can be studied: not deleted and not archived. */
  deckIds: ReadonlySet<string>;
  logs: readonly ReviewLog[];
  settings: Pick<Settings, 'timezone' | 'dayRollover' | 'newPerDay' | 'maxReviews'>;
  now: number;
  onlyDeck?: string;
}

export function buildQueue({ cards, deckIds, logs, settings, now, onlyDeck }: QueueInput): Queue {
  const today = studyDay(now, settings.timezone, settings.dayRollover);
  const dayEnd = studyDayEnd(today, settings.timezone, settings.dayRollover);

  // What was already done today counts against the daily limits.
  const seenBefore = new Set<string>();
  const introduced = new Set<string>();
  const reviewed = new Set<string>();
  const touchedToday = new Map<string, Set<number>>();
  for (const l of effectiveLogs(logs)) {
    const key = `${l.cardId}:${l.ord}`;
    const isToday = l.reviewedAt >= dayEnd - 2 * 86_400_000 && studyDay(l.reviewedAt, settings.timezone, settings.dayRollover) === today;
    if (isToday) {
      if (!seenBefore.has(key)) introduced.add(key);
      else if (!introduced.has(key)) reviewed.add(key);
      (touchedToday.get(l.cardId) ?? touchedToday.set(l.cardId, new Set()).get(l.cardId)!).add(l.ord);
    }
    seenBefore.add(key);
  }

  const learning: QueueItem[] = [];
  const waiting: QueueItem[] = [];
  const review: QueueItem[] = [];
  const fresh: (QueueItem & { createdAt: number })[] = [];
  for (const card of cards) {
    if (card.suspended || card.deletedAt !== null || !deckIds.has(card.deckId) || (onlyDeck && card.deckId !== onlyDeck)) continue;
    let taken = false;
    for (const unit of card.units) {
      const item = { cardId: card.id, deckId: card.deckId, unit };
      if (unit.state === 1 || unit.state === 3) {
        if (unit.due <= now) learning.push(item);
        else if (unit.due < dayEnd) waiting.push(item);
        else continue;
        taken = true;
        continue;
      }
      // Two sides of one card on the same day would give the answer away.
      const siblingToday = [...(touchedToday.get(card.id) ?? [])].some((o) => o !== unit.ord);
      if (taken || siblingToday) continue;
      if (unit.state === 2 && unit.due < dayEnd) { review.push(item); taken = true; }
      else if (unit.state === 0) { fresh.push({ ...item, createdAt: card.createdAt }); taken = true; }
    }
  }
  learning.sort((a, b) => a.unit.due - b.unit.due);
  waiting.sort((a, b) => a.unit.due - b.unit.due);
  review.sort((a, b) => a.unit.due - b.unit.due || (a.cardId < b.cardId ? -1 : 1));
  fresh.sort((a, b) => a.createdAt - b.createdAt || (a.cardId < b.cardId ? -1 : 1));

  const reviewCap = Math.max(0, settings.maxReviews - reviewed.size);
  const newCap = Math.max(0, settings.newPerDay - introduced.size);
  const r = review.slice(0, reviewCap);
  const f = fresh.slice(0, newCap).map(({ createdAt: _c, ...item }) => item);

  // Spread new cards evenly through the reviews.
  const mixed: QueueItem[] = [];
  const step = f.length ? Math.max(1, Math.floor(r.length / f.length)) : 0;
  let ri = 0;
  for (const item of f) { mixed.push(...r.slice(ri, ri + step)); ri += step; mixed.push(item); }
  mixed.push(...r.slice(ri));

  const items = [...learning, ...mixed];
  return {
    items, waiting,
    counts: { learning: learning.length, review: r.length, fresh: f.length, total: items.length },
    held: { fresh: fresh.length - f.length, review: review.length - r.length },
  };
}

/** The next card to show. Falls back to a learning card that is almost due when nothing else is left. */
export function nextInQueue(queue: Queue, now: number, avoidCardId?: string): QueueItem | null {
  const first = queue.items.find((i) => i.cardId !== avoidCardId) ?? queue.items[0];
  if (first) return first;
  const soon = queue.waiting.filter((i) => i.unit.due <= now + LEARN_AHEAD_MS);
  return soon.find((i) => i.cardId !== avoidCardId) ?? soon[0] ?? null;
}
