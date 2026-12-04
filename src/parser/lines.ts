/**
 * Typing an event line by line. In the quick-add box, Shift+Enter starts a new line, and then every
 * line owns one field:
 *
 *   Dentist                 line 1: the title, exactly as typed
 *   Tue 14:00-15:00         line 2: when (dates, times, "due Friday", "every Monday 9:00")
 *   Dr. Weber, Hauptstr. 5  line 3: where, as typed
 *   bring the X-ray         line 4 and on: notes
 *
 * This is used only when the user made the lines with Shift+Enter (the card decides that); text that
 * merely wraps, or pasted text with line breaks, keeps the automatic recognition of parseEvent.
 *
 * Spans index the raw input (spanBase 'raw'), since lines are taken as typed.
 */
import type { ParseOptions } from './index';
import type { ParsedEvent, Span } from './types';

type Parse = (input: string, options?: ParseOptions) => ParsedEvent;

/** True when the text is worth reading line by line: a second line with something on it. */
export function hasLines(input: string): boolean {
  const lines = input.split('\n');
  return lines.length > 1 && lines.slice(1).some((l) => l.trim());
}

export function parseByLines(input: string, parse: Parse, options: ParseOptions = {}): ParsedEvent {
  const raw = input.replace(/\r\n?/g, '\n').split('\n');
  const lines: { text: string; start: number }[] = [];
  let pos = 0;
  for (const t of raw) {
    const lead = t.length - t.trimStart().length;
    lines.push({ text: t.trim(), start: pos + lead });
    pos += t.length + 1;
  }
  const [titleLine, whenLine, placeLine, ...notes] = lines;
  const spans: Span[] = [];
  const whole = (l: { text: string; start: number } | undefined, role: Span['role']) => {
    if (l?.text) spans.push({ start: l.start, end: l.start + l.text.length, role });
  };

  // Line 2: everything the parser understands about time. Its other words (a stray "ish") are ignored.
  const w = whenLine?.text ? parse(whenLine.text, options) : null;
  if (w && whenLine) {
    for (const s of w.spans) if (s.role === 'when' || s.role === 'deadline') spans.push({ start: whenLine.start + s.start, end: whenLine.start + s.end, role: s.role });
  }
  whole(titleLine, 'title');
  whole(placeLine, 'location');

  const title = titleLine?.text ?? '';
  return {
    title,
    start: w?.start ?? null,
    end: w?.end ?? null,
    allDay: w?.allDay ?? false,
    kind: w?.start ? w.kind : 'event',
    location: placeLine?.text ?? '',
    description: notes.map((l) => l.text).join('\n').trim(),
    spans,
    spanBase: 'raw',
    confidence: {
      title: title ? 'high' : 'low',
      // The line was meant to be the time: if nothing in it reads as one, say so.
      when: w?.start ? w.confidence.when : 'low',
      location: 'high',
    },
    lang: w?.lang ?? (title ? parse(title, options).lang : null),
    repeat: w?.start ? w.repeat : null,
  };
}
