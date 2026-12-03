/**
 * iCalendar (.ics) import and export: the format Google Calendar, Outlook and Apple Calendar all read.
 */
import ICAL from 'ical.js';
import { addDays, DAY_MS, startOfDay } from './dates';
import type { CalendarEvent, EventDraft } from './model';
import { autoColor } from './model';

// ------------------------------------------------------------------------------------------------
// Export
// ------------------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
const utcStamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const dateStamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Lines longer than 75 octets are folded, as RFC 5545 asks. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (curBytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function toIcs(events: CalendarEvent[]): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SMAC//Smart Calendar//EN', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const start = new Date(e.start);
    const end = new Date(e.end);
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.externalId ?? e.id}@smac`);
    lines.push(`DTSTAMP:${utcStamp(new Date(e.updatedAt))}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateStamp(start)}`);
      lines.push(`DTEND;VALUE=DATE:${dateStamp(addDays(end, 1))}`); // exclusive in iCalendar
    } else {
      lines.push(`DTSTART:${utcStamp(start)}`);
      lines.push(`DTEND:${utcStamp(end.getTime() > start.getTime() ? end : new Date(start.getTime() + 60_000))}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.kind === 'deadline') lines.push('CATEGORIES:Deadline');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------------------------------------
// Import
// ------------------------------------------------------------------------------------------------

/** Recurring events are expanded from 90 days back to a year ahead. */
const PAST_DAYS = 90;
const FUTURE_DAYS = 365;
const MAX_OCCURRENCES = 500;

export function fromIcs(text: string, now = new Date()): EventDraft[] {
  const root = new ICAL.Component(ICAL.parse(text));
  const out: EventDraft[] = [];
  const from = new Date(now.getTime() - PAST_DAYS * DAY_MS);
  const until = new Date(now.getTime() + FUTURE_DAYS * DAY_MS);

  for (const vevent of root.getAllSubcomponents('vevent')) {
    const ev = new ICAL.Event(vevent);
    if (ev.isRecurrenceException()) continue; // the base event's iterator covers it
    const categories = String(vevent.getFirstPropertyValue('categories') ?? '').toLowerCase();
    const kind = categories.includes('deadline') ? 'deadline' : 'event';
    const title = ev.summary || 'Untitled';
    const base = {
      title,
      location: ev.location ?? '',
      description: ev.description ?? '',
      kind,
      color: autoColor(title, kind),
      source: '',
      externalSource: 'ics',
    } as const;

    const push = (s: ICAL.Time, e: ICAL.Time | null, key: string) => {
      const allDay = s.isDate;
      const start = allDay ? startOfDay(s.toJSDate()) : s.toJSDate();
      let end = e ? e.toJSDate() : start;
      if (allDay) end = e ? addDays(startOfDay(end), -1) : start; // back to inclusive
      if (end < start) end = start;
      out.push({ ...base, start: start.toISOString(), end: end.toISOString(), allDay, externalId: key });
    };

    if (!ev.isRecurring()) {
      push(ev.startDate, ev.endDate, ev.uid);
      continue;
    }
    const it = ev.iterator();
    let next: ICAL.Time | null;
    let n = 0;
    while ((next = it.next()) && n < MAX_OCCURRENCES) {
      const d = next.toJSDate();
      if (d > until) break;
      if (d < from) continue;
      const occ = ev.getOccurrenceDetails(next);
      push(occ.startDate, occ.endDate, `${ev.uid}#${d.toISOString()}`);
      n++;
    }
  }
  return out;
}
