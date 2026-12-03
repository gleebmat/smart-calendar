/**
 * A generated test corpus: titles x dates x times x places x word orders, each with the answer we
 * expect. Reference time is Thursday 3 December 2026, 10:00. Generation is seeded, so the same
 * cases come out every run and a failure can be reproduced.
 */

export interface Expected {
  title: string;
  /** "YYYY-MM-DD HH:mm"; all-day events start at 00:00 */
  start: string;
  end?: string;
  allDay: boolean;
  location: string;
  kind: 'event' | 'deadline';
}

export interface Case {
  text: string;
  want: Expected;
  lang: 'en' | 'de';
}

type D = { text: string; date: [number, number, number] }; // y, m (1-12), d
type T = { text: string; start: [number, number]; end?: [number, number] } | null;
type P = { text: string; value: string } | null;

// ---------------------------------------------------------------------------------------------- English

const enTitles = [
  'Team meeting', 'Dentist appointment', 'Lunch with Anna', 'Call with Max', 'Project review', 'Yoga class',
  'Coffee with Sarah', 'Sprint planning', 'Thesis supervision', 'Job interview', 'Haircut', 'Birthday party for Tom',
  'Gym session', 'Parent-teacher meeting', 'Flight to Berlin', 'Pick up the package', 'Study group',
  'Board game night', 'Doctor appointment', 'Football training', 'Guitar lesson', '1:1 with my manager',
  'Q4 planning', 'Code review', 'Exam preparation', 'Book club', 'Movie night', 'Dinner with my parents',
  'Meeting with the landlord', 'Car service', 'Vet appointment for Luna', 'Call mom', 'Physio', 'Standup',
  'Design critique', 'Coffee chat with recruiter', 'Group project sync', 'Piano recital', 'Team lunch',
  'Workshop on UX research', 'Product demo', 'Language exchange', 'Run with Jonas', 'Hackathon kickoff',
];

const enDates: D[] = [
  { text: 'tomorrow', date: [2026, 12, 4] },
  { text: 'on Monday', date: [2026, 12, 7] },
  { text: 'Monday', date: [2026, 12, 7] },
  { text: 'on Friday', date: [2026, 12, 4] },
  { text: 'this Saturday', date: [2026, 12, 5] },
  { text: 'next Tuesday', date: [2026, 12, 8] },
  { text: 'next Friday', date: [2026, 12, 11] },
  { text: 'on Dec 12', date: [2026, 12, 12] },
  { text: 'December 12', date: [2026, 12, 12] },
  { text: 'on 12 December', date: [2026, 12, 12] },
  { text: 'Dec 12th', date: [2026, 12, 12] },
  { text: 'on the 12th of December', date: [2026, 12, 12] },
  { text: 'on 12/12', date: [2026, 12, 12] },
  { text: '12.12.', date: [2026, 12, 12] },
  { text: 'on 2026-12-12', date: [2026, 12, 12] },
  { text: 'Wed, Dec 9', date: [2026, 12, 9] },
  { text: 'Monday, December 14', date: [2026, 12, 14] },
  { text: 'on Jan 5', date: [2027, 1, 5] },
  { text: 'on the 5th of January', date: [2027, 1, 5] },
  { text: 'on 18 January 2027', date: [2027, 1, 18] },
  { text: 'on the 15th', date: [2026, 12, 15] },
  { text: 'next week Monday', date: [2026, 12, 7] },
  { text: 'in 2 days', date: [2026, 12, 5] },
];

const enTimes: T[] = [
  { text: 'at 3pm', start: [15, 0], end: [16, 0] },
  { text: 'at 3 pm', start: [15, 0], end: [16, 0] },
  { text: 'at 15:00', start: [15, 0], end: [16, 0] },
  { text: '3-4pm', start: [15, 0], end: [16, 0] },
  { text: 'from 2 to 4pm', start: [14, 0], end: [16, 0] },
  { text: '2pm to 3:30pm', start: [14, 0], end: [15, 30] },
  { text: '14:00-15:30', start: [14, 0], end: [15, 30] },
  { text: '14:00 – 15:30', start: [14, 0], end: [15, 30] },
  { text: 'at 9am', start: [9, 0], end: [10, 0] },
  { text: 'at 10:30am', start: [10, 30], end: [11, 30] },
  { text: 'at noon', start: [12, 0], end: [13, 0] },
  { text: 'at 7.30pm', start: [19, 30], end: [20, 30] },
  { text: 'between 2 and 3pm', start: [14, 0], end: [15, 0] },
  { text: '9:00-17:00', start: [9, 0], end: [17, 0] },
  { text: 'at 6:45 pm', start: [18, 45], end: [19, 45] },
  { text: 'at 11', start: [11, 0], end: [12, 0] },
  null,
  null,
];

const enPlaces: P[] = [
  { text: 'at Cafe Luna', value: 'Cafe Luna' },
  { text: 'at Starbucks', value: 'Starbucks' },
  { text: 'in Room 2.1.05', value: 'Room 2.1.05' },
  { text: 'in room 1.101', value: 'room 1.101' },
  { text: '@ FitX', value: 'FitX' },
  { text: 'at Nordkraft', value: 'Nordkraft' },
  { text: 'at the Main Library', value: 'Main Library' },
  { text: 'at Google HQ', value: 'Google HQ' },
  { text: 'in Building 5', value: 'Building 5' },
  { text: 'at Aalborg University', value: 'Aalborg University' },
  { text: 'at 221B Baker Street', value: '221B Baker Street' },
  { text: 'at St. Mary’s Church', value: 'St. Mary’s Church' },
  { text: 'https://meet.google.com/abc-defg-hij', value: 'https://meet.google.com/abc-defg-hij' },
  null,
  null,
  null,
];

type Order = (t: string, d: string, ti: string, p: string) => string;
const join = (...parts: string[]) => parts.filter(Boolean).join(' ');
const cap = (s: string) => (s.startsWith('http') ? s : s.charAt(0).toUpperCase() + s.slice(1));

const enOrders: Order[] = [
  (t, d, ti, p) => join(t, d, ti, p),
  (t, d, ti, p) => join(t, p, d, ti),
  (t, d, ti, p) => join(t, ti, d, p),
  (t, d, ti, p) => `${cap(join(d, ti))}: ${join(t, p)}`,
  (t, d, ti, p) => [t, d, ti, p].filter(Boolean).join(', '),
  (t, d, ti, p) => [t, join(d, ti), p].filter(Boolean).join(' - '),
  (t, d, ti, p) => `Reminder: ${join(t, d, ti, p)}`,
  (t, d, ti, p) => `Don't forget: ${join(t, d, ti, p)}!`,
  (t, d, ti, p) => `${join(t, d, ti, p)}.`,
  (t, d, ti, p) => join(t.toLowerCase(), d, ti, p),
];

// Deadlines: the cue word is cut, the rest is the title.
const enDeadlines: { text: (d: string) => string; title: string }[] = [
  { text: (d) => `Submit report by ${d}`, title: 'Submit report' },
  { text: (d) => `Assignment due ${d}`, title: 'Assignment' },
  { text: (d) => `Pay the invoice before ${d}`, title: 'Pay the invoice' },
  { text: (d) => `Thesis draft due on ${d}`, title: 'Thesis draft' },
  { text: (d) => `Application deadline ${d}`, title: 'Application deadline' },
  { text: (d) => `Register for exams by ${d}`, title: 'Register for exams' },
];
const deadlineDatesEn: D[] = [
  { text: 'Friday', date: [2026, 12, 4] },
  { text: 'Dec 15', date: [2026, 12, 15] },
  { text: '15.12.', date: [2026, 12, 15] },
  { text: 'January 10', date: [2027, 1, 10] },
  { text: 'next Monday', date: [2026, 12, 7] },
];

// ---------------------------------------------------------------------------------------------- German

const deTitles = [
  'Teambesprechung', 'Zahnarzttermin', 'Mittagessen mit Lisa', 'Vorlesung Mathe', 'Arzttermin', 'Fußballtraining',
  'Elternabend', 'Kaffee mit Jonas', 'Projektbesprechung', 'Lerngruppe Statistik', 'Friseur', 'Geburtstag von Oma',
  'Bewerbungsgespräch', 'Yoga Kurs', 'Klausur Lineare Algebra', 'Treffen mit dem Vermieter', 'Abendessen mit den Eltern',
  'Sprechstunde Prof. Müller', 'Physiotherapie', 'Tutorium Programmieren', 'Probe Chor', 'Werkstatttermin',
];

const deDates: D[] = [
  { text: 'morgen', date: [2026, 12, 4] },
  { text: 'übermorgen', date: [2026, 12, 5] },
  { text: 'am Montag', date: [2026, 12, 7] },
  { text: 'am Freitag', date: [2026, 12, 4] },
  { text: 'nächsten Dienstag', date: [2026, 12, 8] },
  { text: 'diesen Samstag', date: [2026, 12, 5] },
  { text: 'am 12.12.', date: [2026, 12, 12] },
  { text: '12.12.2026', date: [2026, 12, 12] },
  { text: 'am 12. Dezember', date: [2026, 12, 12] },
  { text: 'Mittwoch, 9. Dezember', date: [2026, 12, 9] },
  { text: 'am 5. Januar', date: [2027, 1, 5] },
  { text: 'am 15.', date: [2026, 12, 15] },
  { text: 'nächste Woche Montag', date: [2026, 12, 7] },
];

const deTimes: T[] = [
  { text: 'um 14 Uhr', start: [14, 0], end: [15, 0] },
  { text: 'um 14:30', start: [14, 30], end: [15, 30] },
  { text: 'um 14:30 Uhr', start: [14, 30], end: [15, 30] },
  { text: '14-15 Uhr', start: [14, 0], end: [15, 0] },
  { text: 'von 14 bis 16 Uhr', start: [14, 0], end: [16, 0] },
  { text: 'von 9:00 bis 17:00', start: [9, 0], end: [17, 0] },
  { text: 'um 9 Uhr', start: [9, 0], end: [10, 0] },
  { text: 'um 18.30 Uhr', start: [18, 30], end: [19, 30] },
  { text: 'zwischen 14 und 16 Uhr', start: [14, 0], end: [16, 0] },
  { text: '10:15–11:45', start: [10, 15], end: [11, 45] },
  null,
  null,
];

const dePlaces: P[] = [
  { text: 'im Raum 2.1.05', value: 'Raum 2.1.05' },
  { text: 'in Raum B.204', value: 'Raum B.204' },
  { text: 'im Café Central', value: 'Café Central' },
  { text: 'in der Mensa', value: 'Mensa' },
  { text: 'im Hörsaal A1', value: 'Hörsaal A1' },
  { text: '@ FitX', value: 'FitX' },
  { text: 'in der Stadtbibliothek', value: 'Stadtbibliothek' },
  { text: 'im Büro', value: 'Büro' },
  null,
  null,
];

const deOrders: Order[] = [
  (t, d, ti, p) => join(t, d, ti, p),
  (t, d, ti, p) => join(t, p, d, ti),
  (t, d, ti, p) => `${cap(join(d, ti))}: ${join(t, p)}`,
  (t, d, ti, p) => `Erinnerung: ${join(t, d, ti, p)}`,
  (t, d, ti, p) => [t, join(d, ti), p].filter(Boolean).join(' - '),
  (t, d, ti, p) => `${join(t, d, ti, p)}.`,
  (t, d, ti, p) => `Nicht vergessen: ${join(t, d, ti, p)}!`,
];

const deDeadlines: { text: (d: string) => string; title: string }[] = [
  { text: (d) => `Abgabe Hausarbeit bis ${d}`, title: 'Abgabe Hausarbeit' },
  { text: (d) => `Rechnung bezahlen bis zum ${d}`, title: 'Rechnung bezahlen' },
  { text: (d) => `Bewerbung abschicken spätestens ${d}`, title: 'Bewerbung abschicken' },
  { text: (d) => `Anmeldung zur Klausur bis ${d}`, title: 'Anmeldung zur Klausur' },
];
const deadlineDatesDe: D[] = [
  { text: 'Freitag', date: [2026, 12, 4] },
  { text: '15.12.', date: [2026, 12, 15] },
  { text: '15. Dezember', date: [2026, 12, 15] },
  { text: '10.01.2027', date: [2027, 1, 10] },
];

// ---------------------------------------------------------------------------------------------- more orders

const enTimesMore: T[] = [
  { text: 'at half past 3', start: [15, 30], end: [16, 30] },
  { text: 'at quarter to 4', start: [15, 45], end: [16, 45] },
  { text: 'at a quarter past 10', start: [10, 15], end: [11, 15] },
  { text: "at 3 o'clock", start: [15, 0], end: [16, 0] },
  { text: '15h', start: [15, 0], end: [16, 0] },
  { text: '3pm-4:30pm', start: [15, 0], end: [16, 30] },
];
const deTimesMore: T[] = [
  { text: 'um halb 3', start: [14, 30], end: [15, 30] },
  { text: 'um halb drei', start: [14, 30], end: [15, 30] },
  { text: 'um viertel nach 3', start: [15, 15], end: [16, 15] },
  { text: 'um viertel vor 4', start: [15, 45], end: [16, 45] },
  { text: 'um 3', start: [15, 0], end: [16, 0] },
  { text: 'ab 14 Uhr', start: [14, 0], end: [15, 0] },
  { text: 'gegen 15 Uhr', start: [15, 0], end: [16, 0] },
  { text: '15h', start: [15, 0], end: [16, 0] },
];

const enOrdersMore: Order[] = [
  (t, d, ti, p) => `${cap(join(p, d, ti))}: ${t}`, // "At Cafe Luna tomorrow at 3pm: Coffee with Sarah"
  (t, d, ti, p) => cap(join(d, ti, t, p)), // "Tomorrow at 3pm Coffee with Sarah at Cafe Luna"
  (t, d, ti, p) => cap(join(ti, d, t, p)), // "At 3pm tomorrow Coffee with Sarah"
  (t, d, ti, p) => join(t, p, ti, d), // "Coffee with Sarah at Cafe Luna at 3pm tomorrow"
  (t, d, ti, p) => cap(join(d, t, ti, p)), // "Tomorrow Coffee with Sarah at 3pm at Cafe Luna"
  (t, d, ti, p) => join(t, ti, p, d), // "Coffee with Sarah at 3pm at Cafe Luna tomorrow"
];
const deOrdersMore: Order[] = [
  (t, d, ti, p) => `${cap(join(p, d, ti))}: ${t}`,
  (t, d, ti, p) => cap(join(d, ti, t, p)),
  (t, d, ti, p) => cap(join(ti, d, t, p)),
  (t, d, ti, p) => join(t, p, ti, d),
  (t, d, ti, p) => cap(join(d, t, ti, p)),
];

// ---------------------------------------------------------------------------------------------- build

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}
const pick = <X>(r: () => number, list: X[]): X => list[Math.floor(r() * list.length)];

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = ([y, m, d]: [number, number, number], [h, mi]: [number, number]) => `${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(mi)}`;

function make(lang: 'en' | 'de', title: string, d: D, t: T, p: P, order: Order): Case {
  const text = order(title, d.text, t?.text ?? '', p?.text ?? '');
  return {
    text,
    lang,
    want: {
      title: cap(title),
      start: stamp(d.date, t ? t.start : [0, 0]),
      end: t?.end ? stamp(d.date, t.end) : undefined,
      allDay: !t,
      location: p?.value ?? '',
      kind: 'event',
    },
  };
}

export function generateCorpus(): Case[] {
  const out: Case[] = [];
  const r = rng(20261203);

  for (let i = 0; i < 2400; i++) {
    const order = pick(r, enOrders);
    let title = pick(r, enTitles);
    const d = pick(r, enDates);
    const t = pick(r, enTimes);
    const p = pick(r, enPlaces);
    // "Tomorrow at 3pm: ..." already starts with the date; a lower-cased title stays lower-cased.
    if (order === enOrders[9]) title = title.toLowerCase();
    out.push(make('en', title, d, t, p, order));
  }
  for (let i = 0; i < 1100; i++) {
    out.push(make('de', pick(r, deTitles), pick(r, deDates), pick(r, deTimes), pick(r, dePlaces), pick(r, deOrders)));
  }
  // Word orders added later: place first, time first, title in the middle. A seed of its own keeps the
  // cases above unchanged.
  const r2 = rng(20261204);
  for (let i = 0; i < 1200; i++) {
    const order = pick(r2, enOrdersMore);
    out.push(make('en', pick(r2, enTitles), pick(r2, enDates), pick(r2, [...enTimes, ...enTimesMore]), pick(r2, enPlaces), order));
  }
  for (let i = 0; i < 600; i++) {
    const order = pick(r2, deOrdersMore);
    out.push(make('de', pick(r2, deTitles), pick(r2, deDates), pick(r2, [...deTimes, ...deTimesMore]), pick(r2, dePlaces), order));
  }
  for (const dl of enDeadlines)
    for (const d of deadlineDatesEn)
      out.push({
        text: dl.text(d.text),
        lang: 'en',
        want: { title: dl.title, start: stamp(d.date, [0, 0]), allDay: true, location: '', kind: 'deadline' },
      });
  for (const dl of deDeadlines)
    for (const d of deadlineDatesDe)
      out.push({
        text: dl.text(d.text),
        lang: 'de',
        want: { title: dl.title, start: stamp(d.date, [0, 0]), allDay: true, location: '', kind: 'deadline' },
      });
  return out;
}
