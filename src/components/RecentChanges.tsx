/**
 * "Recent changes": the last things the user did to the calendar, newest first, each with Undo.
 * Also finds the extra copies of identical events (an .ics file imported twice) and removes them in one go,
 * which is itself a change that can be undone.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { isOwn } from '../lib/accounts';
import { focusFirst } from '../lib/arrowNav';
import { visible } from '../lib/editing';
import { useEscape } from '../lib/escape';
import type { Change } from '../lib/history';
import { duplicates, labelNext, loadHistory, onHistory } from '../lib/history';
import type { CalendarEvent } from '../lib/model';
import { store } from '../lib/store';
import { removeSubscription, sourceLabel } from '../lib/subscriptions';
import { Icon } from './Icon';

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

export function RecentChanges({ events, onClose, onToast }: { events: CalendarEvent[]; onClose: () => void; onToast: (s: string) => void }) {
  const [list, setList] = useState<Change[]>(loadHistory);
  const [busy, setBusy] = useState(false);
  useEscape(true, onClose);
  useEffect(() => onHistory(() => setList(loadHistory())), []);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => focusFirst(dialog.current, '.hist-body button:not([disabled])'), []);
  const plan = useMemo(() => duplicates(visible(events).filter((e) => !e.hidden), isOwn), [events]);
  const extra = plan.remove;
  const now = Date.now();

  async function undo(c: Change) {
    setBusy(true);
    try {
      if (await store.undo(c.id)) onToast(`Undone: ${c.label}`);
    } finally {
      setBusy(false);
    }
  }

  async function removeDuplicates() {
    if (!extra.length) return;
    setBusy(true);
    try {
      labelNext(`Removed ${extra.length} duplicate${extra.length === 1 ? '' : 's'}`);
      await store.removeMany(extra.map((e) => e.id));
      onToast(`Removed ${extra.length} duplicate${extra.length === 1 ? '' : 's'}`);
    } finally {
      setBusy(false);
    }
  }

  const shown = [...list].reverse();
  return (
    <div className="qa cal-dialog" role="dialog" aria-label="Recent changes" ref={dialog}>
      <div className="qa-head">
        <span className="qa-dot">
          <Icon name="repeat" />
        </span>
        <b>Recent changes</b>
        <span className="spacer" />
        <button className="qa-close" onClick={onClose} aria-label="Close">
          <kbd>Esc</kbd>
          <Icon name="close" />
        </button>
      </div>
      <div className="cal-body hist-body">
        <div className="hist-dupes">
          <span>
            {extra.length
              ? `${extra.length} event${extra.length === 1 ? ' is a copy' : 's are copies'} of another one (same title and time).`
              : 'No duplicate events.'}
          </span>
          <button className="btn btn-sm" disabled={!extra.length || busy} onClick={removeDuplicates}>
            <Icon name="trash" /> Remove duplicates
          </button>
        </div>
        {plan.sameCalendars.map((p) => (
          <div className="hist-dupes" key={p.source}>
            <span>
              “{sourceLabel(p.source)}” is a copy of “{sourceLabel(p.of)}” ({p.copies} same events).
            </span>
            {p.source.startsWith('sub:') ? (
              <button
                className="btn btn-sm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await removeSubscription(p.source.slice(4));
                    onToast(`Removed the calendar “${sourceLabel(p.source)}”`);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Icon name="trash" /> Remove this calendar
              </button>
            ) : (
              <span className="cal-note">Turn it off in Calendars.</span>
            )}
          </div>
        ))}
        {shown.length ? (
          <div className="cal-list">
            {shown.map((c, i) => (
              <div className="cal-row hist-row" key={c.id}>
                <span className="bar" style={{ ['--c' as string]: 'var(--brand)' }} />
                <div className="cal-info">
                  <b className="hist-label">{c.label}</b>
                  <small>
                    {c.calendar && 'Undo removes the calendar and its events · '}
                    {ago(c.at, now)}
                    {i === 0 && ' · Ctrl+Z'}
                  </small>
                </div>
                <span />
                <button className="btn btn-sm" disabled={busy} onClick={() => undo(c)}>
                  Undo
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="cal-intro">Nothing yet. What you add, change, delete or import shows up here, and can be undone.</p>
        )}
        <div className="cal-note">The last {30} changes are kept, on this device. An undo reaches your other devices with the next sync.</div>
      </div>
    </div>
  );
}
