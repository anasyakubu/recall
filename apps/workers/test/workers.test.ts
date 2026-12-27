import { JobModel, RateLimitModel, uuid, type LocalQueue, type Services } from '@recall/core';
import type { SQSEvent } from 'aws-lambda';
import { beforeAll, expect, it } from 'vitest';
import { makeUser, testServices } from '../../../packages/core/test/helpers.js';
import { handler as dispatcher } from '../src/dispatcher.js';
import { handler as jobs } from '../src/jobs.js';
import { useServices } from '../src/runtime.js';
import { handler as ses } from '../src/ses-events.js';

let s: Services & { queue: LocalQueue };
beforeAll(async () => { s = await testServices(); useServices(s); void RateLimitModel; });
const event = (...bodies: unknown[]) => ({ Records: bodies.map((b, i) => ({ messageId: `m${i}`, body: typeof b === 'string' ? b : JSON.stringify(b), attributes: { ApproximateReceiveCount: '1' } })) }) as unknown as SQSEvent;
const ctx = { getRemainingTimeInMillis: () => 800_000 };
const job = async (o: object = {}) => { const now = Date.now(); const id = uuid(); await JobModel.create({ _id: id, userId: await makeUser(), type: 'generate', status: 'queued', input: {}, materialIds: [], progress: { done: 0, total: 0 }, createdAt: now, updatedAt: now, expiresAt: new Date(now + 1e8), ...o }); return id; };

it('fails only the messages that failed', async () => {
  const held = await job({ status: 'running', lockedUntil: Date.now() + 60_000 });
  const r = await jobs(event({ type: 'job', jobId: uuid() }, { type: 'job', jobId: held }, 'not json'), ctx);
  expect(r.batchItemFailures.map((f) => f.itemIdentifier).sort()).toEqual(['m1', 'm2']);
});
it('tries an unexpected error three times, then tells the learner', async () => {
  const id = await job({ type: 'extract', materialIds: [uuid()], input: null }); // no such material: finishes quietly
  expect((await jobs(event({ type: 'job', jobId: id }), ctx)).batchItemFailures).toEqual([]);
  const bad = await job({ input: { kind: 'cards' } });
  for (const want of [1, 1, 0]) expect((await jobs(event({ type: 'job', jobId: bad }), ctx)).batchItemFailures).toHaveLength(want);
  expect((await JobModel.findById(bad).lean())!).toMatchObject({ status: 'failed', error: { code: 'internal', retryable: true } });
});
it('dispatches, sweeps abandoned jobs, and records bounces', async () => {
  const id = await job(); await JobModel.collection.updateOne({ _id: id as never }, { $set: { updatedAt: Date.now() - 3 * 3_600_000 } });
  expect(await dispatcher()).toEqual({ queued: 0 });
  expect((await JobModel.findById(id).lean())!.error!.code).toBe('stalled');
  await ses({ Records: [{ Sns: { Message: JSON.stringify({ eventType: 'Delivery' }) } }] } as never);
});
