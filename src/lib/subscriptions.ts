/**
 * Calendar subscriptions: the secret iCal link of a Google or Outlook calendar. SMAC downloads it
 * when the app starts and every 15 minutes, and replaces that calendar's events with what it finds,
 * so an event added, moved or deleted in Google Calendar shows up here by itself.
 *
 * One-way (Google -> SMAC) on purpose: it needs no Google account login, no cloud project and no
 * tokens, and the link can be revoked in Google at any time.
 */
import { recordCalendar } from './history';
import { accountCalendarName } from './accounts';
import { pruneHidden } from './editing';
import { fromIcs } from './ics';
import type { ColorKey } from './model';
import { COLOR_KEYS } from './model';
import { isTauri } from './platform';
import { store } from './store';

export interface Subscription {
  id: string;
  name: string;
  url: string;
  color: ColorKey;
  lastSync?: string;
  lastError?: string;
  count?: number;
}

const KEY = 'smac.subscriptions.v1';
export const SYNC_EVERY_MS = 15 * 60_000;

export function loadSubscriptions(): Subscription[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveSubscriptions(list: Subscription[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event('smac:subscriptions'));
}

/** webcal:// links (what Outlook and Apple hand out) are https underneath. */
export function normalizeUrl(raw: string): string | null {
  const u = raw.trim().replace(/^webcals?:\/\//i, 'https://');
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** A readable name from the link when the user gives none: "Google Calendar", "Outlook". */
export function guessName(url: string): string {
  if (/calendar\.google\.com/i.test(url)) return 'Google Calendar';
  if (/outlook\.(office365|live)\.com|office\.com/i.test(url)) return 'Outlook';
  if (/icloud\.com/i.test(url)) return 'iCloud';
  return new URL(url).hostname.replace(/^www\./, '');
}

/** A colour no other subscription uses yet (rose stays free for deadlines). */
function freeColor(list: Subscription[]): ColorKey {
  const used = new Set(list.map((s) => s.color));
  return COLOR_KEYS.find((c) => c !== 'rose' && c !== 'blue' && !used.has(c)) ?? 'slate';
}

async function download(url: string): Promise<string> {
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<string>('fetch_ics', { url });
  }
  // In a browser tab Google and Outlook block the request (CORS); this only helps for open feeds.
  const r = await fetch(url);
  if (!r.ok) throw new Error(`The calendar server answered ${r.status}.`);
  return r.text();
}

export async function addSubscription(rawUrl: string, name: string): Promise<Subscription> {
  const url = normalizeUrl(rawUrl);
  if (!url) throw new Error('Paste the full https:// (or webcal://) link of the calendar.');
  const list = loadSubscriptions();
  if (list.some((s) => s.url === url)) throw new Error('That calendar is already added.');
  const sub: Subscription = { id: crypto.randomUUID(), name: name.trim() || guessName(url), url, color: freeColor(list) };
  const count = await syncOne(sub); // fails here, before anything is saved, if the link is wrong
  saveSubscriptions([...loadSubscriptions(), { ...sub, lastSync: new Date().toISOString(), count }]);
  recordCalendar(sub.id, sub.name); // can be undone from Recent changes
  return sub;
}

export async function removeSubscription(id: string) {
  saveSubscriptions(loadSubscriptions().filter((s) => s.id !== id));
  await store.replaceSource(sourceOf(id), []);
}

export function updateSubscription(id: string, patch: Partial<Pick<Subscription, 'name' | 'color'>>) {
  saveSubscriptions(loadSubscriptions().map((s) => (s.id === id ? { ...s, ...patch } : s)));
}

export const sourceOf = (id: string) => `sub:${id}`;

/** Downloads one calendar and replaces its events. Throws on a bad link or a non-calendar answer. */
async function syncOne(sub: Subscription): Promise<number> {
  const text = await download(sub.url);
  // Colours follow the titles (autoColor), as for every other event: one calendar, not one colour per source.
  const drafts = fromIcs(text).map((d) => ({ ...d, externalSource: sourceOf(sub.id) }));
  await store.replaceSource(sourceOf(sub.id), drafts);
  await pruneHidden(sourceOf(sub.id), drafts);
  return drafts.length;
}

/** Syncs every subscription; one broken link does not stop the others. Returns the errors. */
export async function syncAll(): Promise<string[]> {
  const errors: string[] = [];
  for (const sub of loadSubscriptions()) {
    try {
      const count = await syncOne(sub);
      patch(sub.id, { lastSync: new Date().toISOString(), lastError: undefined, count });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      patch(sub.id, { lastError: msg });
      errors.push(`${sub.name}: ${msg}`);
    }
  }
  return errors;
}

function patch(id: string, p: Partial<Subscription>) {
  saveSubscriptions(loadSubscriptions().map((s) => (s.id === id ? { ...s, ...p } : s)));
}

/** Where an event came from, for people: "Google Calendar", "an .ics file". Null for SMAC's own. */
export function sourceLabel(source: string | undefined): string | null {
  if (!source) return null;
  if (source.startsWith('sub:')) return loadSubscriptions().find((s) => sourceOf(s.id) === source)?.name ?? 'a subscribed calendar';
  if (source.startsWith('acct:')) return accountCalendarName(source);
  if (source === 'ics') return 'an .ics file';
  return source;
}
