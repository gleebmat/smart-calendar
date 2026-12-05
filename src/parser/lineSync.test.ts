/**
 * Typing line by line, both ways: which line becomes which field, and a field changed in the card
 * written back into the text so that reading the text again gives the same fields.
 */
import { describe, expect, it } from 'vitest';
import { parseLines, whenToText, withLine } from './index';
import type { LineField, ParsedEvent, Repeat } from './index';

// Thursday, 3 December 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0);
const read = (text: string) => parseLines(text, { now });
const p2 = (n: number) => String(n).padStart(2, '0');
const at = (d: Date | null) => (d ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}` : 'none');
const day = (d: Date | null) => at(d).slice(0, 10);

describe('which line is which', () => {
  it('a deadline on the last line', () => {
    const e = read('Report\nRoom 5\ndue Friday');
    expect(e.title).toBe('Report');
    expect(e.kind).toBe('deadline');
    expect(day(e.start)).toBe('2026-12-04');
    expect(e.location).toBe('Room 5');
    expect(e.lineRoles).toEqual({ title: 0, when: 2, location: 1, notes: [] });
  });

  it('a German deadline on the last line', () => {
    const e = read('Steuererklärung\nFinanzamt Mitte\nbis 31. Juli');
    expect(e.kind).toBe('deadline');
    expect(day(e.start)).toBe('2027-07-31');
    expect(e.location).toBe('Finanzamt Mitte');
  });

  it('place before time, then notes', () => {
    const e = read('Dentist\nDr. Weber, Hauptstr. 5\ntomorrow 14:00\nbring the X-ray');
    expect(at(e.start)).toBe('2026-12-04 14:00');
    expect(e.location).toBe('Dr. Weber, Hauptstr. 5');
    expect(e.description).toBe('bring the X-ray');
  });

  it('time on the last of four lines', () => {
    const e = read('Workshop\nTech Hub, 2nd floor\nbring laptop\nmon 9:00-12:00');
    expect(at(e.start)).toBe('2026-12-07 09:00');
    expect(at(e.end)).toBe('2026-12-07 12:00');
    expect(e.location).toBe('Tech Hub, 2nd floor');
    expect(e.description).toBe('bring laptop');
  });

  it('a place that looks a little like a date loses to a real time', () => {
    const e = read('Dinner\nCafé Luna, 3rd floor\nfri 19:00');
    expect(at(e.start)).toBe('2026-12-04 19:00');
    expect(e.location).toBe('Café Luna, 3rd floor');
  });

  it('German, place first', () => {
    const e = read('Training\nFitX Mitte\nmorgen 18 Uhr');
    expect(at(e.start)).toBe('2026-12-04 18:00');
    expect(e.location).toBe('FitX Mitte');
  });

  it('a repeat on a later line', () => {
    const e = read('Yoga\nStudio 5\nevery Tuesday 19:00');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [2] });
    expect(at(e.start)).toBe('2026-12-08 19:00');
    expect(e.location).toBe('Studio 5');
  });

  it('a second time is a note, not the place', () => {
    const e = read('Trip\nfri 9:00\nback Sunday 18:00\nBerlin');
    expect(at(e.start)).toBe('2026-12-04 09:00');
    expect(e.location).toBe('Berlin');
    expect(e.description).toBe('back Sunday 18:00');
  });

  it('a plain place on line 2 with no time anywhere', () => {
    const e = read('Team call\nZoom');
    expect(e.location).toBe('Zoom');
    expect(e.start).toBeNull();
    expect(e.confidence.when).toBe('low');
  });

  it('words on line 2 that are no time stay in the time slot (shown as unreadable)', () => {
    const e = read('Coffee with Sam\nsometime soon\nCafé Luna');
    expect(e.start).toBeNull();
    expect(e.confidence.when).toBe('low');
    expect(e.location).toBe('Café Luna');
  });

  it('an empty line 2 skips the time', () => {
    const e = read('Gym\n\nFitX Mitte\nleg day');
    expect(e.start).toBeNull();
    expect(e.location).toBe('FitX Mitte');
    expect(e.description).toBe('leg day');
  });

  it('the title is never searched for a time', () => {
    const e = read('Plan for Friday 14:00 review\nRoom 3');
    expect(e.title).toBe('Plan for Friday 14:00 review');
    expect(e.start).toBeNull();
    expect(e.location).toBe('Room 3');
  });

  it('the place is taken as typed even with a date in it', () => {
    const e = read('Lecture\nmon 10:15\nRoom 2.1.05');
    expect(e.location).toBe('Room 2.1.05');
    expect(at(e.start)).toBe('2026-12-07 10:15');
  });

  it('German weekday with a dot and "Uhr"', () => {
    const e = read('Zahnarzt\nDi. 8. Dez. 14 Uhr\nPraxis Dr. Huber');
    expect(at(e.start)).toBe('2026-12-08 14:00');
    expect(e.location).toBe('Praxis Dr. Huber');
  });

  it('short German day lists repeat', () => {
    const e = read('Sport\njeden Mo und Do 18 Uhr');
    expect(e.repeat).toMatchObject({ freq: 'weekly', days: [1, 4] });
    expect(at(e.start)).toBe('2026-12-03 18:00');
  });

  it('every two weeks on a day', () => {
    expect(read('Sync\nevery 2 weeks on Friday 15:00').repeat).toMatchObject({ freq: 'weekly', interval: 2, days: [5] });
    expect(read('Sync\nalle zwei Wochen freitags 15 Uhr').repeat).toMatchObject({ freq: 'weekly', interval: 2, days: [5] });
  });
});

describe('editing a line changes the fields', () => {
  it('each line edit changes its own field and nothing else', () => {
    const before = read('Dentist\ntomorrow 14:00\nRoom 5\nbring X-ray');
    const title = read('Orthodontist\ntomorrow 14:00\nRoom 5\nbring X-ray');
    expect(title.title).toBe('Orthodontist');
    expect(at(title.start)).toBe(at(before.start));
    const time = read('Dentist\nfri 9:30\nRoom 5\nbring X-ray');
    expect(at(time.start)).toBe('2026-12-04 09:30');
    expect(time.location).toBe('Room 5');
    const place = read('Dentist\ntomorrow 14:00\nRoom 7\nbring X-ray');
    expect(place.location).toBe('Room 7');
    expect(place.description).toBe('bring X-ray');
  });

  it('turning the time into a deadline and back', () => {
    expect(read('Essay\nfri 17:00').kind).toBe('event');
    expect(read('Essay\ndue fri 17:00').kind).toBe('deadline');
    expect(read('Essay\nfri 17:00').kind).toBe('event');
  });

  it('adding and removing a repeat', () => {
    expect(read('Standup\nmon 9:00').repeat).toBeNull();
    expect(read('Standup\nmon 9:00 weekly').repeat?.freq).toBe('weekly');
    expect(read('Standup\nmon 9:00').repeat).toBeNull();
  });

  it('moving the time line keeps every field', () => {
    const a = read('Dentist\ntomorrow 14:00\nRoom 5');
    const b = read('Dentist\nRoom 5\ntomorrow 14:00');
    expect([b.title, at(b.start), b.location]).toEqual([a.title, at(a.start), a.location]);
  });
});

describe('a field changed in the card is written into its line', () => {
  const roles = (t: string) => read(t).lineRoles!;
  const edit = (t: string, f: LineField, v: string) => withLine(t, roles(t), f, v);

  it('title', () => {
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5', 'title', 'Orthodontist')).toBe('Orthodontist\ntomorrow 14:00\nRoom 5');
  });

  it('place: replaced, added after the time, added after an empty time line', () => {
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5', 'location', 'Room 7')).toBe('Dentist\ntomorrow 14:00\nRoom 7');
    expect(edit('Dentist\ntomorrow 14:00', 'location', 'Room 7')).toBe('Dentist\ntomorrow 14:00\nRoom 7');
    const t = edit('Dentist', 'location', 'Praxis Huber');
    expect(t).toBe('Dentist\n\nPraxis Huber');
    expect(read(t).location).toBe('Praxis Huber');
  });

  it('place where the time is on the last line', () => {
    const t = edit('Report\nRoom 5\ndue Friday', 'location', 'Room 9');
    expect(t).toBe('Report\nRoom 9\ndue Friday');
    expect(read(t).kind).toBe('deadline');
  });

  it('place cleared: an empty line keeps the notes in their place', () => {
    const t = edit('Dentist\ntomorrow 14:00\nRoom 5\nbring X-ray', 'location', '');
    expect(t).toBe('Dentist\ntomorrow 14:00\n\nbring X-ray');
    expect(read(t).description).toBe('bring X-ray');
    expect(read(t).location).toBe('');
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5', 'location', '')).toBe('Dentist\ntomorrow 14:00');
  });

  it('notes: added, replaced, several lines, removed', () => {
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5', 'notes', 'bring X-ray')).toBe('Dentist\ntomorrow 14:00\nRoom 5\nbring X-ray');
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5\nold', 'notes', 'new\nand more')).toBe('Dentist\ntomorrow 14:00\nRoom 5\nnew\nand more');
    expect(edit('Dentist\ntomorrow 14:00\nRoom 5\nold', 'notes', '')).toBe('Dentist\ntomorrow 14:00\nRoom 5');
    const t = edit('Dentist\ntomorrow 14:00', 'notes', 'bring X-ray');
    expect(t).toBe('Dentist\ntomorrow 14:00\n\nbring X-ray');
    expect(read(t).description).toBe('bring X-ray');
    expect(read(t).location).toBe('');
  });

  it('time: replaced in place, or put in as line 2', () => {
    expect(edit('Report\nRoom 5\ndue Friday', 'when', 'due Monday')).toBe('Report\nRoom 5\ndue Monday');
    const t = edit('Team call\nZoom', 'when', 'fri 15:00');
    expect(t).toBe('Team call\nfri 15:00\nZoom');
    expect(read(t).location).toBe('Zoom');
    expect(at(read(t).start)).toBe('2026-12-04 15:00');
  });

  it('a title with line breaks pasted into the field stays one line', () => {
    expect(edit('A\nfri 9:00', 'title', 'Two\nwords')).toBe('Two words\nfri 9:00');
  });
});

describe('the time written by the card reads back as the same time', () => {
  const d = (y: number, m: number, dd: number, h = 0, mi = 0) => new Date(y, m - 1, dd, h, mi);
  const rep = (r: Partial<Repeat> & Pick<Repeat, 'freq'>): Repeat => ({ interval: 1, days: [], until: null, count: null, ...r });
  const cases: [string, Parameters<typeof whenToText>[0]][] = [
    ['timed', { start: d(2026, 12, 8, 14), end: d(2026, 12, 8, 15), allDay: false, kind: 'event', repeat: null }],
    ['timed with minutes', { start: d(2026, 12, 8, 9, 45), end: d(2026, 12, 8, 11, 15), allDay: false, kind: 'event', repeat: null }],
    ['today', { start: d(2026, 12, 3, 18), end: d(2026, 12, 3, 19), allDay: false, kind: 'event', repeat: null }],
    ['next year', { start: d(2027, 3, 14, 10), end: d(2027, 3, 14, 11), allDay: false, kind: 'event', repeat: null }],
    ['in the past', { start: d(2026, 11, 20, 10), end: d(2026, 11, 20, 11), allDay: false, kind: 'event', repeat: null }],
    ['overnight', { start: d(2026, 12, 8, 22), end: d(2026, 12, 9, 1), allDay: false, kind: 'event', repeat: null }],
    ['all day', { start: d(2026, 12, 8), end: d(2026, 12, 8), allDay: true, kind: 'event', repeat: null }],
    ['several days', { start: d(2026, 12, 8), end: d(2026, 12, 10), allDay: true, kind: 'event', repeat: null }],
    ['deadline with time', { start: d(2026, 12, 8, 17), end: d(2026, 12, 8, 17), allDay: false, kind: 'deadline', repeat: null }],
    ['deadline all day', { start: d(2026, 12, 15), end: d(2026, 12, 15), allDay: true, kind: 'deadline', repeat: null }],
    ['daily', { start: d(2026, 12, 8, 9), end: d(2026, 12, 8, 9, 15), allDay: false, kind: 'event', repeat: rep({ freq: 'daily' }) }],
    ['weekly', { start: d(2026, 12, 8, 9), end: d(2026, 12, 8, 10), allDay: false, kind: 'event', repeat: rep({ freq: 'weekly', days: [2] }) }],
    ['weekly on two days', { start: d(2026, 12, 7, 18), end: d(2026, 12, 7, 19), allDay: false, kind: 'event', repeat: rep({ freq: 'weekly', days: [1, 4] }) }],
    ['every other week', { start: d(2026, 12, 4, 15), end: d(2026, 12, 4, 16), allDay: false, kind: 'event', repeat: rep({ freq: 'weekly', interval: 2, days: [5] }) }],
    ['every 2 weeks on two days', { start: d(2026, 12, 7, 18), end: d(2026, 12, 7, 19), allDay: false, kind: 'event', repeat: rep({ freq: 'weekly', interval: 2, days: [1, 4] }) }],
    ['monthly 6 times', { start: d(2026, 12, 8, 10), end: d(2026, 12, 8, 11), allDay: false, kind: 'event', repeat: rep({ freq: 'monthly', count: 6 }) }],
    ['yearly birthday', { start: d(2027, 3, 14), end: d(2027, 3, 14), allDay: true, kind: 'event', repeat: rep({ freq: 'yearly' }) }],
    ['daily until', { start: d(2026, 12, 8, 10), end: d(2026, 12, 8, 11), allDay: false, kind: 'event', repeat: rep({ freq: 'daily', until: d(2027, 3, 31, 23, 59) }) }],
  ];

  const same = (e: ParsedEvent, v: Parameters<typeof whenToText>[0]) => {
    expect(at(e.start)).toBe(at(v.start));
    expect(e.allDay).toBe(v.allDay);
    expect(e.kind).toBe(v.kind);
    if (v.kind === 'event' && !v.allDay) expect(at(e.end)).toBe(at(v.end));
    if (v.allDay && v.kind === 'event') expect(day(e.end)).toBe(day(v.end));
    if (v.repeat) {
      expect(e.repeat).toMatchObject({ freq: v.repeat.freq, interval: v.repeat.interval, count: v.repeat.count });
      if (v.repeat.days.length > 1) expect(e.repeat?.days).toEqual(v.repeat.days);
      expect(day(e.repeat!.until)).toBe(day(v.repeat.until));
    } else expect(e.repeat).toBeNull();
  };

  for (const lang of ['en', 'de'] as const) {
    for (const [name, v] of cases) {
      it(`${lang}: ${name}`, () => {
        const text = whenToText(v, lang, now);
        const e = read(`${lang === 'de' ? 'Termin' : 'Event'}\n${text}\nRoom 5`);
        expect(e.lineRoles?.when, text).toBe(1);
        expect(e.location, text).toBe('Room 5');
        same(e, v);
      });
    }
  }

  it('the words look like what a person would type', () => {
    expect(whenToText(cases[0][1], 'en', now)).toBe('Tue 8 Dec 14:00–15:00');
    expect(whenToText(cases[0][1], 'de', now)).toBe('Di 8. Dez 14:00–15:00');
    expect(whenToText(cases[8][1], 'en', now)).toBe('due Tue 8 Dec 17:00');
    expect(whenToText(cases[12][1], 'en', now)).toBe('Mon 7 Dec 18:00–19:00 every Monday and Thursday');
    expect(whenToText(cases[16][1], 'de', now)).toBe('So 14. März 2027 jährlich');
  });
});

describe('notes from the card go last, whatever the order of the lines', () => {
  const edit = (t: string, v: string) => withLine(t, parseLines(t, { now }).lineRoles!, 'notes', v);
  it('time on the last line: notes after it', () => {
    const t = edit('Report\nRoom 5\ndue Friday', 'print 3 copies');
    expect(t).toBe('Report\nRoom 5\ndue Friday\nprint 3 copies');
    const e = parseLines(t, { now });
    expect([e.location, e.description, e.kind]).toEqual(['Room 5', 'print 3 copies', 'deadline']);
  });
  it('title only: empty time and place lines in front', () => {
    const t = edit('Ideas', 'one\ntwo');
    expect(t).toBe('Ideas\n\n\none\ntwo');
    const e = parseLines(t, { now });
    expect([e.location, e.description, e.start]).toEqual(['', 'one\ntwo', null]);
  });
  it('notes before the time line are replaced where they are', () => {
    const t = edit('Report\nRoom 5\nold note\ndue Friday', 'new note');
    expect(t).toBe('Report\nRoom 5\nnew note\ndue Friday');
  });
  it('after clearing the place, the empty place line stays and the time is still found', () => {
    const roles = parseLines('Report\nRoom 5\ndue Friday\nprint', { now }).lineRoles!;
    const t = withLine('Report\nRoom 5\ndue Friday\nprint', roles, 'location', '');
    expect(t).toBe('Report\n\ndue Friday\nprint');
    const e = parseLines(t, { now });
    expect([e.location, e.description, e.kind]).toEqual(['', 'print', 'deadline']);
  });
});
