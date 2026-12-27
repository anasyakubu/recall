import { addDays, dueForecast, formatDuration, hardestCards, MATURE_DAYS, maturity, MIN_RETENTION_SAMPLE, plural, quizScores, retentionByWeek, reviewsPerDay, studyDay, suggestAction, todayStats, trueRetention, weekday, type AnnotatedLog, type Deck, type DeckAction } from '@recall/shared';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTitle } from '../app/root';
import { useAttempts, useHistory, useQuizzes, useStudy, type Study } from '../data/hooks';
import { plain } from '../data/store';
import { BLOCK, cx } from '../lib/cx';
import { dayMonth, dueText, percent, shortDate } from '../lib/format';
import { Bars, Chart, Heatmap, Line, Stacked } from '../ui/charts';
import { ButtonLink, Choices, Empty, Loading, PageHead, Segments } from '../ui/kit';

const TooLittle = ({ title, children }: { title: string; children: ReactNode }) => <section className="min-w-0"><h2 className="t-h2">{title}</h2><p className="mt-2 max-w-prose rounded-card bg-sunken p-5 text-ink-2">{children}</p></section>;

export default function Statistics() {
  useTitle('Statistics');
  const study = useStudy(), history = useHistory(), attempts = useAttempts(), quizzes = useQuizzes(), [span, setSpan] = useState(30);
  const d = useMemo(() => {
    if (!study || !history || !attempts) return null;
    const { settings, at } = study, { logs } = history, today = studyDay(at, settings.timezone, settings.dayRollover), cards = study.cards.filter((c) => study.deckIds.has(c.deckId));
    // The heatmap starts on a Monday, half a year back.
    const back = 25 * 7 + ((weekday(today) + 6) % 7) + 1;
    return { today, cards, now: todayStats(logs, settings, at), all: trueRetention(logs), weeks: retentionByWeek(logs, today, 12), days: reviewsPerDay(logs, today, Math.max(90, back)), back, forecast: dueForecast(cards, settings, at, 30), mature: maturity(cards), scores: quizScores(attempts).slice(-12) };
  }, [study, history, attempts]);
  if (!study || !history || !d || !quizzes) return <Loading />;
  const { settings } = study, { logs } = history, due = study.queue.counts.total;
  if (!logs.length && !d.scores.length) return <div className="page"><PageHead title="Statistics" /><Empty title="Nothing to measure yet" action={due ? <ButtonLink to="/review">Start review</ButtonLink> : <ButtonLink to="/materials/add">Add material</ButtonLink>}>After your first review you will see what you did today. Memory figures need about {MIN_RETENTION_SAMPLE} repeated reviews, so give them a week or two.</Empty></div>;
  const days = d.days.slice(-span), sum = days.reduce((n, x) => n + x.reviews, 0), active = days.filter((x) => x.reviews).length, weeks = d.weeks.filter((w) => w.rate !== null), heat = d.days.slice(-d.back), next30 = d.forecast.reduce((n, x) => n + x.due, 0);
  return (
    <div className="page space-y-14">
      <PageHead title="Statistics" />
      <section aria-label="Today" className="!-mt-2 rounded-block bg-sunken p-5 md:p-8"><h2 className="t-h2 mb-5">Today</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-[repeat(4,auto)_minmax(12rem,1fr)] md:gap-x-10">{([['Done', String(d.now.reviews)], ['Due now', String(due)], ['Time', formatDuration(d.now.timeMs)], ['Streak', plural(d.now.streak.current, 'day')]] as const).map(([k, v]) => <div key={k}><dt className="text-sm text-ink-2">{k}</dt><dd className="t-fig text-3xl whitespace-nowrap">{v}</dd></div>)}
          <div className="col-span-2 self-end md:col-span-1"><dt className="mb-2 flex justify-between text-sm"><span className="text-ink-2">Goal</span><span className="font-semibold tabular-nums">{d.now.reviews} of {d.now.goal}</span></dt><dd><Segments value={d.now.reviews} max={d.now.goal} label="Goal for today" cap={20} /></dd></div></dl></section>

      <Chart title="Reviews per day" note={`${plural(sum, 'review')} on ${plural(active, 'day')} in the last ${span} days.`} action={<Choices label="Period" hideLabel options={[{ value: 14, label: '2 weeks' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} value={[span]} onChange={([v]) => setSpan(v!)} />} summary={`Reviews per day for the last ${span} days. ${sum} in total on ${active} days.`} head={['Day', 'Reviews']} rows={[...days].reverse().map((x) => [dayMonth(x.day), String(x.reviews)])}>
        <Bars key={span} highlight={d.today} data={days.map((x, i) => ({ key: x.day, label: dayMonth(x.day), value: x.reviews, text: `${dayMonth(x.day)}: ${plural(x.reviews, 'review')}${x.timeMs ? `, ${formatDuration(x.timeMs)}` : ''}`, ...(i % Math.ceil(span / 4) === 0 && i < span * 0.85 ? { tick: dayMonth(x.day) } : i === span - 1 ? { tick: 'Today' } : {}) }))} />
      </Chart>

      <div className="grid gap-x-14 gap-y-14 lg:grid-cols-2">
        {weeks.length > 1 && d.all.rate !== null ? <Chart title="Do you remember?" note={`Of the cards you had learned before, you remembered ${percent(d.all.rate)}. Recall aims for ${percent(settings.retention)}.`} summary={`Share of learned cards remembered, by week. Overall ${percent(d.all.rate)}, target ${percent(settings.retention)}.`} head={['Week from', 'Remembered']} rows={[...d.weeks].reverse().map((w) => [dayMonth(w.from), w.rate === null ? `Too few reviews (${w.sample})` : `${percent(w.rate)} of ${w.sample}`])}>
          <Line min={0.5} target={settings.retention} targetLabel={`Target ${percent(settings.retention)}`} data={d.weeks.map((w, i) => ({ key: w.from, label: dayMonth(w.from), value: w.rate, text: w.rate === null ? `${dayMonth(w.from)}: too few reviews` : `Week of ${dayMonth(w.from)}: ${percent(w.rate)} of ${w.sample}`, ...(i % 4 === 0 || i === d.weeks.length - 1 ? { tick: i === d.weeks.length - 1 ? 'Now' : dayMonth(w.from) } : {}) }))} />
        </Chart> : <TooLittle title="Do you remember?">{d.all.rate !== null ? `Of the cards you had learned before, you remembered ${percent(d.all.rate)} (${plural(d.all.sample, 'review')}). A line over time needs two weeks with enough reviews.` : `This compares what you knew with the target of ${percent(settings.retention)}. It needs ${MIN_RETENTION_SAMPLE} reviews of cards that came back after a day or more. You have ${d.all.sample}.`}</TooLittle>}
        {next30 ? <Chart title="Coming up" note={`${plural(next30, 'card')} due in the next 30 days, if you add nothing new.`} summary={`Cards due per day for the next 30 days, ${next30} in total.`} head={['Day', 'Cards due']} rows={d.forecast.map((x) => [dayMonth(x.day), String(x.due)])}>
          <Bars highlight={d.today} data={d.forecast.map((x, i) => ({ key: x.day, label: x.day, value: x.due, text: `${i ? dayMonth(x.day) : 'Today'}: ${plural(x.due, 'card')}`, ...(i === 0 ? { tick: 'Today' } : i % 7 === 0 ? { tick: dayMonth(x.day) } : {}) }))} /></Chart> : <TooLittle title="Coming up">No reviewed cards are scheduled in the next 30 days.</TooLittle>}
      </div>

      <Chart title="Your study days" note={`Your longest streak is ${plural(d.now.streak.longest, 'day')}.`} summary={`Reviews on each day of the last 26 weeks. Longest streak ${d.now.streak.longest} days.`} head={['Day', 'Reviews']} rows={heat.filter((x) => x.reviews).reverse().map((x) => [dayMonth(x.day), String(x.reviews)])}>
        <div className="max-w-3xl"><Heatmap max={Math.max(1, ...heat.map((x) => x.reviews))} days={heat.map((x, i) => ({ day: x.day, value: x.reviews, text: `${dayMonth(x.day)}: ${plural(x.reviews, 'review')}`, ...(i % 7 === 0 && Number(x.day.slice(8)) <= 7 && i < heat.length - 14 ? { month: new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' }).format(Date.parse(x.day)) } : {}) }))} /></div>
      </Chart>

      <div className="grid gap-x-14 gap-y-14 lg:grid-cols-2">
        {d.cards.length ? <Chart title="How well you know your cards" summary={`New ${d.mature.fresh}, learning ${d.mature.learning}, young ${d.mature.young}, mature ${d.mature.mature}.`} head={['Stage', 'Cards']} rows={[['New', String(d.mature.fresh)], ['Learning', String(d.mature.learning)], ['Young', String(d.mature.young)], ['Mature', String(d.mature.mature)], ['Suspended', String(d.mature.suspended)]]}>
          <div className="mt-4"><Stacked parts={[{ label: 'New', note: 'Not reviewed yet', value: d.mature.fresh, color: 'var(--heat-1)' }, { label: 'Learning', note: 'Coming back within a day', value: d.mature.learning, color: 'var(--heat-2)' }, { label: 'Young', note: `Coming back within ${MATURE_DAYS} days`, value: d.mature.young, color: 'var(--heat-3)' }, { label: 'Mature', note: `Safe for ${MATURE_DAYS} days or more`, value: d.mature.mature, color: 'var(--heat-4)' }]} /></div></Chart> : <TooLittle title="How well you know your cards">You have no cards yet.</TooLittle>}
        {d.scores.length > 1 ? <Chart title="Quiz scores" note={`Your last ${d.scores.length} quizzes.`} summary={`Quiz scores: ${d.scores.map((s) => percent(s.score)).join(', ')}.`} head={['Quiz', 'Score']} rows={[...d.scores].reverse().map((s, i) => [`${quizzes.find((q) => q.id === s.quizId)?.title ?? 'Deleted quiz'}, ${shortDate(s.completedAt, settings.timezone)} (${d.scores.length - i})`, percent(s.score)])}>
          <Line data={d.scores.map((s, i) => ({ key: s.attemptId, label: '', value: s.score, text: `${quizzes.find((q) => q.id === s.quizId)?.title ?? 'Deleted quiz'}: ${percent(s.score)}`, ...(i === 0 || i === d.scores.length - 1 ? { tick: shortDate(s.completedAt, settings.timezone) } : {}) }))} /></Chart> : <TooLittle title="Quiz scores">{d.scores.length ? `One quiz so far, with ${percent(d.scores[0]!.score)} right. Take another to see how you change.` : 'Take two quizzes to see how your scores change.'}</TooLittle>}
      </div>
      <section aria-labelledby="by-deck"><h2 id="by-deck" className="t-h2 mb-4">By deck</h2>{study.decks.length ? <ul className="divide-y divide-line border-y border-line">{study.decks.map((x) => <DeckLine key={x.id} deck={x} study={study} logs={logs} />)}</ul> : <p className="text-ink-2">You have no decks yet.</p>}</section>
    </div>
  );
}

function DeckLine({ deck, study, logs }: { deck: Deck; study: Study & { at: number; queue: NonNullable<ReturnType<typeof useStudy>>['queue'] }; logs: AnnotatedLog[] }) {
  const cards = study.cards.filter((c) => c.deckId === deck.id), ids = new Set(cards.map((c) => c.id)), mine = logs.filter((l) => ids.has(l.cardId)), retention = trueRetention(mine), hard = hardestCards(cards, mine), due = study.queue.items.filter((i) => i.deckId === deck.id);
  const action = suggestAction({ cards, dueNow: due.filter((i) => i.unit.state !== 0).length, freshAvailable: due.filter((i) => i.unit.state === 0).length, hard: hard.length, retention });
  const next = (a: DeckAction): ReactNode => {
    switch (a.kind) {
      case 'review': return <ButtonLink size="sm" to={`/review?deck=${deck.id}`}>Review {plural(a.count, 'card')}</ButtonLink>;
      case 'learn': return <ButtonLink size="sm" variant="line" to={`/review?deck=${deck.id}`}>Learn {plural(a.count, 'new card')}</ButtonLink>;
      case 'fix': return <ButtonLink size="sm" variant="line" to={`/decks/${deck.id}/cards/${hard[0]!.cardId}`}>Rewrite {plural(a.count, 'hard card')}</ButtonLink>;
      case 'add': return <ButtonLink size="sm" variant="line" to={`/decks/${deck.id}/cards/new`}>Add cards</ButtonLink>;
      case 'rest': return <span className="text-sm text-ink-2">{a.nextDue === null ? 'Nothing to do' : `Rest. Next card ${dueText(a.nextDue, study.at, study.settings)}`}</span>;
    }
  };
  return (
    <li className="py-4"><div className="flex flex-wrap items-center gap-x-6 gap-y-3"><span aria-hidden className={cx('h-10 w-7 shrink-0 rounded-[8px]', BLOCK[deck.color])} /><div className="min-w-0 flex-1 basis-52"><Link to={`/decks/${deck.id}`} className="t-h3 block truncate hover:underline">{deck.title}</Link><p className="text-sm text-ink-2">{plural(cards.length, 'card')}. {retention.rate === null ? 'Too few reviews to say how much you remember' : `You remember ${percent(retention.rate)}`}</p></div>{next(action)}</div>
      {hard.length > 0 && <details className="mt-2 sm:ml-13"><summary className="w-fit cursor-pointer rounded-md text-sm font-medium text-ink-2 hover:text-ink">Hardest cards</summary><ul className="mt-2 space-y-1">{hard.map((h) => <li key={h.cardId} className="flex justify-between gap-4 text-sm"><Link className="link min-w-0 truncate" to={`/decks/${deck.id}/cards/${h.cardId}`}>{plain(cards.find((c) => c.id === h.cardId)?.front ?? '') || 'Picture'}</Link><span className="shrink-0 text-ink-2">Again {h.again} of {h.seen}</span></li>)}</ul></details>}</li>
  );
}
