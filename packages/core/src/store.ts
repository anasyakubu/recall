import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { SyncStateModel } from './models.js';

const LEASE_MS = 30_000;
const WAIT_MS = 12_000;
const BLOCK = 256;

export interface Tx { seq(): Promise<number> }

/**
 * Runs `fn` as the only writer of one user's synced data.
 * Readers use `committed`, which moves only when `fn` has finished, so they can never step over a change that is still being written.
 */
export async function mutate<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const me = randomUUID();
  const deadline = Date.now() + WAIT_MS;
  for (let wait = 15; ; wait = Math.min(wait * 1.6, 400)) {
    const now = Date.now();
    try {
      const got = await SyncStateModel.findOneAndUpdate({ _id: userId, lockedUntil: { $lte: now } }, { $set: { lockedBy: me, lockedUntil: now + LEASE_MS } }, { upsert: true, returnDocument: 'after' }).lean();
      if (got?.lockedBy === me) break;
    } catch (e) {
      if ((e as { code?: number }).code !== 11000) throw e;
    }
    if (Date.now() > deadline) throw new AppError(503, 'busy', 'Your data is being updated by another device. Try again in a moment.');
    await new Promise((r) => setTimeout(r, wait * (0.5 + Math.random())));
  }

  let next = 0, end = 0;
  const tx: Tx = {
    async seq() {
      if (next >= end) {
        const s = await SyncStateModel.findOneAndUpdate({ _id: userId, lockedBy: me }, { $inc: { alloc: BLOCK }, $set: { lockedUntil: Date.now() + LEASE_MS } }, { returnDocument: 'after' }).lean();
        if (!s) throw new AppError(503, 'busy', 'The update took too long. Try again.');
        end = s.alloc + 1; next = end - BLOCK;
      }
      return next++;
    },
  };
  try {
    const out = await fn(tx);
    const done = await SyncStateModel.updateOne({ _id: userId, lockedBy: me }, end ? { $set: { committed: end - 1, lockedUntil: 0, lockedBy: null } } : { $set: { lockedUntil: 0, lockedBy: null } });
    if (!done.matchedCount) throw new AppError(503, 'busy', 'The update took too long. Try again.');
    return out;
  } catch (e) {
    await SyncStateModel.updateOne({ _id: userId, lockedBy: me }, { $set: { lockedUntil: 0, lockedBy: null } }).catch(() => undefined);
    throw e;
  }
}
