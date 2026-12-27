import { DAY_MS } from './constants.js';

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formatters.set(tz, f);
  }
  return f;
}

export interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number }
export function localParts(ts: number, tz: string): LocalParts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(ts)) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out as unknown as LocalParts;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function localDate(ts: number, tz: string): string {
  const p = localParts(ts, tz);
  return dateKey(p.year, p.month, p.day);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}
/** 0 is Sunday */
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

function offsetAt(ts: number, tz: string): number {
  const p = localParts(ts, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}

/**
 * The instant at which a wall clock in `tz` shows `date` and `minutes` past midnight.
 * A time skipped by a clock change resolves to the moment after the gap. A repeated time resolves to the first one.
 */
export function zonedTime(date: string, minutes: number, tz: string): number {
  const wall = Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;
  const before = offsetAt(wall - DAY_MS, tz);
  const after = offsetAt(wall + DAY_MS, tz);
  for (const offset of before === after ? [before] : [before, after]) {
    const ts = wall - offset;
    if (offsetAt(ts, tz) === offset) return ts;
  }
  return wall - before;
}

/** The study day a moment belongs to. With a 4:00 rollover, 2:00 AM still counts as yesterday. */
export function studyDay(ts: number, tz: string, rolloverHour: number): string {
  const p = localParts(ts, tz);
  const date = dateKey(p.year, p.month, p.day);
  return p.hour < rolloverHour ? addDays(date, -1) : date;
}
export function studyDayStart(day: string, tz: string, rolloverHour: number): number {
  return zonedTime(day, rolloverHour * 60, tz);
}
export function studyDayEnd(day: string, tz: string, rolloverHour: number): number {
  return studyDayStart(addDays(day, 1), tz, rolloverHour);
}

export const parseTime = (hhmm: string): number => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function formatInterval(msValue: number): string {
  const min = Math.max(1, Math.round(msValue / 60_000));
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} hr`;
  const days = Math.round(msValue / DAY_MS);
  if (days < 31) return days === 1 ? '1 day' : `${days} days`;
  const months = days / 30.44;
  if (months < 12) return `${months < 10 ? Number(months.toFixed(1)) : Math.round(months)} mo`;
  const years = days / 365.25;
  return `${Number(years.toFixed(1))} yr`;
}

export function formatDuration(msValue: number): string {
  const min = Math.round(msValue / 60_000);
  if (min < 1) return msValue > 0 ? '<1 min' : '0 min';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} hr ${min % 60} min`;
}
