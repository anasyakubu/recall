import { clozeNumbers, isDuplicate, plural, type CardType, type Draft } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTitle } from '../app/root';
import { now } from '../data/clock';
import { db } from '../data/db';
import { useDecks, useDrafts, useMaterials } from '../data/hooks';
import { useJobs } from '../data/jobs';
import { change, plain, save, type Change } from '../data/store';
import { cx } from '../lib/cx';
import { Check, Close, Edit, Undo } from '../ui/icons';
import { Area, Button, ButtonLink, Choices, Empty, Loading, Note, PageHead, Segments } from '../ui/kit';
import { BLANK_DECK, DeckSelect, NewDeck } from '../ui/deck-select';
import { Markdown } from '../ui/markdown';
import { SourceButton } from '../ui/source';
import { toast } from '../ui/toast';

const TYPE = { basic: 'Question and answer', reversed: 'Both directions', cloze: 'Fill the gap' } as const;

/** One suggested card at a time, large, with the rest as a list. Nothing joins a deck until it is accepted here. */
export default function Drafts() {
  useTitle('Check cards');
  const [params, setParams] = useSearchParams(), job = params.get('job'), drafts = useDrafts(), decks = useDecks(), materials = useMaterials(), jobs = useJobs();
  const list = useMemo(() => drafts?.filter((d) => !job || d.jobId === job), [drafts, job]);
  const [deckId, setDeckId] = useState(''), [current, setCurrent] = useState<string | null>(null), [editing, setEditing] = useState(false), [ask, setAsk] = useState<null | 'one' | 'all'>(null), [done, setDone] = useState({ accepted: 0, rejected: 0 }), [last, setLast] = useState<{ draft: Draft; accepted: boolean } | null>(null), [exit, setExit] = useState(1);
  const existing = useLiveQuery(async () => (deckId ? (await db().card.where('deckId').equals(deckId).toArray()).filter((c) => c.deletedAt === null) : []), [deckId], []);
  const total = useRef(0); if (list && list.length + done.accepted + done.rejected > total.current) total.current = list.length + done.accepted + done.rejected;
  const draft = list?.find((d) => d.id === current) ?? list?.[0];
  const suggestion = useMemo(() => { const src = materials?.find((x) => draft?.materialIds.includes(x.id)); return { ...BLANK_DECK, title: src?.title ?? '', courseId: src?.courseId ?? null }; }, [materials, draft]);
  useEffect(() => { setEditing(false); }, [draft?.id]);

  const accept = async (ds: Draft[], deck: string) => {
    const at = now();
    // The card takes the draft's ID, so accepting the same draft on two devices still makes one card.
    await change(ds.flatMap((d, i): Change[] => [{ entity: 'card', id: d.id, patch: { deckId: deck, type: d.type, front: d.front, back: d.back, source: d.source, tags: [], createdAt: at + i, deletedAt: null } }, { entity: 'draft', id: d.id, patch: { status: 'accepted' } }]));
    setDone((x) => ({ ...x, accepted: x.accepted + ds.length })); setLast(ds.length === 1 ? { draft: ds[0]!, accepted: true } : null);
  };
  const step = (d: Draft) => { const i = list!.findIndex((x) => x.id === d.id); setCurrent((list![i + 1] ?? list![i - 1])?.id ?? null); };
  const yes = async (d: Draft, deck = deckId) => { if (!deck) { setAsk('one'); return; } setExit(1); step(d); await accept([d], deck); };
  const no = async (d: Draft) => { setExit(-1); step(d); await save('draft', d.id, { status: 'rejected' }); setDone((x) => ({ ...x, rejected: x.rejected + 1 })); setLast({ draft: d, accepted: false }); };
  const undo = async () => {
    if (!last) return; const { draft: d, accepted } = last;
    await change([{ entity: 'draft', id: d.id, patch: { status: 'pending' } }, ...(accepted ? [{ entity: 'card' as const, id: d.id, patch: { deletedAt: now() } }] : [])]);
    setDone((x) => (accepted ? { ...x, accepted: x.accepted - 1 } : { ...x, rejected: x.rejected - 1 })); setLast(null); setCurrent(d.id);
  };
  const all = async (deck = deckId) => { if (!deck) { setAsk('all'); return; } const n = list!.length; await accept(list!, deck); toast({ text: `${plural(n, 'card')} added` }); };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (!draft || editing || ask || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select, dialog, [role=menu]')) return;
    const k = e.key.toLowerCase();
    if (k === 'a') void yes(draft); else if (k === 'r') void no(draft); else if (k === 'e') setEditing(true); else if (k === 'u') void undo(); else return;
    e.preventDefault();
  };
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);

  if (!list || !decks) return <Loading />;
  const finished = done.accepted + done.rejected, dup = draft && existing.find((c) => c.id !== draft.id && isDuplicate(plain(c.front), plain(draft.front))), skipped = jobs.find((j) => j.id === job)?.result?.skipped ?? [];
  if (!draft) return (
    <div className="page"><PageHead title={finished ? 'All checked' : 'Check cards'} />
      {finished ? <div className="rounded-block bg-sage p-6 text-block md:p-10"><p className="t-h2">{plural(done.accepted, 'card')} added, {done.rejected} left out</p><p className="mt-2">New cards join your reviews a few at a time, so they do not pile up.</p><div className="mt-6 flex flex-wrap gap-2">{done.accepted > 0 && <ButtonLink variant="block" to={`/review?deck=${deckId}`}>Study them now</ButtonLink>}{last && <Button variant="blockLine" icon={Undo} onClick={() => { void undo(); }}>Undo last</Button>}{deckId && <ButtonLink variant="blockLine" to={`/decks/${deckId}`}>Open the deck</ButtonLink>}</div></div>
        : <Empty title={job && drafts?.length ? 'This set is done' : 'Nothing to check'} action={job && drafts?.length ? <Button onClick={() => setParams({}, { replace: true })}>See the other {drafts.length}</Button> : <ButtonLink to="/materials">Open materials</ButtonLink>}>Cards that Recall suggests from your materials wait here until you accept them.</Empty>}</div>
  );
  return (
    <div className="page">
      <PageHead title="Check cards" actions={<Button variant="line" onClick={() => { void all(); }}>Accept all {list.length}</Button>} />
      {skipped.length > 0 && <Note className="mb-6">Recall could not cover {skipped.map((s) => s.label).join(', ')}. {skipped[0]!.reason}</Note>}
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <div className="mb-4 flex items-end gap-4"><div className="min-w-0 flex-1 md:max-w-80"><DeckSelect label="Accepted cards go to" value={deckId} onChange={setDeckId} start={suggestion} /></div><div className="hidden flex-1 pb-3 md:block"><Segments value={finished} max={total.current} label="Cards checked" /></div></div>
          <div className="relative min-h-80">
            <AnimatePresence mode="popLayout" initial={false} custom={exit}>
              <m.article key={draft.id} data-testid="draft" custom={exit} variants={{ out: (x: number) => ({ x: x * 220, rotate: x * 7, opacity: 0, transition: { duration: 0.2 } }) }} initial={{ opacity: 0, y: 14, rotate: -1.2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} exit="out" transition={{ duration: 0.22 }} className="rounded-block border border-line bg-raised p-5 shadow-lift md:p-8">
                {editing ? <DraftEdit d={draft} onClose={() => setEditing(false)} /> : <>
                  <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">{draft.source && <SourceButton source={draft.source} />}<span>{TYPE[draft.type]}</span>{draft.topic && <span className="max-w-full truncate">{draft.topic}</span>}</div>
                  <Markdown className="t-h2 !font-semibold">{draft.type === 'cloze' ? draft.front.replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '==$1==') : draft.front}</Markdown>
                  {draft.back.trim() && <><hr className="my-5 border-line" /><Markdown className="text-lg">{draft.back}</Markdown></>}
                  {dup && <Note className="mt-5">This deck already has a similar card: “{plain(dup.front).slice(0, 120)}”</Note>}
                </>}
              </m.article>
            </AnimatePresence>
          </div>
          {!editing && <div className="mt-5 grid grid-cols-[1fr_auto_1fr] gap-2 max-md:sticky max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))]"><Button size="lg" className="!bg-coral !px-3 !text-block" icon={Close} onClick={() => { void no(draft); }} aria-keyshortcuts="r">Reject</Button><Button size="lg" variant="soft" className="!px-4" icon={Edit} onClick={() => setEditing(true)} aria-keyshortcuts="e"><span className="max-sm:sr-only">Edit</span></Button><Button size="lg" className="!bg-sage !px-3 !text-block" icon={Check} onClick={() => { void yes(draft); }} aria-keyshortcuts="a">Accept</Button></div>}
          <div className="mt-4 flex items-center justify-between gap-4 text-sm text-ink-2"><p className="hidden md:block">Keys: A accept, R reject, E edit, U undo</p>{last && <Button size="sm" variant="bare" icon={Undo} onClick={() => { void undo(); }}>Undo {last.accepted ? 'accept' : 'reject'}</Button>}</div>
        </div>
        <section aria-label="Waiting cards" className="hidden lg:block"><h2 className="t-h3 mb-3">{plural(list.length, 'card')} to go</h2><ul className="max-h-[65dvh] space-y-1 overflow-y-auto">{list.map((d) => <li key={d.id}><button type="button" aria-current={d.id === draft.id} onClick={() => setCurrent(d.id)} className={cx('-outline-offset-3 w-full rounded-field px-3 py-2.5 text-left text-sm', d.id === draft.id ? 'bg-ink font-semibold text-on-ink' : 'hover:bg-sunken')}><span className="line-clamp-2">{plain(d.front)}</span></button></li>)}</ul></section>
      </div>
      <NewDeck open={ask !== null} onClose={() => setAsk(null)} start={suggestion} onDone={(id) => { const what = ask; setDeckId(id); setAsk(null); if (what === 'all') void all(id); else void yes(draft, id); }} />
    </div>
  );
}

function DraftEdit({ d, onClose }: { d: Draft; onClose: () => void }) {
  const [type, setType] = useState<CardType>(d.type), [front, setFront] = useState(d.front), [back, setBack] = useState(d.back);
  const error = !front.trim() ? 'Write something on the front' : type === 'cloze' && !clozeNumbers(front).length ? 'Mark at least one gap like {{c1::this}}' : type !== 'cloze' && !back.trim() ? 'Write an answer' : '';
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (error) return; await save('draft', d.id, { type, front, back }); onClose(); }} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.requestSubmit(); }}>
      <Choices label="Type" hideLabel options={(Object.keys(TYPE) as CardType[]).map((v) => ({ value: v, label: TYPE[v] }))} value={[type]} onChange={([v]) => setType(v!)} />
      <Area label={type === 'cloze' ? 'Sentence with gaps' : 'Front'} value={front} autoFocus onChange={(e) => setFront(e.target.value)} /><Area label={type === 'cloze' ? 'Extra' : 'Back'} value={back} onChange={(e) => setBack(e.target.value)} />
      {error && <p className="text-sm font-medium text-danger">{error}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={Boolean(error)}>Save card</Button><Button variant="line" onClick={onClose}>Cancel</Button></div>
    </form>
  );
}
