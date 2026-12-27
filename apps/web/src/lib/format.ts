import { DAY_MS, localDate, daysBetween, studyDay, type Settings } from '@recall/shared';
export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`);
export const shortDate = (ts: number, tz: string) => new Intl.DateTimeFormat('en', { timeZone: tz, day: 'numeric', month: 'short' }).format(ts);
export const dayName = (day: string, style: 'short' | 'long' | 'narrow' = 'short') => new Intl.DateTimeFormat('en', { weekday: style, timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));
export const dayMonth = (day: string) => new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));
export function ago(ts: number, now: number, tz: string): string {
  const d = daysBetween(localDate(ts, tz), localDate(now, tz));
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 7 ? `${d} days ago` : shortDate(ts, tz);
}
/** When something is due, in the words a person would use. */
export function dueText(due: number, now: number, s: Pick<Settings, 'timezone' | 'dayRollover'>): string {
  if (due <= now) return 'now';
  const d = daysBetween(studyDay(now, s.timezone, s.dayRollover), studyDay(due, s.timezone, s.dayRollover));
  if (d <= 0) return `at ${new Intl.DateTimeFormat('en', { timeZone: s.timezone, hour: 'numeric', minute: '2-digit' }).format(due)}`;
  return d === 1 ? 'tomorrow' : due - now < 14 * DAY_MS ? `in ${d} days` : `on ${shortDate(due, s.timezone)}`;
}
export const percent = (x: number) => `${Math.round(x * 100)}%`;
export function saveFile(name: string, content: BlobPart, type: string) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
