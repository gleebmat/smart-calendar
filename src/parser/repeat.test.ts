import { describe, expect, it } from 'vitest';
import { occurrences, parseEvent } from './index';

// Thursday 3 December 2026, 10:00
const now = new Date(2026, 11, 3, 10, 0);
const pad = (n: number) => String(n).padStart(2, '0');
const at = (d: Date | null) =>
  d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : 'none';
const day = (d: Date | null) => at(d).slice(0, 10);
const p = (t: string) => parseEvent(t, { now });

describe('repeating events', () => {
  it('daily after the name', () => {
    const e = p('Standup 9:30 daily in Room 3.204');
    expect(e.title).toBe('Standup');
    expect(e.repeat).toMatchObject({ freq: 'daily', interval: 1 });
    expect(at(e.start)).toBe('2026-12-04 09:30');
  });

  it('"Daily standup" at the start is a name, not a rule', () => {
    const e = p('Daily standup tomorrow 9:30');
    expect(e.title).toBe('Daily standup');
    expect(e.repeat).toBeNull();
  });

  it('every Monday and Thursday with a time starts on the next allowed day', () => {
    const e = p('Gym every Monday and Thursday at 18:00');
    expect(e.title).toBe('Gym');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [1, 4] });
    expect(at(e.start)).toBe('2026-12-03 18:00'); // today is a Thursday and 18:00 is still ahead
    expect(at(e.end)).toBe('2026-12-03 19:00');
  });

  it('working hours on weekdays until a date', () => {
    const e = p('Work Mon–Fri 9:00–17:00 until 31 March');
    expect(e.title).toBe('Work');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [1, 2, 3, 4, 5] });
    expect(day(e.repeat!.until)).toBe('2027-03-31');
    expect(at(e.start)).toBe('2026-12-04 09:00');
    expect(at(e.end)).toBe('2026-12-04 17:00');
  });

  it('every other Friday for 3 months', () => {
    const e = p('Team lunch every other Friday 12:00 for 3 months');
    expect(e.title).toBe('Team lunch');
    expect(e.repeat).toMatchObject({ freq: 'weekly', interval: 2, days: [5] });
    expect(at(e.start)).toBe('2026-12-04 12:00');
    expect(day(e.repeat!.until)).toBe('2027-03-03');
  });

  it('on Tuesdays (plural)', () => {
    const e = p('Choir on Tuesdays 19:30-21:00');
    expect(e.title).toBe('Choir');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [2] });
    expect(at(e.start)).toBe('2026-12-08 19:30');
    expect(at(e.end)).toBe('2026-12-08 21:00');
  });

  it('German: Mo–Fr 9–17 Uhr bis 31.03.2027', () => {
    const e = p('Arbeit Mo-Fr 9-17 Uhr bis 31.03.2027');
    expect(e.title).toBe('Arbeit');
    expect(e.kind).toBe('event');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [1, 2, 3, 4, 5] });
    expect(day(e.repeat!.until)).toBe('2027-03-31');
    expect(at(e.start)).toBe('2026-12-04 09:00');
    expect(at(e.end)).toBe('2026-12-04 17:00');
  });

  it('German: jeden Dienstag und Donnerstag um 18 Uhr', () => {
    const e = p('Fußballtraining jeden Dienstag und Donnerstag um 18 Uhr');
    expect(e.title).toBe('Fußballtraining');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [2, 4] });
    expect(at(e.start)).toBe('2026-12-03 18:00');
  });

  it('German: montags, wöchentlich, täglich', () => {
    expect(p('Yoga montags 18:00').repeat).toMatchObject({ freq: 'weekly', days: [1] });
    expect(p('Teammeeting wöchentlich am Freitag um 10 Uhr').repeat).toMatchObject({ freq: 'weekly', interval: 1 });
    expect(p('Medikamente nehmen täglich um 8 Uhr').title).toBe('Medikamente nehmen');
  });

  it('expands occurrences', () => {
    const e = p('Work Mon–Fri 9:00–17:00 until 31 March');
    const all = occurrences(e.start!, e.repeat!);
    expect(all).toHaveLength(84);
    expect(all.every((d) => d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() === 9)).toBe(true);
    expect(day(all.at(-1)!)).toBe('2027-03-31');
  });

  it('monthly skips months without that day', () => {
    const all = occurrences(new Date(2027, 0, 31, 10, 0), { freq: 'monthly', interval: 1, days: [], until: null, count: 4 });
    expect(all.map(day)).toEqual(['2027-01-31', '2027-03-31', '2027-05-31', '2027-07-31']);
  });

  it('yearly: a birthday every year', () => {
    const e = p("Mum's birthday 14 March every year");
    expect(e.title).toBe("Mum's birthday");
    expect(e.repeat).toMatchObject({ freq: 'yearly', interval: 1 });
    expect(day(e.start)).toBe('2027-03-14');
    const all = occurrences(e.start!, e.repeat!);
    expect(all).toHaveLength(11); // ten years ahead
    expect(all.slice(0, 3).map(day)).toEqual(['2027-03-14', '2028-03-14', '2029-03-14']);
  });

  it('yearly words: annually, yearly, jährlich, jedes Jahr', () => {
    expect(p('Tax return annually 31 July').repeat?.freq).toBe('yearly');
    expect(p('Anniversary dinner 5 June 19:00 yearly').repeat?.freq).toBe('yearly');
    expect(parseEvent('Steuererklärung jährlich am 31. Juli', { now }).repeat?.freq).toBe('yearly');
    expect(parseEvent('Hochzeitstag 5. Juni jedes Jahr', { now }).repeat?.freq).toBe('yearly');
  });

  it('"Yearly review" at the start is a name, not a rule', () => {
    const e = p('Yearly review on Friday 14:00');
    expect(e.title).toBe('Yearly review');
    expect(e.repeat).toBeNull();
  });

  it('yearly on 29 February only in leap years', () => {
    const all = occurrences(new Date(2028, 1, 29), { freq: 'yearly', interval: 1, days: [], until: null, count: 3 });
    expect(all.map(day)).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
  });

  it('count limits occurrences', () => {
    const e = p('Swimming lessons every Saturday 10am 8 times');
    expect(e.title).toBe('Swimming lessons');
    expect(e.repeat?.count).toBe(8);
    expect(occurrences(e.start!, e.repeat!)).toHaveLength(8);
  });
});
