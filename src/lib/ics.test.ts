import { describe, expect, it } from 'vitest';
import { fromIcs, toIcs } from './ics';
import type { CalendarEvent } from './model';

const base: CalendarEvent = {
  id: 'a1', title: 'Lunch, with Anna; café', start: new Date(2026, 11, 8, 14).toISOString(),
  end: new Date(2026, 11, 8, 15).toISOString(), allDay: false, kind: 'event', location: 'Cafe Luna',
  description: 'line one\nline two', color: 'blue', source: '', createdAt: '', updatedAt: new Date().toISOString(),
};

describe('ics', () => {
  it('round-trips a timed event', () => {
    const [e] = fromIcs(toIcs([base]));
    expect(e.title).toBe(base.title);
    expect(e.start).toBe(base.start);
    expect(e.end).toBe(base.end);
    expect(e.location).toBe('Cafe Luna');
    expect(e.description).toBe('line one\nline two');
    expect(e.allDay).toBe(false);
  });
  it('round-trips an all-day deadline (exclusive DTEND)', () => {
    const d = new Date(2026, 11, 15).toISOString();
    const [e] = fromIcs(toIcs([{ ...base, allDay: true, kind: 'deadline', start: d, end: d }]));
    expect(e.allDay).toBe(true);
    expect(e.kind).toBe('deadline');
    expect(e.start).toBe(d);
    expect(e.end).toBe(d);
  });
  it('expands a weekly series', () => {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:x1', 'DTSTART:20261207T090000Z',
      'DTEND:20261207T100000Z', 'RRULE:FREQ=WEEKLY;COUNT=4', 'SUMMARY:Standup', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const list = fromIcs(ics, new Date(2026, 11, 3));
    expect(list).toHaveLength(4);
    expect(new Set(list.map((e) => e.externalId)).size).toBe(4);
  });
});
