import type { Chrono } from 'chrono-node';

/**
 * Adds "15.12." and "15.12.26" (day.month. with optional year) to a chrono instance.
 * chrono's German grammar only knows full dates like "15.12.2026", but Germans and Danes
 * usually leave out the year, so without this "Abgabe bis 15.12." finds no date at all.
 */
export function withDottedDates(c: Chrono): Chrono {
  c.parsers.push({
    pattern: () => /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2})(?![\d.]))?/,
    extract: (_context, match) => {
      const day = Number(match[1]);
      const month = Number(match[2]);
      if (day < 1 || day > 31 || month < 1 || month > 12) return null;
      const out: { day: number; month: number; year?: number } = { day, month };
      if (match[3]) out.year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
      return out;
    },
  });
  // "12.-14.12." and "12. bis 14.12.2026": a span of days in one month.
  c.parsers.push({
    pattern: () => /(?<![\d.])(\d{1,2})\.?\s*(?:-|–|bis)\s*(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2})(?![\d.]))?/,
    extract: (context, match) => {
      const d1 = Number(match[1]);
      const d2 = Number(match[2]);
      const month = Number(match[3]);
      if (d1 < 1 || d2 > 31 || d1 >= d2 || month < 1 || month > 12) return null;
      const year = match[4] ? (match[4].length === 2 ? 2000 + Number(match[4]) : Number(match[4])) : undefined;
      const part = (day: number) => (year ? { day, month, year } : { day, month });
      return context.createParsingResult(match.index ?? 0, match[0], part(d1), part(d2));
    },
  });
  // "24.12 18:00", "24.12 um 18 Uhr": day.month without the closing dot, only together with a time
  // (alone, "24.12" is a decimal number, and chrono drops it as one).
  c.parsers.push({
    pattern: () => /(?<![\d.])(\d{1,2})\.(\d{1,2})\s+(?:um\s+|at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(uhr|h|am|pm)?(?![\p{L}\d])/iu,
    extract: (context, match) => {
      const day = Number(match[1]);
      const month = Number(match[2]);
      let hour = Number(match[3]);
      const minute = Number(match[4] ?? 0);
      const unit = match[5]?.toLowerCase();
      if (!match[4] && !unit) return null;
      if (unit === 'pm' && hour < 12) hour += 12;
      if (unit === 'am' && hour === 12) hour = 0;
      if (day < 1 || day > 31 || month < 1 || month > 12 || hour > 23 || minute > 59) return null;
      const text = match[0].replace(/\s+$/, '');
      return context.createParsingResult(match.index ?? 0, text, { day, month, hour, minute });
    },
  });
  return c;
}

/** Turns a list of words into one alternation, longest first so "due by" wins over "due". */
export function words(list: string[]): string {
  return [...list]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
    .join('|');
}

// ------------------------------------------------------------------------------------------------
// Phrases chrono-node misses. Each was found by the recognition corpus (src/parser/corpus).
// ------------------------------------------------------------------------------------------------

type Grammar = {
  /** "on the 15th" / "am 15." : a day of the month, no month named. */
  dayOnly: RegExp;
  /** "next week Monday" / "nächste Woche Montag". Group 1 = weekday. */
  nextWeekDay: RegExp;
  /** "between 2 and 3pm" / "zwischen 14 und 16 Uhr". Groups: h1, m1, ampm1, h2, m2, ampm2. */
  between: RegExp;
  weekdays: string[][]; // index 0 = Monday; each entry lists the spellings
  /** English clocks: "between 2 and 4" means the afternoon. German uses 24 hours. */
  twelveHour: boolean;
  /** Spoken clock times: "half past 3", "quarter to 4" / "halb drei", "viertel nach 3". */
  clock: 'en' | 'de';
  /** "this weekend", "am Wochenende": the Saturday. Group 1 = "next" word, if any. */
  weekend?: RegExp;
};

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  eins: 1, ein: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
};
const HOUR_WORD = `\\d{1,2}|${Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|')}`;
const hourOf = (w: string) => NUMBER_WORDS[w.toLowerCase()] ?? Number(w);

/** Spoken clock times, with the clock face read the way people mean it: "half past 3" is 15:30. */
function clockPattern(lang: 'en' | 'de'): RegExp {
  return lang === 'en'
    ? new RegExp(`(?<![\\p{L}])(?:at\\s+)?(half|(?:a\\s+)?quarter)\\s+(past|after|to|before)\\s+(${HOUR_WORD})(?:\\s*(am|pm|a\\.m\\.|p\\.m\\.))?(?![\\p{L}\\d])`, 'iu')
    : new RegExp(`(?<![\\p{L}])(?:um\\s+|gegen\\s+|ab\\s+)?(halb|viertel\\s+nach|viertel\\s+vor|dreiviertel|drei\\s+viertel|viertel)\\s+(${HOUR_WORD})(?:\\s*uhr)?(?![\\p{L}\\d])`, 'iu');
}

function clockTime(lang: 'en' | 'de', match: RegExpMatchArray): { hour: number; minute: number; pm: boolean | null } | null {
  let hour: number;
  let minute: number;
  let pm: boolean | null = null;
  if (lang === 'en') {
    const h = hourOf(match[3]);
    const half = match[1].toLowerCase() === 'half';
    const before = /^(?:to|before)$/i.test(match[2]);
    minute = half ? 30 : before ? 45 : 15;
    hour = before && !half ? h - 1 : h;
    if (match[4]) pm = /^p/i.test(match[4]);
  } else {
    const h = hourOf(match[2]);
    const w = match[1].toLowerCase().replace(/\s+/g, ' ');
    if (w === 'viertel nach') [hour, minute] = [h, 15];
    else if (w === 'halb') [hour, minute] = [h - 1, 30];
    else if (w === 'viertel') [hour, minute] = [h - 1, 15]; // "viertel vier" (eastern German) is 3:15
    else [hour, minute] = [h - 1, 45]; // viertel vor, dreiviertel
  }
  if (hour < 0) hour += 12;
  if (hour > 23 || Number.isNaN(hour)) return null;
  return { hour, minute, pm };
}

const startOfWeekMonday = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

const MONTHS_ANY =
  'jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|mär(?:z)?|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dez(?:ember)?';

export function withExtraGrammar(c: Chrono, g: Grammar): Chrono {
  const weekdayIndex = (word: string) => g.weekdays.findIndex((spellings) => spellings.includes(word.toLowerCase()));

  c.parsers.push({
    pattern: () => clockPattern(g.clock),
    extract: (context, match) => {
      const t = clockTime(g.clock, match);
      if (!t) return null;
      let hour = t.hour;
      if (t.pm === true && hour < 12) hour += 12;
      else if (t.pm === null && hour >= 1 && hour <= 7) hour += 12; // "half past 3" means the afternoon
      if (t.pm === false && hour === 12) hour = 0;
      return context.createParsingResult(match.index ?? 0, match[0], { hour, minute: t.minute, meridiem: hour >= 12 ? 1 : 0 });
    },
  });

  // Office shorthand: "by EOD Friday", "Freitag Dienstschluss" = 17:00; "after work", "nach Feierabend" = 18:00.
  c.parsers.push({
    pattern: () =>
      /(?<![\p{L}])(?:(EOD|COB|EOB|end of (?:the )?(?:business |work(?:ing)? )?day|close of business|Dienstschluss|Büroschluss)|(after work|nach (?:der Arbeit|Feierabend|dem Büro)))(?![\p{L}])/iu,
    extract: (context, match) =>
      context.createParsingResult(match.index ?? 0, match[0], { hour: match[1] ? 17 : 18, minute: 0, meridiem: 1 }),
  });

  // "15h", "9h30" (the way much of Europe writes times; chrono's German grammar knows it already).
  // A lone "2h" is a length ("for 2h"), so an hour without minutes counts from 8 on.
  // First in the list: chrono's own English reads "15h" as "in 15 hours" and keeps the first of two equal finds.
  if (g.twelveHour) {
    c.parsers.unshift({
      pattern: () => /(?<![\p{L}\d.:])(?<!(?:for|lasting|takes?|about|approx\.?)\s+)(\d{1,2})h(\d{2})?(?![\p{L}\d])/iu,
      extract: (context, match) => {
        const hour = Number(match[1]);
        const minute = Number(match[2] ?? 0);
        if (hour > 23 || minute > 59 || (!match[2] && hour < 8)) return null;
        return context.createParsingResult(match.index ?? 0, match[0], { hour, minute, meridiem: hour >= 12 ? 1 : 0 });
      },
    });
  }

  // "Sat 8", "Freitag 15": a weekday and a bare hour. Not "Friday 15th", "Freitag 15.", "Fri 15 Dec".
  const anyWeekday = g.weekdays.flat().sort((a, b) => b.length - a.length).join('|');
  c.parsers.push({
    pattern: () =>
      new RegExp(
        `(?<![\\p{L}])(?<!(?:next|this|coming|last|nächste[nr]?|kommende[nr]?|diese[nr]?|letzte[nr]?)\\s+)(${anyWeekday})\\.?,?\\s+(\\d{1,2})(?![\\d:./]|\\s*(?:st|nd|rd|th|am|pm|a\\.m|p\\.m|h|uhr|of|${MONTHS_ANY})(?![\\p{L}])|-\\d)`,
        'iu',
      ),
    extract: (context, match) => {
      const wd = weekdayIndex(match[1]);
      const hour = Number(match[2]);
      if (wd < 0 || hour < 1 || hour > (g.twelveHour ? 12 : 23)) return null;
      const d = new Date(context.refDate.getFullYear(), context.refDate.getMonth(), context.refDate.getDate());
      d.setDate(d.getDate() + ((wd + 1 - d.getDay() + 7) % 7));
      return { day: d.getDate(), month: d.getMonth() + 1, year: d.getFullYear(), hour, minute: 0 };
    },
  });

  if (g.weekend) {
    const weekend = g.weekend;
    c.parsers.push({
      pattern: () => weekend,
      extract: (context, match) => {
        const d = new Date(context.refDate.getFullYear(), context.refDate.getMonth(), context.refDate.getDate());
        const toSat = (6 - d.getDay() + 7) % 7;
        d.setDate(d.getDate() + toSat + (match[1] ? 7 : 0));
        return { day: d.getDate(), month: d.getMonth() + 1, year: d.getFullYear() };
      },
    });
  }

  c.parsers.push({
    pattern: () => g.dayOnly,
    extract: (context, match) => {
      const day = Number(match[1]);
      const ref = context.refDate;
      for (let add = 0; add < 3; add++) {
        const d = new Date(ref.getFullYear(), ref.getMonth() + add, day);
        if (d.getDate() !== day) continue; // the 31st in a short month
        if (add === 0 && day < ref.getDate()) continue; // already past: next month
        return { day, month: d.getMonth() + 1, year: d.getFullYear() };
      }
      return null;
    },
  });

  c.parsers.push({
    pattern: () => g.nextWeekDay,
    extract: (context, match) => {
      const wd = weekdayIndex(match[1] ?? match[2]);
      if (wd < 0) return null;
      const d = startOfWeekMonday(context.refDate);
      d.setDate(d.getDate() + 7 + wd);
      return { day: d.getDate(), month: d.getMonth() + 1, year: d.getFullYear() };
    },
  });

  c.parsers.push({
    pattern: () => g.between,
    extract: (context, match) => {
      let h1 = Number(match[1]);
      let h2 = Number(match[4]);
      const m1 = Number(match[2] ?? 0);
      const m2 = Number(match[5] ?? 0);
      const ap1 = match[3]?.toLowerCase();
      const ap2 = match[6]?.toLowerCase();
      const pm = (h: number, ap?: string) => (ap === 'pm' && h < 12 ? h + 12 : ap === 'am' && h === 12 ? 0 : h);
      h2 = pm(h2, ap2);
      h1 = pm(h1, ap1 ?? (ap2 === 'pm' && h1 + 12 <= h2 ? 'pm' : undefined));
      if (g.twelveHour && !ap1 && !ap2 && h1 < 8 && h2 < 12) {
        h1 += 12; // "between 2 and 4" means the afternoon
        h2 += 12;
      }
      if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return null;
      return context.createParsingResult(match.index ?? 0, match[0], { hour: h1, minute: m1 }, { hour: h2, minute: m2 });
    },
  });
  return c;
}

export type { Grammar };

/**
 * chrono reads a 2-4 letter word after a time as a time zone, in any case: "3pm Vet appointment" became
 * Venezuela time. Zones are written in capitals (CET, PST), so only those count here.
 */
export function withStrictTimezones(c: Chrono): Chrono {
  type Refiner = Chrono['refiners'][number];
  c.refiners = c.refiners.map((r): Refiner => {
    if (!('timezoneOverrides' in r)) return r;
    return {
      refine: (context, results) => {
        const upper = results.filter((res) => /^\s*,?\s*\(?[A-Z]{2,4}\)?(?![\p{L}])/u.test(context.text.substring(res.index + res.text.length)));
        r.refine(context, upper);
        return results;
      },
    };
  });
  return c;
}
