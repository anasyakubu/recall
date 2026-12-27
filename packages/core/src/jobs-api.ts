import type { GenerateInput, JobView } from '@recall/shared';
import { uuid } from './crypto.js';
import { AppError, notFound } from './errors.js';
import { planGeneration } from './generate/plan.js';
import { JobModel, MaterialModel, type JobRecord, type JobType } from './models.js';
import type { Services } from './services.js';
import { serverPatch } from './sync.js';
import { adjustUsage, reserveUsage } from './usage.js';

export const toJobView = (j: JobRecord): JobView => ({
  id: j._id, type: j.type, kind: (j.input as { kind?: string }).kind ?? null, status: j.status, progress: j.progress, error: j.error, result: j.result as JobView['result'], materialIds: j.materialIds, createdAt: j.createdAt,
});

async function createJob(s: Services, userId: string, type: JobType, input: Record<string, unknown>, materialIds: string[], reservation: JobRecord['reservation'] = null): Promise<JobRecord> {
  const now = Date.now();
  const job: JobRecord = { _id: uuid(), userId, type, status: 'queued', input, materialIds, progress: { done: 0, total: 0 }, error: null, result: null, attempts: 0, lockedUntil: 0, reservation, spent: 0, createdAt: now, updatedAt: now, expiresAt: new Date(now + 14 * 86_400_000) };
  await JobModel.create(job);
  return job;
}
async function enqueue(s: Services, job: JobRecord) {
  try { await s.queue.send({ type: 'job', jobId: job._id }); }
  catch (err) {
    s.log.error({ err, jobId: job._id }, 'could not queue a job');
    await JobModel.updateOne({ _id: job._id }, { $set: { status: 'failed', error: { code: 'queue', message: 'Recall could not start this. Try again.', retryable: true } } });
    if (job.reservation) await adjustUsage(job.userId, job.reservation.day, 'ai', -job.reservation.tokens);
    throw new AppError(503, 'queue', 'Recall could not start this. Try again in a moment.');
  }
}

const MAX_ACTIVE = 10;
async function checkActive(userId: string) {
  if (await JobModel.countDocuments({ userId, status: { $in: ['queued', 'running'] } }) >= MAX_ACTIVE) throw new AppError(429, 'too_many_jobs', 'Several files and sets are still in progress. Wait for one to finish.');
}

export async function startExtraction(s: Services, userId: string, materialId: string, o: { confirmPages?: boolean } = {}): Promise<JobRecord> {
  const job = await createJob(s, userId, 'extract', { ...o }, [materialId]);
  await serverPatch('material', userId, materialId, { status: 'queued', error: null, progress: null });
  try { await enqueue(s, job); } catch (e) {
    await serverPatch('material', userId, materialId, { status: 'failed', error: { code: 'queue', message: 'Recall could not start reading this file.', retryable: true } });
    throw e;
  }
  return job;
}

export async function startGeneration(s: Services, userId: string, input: GenerateInput): Promise<JobView> {
  await checkActive(userId);
  const plan = await planGeneration(s.env, userId, input);
  const day = await reserveUsage(s.env, userId, 'ai', plan.tokens);
  const job = await createJob(s, userId, 'generate', input as unknown as Record<string, unknown>, plan.materialIds, { day, tokens: plan.tokens });
  await enqueue(s, job);
  return toJobView(job);
}
export async function startAccountDeletion(s: Services, userId: string) {
  await enqueue(s, await createJob(s, userId, 'delete-account', {}, []));
}

export async function getJob(userId: string, id: string): Promise<JobView> {
  const j = await JobModel.findOne({ _id: id, userId }).lean();
  if (!j) throw notFound('job');
  return toJobView(j);
}
export async function listActiveJobs(userId: string): Promise<JobView[]> {
  const recent = Date.now() - 3 * 86_400_000;
  return (await JobModel.find({ userId, type: 'generate', $or: [{ status: { $in: ['queued', 'running'] } }, { status: { $in: ['failed', 'done'] }, createdAt: { $gt: recent } }] }).sort({ createdAt: -1 }).limit(30).lean()).map(toJobView);
}
export async function dismissJob(userId: string, id: string) {
  const r = await JobModel.deleteOne({ _id: id, userId, status: { $in: ['failed', 'done'] } });
  if (!r.deletedCount) throw notFound('job');
}
/** Finished sections are kept, so a retry only pays for the rest. */
export async function retryJob(s: Services, userId: string, id: string): Promise<JobView> {
  const old = await JobModel.findOne({ _id: id, userId, type: 'generate' }).lean();
  if (!old) throw notFound('job');
  if (old.status !== 'failed') return toJobView(old);
  await checkActive(userId);
  const plan = await planGeneration(s.env, userId, old.input as unknown as GenerateInput);
  const share = plan.sections.length ? Math.max(0, 1 - old.progress.done / plan.sections.length) : 1;
  const tokens = Math.ceil(plan.tokens * share);
  const day = await reserveUsage(s.env, userId, 'ai', tokens);
  const job = await JobModel.findOneAndUpdate({ _id: id, userId, status: 'failed' }, { $set: { status: 'queued', error: null, attempts: 0, spent: 0, lockedUntil: 0, reservation: { day, tokens }, updatedAt: Date.now() } }, { returnDocument: 'after' }).lean();
  if (!job) { await adjustUsage(userId, day, 'ai', -tokens); return getJob(userId, id); }
  await enqueue(s, job);
  return toJobView(job);
}
export async function findMaterial(userId: string, id: string) {
  const m = await MaterialModel.findOne({ _id: id, userId, deletedAt: null }).lean();
  if (!m) throw notFound('material');
  return m;
}
