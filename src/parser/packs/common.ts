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
