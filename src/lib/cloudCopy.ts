/**
 * SMAC's own copy of the calendar in the user's account: one file in the account's hidden app storage
 * (Google Drive's app data folder or OneDrive's app folder). Every device that signs in reads and
 * writes it, so the laptop and the phone show the same SMAC calendar, without a SMAC server and
 * without anything appearing in the user's Google or Outlook calendars.
 *
 * Each device keeps its full copy and works offline. A sync is a three-way merge per event: this
 * device's events, the file, and what both looked like after the last sync (the "base"). The newer
 * change wins; a deletion is remembered for a while (a "tombstone") so other devices learn of it.
 */
import type { CalendarEvent } from './model';

export interface CopyDoc {
  app: 'smac';
  version: 1;
  savedAt: string;
  events: CalendarEvent[];
  /** Deleted event id -> when. Kept for TOMBSTONE_DAYS so every device hears of it. */
  deleted: Record<string, string>;
}

/** What this device knew after its last sync with one copy. */
export interface CopyState {
  /** The file synced with; a different (or missing) file starts over with an empty base. */
  fileId?: string;
  /** The file's version (Drive's version number, OneDrive's ETag) after the last sync. */
  tag?: string;
  /** Event id -> updatedAt, as both sides had it after the last sync. */
  base: Record<string, string>;
  lastSync?: string;
  lastError?: string;
}

export interface CopyRead {
  doc: CopyDoc | null;
  fileId: string | null;
  tag: string | null;
}

/** Where a copy lives. Google Drive and OneDrive implement it. */
export interface CopyBackend {
  /** The file's current version without downloading it; null when there is no file yet. */
  peek(): Promise<{ fileId: string; tag: string } | null>;
  read(): Promise<CopyRead>;
  /** Writes the file; `ifTag` makes it fail (null) when someone else wrote it meanwhile, where the store can tell. */
  write(doc: CopyDoc, fileId: string | null, ifTag: string | null): Promise<{ fileId: string; tag: string } | null>;
}

const TOMBSTONE_DAYS = 120;

export interface Merged {
  doc: CopyDoc;
  /** Events to write on this device, exactly as they are (timestamps included). */
  put: CalendarEvent[];
  /** Event ids to delete on this device. */
  remove: string[];
  /** The file needs writing. */
  remoteChanged: boolean;
  base: Record<string, string>;
}

/**
 * The three-way merge. `local` are this device's own events (not subscriptions or read-only calendars).
 * Pure: nothing is read or written here.
 */
export function mergeCopy(local: CalendarEvent[], remote: CopyDoc | null, base: Record<string, string>, now: Date): Merged {
  const nowIso = now.toISOString();
  const L = new Map(local.map((e) => [e.id, e]));
  const R = new Map((remote?.events ?? []).map((e) => [e.id, e]));
  const deleted: Record<string, string> = { ...(remote?.deleted ?? {}) };
  const out = new Map<string, CalendarEvent>();
  const put: CalendarEvent[] = [];
  const remove: string[] = [];
  let remoteChanged = !remote;

  const ids = new Set([...L.keys(), ...R.keys(), ...Object.keys(base)]);
  for (const id of ids) {
    const l = L.get(id);
    const r = R.get(id);
    const b = base[id];
    const t = deleted[id];

    if (l && r) {
      if (l.updatedAt === r.updatedAt) out.set(id, l);
      else if (l.updatedAt > r.updatedAt) {
        out.set(id, l);
        remoteChanged = true;
      } else {
        out.set(id, r);
        put.push(r);
      }
    } else if (l) {
      if (t && t >= l.updatedAt) remove.push(id); // deleted on another device after the last change here
      else if (b !== undefined && b === l.updatedAt) remove.push(id); // deleted elsewhere, its tombstone long gone
      else {
        out.set(id, l); // new here, or changed here after it was deleted elsewhere: it comes back
        delete deleted[id];
        remoteChanged = true;
      }
    } else if (r) {
      if (t && t >= r.updatedAt) {
        remoteChanged = true; // a stale event next to its own tombstone: drop it
      } else if (b !== undefined && r.updatedAt <= b) {
        deleted[id] = nowIso; // deleted here since the last sync
        remoteChanged = true;
      } else {
        out.set(id, r); // new elsewhere, or changed elsewhere after it was deleted here: it comes back
        put.push(r);
      }
    }
  }

  const keepAfter = new Date(now.getTime() - TOMBSTONE_DAYS * 86_400_000).toISOString();
  for (const [id, at] of Object.entries(deleted)) {
    if (at < keepAfter || out.has(id)) {
      delete deleted[id];
      remoteChanged = true;
    }
  }

  const events = [...out.values()].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
  return {
    doc: { app: 'smac', version: 1, savedAt: remoteChanged ? nowIso : (remote?.savedAt ?? nowIso), events, deleted },
    put,
    remove,
    remoteChanged,
    base: Object.fromEntries(events.map((e) => [e.id, e.updatedAt])),
  };
}

/** True when this device changed its own events since the last sync. */
export function changedSince(local: CalendarEvent[], base: Record<string, string>): boolean {
  if (local.length !== Object.keys(base).length) return true;
  return local.some((e) => base[e.id] !== e.updatedAt);
}

/** Reads a file's text as a copy; anything else (an empty or foreign file) counts as no copy. */
export function parseCopy(text: string): CopyDoc | null {
  try {
    const d = JSON.parse(text);
    if (d?.app !== 'smac' || !Array.isArray(d.events)) return null;
    return { app: 'smac', version: 1, savedAt: String(d.savedAt ?? ''), events: d.events, deleted: d.deleted ?? {} };
  } catch {
    return null;
  }
}

export interface Device {
  own(): Promise<CalendarEvent[]>;
  apply(put: CalendarEvent[], remove: string[]): Promise<void>;
}

/**
 * One sync of this device with the copy. Cheap when nothing changed on either side (one small request).
 * Returns the new state; throws when the account cannot be reached.
 */
export async function syncCopy(backend: CopyBackend, device: Device, state: CopyState, now = () => new Date()): Promise<CopyState> {
  const local0 = await device.own();
  if (state.tag && !changedSince(local0, state.base)) {
    const head = await backend.peek();
    if (head && head.fileId === state.fileId && head.tag === state.tag) return { ...state, lastSync: now().toISOString(), lastError: undefined };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { doc, fileId, tag } = await backend.read();
    // A new, missing or unreadable file starts from an empty base: nothing here is taken for deleted.
    const base = doc && fileId && fileId === state.fileId ? state.base : {};
    const local = attempt === 0 ? local0 : await device.own();
    const m = mergeCopy(local, doc, base, now());
    await device.apply(m.put, m.remove);
    if (!m.remoteChanged && fileId && tag) return { fileId, tag, base: m.base, lastSync: now().toISOString() };
    const written = await backend.write(m.doc, fileId, tag);
    if (written) return { fileId: written.fileId, tag: written.tag, base: m.base, lastSync: now().toISOString() };
    // Someone wrote the file meanwhile: read it again and merge once more.
  }
  throw new Error('The calendar kept changing on another device. SMAC will try again shortly.');
}
