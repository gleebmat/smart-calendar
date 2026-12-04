import { describe, expect, it } from 'vitest';
import { nudgeWhen } from './dates';
import { fromGoogle, sameContent, toGoogle } from './gcalMap';
import type { CalendarEvent } from './model';
import { visibleDays } from './view';

const ev = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'a1',
  title: 'Design review',
  start: new Date(2026, 11, 4, 15, 0).toISOString(),
  end: new Date(2026, 11, 4, 16, 30).toISOString(),
  allDay: false,
  kind: 'event',
  location: 'Nordkraft',
  description: 'Bring the prototype!',
  color: 'amber',
  source: 'design review tomorrow 3-4:30pm at Nordkraft',
  createdAt: '2026-12-03T10:00:00.000Z',
  updatedAt: '2026-12-03T10:00:00.000Z',
  ...over,
});

describe('Google Calendar mapping', () => {
  it('round-trips a timed event, keeping what Google has no field for', () => {
    const g = { id: 'g1', updated: 'x', ...toGoogle(ev()) };
    const back = fromGoogle(g)!;
    expect(back).toMatchObject({ title: 'Design review', location: 'Nordkraft', kind: 'event', color: 'amber', allDay: false, externalId: 'g1' });
    expect(back.start).toBe(ev().start);
    expect(back.end).toBe(ev().end);
    expect(back.source).toContain('Nordkraft');
    expect(sameContent(ev(), g)).toBe(true);
    expect(sameContent(ev({ title: 'Other' }), g)).toBe(false);
  });

  it('all-day events: Google ends the day after, SMAC on the last day', () => {
    const e = ev({ allDay: true, start: new Date(2026, 11, 24).toISOString(), end: new Date(2026, 11, 26).toISOString() });
    const g = toGoogle(e);
    expect(g.start).toEqual({ date: '2026-12-24' });
    expect(g.end).toEqual({ date: '2026-12-27' });
    const back = fromGoogle({ id: 'g', ...g })!;
    expect(new Date(back.start).getDate()).toBe(24);
    expect(new Date(back.end).getDate()).toBe(26);
  });

  it('deadlines stay deadlines (zero length)', () => {
    const e = ev({ kind: 'deadline', color: 'rose', end: ev().start });
    const g = toGoogle(e);
    expect(g.end).toEqual(g.start);
    expect(fromGoogle({ id: 'g', ...g })!.kind).toBe('deadline');
  });

  it('events made in Google get the calendar colour and a title', () => {
    const d = fromGoogle({ id: 'x', start: { dateTime: '2026-12-05T09:00:00Z' }, end: { dateTime: '2026-12-05T10:00:00Z' } }, 'green')!;
    expect(d).toMatchObject({ title: '(no title)', color: 'green', kind: 'event' });
    expect(fromGoogle({ id: 'x', status: 'cancelled' })).toBeNull();
  });
});

describe('arrow keys in the When field', () => {
  const s = new Date(2026, 11, 4, 15, 0);
  const e = new Date(2026, 11, 4, 16, 0);
  it('↑ moves start and end 15 minutes earlier, ↓ later (earlier is above, as on the wheels)', () => {
    expect(nudgeWhen('ArrowDown', false, s, e, false, false)).toEqual({ start: new Date(2026, 11, 4, 15, 15), end: new Date(2026, 11, 4, 16, 15) });
    expect(nudgeWhen('ArrowUp', false, s, e, false, false)).toEqual({ start: new Date(2026, 11, 4, 14, 45), end: new Date(2026, 11, 4, 15, 45) });
  });
  it('lands on the quarter hour from odd minutes, keeping the length', () => {
    const odd = new Date(2026, 11, 4, 14, 37);
    const oddEnd = new Date(2026, 11, 4, 15, 37);
    expect(nudgeWhen('ArrowDown', false, odd, oddEnd, false, false)).toEqual({ start: new Date(2026, 11, 4, 14, 45), end: new Date(2026, 11, 4, 15, 45) });
    expect(nudgeWhen('ArrowUp', false, odd, oddEnd, false, false)!.start).toEqual(new Date(2026, 11, 4, 14, 30));
  });
  it('crosses midnight both ways', () => {
    const late = new Date(2026, 11, 4, 23, 45);
    expect(nudgeWhen('ArrowDown', false, late, new Date(2026, 11, 5, 0, 45), false, false)!.start).toEqual(new Date(2026, 11, 5, 0, 0));
    const early = new Date(2026, 11, 5, 0, 0);
    expect(nudgeWhen('ArrowUp', false, early, new Date(2026, 11, 5, 1, 0), false, false)!.start).toEqual(new Date(2026, 11, 4, 23, 45));
  });
  it('Shift changes only the end and never before the start', () => {
    expect(nudgeWhen('ArrowDown', true, s, e, false, false)).toEqual({ start: s, end: new Date(2026, 11, 4, 16, 15) });
    expect(nudgeWhen('ArrowUp', true, s, e, false, false)).toEqual({ start: s, end: new Date(2026, 11, 4, 15, 45) });
    const short = new Date(2026, 11, 4, 15, 15);
    expect(nudgeWhen('ArrowUp', true, s, short, false, false)).toEqual({ start: s, end: short });
  });
  it('PageUp/PageDown and all-day events move by a day; other keys do nothing', () => {
    expect(nudgeWhen('PageDown', false, s, e, false, false)!.start.getDate()).toBe(5);
    expect(nudgeWhen('PageUp', false, s, e, false, false)!.start.getDate()).toBe(3);
    expect(nudgeWhen('ArrowUp', false, s, e, true, false)!.start.getDate()).toBe(3);
    expect(nudgeWhen('ArrowDown', false, s, e, true, false)!.start.getDate()).toBe(5);
    expect(nudgeWhen('Enter', false, s, e, false, false)).toBeNull();
  });
  it('deadlines keep end = start', () => {
    const n = nudgeWhen('ArrowDown', false, s, s, false, true)!;
    expect(n.end).toEqual(n.start);
    expect(n.start).toEqual(new Date(2026, 11, 4, 15, 15));
  });
});

describe('days on screen', () => {
  const fri = new Date(2026, 11, 4, 13, 0);
  it('week starts on Monday, 3 days and day start at the anchor', () => {
    expect(visibleDays(fri, 'week').map((d) => d.getDate())).toEqual([30, 1, 2, 3, 4, 5, 6]);
    expect(visibleDays(fri, '3day').map((d) => d.getDate())).toEqual([4, 5, 6]);
    expect(visibleDays(fri, 'day').map((d) => d.getHours())).toEqual([0]);
  });
});
