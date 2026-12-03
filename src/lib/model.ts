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
