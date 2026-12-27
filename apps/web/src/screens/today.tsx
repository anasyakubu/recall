import { addDays, dueForecast, formatDuration, plural, studyDay, todayStats, annotateLogs, weekday, type Deck, type JobView, type Material } from '@recall/shared';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../app/root';
import { db } from '../data/db';
import { useDrafts, useMaterials, useOnline, useStudy, type Study } from '../data/hooks';
import { dismissJob, isRunning, kindName, resultLink, resultText, retryJob, useJobs } from '../data/jobs';
import { syncNow, useSync } from '../data/sync';
import { isReading } from '../data/uploads';
import { messageOf } from '../lib/api';
import { BLOCK, cx } from '../lib/cx';
import { dayName, dueText } from '../lib/format';
import { Close, Next, Plus } from '../ui/icons';
import { Button, ButtonLink, IconButton, Loading, Note, PageHead, Pulse, Segments, Strip } from '../ui/kit';
import { toast } from '../ui/toast';

export default function Today() {
  useTitle('Today');
  const study = useStudy(), materials = useMaterials(), drafts = useDrafts(), jobs = useJobs(), { ready, phase, error } = useSync(), online = useOnline();
  const logs = useLiveQuery(() => db().log.toArray(), []);
  const stats = useMemo(() => (study && logs ? todayStats(annotateLogs(logs, study.settings), study.settings, study.at) : null), [study, logs]);
  if (!study || !stats || !materials || !drafts) return <Loading />;
  if (!ready && !study.cards.length) return phase === 'failed' || phase === 'offline'
    ? <div className="page"><PageHead title="Today" /><Note tone="error" action={<Button size="sm" onClick={() => { void syncNow(); }}>Try again</Button>}>{online ? error || 'Recall could not load your decks.' : 'You are offline, and your decks have not been downloaded to this device yet.'}</Note></div>
    : <Loading label="Getting your decks" />;
  const { queue, cards } = study, total = queue.counts.total, waiting = queue.waiting.length;
  const byDeck = study.decks.map((d) => ({ deck: d, due: queue.items.filter((i) => i.deckId === d.id).length })).filter((x) => x.due).sort((a, b) => b.due - a.due);
  const active = jobs.filter((j) => isRunning(j) || j.status === 'failed');
  const reading = materials.filter((m) => isReading(m) || m.status === 'failed' || (m.status === 'ready' && !m.ocrReviewed));
  const isNew = !cards.length;
  return (
    <div className="mx-auto max-w-[80rem] md:px-8 md:pt-6">
      <section aria-labelledby="now" className={cx('relative overflow-hidden px-4 py-8 md:rounded-block md:p-12', total || isNew ? 'bg-sun text-block' : 'bg-sunken')}>
        <div className="relative z-1 flex min-h-[46dvh] flex-col justify-between gap-10 md:min-h-[22rem]">
          <Headline study={study} isNew={isNew} />
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-2 sm:flex-row">
              {isNew ? <><ButtonLink to="/materials/add" size="lg" variant="block" icon={Plus}>Add material</ButtonLink><ButtonLink to="/decks?new=1" size="lg" variant="blockLine">Write cards</ButtonLink></>
                : total ? <ButtonLink to="/review" size="lg" variant="block" iconEnd={Next}>Start review</ButtonLink>
                  : waiting ? <ButtonLink to="/review" size="lg" iconEnd={Next}>Continue learning</ButtonLink> : <><ButtonLink to="/materials/add" size="lg" icon={Plus}>Add material</ButtonLink><ButtonLink to="/quizzes/new" size="lg" variant="line">Take a quiz</ButtonLink></>}
            </div>
            {!isNew && (
              <dl className="grid w-full grid-cols-2 gap-x-10 gap-y-5 lg:w-auto lg:min-w-80">
                <div className="col-span-full"><dt className="mb-2 flex justify-between text-sm font-semibold"><span>Goal for today</span><span className="tabular-nums">{stats.reviews} of {stats.goal}</span></dt><dd><Segments value={stats.reviews} max={stats.goal} label="Goal for today" on={total ? 'bg-block' : 'bg-ink'} off={total ? 'bg-block/20' : 'bg-line'} cap={20} /></dd></div>
                <Fact name="Streak" value={plural(stats.streak.current, 'day')} /><Fact name="Studied today" value={formatDuration(stats.timeMs)} />
              </dl>
            )}
          </div>
        </div>
      </section>
      <div className="grid gap-x-12 gap-y-10 px-4 py-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:px-0 md:py-12">
        {(drafts.length > 0 || active.length > 0 || reading.length > 0) && (
          <section aria-labelledby="wip" className="md:col-span-full"><h2 id="wip" className="t-h2 mb-4">Waiting for you</h2><ul className="divide-y divide-line border-y border-line">
            {drafts.length > 0 && <Row to="/drafts" title={`${plural(drafts.length, 'suggested card')} to check`} note="Keep the good ones. Nothing is added until you do." action="Check cards" />}
            {active.map((j) => <JobRow key={j.id} job={j} />)}
            {reading.map((m) => <Reading key={m.id} m={m} />)}
          </ul></section>
        )}
        {isNew ? <HowItWorks /> : <>
          <section aria-labelledby="decks"><h2 id="decks" className="t-h2 mb-4">{byDeck.length ? 'Due by deck' : 'Your decks'}</h2>
            <ul className="space-y-2">{(byDeck.length ? byDeck : study.decks.slice(0, 5).map((deck) => ({ deck, due: 0 }))).map(({ deck, due }) => <DeckRow key={deck.id} deck={deck} due={due} />)}</ul></section>
          <Forecast study={study} />
        </>}
      </div>
    </div>
  );
}
const Fact = ({ name, value }: { name: string; value: string }) => <div><dt className="text-sm">{name}</dt><dd className="t-fig text-2xl">{value}</dd></div>;

function Headline({ study, isNew }: { study: Study & { at: number; queue: ReturnType<typeof useStudy> extends infer T ? T extends { queue: infer Q } ? Q : never : never }; isNew: boolean }) {
  const { queue, settings, at } = study, { total, fresh } = queue.counts;
  const next = queue.waiting[0]?.unit.due ?? Math.min(...study.cards.filter((c) => !c.suspended && study.deckIds.has(c.deckId)).flatMap((c) => c.units.filter((u) => u.state !== 0 && u.due > at).map((u) => u.due)));
  if (isNew) return <div><h1 id="now" className="t-display max-w-[13ch]">What are you learning?</h1><p className="mt-5 max-w-[46ch] text-lg">Add a lecture, a chapter or a photo of your notes. Recall suggests the cards, you keep the ones you want.</p></div>;
  if (total) return <div><h1 id="now" className="t-display max-w-[12ch]">{plural(total, 'card is', 'cards are')} ready</h1><p className="mt-5 text-lg">About {formatDuration(Math.max(60_000, total * 9000))}{fresh ? `. ${plural(fresh, 'of them is new', 'of them are new')}` : ''}.</p></div>;
  return <div><h1 id="now" className="t-display max-w-[14ch]">{queue.held.fresh || queue.held.review ? 'That is enough for today' : 'You are up to date'}</h1><p className="mt-5 max-w-[52ch] text-lg text-ink-2">{Number.isFinite(next) ? `Your next card is due ${dueText(next, at, settings)}.` : 'Nothing is scheduled yet.'}{queue.held.fresh ? ` ${plural(queue.held.fresh, 'new card')} will wait: your limit is ${settings.newPerDay} a day.` : ''}</p></div>;
}
function DeckRow({ deck, due }: { deck: Deck; due: number }) {
  return <li><Link to={due ? `/review?deck=${deck.id}` : `/decks/${deck.id}`} className="group flex min-h-16 items-center gap-4 rounded-card pr-4 transition-colors duration-100 hover:bg-sunken"><span aria-hidden className={cx('h-14 w-10 shrink-0 rounded-control transition-transform duration-200 ease-base group-hover:-rotate-6', BLOCK[deck.color])} /><span className="min-w-0 flex-1 truncate font-semibold">{deck.title}</span>{due > 0 && <span className="t-fig text-xl">{due}<span className="sr-only"> due</span></span>}<Next size={18} aria-hidden className="text-ink-3" /></Link></li>;
}
/** The coming week, drawn as piles of cards. */
function Forecast({ study: { cards, settings, at, deckIds } }: { study: Study & { at: number } }) {
  const days = dueForecast(cards.filter((c) => deckIds.has(c.deckId)), settings, at, 7), max = Math.max(1, ...days.map((d) => d.due)), sum = days.reduce((n, d) => n + d.due, 0);
  const reminder = settings.reminders.enabled && settings.reminders.days.includes(weekday(addDays(studyDay(at, settings.timezone, settings.dayRollover), 1)));
  return (
    <section aria-labelledby="week"><h2 id="week" className="t-h2 mb-4">The next seven days</h2>
      {sum ? <ol className="grid h-44 grid-cols-7 items-end gap-2">{days.map((d, i) => <li key={d.day} className="flex h-full flex-col justify-end gap-1.5 text-center"><span className="t-fig text-sm">{d.due || ''}</span><span aria-hidden className={cx('rounded-control', i ? 'bg-cobalt' : 'bg-ink', !d.due && 'opacity-15')} style={{ height: `${Math.max(4, (d.due / max) * 100)}%` }} /><span className="text-xs whitespace-nowrap text-ink-2">{i ? dayName(d.day) : <><span className="md:max-lg:hidden">Today</span><span aria-hidden className="hidden md:max-lg:inline">Now</span></>}<span className="sr-only">: {plural(d.due, 'card')} due</span></span></li>)}</ol>
        : <p className="text-ink-2">{cards.some((c) => c.units.some((u) => u.state > 0)) ? 'No card is due in the next seven days.' : 'Cards show up here once you have reviewed them for the first time.'}</p>}
      {reminder && <p className="mt-4 text-sm text-ink-2">You will get a reminder at {settings.reminders.time} if something is due.</p>}
    </section>
  );
}
function Row({ to, title, note, action }: { to: string; title: string; note: string; action: string }) {
  return <li className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4"><div className="min-w-0 flex-1 basis-60"><p className="truncate font-semibold">{title}</p><p className="text-sm text-ink-2">{note}</p></div><ButtonLink to={to} size="sm">{action}</ButtonLink></li>;
}
export function JobRow({ job }: { job: JobView }) {
  const online = useOnline();
  if (job.status === 'done') return <Row to={resultLink(job)} title={resultText(job)} note={kindName(job)} action="Open" />;
  const failed = job.status === 'failed';
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1 basis-60"><p className="font-semibold">{kindName(job)} {failed ? 'did not finish' : 'in the making'}</p><p className={cx('text-sm', failed ? 'text-danger' : 'text-ink-2')}>{failed ? job.error?.message : job.progress.total > 1 ? `Section ${Math.min(job.progress.done + 1, job.progress.total)} of ${job.progress.total}. You can leave this page.` : 'Usually under a minute. You can leave this page.'}</p></div>
      {failed ? <>{job.error?.retryable !== false && <Button size="sm" disabled={!online} onClick={() => { void retryJob(job.id).catch((e: unknown) => toast({ text: messageOf(e), tone: 'error' })); }}>Try again</Button>}<IconButton icon={Close} label="Dismiss" onClick={() => { void dismissJob(job.id); }} /></> : job.progress.total > 1 ? <Segments value={job.progress.done} max={job.progress.total} label="Sections finished" className="w-40" on="bg-cobalt" /> : <Pulse className="text-cobalt" />}
    </li>
  );
}
function Reading({ m }: { m: Material }) {
  if (isReading(m)) return <li className="flex items-center gap-6 py-4"><div className="min-w-0 flex-1"><p className="truncate font-semibold">{m.title}</p><p className="text-sm text-ink-2">Reading{m.progress && m.progress.total > 1 ? `, ${m.progress.done} of ${m.progress.total}` : ''}</p></div><Pulse className="text-cobalt" /></li>;
  return m.status === 'failed' ? <Row to={`/materials/${m.id}`} title={m.title} note={m.error?.message ?? 'This file could not be read.'} action="See options" /> : <Row to={`/materials/${m.id}`} title={m.title} note="Recall recognized text in pictures here. Check it before making cards." action="Check text" />;
}
/** For someone with no cards yet: what the next minutes look like, as one line of widening gaps. */
function HowItWorks() {
  return (
    <section aria-labelledby="how" className="md:col-span-full"><h2 id="how" className="t-h2">How it works from here</h2>
      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[auto_1fr] lg:items-center lg:gap-14"><Strip gaps={[0, 0.1, 0.35, 0.9, 1.9]} className="h-20 text-[min(5rem,14vw)] md:h-32 md:text-[5rem]" bar="bg-cobalt" />
        <p className="max-w-prose text-lg text-ink-2">A card you know well comes back after a day, then a few days, then weeks. One you forget comes back in minutes. You only spend time on what you are about to lose.</p></div></section>
  );
}
