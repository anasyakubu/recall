import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_SETTINGS, type Settings } from '@recall/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyOps, dispatchReminders, handleSesEvent, PushSubscriptionModel, ReminderSendModel, sendReminder, SettingsModel, unsubscribeEmail, UserModel, uuid, type LocalPushSender, type LocalQueue, type QueueMessage, type Services } from '../src/index.js';
import { makeUser, testServices } from './helpers.js';

let s: Services & { queue: LocalQueue }, clock: number, outcomes: string[];
type Reminder = Extract<QueueMessage, { type: 'reminder' }>;
beforeEach(async () => { s = await testServices(); outcomes = []; s.queue.handler = async (m) => { outcomes.push(await sendReminder(s, m as Reminder, clock)); }; });
const tick = async (at: number) => { clock = at; await dispatchReminders(s, at); await s.queue.drain(); };
const mails = async () => { const dir = join(s.env.LOCAL_DIR, 'mail'); await mkdir(dir, { recursive: true }); return Promise.all((await readdir(dir)).sort().map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8')) as { to: string; subject: string; text: string; headers: Record<string, string> })); };

const START = Date.UTC(2026, 6, 6, 0, 0); // a Monday, summer time in New York
async function person(timezone: string, r: Partial<Settings['reminders']> = {}, o: { card?: boolean; dailyGoal?: number } = {}) {
  const email = `${timezone.replace(/\W/g, '-').toLowerCase()}-${uuid().slice(0, 4)}@example.com`;
  const id = await makeUser({ timezone, dailyGoal: o.dailyGoal ?? 20 }, email);
  const at = START - 1000, ops = [] as Parameters<typeof applyOps>[1] & unknown[];
  const put = (entity: 'settings' | 'deck' | 'card', eid: string, patch: Record<string, unknown>) => (ops as unknown[]).push({ type: 'patch', opId: uuid(), entity, id: eid, patch, clock: Object.fromEntries(Object.keys(patch).map((k) => [k, at])) });
  put('settings', id, { reminders: { ...DEFAULT_SETTINGS.reminders, enabled: true, time: '18:00', ...r } });
  const deck = uuid(), card = uuid();
  if (o.card !== false) { put('deck', deck, { title: 'D', createdAt: at }); put('card', card, { deckId: deck, front: 'Q', back: 'A', createdAt: at }); }
  await applyOps(id, ops, at);
  return { id, email, card };
}

describe('reminders', () => {
  it('Lagos and New York each get one email at 18:00 their time, and nobody with nothing due', async () => {
    const lagos = await person('Africa/Lagos'), ny = await person('America/New_York'), idle = await person('Africa/Lagos', {}, { card: false });
    const sentAt: Record<string, number[]> = {};
    for (let t = START; t < START + 86_400_000; t += 15 * 60_000) {
      const before = (await mails()).length; await tick(t);
      for (const m of (await mails()).slice(before)) (sentAt[m.to] ??= []).push(t);
    }
    expect(sentAt[lagos.email]).toEqual([Date.UTC(2026, 6, 6, 17, 0)]);
    expect(sentAt[ny.email]).toEqual([Date.UTC(2026, 6, 6, 22, 0)]);
    expect(sentAt[idle.email]).toBeUndefined();
  });
  it('never sends twice, even when the message is delivered again', async () => {
    const p = await person('UTC');
    await tick(START + 18 * 3_600_000);
    const again = await Promise.all(Array.from({ length: 5 }, () => sendReminder(s, { type: 'reminder', userId: p.id, date: '2026-07-06', channel: 'email' }, clock)));
    expect(again.every((x) => x === 'already_sent')).toBe(true);
    expect(await mails()).toHaveLength(1);
  });
  it('sends once when the same message arrives at the same moment', async () => {
    const p = await person('UTC');
    const r = await Promise.all(Array.from({ length: 5 }, () => sendReminder(s, { type: 'reminder', userId: p.id, date: '2026-07-06', channel: 'email' }, START + 18 * 3_600_000)));
    expect(r.filter((x) => x === 'sent')).toHaveLength(1);
  });
  it('stays quiet when the goal is met', async () => {
    const p = await person('UTC', {}, { dailyGoal: 1 });
    await applyOps(p.id, [{ type: 'log', opId: uuid(), log: { kind: 'rating', id: uuid(), cardId: p.card, ord: 0, rating: 1, reviewedAt: START + 10 * 3_600_000, durationMs: 1000, retention: 0.9, deviceId: 'a' } }], START + 11 * 3_600_000);
    await tick(START + 18 * 3_600_000);
    expect(outcomes).toEqual(['goal_met']);
  });
  it('skips days that are switched off and moves quiet times to the morning', async () => {
    await person('UTC', { days: [2] });
    await person('UTC', { time: '23:00', days: [1] });
    for (const h of [18, 23]) await tick(START + h * 3_600_000);
    expect(await mails()).toHaveLength(0);
    await tick(START + (24 + 7) * 3_600_000);
    expect(await mails()).toHaveLength(1);
  });
  it('does not send hours late after an outage', async () => {
    await person('UTC'); await tick(START + 21.5 * 3_600_000);
    expect(await mails()).toHaveLength(0);
    await tick(START + 42 * 3_600_000);
    expect(await mails()).toHaveLength(1);
  });
  it('carries a working one-click unsubscribe', async () => {
    const p = await person('UTC'); await tick(START + 18 * 3_600_000);
    const [m] = await mails();
    expect(m!.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const token = /token=([^>]+)/.exec(m!.headers['List-Unsubscribe']!)![1]!;
    expect(m!.text).toContain('Turn off email reminders');
    expect(await unsubscribeEmail(s, `${token.slice(0, -2)}xx`)).toBe(false);
    expect(await unsubscribeEmail(s, token)).toBe(true);
    const c = (await SettingsModel.findOne({ userId: p.id }).lean())!;
    expect(c.reminders).toMatchObject({ enabled: false, channels: [] }); expect(c.reminderAt).toBeNull();
  });
  it('stops mailing addresses that bounce or complain', async () => {
    const p = await person('UTC');
    await handleSesEvent({ eventType: 'Bounce', bounce: { bounceType: 'Transient', bouncedRecipients: [{ emailAddress: p.email }] } });
    expect((await UserModel.findById(p.id).lean())!.emailStatus).toBe('ok');
    await handleSesEvent({ eventType: 'Bounce', bounce: { bounceType: 'Permanent', bouncedRecipients: [{ emailAddress: `Name <${p.email}>` }] } });
    await tick(START + 18 * 3_600_000);
    expect(outcomes).toEqual(['no_target']);
  });
  it('sends push, removes expired subscriptions, and can retry a clear failure', async () => {
    const p = await person('UTC', { channels: ['push'] });
    const sub = (id: string) => PushSubscriptionModel.create({ _id: id, userId: p.id, endpoint: `https://push.example/${id}`, keys: { p256dh: 'k', auth: 'a' }, createdAt: 1 });
    await sub('gone'); await sub('ok');
    const real = s.push as LocalPushSender; let fail = true;
    s.push = { send: async (to, payload) => { if (to.endpoint.endsWith('gone')) return 'gone'; if (fail) { fail = false; throw Object.assign(new Error('busy'), { statusCode: 503 }); } return real.send(to, payload); } };
    const m: Reminder = { type: 'reminder', userId: p.id, date: '2026-07-06', channel: 'push' }, now = START + 18 * 3_600_000;
    await expect(sendReminder(s, m, now)).rejects.toThrow('busy');
    expect(await sendReminder(s, m, now)).toBe('sent');
    expect(real.sent).toHaveLength(1);
    expect(await PushSubscriptionModel.countDocuments({ userId: p.id })).toBe(1);
    expect((await ReminderSendModel.findOne({ userId: p.id }).lean())!.status).toBe('sent');
  });
});
