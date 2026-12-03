/**
 * Suggestions for the Title and Where fields: what this calendar already uses (often and lately
 * first), then common defaults. A repeating series counts once, not once per occurrence.
 */
import type { CalendarEvent } from './model';

const DEFAULT_TITLES = [
  'Meeting', 'Call', 'Lunch', 'Dinner', 'Coffee', 'Lecture', 'Exam', 'Study session', 'Work', 'Gym',
  'Doctor appointment', 'Dentist', 'Birthday', 'Haircut', 'Interview', 'Deadline', 'Trip', 'Party',
];
const DEFAULT_PLACES = ['Home', 'Office', 'Online', 'Zoom', 'Microsoft Teams', 'Google Meet', 'University', 'Library', 'Gym', 'Café'];

export interface Suggestions {
  titles: string[];
  places: string[];
}

export function buildSuggestions(events: CalendarEvent[], now = new Date()): Suggestions {
  const score = (pick: (e: CalendarEvent) => string) => {
    const m = new Map<string, { label: string; score: number }>();
    const seen = new Set<string>();
    for (const e of events) {
      const label = pick(e).trim();
      if (!label || label.length > 60 || /^https?:\/\//i.test(label)) continue;
      const series = e.seriesId ? `${e.seriesId}|${label}` : null;
      if (series && seen.has(series)) continue;
      if (series) seen.add(series);
      const key = label.toLowerCase();
      // Recent and frequent both count; anything older than a year counts a little.
      const ageDays = Math.abs(now.getTime() - new Date(e.updatedAt || e.start).getTime()) / 86_400_000;
      const add = 1 + Math.max(0, 2 - ageDays / 30);
      const cur = m.get(key);
      m.set(key, { label: cur?.label ?? label, score: (cur?.score ?? 0) + add });
    }
    return [...m.values()].sort((a, b) => b.score - a.score).map((x) => x.label);
  };
  const merge = (used: string[], defaults: string[]) => {
    const have = new Set(used.map((s) => s.toLowerCase()));
    return [...used.slice(0, 30), ...defaults.filter((d) => !have.has(d.toLowerCase()))];
  };
  return {
    titles: merge(score((e) => e.title), DEFAULT_TITLES),
    places: merge(score((e) => e.location), DEFAULT_PLACES),
  };
}
