import { plural, type Artifact, type JobView, type Material, type Passage, type SourceRef, type SummaryContent, type TermsContent } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { db } from '../../data/db';
import { useArtifacts, useDoc, useOnline } from '../../data/hooks';
import { isRunning, KIND, queries, startJob, useJobs } from '../../data/jobs';
import { usePassages } from '../../data/passages';
import { plain, remove } from '../../data/store';
import { syncNow, useSync } from '../../data/sync';
import { isReading, rereading } from '../../data/uploads';
import { api, isOffline, messageOf } from '../../lib/api';
import { cx } from '../../lib/cx';
import { Down, Edit, Open, Trash } from '../../ui/icons';
import { Area, Button, ButtonLink, Empty, Loading, Menu, Note, PageHead, Pulse, SearchField, Segments, TabPanel, Tabs } from '../../ui/kit';
import { Cite, Quoted } from '../../ui/source';
import { toast } from '../../ui/toast';
import { JobRow } from '../today';
import { AskPanel } from './ask';
import { MaterialMenu } from './library';
import { unitText } from './shared';

type Tab = 'source' | 'summary' | 'terms' | 'cards' | 'quizzes' | 'ask';

export default function Detail() {
  const { id = '' } = useParams(), m = useDoc('material', id), go = useNavigate(), ready = useSync((s) => s.ready);
  useTitle(m?.title ?? 'Material');
  if (m === undefined || (m === null && !ready)) return <Loading />;
  if (!m) return <div className="page"><Empty title="This material is not here" action={<ButtonLink to="/materials">Open materials</ButtonLink>}>It may have been deleted on another device.</Empty></div>;
  return (
    <div className="page">
      <PageHead title={m.title} back={{ to: '/materials', label: 'Materials' }} actions={<>{m.status === 'ready' && m.ocrReviewed && <MakeButton m={m} />}<OpenFile m={m} /></>} menu={<MaterialMenu m={m} onDeleted={() => { void go('/materials', { replace: true }); }} />}>
        {m.status === 'ready' && <p>{unitText(m)}{m.emptyPassages ? `, ${m.emptyPassages} without text` : ''}{m.ocrPassages ? `. ${m.ocrPassages === m.passageCount ? 'Text' : `Text on ${plural(m.ocrPassages, m.unitName)}`} was recognized from pictures.` : ''}</p>}
      </PageHead>
      {m.status === 'failed' ? <Failed m={m} /> : m.status !== 'ready' ? <ReadingNow m={m} /> : !m.ocrReviewed ? <CheckText m={m} /> : <Workspace m={m} />}
    </div>
  );
}
function MakeButton({ m }: { m: Material }) { const online = useOnline(); return online ? <ButtonLink to={`/generate?materials=${m.id}`}>Make study items</ButtonLink> : <Button disabled title="Needs a connection">Make study items</Button>; }
function OpenFile({ m }: { m: Material }) {
  const online = useOnline();
  if (!m.fileName) return null;
  // The tab opens at once and gets its address later, or browsers would block it as a pop-up.
  return <Button variant="line" icon={Open} disabled={!online} onClick={() => { const w = window.open('', '_blank'); void api<{ url: string }>(`/materials/${m.id}/original`).then(({ url }) => { if (w) { w.opener = null; w.location.href = url; } else location.assign(url); }).catch((e: unknown) => { w?.close(); toast({ text: messageOf(e), tone: 'error' }); }); }}>Open file</Button>;
}
function ReadingNow({ m }: { m: Material }) {
  return <div className="rounded-block bg-lilac p-6 text-block md:p-10" role="status"><p className="t-h2">{m.status === 'uploading' ? 'Uploading' : m.progress && m.progress.total > 1 ? `Reading ${m.unitName} ${Math.min(m.progress.done + 1, m.progress.total)} of ${m.progress.total}` : 'Reading your file'}</p><p className="mt-2 max-w-prose">Recall reads a file once and keeps the text. You can leave this page.</p>{m.progress && m.progress.total > 1 ? <Segments value={m.progress.done} max={m.progress.total} label="Pages read" on="bg-block" off="bg-block/20" className="mt-6 max-w-md" /> : <Pulse className="mt-6 !h-5" />}</div>;
}
function Failed({ m }: { m: Material }) {
  const online = useOnline(), [busy, setBusy] = useState(false), e = m.error ?? { code: '', message: 'This file could not be read.', retryable: true }, confirm = e.code === 'confirm_pages';
  const retry = async (confirmPages: boolean) => { setBusy(true); try { await api(`/materials/${m.id}/retry`, { body: { confirmPages } }); await rereading(m.id); await syncNow(); } catch (err) { toast({ text: messageOf(err), tone: 'error' }); } finally { setBusy(false); } };
  return (
    <div className={cx('rounded-block p-6 md:p-10', confirm ? 'bg-sand text-block' : 'bg-danger-soft')} role="alert">
      <h2 className="t-h2">{confirm ? 'Read these pages?' : 'Recall could not read this file'}</h2><p className="mt-2 max-w-prose">{e.message}</p>
      <div className="mt-6 flex flex-wrap gap-2">{confirm ? <Button variant="block" busy={busy} disabled={!online} onClick={() => { void retry(true); }}>Read these pages</Button> : e.retryable ? <Button busy={busy} disabled={!online} onClick={() => { void retry(false); }}>Try again</Button> : <ButtonLink to="/materials/add">Add a different file</ButtonLink>}{!confirm && e.retryable && <ButtonLink variant="line" to="/materials/add">Add a different file</ButtonLink>}</div>
    </div>
  );
}

/** Recognized text is checked once, before anything is made from it. */
function CheckText({ m }: { m: Material }) {
  const q = usePassages(m.id), [busy, setBusy] = useState(false), online = useOnline();
  if (q.isLoading) return <Loading label="Opening the text" />;
  if (!q.data) return <Note tone="error" action={<Button size="sm" onClick={() => { void q.refetch(); }}>Try again</Button>}>{messageOf(q.error)}</Note>;
  const ocr = q.data.filter((p) => p.source === 'ocr');
  return (
    <div>
      <div className="sticky top-20 z-10 mb-6 flex flex-wrap items-center gap-4 rounded-card bg-sand p-4 text-block md:px-6"><div className="min-w-0 flex-1 basis-64"><h2 className="t-h3">Is this what your {m.unitName === 'photo' ? 'photo says' : 'pages say'}?</h2><p className="text-sm">Recall recognized this text from pictures. Fix anything that is wrong, because cards are made from it.</p></div>
        <Button variant="block" busy={busy} disabled={!online} onClick={async () => { setBusy(true); try { await api(`/materials/${m.id}/reviewed`, { method: 'POST' }); await db().material.update(m.id, { ocrReviewed: true }); await syncNow(); } catch (e) { toast({ text: messageOf(e), tone: 'error' }); } finally { setBusy(false); } }}>The text is right</Button></div>
      <div className="max-w-3xl space-y-6">{ocr.map((p) => <PassageEditor key={p.index} m={m} p={p} always />)}</div>
    </div>
  );
}
function PassageEditor({ m, p, always, onDone }: { m: Material; p: Passage; always?: boolean; onDone?: () => void }) {
  const [text, setText] = useState(p.text), [state, setState] = useState<'idle' | 'busy' | 'saved'>('idle'), [error, setError] = useState(''), online = useOnline();
  const store = async () => {
    setState('busy'); setError('');
    try { await api(`/materials/${m.id}/passages/${p.index}`, { method: 'PATCH', body: { text } }); await db().passage.update([m.id, p.index], { text, edited: true }); queries.setQueryData<Passage[]>(['passages', m.id], (l) => l?.map((x) => (x.index === p.index ? { ...x, text, edited: true } : x))); setState('saved'); onDone?.(); }
    catch (e) { setError(messageOf(e)); setState('idle'); }
  };
  return <div><Area label={p.label} value={text} error={error || undefined} onChange={(e) => { setText(e.target.value); setState('idle'); }} /><div className="mt-2 flex items-center gap-3">{(text !== p.text || !always) && <Button size="sm" busy={state === 'busy'} disabled={!online || text === p.text} onClick={() => { void store(); }}>Save text</Button>}{!always && <Button size="sm" variant="line" onClick={onDone}>Cancel</Button>}{state === 'saved' && text === p.text && <span role="status" className="text-sm font-medium text-ok">Saved</span>}</div></div>;
}

function Workspace({ m }: { m: Material }) {
  const [params, setParams] = useSearchParams(), artifacts = useArtifacts(m.id), jobs = useJobs(), drafts = useLiveQuery(() => db().draft.where('status').equals('pending').filter((d) => d.deletedAt === null && d.materialIds.includes(m.id)).count(), [m.id], 0);
  const cards = useLiveQuery(() => db().card.filter((c) => c.deletedAt === null && c.source?.materialId === m.id).toArray(), [m.id]), quizzes = useLiveQuery(() => db().quiz.filter((q) => q.deletedAt === null && q.materialIds.includes(m.id)).reverse().sortBy('createdAt'), [m.id]);
  const wide = useWide(), p = params.get('p'), quote = params.get('quote') ?? undefined;
  const raw = (params.get('tab') as Tab | null) ?? (p !== null ? 'source' : wide ? 'summary' : 'source'), tab: Tab = wide && raw === 'source' ? 'summary' : raw;
  if (!artifacts || !cards || !quizzes) return <Loading />;
  const mine = (k: string) => artifacts.filter((a) => a.kind === k), of = (k: string) => jobs.filter((j) => j.kind === k && j.materialIds.includes(m.id) && (isRunning(j) || j.status === 'failed'));
  const open = (s: SourceRef) => {
    if (s.materialId !== m.id) { location.assign(`/materials/${s.materialId}?p=${s.passage}&quote=${encodeURIComponent(s.quote)}`); return; }
    setParams({ tab: wide ? tab : 'source', p: String(s.passage), quote: s.quote }, { replace: !wide ? false : true, preventScrollReset: true });
  };
  const source = <SourceText m={m} focus={p === null ? null : Number(p)} quote={quote} onFocus={(i) => setParams({ tab: raw, p: String(i) }, { replace: true, preventScrollReset: true })} />;
  const panel: Record<Tab, ReactNode> = {
    source,
    summary: <Made m={m} kind="summary" jobs={of('summary')} items={mine('summary')} empty="The main points, section by section, each with the page it came from.">{(a) => <SummaryView a={a} onOpen={open} />}</Made>,
    terms: <Made m={m} kind="terms" jobs={of('terms')} items={mine('terms')} empty="The words you need to know, defined the way your material defines them.">{(a) => <TermsView a={a} onOpen={open} />}</Made>,
    cards: <div className="space-y-5"><Jobs jobs={of('cards')} />{drafts > 0 && <Note tone="info" action={<ButtonLink size="sm" to="/drafts">Check cards</ButtonLink>}>{plural(drafts, 'suggested card')} from this material {drafts === 1 ? 'is' : 'are'} waiting for you.</Note>}
      {cards.length ? <><ul className="divide-y divide-line border-y border-line">{cards.map((c) => <li key={c.id} className="flex items-start gap-3 py-3"><Link to={`/decks/${c.deckId}/cards/${c.id}`} className="min-w-0 flex-1 font-medium hover:underline">{plain(c.front)}</Link>{c.source && <Cite label={c.source.label} onClick={() => open(c.source!)} className="max-w-32 shrink-0" />}</li>)}</ul><MakeMore m={m} kind="cards" label="Make more cards" /></> : !drafts && !of('cards').length && <Empty title="No cards yet" action={<MakeMore m={m} kind="cards" label="Make cards" primary />}>Recall suggests cards from every part of the file. You decide which to keep.</Empty>}</div>,
    quizzes: <div className="space-y-5"><Jobs jobs={of('quiz')} />{quizzes.length ? <><ul className="divide-y divide-line border-y border-line">{quizzes.map((q) => <li key={q.id}><Link to={`/quizzes/${q.id}`} className="flex min-h-14 items-center justify-between gap-4 py-3 font-medium hover:underline"><span className="min-w-0 truncate">{q.title}</span><span className="shrink-0 text-sm text-ink-2">{plural(q.questions.length, 'question')}</span></Link></li>)}</ul><MakeMore m={m} kind="quiz" label="Make another quiz" /></> : !of('quiz').length && <Empty title="No quizzes yet" action={<MakeMore m={m} kind="quiz" label="Make a quiz" primary />}>Check what you know before you spend time on it. Missed questions can become cards.</Empty>}</div>,
    ask: <AskPanel materialId={m.id} history={mine('ask')} onOpen={open} topics={m.topics.map((t) => t.title)} />,
  };
  const tabs = [...(wide ? [] : [{ value: 'source' as const, label: 'Source' }]), { value: 'summary' as const, label: 'Summary' }, { value: 'terms' as const, label: 'Key terms' }, { value: 'cards' as const, label: 'Cards', count: cards.length }, { value: 'quizzes' as const, label: 'Quizzes', count: quizzes.length }, { value: 'ask' as const, label: 'Ask' }];
  return (
    <div className={cx(wide && 'grid grid-cols-2 items-start gap-10')}>
      {wide && <section aria-label="Source text" className="sticky top-20 h-[calc(100dvh-6.5rem)]">{source}</section>}
      <div className="min-w-0"><Tabs label="Study items" tabs={tabs} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true, preventScrollReset: true })} className="mb-6 max-md:-mx-4 max-md:px-4" /><TabPanel id={tab}>{panel[tab]}</TabPanel></div>
    </div>
  );
}
function useWide() {
  const [w, set] = useState(() => matchMedia('(min-width: 64rem)').matches);
  useEffect(() => { const q = matchMedia('(min-width: 64rem)'), f = () => set(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return w;
}
const Jobs = ({ jobs }: { jobs: JobView[] }) => (jobs.length ? <ul className="divide-y divide-line border-y border-line">{jobs.map((j) => <JobRow key={j.id} job={j} />)}</ul> : null);
function MakeMore({ m, kind, label, primary }: { m: Material; kind: string; label: string; primary?: boolean }) { const online = useOnline(); return online ? <ButtonLink to={`/generate?materials=${m.id}&kind=${kind}`} variant={primary ? 'ink' : 'line'}>{label}</ButtonLink> : <span className="flex flex-wrap items-center gap-3"><Button disabled>{label}</Button><span className="text-sm text-ink-2">Needs a connection</span></span>; }

function Made({ m, kind, jobs, items, empty, children }: { m: Material; kind: 'summary' | 'terms'; jobs: JobView[]; items: Artifact[]; empty: string; children: (a: Artifact) => ReactNode }) {
  const online = useOnline(), [busy, setBusy] = useState(false), name = KIND[kind].toLowerCase();
  const make = async () => { setBusy(true); try { await startJob({ kind, materials: [{ materialId: m.id }] }); } catch (e) { toast({ text: messageOf(e), tone: 'error' }); } finally { setBusy(false); } };
  return (
    <div className="space-y-6">
      <Jobs jobs={jobs} />
      {items.map((a) => <article key={a.id} data-testid="artifact"><div className="mb-3 flex items-center justify-between gap-3"><h2 className="t-h2 min-w-0">{a.title}</h2><Menu label={`Options for ${a.title}`} items={[{ label: 'Delete', icon: Trash, danger: true, run: () => { void remove('artifact', [a.id]); } }]} /></div>{children(a)}{a.skipped.length > 0 && <Note className="mt-5">Recall could not cover {a.skipped.map((s) => s.label).join(', ')}: {a.skipped[0]!.reason}</Note>}</article>)}
      {!items.length && !jobs.some(isRunning) && <Empty title={`No ${name} yet`} action={<><Button busy={busy} disabled={!online} onClick={() => { void make(); }}>Make {kind === 'terms' ? name : `a ${name}`}</Button><ButtonLink variant="line" to={`/generate?materials=${m.id}&kind=${kind}`}>Choose pages first</ButtonLink></>}>{empty}{!online && ' Making one needs a connection.'}</Empty>}
      {items.length > 0 && <MakeMore m={m} kind={kind} label={kind === 'terms' ? 'Find more terms' : 'Make another summary'} />}
    </div>
  );
}
function SummaryView({ a, onOpen }: { a: Artifact; onOpen: (s: SourceRef) => void }) {
  return <div className="space-y-7">{(a.content as SummaryContent).sections.map((s, i) => <section key={i}><h3 className="t-h3 mb-2">{s.heading}</h3><ul className="space-y-3">{s.points.map((p, j) => <li key={j} className="border-l-3 border-line pl-4">{p.text}{p.source && <> <Cite label={p.source.label} onClick={() => onOpen(p.source!)} /></>}</li>)}</ul></section>)}</div>;
}
function TermsView({ a, onOpen }: { a: Artifact; onOpen: (s: SourceRef) => void }) {
  const [q, setQ] = useState(''), all = (a.content as TermsContent).terms, shown = all.filter((t) => `${t.term} ${t.definition}`.toLowerCase().includes(q.toLowerCase()));
  return <>{all.length > 8 && <SearchField label="Search terms" value={q} onChange={setQ} className="mb-4" />}<dl className="divide-y divide-line border-y border-line">{shown.map((t) => <div key={t.term} className="py-4"><dt className="t-h3">{t.term}</dt><dd className="mt-1">{t.definition}{t.source && <> <Cite label={t.source.label} onClick={() => onOpen(t.source!)} /></>}</dd></div>)}</dl>{!shown.length && <p className="py-4 text-ink-2">No term matches “{q}”.</p>}</>;
}

function SourceText({ m, focus, quote, onFocus }: { m: Material; focus: number | null; quote: string | undefined; onFocus: (i: number) => void }) {
  const q = usePassages(m.id), box = useRef<HTMLDivElement>(null), [editing, setEditing] = useState<number | null>(null), online = useOnline();
  useEffect(() => {
    if (focus === null || !q.data) return;
    const el = box.current?.querySelector<HTMLElement>(`[data-passage="${focus}"]`), to = el?.querySelector<HTMLElement>('mark') ?? el; if (!el || !to) return;
    to.scrollIntoView({ block: to === el ? 'start' : 'center' }); el.focus({ preventScroll: true });
  }, [focus, quote, q.data]);
  if (q.isLoading) return <Loading label="Opening the text" />;
  if (!q.data) return isOffline(q.error) ? <Empty title="Not saved on this device">Open a material once while online and its text stays here for later.</Empty> : <Note tone="error" action={<Button size="sm" onClick={() => { void q.refetch(); }}>Try again</Button>}>{messageOf(q.error)}</Note>;
  return (
    <div ref={box} className="flex h-full flex-col overflow-hidden lg:rounded-block lg:bg-sunken">
      {q.data.length > 1 && <div className="flex items-center gap-3 py-2 lg:px-6 lg:pt-4"><label className="text-sm font-semibold" htmlFor="jump">Go to</label><span className="relative min-w-0 flex-1"><select id="jump" value={focus ?? 0} onChange={(e) => onFocus(Number(e.target.value))} className="field h-10 appearance-none truncate py-1 pr-9">{q.data.map((p) => <option key={p.index} value={p.index}>{p.label}{p.heading && !p.label.includes(p.heading) ? `: ${p.heading}` : ''}</option>)}</select><Down size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2" /></span></div>}
      <div className="min-h-0 flex-1 space-y-1 lg:overflow-y-auto lg:px-3 lg:pb-6" tabIndex={0} role="group" aria-label="Pages">
        {q.data.map((p) => (
          <article key={p.index} data-passage={p.index} tabIndex={-1} aria-label={p.label} className={cx('scroll-mt-20 rounded-card py-4 transition-colors duration-200 lg:px-3', focus === p.index && 'bg-cobalt-soft max-lg:-mx-4 max-lg:px-4')}>
            <header className="mb-1.5 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-ink-2">{p.label}{p.edited && ' (edited)'}</h2>{p.source === 'ocr' && editing !== p.index && <Button size="sm" variant="bare" icon={Edit} disabled={!online} onClick={() => setEditing(p.index)}>Correct</Button>}</header>
            {editing === p.index ? <PassageEditor m={m} p={p} onDone={() => setEditing(null)} /> : p.text.trim() ? <div className="whitespace-pre-wrap"><Quoted text={p.text} quote={focus === p.index ? quote : undefined} /></div> : <p className="text-ink-3">No text on this {m.unitName}.</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
