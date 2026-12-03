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
};

const startOfWeekMonday = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

export function withExtraGrammar(c: Chrono, g: Grammar): Chrono {
  const weekdayIndex = (word: string) => g.weekdays.findIndex((spellings) => spellings.includes(word.toLowerCase()));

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
      const wd = weekdayIndex(match[1]);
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
