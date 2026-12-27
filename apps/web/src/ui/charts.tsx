import { useId, useState, type ReactNode } from 'react';
import { cx } from '../lib/cx';

export interface Point { key: string; label: string; value: number | null; text: string; tick?: string }
/** Every chart comes with the same numbers as a table, for screen readers and for anyone who prefers it. */
export function Chart({ title, note, summary, rows, head, children, action }: { title: string; note?: ReactNode; summary: string; rows: [string, string][]; head: [string, string]; children: ReactNode; action?: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0"><div className="mb-1 flex flex-wrap items-start justify-between gap-3"><h2 id={id} className="t-h2">{title}</h2>{action}</div>{note && <p className="mb-5 max-w-prose text-sm text-ink-2">{note}</p>}
      <div role="img" aria-label={summary}>{children}</div>
      <details className="mt-3 text-sm"><summary className="w-fit cursor-pointer rounded-md font-medium text-ink-2 hover:text-ink">Show as table</summary><div className="mt-2 max-h-72 max-w-md overflow-y-auto" tabIndex={0} role="group" aria-label={`${title}, table`}><table className="w-full text-left"><thead><tr>{head.map((h, i) => <th key={h} className={cx('sticky top-0 bg-canvas py-1.5 font-semibold', i > 0 && 'text-right')}>{h}</th>)}</tr></thead><tbody>{rows.map(([a, b]) => <tr key={a} className="border-t border-line"><td className="py-1.5">{a}</td><td className="py-1.5 text-right tabular-nums">{b}</td></tr>)}</tbody></table></div></details>
    </section>
  );
}
function Tip({ x, children }: { x: number; children: ReactNode }) {
  return <div className="pointer-events-none absolute -top-2 z-1 -translate-y-full rounded-control bg-ink px-2.5 py-1.5 text-sm font-medium whitespace-nowrap text-on-ink" style={{ left: `${x}%`, transform: `translate(${x < 15 ? 0 : x > 85 ? -100 : -50}%, -100%)` }}>{children}</div>;
}
const nice = (max: number) => { if (max <= 4) return 4; const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 4, 5, 10].map((k) => k * p).find((v) => v >= max)!; };

export function Bars({ data, className, highlight }: { data: Point[]; className?: string; highlight?: string }) {
  const [hover, setHover] = useState<number | null>(null), top = nice(Math.max(...data.map((d) => d.value ?? 0)));
  return (
    <div className={cx('grid grid-cols-[auto_minmax(0,1fr)] gap-x-2', className)}>
      <div className="flex h-44 flex-col justify-between text-right text-xs leading-none text-ink-3 tabular-nums"><span>{top}</span><span>{top / 2}</span><span>0</span></div>
      <div className="relative h-44" onPointerLeave={() => setHover(null)}>
        {[0, 50].map((y) => <span key={y} className="absolute inset-x-0 border-t border-line" style={{ top: `${y}%` }} />)}<span className="absolute inset-x-0 bottom-0 border-t border-line-strong" />
        <div className="absolute inset-0 flex items-end gap-[2px]">{data.map((d, i) => <div key={d.key} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} className="flex h-full min-w-0 flex-1 items-end"><span className={cx('grow-up block w-full max-w-7 rounded-t-[4px]', hover === null || hover === i ? 'opacity-100' : 'opacity-45', d.key === highlight ? 'bg-ink' : 'bg-chart-1')} style={{ height: d.value ? `max(3px, ${(d.value / top) * 100}%)` : 0 }} /></div>)}</div>
        {hover !== null && <Tip x={((hover + 0.5) / data.length) * 100}>{data[hover]!.text}</Tip>}
      </div>
      <span /><div className="relative mt-1.5 h-4 text-xs text-ink-3">{data.map((d, i) => d.tick && <span key={d.key} className={cx('absolute whitespace-nowrap', i > data.length * 0.78 && i < data.length - 1 && data.at(-1)!.tick && 'max-sm:hidden')} style={{ left: `${((i + 0.5) / data.length) * 100}%`, transform: `translateX(${i === 0 ? '-0.25rem' : i > data.length * 0.9 ? '-100%' : '-50%'})` }}>{d.tick}</span>)}</div>
    </div>
  );
}
/** Percentages over time, with an optional target. Gaps stay gaps. */
export function Line({ data, target, targetLabel, min = 0 }: { data: Point[]; target?: number; targetLabel?: string; min?: number }) {
  const [hover, setHover] = useState<number | null>(null), n = data.length, x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100), y = (v: number) => (1 - (v - min) / (1 - min)) * 100;
  const parts: [number, number][][] = []; let run: [number, number][] = [];
  data.forEach((d, i) => { if (d.value === null) { if (run.length) parts.push(run); run = []; } else run.push([x(i), y(Math.max(min, d.value))]); }); if (run.length) parts.push(run);
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
      <div className="flex h-44 flex-col justify-between text-right text-xs leading-none text-ink-3"><span>100%</span><span>{Math.round((min + (1 - min) / 2) * 100)}%</span><span>{Math.round(min * 100)}%</span></div>
      <div className="relative mr-2 h-44" onPointerLeave={() => setHover(null)} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }}>
        {[0, 50].map((g) => <span key={g} className="absolute inset-x-0 border-t border-line" style={{ top: `${g}%` }} />)}<span className="absolute inset-x-0 bottom-0 border-t border-line-strong" />
        {target !== undefined && <><span className="absolute inset-x-0 border-t border-dashed border-ink-3" style={{ top: `${y(target)}%` }} /><span className="absolute right-0 -translate-y-full bg-canvas pb-0.5 pl-1 text-xs text-ink-2" style={{ top: `${y(target)}%` }}>{targetLabel}</span></>}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>{parts.map((p, i) => <polyline key={i} points={p.map((c) => c.join()).join(' ')} fill="none" stroke="var(--chart-1)" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />)}</svg>
        {hover !== null && <span className="absolute inset-y-0 border-l border-line-strong" style={{ left: `${x(hover)}%` }} />}
        {data.map((d, i) => d.value !== null && <span key={d.key} className={cx('absolute size-2 -translate-1/2 rounded-full bg-chart-1 ring-2 ring-canvas', hover === i && 'size-2.5')} style={{ left: `${x(i)}%`, top: `${y(Math.max(min, d.value))}%` }} />)}
        {hover !== null && <Tip x={x(hover)}>{data[hover]!.text}</Tip>}
      </div>
      <span /><div className="relative mt-1.5 mr-2 h-4 text-xs text-ink-3">{data.map((d, i) => d.tick && <span key={d.key} className={cx('absolute whitespace-nowrap', i > data.length * 0.78 && i < data.length - 1 && data.at(-1)!.tick && 'max-sm:hidden')} style={{ left: `${x(i)}%`, transform: `translateX(${i === 0 ? '0' : i === n - 1 ? '-100%' : '-50%'})` }}>{d.tick}</span>)}</div>
    </div>
  );
}
/** One column per week, Monday first. */
export function Heatmap({ days, max }: { days: { day: string; value: number; text: string; month?: string }[]; max: number }) {
  const [hover, setHover] = useState<number | null>(null), weeks = Math.ceil(days.length / 7), level = (v: number) => (v === 0 ? 0 : Math.max(1, Math.min(4, Math.ceil((v / Math.max(1, max)) * 4))));
  return (
    <div className="relative pt-1" onPointerLeave={() => setHover(null)}>
      {hover !== null && <Tip x={((Math.floor(hover / 7) + 0.5) / weeks) * 100}>{days[hover]!.text}</Tip>}
      <div className="grid grid-flow-col grid-rows-7 gap-[3px]" style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}>{days.map((d, i) => <span key={d.day} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} className="aspect-square rounded-[3px]" style={{ background: `var(--heat-${level(d.value)})` }} />)}</div>
      <div className="relative mt-1.5 h-4 text-xs text-ink-3">{days.map((d, i) => d.month && <span key={d.day} className="absolute" style={{ left: `${(Math.floor(i / 7) / weeks) * 100}%` }}>{d.month}</span>)}</div>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-ink-2">None{[0, 1, 2, 3, 4].map((l) => <span key={l} className="size-3 rounded-[3px]" style={{ background: `var(--heat-${l})` }} />)}Most ({max})</div>
    </div>
  );
}
export function Stacked({ parts }: { parts: { label: string; note: string; value: number; color: string }[] }) {
  const sum = parts.reduce((n, p) => n + p.value, 0);
  return <div><div className="flex h-9 gap-[2px]">{parts.map((p) => p.value > 0 && <span key={p.label} title={`${p.label}: ${p.value}`} className="grow-side min-w-1 rounded-[4px]" style={{ flex: `${p.value} 1 0`, background: p.color }} />)}</div>
    <ul className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">{parts.map((p) => <li key={p.label} className="flex items-start gap-2.5"><span className="mt-1 size-3.5 shrink-0 rounded-[4px]" style={{ background: p.color }} /><span className="min-w-0 flex-1"><span className="flex justify-between gap-3 font-semibold"><span>{p.label}</span><span className="tabular-nums">{p.value}<span className="ml-2 font-normal text-ink-2">{Math.round((p.value / Math.max(1, sum)) * 100)}%</span></span></span><span className="text-sm text-ink-2">{p.note}</span></span></li>)}</ul></div>;
}
