/**
 * Typing an event line by line. In the quick-add box, Shift+Enter starts a new line, and then every
 * line owns one field:
 *
 *   Dentist                 line 1: the title, exactly as typed
 *   Tue 14:00-15:00         line 2: when (dates, times, "due Friday", "every Monday 9:00")
 *   Dr. Weber, Hauptstr. 5  line 3: where, as typed
 *   bring the X-ray         line 4 and on: notes
 *
 * That is the order shown to the user, but the time is found by what it says, not where it is:
 * "Report / Room 5 / due Friday" puts the deadline on the last line and still reads it. The line that
 * is most clearly a time is the time; the first other line is the place; the rest are notes. Line 2
 * keeps its place as the time when nothing else is one (an empty line 2 skips the time, a line 2 that
 * isn't a time yet is shown as "can't read" rather than taken for a place), unless it is plainly a
 * place.
 *
 * This is used only when the user made the lines with Shift+Enter (the card decides that); text that
 * merely wraps, or pasted text with line breaks, keeps the automatic recognition of parseEvent.
 *
 * Spans index the raw input (spanBase 'raw'), since lines are taken as typed.
 */
import type { ParseOptions } from './index';
import type { LineRoles, ParsedEvent, Span } from './types';

type Parse = (input: string, options?: ParseOptions) => ParsedEvent;
interface Line {
  text: string;
  start: number;
}

/** True when the text is worth reading line by line: a second line with something on it. */
export function hasLines(input: string): boolean {
  const lines = input.split('\n');
  return lines.length > 1 && lines.slice(1).some((l) => l.trim());
}

/** Splits into lines, trimmed, each with where its text starts in the input. */
export function splitLines(input: string): Line[] {
  const lines: Line[] = [];
  let pos = 0;
  for (const t of input.replace(/\r\n?/g, '\n').split('\n')) {
    const lead = t.length - t.trimStart().length;
    lines.push({ text: t.trim(), start: pos + lead });
    pos += t.length + 1;
  }
  return lines;
}

/** How much of a line is date and time: 0 (none) to 1 (all of it). */
function timeShare(p: ParsedEvent, text: string): number {
  if (!p.start) return 0;
  const letters = text.replace(/\s/g, '').length;
  if (!letters) return 0;
  const inSpans = p.spans
    .filter((s) => s.role === 'when' || s.role === 'deadline')
    .reduce((n, s) => n + text.slice(s.start, s.end).replace(/\s/g, '').length, 0);
  return Math.min(1, inSpans / letters);
}

const PLACE_START = /^(?:at|in|@|bei|beim|im|in\s+der|im\s+der|ort:|where:|location:)\s/iu;
const PLACE_WORD =
  /(?<![\p{L}])(?:zoom|teams|skype|webex|meet|online|room|raum|zimmer|saal|hall|office|büro|praxis|klinik|clinic|café|cafe|restaurant|bar|kino|cinema|gym|park|station|bahnhof|hotel|campus|library|bibliothek|mensa|kantine|home|zuhause|str\.|straße|strasse|street|road|avenue|platz|weg|gasse|allee)(?![\p{L}])/iu;

/** A line that is plainly a place: "Room 5", "Hauptstr. 5", "at the gym", "Zoom", a meeting link. */
export function looksLikePlace(text: string, parsed: ParsedEvent): boolean {
  return !!parsed.location || PLACE_START.test(text) || PLACE_WORD.test(text);
}

export function parseByLines(input: string, parse: Parse, options: ParseOptions = {}): ParsedEvent {
  const lines = splitLines(input);
  const reads = lines.map((l, i) => (i > 0 && l.text ? parse(l.text, options) : null));
  const share = reads.map((r, i) => (r ? timeShare(r, lines[i].text) : 0));

  // Which line is the time: line 2 if it reads as one, else the line that is most clearly a time.
  // A later line must be mostly time to count ("Café Luna, 3rd floor" is not a date).
  let other: number | null = null;
  for (let i = 2; i < lines.length; i++) {
    if (reads[i]?.start && share[i] >= 0.5 && (other === null || share[i] > share[other])) other = i;
  }
  let when: number | null;
  if (reads[1]?.start && (other === null || share[1] >= 0.5 || share[1] >= share[other])) when = 1;
  else if (other !== null) when = other;
  // Nothing reads as a time: line 2 stays the time slot (empty = skipped, words = "can't read"),
  // unless it is plainly a place.
  else if (lines.length > 1 && !(lines[1].text && looksLikePlace(lines[1].text, reads[1]!))) when = 1;
  else when = null;
  // The place is the first other line that isn't itself a time (a second time is a note).
  const rest = lines.map((_, i) => i).filter((i) => i > 0 && i !== when);
  const place = rest.find((i) => !(reads[i]?.start && share[i] >= 0.5)) ?? null;
  const roles: LineRoles = { title: 0, when, location: place, notes: rest.filter((i) => i !== place) };

  const w = when !== null ? reads[when] : null;
  const spans: Span[] = [];
  const whole = (i: number | null, role: Span['role']) => {
    const l = i === null ? undefined : lines[i];
    if (l?.text) spans.push({ start: l.start, end: l.start + l.text.length, role });
  };
  whole(0, 'title');
  if (w && when !== null) {
    const base = lines[when].start;
    for (const s of w.spans) if (s.role === 'when' || s.role === 'deadline') spans.push({ start: base + s.start, end: base + s.end, role: s.role });
  }
  whole(roles.location, 'location');

  const title = lines[0]?.text ?? '';
  const location = roles.location === null ? '' : lines[roles.location].text;
  return {
    title,
    start: w?.start ?? null,
    end: w?.end ?? null,
    allDay: w?.allDay ?? false,
    kind: w?.start ? w.kind : 'event',
    location,
    description: roles.notes
      .map((i) => lines[i].text)
      .join('\n')
      .trim(),
    spans,
    spanBase: 'raw',
    confidence: {
      title: title ? 'high' : 'low',
      // A line was meant to be the time: if nothing in it reads as one, say so.
      when: w?.start ? w.confidence.when : 'low',
      location: 'high',
    },
    lang: w?.lang ?? (title ? parse(title, options).lang : null),
    repeat: w?.start ? w.repeat : null,
    lineRoles: roles,
  };
}
