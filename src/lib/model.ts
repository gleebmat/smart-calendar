import type { EventKind } from '../parser';

export type ColorKey = 'blue' | 'green' | 'amber' | 'violet' | 'rose' | 'slate';

/** Hues match the hackathon palette: one blue accent plus the status colours. */
export const COLORS: Record<ColorKey, string> = {
  blue: '#2f5be0',
  green: '#23865a',
  amber: '#c98512',
  violet: '#8b5cf6',
  rose: '#c2415d',
  slate: '#64748b',
};

export const COLOR_KEYS = Object.keys(COLORS) as ColorKey[];

export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO 8601. All-day events start at local midnight. */
  start: string;
  /** ISO 8601. For all-day events: midnight of the last day (inclusive). For deadlines: equals start. */
  end: string;
  allDay: boolean;
  kind: EventKind;
  location: string;
  description: string;
  color: ColorKey;
  /** The text the event was made from, kept so a bad parse can be fixed later. */
  source: string;
  createdAt: string;
  updatedAt: string;
  /** Set once the event is synced elsewhere (Google Calendar, an .ics import). */
  externalId?: string;
  externalSource?: string;
  /** Occurrences of one repeating event share this id. Each occurrence is a plain event of its own. */
  seriesId?: string;
  /** How the series repeats, in words: "Weekly on Mon–Fri until 31 Mar 2027". */
  repeatLabel?: string;
  /**
   * SMAC's own event standing in for an event from a link (or a calendar SMAC may only read): the
   * user edited it here. Holds that event's key ("source|externalId"), which then stays hidden.
   */
  replaces?: string;
  /** With `replaces`: the user deleted that event in SMAC. Not shown anywhere. */
  hidden?: boolean;
}

export type EventDraft = Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

export function newId(): string {
  return crypto.randomUUID();
}

export function colorOf(e: Pick<CalendarEvent, 'color' | 'kind'>): string {
  return COLORS[e.color] ?? COLORS.blue;
}

export function defaultColor(kind: EventKind): ColorKey {
  return kind === 'deadline' ? 'rose' : 'blue';
}

/** Colours an event gets by itself; rose is kept for deadlines. */
const EVENT_COLORS: ColorKey[] = ['blue', 'green', 'amber', 'violet', 'slate'];

/**
 * A colour that follows from the title, so the week is not one block of blue and the same kind of
 * event always looks the same: every "Work" one colour, every "Gym" another. Deadlines stay rose.
 */
export function autoColor(title: string, kind: EventKind): ColorKey {
  if (kind === 'deadline') return 'rose';
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!key) return 'blue';
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return EVENT_COLORS[(h >>> 0) % EVENT_COLORS.length];
}
