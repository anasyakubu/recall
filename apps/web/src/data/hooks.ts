import { annotateLogs, buildQueue, DEFAULT_SETTINGS, studyDay, studyDayStart, type Artifact, type Attempt, type Card, type Course, type Deck, type Material, type Queue, type Quiz, type Settings } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
export { useOnline } from '../lib/online';
import { now } from './clock';
import { db } from './db';

/** The current time, moving once a minute, so that newly due cards appear on their own. */
export function useNow(every = 60_000): number {
  const [t, set] = useState(now);
  useEffect(() => { const i = setInterval(() => set(now()), every); return () => clearInterval(i); }, [every]);
  return t;
}
export const readSettings = async (): Promise<Settings> => ({ ...DEFAULT_SETTINGS, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(await db().settings.get(db().userId)) });
export const useSettings = () => useLiveQuery(readSettings, []);
const alive = <T extends { deletedAt: number | null }>(x: T) => x.deletedAt === null;
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export const useCourses = () => useLiveQuery(async () => (await db().course.toArray()).filter(alive).sort((a: Course, b: Course) => byName.compare(a.name, b.name)), []);
export const useDecks = () => useLiveQuery(async () => (await db().deck.toArray()).filter(alive).sort((a: Deck, b: Deck) => byName.compare(a.title, b.title)), []);
export const useMaterials = () => useLiveQuery(async () => (await db().material.toArray()).filter(alive).sort((a, b) => b.createdAt - a.createdAt), []);
/** `null` means it is not here, `undefined` that it is still loading. */
interface Docs { deck: Deck; card: Card; material: Material; quiz: Quiz; attempt: Attempt; artifact: Artifact }
export const useDoc = <K extends keyof Docs>(table: K, id: string | undefined) => useLiveQuery(async () => { if (!id) return null; const d = await db().table<Docs[K], string>(table).get(id); return d && d.deletedAt === null ? d : null; }, [table, id]);
export const useDeckCards = (deckId: string | undefined) => useLiveQuery(async () => (deckId ? (await db().card.where('deckId').equals(deckId).toArray()).filter(alive).sort((a, b) => b.createdAt - a.createdAt) : []), [deckId]);
export const useDrafts = () => useLiveQuery(async () => (await db().draft.where('status').equals('pending').toArray()).filter(alive).sort((a, b) => a.createdAt - b.createdAt || (a.source?.passage ?? 0) - (b.source?.passage ?? 0)), []);
export const useQuizzes = () => useLiveQuery(async () => (await db().quiz.toArray()).filter(alive).sort((a, b) => b.createdAt - a.createdAt), []);
export const useAttempts = () => useLiveQuery(async () => (await db().attempt.toArray()).filter(alive).sort((a, b) => b.startedAt - a.startedAt), []);
export const useArtifacts = (materialId: string) => useLiveQuery(async () => (await db().artifact.toArray()).filter((a) => a.deletedAt === null && a.materialIds.includes(materialId)).sort((a, b) => b.createdAt - a.createdAt), [materialId]);

/** Everything a study queue needs. Only cards touched today have their history read, since the queue looks no further. */
export async function loadStudy(at: number) {
  const d = db(), settings = await readSettings(), start = studyDayStart(studyDay(at, settings.timezone, settings.dayRollover), settings.timezone, settings.dayRollover);
  const [decks, cards, today] = await Promise.all([d.deck.toArray(), d.card.toArray(), d.log.where('reviewedAt').aboveOrEqual(start).toArray()]);
  const logs = await d.log.where('cardId').anyOf([...new Set(today.map((l) => l.cardId))]).toArray();
  const open = decks.filter((x) => x.deletedAt === null && x.archivedAt === null);
  return { settings, decks: open, deckIds: new Set(open.map((x) => x.id)), cards: cards.filter(alive), logs };
}
export type Study = Awaited<ReturnType<typeof loadStudy>>;
export const queueOf = (s: Study, at: number, onlyDeck?: string): Queue => buildQueue({ cards: s.cards, deckIds: s.deckIds, logs: s.logs, settings: s.settings, now: at, ...(onlyDeck ? { onlyDeck } : {}) });
export function useStudy() {
  const at = useNow();
  const s = useLiveQuery(() => loadStudy(now()), []);
  return s && { ...s, at, queue: queueOf(s, at) };
}
export function useHistory() {
  return useLiveQuery(async () => { const settings = await readSettings(); return { settings, logs: annotateLogs(await db().log.toArray(), settings) }; }, []);
}

/** A picture on a card: from this device when it is here, otherwise through a short-lived link. */
export function useImage(id: string | null): { url: string | null; missing: boolean } {
  const [state, set] = useState<{ id: string | null; url: string | null; missing: boolean }>({ id: null, url: null, missing: false });
  useEffect(() => {
    if (!id) return;
    let live = true, made: string | null = null;
    void (async () => {
      const row = await db().media.get(id);
      if (row) { made = URL.createObjectURL(row.blob); if (live) set({ id, url: made, missing: false }); else URL.revokeObjectURL(made); return; }
      const url = await api<{ url: string }>(`/media/${id}`).then((r) => r.url).catch(() => null);
      if (live) set({ id, url, missing: url === null });
    })();
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return state.id === id ? state : { url: null, missing: false };
}
export type { Card };
