import type { ReminderSettings } from './entities.js';
import { addDays, localDate, localParts, parseTime, weekday, zonedTime } from './time.js';

export function inQuietHours(minute: number, start: string, end: string): boolean {
  const s = parseTime(start), e = parseTime(end);
  if (s === e) return false;
  return s < e ? minute >= s && minute < e : minute >= s || minute < e;
}

export interface ReminderSlot { at: number; localDate: string }

/** The first reminder strictly after `after`. A time inside quiet hours moves to the end of quiet hours. */
export function nextReminder(r: ReminderSettings, tz: string, after: number): ReminderSlot | null {
  if (!r.enabled || !r.channels.length || !r.days.length) return null;
  const minute = parseTime(r.time);
  const today = localDate(after, tz);
  for (let i = -1; i <= 8; i++) {
    const date = addDays(today, i);
    if (!r.days.includes(weekday(date))) continue;
    let at: number;
    if (inQuietHours(minute, r.quietStart, r.quietEnd)) {
      const end = parseTime(r.quietEnd);
      at = zonedTime(end <= minute ? addDays(date, 1) : date, end, tz);
    } else at = zonedTime(date, minute, tz);
    if (at > after) return { at, localDate: date };
  }
  return null;
}

export function isQuietNow(r: ReminderSettings, tz: string, now: number): boolean {
  const p = localParts(now, tz);
  return inQuietHours(p.hour * 60 + p.minute, r.quietStart, r.quietEnd);
}
