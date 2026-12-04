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

/**
 * Time left, always to the hour: "45 min", "5 h 20 min", "1 d 6 h", "12 d". Null once it has passed.
 * Used by the sidebar so a deadline says how long is left, not just which day.
 */
export function timeLeft(target: Date, now = new Date()): string | null {
  const min = Math.floor((target.getTime() - now.getTime()) / 60_000);
  if (min < 0) return null;
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 && h < 10 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return d < 7 && h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

/** For all-day items: "today", "tomorrow", "in 4 days", "overdue". */
export function relativeDay(day: Date, now = new Date()): string {
  const days = Math.round((startOfDay(day).getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (days < 0) return 'overdue';
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/**
 * Arrow keys in the When field. They follow the wheels and the month on screen, where earlier is above:
 * ↑ earlier, ↓ later, by 15 minutes (a day when it is all day), landing on the quarter hour (14:37 ↓
 * 14:45). Shift with ↑/↓ moves only the end; PageUp/PageDown move the event a day earlier/later.
 * Null for other keys.
 */
export function nudgeWhen(
  key: string,
  shift: boolean,
  start: Date,
  end: Date,
  allDay: boolean,
  deadline: boolean,
): { start: Date; end: Date } | null {
  const dir = key === 'ArrowUp' || key === 'PageUp' ? -1 : key === 'ArrowDown' || key === 'PageDown' ? 1 : 0;
  if (!dir) return null;
  if (key.startsWith('Page') || allDay) return { start: addDays(start, dir), end: addDays(end, dir) };
  if (shift && !deadline) {
    const ne = quarterStep(end, dir);
    return ne > start ? { start, end: ne } : { start, end };
  }
  const ns = quarterStep(start, dir);
  return { start: ns, end: deadline ? ns : new Date(end.getTime() + (ns.getTime() - start.getTime())) };
}

/** The next quarter hour in `dir` (−1 earlier, 1 later): 14:00 → 14:15, 14:37 → 14:45 or 14:30. */
function quarterStep(d: Date, dir: number): Date {
  const q = 15 * 60_000;
  const t = d.getTime() - d.getTimezoneOffset() * 60_000; // local clock, so quarters stay :00/:15/:30/:45
  const onGrid = t % q === 0;
  const next = dir > 0 ? Math.floor(t / q) * q + q : onGrid ? t - q : Math.floor(t / q) * q;
  return new Date(d.getTime() + (next - t));
}

/** The next full hour, or 9:00 tomorrow late in the evening. */
export function defaultStart(now: Date): Date {
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  if (d.getHours() >= 21 || d.getHours() < 7) {
    const t = addDays(startOfDay(now), d.getHours() < 7 && sameDay(d, now) ? 0 : 1);
    t.setHours(9);
    return t;
  }
  return d;
}
