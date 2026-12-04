import { describe, expect, it } from 'vitest';
import { hasLines, parseEvent, parseLines } from './index';

// Thursday, 3 December 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0);
const lines = (text: string) => parseLines(text, { now });

function at(d: Date | null): string {
  if (!d) return 'none';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

describe('typing line by line (Shift+Enter)', () => {
  it('title, when, where, notes', () => {
    const e = lines('Dentist\nTue 14:00-15:00\nDr. Weber, Hauptstr. 5\nbring the X-ray');
    expect(e.title).toBe('Dentist');
    expect(at(e.start)).toBe('2026-12-08 14:00');
    expect(at(e.end)).toBe('2026-12-08 15:00');
    expect(e.location).toBe('Dr. Weber, Hauptstr. 5');
    expect(e.description).toBe('bring the X-ray');
    expect(e.confidence).toEqual({ title: 'high', when: expect.any(String), location: 'high' });
  });

  it('the title line is kept as typed, even when it holds a date or a place', () => {
    const e = lines('Review of the 2027 plan at HQ\nfri 9:00');
    expect(e.title).toBe('Review of the 2027 plan at HQ');
    expect(at(e.start)).toBe('2026-12-04 09:00');
    expect(e.location).toBe('');
  });

  it('the place line is kept as typed, even when it looks like a date', () => {
    const e = lines('Lecture\nmon 10:15\nRoom 2.1.05');
    expect(e.location).toBe('Room 2.1.05');
    expect(at(e.start)).toBe('2026-12-07 10:15');
  });

  it('German works the same', () => {
    const e = lines('Zahnarzt\nmorgen 9 Uhr\nPraxis Dr. Huber');
    expect(e.title).toBe('Zahnarzt');
    expect(at(e.start)).toBe('2026-12-04 09:00');
    expect(e.location).toBe('Praxis Dr. Huber');
    expect(e.lang).toBe('de');
  });

  it('deadlines and repeats are read from the when line', () => {
    const d = lines('Tax return\ndue 15.12.');
    expect(d.kind).toBe('deadline');
    expect(at(d.start).slice(0, 10)).toBe('2026-12-15');
    const r = lines('Standup\nevery Monday 9:00\nTeams');
    expect(r.repeat?.freq).toBe('weekly');
    expect(r.start?.getDay()).toBe(1);
    expect(r.location).toBe('Teams');
  });

  it('a when line without a date leaves the time empty and unsure', () => {
    const e = lines('Coffee with Sam\nsometime soon');
    expect(e.start).toBeNull();
    expect(e.confidence.when).toBe('low');
    expect(e.title).toBe('Coffee with Sam');
  });

  it('an empty when line can be skipped to give only a place', () => {
    const e = lines('Gym\n\nFitX Mitte');
    expect(e.start).toBeNull();
    expect(e.location).toBe('FitX Mitte');
  });

  it('spaces around lines are ignored; spans point at the raw text', () => {
    const text = '  Dentist  \n  tomorrow 14:00 \n Room 5';
    const e = lines(text);
    expect(e.title).toBe('Dentist');
    expect(e.location).toBe('Room 5');
    expect(e.spanBase).toBe('raw');
    const piece = (role: string) => e.spans.filter((s) => s.role === role).map((s) => text.slice(s.start, s.end));
    expect(piece('title')).toEqual(['Dentist']);
    expect(piece('location')).toEqual(['Room 5']);
    expect(piece('when').join(' ')).toContain('14:00');
  });

  it('is only worth it once a second line has text', () => {
    expect(hasLines('Dentist')).toBe(false);
    expect(hasLines('Dentist\n')).toBe(false);
    expect(hasLines('Dentist\n  ')).toBe(false);
    expect(hasLines('Dentist\nfri')).toBe(true);
  });

  it('the same text pasted (not typed line by line) is still recognised automatically', () => {
    // An email: the card keeps parseEvent for pasted text, which reads labels and finds the date anywhere.
    const e = parseEvent('Hi team,\nlet us meet on Friday at 3pm in Room 4.12 to plan the launch.\nThanks', { now });
    expect(at(e.start)).toBe('2026-12-04 15:00');
    expect(e.location).toContain('4.12');
  });
});
