/**
 * Every event in SMAC can be edited and deleted. Where the change goes depends on where it came from:
 *
 * - own       made in SMAC (or imported from a file): changed here, synced to the user's other devices.
 * - google    from a Google calendar the user may change: changed in Google Calendar, then here.
 * - local     from a link (Outlook, iCloud, any .ics address) or a calendar the user may only read:
 *             the source can't be changed, so SMAC keeps the edit as its own event that stands in for
 *             the original ("replaces" it). A deletion is such an event marked hidden. Being SMAC's own
 *             events, both travel to the user's other devices with the rest of the SMAC calendar.
 */
import { AccountError, deleteGoogleEvent, googleWritable, saveGoogleEvent } from './accounts';
import type { CalendarEvent, EventDraft } from './model';
import { store } from './store';

export type EditMode = 'own' | 'google' | 'local';

/** The key an event from elsewhere is known by across refreshes: its source and its id there. */
export const externalKey = (e: Pick<CalendarEvent, 'externalSource' | 'externalId'>): string | null =>
  e.externalSource && e.externalSource !== 'ics' && e.externalId ? `${e.externalSource}|${e.externalId}` : null;

export function editMode(e: CalendarEvent | undefined): EditMode {
  if (!e || !externalKey(e)) return 'own';
  return googleWritable(e) ? 'google' : 'local';
}

/** What the calendar shows: SMAC's stand-ins instead of the events they replace, and no deleted ones. */
export function visible(events: CalendarEvent[]): CalendarEvent[] {
  const replaced = new Set<string>();
  for (const e of events) if (e.replaces) replaced.add(e.replaces);
  if (!replaced.size) return events;
  return events.filter((e) => {
    if (e.hidden) return false;
    const k = externalKey(e);
    return !(k && replaced.has(k));
  });
}

/** Saves an edit of `existing` (from anywhere). Own events go through the caller's usual path instead. */
export async function saveEdit(existing: CalendarEvent, draft: EventDraft): Promise<CalendarEvent> {
  const mode = editMode(existing);
  if (mode === 'google') {
    try {
      return await saveGoogleEvent(existing, draft);
    } catch (err) {
      if (!lockedInGoogle(err)) throw err;
    }
  }
  if (mode !== 'own') {
    // A stand-in of SMAC's own: no id from the source, no source, and the key of what it replaces.
    return store.save({ ...draft, id: undefined, externalId: undefined, externalSource: undefined, seriesId: undefined, repeatLabel: undefined, replaces: externalKey(existing)! });
  }
  return store.save(draft);
}

/** Deletes an event from anywhere (one occurrence; series are handled by the caller). */
export async function deleteEdit(existing: CalendarEvent): Promise<void> {
  const mode = editMode(existing);
  if (mode === 'google') {
    try {
      return await deleteGoogleEvent(existing);
    } catch (err) {
      if (!lockedInGoogle(err)) throw err;
    }
  }
  if (mode !== 'own') {
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = existing;
    await store.save({ ...rest, externalId: undefined, externalSource: undefined, seriesId: undefined, repeatLabel: undefined, replaces: externalKey(existing)!, hidden: true });
    return;
  }
  // A stand-in deleted: keep hiding the original, now as a deletion.
  if (existing.replaces) {
    await store.save({ ...existing, hidden: true });
    return;
  }
  await store.remove(existing.id);
}

/**
 * Google refuses changes to some of its events though the calendar is writable: birthdays (they belong
 * to the contact) and events Gmail made. Those are edited the way link events are, as SMAC stand-ins.
 */
export function lockedInGoogle(err: unknown): boolean {
  return err instanceof AccountError && err.status === 400 && /event type|birthday|fromGmail/i.test(err.message);
}

/**
 * After `source` was refreshed with `drafts`: forgets deletions of events the source no longer has
 * (gone there too, or out of its time range), so they don't pile up. An empty refresh proves nothing
 * (a calendar just published can come back empty for a while) and changes nothing.
 */
export async function pruneHidden(source: string, drafts: Pick<EventDraft, 'externalId'>[]): Promise<void> {
  if (!drafts.length) return;
  const present = new Set(drafts.map((d) => `${source}|${d.externalId}`));
  const stale = (await store.all()).filter((e) => e.hidden && e.replaces?.startsWith(`${source}|`) && !present.has(e.replaces));
  for (const e of stale) await store.remove(e.id);
}

/** Which occurrences a quick delete takes: the one, it and the later ones, or the whole series. */
export type DeleteScope = 'one' | 'following' | 'all';

/** Whether `e` is part of a series SMAC made (only those can be deleted as a whole from here). */
export const ownSeries = (e: CalendarEvent): boolean => !!e.seriesId && editMode(e) === 'own';

/**
 * Deletes `ev` (and, for SMAC's own series, the following or all occurrences). Returns how many
 * events went and, where SMAC can put them back exactly (its own events), an undo.
 */
export async function quickDelete(ev: CalendarEvent, scope: DeleteScope): Promise<{ count: number; undo: (() => Promise<void>) | null }> {
  if (scope !== 'one' && ownSeries(ev)) {
    const gone = (await store.all()).filter((e) => e.seriesId === ev.seriesId && (scope === 'all' || e.start >= ev.start));
    const count = await store.removeSeries(ev.seriesId!, scope === 'all' ? undefined : ev.start);
    return { count, undo: async () => void (await store.putMany(gone)) };
  }
  const own = editMode(ev) === 'own' && !ev.replaces;
  await deleteEdit(ev);
  return { count: 1, undo: own ? async () => void (await store.putMany([ev])) : null };
}
