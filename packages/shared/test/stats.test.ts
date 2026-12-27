import { describe, expect, it } from 'vitest';
import { annotateLogs, dueForecast, formatInterval, hardestCards, inQuietHours, localDate, maturity, nextReminder, quizScores, retentionByWeek, reviewsPerDay, streak, studyDay, studyDayStart, suggestAction, todayStats, trueRetention, zonedTime, DAY_MS, DEFAULT_SETTINGS, type ReviewLog } from '../src/index.js';
import { at, card, rate, settings, uuid } from './helpers.js';

const iso = (n: number) => new Date(n).toISOString();

describe('study days', () => {
  it('belong to the previous day before the rollover', () => {
    expect(studyDay(at('2026-03-10T03:59:00Z'), 'UTC', 4)).toBe('2026-03-09');
    expect(studyDay(at('2026-03-10T04:00:00Z'), 'UTC', 4)).toBe('2026-03-10');
    expect(studyDay(at('2026-03-10T03:30:00Z'), 'Africa/Lagos', 4)).toBe('2026-03-10');
    expect(studyDay(at('2026-03-10T03:30:00Z'), 'America/New_York', 4)).toBe('2026-03-09');
  });
  it('handles clock changes', () => {
    expect(iso(zonedTime('2026-03-08', 18 * 60, 'America/New_York'))).toBe('2026-03-08T22:00:00.000Z');
    expect(iso(zonedTime('2026-03-07', 18 * 60, 'America/New_York'))).toBe('2026-03-07T23:00:00.000Z');
    // 2:30 does not exist on this day
    expect(iso(zonedTime('2026-03-08', 150, 'America/New_York'))).toBe('2026-03-08T07:30:00.000Z');
    // 1:30 happens twice; take the first
    expect(iso(zonedTime('2026-11-01', 90, 'America/New_York'))).toBe('2026-11-01T05:30:00.000Z');
    expect(studyDayStart('2026-01-02', 'Asia/Kolkata', 4)).toBe(at('2026-01-01T22:30:00Z'));
  });
  it('formats intervals', () => {
    expect([60_000, 10 * 60_000, 3 * 3_600_000, DAY_MS, 12 * DAY_MS, 60 * DAY_MS, 400 * DAY_MS].map(formatInterval)).toEqual(['1 min', '10 min', '3 hr', '1 day', '12 days', '2 mo', '1.1 yr']);
  });
});

describe('metrics', () => {
  it('streak continues until a full day is missed', () => {
    const logs = annotateLogs(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-06', '2026-01-07'].map((d) => rate(uuid(), 3, `${d}T12:00:00Z`)), settings);
    expect(streak(logs, '2026-01-07')).toEqual({ current: 2, longest: 3, studiedToday: true });
    expect(streak(logs, '2026-01-08')).toMatchObject({ current: 2, studiedToday: false });
    expect(streak(logs, '2026-01-09').current).toBe(0);
    expect(streak([], '2026-01-09')).toEqual({ current: 0, longest: 0, studiedToday: false });
  });
  it('true retention uses only the first look at review cards', () => {
    const logs: ReviewLog[] = [];
    for (let i = 0; i < 20; i++) {
      const id = uuid();
      logs.push(rate(id, 4, '2026-01-01T10:00:00Z'));
      logs.push(rate(id, i < 4 ? 1 : 3, '2026-01-12T10:00:00Z'));
      if (i < 4) logs.push(rate(id, 3, '2026-01-12T10:20:00Z'));
    }
    const a = annotateLogs(logs, settings);
    expect(trueRetention(a)).toEqual({ rate: 0.8, sample: 20 });
    expect(trueRetention(a.slice(0, 21)).rate).toBeNull();
    expect(retentionByWeek(a, '2026-01-12', 2).map((w) => w.sample)).toEqual([0, 20]);
  });
  it('today counts reviews, caps time and compares with the goal', () => {
    const now = at('2026-01-05T12:00:00Z');
    const logs = [{ ...rate(uuid(), 3, now - 1000), durationMs: 500_000 }, rate(uuid(), 3, now - 500), rate(uuid(), 3, now - 2 * DAY_MS)];
    expect(todayStats(annotateLogs(logs, settings), { ...settings, dailyGoal: 2 }, now)).toMatchObject({ reviews: 2, timeMs: 65_000, goalMet: true });
    expect(reviewsPerDay(annotateLogs(logs, settings), '2026-01-05', 3).map((d) => d.reviews)).toEqual([1, 0, 2]);
  });
  it('forecast puts overdue cards on today', () => {
    const id = uuid(), id2 = uuid();
    const l1 = [rate(id, 4, '2026-01-01T10:00:00Z')], l2 = [rate(id2, 4, '2026-01-20T10:00:00Z')];
    const f = dueForecast([card({ id }, l1), card({ id: id2 }, l2), card()], settings, at('2026-01-20T12:00:00Z'), 14);
    expect(f[0]!.due).toBe(1);
    expect(f.reduce((n, d) => n + d.due, 0)).toBe(2);
  });
  it('sorts cards by maturity', () => {
    const id = uuid(), idY = uuid(), idL = uuid();
    const mature = [rate(id, 4, '2026-01-01T10:00:00Z'), rate(id, 4, '2026-01-09T10:00:00Z'), rate(id, 4, '2026-02-20T10:00:00Z')];
    expect(maturity([card(), card({ id }, mature), card({ id: idY }, [rate(idY, 4, 0)]), card({ id: idL }, [rate(idL, 1, 0)]), card({ suspended: true })])).toEqual({ fresh: 1, learning: 1, young: 1, mature: 1, suspended: 1 });
  });
  it('finds hard cards and suggests what to do', () => {
    const id = uuid(); const logs = [1, 1, 3].map((r, i) => rate(id, r, i * DAY_MS)); const c = card({ id }, logs);
    expect(hardestCards([c, card()], logs)).toMatchObject([{ cardId: id, again: 2, seen: 3 }]);
    const none = { rate: null, sample: 0 };
    expect(suggestAction({ cards: [], dueNow: 0, freshAvailable: 0, hard: 0, retention: none }).kind).toBe('add');
    expect(suggestAction({ cards: [c], dueNow: 3, freshAvailable: 0, hard: 0, retention: none })).toEqual({ kind: 'review', count: 3 });
    expect(suggestAction({ cards: [c], dueNow: 0, freshAvailable: 0, hard: 0, retention: none })).toEqual({ kind: 'rest', nextDue: c.units[0]!.due });
  });
  it('quiz scores ignore unfinished attempts', () => {
    const a = { id: 'a', quizId: 'q', completedAt: 5, score: 3, total: 4, deletedAt: null };
    expect(quizScores([a, { ...a, completedAt: null }])).toEqual([{ attemptId: 'a', quizId: 'q', completedAt: 5, score: 0.75 }]);
  });
});

describe('reminder times', () => {
  const r = { ...DEFAULT_SETTINGS.reminders, enabled: true };
  it('are local to each user', () => {
    const now = at('2026-01-10T00:00:00Z');
    expect(iso(nextReminder(r, 'Africa/Lagos', now)!.at)).toBe('2026-01-10T17:00:00.000Z');
    expect(iso(nextReminder(r, 'America/New_York', now)!.at)).toBe('2026-01-10T23:00:00.000Z');
  });
  it('skip days that are off and never repeat the same slot', () => {
    const sat = nextReminder({ ...r, days: [6] }, 'UTC', at('2026-01-10T18:00:00Z'))!;
    expect(sat.localDate).toBe('2026-01-17');
    expect(nextReminder({ ...r, enabled: false }, 'UTC', 0)).toBeNull();
    expect(nextReminder({ ...r, days: [] }, 'UTC', 0)).toBeNull();
  });
  it('wait for quiet hours to end', () => {
    expect(inQuietHours(23 * 60, '22:00', '07:00')).toBe(true);
    expect(inQuietHours(12 * 60, '22:00', '07:00')).toBe(false);
    expect(inQuietHours(12 * 60, '08:00', '08:00')).toBe(false);
    expect(iso(nextReminder({ ...r, time: '23:00' }, 'UTC', at('2026-01-10T12:00:00Z'))!.at)).toBe('2026-01-11T07:00:00.000Z');
    expect(iso(nextReminder({ ...r, time: '05:00' }, 'UTC', at('2026-01-10T00:00:00Z'))!.at)).toBe('2026-01-10T07:00:00.000Z');
  });
  it('stay at the same local time across a clock change', () => {
    const slot = nextReminder(r, 'America/New_York', at('2026-03-08T00:00:00Z'))!;
    expect(localDate(slot.at, 'America/New_York')).toBe('2026-03-08');
    expect(iso(slot.at)).toBe('2026-03-08T22:00:00.000Z');
  });
});
