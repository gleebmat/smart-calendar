import { describe, expect, it } from 'vitest';
import { timeLeft } from './dates';
import { autoColor } from './model';
import { dayList, describeRepeat } from './repeatText';
import { guessName, normalizeUrl } from './subscriptions';
import { buildSuggestions } from './suggest';
import type { CalendarEvent } from './model';

describe('timeLeft', () => {
  const now = new Date(2026, 11, 3, 10, 0);
  const at = (min: number) => new Date(now.getTime() + min * 60_000);
  it('counts down to the hour', () => {
    expect(timeLeft(at(-1), now)).toBeNull();
    expect(timeLeft(at(0.5), now)).toBe('1 min');
    expect(timeLeft(at(45), now)).toBe('45 min');
    expect(timeLeft(at(5 * 60 + 20), now)).toBe('5 h 20 min');
    expect(timeLeft(at(14 * 60 + 20), now)).toBe('14 h');
    expect(timeLeft(at(30 * 60), now)).toBe('1 d 6 h');
    expect(timeLeft(at(12 * 24 * 60), now)).toBe('12 d');
  });
});

describe('autoColor', () => {
  it('is stable per title and keeps rose for deadlines', () => {
    expect(autoColor('Work', 'event')).toBe(autoColor(' work ', 'event'));
    expect(autoColor('Work', 'deadline')).toBe('rose');
    const many = new Set(['Work', 'Gym', 'Lunch', 'Lecture', 'Call', 'Dinner', 'Exam'].map((t) => autoColor(t, 'event')));
    expect(many.size).toBeGreaterThan(2);
    expect(many.has('rose')).toBe(false);
  });
});

describe('describeRepeat', () => {
  const start = new Date(2026, 11, 4, 9, 0);
  it('reads like a sentence', () => {
    expect(describeRepeat({ freq: 'weekly', interval: 1, days: [1, 2, 3, 4, 5], until: new Date(2027, 2, 31), count: null }, start)).toBe(
      'Weekly on Mon–Fri until 31 Mar 2027',
    );
    expect(describeRepeat({ freq: 'weekly', interval: 2, days: [5], until: null, count: null }, start)).toBe('Every 2 weeks on Fri');
    expect(describeRepeat({ freq: 'daily', interval: 1, days: [], until: null, count: 10 }, start)).toBe('Daily, 10 times');
    expect(describeRepeat({ freq: 'monthly', interval: 1, days: [], until: null, count: null }, start)).toBe('Monthly on the 4th');
    expect(dayList([4, 1])).toBe('Mon and Thu');
  });
});

describe('subscription links', () => {
  it('accepts https and webcal, nothing else', () => {
    expect(normalizeUrl('webcal://p01-calendars.icloud.com/x.ics')).toBe('https://p01-calendars.icloud.com/x.ics');
    expect(normalizeUrl(' https://calendar.google.com/calendar/ical/a%40b/private-1/basic.ics ')).toMatch(/^https:\/\/calendar\.google\.com/);
    expect(normalizeUrl('http://example.com/a.ics')).toBeNull();
    expect(normalizeUrl('file:///C:/a.ics')).toBeNull();
    expect(normalizeUrl('not a link')).toBeNull();
    expect(guessName('https://calendar.google.com/calendar/ical/x/basic.ics')).toBe('Google Calendar');
    expect(guessName('https://outlook.office365.com/owa/calendar/x/calendar.ics')).toBe('Outlook');
  });
});

describe('suggestions', () => {
  const ev = (title: string, location = '', seriesId?: string): CalendarEvent => ({
    id: Math.random().toString(36), title, location, seriesId, start: '2026-12-01T09:00:00Z', end: '2026-12-01T10:00:00Z', allDay: false,
    kind: 'event', description: '', color: 'blue', source: '', createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z',
  });
  it('puts what is used first, counts a series once, then defaults', () => {
    const s = buildSuggestions(
      [ev('Lunch with Anna', 'Cafe Luna'), ev('Lunch with Anna', 'Cafe Luna'), ...Array.from({ length: 50 }, () => ev('Work', 'Office', 'w1')), ev('Gym')],
      new Date(2026, 11, 3),
    );
    expect(s.titles.slice(0, 3)).toEqual(['Lunch with Anna', 'Work', 'Gym']);
    expect(s.titles).toContain('Meeting');
    expect(s.places[0]).toBe('Cafe Luna');
    expect(s.places.filter((p) => p.toLowerCase() === 'office')).toHaveLength(1);
  });
});
