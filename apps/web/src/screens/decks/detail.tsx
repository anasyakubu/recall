import { findDuplicates, normalizeText, plural, toCsv, type Card, type Deck } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { db, getMeta, setMeta } from '../../data/db';
import { useDeckCards, useDoc, useOnline, useSettings, useStudy } from '../../data/hooks';
import { change, plain, remove, restore, save } from '../../data/store';
import { syncSoon, useSync } from '../../data/sync';
import { BLOCK, cx } from '../../lib/cx';
import { dueText, saveFile } from '../../lib/format';
import { Archive, Download, Edit, Folder, Image, Next, Pause, Play, Plus, Quiz, Trash, Upload } from '../../ui/icons';
import { Button, ButtonLink, Checkbox, Confirm, Dialog, Empty, Loading, Menu, Note, PageHead, SearchField, Select } from '../../ui/kit';
import { DeckForm, DeckSelect } from '../../ui/deck-select';
import { toast } from '../../ui/toast';

const PAGE = 100;
type Show = 'all' | 'due' | 'new' | 'suspended' | 'duplicates';
export async function restoreDeck(d: Deck) {
  // Only bring back cards that went with the deck, not ones deleted before.
  const at = (await db().deck.get(d.id))?.clock.deletedAt, gone = await db().card.where('deckId').equals(d.id).filter((c) => c.deletedAt !== null && c.clock.deletedAt === at).primaryKeys();
  await restore('deck', [d.id]); await restore('card', gone);
}

export default function DeckDetail() {
  const { id = '' } = useParams(), deck = useDoc('deck', id), cards = useDeckCards(id), study = useStudy(), settings = useSettings(), go = useNavigate(), online = useOnline(), ready = useSync((s) => s.ready);
  const [search, setSearch] = useState(''), [show, setShow] = useState<Show>('all'), [picked, setPicked] = useState<ReadonlySet<string>>(new Set()), [open, setOpen] = useState<'edit' | 'delete' | 'move' | null>(null), [target, setTarget] = useState(''), [limit, setLimit] = useState(PAGE);
  const offline = useLiveQuery(() => getMeta<string[]>('offlineDecks', []), [], [] as string[]).includes(id);
  useTitle(deck?.title ?? 'Deck');
  const dup = useMemo(() => findDuplicates((cards ?? []).map((c) => ({ id: c.id, front: plain(c.front) }))).flat().map((c) => c.id), [cards]);
  if (deck === undefined || !cards || !study || !settings || (deck === null && !ready)) return <Loading />;
  if (!deck) return <div className="page"><Empty title="This deck is not here" action={<ButtonLink to="/decks">Open decks</ButtonLink>}>It may have been deleted on another device.</Empty></div>;
  const at = study.at, due = new Set(study.queue.items.filter((i) => i.deckId === id).map((i) => i.cardId)), q = normalizeText(search);
  const has = { all: () => true, due: (c: Card) => due.has(c.id), new: (c: Card) => c.units.every((u) => u.state === 0), suspended: (c: Card) => c.suspended, duplicates: (c: Card) => dup.includes(c.id) }[show];
  const list = cards.filter((c) => has(c) && (!q || normalizeText(`${plain(c.front)} ${plain(c.back)} ${c.tags.join(' ')}`).includes(q)));
  if (show === 'duplicates') list.sort((a, b) => dup.indexOf(a.id) - dup.indexOf(b.id));
  const chosen = cards.filter((c) => picked.has(c.id)), clear = () => setPicked(new Set()), pictures = cards.filter((c) => c.frontImageId || c.backImageId).length;
  const status = (c: Card) => { if (c.suspended) return 'Suspended'; const seen = c.units.filter((u) => u.state !== 0); return seen.length ? `Due ${dueText(Math.min(...seen.map((u) => u.due)), at, settings)}` : 'New'; };
  return (
    <div className="page">
      <PageHead back={{ to: '/decks', label: 'Decks' }} title={<span className="flex items-start gap-3"><span aria-hidden className={cx('mt-[0.12em] h-[0.85em] w-[0.6em] shrink-0 rounded-[0.14em]', BLOCK[deck.color])} />{deck.title}</span>} actions={<>
        {due.size > 0 && <ButtonLink to={`/review?deck=${id}`} iconEnd={Next}>Review {due.size}</ButtonLink>}<ButtonLink to={`/decks/${id}/cards/new`} variant={due.size ? 'line' : 'ink'} icon={Plus}>Add card</ButtonLink></>} menu={
        <Menu label="Deck options" items={[{ label: 'Edit details', icon: Edit, run: () => setOpen('edit') }, cards.length > 1 && { label: 'Make a quiz', icon: Quiz, disabled: !online, run: () => { void go(`/quizzes/new?deck=${id}`); } }, { label: 'Import CSV', icon: Upload, run: () => { void go(`/decks/${id}/import`); } },
          cards.length > 0 && { label: 'Export CSV', icon: Download, run: () => saveFile(`${deck.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'deck'}.csv`, `\uFEFF${toCsv([['Front', 'Back', 'Type', 'Tags'], ...[...cards].reverse().map((c) => [c.front, c.back, c.type, c.tags.join(' ')])])}`, 'text/csv;charset=utf-8') },
          pictures > 0 && { label: offline ? 'Remove offline pictures' : 'Keep pictures offline', icon: Image, run: async () => { const l = await getMeta<string[]>('offlineDecks', []); await setMeta('offlineDecks', offline ? l.filter((x) => x !== id) : [...l, id]); if (!offline) syncSoon(0); toast({ text: offline ? 'New pictures will no longer be saved here. Clear saved ones in Settings.' : `${plural(pictures, 'card')} with pictures will be saved on this device` }); } },
          { label: deck.archivedAt ? 'Move out of archive' : 'Archive', icon: Archive, run: () => { void save('deck', id, { archivedAt: deck.archivedAt ? null : now() }); } }, { label: 'Delete deck', icon: Trash, danger: true, run: () => setOpen('delete') }]} />}>
        {deck.description && <p>{deck.description}</p>}{deck.tags.length > 0 && <p className="mt-1 text-sm">{deck.tags.map((t) => `#${t}`).join('  ')}</p>}
      </PageHead>
      {deck.archivedAt !== null && <Note className="mb-6" action={<Button size="sm" onClick={() => { void save('deck', id, { archivedAt: null }); }}>Move out of archive</Button>}>This deck is archived. Its cards do not appear in your reviews.</Note>}
      {!cards.length ? <Empty title="This deck is empty" action={<><ButtonLink to={`/decks/${id}/cards/new`} icon={Plus}>Add card</ButtonLink><ButtonLink to="/materials/add" variant="line">Make cards from a file</ButtonLink><ButtonLink to={`/decks/${id}/import`} variant="line">Import CSV</ButtonLink></>}>Good cards ask one thing and have a short answer.</Empty> : <>
        <div className="mb-2 flex flex-wrap items-center gap-3"><Checkbox label="Select all shown" hideLabel className="grid size-11 place-items-center md:-ml-3" checked={list.length > 0 && list.every((c) => picked.has(c.id))} onChange={(e) => setPicked(e.target.checked ? new Set(list.map((c) => c.id)) : new Set())} /><SearchField label="Search cards" value={search} onChange={setSearch} className="min-w-0 flex-1 md:max-w-80" />
          <Select label="Show" hideLabel value={show} onChange={(e) => setShow(e.target.value as Show)} className="w-full sm:w-52"><option value="all">All {plural(cards.length, 'card')}</option><option value="due">Due</option><option value="new">New</option><option value="suspended">Suspended</option><option value="duplicates">Possible duplicates ({dup.length})</option></Select></div>
        {list.length ? <ul className="divide-y divide-line border-y border-line">{list.slice(0, limit).map((c) => (
          <li key={c.id} data-testid="card-row" className={cx('flex items-center gap-1 md:gap-3', c.suspended && 'text-ink-2')}><Checkbox label={`Select card: ${plain(c.front).slice(0, 60)}`} hideLabel className="grid size-11 shrink-0 place-items-center md:-ml-3" checked={picked.has(c.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })} />
            <Link to={`/decks/${id}/cards/${c.id}`} className="grid min-h-16 min-w-0 flex-1 items-center gap-x-6 py-3 hover:underline hover:underline-offset-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_9rem]"><span className="line-clamp-2 font-semibold">{plain(c.front) || 'Picture'}</span><span className="line-clamp-1 text-ink-2 md:line-clamp-2">{plain(c.back) || (c.type === 'cloze' ? 'Fill the gap' : c.backImageId ? 'Picture' : '')}</span><span className="text-sm text-ink-2 md:text-right">{status(c)}</span></Link></li>))}</ul>
          : <Empty title={show === 'duplicates' ? 'No duplicates found' : 'No cards match'} action={<Button variant="line" onClick={() => { setSearch(''); setShow('all'); }}>Show all cards</Button>} />}
        {list.length > limit && <Button variant="line" className="mt-5" onClick={() => setLimit(limit + PAGE * 2)}>Show more of {list.length}</Button>}
      </>}
      {chosen.length > 0 && (
        <div role="region" aria-label="Selected cards" className="animate-enter fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 mx-auto flex max-w-2xl items-center gap-1 rounded-full bg-ink py-1.5 pr-2 pl-5 text-on-ink shadow-lift md:bottom-6 [&_button]:text-on-ink [&_button:hover]:bg-on-ink/15">
          <span className="min-w-0 flex-1 truncate font-semibold">{chosen.length} selected</span><Button size="sm" variant="bare" onClick={clear}>Clear</Button><Button size="sm" variant="bare" icon={Folder} onClick={() => { setTarget(''); setOpen('move'); }}><span className="max-sm:sr-only">Move</span></Button>{online && chosen.length > 1 && <Button size="sm" variant="bare" icon={Quiz} onClick={() => { void go(`/quizzes/new?deck=${id}`, { state: { cardIds: chosen.map((c) => c.id) } }); }}><span className="max-sm:sr-only">Quiz</span></Button>}
          {chosen.every((c) => c.suspended) ? <Button size="sm" variant="bare" icon={Play} onClick={() => { void change(chosen.map((c) => ({ entity: 'card', id: c.id, patch: { suspended: false } }))); clear(); }}><span className="max-sm:sr-only">Resume</span></Button> : <Button size="sm" variant="bare" icon={Pause} onClick={async () => { const ids = chosen.map((c) => c.id); await change(ids.map((x) => ({ entity: 'card', id: x, patch: { suspended: true } }))); clear(); toast({ text: `${plural(ids.length, 'card')} suspended`, action: { label: 'Undo', run: () => { void change(ids.map((x) => ({ entity: 'card', id: x, patch: { suspended: false } }))); } } }); }}><span className="max-sm:sr-only">Suspend</span></Button>}
          <Button size="sm" variant="bare" icon={Trash} onClick={async () => { const ids = chosen.map((c) => c.id); await remove('card', ids); clear(); toast({ text: `${plural(ids.length, 'card')} deleted`, action: { label: 'Undo', run: () => { void restore('card', ids); } } }); }}><span className="max-sm:sr-only">Delete</span></Button>
        </div>
      )}
      <Dialog open={open === 'edit'} onClose={() => setOpen(null)} title="Edit deck"><DeckForm value={{ title: deck.title, description: deck.description, color: deck.color, tags: deck.tags, courseId: deck.courseId }} action="Save deck" onSave={async (v) => { await save('deck', id, { ...v }); setOpen(null); }} /></Dialog>
      <Dialog open={open === 'move'} onClose={() => setOpen(null)} title={`Move ${plural(chosen.length, 'card')}`} footer={<Button disabled={!target || target === id} onClick={async () => { await change(chosen.map((c) => ({ entity: 'card', id: c.id, patch: { deckId: target } }))); toast({ text: `${plural(chosen.length, 'card')} moved` }); clear(); setOpen(null); }}>Move cards</Button>}><DeckSelect label="To deck" value={target} onChange={setTarget} /></Dialog>
      <Confirm open={open === 'delete'} onClose={() => setOpen(null)} title={`Delete “${deck.title}”?`} action="Delete deck" danger onConfirm={async () => { await remove('deck', [id]); await go('/decks', { replace: true }); toast({ text: 'Deck deleted', action: { label: 'Undo', run: () => { void restoreDeck(deck); } } }); }}><p>Its {plural(cards.length, 'card')} {cards.length === 1 ? 'is' : 'are'} deleted too. Your past reviews still count in Statistics. To stop studying it for a while, archive it instead.</p></Confirm>
    </div>
  );
}
