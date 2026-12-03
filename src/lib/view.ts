/**
 * How many days the calendar shows: one (phones), three, or the whole week. The choice is remembered
 * per device; a phone starts with one day, anything wider with the week.
 */
import { useEffect, useState } from 'react';
import { addDays, startOfDay, startOfWeek } from './dates';

export type ViewMode = 'day' | '3day' | 'week';
export const VIEW_DAYS: Record<ViewMode, number> = { day: 1, '3day': 3, week: 7 };
export const VIEW_LABEL: Record<ViewMode, string> = { day: 'Day', '3day': '3 days', week: 'Week' };

const KEY = 'smac.view.v1';
/** Same width as the phone layout in app.css (one column top bar, no Week button). */
export const PHONE = '(max-width: 640px)';

export function visibleDays(anchor: Date, mode: ViewMode): Date[] {
  const first = mode === 'week' ? startOfWeek(anchor) : startOfDay(anchor);
  return Array.from({ length: VIEW_DAYS[mode] }, (_, i) => addDays(first, i));
}

export function initialView(): ViewMode {
  const saved = localStorage.getItem(KEY);
  if (saved === 'day' || saved === '3day' || saved === 'week') return saved;
  return window.matchMedia?.(PHONE).matches ? 'day' : 'week';
}

export function saveView(mode: ViewMode) {
  localStorage.setItem(KEY, mode);
}

/** True while the media query matches; follows window resizes and rotation. */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const h = () => setOn(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [query]);
  return on;
}
