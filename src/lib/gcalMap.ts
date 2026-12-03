/**
 * SMAC events <-> Google Calendar events. Pure functions, so they are easy to test.
 *
 * What Google has no field for (deadline or event, SMAC's colour, the text the event was made from,
 * the series) travels in the event's private extended properties, which only SMAC reads.
 */
import { addDays, startOfDay } from './dates';
import type { CalendarEvent, ColorKey, EventDraft } from './model';
import { autoColor, COLOR_KEYS } from './model';

export interface GEvent {
  id: string;
  status?: string;
  updated?: string;
  summary?: string;
  location?: string;
  description?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "2026-12-24" as local midnight (new Date("2026-12-24") would be UTC midnight). */
function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The body SMAC sends to Google for one of its events. */
export function toGoogle(e: CalendarEvent): Omit<GEvent, 'id'> {
  const start = new Date(e.start);
  const end = new Date(e.end);
  const deadline = e.kind === 'deadline';
  return {
    summary: e.title,
    location: e.location || '',
    description: e.description || '',
    start: e.allDay ? { date: ymd(start) } : { dateTime: start.toISOString() },
    // Google's all-day end is the day after; SMAC keeps the last day itself.
    end: e.allDay ? { date: ymd(addDays(startOfDay(end), 1)) } : { dateTime: (deadline ? start : end).toISOString() },
    extendedProperties: {
      private: {
        smacId: e.id,
        smacKind: e.kind,
        smacColor: e.color,
        smacSeries: e.seriesId ?? '',
        smacRepeat: e.repeatLabel ?? '',
        smacSource: e.source.slice(0, 900),
      },
    },
  };
}

/**
 * A Google event as a SMAC draft. `color` is used for events SMAC did not make (a calendar's colour);
 * SMAC's own events bring theirs along.
 */
export function fromGoogle(g: GEvent, fallbackColor?: ColorKey): EventDraft | null {
  if (!g.start || !g.end || g.status === 'cancelled') return null;
  const p = g.extendedProperties?.private ?? {};
  const allDay = !!g.start.date;
  const start = allDay ? parseYmd(g.start.date!) : new Date(g.start.dateTime!);
  let end = allDay ? addDays(parseYmd(g.end.date!), -1) : new Date(g.end.dateTime!);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end < start) end = start;
  const kind = p.smacKind === 'deadline' ? 'deadline' : 'event';
  const title = g.summary?.trim() || '(no title)';
  const color = (COLOR_KEYS as string[]).includes(p.smacColor) ? (p.smacColor as ColorKey) : (fallbackColor ?? autoColor(title, kind));
  return {
    title,
    start: start.toISOString(),
    end: (kind === 'deadline' ? start : end).toISOString(),
    allDay,
    kind,
    location: g.location ?? '',
    description: g.description ?? '',
    color,
    source: p.smacSource ?? '',
    externalId: g.id,
    seriesId: p.smacSeries || undefined,
    repeatLabel: p.smacRepeat || undefined,
  };
}

/** True when the Google copy says the same as the local event (nothing to send or take). */
export function sameContent(local: CalendarEvent, g: GEvent): boolean {
  const d = fromGoogle(g, local.color);
  if (!d) return false;
  return (
    d.title === local.title &&
    d.start === new Date(local.start).toISOString() &&
    d.end === new Date(local.kind === 'deadline' ? local.start : local.end).toISOString() &&
    d.allDay === local.allDay &&
    d.kind === local.kind &&
    d.location === local.location &&
    d.description === local.description &&
    d.color === local.color
  );
}
