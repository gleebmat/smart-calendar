/**
 * Accounts: Google, Microsoft (Outlook) and Apple (iCloud).
 *
 * - Signed in with Google or Microsoft, SMAC keeps its own calendar as one file in the account's hidden
 *   app storage (see cloudCopy.ts). Sign in on another device and the same SMAC calendar is there.
 *   No "SMAC" calendar appears in the user's Google or Outlook calendars.
 * - The account's calendars (work, family, birthdays…) join the SMAC calendar, each switchable. Google
 *   events the user may edit are changed in Google when edited or deleted in SMAC; events of calendars
 *   the user may only read are changed in SMAC only (see editing.ts).
 * - SMAC currently offers sign-in for Google only; Outlook and iCloud come in by link. The Microsoft and
 *   Apple code stays for later.
 * - Apple has no sign-in for other apps; SMAC uses the Apple ID with an app-specific password (CalDAV)
 *   and shows the iCloud calendars, read-only.
 *
 * Tokens and the Apple password stay in the app's native side (src-tauri/src/accounts.rs); this file
 * asks it for single API calls.
 */
import type { CopyBackend, CopyState } from './cloudCopy';
import { changedSince, parseCopy, syncCopy } from './cloudCopy';
import { DAY_MS } from './dates';
// editing.ts imports this module too; pruneHidden is only called at run time, so the cycle is harmless.
import { pruneHidden } from './editing';
import { fromGoogle, toGoogle } from './gcalMap';
import type { GEvent } from './gcalMap';
import { fromIcs } from './ics';
import type { CalendarEvent, ColorKey, EventDraft } from './model';
import { autoColor } from './model';
import { isTauri } from './platform';
import { onEventsChanged, store } from './store';

export type Provider = 'google' | 'microsoft' | 'apple';
/** Accounts that can keep SMAC's own calendar. */
export type CopyProvider = 'google' | 'microsoft';

export const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', microsoft: 'Microsoft', apple: 'Apple iCloud' };

export interface RemoteCalendar {
  id: string;
  name: string;
  color: ColorKey;
  /** Shown in SMAC. */
  on: boolean;
  primary?: boolean;
  /** Events shown last time. */
  count?: number;
  /** Google: the user may change events in it (owner or writer), so SMAC writes edits back. */
  writable?: boolean;
  /** Apple: the calendar's address. */
  url?: string;
}

export interface Account {
  email?: string;
  calendars: RemoteCalendar[];
  /** Calendar id -> signature of what was shown, to skip rewriting unchanged calendars. */
  sig: Record<string, string>;
  lastSync?: string;
  lastError?: string;
  /** Apple: where the calendars are (found once). */
  home?: string;
}

export interface AccountsState {
  accounts: Partial<Record<Provider, Account>>;
  /** Which account keeps SMAC's own calendar. */
  holder?: CopyProvider;
  copy: CopyState;
}

export interface AccountStatus {
  /** False in the browser preview: accounts need the app. */
  available: boolean;
  /** The sign-in is set up in this build (or given in the app). Apple needs nothing. */
  configured: boolean;
  builtIn: boolean;
  signedIn: boolean;
}

const KEY = 'smac.accounts.v1';
export const COPY_EVERY_MS = 2 * 60_000;
export const CALENDARS_EVERY_MS = 5 * 60_000;
const PAST_DAYS = 60;
const FUTURE_DAYS = 400;
const COPY_FILE = 'smac-calendar.json';
const CALENDAR_COLORS: ColorKey[] = ['green', 'violet', 'amber', 'slate', 'blue'];

export const accountSource = (p: Provider, calendarId: string) => `acct:${p}:${calendarId}`;

export function loadAccounts(): AccountsState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { accounts: {}, copy: { base: {} }, ...s };
  } catch {
    return { accounts: {}, copy: { base: {} } };
  }
}

function saveAccounts(s: AccountsState) {
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event('smac:accounts'));
}

function patchAccounts(f: (s: AccountsState) => void) {
  const s = loadAccounts();
  f(s);
  saveAccounts(s);
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function accountStatus(p: Provider): Promise<AccountStatus> {
  if (!isTauri) return { available: false, configured: false, builtIn: false, signedIn: false };
  if (p === 'apple') {
    const s = await call<{ signedIn: boolean }>('apple_status');
    return { available: true, configured: true, builtIn: true, signedIn: s.signedIn };
  }
  const s = await call<Omit<AccountStatus, 'available'>>('account_status', { provider: p });
  return { available: true, ...s };
}

/** For builds without a built-in sign-in: the publisher's (or the user's own) OAuth client. */
export async function setAccountClient(p: CopyProvider, clientId: string, clientSecret: string) {
  await call('account_set_client', { provider: p, clientId, clientSecret });
}

// ------------------------------------------------------------------------------------------------
// API calls
// ------------------------------------------------------------------------------------------------

export class AccountError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

interface Answer {
  status: number;
  body: string;
  etag: string | null;
}

async function api(
  p: CopyProvider,
  method: string,
  url: string,
  opts: { query?: Record<string, string | undefined>; body?: string; headers?: Record<string, string> } = {},
): Promise<Answer & { json: Json }> {
  const query = opts.query && Object.entries(opts.query).filter((kv): kv is [string, string] => kv[1] !== undefined);
  const headers = opts.headers && Object.entries(opts.headers);
  const r = await call<Answer>('account_api', { provider: p, method, url, query, body: opts.body, headers });
  let json: Json = null;
  try {
    json = r.body ? JSON.parse(r.body) : null;
  } catch {
    json = null;
  }
  return { ...r, json };
}

function ok<T extends { status: number; json: Json }>(r: T, what: string, who: string): T {
  if (r.status >= 400) throw new AccountError(`${what}: ${r.json?.error?.message ?? `${who} answered ${r.status}`}`, r.status);
  return r;
}

// ------------------------------------------------------------------------------------------------
// Google: SMAC's copy in Drive's hidden app data folder; calendars read-only
// ------------------------------------------------------------------------------------------------

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const GCAL = 'https://www.googleapis.com/calendar/v3';

const googleCopy: CopyBackend = {
  async peek() {
    const r = ok(
      await api('google', 'GET', DRIVE, {
        query: { spaces: 'appDataFolder', q: `name='${COPY_FILE}' and trashed=false`, fields: 'files(id,version)', orderBy: 'createdTime' },
      }),
      'Reading your SMAC calendar',
      'Google',
    );
    const f = r.json?.files?.[0];
    return f ? { fileId: f.id as string, tag: String(f.version) } : null;
  },
  async read() {
    const head = await googleCopy.peek();
    if (!head) return { doc: null, fileId: null, tag: null };
    const r = ok(await api('google', 'GET', `${DRIVE}/${head.fileId}`, { query: { alt: 'media' } }), 'Reading your SMAC calendar', 'Google');
    return { doc: parseCopy(r.body), fileId: head.fileId, tag: head.tag };
  },
  async write(doc, fileId, ifTag) {
    let id = fileId;
    if (id) {
      // Drive cannot write on a condition; check the version right before instead.
      const head = await googleCopy.peek();
      if (ifTag && head && head.fileId === id && head.tag !== ifTag) return null;
    } else {
      const made = ok(
        await api('google', 'POST', DRIVE, {
          query: { fields: 'id' },
          body: JSON.stringify({ name: COPY_FILE, parents: ['appDataFolder'], mimeType: 'application/json' }),
          headers: { 'Content-Type': 'application/json' },
        }),
        'Saving your SMAC calendar',
        'Google',
      );
      id = made.json.id as string;
    }
    const r = ok(
      await api('google', 'PATCH', `${DRIVE_UPLOAD}/${id}`, {
        query: { uploadType: 'media', fields: 'id,version' },
        body: JSON.stringify(doc),
        headers: { 'Content-Type': 'application/json' },
      }),
      'Saving your SMAC calendar',
      'Google',
    );
    return { fileId: id!, tag: String(r.json.version) };
  },
};

async function googleList(path: string, query: Record<string, string | undefined>): Promise<Json[]> {
  const items: Json[] = [];
  let pageToken: string | undefined;
  do {
    const r = ok(await api('google', 'GET', `${GCAL}${path}`, { query: { ...query, pageToken } }), 'Reading Google Calendar', 'Google');
    items.push(...(r.json.items ?? []));
    pageToken = r.json.nextPageToken;
  } while (pageToken);
  return items;
}

async function googleCalendars(old: RemoteCalendar[]): Promise<{ email?: string; calendars: RemoteCalendar[] }> {
  const items = await googleList('/users/me/calendarList', {});
  // Calendars an older SMAC made for itself are not the user's: leave them out.
  const theirs = items.filter((c: Json) => !(c.summary === 'SMAC' && c.description?.startsWith('Events made in SMAC')));
  return {
    email: items.find((c: Json) => c.primary)?.id,
    calendars: theirs.map((c: Json, i: number) => ({
      ...merge(old, { id: c.id, name: c.summaryOverride ?? (c.primary ? 'Main calendar' : (c.summary ?? c.id)), primary: !!c.primary }, i),
      writable: c.accessRole === 'owner' || c.accessRole === 'writer',
    })),
  };
}

/** True when SMAC writes edits of this Google event back to Google (the user may change that calendar). */
export function googleWritable(e: Pick<CalendarEvent, 'externalSource' | 'externalId'>): boolean {
  const m = /^acct:google:(.*)$/.exec(e.externalSource ?? '');
  if (!m || !e.externalId) return false;
  return !!loadAccounts().accounts.google?.calendars.find((c) => c.id === m[1])?.writable;
}

const googleEventUrl = (e: Pick<CalendarEvent, 'externalSource' | 'externalId'>) =>
  `${GCAL}/calendars/${encodeURIComponent((e.externalSource ?? '').slice('acct:google:'.length))}/events/${encodeURIComponent(e.externalId ?? '')}`;

function googleWriteError(r: { status: number; json: Json }): never {
  if (r.status === 401 || r.status === 403)
    throw new AccountError('SMAC may not change events in Google yet. Open Calendars and sign in with Google again.', r.status);
  if (r.status === 404 || r.status === 410) throw new AccountError('This event no longer exists in Google Calendar.', r.status);
  throw new AccountError(`Google Calendar: ${r.json?.error?.message ?? `answered ${r.status}`}`, r.status);
}

/**
 * Changes a Google event in Google Calendar, then here. Only the fields SMAC shows are sent, plus
 * SMAC's kind and colour as private properties (invisible in Google).
 */
export async function saveGoogleEvent(existing: CalendarEvent, draft: EventDraft): Promise<CalendarEvent> {
  const full = toGoogle({ ...existing, ...draft, id: existing.id } as CalendarEvent);
  // Switching between all-day and timed: the other field has to be cleared explicitly in a PATCH.
  const time = (t: { date?: string; dateTime?: string } | undefined) => (draft.allDay ? { date: t?.date, dateTime: null } : { dateTime: t?.dateTime, date: null });
  const body = {
    summary: full.summary,
    location: full.location,
    description: full.description,
    start: time(full.start),
    end: time(full.end),
    extendedProperties: { private: { smacKind: draft.kind, smacColor: draft.color } },
  };
  const r = await api('google', 'PATCH', googleEventUrl(existing), {
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
  // Gone in Google (deleted there since the last refresh): drop it here too, and say so.
  const gone = r.status === 404 || r.status === 410 || (r.status < 300 && (r.json as GEvent)?.status === 'cancelled');
  if (gone) {
    await store.remove(existing.id);
    throw new AccountError('This event was deleted in Google Calendar, so SMAC removed it too.', 410);
  }
  if (r.status >= 300) googleWriteError(r);
  const back = fromGoogle(r.json as GEvent);
  const next = back ?? draft;
  return store.save({ ...next, id: existing.id, externalSource: existing.externalSource, externalId: existing.externalId });
}

/** Deletes a Google event in Google Calendar, then here. */
export async function deleteGoogleEvent(existing: CalendarEvent): Promise<void> {
  const r = await api('google', 'DELETE', googleEventUrl(existing));
  if (r.status >= 300 && r.status !== 404 && r.status !== 410) googleWriteError(r);
  await store.remove(existing.id);
}

async function googleEvents(c: RemoteCalendar, timeMin: Date, timeMax: Date): Promise<EventDraft[]> {
  const items = await googleList(`/calendars/${encodeURIComponent(c.id)}/events`, {
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: timeMin.toISOString(),
    timeMax: timeMax.toISOString(),
    maxResults: '2500',
  });
  return (items as GEvent[]).map((g) => fromGoogle(g)).filter((d): d is EventDraft => !!d);
}

// ------------------------------------------------------------------------------------------------
// Microsoft: SMAC's copy in OneDrive's app folder (Apps/SMAC); Outlook calendars read-only
// ------------------------------------------------------------------------------------------------

const GRAPH = 'https://graph.microsoft.com/v1.0/me';
const ONEDRIVE_FILE = `${GRAPH}/drive/special/approot:/${COPY_FILE}`;

const microsoftCopy: CopyBackend = {
  async peek() {
    const r = await api('microsoft', 'GET', ONEDRIVE_FILE, { query: { $select: 'id,eTag' } });
    if (r.status === 404) return null;
    ok(r, 'Reading your SMAC calendar', 'Microsoft');
    return { fileId: r.json.id as string, tag: r.json.eTag as string };
  },
  async read() {
    const head = await microsoftCopy.peek();
    if (!head) return { doc: null, fileId: null, tag: null };
    const r = ok(await api('microsoft', 'GET', `${ONEDRIVE_FILE}:/content`), 'Reading your SMAC calendar', 'Microsoft');
    return { doc: parseCopy(r.body), fileId: head.fileId, tag: head.tag };
  },
  async write(doc, _fileId, ifTag) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (ifTag) headers['If-Match'] = ifTag;
    const r = await api('microsoft', 'PUT', `${ONEDRIVE_FILE}:/content`, { body: JSON.stringify(doc), headers });
    if (r.status === 412) return null; // written by another device meanwhile
    ok(r, 'Saving your SMAC calendar', 'Microsoft');
    return { fileId: r.json.id as string, tag: r.json.eTag as string };
  },
};

async function microsoftList(url: string, query?: Record<string, string>, headers?: Record<string, string>): Promise<Json[]> {
  const items: Json[] = [];
  let next: string | undefined = url;
  let q: Record<string, string> | undefined = query;
  while (next) {
    const r: Answer & { json: Json } = ok(await api('microsoft', 'GET', next, { query: q, headers }), 'Reading Outlook', 'Microsoft');
    items.push(...(r.json.value ?? []));
    next = r.json['@odata.nextLink'];
    q = undefined; // the next link carries the query
  }
  return items;
}

async function microsoftCalendars(old: RemoteCalendar[]): Promise<{ email?: string; calendars: RemoteCalendar[] }> {
  const me = ok(await api('microsoft', 'GET', GRAPH, { query: { $select: 'mail,userPrincipalName' } }), 'Reading your account', 'Microsoft').json;
  const items = await microsoftList(`${GRAPH}/calendars`, { $select: 'id,name,isDefaultCalendar' });
  return {
    email: me?.mail ?? me?.userPrincipalName,
    calendars: items.map((c: Json, i: number) => merge(old, { id: c.id, name: c.name, primary: !!c.isDefaultCalendar }, i)),
  };
}

/** An Outlook event (times asked for in UTC) as a SMAC draft. Exported for tests. */
export function fromOutlook(e: Json, color?: ColorKey): EventDraft | null {
  if (e.isCancelled || !e.start?.dateTime || !e.end?.dateTime) return null;
  const title = (e.subject ?? '').trim() || '(no title)';
  let start: Date;
  let end: Date;
  if (e.isAllDay) {
    const day = (s: string) => {
      const [y, m, d] = s.slice(0, 10).split('-').map(Number);
      return new Date(y, m - 1, d);
    };
    start = day(e.start.dateTime);
    end = new Date(day(e.end.dateTime).getTime() - DAY_MS); // Outlook's all-day end is the next day
    if (end < start) end = start;
  } else {
    const utc = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
    start = utc(e.start.dateTime);
    end = utc(e.end.dateTime);
  }
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return {
    title,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: !!e.isAllDay,
    kind: 'event',
    location: e.location?.displayName ?? '',
    description: (e.bodyPreview ?? '').trim(),
    color: color ?? autoColor(title, 'event'),
    source: '',
    externalId: e.id,
  };
}

async function microsoftEvents(c: RemoteCalendar, timeMin: Date, timeMax: Date): Promise<EventDraft[]> {
  const items = await microsoftList(
    `${GRAPH}/calendars/${encodeURIComponent(c.id)}/calendarView`,
    {
      startDateTime: timeMin.toISOString(),
      endDateTime: timeMax.toISOString(),
      $top: '500',
      $select: 'id,subject,start,end,isAllDay,location,bodyPreview,isCancelled',
    },
    { Prefer: 'outlook.timezone="UTC"' },
  );
  return items.map((e) => fromOutlook(e)).filter((d): d is EventDraft => !!d);
}

// ------------------------------------------------------------------------------------------------
// Apple: iCloud calendars over CalDAV, read-only
// ------------------------------------------------------------------------------------------------

async function caldav(method: 'PROPFIND' | 'REPORT', url: string, depth: '0' | '1', body: string): Promise<Document> {
  const r = await call<Answer>('apple_caldav', { method, url, depth, body });
  if (r.status === 401 || r.status === 403) throw new AccountError('Apple no longer accepts the app-specific password. Connect iCloud again.', r.status);
  if (r.status >= 400) throw new AccountError(`iCloud answered ${r.status}`, r.status);
  return new DOMParser().parseFromString(r.body, 'application/xml');
}

const all = (n: Document | Element, name: string) => Array.from(n.getElementsByTagNameNS('*', name));
const first = (n: Document | Element, name: string) => all(n, name)[0];
const absolute = (href: string, base: string) => new URL(href, base).toString();

/** Exported for tests: the calendars in a CalDAV home listing. */
export function parseCalendarHome(doc: Document, home: string): { url: string; name: string }[] {
  const out: { url: string; name: string }[] = [];
  for (const resp of all(doc, 'response')) {
    const type = first(resp, 'resourcetype');
    if (!type || !first(type, 'calendar')) continue;
    const comps = all(resp, 'comp').map((c) => c.getAttribute('name'));
    if (comps.length && !comps.includes('VEVENT')) continue; // reminders lists
    const href = first(resp, 'href')?.textContent?.trim();
    if (!href) continue;
    out.push({ url: absolute(href, home), name: first(resp, 'displayname')?.textContent?.trim() || 'iCloud' });
  }
  return out;
}

async function appleHome(acc: Account): Promise<string> {
  if (acc.home) return acc.home;
  const start = 'https://caldav.icloud.com/';
  const p1 = await caldav('PROPFIND', '', '0', '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>');
  const principal = first(first(p1, 'current-user-principal') ?? p1, 'href')?.textContent?.trim();
  if (!principal) throw new Error('iCloud did not say where your calendars are.');
  const p2 = await caldav(
    'PROPFIND',
    absolute(principal, start),
    '0',
    '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-home-set/></d:prop></d:propfind>',
  );
  const home = first(first(p2, 'calendar-home-set') ?? p2, 'href')?.textContent?.trim();
  if (!home) throw new Error('iCloud did not say where your calendars are.');
  return absolute(home, start);
}

async function appleCalendars(acc: Account): Promise<{ home: string; calendars: RemoteCalendar[] }> {
  const home = await appleHome(acc);
  const doc = await caldav(
    'PROPFIND',
    home,
    '1',
    '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:displayname/><d:resourcetype/><c:supported-calendar-component-set/></d:prop></d:propfind>',
  );
  return { home, calendars: parseCalendarHome(doc, home).map((c, i) => ({ ...merge(acc.calendars, { id: c.url, name: c.name, primary: i === 0 }, i), url: c.url })) };
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

async function appleEvents(c: RemoteCalendar, timeMin: Date, timeMax: Date): Promise<EventDraft[]> {
  const doc = await caldav(
    'REPORT',
    c.url ?? c.id,
    '1',
    `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${stamp(timeMin)}" end="${stamp(timeMax)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`,
  );
  const out: EventDraft[] = [];
  for (const data of all(doc, 'calendar-data')) {
    try {
      out.push(...fromIcs(data.textContent ?? ''));
    } catch {
      // one unreadable event does not hide the calendar
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------
// Connecting
// ------------------------------------------------------------------------------------------------

/** Keeps the user's choices (on/off, colour) for calendars SMAC knew already. */
function merge(old: RemoteCalendar[], c: { id: string; name: string; primary: boolean }, i: number): RemoteCalendar {
  const known = old.find((o) => o.id === c.id);
  return known ? { ...known, name: c.name, primary: c.primary } : { ...c, color: CALENDAR_COLORS[i % CALENDAR_COLORS.length], on: c.primary };
}

async function discover(p: Provider, acc: Account): Promise<Account> {
  if (p === 'google') return { ...acc, ...(await googleCalendars(acc.calendars)) };
  if (p === 'microsoft') return { ...acc, ...(await microsoftCalendars(acc.calendars)) };
  return { ...acc, ...(await appleCalendars(acc)) };
}

/**
 * Signs in (Google, Microsoft: in the browser; Apple: with the Apple ID and an app-specific password),
 * lists the account's calendars, and makes the account keep SMAC's calendar if none does yet.
 */
export async function connect(p: Provider, apple?: { email: string; password: string }): Promise<void> {
  if (p === 'apple') await call('apple_sign_in', { email: apple?.email ?? '', password: apple?.password ?? '' });
  else await call('account_sign_in', { provider: p });
  const s = loadAccounts();
  // Signing in again (after a problem) keeps the calendars' on/off and colours where they match.
  const before = s.accounts[p]?.calendars ?? [];
  const acc = await discover(p, { calendars: before, sig: {}, email: p === 'apple' ? apple?.email.trim() : undefined });
  for (const c of before) if (!acc.calendars.some((d) => d.id === c.id)) await store.replaceSource(accountSource(p, c.id), []);
  s.accounts[p] = acc;
  if (p !== 'apple' && !s.holder) {
    s.holder = p;
    s.copy = { base: {} };
  }
  saveAccounts(s);
  await syncAccounts({ calendars: true });
}

/** Signs out. SMAC's own events stay on this device; the account's calendars leave SMAC. */
export async function disconnect(p: Provider): Promise<void> {
  if (p === 'apple') await call('apple_sign_out');
  else await call('account_sign_out', { provider: p });
  const s = loadAccounts();
  for (const c of s.accounts[p]?.calendars ?? []) await store.replaceSource(accountSource(p, c.id), []);
  delete s.accounts[p];
  if (s.holder === p) {
    s.holder = (['google', 'microsoft'] as CopyProvider[]).find((q) => q !== p && s.accounts[q]);
    s.copy = { base: {} };
  }
  saveAccounts(s);
  if (s.holder) void syncAccounts({ calendars: false });
}

/** Moves SMAC's calendar to another signed-in account (this device's events go there on the next sync). */
export function setHolder(p: CopyProvider) {
  patchAccounts((s) => {
    if (s.holder === p || !s.accounts[p]) return;
    s.holder = p;
    s.copy = { base: {} };
  });
  void syncAccounts({ calendars: false });
}

export function updateRemoteCalendar(p: Provider, id: string, patch: Partial<Pick<RemoteCalendar, 'on' | 'color'>>) {
  patchAccounts((s) => {
    const acc = s.accounts[p];
    if (!acc) return;
    acc.calendars = acc.calendars.map((c) => (c.id === id ? { ...c, ...patch } : c));
    // Switched on: fetch it. Switched off: the next sync takes its events out (it isn't marked "off" yet).
    if (patch.on) delete acc.sig[id];
  });
  void syncAccounts({ calendars: true });
}

// ------------------------------------------------------------------------------------------------
// Syncing
// ------------------------------------------------------------------------------------------------

/** SMAC's own events: made here or imported from a file. Not subscriptions or account calendars. */
export const isOwn = (e: CalendarEvent) => !e.externalSource || e.externalSource === 'ics';

const device = {
  own: async () => (await store.all()).filter(isOwn),
  apply: (put: CalendarEvent[], remove: string[]) => store.applyRemote(put, remove),
};

const copyBackend = (p: CopyProvider) => (p === 'google' ? googleCopy : microsoftCopy);

let current: Promise<string[]> | null = null;
let queued: { calendars: boolean; promise: Promise<string[]> } | null = null;

/**
 * One sync at a time. A request during a sync is answered by one more sync right after it (requests
 * meanwhile share it), so what the caller changed before asking is always in the run it waits for.
 * Returns the errors.
 */
export function syncAccounts(opts: { calendars: boolean }): Promise<string[]> {
  if (!isTauri) return Promise.resolve([]);
  if (!current) return start(opts);
  if (queued) {
    queued.calendars ||= opts.calendars;
    return queued.promise;
  }
  const q = { calendars: opts.calendars, promise: Promise.resolve<string[]>([]) };
  q.promise = current
    .catch(() => [])
    .then(() => {
      queued = null;
      return start({ calendars: q.calendars });
    });
  queued = q;
  return q.promise;
}

function start(opts: { calendars: boolean }): Promise<string[]> {
  const p: Promise<string[]> = run(opts).finally(() => {
    if (current === p) current = null;
  });
  current = p;
  return p;
}

async function run({ calendars }: { calendars: boolean }): Promise<string[]> {
  const errors: string[] = [];
  const s = loadAccounts();

  if (s.holder && s.accounts[s.holder]) {
    try {
      s.copy = await syncCopy(copyBackend(s.holder), device, s.copy);
    } catch (e) {
      s.copy = { ...s.copy, lastError: message(e) };
      errors.push(`${PROVIDER_NAMES[s.holder]}: ${message(e)}`);
    }
  }

  if (calendars) {
    const timeMin = new Date(Date.now() - PAST_DAYS * DAY_MS);
    const timeMax = new Date(Date.now() + FUTURE_DAYS * DAY_MS);
    for (const p of Object.keys(s.accounts) as Provider[]) {
      const acc = s.accounts[p]!;
      try {
        Object.assign(acc, await discover(p, acc));
        for (const c of acc.calendars) {
          const source = accountSource(p, c.id);
          if (!c.on) {
            // "off" marks a calendar whose events are already out of SMAC.
            if (acc.sig[c.id] !== OFF) {
              await store.replaceSource(source, []);
              acc.sig[c.id] = OFF;
            }
            continue;
          }
          const drafts = (p === 'google' ? await googleEvents(c, timeMin, timeMax) : p === 'microsoft' ? await microsoftEvents(c, timeMin, timeMax) : await appleEvents(c, timeMin, timeMax)).map(
            (d) => ({ ...d, externalSource: source }),
          );
          c.count = drafts.length;
          const sig = signature(JSON.stringify(drafts));
          if (acc.sig[c.id] === sig) continue;
          await store.replaceSource(source, drafts);
          await pruneHidden(source, drafts);
          acc.sig[c.id] = sig;
        }
        // Calendars that were removed in the account leave SMAC too.
        for (const id of Object.keys(acc.sig)) {
          if (acc.calendars.some((c) => c.id === id)) continue;
          await store.replaceSource(accountSource(p, id), []);
          delete acc.sig[id];
        }
        acc.lastSync = new Date().toISOString();
        acc.lastError = undefined;
      } catch (e) {
        acc.lastError = message(e);
        errors.push(`${PROVIDER_NAMES[p]}: ${message(e)}`);
      }
    }
  }

  // Keep what changed meanwhile in the settings (a switch flipped during the sync), and our results.
  const now = loadAccounts();
  for (const p of Object.keys(s.accounts) as Provider[]) {
    const mine = s.accounts[p]!;
    const theirs = now.accounts[p];
    if (!theirs) continue; // signed out meanwhile
    mine.calendars = mine.calendars.map((c) => {
      const t = theirs.calendars.find((x) => x.id === c.id);
      return t ? { ...c, on: t.on, color: t.color } : c;
    });
    now.accounts[p] = mine;
  }
  if (now.holder === s.holder) now.copy = s.copy;
  saveAccounts(now);
  return errors;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const OFF = 'off';

function signature(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

/**
 * Keeps accounts in step while SMAC is open: at start, when SMAC comes back to the front, every two
 * minutes (SMAC's calendar) and five minutes (the account calendars), and a few seconds after a change.
 * Returns a function that stops it.
 */
export function startAccountSync(onError: (message: string) => void): () => void {
  if (!isTauri) return () => undefined;
  let stopped = false;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let lastCalendars = 0;
  const go = (calendars: boolean) => {
    if (stopped || !Object.keys(loadAccounts().accounts).length) return;
    if (calendars) lastCalendars = Date.now();
    void syncAccounts({ calendars }).then((errs) => !stopped && errs[0] && onError(errs[0]));
  };
  go(true);
  const copyTimer = setInterval(() => go(false), COPY_EVERY_MS);
  const calTimer = setInterval(() => go(true), CALENDARS_EVERY_MS);
  const onFront = () => {
    if (document.visibilityState !== 'visible') return;
    go(Date.now() - lastCalendars > 60_000);
  };
  document.addEventListener('visibilitychange', onFront);
  window.addEventListener('focus', onFront);
  const off = onEventsChanged(() => {
    clearTimeout(soon);
    soon = setTimeout(async () => {
      const s = loadAccounts();
      if (stopped || !s.holder) return;
      if (!changedSince(await device.own(), s.copy.base)) return;
      go(false);
    }, 2500);
  });
  return () => {
    stopped = true;
    clearInterval(copyTimer);
    clearInterval(calTimer);
    clearTimeout(soon);
    document.removeEventListener('visibilitychange', onFront);
    window.removeEventListener('focus', onFront);
    off();
  };
}

/** For the "from …" line on an event: the account calendar's name. */
export function accountCalendarName(source: string): string | null {
  const m = /^acct:(google|microsoft|apple):(.*)$/.exec(source);
  if (!m) return null;
  const p = m[1] as Provider;
  const app = p === 'google' ? 'Google Calendar' : p === 'microsoft' ? 'Outlook' : 'iCloud';
  const cal = loadAccounts().accounts[p]?.calendars.find((c) => c.id === m[2]);
  return cal && !cal.primary ? `${app} · ${cal.name}` : app;
}
