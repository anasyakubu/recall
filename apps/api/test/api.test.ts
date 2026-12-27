import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { applyOps, CardModel, createLogger, DraftModel, MediaModel, RateLimitModel, SessionModel, UserModel, uuid, type LocalQueue, type Services } from '@recall/core';
import type { PullResponse } from '@recall/shared';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sample, testServices } from '../../../packages/core/test/helpers.js';
import { createApp } from '../src/create-app.js';

let s: Services & { queue: LocalQueue }, app: Express;
const ORIGIN = 'http://localhost:5173', PASSWORD = 'correct horse battery';
beforeAll(async () => { s = await testServices(); app = createApp(s); });
beforeEach(async () => { await RateLimitModel.deleteMany({}); });

const web = (r: request.Test, cookie?: string) => { r.set('Origin', ORIGIN).set('X-Recall-Request', '1'); if (cookie) r.set('Cookie', cookie); return r; };
const cookieOf = (r: Response) => (r.get('Set-Cookie') ?? []).find((c) => c.startsWith('recall_session='))!.split(';')[0]!;
async function lastMail(to: string) {
  const dir = join(s.env.LOCAL_DIR, 'mail');
  for (const f of (await readdir(dir)).sort().reverse()) { const m = JSON.parse(await readFile(join(dir, f), 'utf8')) as { to: string; subject: string; text: string }; if (m.to === to) return m; }
  throw new Error('no mail');
}
const tokenIn = (m: { text: string }) => /token=([\w-]+)/.exec(m.text)![1]!;
async function join_(email = `${uuid()}@example.com`) {
  await web(request(app).post('/api/auth/signup')).send({ email, password: PASSWORD, timezone: 'Africa/Lagos' }).expect(202);
  const r = await web(request(app).post('/api/auth/verify')).send({ token: tokenIn(await lastMail(email)) }).expect(200);
  return { email, id: r.body.user.id as string, token: r.body.accessToken as string, cookie: cookieOf(r) };
}
type U = Awaited<ReturnType<typeof join_>>;
const as = (u: U, r: request.Test) => r.set('Authorization', `Bearer ${u.token}`);
const post = (u: U, path: string, body: object = {}) => as(u, request(app).post(`/api${path}`)).send(body);
const get = (u: U, path: string) => as(u, request(app).get(`/api${path}`));
async function uploadFile(u: U, file: string) {
  const bytes = Buffer.from(await sample(file));
  const r = await post(u, '/materials', { fileName: file, size: bytes.length }).expect(201);
  const form = request(app).post('/api/local-storage');
  for (const [k, v] of Object.entries(r.body.upload.fields as Record<string, string>)) form.field(k, v);
  await form.attach('file', bytes, file).expect(204);
  await post(u, `/materials/${r.body.material.id}/complete`).expect(202);
  await s.queue.drain();
  return r.body.material.id as string;
}

describe('accounts', () => {
  it('signs up, confirms, and starts with a session and settings', async () => {
    const u = await join_();
    const pull = (await get(u, '/sync/pull')).body as PullResponse;
    expect(pull.changes.settings[0]).toMatchObject({ id: u.id, timezone: 'Africa/Lagos', onboardedAt: null });
    expect((await get(u, '/me')).body.user.email).toBe(u.email);
  });
  it('sets a strict, httpOnly cookie and stores only a hash of it', async () => {
    const email = `${uuid()}@example.com`;
    await web(request(app).post('/api/auth/signup')).send({ email, password: PASSWORD });
    const r = await web(request(app).post('/api/auth/verify')).send({ token: tokenIn(await lastMail(email)) });
    const raw = r.get('Set-Cookie')![0]!;
    expect(raw).toMatch(/HttpOnly/); expect(raw).toMatch(/SameSite=Strict/); expect(raw).toMatch(/Path=\/api\/auth/);
    expect(await SessionModel.exists({ tokenHash: cookieOf(r).split('=')[1] })).toBeNull();
  });
  it('answers sign-up the same way for a known address, and only tells its owner', async () => {
    const u = await join_();
    const r = await web(request(app).post('/api/auth/signup')).send({ email: u.email.toUpperCase(), password: 'another password' }).expect(202);
    expect(r.body).toEqual({ ok: true });
    expect((await lastMail(u.email)).subject).toMatch(/already have/);
    await web(request(app).post('/api/auth/signin')).send({ email: u.email, password: PASSWORD }).expect(200);
  });
  it("uses the password from the sign-up whose link was opened", async () => {
    const email = `${uuid()}@example.com`;
    await web(request(app).post('/api/auth/signup')).send({ email, password: 'attacker password' });
    await web(request(app).post('/api/auth/signup')).send({ email, password: PASSWORD });
    await web(request(app).post('/api/auth/verify')).send({ token: tokenIn(await lastMail(email)) }).expect(200);
    await web(request(app).post('/api/auth/signin')).send({ email, password: 'attacker password' }).expect(401);
    await web(request(app).post('/api/auth/signin')).send({ email, password: PASSWORD }).expect(200);
  });
  it('refuses sign-in before the email is confirmed', async () => {
    const email = `${uuid()}@example.com`;
    await web(request(app).post('/api/auth/signup')).send({ email, password: PASSWORD });
    expect((await web(request(app).post('/api/auth/signin')).send({ email, password: PASSWORD }).expect(403)).body.error.code).toBe('unverified');
    expect((await web(request(app).post('/api/auth/signin')).send({ email, password: 'wrong wrong wrong' }).expect(401)).body.error.code).toBe('bad_credentials');
  });
  it('lets two tabs refresh with the same cookie at once', async () => {
    const u = await join_();
    const both = await Promise.all([1, 2].map(() => web(request(app).post('/api/auth/refresh'), u.cookie)));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    for (const r of both) await web(request(app).post('/api/auth/refresh'), cookieOf(r)).expect(200);
  });
  it('signs the whole family out when an old cookie comes back', async () => {
    const u = await join_();
    const next = await web(request(app).post('/api/auth/refresh'), u.cookie).expect(200);
    await SessionModel.updateMany({ userId: u.id, replacedAt: { $ne: null } }, { $set: { replacedAt: Date.now() - 60_000 } });
    await web(request(app).post('/api/auth/refresh'), u.cookie).expect(401);
    await web(request(app).post('/api/auth/refresh'), cookieOf(next)).expect(401);
  });
  it('resets a password once, and signs out everywhere', async () => {
    const u = await join_();
    await web(request(app).post('/api/auth/forgot')).send({ email: u.email }).expect(202);
    const token = tokenIn(await lastMail(u.email));
    await web(request(app).post('/api/auth/reset')).send({ token, password: 'a brand new password' }).expect(200);
    await web(request(app).post('/api/auth/reset')).send({ token, password: 'again again again' }).expect(400);
    await web(request(app).post('/api/auth/refresh'), u.cookie).expect(401);
    await web(request(app).post('/api/auth/signin')).send({ email: u.email, password: 'a brand new password' }).expect(200);
    await web(request(app).post('/api/auth/forgot')).send({ email: 'nobody@example.com' }).expect(202);
  });
  it('signs out', async () => {
    const u = await join_();
    await web(request(app).post('/api/auth/signout'), u.cookie).expect(204);
    await web(request(app).post('/api/auth/refresh'), u.cookie).expect(401);
  });
  it('changes a password after checking the old one', async () => {
    const u = await join_();
    await web(as(u, request(app).post('/api/auth/password'))).send({ current: 'nope', password: 'a brand new password' }).expect(403);
    await web(as(u, request(app).post('/api/auth/password'))).send({ current: PASSWORD, password: 'a brand new password' }).expect(200);
    await web(request(app).post('/api/auth/refresh'), u.cookie).expect(401);
  });
  it('exports, then deletes everything', async () => {
    const u = await join_(); const id = await uploadFile(u, 'photosynthesis.md');
    const out = await get(u, '/account/export').expect(200);
    expect(out.get('Content-Disposition')).toMatch(/recall-export/);
    expect(out.body.material[0].id).toBe(id);
    await web(as(u, request(app).post('/api/auth/delete-account'))).send({ password: 'wrong' }).expect(403);
    await web(as(u, request(app).post('/api/auth/delete-account'))).send({ password: PASSWORD }).expect(202);
    await get(u, '/me').expect(401);
    await s.queue.drain();
    expect(await UserModel.findById(u.id)).toBeNull();
    expect(await s.storage.size(`users/${u.id}/materials/${id}/original`)).toBeNull();
  });
});

describe('protection', () => {
  it('refuses cookie routes from another origin or without the header', async () => {
    const u = await join_();
    await request(app).post('/api/auth/refresh').set('Cookie', u.cookie).set('Origin', 'https://evil.example').set('X-Recall-Request', '1').expect(403);
    await request(app).post('/api/auth/refresh').set('Cookie', u.cookie).set('Origin', ORIGIN).expect(403);
    await request(app).post('/api/auth/refresh').set('Cookie', u.cookie).expect(403);
  });
  it('limits password guessing per address', async () => {
    const u = await join_(); let last = 0; let r!: Response;
    for (let i = 0; i < 11; i++) { r = await web(request(app).post('/api/auth/signin')).send({ email: u.email, password: 'wrong wrong' }); last = r.status; }
    expect(last).toBe(429); expect(Number(r.get('Retry-After'))).toBeGreaterThan(0);
  });
  it('uses one error shape everywhere', async () => {
    const u = await join_();
    const shape = (r: Response) => { expect(Object.keys(r.body)).toEqual(['error']); expect(r.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) }); };
    shape(await request(app).get('/api/nope'));
    shape(await get(u, '/nope').expect(404));
    shape(await get(u, '/materials/not-an-id').expect(404));
    shape(await as(u, request(app).post('/api/generate')).set('Content-Type', 'application/json').send('{bad').expect(400));
    const v = await web(request(app).post('/api/auth/signup')).send({ email: 'x', password: 'short' }).expect(422);
    shape(v); expect(Object.keys(v.body.error.fields)).toEqual(['email', 'password']);
  });
  it('sends security headers and hides the framework', async () => {
    const r = await request(app).get('/api/health').expect(200);
    expect(r.get('Content-Security-Policy')).toContain("default-src 'none'"); expect(r.get('X-Powered-By')).toBeUndefined(); expect(r.get('Strict-Transport-Security')).toBeTruthy(); expect(r.get('X-Request-Id')).toBeTruthy(); expect(r.get('Cache-Control')).toBe('no-store');
  });
  it('rejects a forged token', async () => {
    const u = await join_(); await get({ ...u, token: `${u.token.slice(0, -3)}abc` }, '/me').expect(401);
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: u.id, iss: 'recall', exp: 9e9 })).toString('base64url')}.`;
    await get({ ...u, token: none }, '/me').expect(401);
  });
});

describe('materials', () => {
  it('refuses bad files before the upload starts', async () => {
    const u = await join_();
    expect((await post(u, '/materials', { fileName: 'old.ppt', size: 10 }).expect(415)).body.error).toMatchObject({ code: 'old_format', message: expect.stringContaining('.pptx') });
    await post(u, '/materials', { fileName: 'song.mp3', size: 10 }).expect(415);
    await post(u, '/materials', { fileName: 'big.pdf', size: 51 * 1024 * 1024 }).expect(413);
    expect((await get(u, '/materials/limits')).body).toEqual({ maxFileMb: 50, maxPages: 300, aiProviders: ['a local test model'] });
  });
  it('goes from upload to cards, quiz and an answer', async () => {
    const u = await join_(); const id = await uploadFile(u, 'cell-biology.pdf');
    expect((await get(u, `/materials/${id}`)).body.material).toMatchObject({ status: 'ready', passageCount: 6 });
    expect((await get(u, `/materials/${id}`)).body.material).not.toHaveProperty('key');
    const passages = (await get(u, `/materials/${id}/passages`)).body.passages;
    expect(passages).toHaveLength(6);
    const body = { kind: 'cards', materials: [{ materialId: id }] };
    expect((await post(u, '/generate/estimate', body)).body).toMatchObject({ allowed: true });
    const { job } = (await post(u, '/generate', body).expect(202)).body;
    await s.queue.drain();
    expect((await get(u, `/jobs/${job.id}`)).body.job).toMatchObject({ status: 'done' });
    const answer = await post(u, '/materials/ask', { question: 'What is osmosis?', materials: [{ materialId: id }] }).expect(200).expect('Content-Type', /event-stream/);
    const events = answer.text.trim().split('\n\n').map((l) => JSON.parse(l.slice(6)));
    expect(events.at(-1).type).toBe('done');
    expect(events.filter((e) => e.type === 'text').map((e) => e.text).join('')).toContain('membrane');
    expect((await get(u, '/usage')).body.ai.used).toBeGreaterThan(0);
  });
  it('lets the learner correct recognized text before generating', async () => {
    const u = await join_(); const id = await uploadFile(u, 'economics-notes.jpg');
    await post(u, '/generate', { kind: 'cards', materials: [{ materialId: id }] }).expect(409);
    await as(u, request(app).patch(`/api/materials/${id}/passages/0`)).send({ text: 'Inflation is a general rise in prices over time across an economy.' }).expect(200);
    await post(u, `/materials/${id}/reviewed`).expect(200);
    const { job } = (await post(u, '/generate', { kind: 'cards', materials: [{ materialId: id }], count: 1 }).expect(202)).body;
    await s.queue.drain();
    expect((await DraftModel.findOne({ jobId: job.id }).lean())!.source!.quote).toContain('Inflation');
  });
  it('accepts pasted text', async () => {
    const u = await join_();
    const r = await post(u, '/materials/paste', { title: 'Notes', text: 'Gravity is the force that attracts objects with mass to each other.' }).expect(202);
    await s.queue.drain();
    expect((await get(u, `/materials/${r.body.material.id}`)).body.material.status).toBe('ready');
  });
  it('fails a corrupt file with a reason, and a retry works through the same route', async () => {
    const u = await join_(); const r = await post(u, '/materials', { fileName: 'x.pdf', size: 5 }).expect(201); const id = r.body.material.id;
    await post(u, `/materials/${id}/complete`).expect(409);
    await s.storage.put(`users/${u.id}/materials/${id}/original`, new TextEncoder().encode('%PDF-1.4 nope'), '');
    await post(u, `/materials/${id}/complete`).expect(202); await s.queue.drain();
    expect((await get(u, `/materials/${id}`)).body.material).toMatchObject({ status: 'failed', error: { code: 'corrupt_file' } });
    await s.storage.put(`users/${u.id}/materials/${id}/original`, await sample('cell-biology.pdf'), '');
    await post(u, `/materials/${id}/retry`).expect(202); await s.queue.drain();
    expect((await get(u, `/materials/${id}`)).body.material.status).toBe('ready');
  });
});

describe("one person cannot reach another's data", () => {
  let a: U, b: U, materialId: string, jobId: string, quizId: string, deckId: string, cardId: string, mediaId: string;
  beforeAll(async () => {
    a = await join_(); b = await join_();
    materialId = await uploadFile(a, 'cell-biology.pdf');
    jobId = (await post(a, '/generate', { kind: 'quiz', materials: [{ materialId }], count: 3 })).body.job.id; await s.queue.drain();
    quizId = (await get(a, `/jobs/${jobId}`)).body.job.result.quizId;
    deckId = uuid(); cardId = uuid(); mediaId = uuid(); const now = Date.now();
    await applyOps(a.id, [{ type: 'patch', opId: uuid(), entity: 'deck', id: deckId, patch: { title: 'Private', createdAt: now }, clock: { title: now, createdAt: now } }, { type: 'patch', opId: uuid(), entity: 'card', id: cardId, patch: { deckId, front: 'Secret front', back: 'Secret back', createdAt: now }, clock: { deckId: now, front: now, back: now, createdAt: now } }]);
    await post(a, '/media', { id: mediaId, mime: 'image/jpeg', size: 100 }).expect(201);
    await s.storage.put(`users/${a.id}/media/${mediaId}`, await sample('economics-notes.jpg'), 'image/jpeg');
    await post(a, `/media/${mediaId}/complete`).expect(200);
  });
  it.each(['get', 'complete', 'retry', 'original', 'passages', 'reviewed', 'patch', 'delete'])('materials and files: %s', async (what) => {
    const p = `/materials/${materialId}`;
    const r = what === 'get' ? get(b, p) : what === 'original' || what === 'passages' ? get(b, `${p}/${what}`) : what === 'patch' ? as(b, request(app).patch(`/api${p}/passages/0`)).send({ text: 'x' }) : what === 'delete' ? as(b, request(app).delete(`/api${p}?generated=delete`)) : post(b, `${p}/${what}`);
    expect((await r).status).toBe(404);
    expect((await get(a, p)).body.material.status).toBe('ready');
  });
  it('asking about and generating from materials, decks and cards', async () => {
    await post(b, '/materials/ask', { question: 'What is osmosis?', materials: [{ materialId }] }).expect(404);
    for (const body of [{ kind: 'cards', materials: [{ materialId }] }, { kind: 'quiz', deckId }, { kind: 'quiz', cardIds: [cardId] }]) { await post(b, '/generate', body).expect(404); await post(b, '/generate/estimate', body).expect(404); }
  });
  it('jobs', async () => {
    await get(b, `/jobs/${jobId}`).expect(404); await post(b, `/jobs/${jobId}/retry`).expect(404); await as(b, request(app).delete(`/api/jobs/${jobId}`)).expect(404);
    expect((await get(b, '/jobs')).body.jobs).toEqual([]);
  });
  it('card images', async () => {
    await get(b, `/media/${mediaId}`).expect(404); await post(b, `/media/${mediaId}/complete`).expect(404); await post(b, '/media', { id: mediaId, mime: 'image/png', size: 5 }).expect(404);
    expect((await MediaModel.findById(mediaId).lean())!.userId).toBe(a.id);
  });
  it('decks, cards and quizzes through sync', async () => {
    const at = Date.now() + 1000;
    const ops = [['deck', deckId, { title: 'x' }], ['card', cardId, { front: 'x' }], ['quiz', quizId, { title: 'x' }], ['material', materialId, { title: 'x' }]].map(([entity, id, patch]) => ({ type: 'patch', opId: uuid(), entity, id, patch, clock: Object.fromEntries(Object.keys(patch as object).map((k) => [k, at])) }));
    const r = await post(b, '/sync/push', { ops }).expect(200);
    expect(r.body.applied).toEqual([]); expect(r.body.rejected).toHaveLength(4);
    const text = (await get(b, '/sync/pull')).text;
    for (const secret of [deckId, cardId, quizId, materialId, 'Secret']) expect(text).not.toContain(secret);
    expect((await CardModel.findById(cardId).lean())!.front).toBe('Secret front');
    expect((await get(b, '/account/export')).text).not.toContain('Secret');
  });
  it('storage links cannot be reused for another file', async () => {
    const { url } = (await get(a, `/materials/${materialId}/original`)).body as { url: string };
    const path = new URL(url).pathname; await request(app).get(path).expect(200);
    await request(app).get(`${path.slice(0, -4)}AAAA`).expect(404);
  });
});

describe('logs', () => {
  it('never contain tokens, addresses or study content', async () => {
    const lines: string[] = [];
    const quiet = createApp({ ...s, log: createLogger('trace', { write: (l) => { lines.push(l); } }) }); const real = app; app = quiet;
    const u = await join_(); const id = await uploadFile(u, 'cell-biology.pdf');
    await post(u, '/materials/ask', { question: 'What is osmosis?', materials: [{ materialId: id }] });
    await web(request(quiet).post('/api/auth/verify?token=super-secret-token')).send({ token: 'z'.repeat(30) });
    app = real;
    const all = lines.join(''); expect(lines.length).toBeGreaterThan(5);
    for (const secret of [u.email, u.token, u.cookie.split('=')[1]!, PASSWORD, 'osmosis', 'Osmosis', 'super-secret-token']) expect(all).not.toContain(secret);
  });
});
