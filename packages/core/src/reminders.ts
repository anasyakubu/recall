import { buildQueue, annotateLogs, isQuietNow, nextReminder, todayStats, type Card, type ReviewLog } from '@recall/shared';
import { readPayload, signPayload } from './crypto.js';
import type { QueueMessage } from './drivers/queue.js';
import { reminderMail } from './mail-templates.js';
import { CardModel, DeckModel, JobModel, MaterialModel, PushSubscriptionModel, ReminderSendModel, ReviewLogModel, SettingsModel, UserModel, type StoredLog } from './models.js';
import type { Services } from './services.js';
import { applyOps, serverPatch, toLog } from './sync.js';
import { uuid } from './crypto.js';

const LATE_MS = 2 * 3_600_000;
export const reminderKey = (userId: string, date: string, channel: string) => `${userId}:${date}:${channel}`;

/** Runs every 15 minutes. Queues one message per person and channel, then moves each person to their next time. */
export async function dispatchReminders(s: Services, now = Date.now()): Promise<number> {
  let queued = 0;
  for (;;) {
    const batch = await SettingsModel.find({ reminderAt: { $ne: null, $lte: now } }).sort({ reminderAt: 1 }).limit(200).lean();
    if (!batch.length) return queued;
    for (const c of batch) {
      const slot = nextReminder(c.reminders, c.timezone, c.reminderAt! - 1);
      // Messages go out before the time moves on. A crash in between repeats them, and the sender ignores repeats.
      if (slot && slot.at === c.reminderAt && now - slot.at <= LATE_MS) {
        for (const channel of c.reminders.channels) { await s.queue.send({ type: 'reminder', userId: c.userId, date: slot.localDate, channel }); queued++; }
      }
      await SettingsModel.updateOne({ _id: c._id, reminderAt: c.reminderAt }, { $set: { reminderAt: nextReminder(c.reminders, c.timezone, now)?.at ?? null } });
    }
  }
}

export type ReminderOutcome = 'sent' | 'off' | 'late' | 'quiet' | 'nothing_due' | 'goal_met' | 'no_target' | 'already_sent';
export async function sendReminder(s: Services, m: Extract<QueueMessage, { type: 'reminder' }>, now = Date.now()): Promise<ReminderOutcome> {
  const [user, settings] = await Promise.all([UserModel.findById(m.userId).lean(), SettingsModel.findOne({ userId: m.userId }).lean()]);
  if (!user || user.deletingAt || !settings?.reminders.enabled || !settings.reminders.channels.includes(m.channel)) return 'off';
  const slot = nextReminder(settings.reminders, settings.timezone, now - LATE_MS - 1);
  if (!slot || slot.at > now || slot.localDate !== m.date) return 'late';
  if (isQuietNow(settings.reminders, settings.timezone, now)) return 'quiet';
  const subs = m.channel === 'push' ? await PushSubscriptionModel.find({ userId: m.userId }).lean() : [];
  if (m.channel === 'push' ? !subs.length || !s.push : user.emailStatus !== 'ok' || !user.verifiedAt) return 'no_target';

  const [cards, decks, stored] = await Promise.all([
    CardModel.find({ userId: m.userId, deletedAt: null, suspended: false }, { deckId: 1, suspended: 1, deletedAt: 1, units: 1, createdAt: 1 }).lean(),
    DeckModel.find({ userId: m.userId, deletedAt: null, archivedAt: null }, { _id: 1 }).lean(),
    ReviewLogModel.find({ userId: m.userId }).lean(),
  ]);
  const logs: ReviewLog[] = stored.map((l) => toLog(l as StoredLog));
  const queue = buildQueue({ cards: cards.map((c) => ({ ...c, id: c._id })) as unknown as Card[], deckIds: new Set(decks.map((d) => d._id)), logs, settings, now });
  if (!queue.counts.total) return 'nothing_due';
  if (todayStats(annotateLogs(logs, settings), settings, now).goalMet) return 'goal_met';

  const _id = reminderKey(m.userId, m.date, m.channel);
  try { await ReminderSendModel.create({ _id, userId: m.userId, date: m.date, channel: m.channel, status: 'sending', expiresAt: new Date(now + 60 * 86_400_000) }); }
  catch (e) { if ((e as { code?: number }).code === 11000) return 'already_sent'; throw e; }

  const n = queue.counts.total;
  const url = `${s.env.WEB_ORIGIN}/review`;
  try {
    if (m.channel === 'email') {
      const token = signPayload(s.env.LINK_SECRET, 'unsubscribe', { u: m.userId });
      await s.mailer.send(reminderMail(user.email, n, url, `${s.env.WEB_ORIGIN}/unsubscribe?token=${token}`, `${s.env.WEB_ORIGIN}/api/reminders/unsubscribe?token=${token}`));
    } else {
      const results = await Promise.allSettled(subs.map(async (sub) => {
        const r = await s.push!.send({ endpoint: sub.endpoint, keys: sub.keys }, { title: `${n} ${n === 1 ? 'card is' : 'cards are'} due`, body: 'A short review now keeps them in memory.', url });
        if (r === 'gone') await PushSubscriptionModel.deleteOne({ _id: sub._id });
        return r;
      }));
      if (!results.some((r) => r.status === 'fulfilled' && r.value === 'sent')) {
        const bad = results.find((r) => r.status === 'rejected');
        if (bad) throw bad.reason;
        await ReminderSendModel.updateOne({ _id }, { $set: { status: 'skipped' } });
        return 'no_target';
      }
    }
  } catch (e) {
    // A clear refusal can be tried again. A timeout may have been delivered, so the key stays.
    const err = e as { $metadata?: { httpStatusCode?: number }; statusCode?: number };
    if (err.$metadata?.httpStatusCode || err.statusCode) await ReminderSendModel.deleteOne({ _id });
    throw e;
  }
  await ReminderSendModel.updateOne({ _id }, { $set: { status: 'sent' } });
  return 'sent';
}

export async function unsubscribeEmail(s: Services, token: string): Promise<boolean> {
  const p = readPayload<{ u: string }>(s.env.LINK_SECRET, 'unsubscribe', token);
  const c = p && await SettingsModel.findOne({ userId: p.u }).lean();
  if (!p || !c) return false;
  const channels = c.reminders.channels.filter((x) => x !== 'email');
  const reminders = { ...c.reminders, channels, enabled: c.reminders.enabled && channels.length > 0 };
  await applyOps(p.u, [{ type: 'patch', opId: uuid(), entity: 'settings', id: p.u, patch: { reminders }, clock: { reminders: Date.now() } }]);
  return true;
}

/** Bounces and complaints arrive from SES through SNS. Neither address gets reminders again. */
export async function handleSesEvent(event: { eventType?: string; notificationType?: string; bounce?: { bounceType?: string; bouncedRecipients?: { emailAddress: string }[] }; complaint?: { complainedRecipients?: { emailAddress: string }[] } }) {
  const type = event.eventType ?? event.notificationType;
  const set = (list: { emailAddress: string }[] | undefined, emailStatus: 'bounced' | 'complained') => UserModel.updateMany({ email: { $in: (list ?? []).map((r) => (/<([^>]+)>/.exec(r.emailAddress)?.[1] ?? r.emailAddress).toLowerCase()) } }, { $set: { emailStatus } });
  if (type === 'Bounce' && event.bounce?.bounceType === 'Permanent') await set(event.bounce.bouncedRecipients, 'bounced');
  if (type === 'Complaint') await set(event.complaint?.complainedRecipients, 'complained');
}

/** Anything a worker abandoned, or an upload that never arrived, becomes a failure the user can act on. */
export async function sweepStuck(now = Date.now()) {
  const old = now - 2 * 3_600_000;
  const error = { code: 'stalled', message: 'This stopped before it finished. Try again.', retryable: true };
  for (const j of await JobModel.find({ status: { $in: ['queued', 'running'] }, updatedAt: { $lt: old }, lockedUntil: { $lt: now }, type: { $ne: 'delete-account' } }).limit(200).lean()) {
    await JobModel.updateOne({ _id: j._id, updatedAt: j.updatedAt }, { $set: { status: 'failed', error, updatedAt: now } });
    if (j.type === 'extract') await serverPatch('material', j.userId, j.materialIds[0]!, { status: 'failed', error });
  }
  for (const m of await MaterialModel.find({ status: 'uploading', deletedAt: null, createdAt: { $lt: now - 86_400_000 } }).limit(200).lean()) {
    await serverPatch('material', m.userId, m._id, { status: 'failed', error: { code: 'upload_incomplete', message: 'The upload did not finish. Upload the file again.', retryable: false } });
  }
}
