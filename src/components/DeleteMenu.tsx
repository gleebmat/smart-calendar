/**
 * Quick delete, without opening the event: right-click (or a long press) on an event, the Delete key
 * on a focused one, or Delete in its card. A single event asks once; an occurrence of a series SMAC
 * made offers this one, this and the following, or the whole series. Events from Google or a link
 * that repeat there are deleted one occurrence at a time, like their editing.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../lib/escape';
import { editMode, ownSeries, quickDelete } from '../lib/editing';
import type { DeleteScope } from '../lib/editing';
import type { CalendarEvent } from '../lib/model';
import { sourceLabel } from '../lib/subscriptions';
import { Icon } from './Icon';

export interface DeleteAt {
  ev: CalendarEvent;
  x: number;
  y: number;
}

export function DeleteMenu({
  at,
  onClose,
  onDone,
}: {
  at: DeleteAt;
  onClose: () => void;
  /** After deleting: what to tell the user, and how to take it back (if SMAC can). */
  onDone: (message: string, undo: (() => Promise<void>) | null) => void;
}) {
  const { ev } = at;
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const series = ownSeries(ev);
  const elsewhere = editMode(ev) !== 'own' ? sourceLabel(ev.externalSource) : null;

  useEscape(true, onClose);
  // Where it was asked for, kept on the screen; the focus goes in so the keyboard works right away.
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)),
    });
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => !el.contains(e.target as Node) && onClose();
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [at, onClose]);

  const run = async (scope: DeleteScope) => {
    setBusy(true);
    setError(null);
    try {
      const { count, undo } = await quickDelete(ev, scope);
      onDone(count > 1 ? `Deleted ${count} events of “${ev.title}”` : `Deleted “${ev.title}”`, undo);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  // On the page itself: the calendar moves (slides), and a moving parent would carry the menu off.
  return createPortal(
    <div
      ref={box}
      className="del-menu menu-pop"
      role="menu"
      aria-label={`Delete ${ev.title}`}
      style={pos}
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          // Stays in the menu, like any menu.
          const items = [...(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])];
          const i = items.indexOf(document.activeElement as HTMLElement);
          e.preventDefault();
          items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="menu-note">
        <b>{ev.title}</b>
        {series ? 'repeats' : ''}
      </div>
      {series ? (
        <>
          <button type="button" role="menuitem" disabled={busy} onClick={() => void run('one')}>
            <Icon name="trash" /> Only this one
          </button>
          <button type="button" role="menuitem" disabled={busy} onClick={() => void run('following')}>
            <Icon name="trash" /> This and all following
          </button>
          <button type="button" role="menuitem" className="danger" disabled={busy} onClick={() => void run('all')}>
            <Icon name="trash" /> All of them
          </button>
        </>
      ) : (
        <button type="button" role="menuitem" className="danger" disabled={busy} onClick={() => void run('one')}>
          <Icon name="trash" /> {ev.seriesId ? 'Delete this occurrence' : 'Delete'}
        </button>
      )}
      <button type="button" role="menuitem" disabled={busy} onClick={onClose}>
        Cancel
      </button>
      {elsewhere && <div className="menu-note">{editMode(ev) === 'google' ? 'Deleted in Google Calendar too.' : `Hidden in SMAC; ${elsewhere} keeps it.`}</div>}
      {error && <div className="menu-note err">{error}</div>}
    </div>,
    document.body,
  );
}
