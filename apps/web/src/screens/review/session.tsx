import { formatInterval, nextInQueue, previewRatings, RATINGS, type Card, type Queue, type QueueItem, type RatingLog, type RatingValue, type Unit } from '@recall/shared';
import { AnimatePresence, useMotionValue, useTransform, type MotionValue } from 'motion/react';
import * as m from 'motion/react-m';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { loadStudy, queueOf, type Study } from '../../data/hooks';
import { makeRating, plain, save, saveRating, undoRating } from '../../data/store';
import { useSync } from '../../data/sync';
import { BLOCK, cx } from '../../lib/cx';
import { reducedMotion } from '../../lib/theme';
import { Close, Edit, Pause, Undo } from '../../ui/icons';
import { Button, ButtonLink, Empty, IconButton, Loading, Menu, Segments } from '../../ui/kit';
import { isFormatted, loadRich } from '../../ui/markdown';
import { Face, faces } from '../../ui/card-face';
import { SourceButton } from '../../ui/source';
import { toast } from '../../ui/toast';
import { Summary } from './summary';

export const TONE: Record<RatingValue, string> = { 1: 'bg-coral', 2: 'bg-sand', 3: 'bg-sage', 4: 'bg-sky' };
const SWIPE = 96;
export interface Rated { item: QueueItem; card: Card; before: Unit; log: RatingLog; after: Unit }

export default function Session() {
  useTitle('Review');
  const [params] = useSearchParams(), deckId = params.get('deck') ?? undefined, ready = useSync((s) => s.ready), [study, setStudy] = useState<Study | null>(null), [round, setRound] = useState(0);
  // Read once. From here on the session lives in memory, so that a rating never waits for the disk.
  useEffect(() => { let live = true; void loadStudy(now()).then(async (s) => { if (s && s.cards.some((c) => isFormatted(c.front) || isFormatted(c.back))) await loadRich(); return s; }).then((s) => { if (live) setStudy(s); }); return () => { live = false; }; }, [ready, round]);
  if (!study) return <Loading label="Getting your cards" />;
  return <Desk key={round} study={study} deckId={deckId} again={() => { setStudy(null); setRound(round + 1); }} />;
}

function Desk({ study, deckId, again }: { study: Study; deckId: string | undefined; again: () => void }) {
  const go = useNavigate(), model = useRef({ ...study, cards: [...study.cards], logs: [...study.logs] });
  const pick = useCallback((avoid?: string): { queue: Queue; item: QueueItem | null } => { const at = now(), queue = queueOf(model.current, at, deckId); return { queue, item: nextInQueue(queue, at, avoid) }; }, [deckId]);
  const [{ queue, item }, setNext] = useState(() => pick()), [side, setSide] = useState<'front' | 'back'>('front'), [seen, setSeen] = useState(false), [rated, setRated] = useState<Rated[]>([]), [say, setSay] = useState(''), [turn, setTurn] = useState(0), [ended, setEnded] = useState(false);
  const shownAt = useRef(performance.now()), exit = useRef<{ x: number; y: number }>({ x: 0, y: -40 }), writes = useRef<Promise<unknown>>(Promise.resolve());
  const card = item && model.current.cards.find((c) => c.id === item.cardId), settings = study.settings, deck = card && study.decks.find((d) => d.id === card.deckId);
  const f = useMemo(() => (card && item ? faces(card, item.unit.ord) : null), [card, item]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new turn is a new moment to measure from
  const preview = useMemo(() => (item ? previewRatings(item.unit, now(), settings.retention) : null), [item, settings.retention, turn]);
  useLayoutEffect(() => { shownAt.current = performance.now(); }, [turn]);

  const store = (job: Promise<unknown>) => { writes.current = Promise.all([writes.current, job]).catch(() => { toast({ text: 'This device could not save your last rating. Check that it has free storage.', tone: 'error' }); }); };
  const put = (cardId: string, change: (c: Card) => Card) => { model.current.cards = model.current.cards.map((c) => (c.id === cardId ? change(c) : c)); };
  const flip = useCallback(() => {
    if (!f) return;
    const to = side === 'front' ? 'back' : 'front'; setSide(to); setSeen(true);
    setSay(to === 'back' ? `Answer: ${plain(f.a.text) || 'a picture'}` : `Question: ${plain(f.q.text) || 'a picture'}`);
  }, [f, side]);
  const advance = (words: string, avoid?: string) => {
    const next = pick(avoid); setNext(next); setSide('front'); setSeen(false); setTurn((t) => t + 1);
    const c = next.item && model.current.cards.find((x) => x.id === next.item!.cardId);
    setSay(c ? `${words} Question: ${plain(faces(c, next.item!.unit.ord).q.text) || 'a picture'}` : `${words} That was the last card.`);
  };
  const rate = (rating: RatingValue, way?: { x: number; y: number }) => {
    if (!item || !card || !seen) return;
    const { log, unit } = makeRating(card, item.unit, rating, performance.now() - shownAt.current, settings.retention);
    exit.current = way ?? { x: rating === 1 ? -360 : rating === 2 ? -120 : rating === 3 ? 360 : 120, y: rating === 2 || rating === 4 ? -160 : 0 };
    put(card.id, (c) => ({ ...c, units: c.units.map((u) => (u.ord === unit.ord ? unit : u)) })); model.current.logs = [...model.current.logs, log];
    setRated((l) => [...l, { item, card, before: item.unit, log, after: unit }]);
    store(saveRating(log));
    advance(`${RATINGS[rating - 1]!.label}. Back in ${formatInterval(unit.due - log.reviewedAt)}.`, card.id);
  };
  const undo = () => {
    const last = rated.at(-1); if (!last) return;
    put(last.card.id, (c) => ({ ...c, units: c.units.map((u) => (u.ord === last.before.ord ? last.before : u)) })); model.current.logs = model.current.logs.filter((l) => l.id !== last.log.id);
    exit.current = { x: 0, y: 60 }; setRated((l) => l.slice(0, -1)); store(undoRating(last.log));
    setNext({ queue: queueOf(model.current, now(), deckId), item: last.item }); setSide('front'); setSeen(false); setTurn((t) => t + 1); setEnded(false); setSay(`Rating removed. Question: ${plain(faces(last.card, last.item.unit.ord).q.text)}`);
  };
  const suspend = () => {
    if (!card) return; const { id } = card;
    put(id, (c) => ({ ...c, suspended: true })); store(save('card', id, { suspended: true })); exit.current = { x: 0, y: 200 }; advance('Card suspended.', id);
    toast({ text: 'Card suspended. It will not come up again until you resume it.', action: { label: 'Undo', run: () => { put(id, (c) => ({ ...c, suspended: false })); store(save('card', id, { suspended: false })); setNext((n) => (n.item ? { ...n, queue: queueOf(model.current, now(), deckId) } : pick())); } } });
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('dialog, [role=menu], input, textarea, select')) return;
    const done = !card || ended, k = e.key.toLowerCase();
    if (k === 'u' && !e.repeat) undo();
    else if (done) return;
    // Space on a focused button or link keeps its normal meaning, except on the card and the reveal button, where it is the same.
    else if (k === ' ') { if ((e.target as HTMLElement).closest('button:not([data-flip]), a, summary')) return; if (!e.repeat) flip(); }
    else if (/^[1-4]$/.test(k) && !e.repeat) { if (!seen) return; rate(Number(k) as RatingValue); }
    else if (k === 'escape') { if (rated.length) setEnded(true); else void go('/today'); }
    else return;
    e.preventDefault();
  };
  // Before the first paint, so that no early key press is lost.
  useLayoutEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, []);

  const live = <p aria-live="assertive" className="sr-only" data-testid="announce">{say}</p>;
  if (!card || !item || !f || !preview || ended) {
    if (rated.length) return <>{live}<Summary rated={rated} settled={writes.current} settings={settings} left={queue.counts.total} waiting={queue.waiting[0]?.unit.due ?? null} onUndo={undo} onMore={again} /></>;
    if (!model.current.cards.length) return <div className="page">{live}<Empty title="You have no cards yet" action={<><ButtonLink to="/materials/add">Add material</ButtonLink><ButtonLink to="/decks?new=1" variant="line">Write cards</ButtonLink></>}>Recall can suggest cards from your files, or you can write them yourself.</Empty></div>;
    return <div className="page">{live}<Empty title="Nothing is due" action={<><ButtonLink to="/today">Go to Today</ButtonLink>{deckId && <ButtonLink to="/review" variant="line" reloadDocument={false}>Review all decks</ButtonLink>}</>}>{queue.waiting.length ? `The next card comes back in ${formatInterval(queue.waiting[0]!.unit.due - now())}.` : queue.held.fresh ? `You have met your limit of ${settings.newPerDay} new cards for today. You can change it in Settings.` : 'You have reviewed everything that is scheduled for today.'}</Empty></div>;
  }
  const total = rated.length + queue.counts.total + queue.waiting.filter((w) => w.unit.due < now() + 20 * 60_000).length;
  return (
    <div className="mx-auto flex h-dvh max-w-5xl flex-col px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-8 md:pt-5 md:pb-8">
      {live}
      <h1 className="sr-only">Review</h1>
      <header className="flex items-center gap-3">
        <IconButton icon={Close} label="End session" onClick={() => { if (rated.length) setEnded(true); else void go('/today'); }} className="-ml-2" />
        <Segments value={rated.length} max={Math.max(1, total)} label="Cards reviewed" className="min-w-0 flex-1" cap={30} />
        <span className="t-fig min-w-8 text-right" title={`${total - rated.length} left`}>{total - rated.length}<span className="sr-only"> cards left</span></span>
        <IconButton icon={Undo} label="Undo last rating" aria-keyshortcuts="u" disabled={!rated.length} onClick={undo} />
        <Menu label="Card options" items={[{ label: 'Edit card', icon: Edit, run: () => { void go(`/decks/${card.deckId}/cards/${card.id}`); } }, { label: 'Suspend card', icon: Pause, run: suspend }]} />
      </header>
      <div className="stage relative my-4 min-h-0 flex-1 md:mx-auto md:my-6 md:w-full md:max-w-3xl">
        <span aria-hidden className={cx('absolute inset-x-6 -bottom-2 h-24 rounded-block opacity-60', deck ? BLOCK[deck.color] : 'bg-sunken')} />
        <AnimatePresence initial={false}>
          <Slab key={turn} card={card} q={f.q} a={f.a} side={side} seen={seen} color={deck ? BLOCK[deck.color] : 'bg-sunken'} exit={exit} onFlip={flip} onSwipe={(r, way) => rate(r, way)} />
        </AnimatePresence>
      </div>
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-3 flex min-h-7 items-center justify-between gap-3 text-sm text-ink-2"><span className="min-w-0 truncate">{deck?.title}{item.unit.state === 0 && ', new card'}</span>{seen && card.source && <SourceButton source={card.source} className="max-w-52 shrink-0" />}</div>
        {seen ? (
          <div role="group" aria-label="How well did you know it?" className="grid grid-cols-4 gap-1.5 md:gap-3">
            {RATINGS.map((r) => <button key={r.value} type="button" data-rating={r.value} aria-keyshortcuts={String(r.value)} onClick={() => rate(r.value)} className={cx('flex h-18 flex-col items-center justify-center rounded-card text-block transition-transform duration-100 hover:-translate-y-0.5 active:translate-y-0.5 md:h-20', TONE[r.value])}><span className="font-display text-lg leading-tight font-bold md:text-xl">{r.label}</span><span className="text-sm leading-tight tabular-nums">{formatInterval(preview[r.value])}</span></button>)}
          </div>
        ) : <Button data-flip size="lg" full className="!h-18 md:!h-20" onClick={flip} aria-keyshortcuts="Space">Show answer</Button>}
        <p className="mt-3 hidden text-center text-sm text-ink-2 pointer-fine:block">Space flips the card, 1 to 4 rate it, U takes back a rating</p>
      </div>
    </div>
  );
}

/** Lets a card that was let go swing back. Stops when a finger takes it again. */
function settle(x: MotionValue<number>) {
  let speed = 0, last = performance.now(), at = x.get();
  const step = (t: number) => {
    if (x.get() !== at) return;
    const dt = Math.min(0.032, Math.max(0.001, (t - last) / 1000)); last = t;
    speed += (-420 * at - 34 * speed) * dt; at += speed * dt;
    if (Math.abs(at) < 0.4 && Math.abs(speed) < 8) { x.set(0); return; }
    x.set(at); requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

type FaceData = { text: string; image: string | null };
interface SlabProps { card: Card; q: FaceData; a: FaceData; side: 'front' | 'back'; seen: boolean; color: string; exit: { current: { x: number; y: number } }; onFlip: () => void; onSwipe: (r: RatingValue, way: { x: number; y: number }) => void; ref?: React.Ref<HTMLDivElement> }
/** One card. The one that leaves is a separate element, so the next card can be used while it is still in the air. */
function Slab({ q, a, side, seen, color, exit, onFlip, onSwipe }: SlabProps) {
  const x = useMotionValue(0), rotate = useTransform(x, [-300, 300], [-9, 9]), rotateY = useTransform(x, [-300, 300], [-16, 16]), bad = useTransform(x, [-SWIPE, -24], [1, 0]), good = useTransform(x, [24, SWIPE], [0, 1]), dragged = useRef(false);
  const still = reducedMotion();
  const hand = useRef<{ id: number; x: number; y: number; from: number; seenAt: number; last: number; speed: number; held: boolean } | null>(null);
  const down = (e: ReactPointerEvent) => { if (seen && !still && e.isPrimary && e.button === 0) hand.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: x.get(), seenAt: e.timeStamp, last: e.clientX, speed: 0, held: false }; };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const h = hand.current; if (!h || h.id !== e.pointerId) return;
    const dx = e.clientX - h.x;
    if (!h.held) {
      // A finger that goes up or down scrolls the card, and a mouse that selects text is left alone.
      if (Math.abs(e.clientY - h.y) > 10 && Math.abs(dx) < Math.abs(e.clientY - h.y)) { hand.current = null; return; }
      if (Math.abs(dx) < 6) return;
      h.held = true; dragged.current = true; e.currentTarget.setPointerCapture(e.pointerId);
    }
    const dt = e.timeStamp - h.seenAt; if (dt > 0) { h.speed = 0.6 * ((e.clientX - h.last) / dt) * 1000 + 0.4 * h.speed; h.last = e.clientX; h.seenAt = e.timeStamp; }
    x.set(h.from + dx);
  };
  const up = (e: ReactPointerEvent) => {
    const h = hand.current; hand.current = null; if (!h?.held) return;
    setTimeout(() => { dragged.current = false; }, 0);
    const dx = e.clientX - h.x, fast = e.timeStamp - h.seenAt < 80 && Math.abs(h.speed) > 600 && Math.sign(h.speed) === Math.sign(dx);
    if (e.type === 'pointerup' && (Math.abs(dx) > SWIPE || (fast && Math.abs(dx) > 36))) onSwipe(dx > 0 ? 3 : 1, { x: Math.sign(dx) * 460, y: (e.clientY - h.y) * 0.4 });
    else settle(x);
  };
  return (
    <m.div data-testid="slab" className="absolute inset-0 touch-pan-y [transform-style:preserve-3d]" style={{ x, rotate, rotateY }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      variants={{ away: () => ({ x: exit.current.x, y: exit.current.y, opacity: 0, transition: { duration: 0.26, ease: [0.3, 0, 0.7, 1] } }) }} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit="away" transition={{ duration: 0.18 }}>
      <div className="slab size-full" data-side={side} onClick={(e) => { if (dragged.current || (e.target as HTMLElement).closest('a, button') || getSelection()?.toString()) return; onFlip(); }}>
        <span aria-hidden className={cx('slab-core', color)} />
        <CardSide name="front" on={side === 'front'} {...q} />
        <CardSide name="back" on={side === 'back'} {...a} />
      </div>
      <m.span aria-hidden style={{ opacity: bad }} className="t-h2 pointer-events-none absolute top-5 right-5 rounded-full bg-coral px-4 py-1.5 text-block [transform:translateZ(8px)]">Again</m.span>
      <m.span aria-hidden style={{ opacity: good }} className="t-h2 pointer-events-none absolute top-5 left-5 rounded-full bg-sage px-4 py-1.5 text-block [transform:translateZ(8px)]">Good</m.span>
    </m.div>
  );
}
function CardSide({ name, on, text, image }: FaceData & { name: 'front' | 'back'; on: boolean }) {
  return <div data-face={name} aria-hidden={!on} inert={!on} className={cx('slab-face absolute inset-0 flex touch-pan-y overflow-y-auto overscroll-contain rounded-block border border-line bg-raised p-6 shadow-lift md:p-12', `slab-${name}`)}><Face text={text} image={image} className="m-auto" /></div>;
}
