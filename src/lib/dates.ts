/** Small date helpers. Weeks start on Monday. */

export const DAY_MS = 86_400_000;

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function addMinutes(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 60_000);
}

export function startOfWeek(d: Date): Date {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  return addDays(x, -dow);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** ISO 8601 week number. */
export function isoWeek(d: Date): number {
  const x = startOfDay(d);
  x.setDate(x.getDate() + 3 - ((x.getDay() + 6) % 7));
  const jan4 = new Date(x.getFullYear(), 0, 4);
  return 1 + Math.round(((x.getTime() - jan4.getTime()) / DAY_MS - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

// The UI is in English for now, so dates are too (day before month, 24-hour clock).
const locale = 'en-GB';
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o);
const time = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
const dayShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const dayLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const monthYear = fmt({ month: 'long', year: 'numeric' });
const weekdayNarrow = fmt({ weekday: 'short' });

export const formatTime = (d: Date) => time.format(d);
export const formatDayShort = (d: Date) => dayShort.format(d);
export const formatDayLong = (d: Date) => dayLong.format(d);
export const formatMonthYear = (d: Date) => monthYear.format(d);
export const formatWeekday = (d: Date) => weekdayNarrow.format(d);

/** "Tue 8 Dec · 14:00 – 15:00", "Tue 8 Dec · all day", "Fri 11 Dec · due 23:59". */
export function formatWhen(start: Date | null, end: Date | null, allDay: boolean, deadline = false): string {
  if (!start) return '';
  const day = formatDayShort(start);
  if (allDay) {
    if (end && !sameDay(start, end)) return `${day} – ${formatDayShort(end)}`;
    return deadline ? `${day} · due` : `${day} · all day`;
  }
  if (deadline || !end || end.getTime() === start.getTime()) return `${day} · ${deadline ? 'due ' : ''}${formatTime(start)}`;
  if (sameDay(start, end)) return `${day} · ${formatTime(start)} – ${formatTime(end)}`;
  return `${day} ${formatTime(start)} – ${formatDayShort(end)} ${formatTime(end)}`;
}

/** "in 3 days", "tomorrow", "in 5 h", "overdue". */
export function relative(target: Date, now = new Date()): string {
  const ms = target.getTime() - now.getTime();
  if (ms < 0) return 'overdue';
  const h = ms / 3_600_000;
  if (h < 1) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 20) return `in ${Math.round(h)} h`;
  const days = Math.round((startOfDay(target).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** For all-day items: "today", "tomorrow", "in 4 days", "overdue". */
export function relativeDay(day: Date, now = new Date()): string {
  const days = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}
