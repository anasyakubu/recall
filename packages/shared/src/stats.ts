import { DAY_MS, MATURE_DAYS, MAX_REVIEW_MS, MIN_RETENTION_SAMPLE } from './constants.js';
import type { Attempt, Card, RatingLog, ReviewLog, Settings } from './entities.js';
import { applyRating, effectiveLogs, newUnit, type RatingValue } from './scheduling.js';
import { addDays, daysBetween, studyDay } from './time.js';

type Zone = Pick<Settings, 'timezone' | 'dayRollover'>;
export interface AnnotatedLog extends RatingLog { day: string; stateBefore: number; intervalBefore: number; firstToday: boolean }

/** Replays every rating so each one knows the state its card was in beforehand. */
export function annotateLogs(logs: readonly ReviewLog[], zone: Zone): AnnotatedLog[] {
  const units = new Map<string, ReturnType<typeof newUnit>>();
  const lastDay = new Map<string, string>();
  return effectiveLogs(logs).map((l) => {
    const key = `${l.cardId}:${l.ord}`;
    const before = units.get(key) ?? newUnit(l.ord, l.reviewedAt);
    const day = studyDay(l.reviewedAt, zone.timezone, zone.dayRollover);
    const firstToday = lastDay.get(key) !== day;
    lastDay.set(key, day);
    units.set(key, applyRating(before, l.rating as RatingValue, l.reviewedAt, l.retention));
    return { ...l, day, stateBefore: before.state, intervalBefore: before.scheduledDays, firstToday };
  });
}

/** Whether a rating tests long-term memory: the first look of the day at a card that had left learning. */
export const countsForRetention = (l: AnnotatedLog) => l.stateBefore === 2 && l.intervalBefore >= 1 && l.firstToday;

export interface Retention { rate: number | null; sample: number }
export function trueRetention(logs: readonly AnnotatedLog[], minSample = MIN_RETENTION_SAMPLE): Retention {
  const graded = logs.filter(countsForRetention);
  if (graded.length < minSample) return { rate: null, sample: graded.length };
  return { rate: graded.filter((l) => l.rating > 1).length / graded.length, sample: graded.length };
}

export const studyTime = (logs: readonly RatingLog[]) => logs.reduce((sum, l) => sum + Math.min(l.durationMs, MAX_REVIEW_MS), 0);

export function streak(logs: readonly AnnotatedLog[], today: string): { current: number; longest: number; studiedToday: boolean } {
  const days = [...new Set(logs.map((l) => l.day))].sort();
  let longest = 0, run = 0, prev = '';
  for (const d of days) { run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  const studiedToday = prev === today;
  const alive = prev !== '' && daysBetween(prev, today) <= 1;
  return { current: alive ? run : 0, longest, studiedToday };
}

export interface TodayStats { reviews: number; timeMs: number; goal: number; goalMet: boolean; streak: ReturnType<typeof streak> }
export function todayStats(logs: readonly AnnotatedLog[], settings: Pick<Settings, 'dailyGoal'> & Zone, now: number): TodayStats {
  const today = studyDay(now, settings.timezone, settings.dayRollover);
  const mine = logs.filter((l) => l.day === today);
  return { reviews: mine.length, timeMs: studyTime(mine), goal: settings.dailyGoal, goalMet: mine.length >= settings.dailyGoal, streak: streak(logs, today) };
}

export interface DayCount { day: string; reviews: number; timeMs: number }
export function reviewsPerDay(logs: readonly AnnotatedLog[], today: string, days: number): DayCount[] {
  const by = new Map<string, DayCount>();
  for (let i = days - 1; i >= 0; i--) { const day = addDays(today, -i); by.set(day, { day, reviews: 0, timeMs: 0 }); }
  for (const l of logs) { const d = by.get(l.day); if (d) { d.reviews++; d.timeMs += Math.min(l.durationMs, MAX_REVIEW_MS); } }
  return [...by.values()];
}

export interface RetentionPoint { from: string; to: string; rate: number | null; sample: number }
/** Retention per block of seven days, ending today. */
export function retentionByWeek(logs: readonly AnnotatedLog[], today: string, weeks: number): RetentionPoint[] {
  return Array.from({ length: weeks }, (_, i) => {
    const to = addDays(today, -7 * (weeks - 1 - i)), from = addDays(to, -6);
    const r = trueRetention(logs.filter((l) => l.day >= from && l.day <= to), 5);
    return { from, to, rate: r.rate, sample: r.sample };
  });
}

const active = (c: Pick<Card, 'suspended' | 'deletedAt'>) => !c.suspended && c.deletedAt === null;

export function dueForecast(cards: readonly Pick<Card, 'suspended' | 'deletedAt' | 'units'>[], zone: Zone, now: number, days: number): { day: string; due: number }[] {
  const today = studyDay(now, zone.timezone, zone.dayRollover);
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(today, i), due: 0 }));
  const horizon = now + (days + 2) * DAY_MS;
  for (const c of cards) {
    if (!active(c)) continue;
    for (const u of c.units) {
      if (u.state === 0 || u.due > horizon) continue;
      const slot = out[Math.max(0, daysBetween(today, studyDay(u.due, zone.timezone, zone.dayRollover)))];
      if (slot) slot.due++;
    }
  }
  return out;
}

export interface Maturity { fresh: number; learning: number; young: number; mature: number; suspended: number }
export function maturity(cards: readonly Pick<Card, 'suspended' | 'deletedAt' | 'units'>[]): Maturity {
  const m: Maturity = { fresh: 0, learning: 0, young: 0, mature: 0, suspended: 0 };
  for (const c of cards) {
    if (c.deletedAt !== null) continue;
    for (const u of c.units) {
      if (c.suspended) m.suspended++;
      else if (u.state === 0) m.fresh++;
      else if (u.state !== 2) m.learning++;
      else if (u.scheduledDays >= MATURE_DAYS) m.mature++;
      else m.young++;
    }
  }
  return m;
}

export interface HardCard { cardId: string; lapses: number; again: number; seen: number }
/** Cards forgotten most often: at least two misses, ranked by lapses and then by share of Again. */
export function hardestCards(cards: readonly Pick<Card, 'id' | 'units' | 'suspended' | 'deletedAt'>[], logs: readonly RatingLog[], limit = 5): HardCard[] {
  const by = new Map<string, HardCard>();
  for (const c of cards) if (active(c)) by.set(c.id, { cardId: c.id, lapses: c.units.reduce((n, u) => n + u.lapses, 0), again: 0, seen: 0 });
  for (const l of logs) { const h = by.get(l.cardId); if (h) { h.seen++; if (l.rating === 1) h.again++; } }
  return [...by.values()].filter((h) => h.again >= 2).sort((a, b) => b.lapses - a.lapses || b.again / b.seen - a.again / a.seen).slice(0, limit);
}

export type DeckAction = { kind: 'review'; count: number } | { kind: 'add' } | { kind: 'fix'; count: number } | { kind: 'learn'; count: number } | { kind: 'rest'; nextDue: number | null };
export function suggestAction(input: { cards: readonly Pick<Card, 'id' | 'units' | 'suspended' | 'deletedAt'>[]; dueNow: number; freshAvailable: number; hard: number; retention: Retention }): DeckAction {
  const live = input.cards.filter(active);
  if (!live.length) return { kind: 'add' };
  if (input.dueNow > 0) return { kind: 'review', count: input.dueNow };
  if (input.hard >= 3 && input.retention.rate !== null && input.retention.rate < 0.8) return { kind: 'fix', count: input.hard };
  if (input.freshAvailable > 0) return { kind: 'learn', count: input.freshAvailable };
  const dues = live.flatMap((c) => c.units.filter((u) => u.state !== 0).map((u) => u.due));
  return { kind: 'rest', nextDue: dues.length ? Math.min(...dues) : null };
}

export interface QuizPoint { attemptId: string; quizId: string; completedAt: number; score: number }
export function quizScores(attempts: readonly Pick<Attempt, 'id' | 'quizId' | 'completedAt' | 'score' | 'total' | 'deletedAt'>[]): QuizPoint[] {
  return attempts
    .filter((a) => a.completedAt !== null && a.score !== null && a.total > 0 && a.deletedAt === null)
    .map((a) => ({ attemptId: a.id, quizId: a.quizId, completedAt: a.completedAt!, score: a.score! / a.total }))
    .sort((a, b) => a.completedAt - b.completedAt);
}
