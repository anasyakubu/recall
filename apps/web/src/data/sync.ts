import { deriveUnits, MAX_PUSH_OPS, mergeServerDoc, type Card, type Clock, type PullResponse, type PushResponse, type UploadTarget } from '@recall/shared';
import { create } from 'zustand';
import { api, ApiError, isOffline, messageOf } from '../lib/api';
import { useSession } from '../lib/session';
import { toast } from '../ui/toast';
import { noteServerTime } from './clock';
import { db, getMeta, hasDb, setMeta, type OutboxRow, type RecallDb } from './db';

/** `ready` is false until this device has finished its first download. */
interface SyncState { phase: 'idle' | 'syncing' | 'offline' | 'failed'; error: string; ready: boolean; lastSyncedAt: number | null }
export const useSync = create<SyncState>(() => ({ phase: 'idle', error: '', ready: false, lastSyncedAt: null }));

const MAX_BYTES = 1_000_000;
const ENTITIES = ['settings', 'course', 'deck', 'card', 'material', 'draft', 'artifact', 'quiz', 'attempt'] as const;

async function push(d: RecallDb) {
  for (;;) {
    const rows: OutboxRow[] = []; let bytes = 0;
    for (const row of await d.outbox.orderBy('n').limit(MAX_PUSH_OPS).toArray()) { bytes += JSON.stringify(row.op).length; if (rows.length && bytes > MAX_BYTES) break; rows.push(row); }
    if (!rows.length) return;
    const r = await api<PushResponse>('/sync/push', { body: { ops: rows.map((x) => x.op) } });
    noteServerTime(r.serverTime);
    // Only the exact operation that was sent is confirmed. One changed in the meantime has a new ID and stays queued.
    await d.outbox.where('opId').anyOf([...r.applied, ...r.rejected.map((x) => x.opId)]).delete();
    if (r.rejected.length) {
      // The server has the last word. Drop the local version and read everything again.
      const bad = new Set(r.rejected.map((x) => x.opId));
      for (const row of rows) if (bad.has(row.opId)) { if (row.op.type === 'log') await d.log.delete(row.op.log.id); else if (row.op.entity !== 'settings') await d.table(row.op.entity).delete(row.op.id); }
      await setMeta('cursor', 0);
      toast({ text: `${r.rejected.length === 1 ? 'One change' : `${r.rejected.length} changes`} could not be saved. ${r.rejected[0]!.message}`, tone: 'error' });
    }
    if (!r.applied.length && !r.rejected.length) return;
  }
}

export async function applyPull(d: RecallDb, r: PullResponse) {
  await d.transaction('rw', [...ENTITIES.map((e) => d[e]), d.log, d.meta, d.outbox], async () => {
    const cardIds = new Set<string>();
    if (r.changes.log.length) { await d.log.bulkPut(r.changes.log); for (const l of r.changes.log) cardIds.add(l.cardId); }
    for (const e of ENTITIES) {
      const docs = r.changes[e] as unknown as { id: string; clock: Clock }[];
      if (!docs.length) continue;
      const table = d.table<{ id: string; clock: Clock }, string>(e), local = await table.bulkGet(docs.map((x) => x.id));
      await table.bulkPut(docs.map((x, i) => mergeServerDoc(local[i], x)));
      if (e === 'card') for (const x of docs) cardIds.add(x.id);
    }
    if (cardIds.size) {
      // Schedules come from the reviews on this device, sent or not, never from a copied number.
      const ids = [...cardIds], cards = (await d.card.bulkGet(ids)).filter((c): c is Card => c !== undefined);
      const logs = new Map<string, PullResponse['changes']['log']>();
      for (const l of await d.log.where('cardId').anyOf(ids).toArray()) (logs.get(l.cardId) ?? logs.set(l.cardId, []).get(l.cardId)!).push(l);
      await d.card.bulkPut(cards.map((c) => ({ ...c, units: deriveUnits(c, logs.get(c.id) ?? []) })));
    }
    await d.meta.put({ k: 'cursor', v: r.cursor });
  });
}
async function pull(d: RecallDb) {
  for (;;) {
    const r = await api<PullResponse>(`/sync/pull?cursor=${await getMeta('cursor', 0)}`);
    noteServerTime(r.serverTime);
    await applyPull(d, r);
    if (!r.hasMore) return;
  }
}

/** Card images travel beside the outbox: new ones go up, and decks kept offline bring theirs down. */
export async function postFile(upload: UploadTarget, body: Blob, name: string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(upload.fields)) form.append(k, v);
  form.append('file', body, name);
  const r = await fetch(upload.url, { method: 'POST', body: form }).catch(() => { throw new ApiError('offline', 'The upload was interrupted.'); });
  if (!r.ok) throw new ApiError('upload', 'The file could not be uploaded.', r.status);
}
async function media(d: RecallDb) {
  for (const m of await d.media.where('uploaded').equals(0).toArray()) {
    const r = await api<{ ready: boolean; upload?: UploadTarget }>('/media', { body: { id: m.id, mime: m.blob.type, size: m.size } });
    if (r.upload) { await postFile(r.upload, m.blob, 'image'); await api(`/media/${m.id}/complete`, { method: 'POST' }); }
    await d.media.update(m.id, { uploaded: 1 });
  }
  const keep = await getMeta<string[]>('offlineDecks', []);
  if (!keep.length) return;
  const want = new Set((await d.card.where('deckId').anyOf(keep).filter((c) => c.deletedAt === null).toArray()).flatMap((c) => [c.frontImageId, c.backImageId]).filter((x): x is string => x !== null));
  for (const have of await d.media.toCollection().primaryKeys()) want.delete(have);
  for (const id of want) {
    const { url } = await api<{ url: string }>(`/media/${id}`);
    const blob = await fetch(url).then((x) => (x.ok ? x.blob() : null)).catch(() => null);
    if (blob) await d.media.put({ id, blob, size: blob.size, uploaded: 1 });
  }
}

async function cycle() {
  const d = db();
  await push(d); await pull(d);
  useSync.setState({ ready: true, lastSyncedAt: Date.now() });
  await setMeta('syncedAt', Date.now());
  await media(d).catch((e: unknown) => { if (!isOffline(e)) console.warn('Images will be tried again later'); });
}

let running: Promise<void> | null = null, again = false, failures = 0, timer = 0;
/** One pass at a time across all tabs. A call during a pass runs one more after it. */
export function syncNow(): Promise<void> {
  const s = useSession.getState();
  if (!hasDb() || !s.user || s.ended) return Promise.resolve();
  if (running) { again = true; return running; }
  clearTimeout(timer);
  running = (async () => {
    do {
      again = false;
      useSync.setState({ phase: 'syncing' });
      try {
        await (navigator.locks ? navigator.locks.request(`recall-sync-${s.user!.id}`, cycle) : cycle());
        failures = 0;
        useSync.setState({ phase: 'idle', error: '' });
      } catch (e) {
        if (useSession.getState().ended || !hasDb()) { useSync.setState({ phase: 'idle' }); return; }
        useSync.setState(isOffline(e) ? { phase: 'offline', error: '' } : { phase: 'failed', error: messageOf(e) });
        timer = window.setTimeout(() => { void syncNow(); }, Math.min(300_000, 4000 * 2 ** failures++) * (0.8 + Math.random() * 0.4));
        return;
      }
    } while (again);
  })().finally(() => { running = null; });
  return running;
}
let soon = 0;
export function syncSoon(delay = 900) { clearTimeout(soon); soon = window.setTimeout(() => { void syncNow(); }, delay); }

/** Starts syncing for the open database. Returns a function that stops it. */
export function startSync(): () => void {
  void getMeta<number | null>('syncedAt', null).then((t) => { if (t) useSync.setState({ ready: true, lastSyncedAt: t }); });
  const go = () => { void syncNow(); };
  const visible = () => { if (document.visibilityState === 'visible') go(); };
  const off = () => useSync.setState({ phase: 'offline' });
  const every = window.setInterval(visible, 60_000);
  window.addEventListener('online', go); window.addEventListener('offline', off); window.addEventListener('focus', go); document.addEventListener('visibilitychange', visible);
  go();
  return () => { clearInterval(every); clearTimeout(timer); clearTimeout(soon); window.removeEventListener('online', go); window.removeEventListener('offline', off); window.removeEventListener('focus', go); document.removeEventListener('visibilitychange', visible); useSync.setState({ phase: 'idle', error: '', ready: false, lastSyncedAt: null }); };
}
