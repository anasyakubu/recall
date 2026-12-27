import { describe, expect, it } from 'vitest';
import { applyRating, buildQueue, deriveUnits, newUnit, nextInQueue, previewRatings, DAY_MS, mergeFields, mergeServerDoc, clozeNumbers, renderCloze, type ReviewLog } from '../src/index.js';
import { at, card, rate, settings, uuid } from './helpers.js';

const shuffle = <T,>(a: T[]) => a.map((v) => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);

describe('review logs decide card state', () => {
  const c = { type: 'basic' as const, front: 'Q', createdAt: at('2026-01-01T00:00:00Z') };
  const logs: ReviewLog[] = [rate('c', 3, '2026-01-01T10:00:00Z'), rate('c', 3, '2026-01-01T10:12:00Z'), rate('c', 1, '2026-01-05T10:00:00Z'), rate('c', 4, '2026-01-05T10:12:00Z'), rate('c', 3, '2026-01-20T09:00:00Z')];

  it('gives the same state in any arrival order', () => {
    const want = deriveUnits(c, logs);
    for (let i = 0; i < 30; i++) expect(deriveUnits(c, shuffle(logs))).toEqual(want);
  });
  it('converges when two devices review the same card offline', () => {
    const a = [...logs.slice(0, 2), rate('c', 3, '2026-01-05T08:00:00Z')];
    const b = [...logs.slice(0, 2), rate('c', 1, '2026-01-05T08:00:00Z')];
    const union = (x: ReviewLog[], y: ReviewLog[]) => [...new Map([...x, ...y].map((l) => [l.id, l])).values()];
    expect(deriveUnits(c, union(a, b))).toEqual(deriveUnits(c, union(b, a)));
  });
  it('undo removes exactly the rating it names', () => {
    const undo: ReviewLog = { id: uuid(), kind: 'undo', targetId: logs[4]!.id, cardId: 'c', ord: 0, reviewedAt: at('2026-01-20T09:00:05Z'), deviceId: 'd' };
    expect(deriveUnits(c, [...logs, undo])).toEqual(deriveUnits(c, logs.slice(0, 4)));
  });
  it('replay matches rating one at a time', () => {
    let u = newUnit(0, c.createdAt);
    for (const l of logs) if (l.kind === 'rating') u = applyRating(u, l.rating as 1, l.reviewedAt, l.retention);
    expect(deriveUnits(c, logs)).toEqual([u]);
  });
  it('spaces good answers further and further apart', () => {
    let u = newUnit(0, 0), now = 0; const gaps: number[] = [];
    for (let i = 0; i < 8; i++) { u = applyRating(u, 3, now, 0.9); gaps.push(u.due - now); now = u.due; }
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeGreaterThan(gaps[i - 1]!);
  });
  it('previews rise from Again to Easy, and lower retention waits longer', () => {
    const u = deriveUnits(c, logs)[0]!;
    const p = previewRatings(u, u.due, 0.9);
    expect(p[1]).toBeLessThan(p[2]); expect(p[2]).toBeLessThanOrEqual(p[3]); expect(p[3]).toBeLessThan(p[4]);
    expect(previewRatings(u, u.due, 0.8)[3]).toBeGreaterThan(p[3]);
  });
});

describe('cloze and reversed cards', () => {
  it('schedules each gap and side separately', () => {
    expect(clozeNumbers('{{c2::b}} and {{c1::a::hint}} and {{c2::d}}')).toEqual([1, 2]);
    expect(card({ type: 'cloze', front: '{{c1::a}} {{c3::b}}' }).units.map((u) => u.ord)).toEqual([1, 3]);
    expect(card({ type: 'reversed' }).units).toHaveLength(2);
  });
  it('hides only the gap being tested', () => {
    const t = 'The {{c1::mitochondria::organelle}} makes {{c2::ATP}}';
    expect(renderCloze(t, 1, 'question')).toBe('The ==[organelle]== makes ATP');
    expect(renderCloze(t, 2, 'answer')).toBe('The mitochondria makes ==ATP==');
  });
});

describe('study queue', () => {
  const deckIds = new Set(['deck']);
  const now = at('2026-01-10T12:00:00Z');
  const fresh = (n: number) => Array.from({ length: n }, () => card());
  const review = (n: number) => { const cs = [], logs: ReviewLog[] = []; for (let i = 0; i < n; i++) { const id = uuid(); const l = [rate(id, 4, '2026-01-01T10:00:00Z')]; logs.push(...l); cs.push(card({ id }, l)); } return { cs, logs }; };

  it('respects the daily limits and counts what was already introduced', () => {
    const cards = fresh(30);
    expect(buildQueue({ cards, deckIds, logs: [], settings, now }).counts.fresh).toBe(20);
    const logs = cards.slice(0, 5).map((c) => rate(c.id, 4, now - 60_000));
    const after = cards.map((c) => card({ ...c }, logs));
    const q = buildQueue({ cards: after, deckIds, logs, settings, now });
    expect(q.counts.fresh).toBe(15);
    expect(q.held.fresh).toBe(10);
  });
  it('caps reviews', () => {
    const { cs, logs } = review(12);
    const q = buildQueue({ cards: cs, deckIds, logs, settings: { ...settings, maxReviews: 5 }, now });
    expect(q.counts.review).toBe(5); expect(q.held.review).toBe(7);
  });
  it('leaves out suspended, deleted and archived cards', () => {
    const cards = [card({ suspended: true }), card({ deletedAt: 1 }), card({ deckId: 'archived' }), card()];
    expect(buildQueue({ cards, deckIds, logs: [], settings, now }).items).toHaveLength(1);
  });
  it('shows one side of a card per day', () => {
    const c = card({ type: 'reversed' });
    expect(buildQueue({ cards: [c], deckIds, logs: [], settings, now }).items).toHaveLength(1);
    const logs = [rate(c.id, 4, now - 1000)];
    expect(buildQueue({ cards: [card({ ...c }, logs)], deckIds, logs, settings, now }).items).toHaveLength(0);
  });
  it('offers an almost-due learning card when the rest is done', () => {
    const id = uuid(); const logs = [rate(id, 1, now)];
    const q = buildQueue({ cards: [card({ id }, logs)], deckIds, logs, settings, now });
    expect(q.items).toHaveLength(0);
    expect(nextInQueue(q, now)?.cardId).toBe(id);
  });
  it('a card due later today is already in the queue', () => {
    const id = uuid(); const logs = [rate(id, 4, '2026-01-01T20:00:00Z')];
    const c = card({ id }, logs); const dueDay = c.units[0]!.due;
    expect(buildQueue({ cards: [c], deckIds, logs, settings, now: dueDay - 8 * 3_600_000 }).items).toHaveLength(1);
    expect(buildQueue({ cards: [c], deckIds, logs, settings, now: dueDay - 2 * DAY_MS }).items).toHaveLength(0);
  });
});

describe('last write wins per field', () => {
  const base = { id: 'x', title: 'a', tags: ['t'], clock: { title: 10, tags: 10 } };
  it('keeps both edits when devices change different fields', () => {
    const a = mergeFields(base, { title: 'b' }, { title: 20 }).next;
    expect(mergeFields(a, { tags: ['z'] }, { tags: 15 }).next).toMatchObject({ title: 'b', tags: ['z'] });
  });
  it('does not depend on order, even for equal times', () => {
    const p1 = [{ title: 'b' }, { title: 20 }] as const, p2 = [{ title: 'c' }, { title: 20 }] as const;
    const x = mergeFields(mergeFields(base, ...p1).next, ...p2).next;
    expect(mergeFields(mergeFields(base, ...p2).next, ...p1).next).toEqual(x);
  });
  it('applying the same patch twice changes nothing', () => {
    const once = mergeFields(base, { title: 'b' }, { title: 20 }).next;
    expect(mergeFields(once, { title: 'b' }, { title: 20 }).changed).toEqual([]);
  });
  it('an unsent local edit survives a pull', () => {
    const local = { ...base, title: 'mine', clock: { title: 30, tags: 10 } };
    const server = { ...base, title: 'theirs', tags: ['new'], clock: { title: 20, tags: 25 } };
    expect(mergeServerDoc(local, server)).toMatchObject({ title: 'mine', tags: ['new'] });
  });
});
