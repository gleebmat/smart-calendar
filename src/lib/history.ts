/**
 * Recent changes, so any of them can be taken back ("Recent changes" in the menu, Ctrl+Z for the last one).
 *
 * Every write the user makes (add, edit, delete, import, from either window) goes through withHistory,
 * which compares the events before and after it and keeps what is needed to undo it: the ids it added and
 * the earlier versions of what it changed or removed. Writes a few moments apart in one window (a series
 * edit is several) are one change. What calendar subscriptions and the device sync write is not kept: it is
 * not the user's doing and the next sync would bring it back anyway.
 *
 * An undo writes with fresh timestamps, so the sync carries it to the other devices too.
 */
import type { CalendarEvent, EventDraft } from './model';
import type { EventStore } from './store';

export interface Change {
  id: string;
  at: string;
  label: string;
  added: string[];
  before: CalendarEvent[];
  win: string;
}

const KEY = 'smac.history.v1';
const MAX = 30;
const MAX_BYTES = 3_000_000;
const JOIN_MS = 1500;
const WIN = Math.random().toString(36).slice(2);
const listeners = new Set<() => void>();

export function loadHistory(): Change[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveHistory(list: Change[]) {
  let keep = list.slice(-MAX);
  let text = JSON.stringify(keep);
  while (keep.length > 1 && text.length > MAX_BYTES) {
    keep = keep.slice(1);
    text = JSON.stringify(keep);
  }
  try {
    localStorage.setItem(KEY, text);
  } catch {
    /* full: keep what was there */
  }
  listeners.forEach((f) => f());
}

/** Calls `cb` when the list of changes changes, in this window or the other one. */
export function onHistory(cb: () => void): () => void {
  listeners.add(cb);
  const s = (e: StorageEvent) => e.key === KEY && cb();
  window.addEventListener('storage', s);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', s);
  };
}

let nextLabel: string | null = null;
/** Names the next change ("Imported 12 events") instead of the name made up from what it did. */
export function labelNext(label: string) {
  nextLabel = label;
}

const quote = (e: CalendarEvent | undefined) => `“${e?.title || 'Untitled'}”`;

function describe(added: CalendarEvent[], removed: CalendarEvent[], changed: CalendarEvent[]): string {
  const n = (k: number) => `${k} event${k === 1 ? '' : 's'}`;
  if (added.length && !removed.length && !changed.length) return added.length === 1 ? `Added ${quote(added[0])}` : `Added ${n(added.length)}`;
  if (removed.length && !added.length && !changed.length) return removed.length === 1 ? `Deleted ${quote(removed[0])}` : `Deleted ${n(removed.length)}`;
  if (changed.length === 1 && !added.length && !removed.length) return `Changed ${quote(changed[0])}`;
  const all = [...changed, ...added, ...removed];
  const titles = new Set(all.map((e) => e.title));
  return titles.size === 1 ? `Changed ${quote(all[0])} (${n(all.length)})` : `Changed ${n(all.length)}`;
}

function record(before: Map<string, CalendarEvent>, after: CalendarEvent[]) {
  const now = new Map(after.map((e) => [e.id, e]));
  const added = after.filter((e) => !before.has(e.id));
  const removed: CalendarEvent[] = [];
  const changed: CalendarEvent[] = [];
  for (const [id, e] of before) {
    const n = now.get(id);
    if (!n) removed.push(e);
    else if (n.updatedAt !== e.updatedAt) changed.push(e);
  }
  const label = nextLabel;
  nextLabel = null;
  if (!added.length && !removed.length && !changed.length) return;
  const list = loadHistory();
  const last = list[list.length - 1];
  const at = new Date().toISOString();
  if (last && !label && last.win === WIN && Date.parse(at) - Date.parse(last.at) < JOIN_MS) {
    // Part of the same action: keep the oldest version of everything, and what it added stays "added".
    const had = new Set([...last.added, ...last.before.map((e) => e.id)]);
    last.added = [...last.added, ...added.map((e) => e.id).filter((id) => !had.has(id))];
    last.before = [...last.before, ...[...removed, ...changed].filter((e) => !had.has(e.id))];
    last.at = at;
    const addedNow = new Set(last.added);
    last.before = last.before.filter((e) => !addedNow.has(e.id));
    const restAdded = after.filter((e) => addedNow.has(e.id));
    const gone = last.before.filter((e) => !now.has(e.id));
    const edited = last.before.filter((e) => now.has(e.id));
    if (!last.label.startsWith('Imported')) last.label = describe(restAdded, gone, edited);
  } else {
    list.push({ id: Math.random().toString(36).slice(2), at, win: WIN, label: label ?? describe(added, removed, changed), added: added.map((e) => e.id), before: [...removed, ...changed] });
  }
  saveHistory(list);
}

let chain: Promise<unknown> = Promise.resolve();
/** Runs one write at a time, so the before/after of each belongs to it alone. */
function serial<T>(f: () => Promise<T>): Promise<T> {
  const run = chain.then(f, f);
  chain = run.catch(() => undefined);
  return run;
}

export function withHistory(base: EventStore): EventStore & { undo(id: string): Promise<boolean>; removeMany(ids: string[]): Promise<void> } {
  const tracked =
    <A extends unknown[], R>(f: (...a: A) => Promise<R>) =>
    (...a: A): Promise<R> =>
      serial(async () => {
        const before = new Map((await base.all()).map((e) => [e.id, e]));
        const out = await f(...a);
        try {
          record(before, await base.all());
        } catch {
          /* history is a help, never a reason for a save to fail */
        }
        return out;
      });
  return {
    all: () => base.all(),
    save: tracked((d: EventDraft) => base.save(d)),
    saveMany: tracked((d: EventDraft[]) => base.saveMany(d)),
    remove: tracked((id: string) => base.remove(id)),
    putMany: tracked((d: EventDraft[]) => base.putMany(d)),
    removeSeries: tracked((s: string, from?: string) => base.removeSeries(s, from)),
    /** Removes many events at once (one change, one notice). */
    removeMany: tracked((ids: string[]) => base.applyRemote([], ids)),
    replaceSource: (s, d) => base.replaceSource(s, d),
    applyRemote: (p, r) => base.applyRemote(p, r),
    /** Takes one change back. Returns false when it is no longer in the list. */
    undo: (id: string) =>
      serial(async () => {
        const list = loadHistory();
        const c = list.find((x) => x.id === id);
        if (!c) return false;
        const present = new Set((await base.all()).map((e) => e.id));
        const drop = c.added.filter((x) => present.has(x));
        if (drop.length) await base.applyRemote([], drop);
        if (c.before.length) await base.putMany(c.before.map(({ createdAt: _c, updatedAt: _u, ...d }) => d as EventDraft));
        saveHistory(loadHistory().filter((x) => x.id !== id));
        return true;
      }),
  };
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** Two events are the same when title, start, end and all-day match. */
export const sameKey = (e: Pick<CalendarEvent, 'title' | 'start' | 'end' | 'allDay'>) =>
  `${norm(e.title)}|${new Date(e.start).getTime()}|${new Date(e.end).getTime()}|${e.allDay ? 1 : 0}`;

/** The extra copies among `events`: of each group of identical ones, all but the oldest. */
export function duplicates(events: CalendarEvent[]): CalendarEvent[] {
  const groups = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const k = sameKey(e);
    const g = groups.get(k);
    if (g) g.push(e);
    else groups.set(k, [e]);
  }
  const extra: CalendarEvent[] = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    extra.push(...g.slice(1));
  }
  return extra;
}
