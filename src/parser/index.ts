/**
 * Turns a piece of selected text into an event, offline and in a few milliseconds.
 *
 * The rule that matters most: every character of the source ends up in at most one field.
 * A date is cut out of the title, a place is cut out of the title, and lines that only held
 * a date or a place never reach the description. The spans returned let the UI show exactly
 * which part of the text went where, so a wrong guess is visible before Enter is pressed.
 */
import type { ParsedComponents, ParsedResult } from 'chrono-node';
import { de } from './packs/de';
import { en } from './packs/en';
import { words } from './packs/common';
import { alignStart, detectRepeat, periodEnd, type FoundRepeat } from './repeat';
import type { Confidence, EventKind, LanguagePack, ParsedEvent, Repeat, Span } from './types';

export type { Confidence, EventKind, LanguagePack, LineRoles, ParsedEvent, Repeat, Span, SpanRole } from './types';
export { occurrences } from './repeat';
import { hasLines, parseByLines } from './lines';
export { hasLines };
export { whenToText, withLine, type LineField, type WhenValue } from './lineEdit';

/** Reads text typed line by line with Shift+Enter: title, when, where, notes (see lines.ts). */
export function parseLines(input: string, options: ParseOptions = {}): ParsedEvent {
  return parseByLines(input, parseEvent, options);
}

/** Languages shipped with the app. Order is only a tie-breaker; the text decides. */
export const LANGUAGE_PACKS: LanguagePack[] = [en, de];

export const DEFAULT_EVENT_MINUTES = 60;

export interface ParseOptions {
  /** Reference time for "tomorrow", "Friday" and so on. */
  now?: Date;
  packs?: LanguagePack[];
}

interface Line {
  text: string;
  start: number;
  end: number;
}

interface Hit {
  r: ParsedResult;
  pack: LanguagePack;
  start: number;
  end: number;
  rank: number;
}

interface Labeled {
  field: 'title' | 'when' | 'location';
  value: string;
  start: number;
  end: number;
  line: number;
}

interface Place {
  value: string;
  /** Range removed from the title (includes "at", "im" ...). */
  cut: Range;
  confidence: Confidence;
}

type Range = [number, number];

interface When {
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  confidence: Confidence;
  used: Hit[];
  /** The hit the clock time came from, if any. */
  timeHit: Hit | null;
}

// ----------------------------------------------------------------------------------------------
// Public API
// ----------------------------------------------------------------------------------------------

export function parseEvent(input: string, options: ParseOptions = {}): ParsedEvent {
  const now = options.now ?? new Date();
  const packs = options.packs?.length ? options.packs : LANGUAGE_PACKS;
  const text = normalize(input);
  if (!text) return emptyEvent();

  const lines = splitLines(text);
  const labels = findLabels(lines, packs);
  const label = (field: Labeled['field']) => labels.find((l) => l.field === field);
  const spans: Span[] = [];
  const cuts: Range[] = [];

  // 1. Places that cannot be anything else: a "Location:" line, a room number, a meeting link.
  //    Found first so that "Room 2.1.05" is never read as the 2nd of January 2005.
  const blocked: Range[] = [];
  let place: Place | null = null;
  const locationLabel = label('location');
  if (locationLabel) {
    // "Location: Cafe Luna, Monday 3pm, coffee with Sarah": the place ends before the part with a date.
    const parts = locationLabel.value.split(/(?<=,)\s+/);
    let keep = parts.length;
    for (let i = 1; i < parts.length; i++) {
      if (collectHits(parts.slice(i).join(' '), packs, now, []).length) {
        keep = i;
        break;
      }
    }
    const value = parts.slice(0, keep).join(' ').replace(/,$/, '');
    const end = locationLabel.start + value.length;
    place = { value, cut: [lines[locationLabel.line].start, end], confidence: 'high' };
    blocked.push([locationLabel.start, end]);
    if (keep < parts.length) labels.splice(labels.indexOf(locationLabel), 1);
  }
  for (const re of [ROOM, HALL, MEETING_URL]) {
    for (const m of text.matchAll(re)) {
      const value = m[0].replace(/[.,;:!?)\]]+$/, ''); // "...zoom.us/j/1." ends the sentence, not the link
      const r: Range = [m.index, m.index + value.length];
      blocked.push(r);
      if (!place) place = { value, cut: r, confidence: 'high' };
    }
  }

  // 2. Dates and times from every language pack; overlapping finds keep the longest.
  const raw = collectHits(text, packs, now, blocked);
  const lang = detectLanguage(text, packs, raw);
  const hits = mergeWeekdayDate(keepLongest(raw, lang), text);
  const ordered = lang ? [lang, ...packs.filter((p) => p !== lang)] : packs;

  // 2b. Repetition: "every Monday", "täglich", "Mo–Fr ... bis 31.03.". Its dates describe the rule.
  const rep = detectRepeat(text, hits, ordered);
  const whenHits = rep ? hits.filter((h) => !rep.consumed.includes(h)) : hits;

  const whenLines = new Set(labels.filter((l) => l.field === 'when').map((l) => l.line));
  const when = resolveWhen(whenHits, text, null, (h) => whenLines.has(lineIndexAt(lines, h.start)));
  for (const h of when.used) {
    spans.push({ start: h.start, end: h.end, role: 'when' });
    cuts.push([h.start, h.end]);
  }
  let repeat: Repeat | null = null;
  if (rep) {
    repeat = rep.repeat;
    for (const r of [...rep.cuts, ...rep.consumed.map((h): Range => [h.start, h.end])]) {
      spans.push({ start: r[0], end: r[1], role: 'when' });
      cuts.push(r);
    }
    applyRepeat(when, rep, now);
  }
  if (when.timeHit && when.start && !when.allDay && !when.end) {
    const d = findDuration(text, when.timeHit.end, lines, ordered);
    if (d) {
      when.end = new Date(when.start.getTime() + d.minutes * 60_000);
      spans.push({ start: d.range[0], end: d.range[1], role: 'when' });
      cuts.push(d.range);
    } else {
      // "The interview will take about 45 minutes." in another sentence: sets the end, stays in the notes.
      for (const p of ordered) {
        const m = p.durationAnywhere.exec(text);
        const n = m ? Number(m[1].replace(',', '.')) : 0;
        if (!m || !n) continue;
        when.end = new Date(when.start.getTime() + (p.hourUnits.test(m[2]) ? n * 60 : n) * 60_000);
        break;
      }
    }
  }

  // "till late", "open end", "bis spät": says the end is open. Cut from the title, the end stays the default.
  for (const m of text.matchAll(OPEN_END)) {
    const r: Range = [m.index, m.index + m[0].length];
    spans.push({ start: r[0], end: r[1], role: 'when' });
    cuts.push(r);
  }

  // 3. Deadline: a cue word right before the date ("due Friday", "bis 15.12.") ...
  let kind: EventKind = 'event';
  const primary = when.used[0];
  if (primary) {
    const lineStart = lines[lineIndexAt(lines, primary.start)].start;
    const before = text.slice(Math.max(lineStart, primary.start - 40), primary.start);
    for (const p of ordered) {
      const m = p.deadlineBefore.exec(before);
      if (!m) continue;
      kind = 'deadline';
      const lead = m[0].length - m[0].trimStart().length;
      const cue: Range = [primary.start - before.length + m.index + lead, primary.start];
      spans.push({ start: cue[0], end: cue[1], role: 'deadline' });
      cuts.push(cue);
      break;
    }
  }

  // 4. A place from a preposition ("at Cafe Luna", "im Büro"), only when nothing firmer was found.
  if (!place) place = findLoosePlace(text, ordered, hits);
  if (!place) place = findPlaceAfterWhen(text, lines, when.used, ordered);
  if (place) {
    spans.push({ start: place.cut[0], end: place.cut[1], role: 'location' });
    cuts.push(place.cut);
  }

  // 5. Title: a "Subject:" line, else the first line that still has words once everything else is cut.
  const consumed = new Set<number>();
  for (const l of labels) if (l.field !== 'title') consumed.add(l.line);
  const titleLabel = label('title');
  let title = '';
  let titleConfidence: Confidence = 'low';
  let titleLine = -1;
  let titleRest = '';
  if (titleLabel) {
    title = cleanTitle(text, titleLabel.start, titleLabel.end, cuts, ordered).text;
    titleLine = titleLabel.line;
    titleConfidence = 'high';
    spans.push(...titleSpans(text, titleLabel.start, titleLabel.end, cuts));
  }
  if (!title) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.text.trim() || consumed.has(i)) continue;
      // "Hallo zusammen, kurze Erinnerung: ..." - skip the greeting, keep the rest of the line.
      let from = line.start;
      const greet = ordered.map((p) => p.greeting.exec(line.text.trimStart())).find(Boolean);
      if (greet) {
        // "Hi Anna, ..." drops up to the comma; "hey can we ..." (no comma) drops just the greeting word.
        const comma = /^[^,!.:?]*[,!.:]\s*/.exec(line.text);
        const cut = comma ? comma[0].length : line.text.length - line.text.trimStart().length + greet[0].length;
        if (!/\p{L}{2}/u.test(line.text.slice(cut))) continue;
        from = line.start + cut;
      }
      const cleaned = cleanTitle(text, from, line.end, cuts, ordered);
      if (!/\p{L}.*\p{L}/u.test(cleaned.text)) continue;
      title = cleaned.text;
      titleLine = i;
      titleRest = cleaned.rest;
      const singleShortLine = lines.filter((l) => l.text.trim()).length === 1 && !cleaned.shortened && !cleaned.hadNoise;
      titleConfidence = singleShortLine ? 'high' : 'medium';
      spans.push(...titleSpans(text, from, line.end, cuts));
      break;
    }
  }
  const titleSource = titleLine >= 0 ? lines[titleLine].text : '';
  if (kind === 'event' && ordered.some((p) => p.deadlineNouns.test(titleSource))) kind = 'deadline';
  // "Deadline: Friday 12:00" leaves no title, but says what it is.
  if (kind === 'event' && !title && ordered.some((p) => p.deadlineNouns.test(text))) kind = 'deadline';
  // "tomorrow at Starbucks with Anna at 4": the place took the noun, "with Anna" alone is no title.
  if (place && /^(?:with|mit)\s+\S/i.test(title)) title = (lang?.code === 'de' ? 'Treffen ' : 'Meeting ') + title.charAt(0).toLowerCase() + title.slice(1);
  // Listing style, "Concert, Olympiahalle, 20.12., 19:30": what, then where. Marked low so the card asks.
  const listed = !place && !titleLabel ? /^([^,]{2,40}),\s+(\p{Lu}[\p{L}\p{N}'’.\- ]{1,40})$/u.exec(title) : null;
  if (listed && !/^(?:with|mit)\s/i.test(listed[2])) {
    const at = text.lastIndexOf(listed[2]);
    title = listed[1].trim();
    place = { value: listed[2].trim(), cut: [at, at + listed[2].length], confidence: 'low' };
  }
  if (!title) {
    title = fallbackTitle(kind, lang);
    titleConfidence = 'low';
  }

  // Deadlines are a point in time: no end, or the whole day.
  let { start, end, allDay } = when;
  if (kind === 'deadline' && start) end = start;
  if (start && !end) end = allDay ? start : new Date(start.getTime() + DEFAULT_EVENT_MINUTES * 60_000);

  // 6. Description: the remaining lines. A line that held only a date, a place or a label is dropped,
  //    so nothing already shown in a field turns up a second time down here.
  let description = '';
  if (lines.length === 1) description = titleRest;
  else {
    const keep: string[] = [];
    lines.forEach((line, i) => {
      if (i === titleLine) {
        if (titleRest) keep.push(titleRest);
        return;
      }
      if (consumed.has(i) && i !== titleLine) {
        const rest = line.text.replace(/^[^:：]*[:：]/, '');
        if (!leftoverWords(text, line.start + line.text.length - rest.length, line.end, cuts, ordered)) return;
      }
      if (line.text.trim() && !leftoverWords(text, line.start, line.end, cuts, ordered)) return;
      keep.push(line.text);
    });
    description = trimGreetings(keep, ordered).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  return {
    title,
    start,
    end,
    allDay,
    kind,
    location: place?.value.trim() ?? '',
    description,
    spans: spans.sort((a, b) => a.start - b.start),
    confidence: { title: titleConfidence, when: when.confidence, location: place?.confidence ?? 'low' },
    lang: lang?.code ?? null,
    repeat: kind === 'event' ? repeat : null,
  };
}

/**
 * Puts a repeating event on its first real occurrence. The clock time may sit in a find the rule
 * took ("every Monday at 9"); with no date at all it starts on the next allowed day.
 */
function applyRepeat(when: When, rep: FoundRepeat<Hit>, now: Date) {
  const clock = rep.consumed.find((h) => timeKnown(h.r.start));
  if (clock && !when.timeHit) {
    const day = when.start ?? now;
    when.start = withTime(day, clock.r.start.date());
    when.allDay = false;
    when.timeHit = clock;
    const e = clock.r.end;
    when.end = e && timeKnown(e) ? withTime(when.start, e.date()) : null;
    if (when.end && when.end <= when.start) when.end = new Date(when.end.getTime() + 86_400_000);
    when.confidence = 'high';
  }
  if (!when.start) {
    when.start = startOfDay(now);
    when.allDay = true;
    when.end = null;
  }
  const aligned = alignStart(when.start, rep.repeat, now, !when.allDay);
  const shift = aligned.getTime() - when.start.getTime();
  when.start = aligned;
  if (when.end) when.end = new Date(when.end.getTime() + shift);
  if (rep.period) rep.repeat.until = periodEnd(when.start, rep.period);
}

/**
 * Re-reads the "When" field after the user edits it: "fri 3pm", "14:30-16", "morgen".
 * A time without a date keeps the event's current day.
 */
export function parseWhen(
  input: string,
  current: Date | null,
  options: ParseOptions = {},
): { start: Date; end: Date; allDay: boolean } | null {
  const now = options.now ?? new Date();
  const packs = options.packs?.length ? options.packs : LANGUAGE_PACKS;
  const text = normalize(input);
  if (!text) return null;
  const raw = collectHits(text, packs, now, []);
  const lang = detectLanguage(text, packs, raw);
  const ordered = lang ? [lang, ...packs.filter((p) => p !== lang)] : packs;
  const when = resolveWhen(mergeWeekdayDate(keepLongest(raw, lang), text), text, current, () => false);
  if (!when.start) return null;
  let end = when.end;
  if (!end && when.timeHit && !when.allDay) {
    const d = findDuration(text, when.timeHit.end, splitLines(text), ordered);
    end = new Date(when.start.getTime() + (d?.minutes ?? DEFAULT_EVENT_MINUTES) * 60_000);
  }
  return { start: when.start, end: end ?? when.start, allDay: when.allDay };
}

// ----------------------------------------------------------------------------------------------
// When
// ----------------------------------------------------------------------------------------------

const DURATION_ONLY = /^(?:for|für)\s+\d/i;

/**
 * Words chrono would read as a time but that belong to the title here: a part of the day right after
 * a noun ("Movie night", "Board game night") and "1:1" meetings. They are blanked out (same length,
 * so positions still match) before chrono sees the text. "Friday night", "tomorrow morning" stay.
 */
const PART_OF_DAY = /(?<=(\p{L}+)\s+)(?:night|morning|afternoon|evening|früh|morgens|abends|nachmittags|vormittags)(?![\p{L}])/giu;
const DAY_WORDS = new Set([
  'this', 'in', 'the', 'at', 'on', 'every', 'each', 'tomorrow', 'today', 'yesterday', 'friday', 'monday', 'tuesday',
  'wednesday', 'thursday', 'saturday', 'sunday', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', 'heute', 'morgen',
  'am', 'jeden', 'diesen', 'übermorgen', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag',
]);
const ONE_ON_ONE = /(?<![\d:])1:1(?![\d:])/g;
/**
 * A clock time right before a month name: "15:30 December 12" is read by chrono as 30 December 2012,
 * "at 11 Dec 12th" as 11 December. A ";" between them (same length) keeps the two apart.
 */
const MONTH_WORDS =
  'jan(?:uary|uar)?|feb(?:ruary|ruar)?|mar(?:ch)?|mär(?:z)?|apr(?:il)?|may|mai|june?|juni|july?|juli|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dez(?:ember)?';
const TIME_THEN_MONTH = new RegExp(
  `((?:\\d{1,2}[:.]\\d{2}|(?<![\\p{L}])at\\s+\\d{1,2})(?:\\s*(?:am|pm|uhr))?)\\s(?=\\s*(?:${MONTH_WORDS})(?![\\p{L}]))`,
  'giu',
);

const REPEAT_KEYS = ['daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'yearly', 'everyDay', 'pluralDays'] as const;
const UNTIL_DATE = new RegExp(
  `\\s(?=(?:until|till|thru|through|bis(?:\\s+(?:zum|einschließlich))?)\\s+(?:\\d{1,2}(?:st|nd|rd|th|\\.)?\\s*(?:${MONTH_WORDS}|\\d{1,2}\\.)|(?:${MONTH_WORDS})(?![\\p{L}])))`,
  'giu',
);

/**
 * Masked text keeps its length, so positions still match the original. "#" rather than spaces:
 * chrono lets a match start with whitespace, and a long run of it wins chrono's own overlap check.
 */
function maskForChrono(text: string, blocked: Range[], packs: LanguagePack[]): string {
  let out = text
    .replace(PART_OF_DAY, (m, prev: string) => (DAY_WORDS.has(prev.toLowerCase()) ? m : '#'.repeat(m.length)))
    .replace(ONE_ON_ONE, '###')
    // "Di. 8. Dez.": chrono takes the dot after a German weekday for the end of a sentence.
    .replace(/(?<![\p{L}])(Mo|Di|Mi|Do|Fr|Sa|So)\.(?=\s*\d)/gu, '$1 ')
    // "8. Dez 14 Uhr": chrono reads "Dez 14" as the year 2014, but "Dez 14h" as 14:00 (same length).
    .replace(
      /(?<=(?:jan|feb|mär|mrz|apr|mai|jun|jul|aug|sep|sept|okt|nov|dez)[\p{L}]*\.? )(\d{1,2})(\s*)uhr(?![\p{L}])/giu,
      (_m: string, h: string, sp: string) => `${' '.repeat(sp.length + 2)}${h}h`,
    )
    // "from 8 Dec 22:00": chrono reads "from 8" as 8 o'clock. Before a date, "from" says nothing.
    .replace(new RegExp(`(?<![\\p{L}])from(?=\\s+\\d{1,2}(?:st|nd|rd|th)?\\.?\\s+(?:${MONTH_WORD})(?![\\p{L}]))`, 'giu'), '    ')
    .replace(TIME_THEN_DATE,(_m: string, a: string, w: string, b: string) => a + ';'.repeat(w.length) + b)
    .replace(DATE_DASH_DATE, (_m: string, a: string, w: string, b: string) => a + ';'.repeat(w.length) + b)
    .replace(TIME_THEN_MONTH, '$1;')
    // "um 3 am Freitag", "10:15–11:45 am 15.": German "am" (on) before a day, never a.m.
    .replace(/(?<=\d) (?=am\s+(?:\d{1,2}\.|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|wochenende|nächste|kommende|ersten|letzten)(?![\p{L}]))/giu, ';')
    // "um 3 nächste Woche Montag": chrono's German reads "3 nächste Woche" as a number of weeks.
    .replace(/(?<=[\p{L}\d]) (?=(?:nächste|kommende)[nrs]?\s+Woche)/giu, ';')
    // "in 2 days 15h": chrono reads "2 days 15h" as one length of time. The 15h is a clock time.
    .replace(/(?<=(?:days?|weeks?|tagen?|wochen?)) (?=\d{1,2}h(?:\d{2})?(?![\p{L}\d]))/giu, ';');
  // "Mon–Fri 9:00–17:00 until 31 March": chrono reads "17:00 until 31 March" as one broken range and
  // drops it. In a repeating event "until" always starts the end date, so it is kept apart.
  if (packs.some((p) => REPEAT_KEYS.some((k) => p.repeat[k].test(text)))) out = out.replace(UNTIL_DATE, ';');
  // Room numbers and links are never dates ("Room 2.1.05 December 12" must not become 2005).
  for (const [a, b] of blocked) out = out.slice(0, a) + '#'.repeat(b - a) + out.slice(b);
  return out;
}

/** What stands between the start and the end of a range: "–", "to", "bis". */
const RANGE_JOIN = /^\s*(?:[–—-]|to|till|until|through|thru|bis(?:\s+(?:zum|am))?)\s*$/iu;
const MONTH_WORD =
  'jan|feb|mar|mär|apr|may|mai|jun|jul|aug|sep|oct|okt|nov|dec|dez|january|february|march|april|june|july|august|september|october|november|december|januar|februar|märz|juni|juli|oktober|dezember';
/**
 * "22:00 – 9 Dec 01:00", "22:00 bis 9. Dez": chrono reads "22:00 – 9" as a range of hours. When a
 * date follows, the joining word becomes a separator; resolveWhen pairs the two finds again.
 */
const TIME_THEN_DATE = new RegExp(
  `(?<=\\d[:.]\\d{2}(?:\\s*(?:uhr|h|am|pm))?)(\\s*)([–—-]|to|till|until|bis)(\\s*)(?=(?:(?:mon|tue|wed|thu|fri|sat|sun|mo|di|mi|do|fr|sa|so)[\\p{L}]*\\.?,?\\s+)?\\d{1,2}(?:\\.\\s*\\d{1,2}\\.|\\.?\\s*(?:${MONTH_WORD})(?![\\p{L}])))`,
  'giu',
);
/** "Di 8. Dez – Do 10. Dez": chrono's German misses a dash between two full dates. */
const DATE_DASH_DATE = new RegExp(
  `(?<=\\d\\.?\\s*(?:${MONTH_WORD})\\.?(?:\\s+\\d{4})?)(\\s+)([–—])(\\s+)(?=(?:(?:mo|di|mi|do|fr|sa|so)\\.?\\s+)?\\d{1,2}\\.\\s*(?:${MONTH_WORD}))`,
  'giu',
);

/** "now" is a date to chrono, but in "Tickets on sale now!" it never means the event. */
const NOT_A_DATE = /^(?:right\s+)?now$|^jetzt$|^sofort$|^gerade$/i;

/**
 * English without am/pm: "call at 4", "4:30" mean the afternoon. 1 to 7 o'clock becomes 13 to 19;
 * "07:30" (a leading zero) is written as a 24-hour time and stays.
 */
function fixSmallHours(r: ParsedResult) {
  const s = r.start as ParsedComponents & { assign(k: string, v: number): unknown };
  if (!s.isCertain('hour') || s.isCertain('meridiem')) return;
  const h = s.get('hour') ?? 0;
  if (h < 1 || h > 7 || /(?<!\d)0\d[:.]\d{2}/.test(r.text)) return;
  s.assign('hour', h + 12);
  s.assign('meridiem', 1);
  const e = r.end as (ParsedComponents & { assign(k: string, v: number): unknown }) | null;
  if (e && e.isCertain('hour') && !e.isCertain('meridiem')) {
    const eh = e.get('hour') ?? 0;
    if (eh < 12 && eh + 12 > h + 12) {
      e.assign('hour', eh + 12);
      e.assign('meridiem', 1);
    }
  }
}

/**
 * Runs every pack's chrono over the text and drops finds that are not really dates:
 * pieces of a longer word ("fr" in "früh"), lengths ("for 15 min"), parts of the day used as a noun
 * ("Board game night"), anything inside a room number or link. A trailing "Uhr" joins the time.
 */
/**
 * chrono's German grammar sometimes reads "morgen" (tomorrow) after a dash or colon as "this morning".
 * Text that starts with "morgen" and is not "heute morgen" always means tomorrow.
 */
function fixGermanTomorrow(r: ParsedResult, now: Date) {
  if (!/^\s*morgen(?![\p{L}])/iu.test(r.text)) return;
  const d = r.start.date();
  if (d.toDateString() !== now.toDateString()) return;
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  for (const c of [r.start, r.end]) {
    if (!c) continue;
    const pc = c as ParsedComponents & { assign(k: string, v: number): unknown };
    pc.assign('day', t.getDate());
    pc.assign('month', t.getMonth() + 1);
    pc.assign('year', t.getFullYear());
  }
}

/** Finds whose clock time came from a part of the day ("tomorrow morning" = 9:00), not from the text. */
const VAGUE_TIME = new WeakSet<ParsedResult>();
const PART_HOURS: [RegExp, number][] = [
  [/(?<![\p{L}])(?:afternoon|nachmittags?)(?![\p{L}])/iu, 14],
  [/(?<![\p{L}])(?:lunch\s*time|mittags?)(?![\p{L}])/iu, 12],
  [/(?<![\p{L}])(?:evening|tonight|abends?)(?![\p{L}])/iu, 19],
  [/(?<![\p{L}])(?:night|nachts?)(?![\p{L}])/iu, 20],
  [/(?<![\p{L}])(?:morning|früh|morgens|vormittags?|heute\s+morgen)(?![\p{L}])/iu, 9],
];

/**
 * "tomorrow morning", "heute Abend": a typical time for that part of the day, marked as a guess.
 * "morgen früh" (chrono reads only "morgen") takes the word after it too: returns how many characters.
 */
function fixPartOfDay(r: ParsedResult, after: string): number {
  if (r.start.isCertain('hour')) return 0;
  const next = dateKnown(r.start) ? /^\s+(?:früh|morgens|vormittags?|mittags?|nachmittags?|abends?|nachts?|in the (?:morning|afternoon|evening))(?![\p{L}])/iu.exec(after) : null;
  // "morgen früh 7 Uhr": the clock time follows, so the part of the day only narrows it down.
  if (/^\s*(?:um\s+|at\s+|gegen\s+|ab\s+)?\d/i.test(after.slice(next?.[0].length ?? 0))) return 0;
  const words = r.text + (next?.[0] ?? '');
  for (const [re, hour] of PART_HOURS) {
    if (!re.test(words)) continue;
    const s = r.start as ParsedComponents & { assign(k: string, v: number): unknown };
    s.assign('hour', hour);
    s.assign('minute', 0);
    (r as { end: ParsedResult['end'] }).end = undefined;
    VAGUE_TIME.add(r);
    return next?.[0].length ?? 0;
  }
  return 0;
}

const GERMAN_DAY_AFTER =
  /^\s+(?:\d{1,2}\.|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|wochenende|nächste|kommende|ersten|letzten|mo|di|mi|do|fr|sa|so)(?![\p{L}])/iu;

const OPEN_END = /(?<![\p{L}])(?:(?:till|until|til|to)\s+late|(?:bis\s+)?open[- ]?end|bis\s+(?:spät|in\s+die\s+nacht))(?![\p{L}])/giu;

/**
 * "Freitag, den 11.12.", "Friday, the 11th": a weekday and the date it names are one find. Without
 * this the weekday wins (it comes first) and "den 11.12." ends up in the title.
 */
function mergeWeekdayDate(hits: Hit[], text: string): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i < hits.length; i++) {
    const a = hits[i];
    const b = hits[i + 1];
    const s = a.r.start;
    if (
      b &&
      s.isCertain('weekday') &&
      !s.isCertain('day') &&
      !timeKnown(s) &&
      b.r.start.isCertain('day') &&
      /^\s*,?\s*(?:den|the)?\s*$/i.test(text.slice(a.end, b.start))
    ) {
      out.push({ ...b, start: a.start });
      i++;
      continue;
    }
    out.push(a);
  }
  return out;
}

function collectHits(text: string, packs: LanguagePack[], now: Date, blocked: Range[]): Hit[] {
  const out: Hit[] = [];
  const masked = maskForChrono(text, blocked, packs);
  packs.forEach((pack, rank) => {
    for (const r of pack.chrono.parse(masked, now, { forwardDate: true })) {
      const start = r.index + (r.text.length - r.text.trimStart().length);
      if (NOT_A_DATE.test(r.text.trim())) continue;
      fixGermanTomorrow(r, now);
      let end = r.index + r.text.trimEnd().length;
      const after = text.slice(end, end + 24);
      // "Kaffee um 3" is 15:00 in German too; "um 3 Uhr", "3 Uhr morgens" stay as written.
      const morning =
        /^\s*(?:in the morning|morgens|früh|nachts)(?![\p{L}])/iu.test(after) ||
        (/^\s*a\.?m\.?(?![\p{L}])/iu.test(after) && !GERMAN_DAY_AFTER.test(after.replace(/^\s*am/i, ''))) ||
        /(?<![\p{L}])(?:morning|früh|morgens|heute\s+morgen)\s*(?:um\s+|at\s+)?$/iu.test(text.slice(Math.max(0, start - 20), start));
      const withUhr = /\d\s*(?:uhr|h)(?![\p{L}])/iu.test(r.text) || /^\s*(?:uhr|h)(?![\p{L}])/iu.test(after);
      if (!morning && (pack.code === 'en' || !withUhr)) fixSmallHours(r);
      end += fixPartOfDay(r, text.slice(end));
      if (/\p{L}/u.test(text[start - 1] ?? '') && /^\p{L}/u.test(r.text)) continue;
      if (/\p{L}/u.test(text[end] ?? '') && /\p{L}$/u.test(r.text)) continue;
      if (DURATION_ONLY.test(r.text)) continue;
      // "um 3 am Freitag", "10:15–11:45 am 15.": German "am" (on) before a day, not English a.m.
      if (pack.code === 'en' && /\d\s*am$/i.test(r.text.trimEnd()) && GERMAN_DAY_AFTER.test(text.slice(end))) continue;
      const uhr = /^\s*Uhr(?![\p{L}])/iu.exec(text.slice(end));
      if (uhr) end += uhr[0].length;
      out.push({ r, pack, start, end, rank });
    }
  });
  return out;
}

const dateKnown = (c: ParsedComponents) => c.isCertain('day') || c.isCertain('weekday') || c.isCertain('month');
const timeKnown = (c: ParsedComponents) => c.isCertain('hour');

function resolveWhen(
  hits: Hit[],
  text: string,
  baseDay: Date | null,
  preferred: (h: Hit) => boolean,
): When {
  const none: When = { start: null, end: null, allDay: false, confidence: 'low', used: [], timeHit: null };
  if (!hits.length) return none;

  // Hits on a "Date:" / "Time:" line come first, then the earliest one that names a day.
  const byPreference = [...hits].sort((a, b) => Number(preferred(b)) - Number(preferred(a)) || a.start - b.start);
  const primary = byPreference.find((h) => dateKnown(h.r.start)) ?? byPreference[0];
  const p = primary.r.start;
  const used = [primary];
  let start: Date;
  let allDay = false;
  let timeHit: Hit | null = null;
  let confidence: Confidence = 'high';

  if (dateKnown(p) && timeKnown(p)) {
    start = p.date();
    timeHit = primary;
  } else if (dateKnown(p)) {
    // "Friday ... 14:00": a day here, a time somewhere else.
    const t = hits.find((h) => h !== primary && timeKnown(h.r.start) && !dateKnown(h.r.start));
    if (t) {
      start = withTime(p.date(), t.r.start.date());
      used.push(t);
      timeHit = t;
      if (!preferred(primary) && !preferred(t) && lineGap(text, primary, t) > 1) confidence = 'medium';
    } else {
      start = startOfDay(p.date());
      allDay = true;
    }
  } else {
    // Only a time. Use the event's own day if there is one, else a day found elsewhere, else chrono's guess.
    const d = hits.find((h) => h !== primary && dateKnown(h.r.start) && !timeKnown(h.r.start));
    if (d) {
      start = withTime(d.r.start.date(), p.date());
      used.push(d);
    } else if (baseDay) {
      start = withTime(baseDay, p.date());
    } else {
      start = p.date();
      confidence = 'medium';
    }
    timeHit = timeKnown(p) ? primary : null;
    if (!timeHit) {
      start = startOfDay(start);
      allDay = true;
    }
  }

  // "8 Dec 22:00 – 9 Dec 01:00", "Di 8. Dez – Do 10. Dez": the end is a find of its own, right after
  // a dash, "to" or "bis" (maskForChrono keeps chrono from reading the second day as an hour).
  const last = timeHit ?? primary;
  const endHit = hits.find(
    (h) =>
      !used.includes(h) &&
      h.start > last.end &&
      dateKnown(h.r.start) &&
      RANGE_JOIN.test(text.slice(last.end, h.start)) &&
      (allDay ? !timeKnown(h.r.start) : timeKnown(h.r.start)),
  );

  let end: Date | null = null;
  const e = timeHit?.r.end;
  if (endHit && !(timeHit && e && timeKnown(e) && dateKnown(e)) && endHit.r.start.date() > start) {
    end = allDay ? startOfDay(endHit.r.start.date()) : endHit.r.start.date();
    // "22:00 – 9 Dec 3:00": a bare 3:00 after an evening start is the night, not the afternoon.
    const night = new Date(end.getTime() - 12 * 3_600_000);
    if (!allDay && !/\d\s*(?:am|pm|a\.m\.|p\.m\.)/i.test(endHit.r.text) && end.getHours() >= 13 && end.getHours() <= 19 && night > start && /(?<!\d)\d:\d{2}|(?<!\d)\d\s*(?:uhr|h)/i.test(endHit.r.text)) {
      end = night;
    }
    used.push(endHit);
  } else if (timeHit && e && timeKnown(e)) {
    // "14:00-15:30" keeps the day; "Dec 5 22:00 - Dec 6 02:00" carries its own.
    const sameDay = !dateKnown(e) || e.date().toDateString() === timeHit.r.start.date().toDateString();
    end = sameDay ? withTime(start, e.date()) : e.date();
    if (end <= start) end = new Date(end.getTime() + 86_400_000);
  } else if (allDay && primary.r.end && dateKnown(primary.r.end)) {
    end = startOfDay(primary.r.end.date()); // "Mon - Wed": the last day, inclusive
    if (end < start) end = start;
  }
  // "tomorrow morning" was turned into 9:00: a guess, shown with "check".
  if (timeHit && VAGUE_TIME.has(timeHit.r)) confidence = 'low';
  return { start, end, allDay, confidence, used: used.sort((a, b) => a.start - b.start), timeHit };
}

function findDuration(text: string, from: number, lines: Line[], packs: LanguagePack[]) {
  const line = lines[lineIndexAt(lines, Math.max(0, from - 1))];
  const after = text.slice(from, line.end);
  for (const p of packs) {
    const m = p.duration.exec(after);
    if (!m) continue;
    const n = Number(m[1].replace(',', '.'));
    if (!n) continue;
    const minutes = p.hourUnits.test(m[2]) ? n * 60 : n;
    const lead = m[0].length - m[0].trimStart().length;
    return { minutes, range: [from + lead, from + m[0].trimEnd().length] as Range };
  }
  return null;
}

function keepLongest(all: Hit[], lang: LanguagePack | null): Hit[] {
  // A two-letter find from another language is a word here: German "do" (Thursday) in "can we do a call".
  const hits = all.filter((h) => !lang || h.pack === lang || h.end - h.start > 3);
  const sorted = [...hits].sort(
    (a, b) =>
      b.end - b.start - (a.end - a.start) ||
      Number(b.pack === lang) - Number(a.pack === lang) ||
      a.rank - b.rank ||
      a.start - b.start,
  );
  const kept: Hit[] = [];
  for (const h of sorted) if (!kept.some((k) => overlaps([h.start, h.end], [k.start, k.end]))) kept.push(h);
  return kept.sort((a, b) => a.start - b.start);
}

function detectLanguage(text: string, packs: LanguagePack[], hits: Hit[]): LanguagePack | null {
  const lower = text.toLowerCase();
  let best: LanguagePack | null = null;
  let bestScore = 0;
  for (const p of packs) {
    let score = 0;
    for (const w of p.hints) score += (lower.match(new RegExp(`(?<![\\p{L}])${escape(w)}(?![\\p{L}])`, 'gu')) ?? []).length;
    // A field label ("Datum:", "Where:") is a strong sign of the language.
    for (const w of Object.values(p.labels).flat()) {
      score += 2 * (lower.match(new RegExp(`(?:^|\\n)\\s*${escape(w)}\\s*:`, 'gu')) ?? []).length;
    }
    for (const h of hits) if (h.pack === p) score += (h.end - h.start) / 6;
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  return best;
}

// ----------------------------------------------------------------------------------------------
// Place
// ----------------------------------------------------------------------------------------------

const ROOM =
  /(?<![\p{L}\d])(?:room|rm\.|raum|hörsaal|seminarraum|lecture hall|building|gebäude|geb\.|lokale)\s*(?:[A-Z]{1,2}[.-]?)?\d[\w./-]*(?<![./-])/giu;
// With or without https:// ("zoom.us/j/123" in a chat message).
const MEETING_URL =
  /(?<![\w@./-])(?:https?:\/\/\S*|(?:[\w-]+\.)*)(?:zoom\.us|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|meet\.jit\.si)(?:\/\S*)?/gi;
/** Words that make a bare name a venue: "Sportplatz Nord", "FitX Gym", "Hotel Adlon". */
const VENUE =
  /(?:platz|halle|saal|stadion|arena|park|bahnhof|kirche|schule|mensa|büro|zentrum|center|centre|bibliothek|library|campus|café|cafe|bar|restaurant|hotel|gym|studio|club|klinik|clinic|praxis)(?![\p{L}])|(?<![\p{L}])(?:café|cafe|bar|restaurant|hotel|gym|studio|club|klinik|clinic|praxis|stadion|park|kino|cinema|theater|theatre|museum|aula|turnhalle|sporthalle|hörsaal|kantine)(?![\p{L}])/iu;
/** "Lecture Hall A", "Hörsaal B": a hall named by one capital letter (case matters, so no /i). */
const HALL = /(?<![\p{L}\d])(?:[Ll]ecture [Hh]all|[Hh]örsaal|Hall|Saal|Aula)[ ]+[A-Z](?![\p{L}\d])/gu;
const PLACE_TAIL = /(?:[ ]+(?:of|de|du|am|an|der|des|von|und|the|&))+$/u;
const WORD = `[\\p{Lu}\\d][\\p{L}\\d'’.&/-]*`;
const POSSESSIVE = 'my|our|your|his|her|their|the';
/** "at our office, Vesterbro 12": the address is the place, "our office" is just how it was said. */
const VAGUE_LEAD = /^(?:my|our|your|his|her|their)\s+(?:office|place|house|home|flat|apartment)s?,\s+(?=\S)/i;

function findLoosePlace(text: string, packs: LanguagePack[], hits: Hit[]): Place | null {
  const found: { place: Place; at: number }[] = [];
  const venues = packs.flatMap((p) => p.venues);
  const venue = venues.length ? `(?:${words(venues)})(?![\\p{L}])` : '(?!)';
  const piece = `(?:${WORD}|${venue})`;
  // "at Nordkraft, Aalborg", "at our office, Vesterbro 12, 3rd floor": comma-separated capitalised parts.
  const more = `(?:,[ ]+${WORD}(?:[ ]+${piece})*)*`;
  for (const p of packs) {
    for (const prep of p.locationPrepositions) {
      const loose = prep === 'in' && p.code === 'en';
      const re =
        prep === '@'
          ? new RegExp(`@[ ]*([\\p{L}\\d][\\p{L}\\d'’.&/-]*(?:[ ]+${piece})*)`, 'gu')
          : new RegExp(
              `(?<![\\p{L}\\d])${anyCase(prep)}[ ]+((?:(?:the|der|die|das|dem|den)[ ]+)?${WORD}(?:[ ]+(?:${piece}|of|de|du|am|an|der|des|von|und|&))*${more}|(?:${POSSESSIVE})[ ]+(?:[\\p{L}'’-]+[ ]+)?${venue}${more})`,
              'gu',
            );
      for (const m of text.matchAll(re)) {
        const from = m.index;
        let valueStart = from + m[0].length - m[1].length;
        let valueEnd = from + m[0].length;
        if (hits.some((h) => h.start <= valueStart && h.end > valueStart)) continue; // "at 3pm", "am Freitag"
        const next = hits.find((h) => h.start >= valueStart && h.start < valueEnd);
        if (next) valueEnd = next.start; // "at Cafe Luna Tuesday 2pm" stops before Tuesday
        const stop = /[\p{L}\d]{4,}[.!?](?=\s|$)|[!?](?=\s|$)/u.exec(text.slice(valueStart, valueEnd));
        if (stop) valueEnd = valueStart + stop.index + stop[0].length - 1;
        let value = text.slice(valueStart, valueEnd).replace(/[ ,.;:]+$/, '').replace(PLACE_TAIL, '');
        const lead = value.length - value.trimStart().length;
        value = value.trim();
        valueStart += lead;
        // "at the station" drops the article; "@ The Ivy" keeps it, it is part of the name.
        const article = /^(?:the|der|die|das|dem|den)\s+/.exec(value);
        if (article) {
          value = value.slice(article[0].length);
          valueStart += article[0].length;
        }
        const vague = VAGUE_LEAD.exec(value);
        if (vague) {
          value = value.slice(vague[0].length);
          valueStart += vague[0].length;
        }
        valueEnd = valueStart + value.length;
        // "at Siemens in Munich": the city belongs to the place.
        if (p.code === 'en' && prep === 'at') {
          const city = /^\s+in\s+(\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*)*)/u.exec(text.slice(valueEnd));
          if (city && !hits.some((h) => h.start >= valueEnd && h.start < valueEnd + city[0].length) && !packs.some((q) => q.calendarWords.test(city[1].split(/\s+/)[0]))) {
            value = `${value}, ${city[1]}`;
            valueEnd += city[0].length;
          }
        }
        const firstWord = value.replace(/^(?:the|der|die|das|dem|den)\s+/i, '').split(/\s+/)[0] ?? '';
        if (!/\p{L}/u.test(value) || packs.some((q) => q.calendarWords.test(firstWord))) continue;
        found.push({
          place: { value, cut: [from, valueEnd], confidence: loose ? 'low' : 'medium' },
          at: from,
        });
      }
    }
  }
  found.sort((a, b) => a.at - b.at);
  return found[0]?.place ?? null;
}

const NAME_LIST = new RegExp(`^${WORD}(?:[ ]+${WORD})*(?:,[ ]+${WORD}(?:[ ]+${WORD})*)*$`, 'u');

/**
 * A place written without a preposition, the way event pages and portals do it:
 * "Probe: Do 10.12. 19:30–21:30, Gemeindesaal" or a line "Gammeltorv, Aalborg" right under the date line.
 */
function findPlaceAfterWhen(text: string, lines: Line[], used: Hit[], packs: LanguagePack[]): Place | null {
  const last = used.at(-1);
  if (!last) return null;
  const li = lineIndexAt(lines, last.start);
  const line = lines[li];
  const ok = (v: string) =>
    NAME_LIST.test(v) && v.length <= 50 && !packs.some((p) => p.greeting.test(v) || p.calendarWords.test(v.split(/[\s,]/)[0]));

  // Only when the title already sits before the date: "Fri 3pm, Team Review" names the event, not a place.
  const firstOnLine = used.find((h) => h.start >= line.start) ?? last;
  const titleBefore = /\p{L}{2}/u.test(text.slice(line.start, firstOnLine.start));
  const after = text.slice(last.end, line.end);
  // After a comma or a dot ("19:30–21:30, Gemeindesaal"), or just a space when it names a venue
  // ("18-20 Uhr Sportplatz Nord"); a bare capitalised word could as well be part of the title.
  const bare = /^[ ]+(\p{Lu}.*?)\s*$/u.exec(after);
  const m = /^\s*[,·|]\s*(.+?)\s*$/u.exec(after) ?? (bare && VENUE.test(bare[1]) ? bare : null);
  if (m && titleBefore && ok(m[1])) {
    const valueEnd = last.end + after.trimEnd().length;
    return { value: m[1], cut: [last.end, valueEnd], confidence: 'low' };
  }
  const nextLines = lines.slice(li + 1).filter((l) => l.text.trim());
  const next = nextLines[0];
  const titleAbove = li > 0 && lines.slice(0, li).some((l) => /\p{L}{2}/u.test(l.text));
  if (next && titleAbove && nextLines.length === 1 && !used.some((h) => h.start >= next.start) && ok(next.text.trim())) {
    const lead = next.text.length - next.text.trimStart().length;
    return { value: next.text.trim(), cut: [next.start + lead, next.end], confidence: 'low' };
  }
  return null;
}

// ----------------------------------------------------------------------------------------------
// Title and description
// ----------------------------------------------------------------------------------------------

// Stands in for cut-out text while a title is tidied; never occurs in real input.
const MARK = '\u0001';

/** A sentence ends at . ! ? before a capital, but not after "Prof.", "Dr.", "St." and the like. */
const SENTENCE_END = /(?<!(?:^|[\s(])(?:prof|dr|st|mr|mrs|ms|nr|str|ca|bzw|inkl|evtl|z\.b|u\.a|vs|etc|hr|fr|jr|sr)\.)(?<=[.!?])\s+(?=\p{Lu})/iu;

function cleanTitle(text: string, from: number, to: number, cuts: Range[], packs: LanguagePack[]) {
  let s = '';
  for (let i = from; i < to; i++) s += cuts.some(([a, b]) => i >= a && i < b) ? MARK : text[i];
  // oxlint-disable-next-line no-control-regex
  s = s.replace(/\u0001+/g, ` ${MARK} `);

  // A connecting word right before a cut piece goes with it: "Lunch on [Tuesday]" -> "Lunch".
  const edge = new RegExp(`(?<![\\p{L}])(?:${words(packs.flatMap((p) => p.edgeWords))})\\s+(?=${MARK})`, 'giu');
  for (let prev = ''; prev !== s; ) {
    prev = s;
    s = s.replace(edge, '');
  }
  // "football [tomorrow 18:00] @ [Hasseris court], bring a ball": a lower-case clause after a cut piece
  // is an instruction, not part of the name. It moves to the description.
  let clause = '';
  const tailClause = new RegExp(`${MARK}\\s*,\\s*(\\p{Ll}[^${MARK}]*?\\s[^${MARK}]*)$`, 'u').exec(s);
  if (tailClause && /\p{L}{2}/u.test(s.slice(0, tailClause.index))) {
    clause = tailClause[1].trim();
    s = s.slice(0, tailClause.index + 1);
  }
  s = s
    .replaceAll(MARK, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1')
    .replace(/([(])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // "I hope you're doing well! I'd like to invite you to ...": small talk is never the title.
  for (;;) {
    const first = s.split(SENTENCE_END)[0];
    if (first === s || !packs.some((p) => p.pleasantry.test(first))) break;
    s = s.slice(first.length).trim();
  }

  let hadNoise = false;
  for (const p of packs) {
    const t = s.replace(p.leadingNoise, '');
    if (t !== s) {
      hadNoise = true;
      s = t;
    }
  }
  s = s.replace(/^(?:deadline|due|frist)\s*[:\-–]\s*/i, '');
  // "Reminder: my dentist appointment" -> "Dentist appointment". "Your flight" keeps "your": it says whose.
  s = s.replace(/^(?:our|my|unser(?:e|en)?|mein(?:e|en)?)\s+(?=\S)/i, (m) => (hadNoise ? '' : m));

  // One sentence is enough for a title; the rest stays in the description, punctuation and all.
  let shortened = false;
  let rest = '';
  const firstSentence = s.split(SENTENCE_END)[0];
  if (firstSentence !== s) {
    rest = s.slice(firstSentence.length).trim();
    s = firstSentence;
    shortened = true;
  }

  // Trailing connectors, punctuation and emoji: "Meeting findet statt." -> "Meeting", "Movie night 🍿" -> "Movie night".
  const tail = new RegExp(
    `(?:[\\s,;:–—|/@·•*.!?\\p{Extended_Pictographic}\\u{FE0F}\\u{200D}-]+|(?<![\\p{L}])(?:${words(packs.flatMap((p) => p.edgeWords))}))$`,
    'iu',
  );
  for (let prev = ''; prev !== s; ) {
    prev = s;
    s = s.replace(tail, '').trimEnd();
  }
  s = s.replace(/^[\s,;:–—|/@·•*.\p{Extended_Pictographic}\u{FE0F}-]+/u, '');
  if (clause) rest = rest ? `${rest} ${clause}` : clause;
  s = s.replace(/[.!?]+$/, '').trim();
  // "The exam in Machine Learning" -> "Exam in Machine Learning"; "Der Elternabend" -> "Elternabend".
  for (const p of packs) {
    const a = p.leadingArticle.re.exec(s);
    if (a && s.slice(a[0].length).split(/\s+/).length <= p.leadingArticle.maxWords) {
      s = s.slice(a[0].length);
      break;
    }
  }
  for (const p of packs) for (const [re, to] of p.phrases) if (re.test(s)) s = to;
  if (s.length > 70) {
    s = s.slice(0, 64).replace(/\s+\S*$/, '') + '…';
    shortened = true;
  }
  return { text: s.charAt(0).toLocaleUpperCase() + s.slice(1), shortened, hadNoise, rest };
}

/** Pieces of a line that went into the title, for highlighting. */
function titleSpans(text: string, from: number, to: number, cuts: Range[]): Span[] {
  const out: Span[] = [];
  let runStart = -1;
  for (let i = from; i <= to; i++) {
    const free = i < to && !cuts.some(([a, b]) => i >= a && i < b);
    if (free && runStart < 0) runStart = i;
    if (!free && runStart >= 0) {
      const piece = text.slice(runStart, i);
      const lead = piece.length - piece.trimStart().length;
      const trimmed = piece.trim().replace(/[\s,;:.–-]+$/, '');
      if (/\p{L}{2}/u.test(trimmed)) out.push({ start: runStart + lead, end: runStart + lead + trimmed.length, role: 'title' });
      runStart = -1;
    }
  }
  return out;
}

/** True when a line still has real words once dates, places and connectors are cut. */
function leftoverWords(text: string, from: number, to: number, cuts: Range[], packs: LanguagePack[]): boolean {
  const left = cleanTitle(text, from, to, cuts, packs).text;
  return /\p{L}{2}/u.test(left);
}

function trimGreetings(lines: string[], packs: LanguagePack[]): string[] {
  const isGreeting = (l: string) => packs.some((p) => p.greeting.test(l.trim()));
  let a = 0;
  while (a < lines.length && (!lines[a].trim() || isGreeting(lines[a]))) a++;
  let b = lines.length;
  // A sign-off ("Best,", "Viele Grüße") and the name under it.
  for (let i = Math.max(a, lines.length - 3); i < lines.length; i++) {
    if (isGreeting(lines[i]) && lines[i].trim().length < 40) {
      b = i;
      break;
    }
  }
  return lines.slice(a, b);
}

function fallbackTitle(kind: EventKind, lang: LanguagePack | null): string {
  const de = lang?.code === 'de';
  if (kind === 'deadline') return de ? 'Abgabe' : 'Deadline';
  return de ? 'Termin' : 'New event';
}

// ----------------------------------------------------------------------------------------------
// Text helpers
// ----------------------------------------------------------------------------------------------

export function normalize(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[   \t]/g, ' ')
    .replace(/[​‎‏﻿]/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitLines(text: string): Line[] {
  let pos = 0;
  return text.split('\n').map((t) => {
    const line = { text: t, start: pos, end: pos + t.length };
    pos += t.length + 1;
    return line;
  });
}

function lineIndexAt(lines: Line[], index: number): number {
  const i = lines.findIndex((l) => index >= l.start && index <= l.end);
  return i < 0 ? lines.length - 1 : i;
}

function lineGap(text: string, a: Hit, b: Hit): number {
  const [lo, hi] = a.start < b.start ? [a.end, b.start] : [b.end, a.start];
  return (text.slice(lo, hi).match(/\n/g) ?? []).length;
}

const LABEL_LINE = /^\s*[-•*]?\s*(\p{L}[\p{L} &/]{0,30}?)\s*[:：]\s*(\S.*)$/u;

function findLabels(lines: Line[], packs: LanguagePack[]): Labeled[] {
  const out: Labeled[] = [];
  lines.forEach((line, i) => {
    const m = LABEL_LINE.exec(line.text);
    if (!m) return;
    const name = m[1].toLowerCase().replace(/\s+/g, ' ').trim();
    for (const field of ['title', 'when', 'location'] as const) {
      if (!packs.some((p) => p.labels[field].includes(name))) continue;
      const value = m[2].trim();
      out.push({ field, value, start: line.end - m[2].length, end: line.end, line: i });
      return;
    }
  });
  return out;
}

function overlaps(a: Range, b: Range): boolean {
  return a[0] < b[1] && b[0] < a[1];
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function anyCase(word: string): string {
  return word
    .split(' ')
    .map((w) => `[${w[0].toUpperCase()}${w[0].toLowerCase()}]${escape(w.slice(1))}`)
    .join('[ ]+');
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function withTime(day: Date, time: Date): Date {
  const x = new Date(day);
  x.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return x;
}

function emptyEvent(): ParsedEvent {
  return {
    title: '',
    start: null,
    end: null,
    allDay: false,
    kind: 'event',
    location: '',
    description: '',
    spans: [],
    confidence: { title: 'low', when: 'low', location: 'low' },
    lang: null,
    repeat: null,
  };
}
