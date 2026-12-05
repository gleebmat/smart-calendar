/**
 * Repetition in plain words: "daily", "every Monday and Thursday", "on weekdays until 31 March",
 * "jeden zweiten Freitag", "Mo–Fr 9–17 Uhr für 3 Monate".
 *
 * The parser finds the dates as usual; this module finds the words around them, takes the dates
 * that only describe the repetition (the weekdays in "every Monday", the end date after "until"),
 * and moves the first occurrence onto a day the rule allows.
 */
import type { ParsedComponents, ParsedResult } from 'chrono-node';
import type { LanguagePack, Repeat } from './types';

type Range = [number, number];

export interface RepeatHit {
  r: ParsedResult;
  start: number;
  end: number;
}

export interface FoundRepeat<H extends RepeatHit> {
  repeat: Repeat;
  /** Text that only described the repetition: cut from the title, shown as part of "when". */
  cuts: Range[];
  /** Date finds that belong to the rule (the weekdays, the end date): not the event's own date. */
  consumed: H[];
  /** "for 3 months": resolved once the first occurrence is known. */
  period: { n: number; unit: 'week' | 'month' | 'year' } | null;
}

const dateKnown = (c: ParsedComponents) => c.isCertain('day') || c.isCertain('weekday') || c.isCertain('month');
const inside = (h: RepeatHit, [a, b]: Range) => h.start >= a && h.end <= b;
const overlaps = (h: RepeatHit, [a, b]: Range) => h.start < b && a < h.end;

/** Monday-first index in the pack's list -> JavaScript weekday (0 = Sunday). */
function dayNumbers(list: string, names: string[][]): number[] {
  const out = new Set<number>();
  for (const raw of list.toLowerCase().split(/[\s,&+/]+|\band\b|\bund\b/)) {
    const w = raw.replace(/\.$/, '');
    if (!w) continue;
    const i = names.findIndex((alts) => alts.includes(w) || (w.endsWith('s') && alts.includes(w.slice(0, -1))));
    if (i >= 0) out.add((i + 1) % 7);
  }
  return [...out].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

/**
 * "Weekly sync on Friday", "Daily standup": at the very start of a line the word is part of the name
 * and says nothing certain, so it is left alone. "Standup daily" or "every week" is a rule.
 */
function atLineStart(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  return !/\S/.test(text.slice(lineStart, index).replace(/^[\s\-•*]+/, ''));
}

export function detectRepeat<H extends RepeatHit>(text: string, hits: H[], packs: LanguagePack[]): FoundRepeat<H> | null {
  for (const pack of packs) {
    const w = pack.repeat;
    let repeat: Repeat | null = null;
    let range: Range | null = null;
    const base = { interval: 1, days: [] as number[], until: null, count: null };

    // "every 2 weeks on Friday", "alle zwei Wochen freitags": every other week on those days.
    const everyOther = w.biweeklyOn.exec(text);
    if (everyOther) {
      const days = dayNumbers(everyOther[1], w.dayNames);
      if (days.length) {
        repeat = { ...base, freq: 'weekly', interval: 2, days };
        range = [everyOther.index, everyOther.index + everyOther[0].length];
      }
    }
    const every = repeat ? null : w.everyDay.exec(text);
    const plural = repeat ? null : w.pluralDays.exec(text);
    const weekdays = repeat ? null : w.weekdays.exec(text);
    if (every) {
      const days = dayNumbers(every[2], w.dayNames);
      if (days.length) {
        repeat = { ...base, freq: 'weekly', interval: every[1] ? 2 : 1, days };
        range = [every.index, every.index + every[0].length];
      }
    }
    if (!repeat && weekdays) {
      repeat = { ...base, freq: 'weekly', days: [1, 2, 3, 4, 5] };
      range = [weekdays.index, weekdays.index + weekdays[0].length];
    }
    if (!repeat && plural) {
      const days = dayNumbers(plural[1], w.dayNames);
      if (days.length) {
        repeat = { ...base, freq: 'weekly', days };
        range = [plural.index, plural.index + plural[0].length];
      }
    }
    if (!repeat) {
      const simple: [RegExp, Repeat['freq'], number][] = [
        [w.biweekly, 'weekly', 2],
        [w.daily, 'daily', 1],
        [w.weekly, 'weekly', 1],
        [w.monthly, 'monthly', 1],
        [w.yearly, 'yearly', 1],
      ];
      for (const [re, freq, interval] of simple) {
        const m = re.exec(text);
        if (!m || atLineStart(text, m.index)) continue;
        repeat = { ...base, freq, interval };
        range = [m.index, m.index + m[0].length];
        break;
      }
    }
    if (!repeat || !range) continue;

    const cuts: Range[] = [range];
    // The weekday names in "every Monday and Thursday" are the rule, not the event's date. A find that
    // runs on past them ("Thursday at 18:00") still gives the clock time; the parser reads it from here.
    const consumed = hits.filter((h) => inside(h, range) || (repeat.days.length > 0 && overlaps(h, range)));

    // An end: "until 31 March", "bis zum 31.03.".
    for (const h of hits) {
      if (consumed.includes(h) || !dateKnown(h.r.start) || h.r.start.isCertain('hour')) continue;
      const lineStart = text.lastIndexOf('\n', h.start - 1) + 1;
      const before = text.slice(Math.max(lineStart, h.start - 30), h.start);
      const cue = w.until.exec(before);
      if (!cue) continue;
      const d = h.r.start.date();
      repeat.until = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
      consumed.push(h);
      cuts.push([h.start - before.length + cue.index, h.end]);
      break;
    }

    let period: FoundRepeat<H>['period'] = null;
    if (!repeat.until) {
      const p = w.forPeriod.exec(text);
      if (p) {
        const n = /^\d+$/.test(p[1]) ? Number(p[1]) : (w.numbers[p[1].toLowerCase()] ?? 0);
        if (n > 0) {
          period = { n, unit: w.weekUnit.test(p[2]) ? 'week' : w.monthUnit.test(p[2]) ? 'month' : 'year' };
          cuts.push([p.index, p.index + p[0].length]);
          for (const h of hits) if (overlaps(h, [p.index, p.index + p[0].length]) && !consumed.includes(h)) consumed.push(h);
        }
      }
    }
    const c = w.count.exec(text);
    if (c && Number(c[1]) > 0) {
      repeat.count = Number(c[1]);
      cuts.push([c.index, c.index + c[0].length]);
    }
    return { repeat, cuts, consumed, period };
  }
  return null;
}

/**
 * Moves the first occurrence onto a day the rule allows: "every Tuesday and Thursday 18:00",
 * read on a Thursday morning, starts today at 18:00. A start that is already over moves on.
 */
export function alignStart(start: Date, repeat: Repeat, now: Date, timed: boolean): Date {
  if (repeat.freq !== 'weekly' || !repeat.days.length) return start;
  const d = new Date(start);
  for (let i = 0; i < 14; i++) {
    const over = timed ? d < now : d < new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (repeat.days.includes(d.getDay()) && !over) return d;
    d.setDate(d.getDate() + 1);
  }
  return start;
}

/** "for 3 months" from the first occurrence: the last day on which it may still fall. */
export function periodEnd(start: Date, period: NonNullable<FoundRepeat<RepeatHit>['period']>): Date {
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59, 59, 999);
  if (period.unit === 'week') d.setDate(d.getDate() + period.n * 7 - 1);
  else if (period.unit === 'month') {
    d.setMonth(d.getMonth() + period.n);
    d.setDate(d.getDate() - 1);
  } else {
    d.setFullYear(d.getFullYear() + period.n);
    d.setDate(d.getDate() - 1);
  }
  return d;
}

/**
 * Every occurrence of a repeating event, starting with the first. Capped at `limit` and two years:
 * the calendar stores occurrences as plain events, so a rule without an end still has one.
 */
export function occurrences(first: Date, repeat: Repeat, limit = 400): Date[] {
  const out: Date[] = [];
  const hardEnd = new Date(first);
  // Yearly events (birthdays) look further ahead: ten years, not two.
  hardEnd.setFullYear(hardEnd.getFullYear() + (repeat.freq === 'yearly' ? 10 : 2));
  const until = repeat.until && repeat.until < hardEnd ? repeat.until : hardEnd;
  const max = Math.min(limit, repeat.count ?? limit);
  const push = (d: Date) => {
    if (d >= first && d <= until && out.length < max) out.push(new Date(d));
  };

  if (repeat.freq === 'daily') {
    for (let d = new Date(first); d <= until && out.length < max; d.setDate(d.getDate() + repeat.interval)) push(d);
  } else if (repeat.freq === 'yearly') {
    for (let k = 0; out.length < max; k += repeat.interval) {
      const d = new Date(first);
      d.setDate(1);
      d.setFullYear(first.getFullYear() + k);
      // 29 February only falls in leap years.
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      if (first.getDate() > last) continue;
      d.setDate(first.getDate());
      if (d > until) break;
      push(d);
    }
  } else if (repeat.freq === 'monthly') {
    for (let k = 0; out.length < max; k += repeat.interval) {
      const d = new Date(first);
      d.setDate(1);
      d.setMonth(first.getMonth() + k);
      // The 31st in a 30-day month is skipped, never moved to another day.
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      if (first.getDate() > last) continue;
      d.setDate(first.getDate());
      if (d > until) break;
      push(d);
    }
  } else {
    const days = repeat.days.length ? repeat.days : [first.getDay()];
    // Weeks run Monday to Sunday; "every other week" counts from the first occurrence's week.
    const weekStart = new Date(first);
    weekStart.setDate(first.getDate() - ((first.getDay() + 6) % 7));
    for (let w = 0; out.length < max; w += repeat.interval) {
      const monday = new Date(weekStart);
      monday.setDate(weekStart.getDate() + w * 7);
      if (monday > until) break;
      for (const day of [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + ((day + 6) % 7));
        d.setHours(first.getHours(), first.getMinutes(), 0, 0);
        push(d);
      }
    }
  }
  return out;
}
