import { useInView } from 'motion/react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../../app/root';
import { cx } from '../../lib/cx';
import { reducedMotion } from '../../lib/theme';
import { Next } from '../../ui/icons';
import { ButtonLink, Logo, Segments } from '../../ui/kit';
import { MOMENTS } from './moments';

const Hero3d = lazy(() => import('./hero3d'));

export default function Landing() {
  useTitle('');
  return (
    <>
      <a href="#main" className="sr-only z-50 rounded-full bg-ink px-5 py-3 font-semibold text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <main id="main"><Hero /><FromPage /><Anywhere /><Close /></main>
      <footer className="mx-auto flex max-w-[84rem] flex-wrap items-center justify-between gap-4 px-5 py-8 md:px-10"><Logo className="!text-xl" /><nav aria-label="Footer" className="flex gap-6 font-medium"><Link to="/privacy" className="hover:underline">Privacy</Link><Link to="/sign-in" className="hover:underline">Sign in</Link></nav></footer>
    </>
  );
}

const webgl = () => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } };
/** Three steps of the same scene. The words change with the cards. */
const STEPS = [
  { at: 0.14, title: 'Today you meet a card', text: 'You answer it in your head, turn it over and say how well you knew it.' },
  { at: 0.42, title: 'Tomorrow it comes back', text: 'Just before you would forget it. If you still know it, the next gap is longer.' },
  { at: 0.72, title: 'Then in weeks, then in months', text: 'Six short looks over two months do more than one long night.' },
];

function Hero() {
  const track = useRef<HTMLDivElement>(null), progress = useRef(0), [mode, setMode] = useState<'wait' | '3d' | 'still'>('wait'), [step, setStep] = useState(-1), [ready, setReady] = useState(false);
  useEffect(() => {
    if (reducedMotion() || !webgl()) { setMode('still'); return; }
    // The text comes first. The scene loads once the page has settled.
    const t = setTimeout(() => setMode('3d'), 300);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (mode !== '3d') return;
    const read = () => { const el = track.current; if (!el) return; const p = Math.min(1, Math.max(0, -el.getBoundingClientRect().top / (el.offsetHeight - innerHeight))); progress.current = p; setStep(STEPS.findLastIndex((s) => p >= s.at)); };
    read(); addEventListener('scroll', read, { passive: true }); addEventListener('resize', read);
    return () => { removeEventListener('scroll', read); removeEventListener('resize', read); };
  }, [mode]);
  const still = mode === 'still';
  return (
    <div ref={track} className={cx('relative bg-sun text-block', !still && 'h-[380dvh] motion-reduce:h-auto')}>
      <div className={cx('flex flex-col overflow-hidden', still ? 'min-h-dvh' : 'sticky top-0 h-dvh motion-reduce:relative motion-reduce:h-auto motion-reduce:min-h-dvh')}>
        <header className="relative z-2 mx-auto flex w-full max-w-[84rem] items-center justify-between px-5 py-4 md:px-10 md:py-6"><Logo /><ButtonLink to="/sign-in" variant="blockLine" size="sm" className="!h-10 md:!h-11 md:!px-5">Sign in</ButtonLink></header>
        <div className="relative z-1 mx-auto w-full max-w-[84rem] px-5 md:px-10">
          <div inert={step >= 0} className={cx('transition duration-300 ease-out', step >= 0 && '-translate-y-6 opacity-0')}>
            <h1 className="mt-[3dvh] max-w-[9ch] font-display text-[clamp(3.4rem,min(12.5vw,17dvh),10rem)] leading-[0.88] font-extrabold tracking-[-0.03em]">Remember what you study</h1>
            <div className="mt-6 flex max-w-xl flex-col items-start gap-5 md:mt-8"><p className="max-w-[34ch] text-lg font-medium md:text-xl">Recall turns your lectures, chapters and notes into flashcards, and shows each one right before you would forget it.</p><ButtonLink to="/sign-up" variant="block" size="lg" iconEnd={Next}>Start free</ButtonLink></div>
          </div>
          {!still && <div aria-live="off" className="absolute inset-x-5 top-[3dvh] md:inset-x-10">{STEPS.map((s, i) => <div key={s.title} aria-hidden={step !== i} className={cx('absolute max-w-xl transition duration-300 ease-out', step === i ? '' : i < step ? '-translate-y-6 opacity-0' : 'translate-y-6 opacity-0')}><p className="t-display !text-[clamp(2.25rem,5.5vw,4.75rem)]">{s.title}</p><p className="mt-4 max-w-[38ch] text-lg font-medium md:text-xl">{s.text}</p></div>)}</div>}
        </div>
        {still ? <Still /> : <div className={cx('absolute inset-0 transition-opacity duration-500 motion-reduce:hidden', ready ? 'opacity-100' : 'opacity-0')} aria-hidden>{mode === '3d' && <Suspense fallback={null}><Hero3d progress={progress} area={track as RefObject<HTMLElement>} onReady={() => setReady(true)} onFail={() => { setMode('still'); setStep(-1); }} /></Suspense>}</div>}
      </div>
    </div>
  );
}
/** The same idea without movement: one card at six moments, with the gaps between them drawn to widen. */
function Still() {
  return (
    <figure data-testid="still" className="mx-auto mt-auto w-full max-w-[84rem] px-5 pt-14 pb-10 md:px-10">
      <div className="flex items-end">{MOMENTS.map((x, i) => <div key={x.label} className="min-w-0 flex-[1_1_0]" style={{ marginLeft: `${x.space}%` }}><span className={cx('block aspect-[3/4] rounded-[14%/10.5%] border-2 border-block bg-white p-[10%]', i % 2 ? '-rotate-2' : 'rotate-1')}><span className="block h-[5%] rounded-full bg-block" /><span className="mt-[12%] block h-[5%] w-2/3 rounded-full bg-block/40" /></span></div>)}</div>
      <div className="mt-3 flex">{MOMENTS.map((x) => <span key={x.label} className="min-w-0 flex-[1_1_0] text-xs font-semibold sm:text-base" style={{ marginLeft: `${x.space}%` }}>{x.label}</span>)}</div>
      <figcaption className="mt-6 max-w-[52ch] font-medium">One card over two months. Each time you remember it, the gap grows.</figcaption>
    </figure>
  );
}

/** A real trail from a sentence to a card to a question. Pointing at one part lights up where it came from. */
function FromPage() {
  const [flipped, setFlipped] = useState(false), [picked, setPicked] = useState<string | null>(null);
  return (
    <section className="mx-auto max-w-[84rem] px-5 py-20 md:px-10 md:py-32" aria-labelledby="trail">
      <h2 id="trail" className="t-display max-w-[16ch] !text-[clamp(2.25rem,5.5vw,4.5rem)]">Every card knows its page</h2>
      <p className="mt-5 max-w-[52ch] text-lg text-ink-2">Upload a PDF, slides, a Word document or a photo of your notes. Recall suggests cards and quizzes, and each one links back to the sentence it came from. You decide what to keep.</p>
      <div className="mt-12 grid items-start md:mt-16 md:grid-cols-[minmax(0,7fr)_4rem_minmax(0,5fr)] lg:grid-cols-[minmax(0,7fr)_7rem_minmax(0,5fr)]">
        <article className="rounded-block bg-sunken p-6 md:p-10" aria-label="A page of study material"><p className="mb-4 text-sm font-semibold text-ink-2">Cell biology, page 12</p><h3 className="t-h2 mb-3">Moving across the membrane</h3>
          <div className="space-y-4 text-lg leading-relaxed"><p>Small molecules can slip through the membrane on their own. <mark className="rounded-[4px] bg-sun px-0.5 text-block">Osmosis is the movement of water from a dilute solution to a more concentrated one, through a partially permeable membrane.</mark> No energy is needed.</p><p>Active transport works the other way. Carrier proteins use energy from respiration to move ions against the gradient, which is how root hairs take in minerals from the soil.</p></div></article>
        <svg viewBox="0 0 100 300" preserveAspectRatio="none" aria-hidden className="hidden h-80 w-full self-center md:block"><path d="M0 120 C60 120 40 60 100 60 M0 120 C60 120 40 255 100 255" fill="none" stroke="var(--cobalt)" strokeWidth="3" vectorEffect="non-scaling-stroke" /></svg>
        <span aria-hidden className="mx-auto h-10 w-[3px] bg-cobalt md:hidden" />
        <div className="space-y-6 md:space-y-10">
          <div className="stage h-60 md:h-64"><button type="button" onClick={() => setFlipped(!flipped)} aria-label={flipped ? 'Answer: osmosis. Turn the card over' : 'Question: What is the movement of water through a partially permeable membrane called? Turn the card over'} className="slab block size-full rounded-block text-left" data-side={flipped ? 'back' : 'front'}><span className="slab-core bg-lilac" />
            <Side name="front"><span className="t-h2 !text-[1.6rem]">What is the movement of water through a partially permeable membrane called?</span><span className="text-sm text-ink-2">Tap to turn</span></Side><Side name="back"><span className="t-h1">Osmosis</span><span className="w-fit rounded-[7px] rounded-bl-none bg-cobalt-soft px-2 py-0.5 text-sm font-semibold text-cobalt">Page 12</span></Side></button></div>
          <fieldset className="rounded-block bg-sky p-6 text-block"><legend className="float-left mb-4 t-h3">Which of these needs energy?</legend><div className="clear-both space-y-2">{['Osmosis', 'Active transport'].map((o) => { const right = o === 'Active transport', on = picked === o; return <button key={o} type="button" aria-pressed={on} onClick={() => setPicked(o)} className={cx('flex min-h-12 w-full items-center rounded-card px-4 text-left font-semibold transition-colors duration-100', on ? (right ? 'bg-sage' : 'bg-coral') : 'bg-white hover:bg-white/80')}>{o}</button>; })}</div><p role="status" className="mt-3 min-h-6 text-sm font-medium">{picked === null ? '' : picked === 'Osmosis' ? 'Not quite. Osmosis needs no energy, see page 12.' : 'Right. Carrier proteins use energy from respiration.'}</p></fieldset>
        </div>
      </div>
    </section>
  );
}
const Side = ({ name, children }: { name: 'front' | 'back'; children: ReactNode }) => <span className={cx('slab-face absolute inset-0 flex flex-col justify-between rounded-block border border-line bg-raised p-6 shadow-lift', `slab-${name}`)}>{children}</span>;

function Anywhere() {
  const ref = useRef<HTMLDivElement>(null), seen = useInView(ref, { once: true, amount: 0.6 }), [n, setN] = useState(0);
  useEffect(() => { if (!seen) return; if (reducedMotion()) { setN(20); return; } const i = setInterval(() => setN((x) => { if (x >= 20) clearInterval(i); return Math.min(20, x + 1); }), 70); return () => clearInterval(i); }, [seen]);
  return (
    <section className="px-3 md:px-6" aria-labelledby="offline"><div className="mx-auto max-w-[96rem] rounded-block bg-block px-5 py-16 text-white md:px-16 md:py-28"><div className="mx-auto grid max-w-[78rem] gap-12 lg:grid-cols-2 lg:items-end">
      <div><h2 id="offline" className="t-display !text-[clamp(2.25rem,5.5vw,4.5rem)]">No signal, no problem</h2><p className="mt-6 max-w-[46ch] text-lg text-white/80">Your decks live on your device. Review on the train, write a card in a basement lecture hall, take a quiz on a plane. Everything syncs when you are back online, and nothing is counted twice.</p></div>
      <div ref={ref}><Segments value={n} max={20} label="Reviews synced" cap={20} on="bg-sage" off="bg-white/20" className="!h-16 !gap-1.5 md:!h-24" /><p className="mt-4 flex justify-between font-semibold"><span>20 reviews done offline</span><span className="tabular-nums">{n >= 20 ? 'All synced' : `${n} synced`}</span></p></div>
    </div></div></section>
  );
}
function Close() {
  return <section className="mx-auto flex max-w-[84rem] flex-col items-start gap-8 px-5 py-20 md:flex-row md:items-end md:justify-between md:px-10 md:py-32"><div><h2 className="t-display max-w-[14ch] !text-[clamp(2.5rem,7vw,5.5rem)]">Start with tonight’s reading</h2><p className="mt-5 max-w-[46ch] text-lg text-ink-2">One file is enough. You will have cards to review in a few minutes.</p></div><ButtonLink to="/sign-up" size="lg" iconEnd={Next}>Create your account</ButtonLink></section>;
}
