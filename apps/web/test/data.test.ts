import type { Card, ReviewLog, SyncOp } from '@recall/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, deleteDb, deleteOtherDbs, openDb, unsavedKey } from '../src/data/db';
import { change, create, makeRating, recoverReviews, remove, save, saveRating, undoRating } from '../src/data/store';
import { applyPull, syncNow } from '../src/data/sync';
import { startSession } from '../src/lib/api';

const USER = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const noChanges = { settings: [], course: [], deck: [], card: [], log: [], material: [], draft: [], artifact: [], quiz: [], attempt: [] };
const pulled = (cursor: number, changes = {}) => ({ changes: { ...noChanges, ...changes }, cursor, hasMore: false, serverTime: Date.now() });
const enter = (id = USER) => { startSession({ accessToken: 't', expiresAt: Date.now() + 9e5, user: { id, email: 'a@example.com' } } as never); openDb(id); };

let sent: SyncOp[][] = [], answer: (ops: SyncOp[]) => Response | Promise<Response>;
beforeEach(() => {
  sent = []; answer = (ops) => json({ applied: ops.map((o) => o.opId), rejected: [], serverTime: Date.now() });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/sync/push')) { const { ops } = JSON.parse(init.body as string) as { ops: SyncOp[] }; sent.push(ops); return answer(ops); }
    if (url.includes('/sync/pull')) return json(pulled(1));
    throw new TypeError(`No network for ${url}`);
  }));
  enter();
});
afterEach(async () => { await syncNow(); await deleteDb(USER); localStorage.clear(); vi.unstubAllGlobals(); });

const card = async () => { const deckId = await create('deck', { title: 'D' }); return (await db().card.get(await create('card', { deckId, type: 'basic', front: 'Q', back: 'A' })))!; };
const rate = async (c: Card, rating: 1 | 2 | 3 | 4) => { const { log } = makeRating(c, c.units[0]!, rating, 900, 0.9); await saveRating(log); return log; };

describe('changes on this device', () => {
  it('stores the change and queues it in the same step', async () => {
    const c = await card();
    expect(c.units).toHaveLength(1);
    const ops = (await db().outbox.orderBy('n').toArray()).map((r) => r.op);
    expect(ops.map((o) => o.type === 'patch' && o.entity)).toEqual(['deck', 'card']);
  });
  it('folds edits of one item into one operation with a new ID', async () => {
    const id = await create('deck', { title: 'One' }), before = (await db().outbox.toArray())[0]!.opId;
    await save('deck', id, { title: 'Two' });
    const rows = await db().outbox.toArray();
    expect(rows).toHaveLength(1); expect(rows[0]!.opId).not.toBe(before); expect(rows[0]!.op).toMatchObject({ patch: { title: 'Two' } });
  });
  it('an edit always wins over the value it replaces, even when the clock went back', async () => {
    const id = await create('deck', { title: 'One' }), t = (await db().deck.get(id))!.clock.title!;
    vi.spyOn(Date, 'now').mockReturnValue(t - 90_000_000);
    await save('deck', id, { title: 'Two' }); vi.restoreAllMocks();
    expect((await db().deck.get(id))!.title).toBe('Two');
  });
  it('deleting a deck deletes its cards at the same moment', async () => {
    const c = await card(); await remove('deck', [c.deckId]);
    expect((await db().card.get(c.id))!.deletedAt).toBe((await db().deck.get(c.deckId))!.deletedAt);
  });
  it('writes nothing when a change in the group fails', async () => {
    const put = vi.spyOn(db().outbox, 'add').mockRejectedValue(new Error('full'));
    await expect(change([{ entity: 'deck', id: 'x', patch: { title: 'X' } }])).rejects.toThrow(); put.mockRestore();
    expect(await db().deck.count()).toBe(0);
  });
});

describe('reviews', () => {
  it('updates the schedule, and undo brings the old one back', async () => {
    const c = await card(), log = await rate(c, 4);
    expect((await db().card.get(c.id))!.units[0]!.reps).toBe(1);
    await undoRating(log);
    expect((await db().card.get(c.id))!.units).toEqual(c.units);
  });
  it('keeps a review that was cut off by closing the app, and stores it once', async () => {
    const c = await card(), { log } = makeRating(c, c.units[0]!, 3, 900, 0.9);
    const cut = vi.spyOn(db().log, 'add').mockRejectedValueOnce(new Error('closed'));
    await expect(saveRating(log)).rejects.toThrow(); cut.mockRestore();
    expect(await db().log.count()).toBe(0); expect(localStorage.getItem(unsavedKey(USER))).toContain(log.id);
    await Promise.all([recoverReviews(), recoverReviews()]);
    expect(await db().log.count()).toBe(1); expect((await db().outbox.toArray()).filter((r) => r.op.type === 'log')).toHaveLength(1);
    expect((await db().card.get(c.id))!.units[0]!.reps).toBe(1); expect(localStorage.getItem(unsavedKey(USER))).toBeNull();
  });
});

describe('sync', () => {
  it('sends the same operation again when the answer was lost', async () => {
    await create('deck', { title: 'D' }); let first = true;
    answer = (ops) => { if (first) { first = false; throw new TypeError('lost'); } return json({ applied: ops.map((o) => o.opId), rejected: [], serverTime: Date.now() }); };
    await syncNow(); expect(await db().outbox.count()).toBe(1);
    await syncNow(); expect(await db().outbox.count()).toBe(0);
    expect(sent[1]![0]!.opId).toBe(sent[0]![0]!.opId);
  });
  it('keeps an edit that was made while the previous one was on its way', async () => {
    const id = await create('deck', { title: 'One' });
    let edited = false;
    answer = async (ops) => { if (!edited) { edited = true; await save('deck', id, { title: 'Two' }); } return json({ applied: ops.map((o) => o.opId), rejected: [], serverTime: Date.now() }); };
    await syncNow();
    expect(sent.flat().map((o) => o.type === 'patch' && o.patch.title)).toContain('Two'); expect((await db().deck.get(id))!.title).toBe('Two'); expect(await db().outbox.count()).toBe(0);
  });
  it('a download never overwrites a newer local edit, but fills in the rest', async () => {
    const id = await create('deck', { title: 'Mine', color: 'sky' }), d = (await db().deck.get(id))!;
    await applyPull(db(), pulled(5, { deck: [{ ...d, title: 'Theirs', color: 'sage', clock: { ...d.clock, title: d.clock.title! - 10, color: d.clock.color! + 10 } }] }) as never);
    expect(await db().deck.get(id)).toMatchObject({ title: 'Mine', color: 'sage' });
  });
  it('two devices that reviewed one card end with the same schedule, whatever the order', async () => {
    const c = await card();
    const a: ReviewLog = { ...makeRating(c, c.units[0]!, 1, 900, 0.9).log, id: crypto.randomUUID(), reviewedAt: Date.now() - 60_000 }, b: ReviewLog = { ...makeRating(c, c.units[0]!, 4, 900, 0.9).log, reviewedAt: Date.now() - 30_000 };
    const results: string[] = [];
    for (const order of [[a, b], [b, a]]) {
      await db().log.clear(); await db().card.put(c);
      for (const l of order) await applyPull(db(), pulled(9, { log: [l] }) as never);
      results.push(JSON.stringify((await db().card.get(c.id))!.units));
    }
    expect(results[0]).toBe(results[1]); expect(JSON.parse(results[0]!)[0].reps).toBe(2);
  });
});

describe('a shared device', () => {
  it('removes everything the last person left', async () => {
    await card(); localStorage.setItem(unsavedKey(USER), '[]');
    enter(OTHER); await deleteOtherDbs(OTHER);
    expect((await indexedDB.databases()).map((d) => d.name).filter((n) => n?.includes(USER))).toEqual([]); expect(localStorage.getItem(unsavedKey(USER))).toBeNull();
    await deleteDb(OTHER); enter();
  });
});
