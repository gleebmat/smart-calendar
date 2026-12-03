/**
 * Two-way sync with Google Calendar.
 *
 * - SMAC keeps a calendar called "SMAC" in the user's Google account. Every event made in SMAC goes
 *   there, and every change made there (in Google Calendar, on the phone, in SMAC on another device)
 *   comes back. That is also how a phone and a laptop running SMAC stay in step.
 * - The user's other Google calendars can be shown read-only, like a subscription.
 * - Each device keeps its own full copy, so SMAC works offline and opens instantly; sync runs on start,
 *   every five minutes, and a few seconds after a change.
 *
 * Sign-in and the API calls go through the Rust side (src-tauri/src/google.rs), which holds the token.
 */
import { DAY_MS } from './dates';
import { fromGoogle, sameContent, toGoogle } from './gcalMap';
import type { GEvent } from './gcalMap';
import type { CalendarEvent, ColorKey, EventDraft } from './model';
import { newId } from './model';
import { isTauri } from './platform';
import { onEventsChanged, store } from './store';

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  color: ColorKey;
  /** Shown in SMAC (read-only). */
  on: boolean;
  primary?: boolean;
}

/** A SMAC event and its copy in Google: Google's id, and the versions on both sides last seen in step. */
interface Link {
  gid: string;
  /** The local updatedAt when both sides were the same. */
  at: string;
  /** Google's `updated` when both sides were the same. */
  g?: string;
}

export interface GoogleState {
  email?: string;
  calendarId?: string;
  syncToken?: string;
  links: Record<string, Link>;
  calendars: GoogleCalendarInfo[];
  importSig: Record<string, string>;
  lastSync?: string;
  lastError?: string;
}

export interface GoogleStatus {
  /** False in the browser preview: sign-in needs the app. */
  available: boolean;
  configured: boolean;
  builtIn: boolean;
  signedIn: boolean;
}

const KEY = 'smac.google.v1';
export const GOOGLE_EVERY_MS = 5 * 60_000;
const PAST_DAYS = 60;
const FUTURE_DAYS = 400;
export const importSource = (calendarId: string) => `gcal:${calendarId}`;
const IMPORT_COLORS: ColorKey[] = ['green', 'violet', 'amber', 'slate', 'blue'];

export function loadGoogle(): GoogleState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { links: {}, calendars: [], importSig: {}, ...s };
  } catch {
    return { links: {}, calendars: [], importSig: {} };
  }
}

function saveGoogle(s: GoogleState) {
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event('smac:google'));
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function googleStatus(): Promise<GoogleStatus> {
  if (!isTauri) return { available: false, configured: false, builtIn: false, signedIn: false };
  const s = await call<Omit<GoogleStatus, 'available'>>('google_status');
  return { available: true, ...s };
}

export async function setGoogleClient(clientId: string, clientSecret: string) {
  await call('google_set_client', { clientId, clientSecret });
}

// ------------------------------------------------------------------------------------------------
// Calendar API
// ------------------------------------------------------------------------------------------------

class GoogleError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function api(method: string, path: string, query?: Record<string, string | undefined>, body?: unknown) {
  const q = query && Object.entries(query).filter((kv): kv is [string, string] => kv[1] !== undefined);
  const r = await call<{ status: number; body: string }>('google_api', { method, path, query: q, body });
  let json: Json = null;
  try {
    json = r.body ? JSON.parse(r.body) : null;
  } catch {
    json = null;
  }
  return { status: r.status, json };
}

function ok(r: { status: number; json: Json }, what: string): Json {
  if (r.status >= 400) throw new GoogleError(`${what}: ${r.json?.error?.message ?? `Google answered ${r.status}`}`, r.status);
  return r.json;
}

/** All pages of a list call. */
async function listAll(path: string, query: Record<string, string | undefined>) {
  const items: Json[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  do {
    const page = ok(await api('GET', path, { ...query, pageToken }), 'Reading Google Calendar');
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
    nextSyncToken = page.nextSyncToken ?? nextSyncToken;
  } while (pageToken);
  return { items, nextSyncToken };
}

const eventsPath = (calendarId: string) => `/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

// ------------------------------------------------------------------------------------------------
// Connecting
// ------------------------------------------------------------------------------------------------

/** Opens Google's sign-in in the browser, then sets up the SMAC calendar and syncs. */
export async function connectGoogle(): Promise<void> {
  await call('google_sign_in');
  await setUp(loadGoogle());
  await syncGoogle({ imports: true });
}

/** Signs out. SMAC's own events stay on this device; the read-only Google calendars go away. */
export async function disconnectGoogle(): Promise<void> {
  const st = loadGoogle();
  await call('google_sign_out');
  for (const c of st.calendars) await store.replaceSource(importSource(c.id), []);
  localStorage.removeItem(KEY);
  window.dispatchEvent(new Event('smac:google'));
}

/** Finds (or makes) the SMAC calendar and lists the user's other calendars. */
async function setUp(st: GoogleState): Promise<GoogleState> {
  const { items } = await listAll('/calendar/v3/users/me/calendarList', {});
  const primary = items.find((c: Json) => c.primary);
  st.email = primary?.id ?? st.email;
  let smac = items.find((c: Json) => c.id === st.calendarId) ?? items.find((c: Json) => c.summary === 'SMAC' && c.accessRole === 'owner');
  if (!smac) {
    smac = ok(
      await api('POST', '/calendar/v3/calendars', undefined, {
        summary: 'SMAC',
        description: 'Events made in SMAC, the smart calendar.',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      'Making the SMAC calendar',
    );
  }
  if (st.calendarId !== smac.id) {
    st.calendarId = smac.id;
    st.syncToken = undefined;
    st.links = {};
  }
  st.calendars = items
    .filter((c: Json) => c.id !== smac.id)
    .map((c: Json, i: number): GoogleCalendarInfo => {
      const old = st.calendars.find((o) => o.id === c.id);
      const name = c.summaryOverride ?? c.summary ?? c.id;
      return old ? { ...old, name } : { id: c.id, name, color: IMPORT_COLORS[i % IMPORT_COLORS.length], on: !!c.primary, primary: !!c.primary };
    });
  saveGoogle(st);
  return st;
}

export function updateGoogleCalendar(id: string, patch: Partial<Pick<GoogleCalendarInfo, 'on' | 'color'>>) {
  const st = loadGoogle();
  st.calendars = st.calendars.map((c) => (c.id === id ? { ...c, ...patch } : c));
  delete st.importSig[id]; // fetch again with the new setting
  saveGoogle(st);
  void syncGoogle({ imports: true });
}

// ------------------------------------------------------------------------------------------------
// Syncing
// ------------------------------------------------------------------------------------------------

/** SMAC's own events: made here, or imported from a file. Not subscriptions or read-only Google calendars. */
const isOwn = (e: CalendarEvent) => !e.externalSource || e.externalSource === 'ics';

let running: Promise<void> | null = null;
let again: { imports: boolean } | null = null;

/** One sync at a time; a request during a sync runs once more right after it. */
export function syncGoogle(opts: { imports: boolean } = { imports: false }): Promise<void> {
  if (running) {
    again = { imports: (again?.imports ?? false) || opts.imports };
    return running;
  }
  running = run(opts).finally(() => {
    running = null;
    if (again) {
      const next = again;
      again = null;
      void syncGoogle(next);
    }
  });
  return running;
}

async function run({ imports }: { imports: boolean }) {
  const status = await googleStatus();
  if (!status.signedIn) return;
  let st = loadGoogle();
  try {
    if (!st.calendarId) st = await setUp(st);
    await pull(st);
    await push(st);
    if (imports) await pullImports(st);
    st.lastSync = new Date().toISOString();
    st.lastError = undefined;
  } catch (e) {
    st.lastError = e instanceof Error ? e.message : String(e);
    // The SMAC calendar was deleted in Google: make a new one next time.
    if (e instanceof GoogleError && (e.status === 404 || e.status === 410) && !st.syncToken) st.calendarId = undefined;
    throw e;
  } finally {
    saveGoogle(st);
  }
}

/** Changes in the SMAC calendar in Google (incremental after the first time). */
async function pull(st: GoogleState) {
  const path = eventsPath(st.calendarId!);
  let full = !st.syncToken;
  let res: { items: GEvent[]; nextSyncToken?: string };
  try {
    res = await listAll(path, full ? { maxResults: '2500' } : { syncToken: st.syncToken, showDeleted: 'true' });
  } catch (e) {
    if (!(e instanceof GoogleError && e.status === 410)) throw e;
    full = true; // the sync token expired: read everything again
    res = await listAll(path, { maxResults: '2500' });
  }

  const locals = new Map((await store.all()).map((e) => [e.id, e]));
  const byGid = new Map(Object.entries(st.links).map(([id, l]) => [l.gid, id]));
  const toSave: { draft: EventDraft & { id: string }; g: GEvent }[] = [];

  for (const g of res.items) {
    if ((g as Json).recurrence || (g as Json).recurringEventId) continue; // repeating events made in Google: not in the SMAC calendar
    const smacId = g.extendedProperties?.private?.smacId;
    const id = byGid.get(g.id) ?? (smacId && !st.links[smacId] ? smacId : undefined);
    const local = id ? locals.get(id) : undefined;
    const link = id ? st.links[id] : undefined;

    if (g.status === 'cancelled') {
      if (id) {
        if (local && isOwn(local)) await store.remove(id);
        delete st.links[id];
      }
      continue;
    }
    if (link && link.g === g.updated) continue; // our own change coming back
    // Changed here after Google's version: ours wins and goes up in push().
    if (local && link && local.updatedAt !== link.at && local.updatedAt > (g.updated ?? '')) continue;
    if (local && sameContent(local, g)) {
      st.links[local.id] = { gid: g.id, at: local.updatedAt, g: g.updated };
      continue;
    }
    const draft = fromGoogle(g);
    if (!draft) continue;
    toSave.push({
      draft: { ...draft, id: id ?? newId(), source: draft.source || local?.source || '', externalSource: undefined },
      g,
    });
  }

  if (toSave.length) {
    await store.putMany(toSave.map((t) => t.draft));
    const after = new Map((await store.all()).map((e) => [e.id, e]));
    for (const { draft, g } of toSave) {
      const saved = after.get(draft.id);
      if (saved) st.links[draft.id] = { gid: g.id, at: saved.updatedAt, g: g.updated };
    }
  }

  // A full read lists everything that exists: what is linked but missing was deleted in Google.
  if (full) {
    const present = new Set(res.items.map((g) => g.id));
    for (const [id, link] of Object.entries(st.links)) {
      if (present.has(link.gid)) continue;
      const local = locals.get(id);
      if (local && local.updatedAt === link.at) await store.remove(id);
      delete st.links[id]; // changed here meanwhile: push() sends it up again as new
    }
  }
  st.syncToken = res.nextSyncToken ?? st.syncToken;
}

/** SMAC's own events that are new, changed or deleted since the last sync. */
async function push(st: GoogleState) {
  const path = eventsPath(st.calendarId!);
  const own = (await store.all()).filter(isOwn);
  const ownIds = new Set(own.map((e) => e.id));

  for (const e of own) {
    const link = st.links[e.id];
    if (link && link.at === e.updatedAt) continue;
    const body = toGoogle(e);
    let r = link ? await api('PUT', `${path}/${encodeURIComponent(link.gid)}`, undefined, body) : null;
    if (!r || r.status === 404 || r.status === 410) r = await api('POST', path, undefined, body);
    const g: GEvent = ok(r, `Saving “${e.title}” to Google`);
    st.links[e.id] = { gid: g.id, at: e.updatedAt, g: g.updated };
  }

  for (const [id, link] of Object.entries(st.links)) {
    if (ownIds.has(id)) continue;
    const r = await api('DELETE', `${path}/${encodeURIComponent(link.gid)}`);
    if (r.status >= 400 && r.status !== 404 && r.status !== 410) ok(r, 'Deleting in Google');
    delete st.links[id];
  }
}

/** The user's other calendars that are switched on, read-only. Skipped when nothing changed. */
async function pullImports(st: GoogleState) {
  const timeMin = new Date(Date.now() - PAST_DAYS * DAY_MS).toISOString();
  const timeMax = new Date(Date.now() + FUTURE_DAYS * DAY_MS).toISOString();
  for (const c of st.calendars) {
    const source = importSource(c.id);
    if (!c.on) {
      if (st.importSig[c.id]) {
        await store.replaceSource(source, []);
        delete st.importSig[c.id];
      }
      continue;
    }
    const { items } = await listAll(eventsPath(c.id), { singleEvents: 'true', orderBy: 'startTime', timeMin, timeMax, maxResults: '2500' });
    const drafts = (items as GEvent[])
      .map((g) => fromGoogle(g, c.color))
      .filter((d): d is EventDraft => !!d)
      .map((d) => ({ ...d, color: c.color, externalSource: source }));
    const sig = signature(JSON.stringify(drafts));
    if (st.importSig[c.id] === sig) continue;
    await store.replaceSource(source, drafts);
    st.importSig[c.id] = sig;
  }
}

function signature(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

/** True when a SMAC event changed, appeared or disappeared since the last sync. */
async function hasLocalChanges(): Promise<boolean> {
  const st = loadGoogle();
  const own = (await store.all()).filter(isOwn);
  if (own.length !== Object.keys(st.links).length) return true;
  return own.some((e) => st.links[e.id]?.at !== e.updatedAt);
}

/**
 * Keeps Google in step while the calendar window is open: now, every five minutes, and a few seconds
 * after a change. Returns a function that stops it.
 */
export function startGoogleSync(onError: (message: string) => void): () => void {
  if (!isTauri) return () => undefined;
  let stopped = false;
  let soon: ReturnType<typeof setTimeout> | undefined;
  const full = () => void syncGoogle({ imports: true }).catch((e) => !stopped && onError(String(e?.message ?? e)));
  full();
  const timer = setInterval(full, GOOGLE_EVERY_MS);
  const off = onEventsChanged(() => {
    clearTimeout(soon);
    soon = setTimeout(async () => {
      if (stopped || !loadGoogle().calendarId || !(await hasLocalChanges())) return;
      void syncGoogle({ imports: false }).catch((e) => onError(String(e?.message ?? e)));
    }, 2500);
  });
  return () => {
    stopped = true;
    clearInterval(timer);
    clearTimeout(soon);
    off();
  };
}

/** For the "from …" line on an event. */
export function googleCalendarName(source: string): string | null {
  if (!source.startsWith('gcal:')) return null;
  const id = source.slice(5);
  return loadGoogle().calendars.find((c) => c.id === id)?.name ?? 'Google Calendar';
}
