import { clozeNumbers, isDuplicate, nextClozeNumber, RATINGS, type CardType } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTitle } from '../../app/root';
import { db } from '../../data/db';
import { useDeckCards, useDoc, useSettings } from '../../data/hooks';
import { addImage } from '../../data/images';
import { create, plain, remove, restore, save } from '../../data/store';
import { cx } from '../../lib/cx';
import { dueText, shortDate } from '../../lib/format';
import { now } from '../../data/clock';
import { Close, Image, Pause, Play, Trash } from '../../ui/icons';
import { Area, Button, ButtonLink, Choices, Empty, Field, IconButton, Loading, Menu, Note, PageHead } from '../../ui/kit';
import { DeckSelect } from '../../ui/deck-select';
import { CardImage, Face, faces } from '../../ui/card-face';
import { SourceButton } from '../../ui/source';
import { toast } from '../../ui/toast';

interface Values { type: CardType; front: string; back: string; frontImageId: string | null; backImageId: string | null; tags: string }
const BLANK: Values = { type: 'basic', front: '', back: '', frontImageId: null, backImageId: null, tags: '' };
const mac = /Mac|iPhone|iPad/.test(navigator.platform);

export default function Editor() {
  const { deckId = '', id = '' } = useParams(), isNew = id === 'new', deck = useDoc('deck', deckId), card = useDoc('card', isNew ? undefined : id), siblings = useDeckCards(deckId), settings = useSettings(), go = useNavigate();
  useTitle(isNew ? 'Add card' : 'Edit card');
  const [v, setV] = useState<Values>(BLANK), [loaded, setLoaded] = useState(isNew), [touched, setTouched] = useState(false), [count, setCount] = useState(0), [side, setSide] = useState<'front' | 'back'>('front');
  const front = useRef<HTMLTextAreaElement>(null), back = useRef<HTMLTextAreaElement>(null);
  const history = useLiveQuery(async () => (isNew ? [] : (await db().log.where('cardId').equals(id).toArray()).sort((a, b) => b.reviewedAt - a.reviewedAt).slice(0, 12)), [id, isNew], []);
  useEffect(() => { if (card && !loaded) { setV({ type: card.type, front: card.front, back: card.back, frontImageId: card.frontImageId, backImageId: card.backImageId, tags: card.tags.join(', ') }); setLoaded(true); } }, [card, loaded]);
  if (deck === undefined || (!isNew && card === undefined) || !siblings || !settings) return <Loading />;
  if (!deck || (!isNew && !card)) return <div className="page"><Empty title="This card is not here" action={<ButtonLink to="/decks">Open decks</ButtonLink>}>It may have been deleted on another device.</Empty></div>;
  const set = (p: Partial<Values>) => setV((x) => ({ ...x, ...p })), cloze = v.type === 'cloze', gaps = clozeNumbers(v.front);
  const errors = { front: cloze ? (!gaps.length ? 'Select a word and press Hide, or type {{c1::word}}' : '') : !v.front.trim() && !v.frontImageId ? 'Write a question or add a picture' : '', back: !cloze && !v.back.trim() && !v.backImageId ? 'Write an answer or add a picture' : '' };
  const dup = v.front.trim().length > 3 ? siblings.find((c) => c.id !== id && isDuplicate(plain(c.front), plain(v.front))) : undefined;
  const submit = async () => {
    setTouched(true);
    if (errors.front) { front.current?.focus(); return; } if (errors.back) { back.current?.focus(); return; }
    const patch = { type: v.type, front: v.front.trim(), back: v.back.trim(), frontImageId: v.frontImageId, backImageId: v.backImageId, tags: [...new Set(v.tags.split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 30) };
    if (isNew) { await create('card', { deckId, ...patch }); setV({ ...BLANK, type: v.type, tags: v.tags }); setTouched(false); setCount((n) => n + 1); setSide('front'); front.current?.focus(); }
    else {
      // Only what changed is sent, so that an edit made elsewhere to another field survives.
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(card![k as keyof typeof patch])));
      if (Object.keys(changed).length) await save('card', id, changed);
      toast({ text: 'Card saved' }); await go(`/decks/${card!.deckId}`);
    }
  };
  const hide = (same: boolean) => {
    const el = front.current; if (!el) return; const { selectionStart: a, selectionEnd: b } = el, n = same && gaps.length ? Math.max(...gaps) : nextClozeNumber(v.front), text = v.front.slice(a, b) || 'word';
    set({ type: 'cloze', front: `${v.front.slice(0, a)}{{c${n}::${text}}}${v.front.slice(b)}` });
    requestAnimationFrame(() => { el.focus(); const s = a + `{{c${n}::`.length; el.setSelectionRange(s, s + text.length); });
  };
  const wrap = (mark: string) => { const el = document.activeElement as HTMLTextAreaElement, key = el === back.current ? 'back' : 'front'; const { selectionStart: a, selectionEnd: b } = el; set({ [key]: `${v[key].slice(0, a)}${mark}${v[key].slice(a, b)}${mark}${v[key].slice(b)}` }); requestAnimationFrame(() => el.setSelectionRange(a + mark.length, b + mark.length)); };
  const keys = (e: KeyboardEvent) => {
    if (!(mac ? e.metaKey : e.ctrlKey)) return; const k = e.key.toLowerCase();
    if (k === 'enter') void submit(); else if (k === 'b' && e.target instanceof HTMLTextAreaElement) wrap('**'); else if (k === 'i' && e.target instanceof HTMLTextAreaElement) wrap('*'); else if (e.shiftKey && k === 'c') hide(e.altKey); else return;
    e.preventDefault();
  };
  const image = async (key: 'frontImageId' | 'backImageId', f: Blob | undefined) => { if (!f) return; try { set({ [key]: await addImage(f) }); } catch (e) { toast({ text: (e as Error).message, tone: 'error' }); } };
  const paste = (key: 'frontImageId' | 'backImageId') => (e: ClipboardEvent) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void image(key, f); } };
  const picture = (key: 'frontImageId' | 'backImageId', name: string) => v[key] ? <div className="mt-2 flex items-start gap-2"><CardImage id={v[key]} className="!max-h-32" /><IconButton icon={Close} label={`Remove picture from ${name}`} size={16} onClick={() => set({ [key]: null })} /></div>
    : <label className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink-2 hover:bg-sunken has-focus-visible:outline-3 has-focus-visible:outline-cobalt"><Image size={18} aria-hidden />Add picture<input type="file" accept="image/*" className="sr-only" aria-label={`Add picture to ${name}`} onChange={(e) => { void image(key, e.target.files?.[0]); e.target.value = ''; }} /></label>;
  const ord = cloze ? (gaps[0] ?? 1) : 0, f = faces(v, ord), shown = side === 'front' ? f.q : f.a, blank = !shown.text.trim() && !shown.image;
  return (
    <div className="page" onKeyDown={keys}>
      <PageHead title={isNew ? 'Add card' : 'Edit card'} back={{ to: `/decks/${deckId}`, label: deck.title }} actions={!isNew && card && <Menu label="Card options" items={[{ label: card.suspended ? 'Resume card' : 'Suspend card', icon: card.suspended ? Play : Pause, run: () => { void save('card', id, { suspended: !card.suspended }); } }, { label: 'Delete card', icon: Trash, danger: true, run: async () => { await remove('card', [id]); void go(`/decks/${deckId}`); toast({ text: 'Card deleted', action: { label: 'Undo', run: () => { void restore('card', [id]); } } }); } }]} />} />
      <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-12">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <Choices label="Card type" hideLabel options={[{ value: 'basic', label: 'Basic' }, { value: 'reversed', label: 'Both directions' }, { value: 'cloze', label: 'Fill the gap' }]} value={[v.type]} onChange={([type]) => set({ type: type! })} />
          <div onPaste={paste('frontImageId')}><Area ref={front} label={cloze ? 'Sentence' : 'Front'} autoFocus={isNew} value={v.front} maxLength={10_000} error={touched ? errors.front || undefined : undefined} onFocus={() => setSide('front')} onChange={(e) => set({ front: e.target.value })} />{cloze && <Button size="sm" variant="soft" className="mt-2 mr-1" onClick={() => hide(false)} title={`${mac ? '⌘' : 'Ctrl'} Shift C`}>Hide selected words</Button>}{picture('frontImageId', cloze ? 'sentence' : 'front')}</div>
          <div onPaste={paste('backImageId')}><Area ref={back} label={cloze ? 'Extra, shown with the answer' : 'Back'} value={v.back} maxLength={10_000} error={touched ? errors.back || undefined : undefined} onFocus={() => setSide('back')} onChange={(e) => set({ back: e.target.value })} />{picture('backImageId', 'back')}</div>
          {dup && <Note>Similar to a card in this deck: “{plain(dup.front).slice(0, 140)}”</Note>}
          <Field label="Tags" value={v.tags} hint="Separate with commas" onChange={(e) => set({ tags: e.target.value })} />
          {!isNew && card && <DeckSelect label="Deck" value={card.deckId} onChange={(x) => { void save('card', id, { deckId: x }).then(() => go(`/decks/${x}/cards/${id}`, { replace: true })); }} />}
          <div className="flex flex-wrap items-center gap-3"><Button type="submit">{isNew ? 'Add card' : 'Save card'}</Button>{isNew ? <ButtonLink to={`/decks/${deckId}`} variant="line">{count ? 'Done' : 'Cancel'}</ButtonLink> : <ButtonLink to={`/decks/${deckId}`} variant="line">Cancel</ButtonLink>}<span role="status" className="text-sm text-ink-2">{count > 0 && `${count} added`}</span></div>
          <p className="text-sm text-ink-2">Markdown, `code` and $math$ work. <span className="hidden md:inline">{mac ? '⌘' : 'Ctrl'} Enter saves, {mac ? '⌘' : 'Ctrl'} B makes text bold.</span></p>
        </form>
        <section aria-label="Preview" className="lg:sticky lg:top-24"><div className="mb-3 flex items-center justify-between"><h2 className="t-h3">Preview</h2><Choices label="Side" hideLabel options={[{ value: 'front', label: 'Front' }, { value: 'back', label: 'Back' }]} value={[side]} onChange={([s]) => setSide(s!)} /></div>
          <div className={cx('grid min-h-72 place-items-center overflow-hidden rounded-block border border-line bg-raised p-6 shadow-lift md:min-h-96 md:p-10')}>{blank ? <p className="text-ink-3">{side === 'front' ? 'The question shows here' : 'The answer shows here'}</p> : <Face text={shown.text} image={shown.image} />}</div>
          {cloze && gaps.length > 1 && <p className="mt-3 text-sm text-ink-2">Makes {gaps.length} questions, one for each gap.</p>}{v.type === 'reversed' && <p className="mt-3 text-sm text-ink-2">Makes 2 questions: front to back, and back to front.</p>}
          {card?.source && <p className="mt-5 flex items-center gap-2 text-sm text-ink-2">Made from <SourceButton source={card.source} /></p>}
          {card && <div className="mt-6"><h2 className="t-h3 mb-2">Schedule</h2><p className="text-ink-2">{card.suspended ? 'Suspended. It will not come up.' : card.units.every((u) => u.state === 0) ? 'New. Not reviewed yet.' : `Due ${dueText(Math.min(...card.units.filter((u) => u.state !== 0).map((u) => u.due)), now(), settings)}. Forgotten ${card.units.reduce((n, u) => n + u.lapses, 0)} times.`}</p>
            {history.length > 0 && <ul className="mt-3 flex flex-wrap gap-2 text-sm">{history.map((l) => l.kind === 'rating' && <li key={l.id} className="rounded-full bg-sunken px-3 py-1">{shortDate(l.reviewedAt, settings.timezone)}: {RATINGS[l.rating - 1]!.label}</li>)}</ul>}</div>}
        </section>
      </div>
    </div>
  );
}
