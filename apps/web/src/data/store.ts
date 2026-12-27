import {
  applyRating, clozeToPlain, deriveUnits, ENTITY_DEFAULTS, mergeFields, type Card, type Clock, type EntityName, type RatingLog, type RatingValue, type ReviewLog, type SettingsDoc, type SyncOp, type Unit,
} from '@recall/shared';
import { now } from './clock';
import { db } from './db';
import { syncSoon } from './sync';

export const newId = () => crypto.randomUUID();
export const deviceId = (() => { try { let id = localStorage.getItem('recall:device'); if (!id) { id = newId(); localStorage.setItem('recall:device', id); } return id; } catch { return newId(); } })();

type Doc = { id: string; clock: Clock } & Record<string, unknown>;
export interface Change { entity: EntityName; id: string; patch: Record<string, unknown> }
const CREATABLE = ENTITY_DEFAULTS as unknown as Record<string, (() => Record<string, unknown>) | undefined>;

async function queue(op: SyncOp, key: string) {
  const d = db();
  if (op.type === 'patch') {
    // Fold into an unsent change to the same item. A new operation ID means that a copy already on its way cannot confirm this one.
    const last = await d.outbox.where('key').equals(key).last();
    if (last?.op.type === 'patch') { await d.outbox.put({ ...last, opId: op.opId, op: { ...op, patch: { ...last.op.patch, ...op.patch }, clock: { ...last.op.clock, ...op.clock } } }); return; }
  }
  await d.outbox.add({ opId: op.opId, key, op });
}

/** The only way local content changes: into IndexedDB first, then into the outbox, in one transaction. */
export async function change(changes: Change[]): Promise<void> {
  if (!changes.length) return;
  const d = db(), at = now();
  await d.transaction('rw', [d.outbox, d.log, ...[...new Set(changes.map((c) => c.entity))].map((e) => d[e]), d.card], async () => {
    for (const { entity, id, patch } of changes) {
      const table = d.table<Doc, string>(entity);
      const found = await table.get(id);
      if (!found && !CREATABLE[entity]) continue;
      const doc: Doc = found ?? { id, clock: {}, ...CREATABLE[entity]!(), ...(entity === 'card' ? { units: [] } : {}) };
      const clock = Object.fromEntries(Object.keys(patch).map((f) => [f, Math.max(at, (doc.clock[f] ?? 0) + 1)]));
      const { next, changed } = mergeFields(doc, patch, clock);
      if (entity === 'card' && (!found || changed.some((f) => f === 'front' || f === 'type'))) next.units = deriveUnits(next as unknown as Card, found ? await d.log.where('cardId').equals(id).toArray() : []);
      await table.put(next);
      await queue({ type: 'patch', opId: newId(), entity, id, patch, clock }, `${entity}:${id}`);
      if (entity === 'deck' && patch.deletedAt) {
        // The server does the same with the same time, so both sides agree.
        await d.card.where('deckId').equals(id).modify((c: Card) => { const m = mergeFields(c, { deletedAt: clock.deletedAt }, { deletedAt: clock.deletedAt! }); Object.assign(c, m.next); });
      }
    }
  });
  syncSoon();
}
export const save = (entity: EntityName, id: string, patch: Record<string, unknown>) => change([{ entity, id, patch }]);
export const saveSettings = (patch: Partial<Omit<SettingsDoc, 'id' | 'clock' | 'seq'>>) => save('settings', db().userId, patch);

export async function create(entity: 'course' | 'deck' | 'card' | 'attempt', patch: Record<string, unknown>, id = newId()): Promise<string> { await save(entity, id, entity === 'attempt' ? patch : { createdAt: now(), ...patch }); return id; }
export const remove = (entity: EntityName, ids: string[]) => { const deletedAt = now(); return change(ids.map((id) => ({ entity, id, patch: { deletedAt } }))); };
export const restore = (entity: EntityName, ids: string[]) => change(ids.map((id) => ({ entity, id, patch: { deletedAt: null } })));

async function addLog(log: ReviewLog, units: (c: Card) => Promise<Unit[]>) {
  const d = db();
  await d.transaction('rw', d.log, d.card, d.outbox, async () => {
    await d.log.add(log);
    const card = await d.card.get(log.cardId);
    if (card) await d.card.update(card.id, { units: await units(card) });
    await queue({ type: 'log', opId: newId(), log }, `log:${log.id}`);
  });
  syncSoon();
}
export function makeRating(card: Card, unit: Unit, rating: RatingValue, durationMs: number, retention: number): { log: RatingLog; unit: Unit } {
  const reviewedAt = Math.max(now(), unit.lastReview ?? 0);
  const log: RatingLog = { kind: 'rating', id: newId(), cardId: card.id, ord: unit.ord, reviewedAt, deviceId, rating, durationMs: Math.min(Math.round(durationMs), 3_600_000), retention };
  return { log, unit: applyRating(unit, rating, reviewedAt, retention) };
}
const replay = async (c: Card) => deriveUnits(c, await db().log.where('cardId').equals(c.id).toArray());
export const saveRating = (log: RatingLog) => addLog(log, replay);
export const undoRating = (log: RatingLog) => addLog({ kind: 'undo', id: newId(), cardId: log.cardId, ord: log.ord, reviewedAt: Math.max(now(), log.reviewedAt), deviceId, targetId: log.id }, replay);

/** A one-line version of card text for lists. */
export const plain = (s: string) => clozeToPlain(s).replace(/```[\s\S]*?```/g, (m) => m.replace(/```\w*/g, '')).replace(/[*_`#>]|\$\$?/g, '').replace(/\s+/g, ' ').trim();
