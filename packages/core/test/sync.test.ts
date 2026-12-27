import { deriveUnits, type Card, type ReviewLog, type SyncOp } from '@recall/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyOps, CardModel, DeckModel, mutate, pullChanges, ReviewLogModel, serverPatch, uuid } from '../src/index.js';
import { makeUser, testServices } from './helpers.js';

let user: string;
beforeAll(async () => { await testServices(); user = await makeUser(); });
const T = Date.UTC(2026, 0, 5, 12);
const patch = (entity: 'deck' | 'card' | 'settings' | 'quiz', id: string, p: Record<string, unknown>, at = T): SyncOp => ({ type: 'patch', opId: uuid(), entity, id, patch: p, clock: Object.fromEntries(Object.keys(p).map((k) => [k, at])) });
const rate = (cardId: string, rating: number, reviewedAt: number, deviceId = 'a', id = uuid()): SyncOp => ({ type: 'log', opId: uuid(), log: { kind: 'rating', id, cardId, ord: 0, rating, reviewedAt, durationMs: 4000, retention: 0.9, deviceId } });
async function deckWithCard(owner = user) {
  const deck = uuid(), card = uuid();
  await applyOps(owner, [patch('deck', deck, { title: 'D', createdAt: T }), patch('card', card, { deckId: deck, front: 'Q', back: 'A', createdAt: T })]);
  return { deck, card };
}
const units = async (id: string) => (await CardModel.findById(id).lean())!.units;

describe('sync', () => {
  it('applies a repeated batch exactly once', async () => {
    const { card } = await deckWithCard();
    const ops = Array.from({ length: 20 }, (_, i) => rate(card, 3, T + i * 86_400_000));
    const late = T + 30 * 86_400_000;
    const first = await applyOps(user, ops, late), again = await applyOps(user, ops, late);
    expect(first.applied).toHaveLength(20); expect(again.applied).toHaveLength(20);
    expect(await ReviewLogModel.countDocuments({ cardId: card })).toBe(20);
    expect((await units(card))[0]!.reps).toBe(20);
  });
  it('reaches the same schedule whatever order two devices sync in', async () => {
    const mk = (card: string) => ({ a: [rate(card, 3, T), rate(card, 1, T + 3 * 86_400_000)], b: [rate(card, 4, T + 86_400_000, 'b'), rate(card, 3, T + 5 * 86_400_000, 'b')] });
    const one = await deckWithCard(), two = await deckWithCard(), now = T + 9 * 86_400_000;
    const x = mk(one.card), y = mk(two.card);
    await applyOps(user, x.a, now); await applyOps(user, x.b, now);
    await applyOps(user, y.b, now); await applyOps(user, y.a, now);
    expect(await units(one.card)).toEqual(await units(two.card));
    const logs = [...x.a, ...x.b].flatMap((o) => (o.type === 'log' ? [o.log as ReviewLog] : []));
    expect(await units(one.card)).toEqual(deriveUnits({ type: 'basic', front: 'Q', createdAt: T }, logs));
  });
  it('merges edits to different fields and keeps the later edit to the same one', async () => {
    const { card } = await deckWithCard();
    await applyOps(user, [patch('card', card, { front: 'new' }, T + 5)]);
    await applyOps(user, [patch('card', card, { back: 'changed', front: 'older' }, T + 3)]);
    expect(await CardModel.findById(card).lean()).toMatchObject({ front: 'new', back: 'changed' });
  });
  it('undo restores the earlier schedule', async () => {
    const { card } = await deckWithCard();
    const before = await units(card);
    const id = uuid();
    await applyOps(user, [rate(card, 4, T, 'a', id)]);
    await applyOps(user, [{ type: 'log', opId: uuid(), log: { kind: 'undo', id: uuid(), cardId: card, ord: 0, reviewedAt: T + 1, deviceId: 'a', targetId: id } }]);
    expect(await units(card)).toEqual(before);
  });
  it('accepts a review that arrives before its card', async () => {
    const card = uuid(), deck = uuid();
    await applyOps(user, [rate(card, 3, T)]);
    await applyOps(user, [patch('deck', deck, { title: 'D', createdAt: T }), patch('card', card, { deckId: deck, front: 'Q', createdAt: T })]);
    expect((await units(card))[0]!.reps).toBe(1);
  });
  it('deleting a deck deletes its cards', async () => {
    const { deck, card } = await deckWithCard();
    await applyOps(user, [patch('deck', deck, { deletedAt: T + 9 }, T + 9)]);
    expect((await CardModel.findById(card).lean())!.deletedAt).toBe(T + 9);
  });
  it('rejects bad fields without losing the rest of the batch', async () => {
    const { card } = await deckWithCard();
    const r = await applyOps(user, [patch('card', card, { units: [] }), patch('card', card, { front: 'ok' }, T + 1), patch('quiz', uuid(), { title: 'x' })]);
    expect(r.applied).toHaveLength(1);
    expect(r.rejected.map((x) => x.code)).toEqual(['invalid', 'not_found']);
  });
  it('one person cannot touch or read what belongs to another', async () => {
    const { deck, card } = await deckWithCard(); const thief = await makeUser();
    const r = await applyOps(thief, [patch('deck', deck, { title: 'mine' }, T + 99), patch('card', card, { front: 'mine' }, T + 99), rate(card, 1, T), patch('settings', user, { name: 'x' })]);
    expect(r.applied).toEqual([]); expect(r.rejected).toHaveLength(4);
    expect((await DeckModel.findById(deck).lean())!.title).toBe('D');
    const mine = await pullChanges(thief, 0);
    expect(mine.changes.deck).toEqual([]); expect(mine.changes.settings).toHaveLength(1);
  });
  it('pages through changes without gaps while others write', async () => {
    const u = await makeUser(); const deck = uuid();
    await applyOps(u, [patch('deck', deck, { title: 'D', createdAt: T })]);
    const writes = Array.from({ length: 8 }, () => applyOps(u, Array.from({ length: 25 }, () => patch('card', uuid(), { deckId: deck, front: 'x', createdAt: T }))));
    const seen = new Set<string>(); let cursor = 0, left = true;
    const pull = async () => { const r = await pullChanges(u, cursor, 30); r.changes.card.forEach((c: Card) => seen.add(c.id)); cursor = r.cursor; return r.hasMore; };
    void Promise.all(writes).then(() => { left = false; });
    while (left) await pull();
    while (await pull());
    expect(seen.size).toBe(200);
  });
  it('releases the lock after a failure', async () => {
    await expect(mutate(user, async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await serverPatch('settings', user, user, { name: 'ok' })).toBe(true);
  });
  it('hides server-only fields', async () => {
    expect((await pullChanges(user, 0)).changes.settings[0]).not.toHaveProperty('reminderAt');
  });
});
