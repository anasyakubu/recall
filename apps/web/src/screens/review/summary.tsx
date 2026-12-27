import { annotateLogs, DAY_MS, daysBetween, formatDuration, plural, RATINGS, studyDay, studyTime, todayStats, type Settings, type TodayStats } from '@recall/shared';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTitle } from '../../app/root';
import { now } from '../../data/clock';
import { db } from '../../data/db';
import { useOnline } from '../../data/hooks';
import { cx } from '../../lib/cx';
import { dueText, percent } from '../../lib/format';
import { Next, Undo } from '../../ui/icons';
import { Button, ButtonLink, Segments } from '../../ui/kit';
import { TONE, type Rated } from './session';

const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 250, 300, 365];
/** When cards come back, with gaps that widen the way the time between them does. */
const SLOTS = [{ label: 'Today', max: 0, gap: 0 }, { label: 'Tomorrow', max: 1, gap: 0.5 }, { label: 'This week', max: 7, gap: 1.1 }, { label: 'This month', max: 31, gap: 2 }, { label: 'Later', max: Infinity, gap: 3.4 }];

/** The one celebration in the app: the cards you just reviewed fly out and land on the days they come back. */
export function Summary({ rated, settled, settings, left, waiting, onUndo, onMore }: { rated: Rated[]; settled: Promise<unknown>; settings: Settings; left: number; waiting: number | null; onUndo: () => void; onMore: () => void }) {
  useTitle('Session complete');
  const online = useOnline(), [stats, setStats] = useState<TodayStats | null>(null), at = useMemo(now, [rated]); // eslint-disable-line react-hooks/exhaustive-deps -- a new result is a new moment
  useEffect(() => { let live = true; void settled.then(() => db().log.toArray()).then((logs) => { if (live) setStats(todayStats(annotateLogs(logs, settings), settings, now())); }); return () => { live = false; }; }, [settled, settings, rated]);
  // A card seen several times counts once, at the place it ended up.
  const last = useMemo(() => [...new Map(rated.map((r) => [`${r.card.id}:${r.item.unit.ord}`, r])).values()], [rated]);
  const today = studyDay(at, settings.timezone, settings.dayRollover), piles = SLOTS.map((s) => ({ ...s, n: 0 }));
  for (const r of last) { const d = daysBetween(today, studyDay(r.after.due, settings.timezone, settings.dayRollover)); piles.find((p) => d <= p.max)!.n++; }
  const knew = rated.filter((r) => r.log.rating > 1).length, max = Math.max(1, ...piles.map((p) => p.n));
  const met = stats && stats.goalMet && stats.reviews - rated.length < stats.goal, milestone = stats && met && MILESTONES.includes(stats.streak.current) ? stats.streak.current : 0;
  const far = last.reduce((a, b) => (b.after.due > a.after.due ? b : a));
  return (
    <div className="mx-auto max-w-5xl p-0 md:px-8 md:py-10">
      <section aria-labelledby="done" className="overflow-hidden bg-sun px-5 py-8 text-block md:rounded-block md:p-12">
        <h1 id="done" className="t-display max-w-[14ch]" data-testid="summary">{milestone ? `${milestone} days in a row` : `${plural(last.length, 'card')} done`}</h1>
        <p className="mt-4 max-w-[52ch] text-lg">{milestone ? `${plural(last.length, 'card')} done today, and your goal is met again.` : met ? 'That meets your goal for today.' : far.after.due - at > DAY_MS ? `The one you know best comes back ${dueText(far.after.due, at, settings)}.` : 'They come back soon, while they are still fresh.'}</p>
        <figure className="mt-10 md:mt-14">
          <div aria-hidden className="landing flex h-44 items-end md:h-56">
            {piles.map((p, i) => <div key={p.label} className="flex h-full min-w-0 flex-col justify-end" style={{ flex: '1 1 0', marginLeft: `${p.gap}%` }}>{Array.from({ length: Math.min(12, Math.ceil((p.n / max) * Math.min(12, max))) }, (_, j) => <span key={j} className="land mt-1 block h-2.5 rounded-[4px] bg-block md:h-3.5" style={{ '--from': `${-(i * 100 + 60)}%`, '--wait': `${i * 130 + j * 45}ms` } as CSSProperties} />)}{!p.n && <span className="mt-1 h-0.5 rounded-full bg-block/25" />}</div>)}
          </div>
          <figcaption className="mt-3 flex">{piles.map((p) => <span key={p.label} className="min-w-0 flex-1 text-xs leading-tight font-semibold sm:text-sm" style={{ marginLeft: `${p.gap}%` }}><span className="t-fig block text-xl md:text-2xl">{p.n}</span>{p.label}</span>)}</figcaption>
        </figure>
        <div className="mt-10 flex flex-col gap-2 sm:flex-row">{left > 0 ? <Button size="lg" variant="block" iconEnd={Next} onClick={onMore}>Review {left} more</Button> : <ButtonLink to="/today" size="lg" variant="block">Go to Today</ButtonLink>}{left > 0 && <ButtonLink to="/today" size="lg" variant="blockLine">Stop here</ButtonLink>}<Button size="lg" variant="blockLine" icon={Undo} onClick={onUndo}>Undo last</Button></div>
      </section>
      <section aria-label="This session" className="grid gap-x-12 gap-y-8 px-5 py-8 md:grid-cols-2 md:px-0 md:py-10">
        <div><h2 className="t-h2 mb-4">How it went</h2>
          <ul className="space-y-2">{RATINGS.map((r) => { const n = rated.filter((x) => x.log.rating === r.value).length; return <li key={r.value} className="flex items-center gap-3"><span className="w-14 font-semibold">{r.label}</span><span className="h-6 flex-1"><span className={cx('block h-full rounded-control', TONE[r.value])} style={{ width: `${(n / rated.length) * 100}%`, minWidth: n ? 6 : 0 }} /></span><span className="t-fig w-8 text-right">{n}</span></li>; })}</ul>
          <p className="mt-4 text-ink-2">You remembered {percent(knew / rated.length)} in {formatDuration(studyTime(rated.map((r) => r.log)))}.</p></div>
        <div><h2 className="t-h2 mb-4">Today</h2>{stats && <><div className="mb-2 flex justify-between font-semibold"><span>Goal</span><span className="tabular-nums">{stats.reviews} of {stats.goal}</span></div><Segments value={stats.reviews} max={stats.goal} label="Goal for today" cap={20} /><p className="mt-4 text-ink-2">Streak: {plural(stats.streak.current, 'day')}{stats.streak.longest > stats.streak.current ? `. Your longest is ${stats.streak.longest}` : ''}.</p></>}
          {waiting !== null && waiting > at && <p className="mt-2 text-ink-2">Some cards you are still learning come back {dueText(waiting, at, settings)}.</p>}
          {!online && <p className="mt-2 text-ink-2">Saved on this device. It syncs when you reconnect.</p>}</div>
      </section>
    </div>
  );
}
