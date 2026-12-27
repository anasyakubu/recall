import { plural } from '@recall/shared';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { useDecks, useMaterials, useOnline, useStudy } from '../../data/hooks';
import { cx } from '../../lib/cx';
import { ButtonLink, Checkbox, Empty, Loading, PageHead, Select, TabPanel, Tabs } from '../../ui/kit';
import { Generator } from '../generate';
import { unitText } from '../materials/shared';

export default function Builder() {
  useTitle('New quiz');
  const online = useOnline();
  const [params] = useSearchParams(), picked = ((useLocation().state as { cardIds?: string[] } | null)?.cardIds ?? []).slice(0, 500), go = useNavigate(), study = useStudy(), decks = useDecks(), materials = useMaterials();
  const [from, setFrom] = useState<'deck' | 'materials' | null>(params.get('deck') ? 'deck' : null), [deckId, setDeckId] = useState(params.get('deck') ?? ''), [ids, setIds] = useState<string[]>([]), [cards, setCards] = useState(picked);
  const usable = useMemo(() => decks?.filter((d) => (study?.cards.filter((c) => c.deckId === d.id && !c.suspended).length ?? 0) > 1) ?? [], [decks, study]), ready = useMemo(() => materials?.filter((m) => m.status === 'ready' && m.ocrReviewed) ?? [], [materials]);
  const chosen = useMemo(() => ready.filter((m) => ids.includes(m.id)), [ready, ids]);
  const base = useMemo(() => (cards.length ? { cardIds: cards } : { deckId }), [cards, deckId]);
  if (!study || !decks || !materials) return <Loading />;
  const tab = from ?? (usable.length ? 'deck' : 'materials'), none = !usable.length && !ready.length, selected = tab === 'deck' ? Boolean(deckId || cards.length) : chosen.length > 0;
  return (
    <div className="page"><PageHead title="New quiz" back={{ to: '/quizzes', label: 'Quizzes' }} />
      {none ? <Empty title="There is nothing to ask about yet" action={<ButtonLink to="/materials/add">Add material</ButtonLink>}>A quiz is made from your materials, or from a deck with at least two cards.</Empty> : <>
        <section className="mb-10 max-w-3xl"><Tabs label="Ask about" tabs={[{ value: 'deck', label: cards.length ? 'Selected cards' : 'A deck' }, { value: 'materials', label: 'Materials' }]} value={tab} onChange={setFrom} className="mb-5" />
          <TabPanel id={tab}>{tab === 'deck' ? cards.length ? <p>{plural(cards.length, 'card')} selected. <button type="button" className="link" onClick={() => setCards([])}>Use a whole deck instead</button></p>
            : usable.length ? <Select label="Deck" value={deckId} onChange={(e) => setDeckId(e.target.value)} className="max-w-md"><option value="">Choose a deck</option>{usable.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select> : <p className="text-ink-2">None of your decks has two cards yet.</p>
            : ready.length ? <fieldset><legend className="sr-only">Materials</legend><ul className="divide-y divide-line border-y border-line">{ready.map((m) => <li key={m.id}><Checkbox className={cx('flex min-h-14 w-full py-2')} label={<span className="min-w-0"><span className="font-semibold">{m.title}</span> <span className="text-sm text-ink-2">{unitText(m)}</span></span>} checked={ids.includes(m.id)} onChange={(e) => setIds((l) => (e.target.checked ? [...l, m.id] : l.filter((x) => x !== m.id)))} /></li>)}</ul></fieldset> : <p className="text-ink-2">Recall has not finished reading any material yet.</p>}</TabPanel></section>
        {selected ? <Generator key={tab} kinds={['quiz']} kind="quiz" materials={tab === 'deck' ? [] : chosen} {...(tab === 'deck' ? { base } : {})} onStarted={() => { void go('/quizzes'); }} /> : <p className="text-ink-2">{online ? 'Choose what the questions should be about.' : 'You are offline. Making a quiz needs a connection, but you can take the ones you have.'}</p>}
      </>}
    </div>
  );
}
