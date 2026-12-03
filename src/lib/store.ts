/**
 * Event storage. In the app: SQLite (tauri-plugin-sql), shared by the calendar and the quick-add window.
 * In a browser tab (dev preview): localStorage. Both windows hear about changes through onEventsChanged.
 */
import type { CalendarEvent, EventDraft } from './model';
import { newId } from './model';
import { isTauri } from './platform';

export interface EventStore {
  all(): Promise<CalendarEvent[]>;
  save(draft: EventDraft): Promise<CalendarEvent>;
  saveMany(drafts: EventDraft[]): Promise<number>;
  remove(id: string): Promise<void>;
}

const CHANGED = 'smac:events-changed';

// ------------------------------------------------------------------------------------------------

function stamp(draft: EventDraft, existing?: CalendarEvent): CalendarEvent {
  const now = new Date().toISOString();
  return {
    ...draft,
    id: draft.id ?? newId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  } as CalendarEvent;
}

class LocalStore implements EventStore {
  private key = 'smac.events.v1';
  private read(): CalendarEvent[] {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? '[]');
    } catch {
      return [];
    }
  }
  private write(list: CalendarEvent[]) {
    localStorage.setItem(this.key, JSON.stringify(list));
    announce();
  }
  async all() {
    return this.read();
  }
  async save(draft: EventDraft) {
    const list = this.read();
    const i = draft.id ? list.findIndex((e) => e.id === draft.id) : -1;
    const ev = stamp(draft, list[i]);
    if (i >= 0) list[i] = ev;
    else list.push(ev);
    this.write(list);
    return ev;
  }
  async saveMany(drafts: EventDraft[]) {
    const list = this.read();
    const known = new Set(list.map((e) => e.externalId).filter(Boolean));
    let added = 0;
    for (const d of drafts) {
      if (d.externalId && known.has(d.externalId)) continue;
      list.push(stamp(d));
      added++;
    }
    this.write(list);
    return added;
  }
  async remove(id: string) {
    this.write(this.read().filter((e) => e.id !== id));
  }
}

// ------------------------------------------------------------------------------------------------

type Row = {
  id: string;
  title: string;
  start: string;
  end: string;
  all_day: number;
  kind: string;
  location: string;
  description: string;
  color: string;
  source: string;
  created_at: string;
  updated_at: string;
  external_id: string | null;
  external_source: string | null;
};

const SCHEMA = `CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'event',
  location TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'blue',
  source TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  external_id TEXT,
  external_source TEXT
);
CREATE INDEX IF NOT EXISTS events_start ON events(start);
CREATE UNIQUE INDEX IF NOT EXISTS events_external ON events(external_source, external_id);`;

const fromRow = (r: Row): CalendarEvent => ({
  id: r.id,
  title: r.title,
  start: r.start,
  end: r.end,
  allDay: !!r.all_day,
  kind: r.kind === 'deadline' ? 'deadline' : 'event',
  location: r.location,
  description: r.description,
  color: r.color as CalendarEvent['color'],
  source: r.source,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  externalId: r.external_id ?? undefined,
  externalSource: r.external_source ?? undefined,
});

class SqliteStore implements EventStore {
  private db: Promise<import('@tauri-apps/plugin-sql').default>;
  constructor() {
    this.db = (async () => {
      const { default: Database } = await import('@tauri-apps/plugin-sql');
      const db = await Database.load('sqlite:smac.db');
      for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.execute(stmt);
      return db;
    })();
  }
  async all() {
    const db = await this.db;
    const rows = await db.select<Row[]>('SELECT * FROM events ORDER BY start');
    return rows.map(fromRow);
  }
  private async upsert(ev: CalendarEvent, ignoreDuplicates = false) {
    const db = await this.db;
    const verb = ignoreDuplicates ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE';
    const res = await db.execute(
      `${verb} INTO events (id, title, start, end, all_day, kind, location, description, color, source,
        created_at, updated_at, external_id, external_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        ev.id, ev.title, ev.start, ev.end, ev.allDay ? 1 : 0, ev.kind, ev.location, ev.description, ev.color,
        ev.source, ev.createdAt, ev.updatedAt, ev.externalId ?? null, ev.externalSource ?? null,
      ],
    );
    return res.rowsAffected;
  }
  async save(draft: EventDraft) {
    const db = await this.db;
    let existing: CalendarEvent | undefined;
    if (draft.id) {
      const rows = await db.select<Row[]>('SELECT * FROM events WHERE id = $1', [draft.id]);
      existing = rows[0] && fromRow(rows[0]);
    }
    const ev = stamp(draft, existing);
    await this.upsert(ev);
    await announce();
    return ev;
  }
  async saveMany(drafts: EventDraft[]) {
    let added = 0;
    for (const d of drafts) added += (await this.upsert(stamp(d), true)) > 0 ? 1 : 0;
    await announce();
    return added;
  }
  async remove(id: string) {
    const db = await this.db;
    await db.execute('DELETE FROM events WHERE id = $1', [id]);
    await announce();
  }
}

// ------------------------------------------------------------------------------------------------

const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANGED) : null;
const localListeners = new Set<() => void>();

async function announce() {
  if (isTauri) {
    // Tauri delivers the event to every window, this one included.
    const { emit } = await import('@tauri-apps/api/event');
    await emit(CHANGED);
  } else {
    localListeners.forEach((f) => f()); // BroadcastChannel skips the sender
    channel?.postMessage(1);
  }
}

/** Calls `cb` whenever events change in this window or another one. Returns an unsubscribe function. */
export function onEventsChanged(cb: () => void): () => void {
  if (!isTauri) localListeners.add(cb);
  let off: (() => void) | undefined;
  if (isTauri) {
    import('@tauri-apps/api/event').then(({ listen }) => listen(CHANGED, cb)).then((u) => (off = u));
  } else if (channel) {
    const h = () => cb();
    channel.addEventListener('message', h);
    off = () => channel.removeEventListener('message', h);
  }
  return () => {
    localListeners.delete(cb);
    off?.();
  };
}

export const store: EventStore = isTauri ? new SqliteStore() : new LocalStore();
