/**
 * Event storage. In the app: SQLite (tauri-plugin-sql), shared by the calendar and the quick-add window.
 * In a browser tab (dev preview): localStorage. Both windows hear about changes through onEventsChanged.
 */
import type { CalendarEvent, EventDraft } from './model';
import { newId } from './model';
import { withHistory } from './history';
import { isTauri } from './platform';

export interface EventStore {
  all(): Promise<CalendarEvent[]>;
  save(draft: EventDraft): Promise<CalendarEvent>;
  saveMany(drafts: EventDraft[]): Promise<number>;
  remove(id: string): Promise<void>;
  /** Inserts or overwrites many events at once (one change notice). */
  putMany(drafts: EventDraft[]): Promise<number>;
  /** Removes a repeating event: every occurrence, or those from `from` (ISO start) on. */
  removeSeries(seriesId: string, from?: string): Promise<number>;
  /** Replaces everything that came from one source (a calendar subscription) with `drafts`. */
  replaceSource(source: string, drafts: EventDraft[]): Promise<number>;
  /** Writes events exactly as given (their timestamps too) and removes others: what another device synced. */
  applyRemote(put: CalendarEvent[], remove: string[]): Promise<void>;
}

const CHANGED = 'smac:events-changed';

// ------------------------------------------------------------------------------------------------

function stamp(draft: EventDraft, existing?: CalendarEvent): CalendarEvent {
  const now = new Date().toISOString();
  // An edit is always newer than what it changes, even when another device's clock ran ahead and
  // stamped that version "in the future"; otherwise the sync would keep the older text.
  const after = existing && existing.updatedAt >= now ? new Date(new Date(existing.updatedAt).getTime() + 1).toISOString() : now;
  return {
    ...draft,
    id: draft.id ?? newId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: after,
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
  async putMany(drafts: EventDraft[]) {
    const list = this.read();
    const at = new Map(list.map((e, i) => [e.id, i]));
    for (const d of drafts) {
      const i = d.id !== undefined ? at.get(d.id) : undefined;
      if (i !== undefined) list[i] = stamp(d, list[i]);
      else list.push(stamp(d));
    }
    this.write(list);
    return drafts.length;
  }
  async removeSeries(seriesId: string, from?: string) {
    const list = this.read();
    const keep = list.filter((e) => e.seriesId !== seriesId || (from !== undefined && e.start < from));
    this.write(keep);
    return list.length - keep.length;
  }
  async replaceSource(source: string, drafts: EventDraft[]) {
    const list = this.read().filter((e) => e.externalSource !== source);
    for (const d of drafts) list.push(stamp({ ...d, externalSource: source }));
    this.write(list);
    return drafts.length;
  }
  async applyRemote(put: CalendarEvent[], remove: string[]) {
    const gone = new Set([...remove, ...put.map((e) => e.id)]);
    this.write([...this.read().filter((e) => !gone.has(e.id)), ...put]);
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
  series_id: string | null;
  repeat_label: string | null;
  replaces: string | null;
  hidden: number | null;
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

/** Columns added after the first release; adding one that exists fails harmlessly. */
const MIGRATIONS = [
  'ALTER TABLE events ADD COLUMN series_id TEXT',
  'ALTER TABLE events ADD COLUMN repeat_label TEXT',
  'ALTER TABLE events ADD COLUMN replaces TEXT',
  'ALTER TABLE events ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0',
];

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
  seriesId: r.series_id ?? undefined,
  repeatLabel: r.repeat_label ?? undefined,
  replaces: r.replaces ?? undefined,
  hidden: r.hidden ? true : undefined,
});

/**
 * SQLite through tauri-plugin-sql. The plugin runs each call on any free connection of a pool, so a
 * BEGIN ... COMMIT spread over several calls can hold a lock on one connection while the next
 * statement waits on another ("database is locked"). So: no multi-call transactions. Batches are
 * written as multi-row statements (each one atomic), and every write goes through one queue so two
 * writes never interleave.
 */
const COLUMNS = `id, title, start, end, all_day, kind, location, description, color, source,
  created_at, updated_at, external_id, external_source, series_id, repeat_label, replaces, hidden`;
const PER_ROW = 18;
const ROWS_PER_STATEMENT = 50; // 18 values a row, far below SQLite's limit on bound values

const values = (ev: CalendarEvent) => [
  ev.id, ev.title, ev.start, ev.end, ev.allDay ? 1 : 0, ev.kind, ev.location, ev.description, ev.color,
  ev.source, ev.createdAt, ev.updatedAt, ev.externalId ?? null, ev.externalSource ?? null, ev.seriesId ?? null,
  ev.repeatLabel ?? null, ev.replaces ?? null, ev.hidden ? 1 : 0,
];
const marks = (n: number) => Array.from({ length: n }, (_, k) => `$${k + 1}`).join(', ');

class SqliteStore implements EventStore {
  private db: Promise<import('@tauri-apps/plugin-sql').default>;
  private queue: Promise<unknown> = Promise.resolve();
  constructor() {
    this.db = (async () => {
      const { default: Database } = await import('@tauri-apps/plugin-sql');
      const db = await Database.load('sqlite:smac.db');
      for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.execute(stmt);
      for (const stmt of MIGRATIONS) await db.execute(stmt).catch(() => undefined);
      await db.execute('CREATE INDEX IF NOT EXISTS events_series ON events(series_id)');
      return db;
    })();
  }
  /** Runs writes one after another, in the order they were asked for. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }
  async all() {
    const db = await this.db;
    const rows = await db.select<Row[]>('SELECT * FROM events ORDER BY start');
    return rows.map(fromRow);
  }
  /** Inserts (or replaces) events, many per statement. Returns how many rows changed. */
  private async write(evs: CalendarEvent[], ignoreDuplicates = false) {
    const db = await this.db;
    const verb = ignoreDuplicates ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE';
    let changed = 0;
    for (let i = 0; i < evs.length; i += ROWS_PER_STATEMENT) {
      const chunk = evs.slice(i, i + ROWS_PER_STATEMENT);
      const rows = chunk.map((_, r) => `(${Array.from({ length: PER_ROW }, (_, c) => `$${r * PER_ROW + c + 1}`).join(', ')})`).join(', ');
      const res = await db.execute(`${verb} INTO events (${COLUMNS}) VALUES ${rows}`, chunk.flatMap(values));
      changed += res.rowsAffected;
    }
    return changed;
  }
  private async dropIds(ids: string[]) {
    const db = await this.db;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      await db.execute(`DELETE FROM events WHERE id IN (${marks(chunk.length)})`, chunk);
    }
  }
  private async byIds(ids: string[]) {
    const db = await this.db;
    const out = new Map<string, CalendarEvent>();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = await db.select<Row[]>(`SELECT * FROM events WHERE id IN (${marks(chunk.length)})`, chunk);
      for (const r of rows) out.set(r.id, fromRow(r));
    }
    return out;
  }
  save(draft: EventDraft) {
    return this.serial(async () => {
      const existing = draft.id ? (await this.byIds([draft.id])).get(draft.id) : undefined;
      const ev = stamp(draft, existing);
      await this.write([ev]);
      await announce();
      return ev;
    });
  }
  saveMany(drafts: EventDraft[]) {
    return this.serial(async () => {
      // INSERT OR IGNORE: only rows that were new count as added.
      const added = await this.write(drafts.map((d) => stamp(d)), true);
      await announce();
      return added;
    });
  }
  remove(id: string) {
    return this.serial(async () => {
      await this.dropIds([id]);
      await announce();
    });
  }
  putMany(drafts: EventDraft[]) {
    return this.serial(async () => {
      const old = await this.byIds(drafts.flatMap((d) => (d.id ? [d.id] : [])));
      await this.write(drafts.map((d) => stamp(d, d.id ? old.get(d.id) : undefined)));
      await announce();
      return drafts.length;
    });
  }
  removeSeries(seriesId: string, from?: string) {
    return this.serial(async () => {
      const db = await this.db;
      const res = from
        ? await db.execute('DELETE FROM events WHERE series_id = $1 AND start >= $2', [seriesId, from])
        : await db.execute('DELETE FROM events WHERE series_id = $1', [seriesId]);
      await announce();
      return res.rowsAffected;
    });
  }
  replaceSource(source: string, drafts: EventDraft[]) {
    return this.serial(async () => {
      const db = await this.db;
      // Other windows only read again after announce(), so they never show the source half written.
      await db.execute('DELETE FROM events WHERE external_source = $1', [source]);
      await this.write(drafts.map((d) => stamp({ ...d, externalSource: source })), true);
      await announce();
      return drafts.length;
    });
  }
  applyRemote(put: CalendarEvent[], remove: string[]) {
    if (!put.length && !remove.length) return Promise.resolve();
    return this.serial(async () => {
      await this.dropIds(remove);
      await this.write(put);
      await announce();
    });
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

/** Every write the user makes is kept in the recent changes, so it can be undone (lib/history.ts). */
export const store = withHistory(isTauri ? new SqliteStore() : new LocalStore());
