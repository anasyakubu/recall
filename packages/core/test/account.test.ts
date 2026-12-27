import { expect, it } from 'vitest';
import { applyOps, deleteAccount, exportAccount, hashPassword, readPayload, signPayload, USER_COLLECTIONS, UserModel, uuid, verifyPassword } from '../src/index.js';
import { makeUser, testServices } from './helpers.js';

it('exports everything as valid JSON, and deletes everything', async () => {
  const s = await testServices(); const a = await makeUser({ name: 'A' }), b = await makeUser({ name: 'B' });
  for (const u of [a, b]) {
    const deck = uuid(), now = Date.now();
    await applyOps(u, [{ type: 'patch', opId: uuid(), entity: 'deck', id: deck, patch: { title: `Deck of ${u}`, createdAt: now }, clock: { title: now, createdAt: now } }]);
    await s.storage.put(`users/${u}/media/x`, new Uint8Array([1]), 'image/png');
  }
  let text = ''; for await (const part of exportAccount(a)) text += part;
  const data = JSON.parse(text) as { deck: { title: string }[]; reviewLog: unknown[]; settings: { name: string }[] };
  expect(data.deck).toHaveLength(1); expect(data.settings[0]!.name).toBe('A'); expect(text).not.toContain(b); expect(text).not.toContain('passwordHash');
  await deleteAccount(s, a);
  for (const m of USER_COLLECTIONS) expect(await m.countDocuments({ userId: a })).toBe(0);
  expect(await UserModel.findById(a)).toBeNull(); expect(await s.storage.size(`users/${a}/media/x`)).toBeNull();
  expect(await s.storage.size(`users/${b}/media/x`)).toBe(1); expect(await UserModel.findById(b)).not.toBeNull();
});
it('hashes passwords with Argon2id and binds signed links to one purpose', async () => {
  const h = await hashPassword('correct horse'); expect(h).toMatch(/^\$argon2id\$/);
  expect(await verifyPassword('correct horse', h)).toBe(true); expect(await verifyPassword('wrong', h)).toBe(false);
  const t = signPayload('k', 'one', { u: 1 }); expect(readPayload('k', 'one', t)).toEqual({ u: 1 }); expect(readPayload('k', 'two', t)).toBeNull();
});
