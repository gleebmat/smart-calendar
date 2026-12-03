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
import type { Confidence, EventKind, LanguagePack, ParsedEvent, Span } from './types';

export type { Confidence, EventKind, LanguagePack, ParsedEvent, Span, SpanRole } from './types';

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
    place = { value: locationLabel.value, cut: [lines[locationLabel.line].start, locationLabel.end], confidence: 'high' };
    blocked.push([locationLabel.start, locationLabel.end]);
  }
  for (const re of [ROOM, MEETING_URL]) {
    for (const m of text.matchAll(re)) {
      const r: Range = [m.index, m.index + m[0].length];
      blocked.push(r);
      if (!place) place = { value: m[0], cut: r, confidence: 'high' };
    }
  }

  // 2. Dates and times from every language pack; overlapping finds keep the longest.
  const raw: Hit[] = [];
  packs.forEach((pack, rank) => {
    for (const r of pack.chrono.parse(text, now, { forwardDate: true })) {
      const start = r.index;
      const end = r.index + r.text.length;
      if (DURATION_ONLY.test(r.text)) continue; // "for 15 min" is a length, not a time
      if (blocked.some((b) => overlaps([start, end], b))) continue;
      raw.push({ r, pack, start, end, rank });
    }
  });
  const lang = detectLanguage(text, packs, raw);
  const hits = keepLongest(raw, lang);
  const ordered = lang ? [lang, ...packs.filter((p) => p !== lang)] : packs;

  const whenLines = new Set(labels.filter((l) => l.field === 'when').map((l) => l.line));
  const when = resolveWhen(hits, text, null, (h) => whenLines.has(lineIndexAt(lines, h.start)));
  for (const h of when.used) {
    spans.push({ start: h.start, end: h.end, role: 'when' });
    cuts.push([h.start, h.end]);
  }
  if (when.timeHit && when.start && !when.allDay && !when.end) {
    const d = findDuration(text, when.timeHit.end, lines, ordered);
    if (d) {
      when.end = new Date(when.start.getTime() + d.minutes * 60_000);
      spans.push({ start: d.range[0], end: d.range[1], role: 'when' });
      cuts.push(d.range);
    }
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
      if (ordered.some((p) => p.greeting.test(line.text.trim()))) {
        const g = /^[^,!.:]*[,!.:]\s*/.exec(line.text);
        if (!g || !/\p{L}{2}/u.test(line.text.slice(g[0].length))) continue;
        from = line.start + g[0].length;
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
  };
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
  const raw: Hit[] = [];
  packs.forEach((pack, rank) => {
    for (const r of pack.chrono.parse(text, now, { forwardDate: true })) {
      if (DURATION_ONLY.test(r.text)) continue;
      raw.push({ r, pack, start: r.index, end: r.index + r.text.length, rank });
    }
  });
  const lang = detectLanguage(text, packs, raw);
  const ordered = lang ? [lang, ...packs.filter((p) => p !== lang)] : packs;
  const when = resolveWhen(keepLongest(raw, lang), text, current, () => false);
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

  let end: Date | null = null;
  const e = timeHit?.r.end;
  if (timeHit && e && timeKnown(e)) {
    // "14:00-15:30" keeps the day; "Dec 5 22:00 - Dec 6 02:00" carries its own.
    const sameDay = !dateKnown(e) || e.date().toDateString() === timeHit.r.start.date().toDateString();
    end = sameDay ? withTime(start, e.date()) : e.date();
    if (end <= start) end = new Date(end.getTime() + 86_400_000);
  } else if (allDay && primary.r.end && dateKnown(primary.r.end)) {
    end = startOfDay(primary.r.end.date()); // "Mon - Wed": the last day, inclusive
    if (end < start) end = start;
  }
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

function keepLongest(hits: Hit[], lang: LanguagePack | null): Hit[] {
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
const MEETING_URL =
  /https?:\/\/\S*(?:zoom\.us|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com|webex\.com|whereby\.com|meet\.jit\.si)\S*/gi;
const PLACE_TAIL = /(?:[ ]+(?:of|de|du|am|an|der|des|von|und|the|&))+$/u;
const WORD = `[\\p{Lu}\\d][\\p{L}\\d'’.&/-]*`;

function findLoosePlace(text: string, packs: LanguagePack[], hits: Hit[]): Place | null {
  const found: { place: Place; at: number }[] = [];
  for (const p of packs) {
    for (const prep of p.locationPrepositions) {
      const loose = prep === 'in' && p.code === 'en';
      const re =
        prep === '@'
          ? new RegExp(`@[ ]*([\\p{L}\\d][\\p{L}\\d'’.&/-]*(?:[ ]+${WORD})*)`, 'gu')
          : new RegExp(
              `(?<![\\p{L}\\d])${anyCase(prep)}[ ]+((?:(?:the|der|die|das|dem|den)[ ]+)?${WORD}(?:[ ]+(?:${WORD}|of|de|du|am|an|der|des|von|und|&))*)`,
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
        valueEnd = valueStart + value.length;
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

// ----------------------------------------------------------------------------------------------
// Title and description
// ----------------------------------------------------------------------------------------------

// Stands in for cut-out text while a title is tidied; never occurs in real input.
const MARK = '\u0001';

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
  s = s
    .replaceAll(MARK, ' ')
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1')
    .replace(/([(])\s+/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let hadNoise = false;
  for (const p of packs) {
    const t = s.replace(p.leadingNoise, '');
    if (t !== s) {
      hadNoise = true;
      s = t;
    }
  }
  s = s.replace(/^(?:deadline|due|frist)\s*[:\-–]\s*/i, '');
  s = s.replace(/^(?:our|my|your|the|unser(?:e|en)?|mein(?:e|en)?)\s+(?=\S)/i, (m) => (hadNoise ? '' : m));

  // Trailing connectors and punctuation: "Meeting findet statt" -> "Meeting", "Abgabe am" -> "Abgabe".
  const tail = new RegExp(`(?:[\\s,;:–—|/@·•*-]+|(?<![\\p{L}])(?:${words(packs.flatMap((p) => p.edgeWords))}))$`, 'iu');
  for (let prev = ''; prev !== s; ) {
    prev = s;
    s = s.replace(tail, '').trimEnd();
  }
  s = s.replace(/^[\s,;:–—|/@·•*.-]+/, '');

  // One sentence is enough for a title; the rest stays in the description.
  let shortened = false;
  let rest = '';
  const firstSentence = s.split(/(?<=[.!?])\s+(?=\p{Lu})/u)[0];
  if (firstSentence !== s) {
    rest = s.slice(firstSentence.length).trim();
    s = firstSentence;
    shortened = true;
  }
  s = s.replace(/[.]$/, '');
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
  };
}
