import { plural, type GenerateRequest, type JobView } from '@recall/shared';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef } from 'react';
import { api } from '../lib/api';
import { toast } from '../ui/toast';
import { db } from './db';
import { useOnline } from './hooks';
import { queries } from './queries';
import { syncNow } from './sync';
import { isReading, useUploads } from './uploads';

const KEY = ['jobs'];
export const isRunning = (j: JobView) => j.status === 'queued' || j.status === 'running';
export const KIND = { cards: 'Flashcards', quiz: 'Quiz', summary: 'Summary', terms: 'Key terms' } as const;
export const kindName = (j: JobView) => KIND[j.kind as keyof typeof KIND] ?? 'Study material';

export const useJobs = () => useQuery({ queryKey: KEY, queryFn: () => api<{ jobs: JobView[] }>('/jobs').then((r) => r.jobs) }).data ?? [];
export async function startJob(body: GenerateRequest): Promise<JobView> {
  const { job } = await api<{ job: JobView }>('/generate', { body });
  queries.setQueryData<JobView[]>(KEY, (l) => [job, ...(l ?? [])]);
  void queries.invalidateQueries({ queryKey: ['usage'] });
  return job;
}
export async function retryJob(id: string) { const { job } = await api<{ job: JobView }>(`/jobs/${id}/retry`, { method: 'POST' }); queries.setQueryData<JobView[]>(KEY, (l) => [job, ...(l ?? []).filter((j) => j.id !== id)]); return job; }
export async function dismissJob(id: string) { queries.setQueryData<JobView[]>(KEY, (l) => (l ?? []).filter((j) => j.id !== id)); await api(`/jobs/${id}`, { method: 'DELETE' }).catch(() => undefined); }

/** Where a finished job leads. */
export function resultLink(j: JobView): string {
  if (j.kind === 'cards') return `/drafts?job=${j.id}`;
  if (j.kind === 'quiz' && j.result?.quizId) return `/quizzes/${j.result.quizId}`;
  return `/materials/${j.materialIds[0]}?tab=${j.kind === 'terms' ? 'terms' : 'summary'}`;
}
export function resultText(j: JobView): string {
  if (j.kind === 'cards') return `${plural(j.result?.draftCount ?? 0, 'card')} ready to check`;
  return `Your ${kindName(j).toLowerCase()} ${j.kind === 'terms' ? 'are' : 'is'} ready`;
}

/** Follows background work with growing pauses, and starts over quickly when something changes. Mounted once, in the app shell. */
export function useActivity(go: (to: string) => void) {
  const online = useOnline(), jobs = useJobs(), seen = useRef(new Map<string, string>());
  const sent = useUploads((s) => s.list.filter((u) => u.phase === 'done' && u.materialId).map((u) => u.materialId!).join());
  // A material can change on the server while a download runs, and is then left out of it. So a file that was just sent
  // counts as being read until this device has seen how it ended.
  const reading = useLiveQuery(async () => {
    const ids = sent ? sent.split(',') : [], [open, mine] = await Promise.all([db().material.filter((m) => m.deletedAt === null && isReading(m)).primaryKeys(), db().material.bulkGet(ids)]);
    return new Set([...open, ...ids.filter((_, i) => !mine[i] || (mine[i].deletedAt === null && mine[i].status === 'uploading'))]).size;
  }, [sent], 0);
  const active = jobs.filter(isRunning).length + reading;
  const marker = jobs.map((j) => `${j.id}${j.status}${j.progress.done}`).join();
  useEffect(() => {
    if (!active || !online) return;
    let wait = 1000, timer = 0, stopped = false;
    const tick = async () => {
      if (document.visibilityState === 'visible') await Promise.all([queries.invalidateQueries({ queryKey: KEY }), syncNow()]).catch(() => undefined);
      if (!stopped) { wait = Math.min(10_000, wait * 1.5); timer = window.setTimeout(() => { void tick(); }, wait); }
    };
    timer = window.setTimeout(() => { void tick(); }, wait);
    return () => { stopped = true; clearTimeout(timer); };
  }, [active, online, marker]);
  useEffect(() => {
    for (const j of jobs) {
      const before = seen.current.get(j.id); seen.current.set(j.id, j.status);
      if (!before || before === j.status || isRunning(j)) continue;
      void queries.invalidateQueries({ queryKey: ['usage'] });
      void syncNow().then(() => {
        if (j.status === 'failed') toast({ text: `${kindName(j)}: ${j.error?.message ?? 'something went wrong.'}`, tone: 'error' });
        else if (location.pathname + location.search !== resultLink(j)) toast({ text: resultText(j), to: resultLink(j).split('?')[0]!, action: { label: 'Open', run: () => go(resultLink(j)) } });
      });
    }
  }, [jobs, go]);
}
export { queries };
