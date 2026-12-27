import {
  CLIENT_CREATABLE, compareLogs, deriveUnits, ENTITY_DEFAULTS, ENTITY_FIELDS, mergeFields, nextReminder,
  type Card, type EntityName, type PullChanges, type PullResponse, type PushResponse, type ReviewLog, type SyncOp,
} from '@recall/shared';
import { z } from 'zod';
import { CardModel, ENTITY_MODELS, ReviewLogModel, SyncStateModel, type SettingsRecord, type StoredLog } from './models.js';
import { mutate, type Tx } from './store.js';

type Doc = { _id: string; userId: string; seq: number; clock: Record<string, number> } & Record<string, unknown>;
const patchSchemas = Object.fromEntries(Object.entries(ENTITY_FIELDS).map(([k, f]) => [k, z.object(f as z.ZodRawShape).partial().strict()])) as unknown as Record<EntityName, z.ZodType<Record<string, unknown>>>;

export function toLog({ _id, userId: _u, seq, ...rest }: StoredLog): ReviewLog & { seq: number } {
  const clean = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null));
  return { id: _id, seq, ...clean } as unknown as ReviewLog & { seq: number };
}

/** Fields that never leave the server. */
const PRIVATE: Partial<Record<EntityName, string[]>> = { material: ['key', 'mime', 'sha256'], settings: ['reminderAt'] };
export function toClient(entity: EntityName, doc: Doc): { id: string } & Record<string, unknown> {
  const { _id, userId: _u, ...rest } = doc;
  for (const f of PRIVATE[entity] ?? []) delete rest[f];
  return { id: _id, ...rest };
}

/** Rebuilds schedules for these cards from their logs. Must run inside `mutate`. */
async function rederive(userId: string, cards: Doc[], tx: Tx) {
  if (!cards.length) return;
  const logs = new Map<string, ReviewLog[]>();
  for (const l of await ReviewLogModel.find({ userId, cardId: { $in: cards.map((c) => c._id) } }).lean()) {
    const log = toLog(l as StoredLog);
    (logs.get(log.cardId) ?? logs.set(log.cardId, []).get(log.cardId)!).push(log);
  }
  for (const c of cards) {
    c.units = deriveUnits(c as unknown as Card, (logs.get(c._id) ?? []).sort(compareLogs));
    c.seq = await tx.seq();
  }
}

async function save(entity: EntityName, docs: Doc[]) {
  if (!docs.length) return;
  await ENTITY_MODELS[entity].bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id, userId: d.userId }, replacement: d as never, upsert: true } })), { ordered: false });
}

export async function applyOps(userId: string, ops: readonly SyncOp[], now = Date.now()): Promise<PushResponse> {
  const applied: string[] = [];
  const rejected: PushResponse['rejected'] = [];
  const no = (opId: string, code: string, message: string) => rejected.push({ opId, code, message });

  await mutate(userId, async (tx) => {
    const wanted = new Map<EntityName, Set<string>>();
    const want = (e: EntityName, id: string) => (wanted.get(e) ?? wanted.set(e, new Set()).get(e)!).add(id);
    for (const op of ops) if (op.type === 'patch') want(op.entity, op.id); else want('card', op.log.cardId);

    const docs = new Map<string, Doc>();
    const foreign = new Set<string>();
    await Promise.all([...wanted].map(async ([entity, ids]) => {
      for (const d of await ENTITY_MODELS[entity].find({ _id: { $in: [...ids] } }).lean() as unknown as Doc[]) {
        if (d.userId === userId) docs.set(`${entity}:${d._id}`, d); else foreign.add(`${entity}:${d._id}`);
      }
    }));

    const dirty = new Map<EntityName, Map<string, Doc>>();
    const touch = (e: EntityName, d: Doc) => (dirty.get(e) ?? dirty.set(e, new Map()).get(e)!).set(d._id, d);
    const reschedule = new Set<string>();
    const newLogs: { opId: string; log: ReviewLog }[] = [];
    const removedDecks = new Map<string, number>();

    for (const op of ops) {
      if (op.type === 'log') {
        if (op.log.reviewedAt > now + 86_400_000) { no(op.opId, 'invalid', 'This review is dated in the future.'); continue; }
        newLogs.push({ opId: op.opId, log: op.log });
        continue;
      }
      const key = `${op.entity}:${op.id}`;
      const parsed = patchSchemas[op.entity].safeParse(op.patch);
      if (!parsed.success) { no(op.opId, 'invalid', parsed.error.issues[0]?.message ?? 'This change is not valid.'); continue; }
      let doc = docs.get(key);
      if (foreign.has(key) || (op.entity === 'settings' && op.id !== userId)) { no(op.opId, 'not_found', 'This item does not exist.'); continue; }
      if (!doc) {
        if (!CLIENT_CREATABLE.includes(op.entity)) { no(op.opId, 'not_found', 'This item does not exist.'); continue; }
        doc = { _id: op.id, userId, seq: 0, clock: {}, ...ENTITY_DEFAULTS[op.entity as keyof typeof ENTITY_DEFAULTS](), ...(op.entity === 'card' ? { units: [] } : {}) };
      }
      const { next, changed } = mergeFields(doc, parsed.data, op.clock);
      docs.set(key, next);
      if (changed.length) {
        touch(op.entity, next);
        if (op.entity === 'card' && changed.some((f) => f === 'front' || f === 'type' || f === 'createdAt')) reschedule.add(op.id);
        if (op.entity === 'deck' && changed.includes('deletedAt') && next.deletedAt !== null) removedDecks.set(op.id, op.clock.deletedAt!);
      }
      applied.push(op.opId);
    }

    // Logs are a set keyed by ID: a repeated one is acknowledged and ignored.
    if (newLogs.length) {
      const known = new Map((await ReviewLogModel.find({ _id: { $in: newLogs.map((l) => l.log.id) } }, { userId: 1 }).lean()).map((l) => [String(l._id), l.userId]));
      const insert = new Map<string, StoredLog>();
      for (const { opId, log } of newLogs) {
        const owner = known.get(log.id);
        if (owner && owner !== userId || foreign.has(`card:${log.cardId}`)) { no(opId, 'not_found', 'This card does not exist.'); continue; }
        if (!owner && !insert.has(log.id)) {
          const { id, ...rest } = log;
          insert.set(id, { _id: id, userId, seq: await tx.seq(), ...rest } as StoredLog);
          reschedule.add(log.cardId);
        }
        applied.push(opId);
      }
      if (insert.size) await ReviewLogModel.insertMany([...insert.values()], { ordered: false });
    }

    for (const [deckId, at] of removedDecks) {
      for (const c of await CardModel.find({ userId, deckId, deletedAt: null }).lean() as unknown as Doc[]) {
        const current = docs.get(`card:${c._id}`) ?? c;
        if (current.deckId !== deckId) continue;
        const { next, changed } = mergeFields(current, { deletedAt: at }, { deletedAt: at });
        if (changed.length) { docs.set(`card:${c._id}`, next); touch('card', next); }
      }
    }

    const resched = [...reschedule].map((id) => docs.get(`card:${id}`)).filter((d): d is Doc => Boolean(d));
    await rederive(userId, resched, tx);
    for (const d of resched) touch('card', d);

    for (const [entity, map] of dirty) {
      for (const d of map.values()) {
        d.seq = await tx.seq();
        if (entity === 'settings') { const s = d as unknown as SettingsRecord; s.reminderAt = nextReminder(s.reminders, s.timezone, now)?.at ?? null; }
      }
      await save(entity, [...map.values()]);
    }
  });
  return { applied, rejected, serverTime: Date.now() };
}

export async function pullChanges(userId: string, cursor: number, limit = 1000): Promise<PullResponse> {
  const changes: PullChanges = { settings: [], course: [], deck: [], card: [], log: [], material: [], draft: [], artifact: [], quiz: [], attempt: [] };
  const committed = (await SyncStateModel.findById(userId).lean())?.committed ?? 0;
  if (committed <= cursor) return { changes, cursor: Math.min(cursor, committed), hasMore: false, serverTime: Date.now() };
  const range = { userId, seq: { $gt: cursor, $lte: committed } };
  const sets = await Promise.all([
    ReviewLogModel.find(range).sort({ seq: 1 }).limit(limit + 1).lean().then((l) => l.map((d) => ({ entity: 'log' as const, seq: d.seq, doc: toLog(d as StoredLog) }))),
    ...(Object.keys(ENTITY_MODELS) as EntityName[]).map((entity) => ENTITY_MODELS[entity].find(range).sort({ seq: 1 }).limit(limit + 1).lean().then((l) => (l as unknown as Doc[]).map((d) => ({ entity, seq: d.seq, doc: toClient(entity, d) })))),
  ]);
  const all = sets.flat().sort((a, b) => a.seq - b.seq);
  const page = all.slice(0, limit);
  for (const { entity, doc } of page) (changes[entity] as unknown[]).push(doc);
  const hasMore = all.length > page.length;
  return { changes, cursor: hasMore ? page.at(-1)!.seq : committed, hasMore, serverTime: Date.now() };
}

/** Server-side change to a synced document, such as a material finishing its extraction. */
export async function serverPatch(entity: EntityName, userId: string, id: string, set: Record<string, unknown>): Promise<boolean> {
  return mutate(userId, async (tx) => (await ENTITY_MODELS[entity].updateOne({ _id: id, userId }, { $set: { ...set, seq: await tx.seq() } })).matchedCount > 0);
}
export async function serverInsert(entity: EntityName, userId: string, docs: Record<string, unknown>[]) {
  if (!docs.length) return;
  await mutate(userId, async (tx) => {
    const full: Doc[] = [];
    for (const d of docs) full.push({ clock: {}, ...d, userId, seq: await tx.seq() } as unknown as Doc);
    await save(entity, full);
  });
}
