import { normalizeText, plural, type Deck } from '@recall/shared';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { useCourses, useDecks, useStudy } from '../../data/hooks';
import { useSync } from '../../data/sync';
import { BLOCK, cx } from '../../lib/cx';
import { Plus } from '../../ui/icons';
import { Button, ButtonLink, Choices, Empty, Loading, PageHead, SearchField } from '../../ui/kit';
import { NewDeck } from '../../ui/deck-select';

export default function Decks() {
  useTitle('Decks');
  const decks = useDecks(), study = useStudy(), courses = useCourses(), ready = useSync((s) => s.ready), go = useNavigate(), [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(''), [filter, setFilter] = useState('open');
  const shown = useMemo(() => { const q = normalizeText(search); return (decks ?? []).filter((d) => (filter === 'archived' ? d.archivedAt !== null : d.archivedAt === null && (filter === 'open' || d.courseId === filter)) && (!q || normalizeText(`${d.title} ${d.tags.join(' ')} ${d.description}`).includes(q))); }, [decks, search, filter]);
  if (!decks || !study || !courses || (!decks.length && !ready)) return <Loading />;
  const used = courses.filter((c) => decks.some((d) => d.courseId === c.id)), archived = decks.some((d) => d.archivedAt !== null);
  return (
    <div className="page">
      <PageHead title="Decks" actions={decks.length > 0 && <Button icon={Plus} onClick={() => setParams({ new: '1' })}>New deck</Button>} />
      {!decks.length ? <Empty title="No decks yet" action={<><ButtonLink to="/materials/add">Add material</ButtonLink><Button variant="line" onClick={() => setParams({ new: '1' })}>Create an empty deck</Button></>}>A deck holds the cards for one topic. Let Recall suggest cards from your files, or write them yourself.</Empty> : <>
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-center"><SearchField label="Search decks" value={search} onChange={setSearch} className="md:max-w-72" />{(used.length > 0 || archived) && <Choices label="Show" hideLabel value={[filter]} onChange={([v]) => setFilter(v!)} options={[{ value: 'open', label: 'All' }, ...used.map((c) => ({ value: c.id, label: c.name })), ...(archived ? [{ value: 'archived', label: 'Archived' }] : [])]} />}</div>
        {shown.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 md:gap-4">{shown.map((d) => <Tile key={d.id} d={d} cards={study.cards.filter((c) => c.deckId === d.id).length} due={study.queue.items.filter((i) => i.deckId === d.id).length} />)}</ul> : <Empty title={search ? `Nothing matches “${search}”` : 'Nothing here'} action={<Button variant="line" onClick={() => { setSearch(''); setFilter('open'); }}>Show all decks</Button>} />}
      </>}
      <NewDeck open={params.get('new') === '1'} onClose={() => setParams({}, { replace: true })} onDone={(id) => { void go(`/decks/${id}`); }} />
    </div>
  );
}
/** A deck looks like one: a solid tile with more cards behind it, lifted a little on hover. */
function Tile({ d, cards, due }: { d: Deck; cards: number; due: number }) {
  return (
    <li className={cx('group relative pt-2', d.archivedAt !== null && 'opacity-60')}>
      <span aria-hidden className={cx('absolute inset-x-4 top-0 h-10 rounded-t-card brightness-90 transition-transform duration-200 ease-base group-hover:-translate-y-1', BLOCK[d.color])} />
      <Link to={`/decks/${d.id}`} className={cx('relative flex min-h-36 flex-col justify-between gap-5 rounded-block p-5 text-block md:min-h-44 md:p-6', BLOCK[d.color])}><span className="t-h2 line-clamp-3">{d.title}</span><span className="flex items-end justify-between gap-3 font-medium"><span>{plural(cards, 'card')}</span>{due > 0 && <span><span className="t-fig text-3xl leading-none">{due}</span> due</span>}</span></Link>
    </li>
  );
}
