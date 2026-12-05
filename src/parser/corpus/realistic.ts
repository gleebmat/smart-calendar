/**
 * Real-world text the way people actually paste it: whole emails, chat messages, event pages,
 * university portals. Reference time: Thursday 3 December 2026, 10:00.
 */
import type { Case } from './generate';

const e = (
  text: string,
  title: string,
  start: string,
  more: { end?: string; allDay?: boolean; location?: string; kind?: 'event' | 'deadline' } = {},
): Case => ({
  text,
  lang: 'en',
  want: { title, start, end: more.end, allDay: more.allDay ?? false, location: more.location ?? '', kind: more.kind ?? 'event' },
});

export const realistic: Case[] = [
  // ---------------------------------------------------------------- emails
  e(
    `Hi Gleb,

I hope you're doing well! I'd like to invite you to a short interview for the Junior Developer position.
Would Tuesday, December 8 at 2:30 PM work for you? We'll meet at our office, Vesterbro 12, 3rd floor.
The interview will take about 45 minutes.

Best regards,
Maria Jensen
HR, Nordic Apps`,
    'Short interview for the Junior Developer position',
    '2026-12-08 14:30',
    { end: '2026-12-08 15:15', location: 'Vesterbro 12, 3rd floor' },
  ),
  e(
    `Subject: Sprint retro moved

Hey team, the sprint retro is moved to Friday 11:00-12:00 in Meeting Room Oslo. Please add your notes to the board beforehand.

Thanks,
Jonas`,
    'Sprint retro moved',
    '2026-12-04 11:00',
    { end: '2026-12-04 12:00', location: 'Meeting Room Oslo' },
  ),
  e(
    `Dear students,
the exam in Machine Learning will take place on 18 January 2027 from 09:00 to 13:00 in Lecture Hall A.
Remember to bring your student ID.`,
    'Exam in Machine Learning',
    '2027-01-18 09:00',
    { end: '2027-01-18 13:00', location: 'Lecture Hall A' },
  ),
  e(
    `Your appointment is confirmed.
Date: Monday, 14 December 2026
Time: 08:15
Location: Aalborg Dental Clinic, Boulevarden 9
Please arrive 10 minutes early.`,
    'Your appointment is confirmed',
    '2026-12-14 08:15',
    { location: 'Aalborg Dental Clinic, Boulevarden 9' },
  ),
  e(
    `Reminder: your flight SK1234 to Copenhagen departs on Dec 20 at 6:40am.`,
    'Your flight SK1234 to Copenhagen departs',
    '2026-12-20 06:40',
  ),
  e(
    `Thesis meeting
When: Wednesday, December 9, 2026 10:00 AM-11:00 AM
Where: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc`,
    'Thesis meeting',
    '2026-12-09 10:00',
    { end: '2026-12-09 11:00', location: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc' },
  ),

  // ---------------------------------------------------------------- chat
  e('lunch tmrw 12:30 at the canteen?', 'Lunch', '2026-12-04 12:30', { end: '2026-12-04 13:30', location: 'canteen' }),
  e('hey can we do a call on monday at 4?', 'Call', '2026-12-07 16:00', { end: '2026-12-07 17:00' }),
  e('Movie night at my place this Saturday 8pm 🍿', 'Movie night', '2026-12-05 20:00', { end: '2026-12-05 21:00', location: 'my place' }),
  e('football tomorrow 18:00 @ Hasseris court, bring a ball', 'Football', '2026-12-04 18:00', { end: '2026-12-04 19:00', location: 'Hasseris court' }),
  e("Don't forget mom's birthday on Dec 17!", "Mom's birthday", '2026-12-17 00:00', { allDay: true }),
  e('Standup 9:30 daily in Room 3.204', 'Standup', '2026-12-04 09:30', { end: '2026-12-04 10:30', location: 'Room 3.204' }),

  // ---------------------------------------------------------------- event pages and portals
  e(
    `Christmas Market Opening
Saturday, December 12 · 4:00 – 9:00 pm
Gammeltorv, Aalborg`,
    'Christmas Market Opening',
    '2026-12-12 16:00',
    { end: '2026-12-12 21:00', location: 'Gammeltorv, Aalborg' },
  ),
  e(
    `DevFest Aalborg 2026 – Tickets on sale now!
Join us on 10 December from 9am to 5pm at Nordkraft for talks and workshops.`,
    'DevFest Aalborg 2026 – Tickets on sale now',
    '2026-12-10 09:00',
    { end: '2026-12-10 17:00', location: 'Nordkraft' },
  ),
  e(
    `Course: Algorithms and Data Structures
Lecture 9 – Graph algorithms
Thu 10 Dec 2026, 08:15–10:00, Room 0.1.12`,
    'Algorithms and Data Structures',
    '2026-12-10 08:15',
    { end: '2026-12-10 10:00', location: 'Room 0.1.12' },
  ),

  // ---------------------------------------------------------------- deadlines
  e('Hand in the portfolio no later than 15 December, 23:59.', 'Hand in the portfolio', '2026-12-15 23:59', { end: '2026-12-15 23:59', kind: 'deadline' }),
  e('The deadline for the project report is Friday, December 18.', 'Deadline for the project report', '2026-12-18 00:00', { allDay: true, kind: 'deadline' }),
  e('Rent is due on the 1st', 'Rent', '2027-01-01 00:00', { allDay: true, kind: 'deadline' }),

  // ---------------------------------------------------------------- German
  de(
    `Hallo Gleb,

wie besprochen treffen wir uns am Dienstag, den 8. Dezember um 15 Uhr im Café Ludwig.

Viele Grüße
Paul`,
    'Treffen',
    '2026-12-08 15:00',
    { end: '2026-12-08 16:00', location: 'Café Ludwig' },
  ),
  de('Arzttermin morgen um 8:45 bei Dr. Schmidt', 'Arzttermin bei Dr. Schmidt', '2026-12-04 08:45', { end: '2026-12-04 09:45' }),
  de(
    `Liebe Eltern,
der Elternabend findet am Mittwoch, 16.12., von 19:00 bis 20:30 Uhr in der Aula statt.`,
    'Elternabend',
    '2026-12-16 19:00',
    { end: '2026-12-16 20:30', location: 'Aula' },
  ),
  de('Weihnachtsfeier Team: Freitag 18.12. ab 18 Uhr im Brauhaus', 'Weihnachtsfeier Team', '2026-12-18 18:00', { end: '2026-12-18 19:00', location: 'Brauhaus' }),
  de('Die Hausarbeit muss bis spätestens 31.01.2027 eingereicht werden.', 'Die Hausarbeit muss eingereicht werden', '2027-01-31 00:00', { allDay: true, kind: 'deadline' }),
  de('morgen früh 7 Uhr Joggen', 'Joggen', '2026-12-04 07:00', { end: '2026-12-04 08:00' }),
  de('Probe: Do 10.12. 19:30–21:30, Gemeindesaal', 'Probe', '2026-12-10 19:30', { end: '2026-12-10 21:30', location: 'Gemeindesaal' }),

  // ---------------------------------------------------------------- added 2026-12-04: chats, bookings, shorthand
  e('lunch tmrw 12:30 at Mensa?', 'Lunch', '2026-12-04 12:30', { end: '2026-12-04 13:30', location: 'Mensa' }),
  e('Call with Anna next Tuesday 4-5pm', 'Call with Anna', '2026-12-08 16:00', { end: '2026-12-08 17:00' }),
  e('Haircut Sat 10am', 'Haircut', '2026-12-05 10:00', { end: '2026-12-05 11:00' }),
  e('Project presentation on 15 Dec, 9:00-10:30, Room B204', 'Project presentation', '2026-12-15 09:00', { end: '2026-12-15 10:30', location: 'Room B204' }),
  e('Submit the lab report by Friday 23:59', 'Submit the lab report', '2026-12-04 23:59', { kind: 'deadline' }),
  e('Flight LH 1234 departs 7 Jan 2027 06:40', 'Flight LH 1234 departs', '2027-01-07 06:40', { end: '2027-01-07 07:40' }),
  e(
    `Your table is booked!
Restaurant Nordlys
Saturday, 12 December 2026 at 19:30
Party of 4`,
    'Your table is booked',
    '2026-12-12 19:30',
    { end: '2026-12-12 20:30' },
  ),
  e("Movie night 🍿 friday 8pm @ Tom's place", 'Movie night', '2026-12-04 20:00', { end: '2026-12-04 21:00', location: "Tom's place" }),
  e('Christmas holidays 21.12.–3.1.', 'Christmas holidays', '2026-12-21 00:00', { end: '2027-01-03 00:00', allDay: true }),
  e('reminder: pay rent on the 1st', 'Pay rent', '2027-01-01 00:00', { allDay: true }),
  e('Team offsite Jan 14-15, Copenhagen', 'Team offsite', '2027-01-14 00:00', { end: '2027-01-15 00:00', allDay: true, location: 'Copenhagen' }),
  e('1:1 with manager tomorrow 3pm, zoom.us/j/9988776655', '1:1 with manager', '2026-12-04 15:00', { end: '2026-12-04 16:00', location: 'zoom.us/j/9988776655' }),

  e('Workout fri 18:00 FitX Gym', 'Workout', '2026-12-04 18:00', { end: '2026-12-04 19:00', location: 'FitX Gym' }),
  // A capitalised word after the time is not a place unless it names one.
  e('Call mom tomorrow 5pm Important', 'Call mom Important', '2026-12-04 17:00', { end: '2026-12-04 18:00' }),
  e('Weekly sync Mon 9:00 meet.google.com/abc-defg-hij', 'Weekly sync', '2026-12-07 09:00', { end: '2026-12-07 10:00', location: 'meet.google.com/abc-defg-hij' }),
  de('Abgabe morgen 12 Uhr Bericht', 'Abgabe Bericht', '2026-12-04 12:00', { kind: 'deadline' }),
  de('Kino Sa 20 Uhr Cinema Paris', 'Kino', '2026-12-05 20:00', { end: '2026-12-05 21:00', location: 'Cinema Paris' }),
  de('Treffen mit Lisa am Samstag um 14 Uhr im Park', 'Treffen mit Lisa', '2026-12-05 14:00', { end: '2026-12-05 15:00', location: 'Park' }),
  de('Abgabe Bachelorarbeit: 28.02.2027', 'Abgabe Bachelorarbeit', '2027-02-28 00:00', { allDay: true, kind: 'deadline' }),
  de('Zahnarzt nächsten Montag 10:30', 'Zahnarzt', '2026-12-07 10:30', { end: '2026-12-07 11:30' }),
  de('Fußball heute 18-20 Uhr Sportplatz Nord', 'Fußball', '2026-12-03 18:00', { end: '2026-12-03 20:00', location: 'Sportplatz Nord' }),
  de(
    `Ihr Termin:
Datum: 09.12.2026
Uhrzeit: 16:20 Uhr
Ort: Bürgeramt Mitte, Karl-Marx-Allee 31`,
    'Ihr Termin',
    '2026-12-09 16:20',
    { end: '2026-12-09 17:20', location: 'Bürgeramt Mitte, Karl-Marx-Allee 31' },
  ),
  de('Geburtstag Oma 27.1.', 'Geburtstag Oma', '2027-01-27 00:00', { allDay: true }),
  // ---------------------------------------------------------------- ranges over two dates, German dots
  e('Party 8 Dec 22:00 – 9 Dec 01:00', 'Party', '2026-12-08 22:00', { end: '2026-12-09 01:00' }),
  e('Hackathon from 8 Dec 22:00 to 9 Dec 01:00', 'Hackathon', '2026-12-08 22:00', { end: '2026-12-09 01:00' }),
  e('Berlin trip Fri 9:00 - Sun 18:00', 'Berlin trip', '2026-12-04 09:00', { end: '2026-12-06 18:00' }),
  e('Conference Tue 8 Dec – Thu 10 Dec', 'Conference', '2026-12-08 00:00', { end: '2026-12-10 00:00', allDay: true }),
  de('Party 8. Dez 22:00 – 9. Dez 3:00', 'Party', '2026-12-08 22:00', { end: '2026-12-09 03:00' }),
  de('Nachtschicht 8.12. 22:00 – 9.12. 06:00', 'Nachtschicht', '2026-12-08 22:00', { end: '2026-12-09 06:00' }),
  de('Messe Di 8. Dez – Do 10. Dez', 'Messe', '2026-12-08 00:00', { end: '2026-12-10 00:00', allDay: true }),
  de('Zahnarzt Di. 8. Dez. 14 Uhr', 'Zahnarzt', '2026-12-08 14:00', { end: '2026-12-08 15:00' }),
  de('Elternabend 8. Dez 19 Uhr Aula', 'Elternabend', '2026-12-08 19:00', { end: '2026-12-08 20:00', location: 'Aula' }),
];

function de(...args: Parameters<typeof e>): Case {
  return { ...e(...args), lang: 'de' };
}
