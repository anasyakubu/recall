import type { Artifact, Attempt, Card, Course, Deck, Draft, Material, Passage, Quiz, ReviewLog, SettingsDoc, SyncOp } from '@recall/shared';
import Dexie, { type Table } from 'dexie';

export interface OutboxRow { n?: number; opId: string; /** entity:id, or log:id */ key: string; op: SyncOp }
export interface MediaRow { id: string; blob: Blob; size: number; uploaded: 0 | 1 }
export interface PassageRow extends Passage { materialId: string }

export class RecallDb extends Dexie {
  settings!: Table<SettingsDoc, string>; course!: Table<Course, string>; deck!: Table<Deck, string>; card!: Table<Card, string>; log!: Table<ReviewLog, string>;
  material!: Table<Material, string>; draft!: Table<Draft, string>; artifact!: Table<Artifact, string>; quiz!: Table<Quiz, string>; attempt!: Table<Attempt, string>;
  outbox!: Table<OutboxRow, number>; meta!: Table<{ k: string; v: unknown }, string>; media!: Table<MediaRow, string>; passage!: Table<PassageRow, [string, number]>;
  constructor(readonly userId: string) {
    super(`recall_${userId}`);
    this.version(1).stores({
      settings: 'id', course: 'id', deck: 'id', card: 'id, deckId', log: 'id, cardId, reviewedAt', material: 'id, courseId', draft: 'id, jobId, status', artifact: 'id', quiz: 'id, deckId', attempt: 'id, quizId',
      outbox: '++n, opId, key', meta: 'k', media: 'id, uploaded', passage: '[materialId+index], materialId',
    });
  }
}

let current: RecallDb | null = null;
/** One database per person, so that nobody ever reads another person's data on a shared device. */
export function openDb(userId: string): RecallDb {
  if (current?.userId !== userId) { current?.close(); current = new RecallDb(userId); }
  return current;
}
export function db(): RecallDb { if (!current) throw new Error('No local database is open'); return current; }
export const hasDb = () => current !== null;

export async function getMeta<T>(k: string, fallback: T): Promise<T> { return ((await db().meta.get(k))?.v as T | undefined) ?? fallback; }
export const setMeta = (k: string, v: unknown) => db().meta.put({ k, v });

/** Where reviews wait until they are in the database. See `store.ts`. */
export const unsavedKey = (userId: string) => `recall:unsaved:${userId}`;
const forget = (userId: string) => { try { localStorage.removeItem(unsavedKey(userId)); } catch { /* Nothing was stored. */ } };
export async function deleteDb(userId: string) { forget(userId); if (current?.userId === userId) { current.close(); current = null; } await Dexie.delete(`recall_${userId}`); }
/** Removes local databases left by anyone else who used this device. */
export async function deleteOtherDbs(keep: string) { for (const n of await Dexie.getDatabaseNames()) if (n.startsWith('recall_') && n !== `recall_${keep}`) { forget(n.slice(7)); await Dexie.delete(n); } }
export async function pendingFor(userId: string): Promise<number> {
  if (!(await Dexie.exists(`recall_${userId}`))) return 0;
  if (current?.userId === userId) return current.outbox.count();
  const d = new RecallDb(userId);
  try { return await d.outbox.count(); } finally { d.close(); }
}
