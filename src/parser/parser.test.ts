import { describe, expect, it } from 'vitest';
import { parseEvent, parseWhen } from './index';

// Thursday, 3 December 2026, 10:00 local time.
const now = new Date(2026, 11, 3, 10, 0);
const parse = (text: string) => parseEvent(text, { now });

function at(d: Date | null): string {
  if (!d) return 'none';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Checks the fields that matter, and that no date text leaked into the title or description. */
function expectEvent(
  text: string,
  want: {
    title: string;
    start: string;
    end?: string;
    allDay?: boolean;
    kind?: 'event' | 'deadline';
    location?: string;
    description?: string;
    lang?: string;
  },
) {
  const e = parse(text);
  expect(e.title, 'title').toBe(want.title);
  expect(at(e.start), 'start').toBe(want.start);
  if (want.end) expect(at(e.end), 'end').toBe(want.end);
  expect(e.allDay, 'allDay').toBe(want.allDay ?? false);
  expect(e.kind, 'kind').toBe(want.kind ?? 'event');
  expect(e.location, 'location').toBe(want.location ?? '');
  expect(e.description, 'description').toBe(want.description ?? '');
  if (want.lang) expect(e.lang, 'lang').toBe(want.lang);
  return e;
}

describe('German', () => {
  it('appointment with weekday and hour', () =>
    expectEvent('Termin beim Zahnarzt am Dienstag um 14 Uhr', {
      title: 'Termin beim Zahnarzt',
      start: '2026-12-08 14:00',
      end: '2026-12-08 15:00',
      lang: 'de',
    }));

  it('deadline with a short date and no year', () =>
    expectEvent('Abgabe Projektbericht bis 15.12.', {
      title: 'Abgabe Projektbericht',
      start: '2026-12-15 00:00',
      allDay: true,
      kind: 'deadline',
    }));

  it('time range and room', () =>
    expectEvent('Meeting morgen 14-15 Uhr im Raum 2.1.05', {
      title: 'Meeting',
      start: '2026-12-04 14:00',
      end: '2026-12-04 15:00',
      location: 'Raum 2.1.05',
    }));

  it('range with von/bis and a café', () =>
    expectEvent('Treffen mit Lisa übermorgen von 18 bis 20 Uhr im Café Central', {
      title: 'Treffen mit Lisa',
      start: '2026-12-05 18:00',
      end: '2026-12-05 20:00',
      location: 'Café Central',
    }));

  it('short date rolls into next year when it has passed', () =>
    expectEvent('Zahnarzt 12.1. 9:30', { title: 'Zahnarzt', start: '2027-01-12 09:30' }));

  it('email: greeting, reminder filler, room, sign-off', () =>
    expectEvent(
      'Hallo zusammen,\nkurze Erinnerung: unsere Teambesprechung ist am Freitag um 10 Uhr im Raum B.204.\nBitte bringt eure Folien mit.\n\nViele Grüße\nAnna',
      {
        title: 'Teambesprechung',
        start: '2026-12-04 10:00', // Friday is tomorrow
        location: 'Raum B.204',
        description: 'Bitte bringt eure Folien mit.',
      },
    ));

  it('greeting on the same line as the message', () =>
    expectEvent('Hallo zusammen, kurze Erinnerung: unsere Teambesprechung ist am Freitag um 10 Uhr im Raum B.204.', {
      title: 'Teambesprechung',
      start: '2026-12-04 10:00',
      location: 'Raum B.204',
    }));

  it('labelled invitation', () =>
    expectEvent('Betreff: Lerngruppe Statistik\nDatum: 09.12.2026\nUhrzeit: 16:00 - 17:30\nOrt: Bibliothek, 2. Stock', {
      title: 'Lerngruppe Statistik',
      start: '2026-12-09 16:00',
      end: '2026-12-09 17:30',
      location: 'Bibliothek, 2. Stock',
      lang: 'de',
    }));

  it('duration in hours', () =>
    expectEvent('Klausur Mathe 20.01.2027 9:00 für 2 Stunden', {
      title: 'Klausur Mathe',
      start: '2027-01-20 09:00',
      end: '2027-01-20 11:00',
    }));
});

describe('English', () => {
  it('weekday, pm time and a place after "at"', () =>
    expectEvent('Lunch with Anna Tue 2pm at Cafe Luna', {
      title: 'Lunch with Anna',
      start: '2026-12-08 14:00',
      end: '2026-12-08 15:00',
      location: 'Cafe Luna',
      lang: 'en',
    }));

  it('"due" makes a deadline and is cut from the title', () =>
    expectEvent('Report due next Friday', {
      title: 'Report',
      start: '2026-12-11 00:00',
      allDay: true,
      kind: 'deadline',
    }));

  it('duration after the time', () =>
    expectEvent('Standup tomorrow at 9:30 for 15 min', {
      title: 'Standup',
      start: '2026-12-04 09:30',
      end: '2026-12-04 09:45',
    }));

  it('day-first numeric date and a room number that must not become a date', () =>
    expectEvent('Dentist 12/03 3-4pm Room 2.1.05', {
      title: 'Dentist',
      start: '2027-03-12 15:00',
      end: '2027-03-12 16:00',
      location: 'Room 2.1.05',
    }));

  it('meeting link becomes the place', () =>
    expectEvent('Zoom call tomorrow 11am https://us02web.zoom.us/j/123456', {
      title: 'Zoom call',
      start: '2026-12-04 11:00',
      location: 'https://us02web.zoom.us/j/123456',
    }));

  it('"by" makes a deadline', () =>
    expectEvent('Pay rent by 1.1.', { title: 'Pay rent', start: '2027-01-01 00:00', allDay: true, kind: 'deadline' }));

  it('time only means the next time that clock comes round', () =>
    expectEvent('Call with Max 15:00', { title: 'Call with Max', start: '2026-12-03 15:00' }));

  it('labelled email keeps only the real body as description', () =>
    expectEvent(
      'Hi Gleb,\n\nSubject: Project kickoff\nDate: 12 December 2026\nTime: 14:00 - 15:30\nLocation: Room 2.1.05\n\nPlease bring your laptop.\n\nBest,\nTom',
      {
        title: 'Project kickoff',
        start: '2026-12-12 14:00',
        end: '2026-12-12 15:30',
        location: 'Room 2.1.05',
        description: 'Please bring your laptop.',
      },
    ));

  it('date and time on separate lines', () =>
    expectEvent('Workshop on UX research\nThursday 17 December\n10:00 - 12:00\nRoom 1.101', {
      title: 'Workshop on UX research',
      start: '2026-12-17 10:00',
      end: '2026-12-17 12:00',
      location: 'Room 1.101',
    }));

  it('reminder filler is dropped from the title', () =>
    expectEvent('Just a reminder that our design review is on Monday at 4pm', {
      title: 'Design review',
      start: '2026-12-07 16:00',
    }));

  it('text with no date keeps the title and leaves the date empty', () => {
    const e = expectEvent('Buy milk', { title: 'Buy milk', start: 'none' });
    expect(e.confidence.when).toBe('low');
  });
});

describe('harder cases', () => {
  it('date range over several days', () =>
    expectEvent('Konferenz 14.01.2027 - 16.01.2027 in Berlin', {
      title: 'Konferenz',
      location: 'Berlin',
      start: '2027-01-14 00:00',
      end: '2027-01-16 00:00',
      allDay: true,
    }));

  it('month name before the day is not read as a year', () =>
    expectEvent('Jan 15 3pm thesis meeting', { title: 'Thesis meeting', start: '2027-01-15 15:00' }));

  it('exam line with commas', () =>
    expectEvent('Exam: Linear Algebra, 20.01.2027, 09:00, Hörsaal A1', {
      title: 'Exam: Linear Algebra',
      start: '2027-01-20 09:00',
      location: 'Hörsaal A1',
    }));

  it('German "Abgabe am" keeps the noun', () =>
    expectEvent('Abgabe am 18.12. um 23:59', {
      title: 'Abgabe',
      start: '2026-12-18 23:59',
      kind: 'deadline',
    }));

  it('English deadline noun on its own', () =>
    expectEvent('Thesis deadline is January 15', {
      title: 'Thesis deadline',
      start: '2027-01-15 00:00',
      allDay: true,
      kind: 'deadline',
    }));

  it('a place stops before the date that follows it', () =>
    expectEvent('Dinner at Mama Rosa Saturday 7pm', {
      title: 'Dinner',
      start: '2026-12-05 19:00',
      location: 'Mama Rosa',
    }));

  it('a place stops at the end of its sentence; the next sentence becomes notes', () =>
    expectEvent('Hi Gleb, quick reminder that our design review is tomorrow 3-4:30pm at Nordkraft. Bring the prototype!', {
      title: 'Design review',
      start: '2026-12-04 15:00',
      end: '2026-12-04 16:30',
      location: 'Nordkraft',
      description: 'Bring the prototype!',
    }));

  it('a place after the date', () =>
    expectEvent('Gym on Saturday 10:00 @ FitX', { title: 'Gym', start: '2026-12-05 10:00', location: 'FitX' }));
});

describe('spans', () => {
  it('never overlap between when and location', () => {
    const e = parse('Meeting morgen 14-15 Uhr im Raum 2.1.05');
    const when = e.spans.filter((s) => s.role === 'when');
    const loc = e.spans.filter((s) => s.role === 'location');
    for (const w of when) for (const l of loc) expect(w.end <= l.start || l.end <= w.start).toBe(true);
  });

  it('cover the date text', () => {
    const text = 'Lunch with Anna Tue 2pm at Cafe Luna';
    const e = parse(text);
    const when = e.spans.find((s) => s.role === 'when')!;
    expect(text.slice(when.start, when.end)).toBe('Tue 2pm');
  });
});

describe('parseWhen (editing the When field)', () => {
  const day = new Date(2026, 11, 10, 9, 0);
  it('a time alone keeps the event day', () => {
    const w = parseWhen('15:30', day, { now })!;
    expect(at(w.start)).toBe('2026-12-10 15:30');
    expect(at(w.end)).toBe('2026-12-10 16:30');
  });
  it('a full phrase replaces it', () => {
    const w = parseWhen('fri 3-5pm', day, { now })!;
    expect(at(w.start)).toBe('2026-12-04 15:00');
    expect(at(w.end)).toBe('2026-12-04 17:00');
  });
  it('German', () => {
    const w = parseWhen('morgen 9 Uhr', day, { now })!;
    expect(at(w.start)).toBe('2026-12-04 09:00');
  });
});

describe('spoken times, parts of the day and word orders', () => {
  it('reads clock words', () => {
    expectEvent('team meeting tomorrow at half past 3', { title: 'Team meeting', start: '2026-12-04 15:30', end: '2026-12-04 16:30' });
    expectEvent('Gym tomorrow at quarter to 7', { title: 'Gym', start: '2026-12-04 18:45' });
    expectEvent('Meeting at a quarter past ten tomorrow', { title: 'Meeting', start: '2026-12-04 10:15' });
    expectEvent('Teambesprechung morgen um halb drei', { title: 'Teambesprechung', start: '2026-12-04 14:30' });
    expectEvent('Teambesprechung morgen um viertel nach 3', { title: 'Teambesprechung', start: '2026-12-04 15:15' });
    expectEvent('Teambesprechung morgen um viertel vor 4', { title: 'Teambesprechung', start: '2026-12-04 15:45' });
    expectEvent('team meeting tomorrow 15h', { title: 'Team meeting', start: '2026-12-04 15:00' });
    expectEvent('Kaffee um 3 mit Anna', { title: 'Kaffee mit Anna', start: '2026-12-04 15:00' });
    expectEvent('Um 3 am Freitag Arzttermin', { title: 'Arzttermin', start: '2026-12-04 15:00' });
  });

  it('turns a part of the day into a typical time, marked as a guess', () => {
    const e = expectEvent('call Max tomorrow morning', { title: 'Call Max', start: '2026-12-04 09:00' });
    expect(e.confidence.when).toBe('low');
    expectEvent('dinner tonight', { title: 'Dinner', start: '2026-12-03 19:00' });
    expectEvent('Fitness morgen Abend', { title: 'Fitness', start: '2026-12-04 19:00' });
    expectEvent('Anruf bei Max morgen früh', { title: 'Anruf bei Max', start: '2026-12-04 09:00' });
    expectEvent('morgen früh 7 Uhr Joggen', { title: 'Joggen', start: '2026-12-04 07:00' });
  });

  it('handles dates written in more ways', () => {
    expectEvent('Klausur am Freitag, den 11.12. um 9 Uhr im Hörsaal A1', { title: 'Klausur', start: '2026-12-11 09:00', location: 'Hörsaal A1' });
    expectEvent('Konferenz 12.-14.12.', { title: 'Konferenz', start: '2026-12-12 00:00', end: '2026-12-14 00:00', allDay: true });
    expectEvent('Wandern nächstes Wochenende', { title: 'Wandern', start: '2026-12-12 00:00', allDay: true });
    expectEvent('Sauna am Wochenende', { title: 'Sauna', start: '2026-12-05 00:00', allDay: true });
    expectEvent('Dinner 24.12 18:00', { title: 'Dinner', start: '2026-12-24 18:00' });
    expectEvent('Treffen am Donnerstag nächster Woche um 10', { title: 'Treffen', start: '2026-12-10 10:00' });
    expectEvent('Lerngruppe um halb drei nächste Woche Montag', { title: 'Lerngruppe', start: '2026-12-07 14:30' });
    expectEvent('party saturday 8pm till late', { title: 'Party', start: '2026-12-05 20:00' });
    expectEvent('Party am Samstag ab 20 Uhr bis open end', { title: 'Party', start: '2026-12-05 20:00' });
  });

  it('keeps title words that look like time zones', () => {
    expectEvent('At 15:00 on Friday Vet appointment for Luna', { title: 'Vet appointment for Luna', start: '2026-12-04 15:00' });
  });

  it('finds the title wherever the place and time are', () => {
    expectEvent('At Cafe Luna tomorrow 3pm: coffee with Sarah', { title: 'Coffee with Sarah', start: '2026-12-04 15:00', location: 'Cafe Luna' });
    expectEvent('Tomorrow coffee with Sarah at 3pm at Cafe Luna', { title: 'Coffee with Sarah', start: '2026-12-04 15:00', location: 'Cafe Luna' });
    expectEvent('Location: Cafe Luna, Monday 3pm, coffee with Sarah', { title: 'Coffee with Sarah', start: '2026-12-07 15:00', location: 'Cafe Luna' });
    expectEvent('Ort: Café Central, Montag 15 Uhr, Kaffee mit Jonas', { title: 'Kaffee mit Jonas', start: '2026-12-07 15:00', location: 'Café Central' });
    expectEvent('tomorrow at Starbucks with Anna at 4', { title: 'Meeting with Anna', start: '2026-12-04 16:00', location: 'Starbucks' });
    expectEvent('Interview at Siemens in Munich on Dec 8 at 2:30pm', { title: 'Interview', start: '2026-12-08 14:30', location: 'Siemens, Munich' });
    expectEvent('Deadline: Friday 12:00', { title: 'Deadline', start: '2026-12-04 12:00', kind: 'deadline' });
  });

  it('places before or after the time, and listing style', () => {
    expectEvent('At Café Luna tomorrow 7pm: dinner with Sara', { title: 'Dinner with Sara', start: '2026-12-04 19:00', location: 'Café Luna' });
    expectEvent("Friday 1pm lunch at Nando's with Tom", { title: 'Lunch with Tom', start: '2026-12-04 13:00', location: "Nando's" });
    expectEvent('Im Büro am Montag um 9 Teamrunde', { title: 'Teamrunde', start: '2026-12-07 09:00', location: 'Büro' });
    expectEvent('Morgen 19 Uhr Kino mit Lisa im Cinemaxx', { title: 'Kino mit Lisa', start: '2026-12-04 19:00', location: 'Cinemaxx' });
    expectEvent('Concert, Olympiahalle, 20.12., 19:30', { title: 'Concert', start: '2026-12-20 19:30', location: 'Olympiahalle' });
    expectEvent('Dinner 8pm Sat @ The Ivy', { title: 'Dinner', start: '2026-12-05 20:00', location: 'The Ivy' });
  });

  it('office shorthand: EOD, after work, Feierabend', () => {
    expectEvent('Submit report by EOD Friday', { title: 'Submit report', start: '2026-12-04 17:00', kind: 'deadline' });
    expectEvent('Report due Friday EOD', { title: 'Report', start: '2026-12-04 17:00', kind: 'deadline' });
    expectEvent('Gym tomorrow after work', { title: 'Gym', start: '2026-12-04 18:00' });
    expectEvent('Sport morgen nach Feierabend', { title: 'Sport', start: '2026-12-04 18:00' });
  });
});
