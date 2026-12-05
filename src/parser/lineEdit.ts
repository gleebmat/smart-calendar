/**
 * The other direction of typing line by line: a field changed in the card is written back into its
 * line, so the text on top and the fields below always say the same thing.
 *
 * Title, place and notes are written as given. The time is written in words the parser reads back to
 * the same time ("Tue 8 Dec 14:00–15:00", "due Fri 4 Dec", "Di 8. Dez 14:00–15:00 jeden Montag"), in
 * the language the text is in.
 */
import type { EventKind, LineRoles, Repeat } from './types';

export type LineField = 'title' | 'when' | 'location' | 'notes';

/**
 * The text with one field's line(s) replaced. Lines keep their order and meaning: a place added to
 * "Title" alone goes on line 3 after an empty time line, notes go after the place.
 */
export function withLine(source: string, roles: LineRoles, field: LineField, value: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const one = value.replace(/\s*\n\s*/g, ' ').trim();
  const set = (i: number, v: string) => {
    lines[i] = v;
  };
  // Makes sure lines up to `n` exist (empty), so positions keep their meaning.
  const reach = (n: number) => {
    while (lines.length <= n) lines.push('');
  };

  if (field === 'title') set(0, one);
  else if (field === 'when') {
    if (roles.when !== null) set(roles.when, one);
    else {
      // No time line yet: it goes in as line 2, in front of the place and the notes.
      lines.splice(1, 0, one);
    }
  } else if (field === 'location') {
    if (roles.location !== null) set(roles.location, one);
    else {
      // Line 2 is the time slot (empty if there is no time), the place comes after it.
      const at = roles.when !== null ? Math.max(roles.when, 1) + 1 : 2;
      reach(at - 1);
      lines.splice(at, 0, one);
    }
  } else {
    const notes = value
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((l) => l.trim());
    if (!value.trim()) return tidy(lines.filter((_, i) => !roles.notes.includes(i)));
    if (roles.notes.length) {
      // Notes already there: the new ones take the place of the first, the others go.
      const first = roles.notes[0];
      const out: string[] = [];
      lines.forEach((l, i) => {
        if (i === first) out.push(...notes);
        else if (!roles.notes.includes(i)) out.push(l);
      });
      return tidy(out);
    }
    // New notes go last. Without a place line, an empty one in front (and an empty time line in a
    // card that has only a title) keeps them from being read as either.
    const out = [...lines];
    if (roles.location === null) {
      if (roles.when === null) out.push('');
      out.push('');
    }
    out.push(...notes);
    return out.join('\n');
  }
  return tidy(lines);
}

/** Empty lines at the end mean nothing: drop them (but never the first line). */
function tidy(lines: string[]): string {
  const out = [...lines];
  while (out.length > 1 && !out[out.length - 1].trim()) out.pop();
  return out.join('\n');
}

const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DE_DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const DE_DAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const EN_DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DE_MONTHS = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export interface WhenValue {
  start: Date;
  end: Date | null;
  allDay: boolean;
  kind: EventKind;
  repeat: Repeat | null;
}

/** The time as words the parser reads back to the same time, in English or German. */
export function whenToText(v: WhenValue, lang: string | null, now: Date): string {
  const de = lang === 'de';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // The year only when it isn't the coming one: a date without a year is read as the next such day.
  const date = (d: Date) => {
    const withYear = d.getFullYear() !== now.getFullYear() || d < today;
    const y = withYear ? ` ${d.getFullYear()}` : '';
    return de
      ? `${DE_DAYS[d.getDay()]} ${d.getDate()}. ${DE_MONTHS[d.getMonth()]}${y}`
      : `${EN_DAYS[d.getDay()]} ${d.getDate()} ${EN_MONTHS[d.getMonth()]}${y}`;
  };
  const s = v.start;
  const e = v.kind === 'deadline' || !v.end ? s : v.end;
  let text: string;
  if (v.kind === 'deadline') {
    text = `${de ? 'fällig' : 'due'} ${date(s)}${v.allDay ? '' : ` ${clock(s)}`}`;
  } else if (v.allDay) {
    text = sameDay(s, e) || e < s ? date(s) : `${date(s)} – ${date(e)}`;
  } else if (e.getTime() === s.getTime()) {
    text = `${date(s)} ${clock(s)}`;
  } else if (sameDay(s, e)) {
    text = `${date(s)} ${clock(s)}–${clock(e)}`;
  } else {
    text = `${date(s)} ${clock(s)} – ${date(e)} ${clock(e)}`;
  }
  const rule = v.repeat ? repeatToText(v.repeat, s, de, now) : '';
  return rule ? `${text} ${rule}` : text;
}

/** A repeat rule in words the parser reads back; '' for rules words can't carry (every 3 months). */
function repeatToText(r: Repeat, start: Date, de: boolean, now: Date): string {
  const list = (days: number[]) => {
    const order = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const names = order.map((d) => (de ? DE_DAYS_LONG : EN_DAYS_LONG)[d]);
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${de ? 'und' : 'and'} ${names.at(-1)}` : names[0];
  };
  let s = '';
  if (r.freq === 'daily' && r.interval === 1) s = de ? 'täglich' : 'daily';
  else if (r.freq === 'monthly' && r.interval === 1) s = de ? 'monatlich' : 'monthly';
  else if (r.freq === 'yearly' && r.interval === 1) s = de ? 'jährlich' : 'every year';
  else if (r.freq === 'weekly' && (r.interval === 1 || r.interval === 2)) {
    const own = !r.days.length || (r.days.length === 1 && r.days[0] === start.getDay());
    if (r.interval === 1) s = own ? (de ? 'wöchentlich' : 'weekly') : de ? `jeden ${list(r.days)}` : `every ${list(r.days)}`;
    else if (own) s = de ? 'alle zwei Wochen' : 'every other week';
    else s = de ? `alle zwei Wochen am ${list(r.days)}` : `every 2 weeks on ${list(r.days)}`;
  }
  if (!s) return '';
  if (r.until) {
    const u = r.until;
    const y = u.getFullYear() !== now.getFullYear() ? ` ${u.getFullYear()}` : '';
    s += de ? ` bis ${u.getDate()}. ${DE_MONTHS[u.getMonth()]}${y}` : ` until ${u.getDate()} ${EN_MONTHS[u.getMonth()]}${y}`;
  } else if (r.count) s += de ? ` ${r.count} Mal` : ` ${r.count} times`;
  return s;
}
