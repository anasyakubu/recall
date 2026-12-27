import { deleteAccount } from './account.js';
import { AIError, aiErrorMessage } from './ai/types.js';
import type { QueueMessage } from './drivers/queue.js';
import { AppError, ContinueLater, JobError } from './errors.js';
import { runExtract } from './extract/run.js';
import { runGenerate } from './generate/run.js';
import { JobModel, type JobRecord } from './models.js';
import { sendReminder } from './reminders.js';
import type { Services } from './services.js';
import { serverPatch } from './sync.js';
import { adjustUsage } from './usage.js';

const LEASE_MS = 90_000, BEAT_MS = 25_000, MAX_ATTEMPTS = 3;
export interface WorkerContext { remainingMs(): number }

/** Handles one queue message. Throwing puts it back on the queue. Handling the same message twice is safe. */
export async function handleMessage(s: Services, m: QueueMessage, ctx: WorkerContext = { remainingMs: () => Infinity }): Promise<void> {
  if (m.type === 'reminder') { s.log.info({ outcome: await sendReminder(s, m), channel: m.channel, userId: m.userId }, 'reminder handled'); return; }
  await runJob(s, m.jobId, ctx);
}

async function runJob(s: Services, id: string, ctx: WorkerContext) {
  const now = Date.now();
  const job = await JobModel.findOneAndUpdate({ _id: id, status: { $in: ['queued', 'running'] }, lockedUntil: { $lte: now } }, { $set: { status: 'running', lockedUntil: now + LEASE_MS, updatedAt: now }, $inc: { attempts: 1 } }, { returnDocument: 'after' }).lean();
  if (!job) {
    const other = await JobModel.findById(id, { status: 1 }).lean();
    if (other && (other.status === 'queued' || other.status === 'running')) throw new Error('Another worker holds this job');
    return;
  }
  const log = s.log.child({ jobId: id, jobType: job.type, attempt: job.attempts });
  const beat = setInterval(() => { void JobModel.updateOne({ _id: id, status: 'running' }, { $set: { lockedUntil: Date.now() + LEASE_MS, updatedAt: Date.now() } }).catch(() => undefined); }, BEAT_MS);
  let spent = 0;
  const started = Date.now();
  try {
    const result = job.type === 'extract' ? await runExtract(s, job, ctx)
      : job.type === 'generate' ? await runGenerate(s, job, { remainingMs: ctx.remainingMs, addSpent: (t) => { spent += t; } })
      : (await deleteAccount(s, job.userId), {});
    clearInterval(beat);
    await finish(job, spent, { status: 'done', result, error: null });
    log.info({ ms: Date.now() - started, tokens: spent }, 'job done');
  } catch (e) {
    clearInterval(beat);
    if (e instanceof ContinueLater) {
      await JobModel.updateOne({ _id: id }, { $set: { status: 'queued', lockedUntil: 0, updatedAt: Date.now() }, $inc: { attempts: -1, spent } });
      await s.queue.send({ type: 'job', jobId: id });
      log.info('job continues in a new worker');
      return;
    }
    const known = e instanceof JobError ? { code: e.code, message: e.message, retryable: e.retryable }
      : e instanceof AIError ? { code: `ai_${e.kind}`, message: aiErrorMessage(e.kind), retryable: true }
      : e instanceof AppError && e.status < 500 ? { code: e.code, message: e.message, retryable: false } : null;
    if (!known && (job.attempts < MAX_ATTEMPTS || job.type === 'delete-account')) {
      log.warn({ err: e }, 'job failed, will try again');
      await JobModel.updateOne({ _id: id }, { $set: { status: 'queued', lockedUntil: 0, updatedAt: Date.now() }, $inc: { spent } });
      throw e;
    }
    const error = known ?? { code: 'internal', message: 'Something went wrong on our side. Try again.', retryable: true };
    if (known) log.info({ code: error.code }, 'job failed'); else log.error({ err: e }, 'job failed');
    if (job.type === 'extract') await serverPatch('material', job.userId, job.materialIds[0]!, { status: 'failed', progress: null, error });
    await finish(job, spent, { status: 'failed', error });
  }
}

async function finish(job: JobRecord, spent: number, set: Partial<JobRecord>) {
  const done = await JobModel.findOneAndUpdate({ _id: job._id, status: 'running' }, { $set: { ...set, lockedUntil: 0, updatedAt: Date.now() }, $inc: { spent } }, { returnDocument: 'after' }).lean();
  if (!done) return;
  if (done.reservation) {
    await adjustUsage(job.userId, done.reservation.day, 'ai', done.spent - done.reservation.tokens);
    await JobModel.updateOne({ _id: job._id }, { $set: { reservation: null } });
  }
}
