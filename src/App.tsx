import { useCallback, useEffect, useRef, useState } from 'react';
import { Calendars } from './components/Calendars';
import { QuickAdd } from './components/QuickAdd';
import type { QuickAddProps } from './components/QuickAdd';
import { Icon } from './components/Icon';
import { Sidebar } from './components/Sidebar';
import { WeekView } from './components/WeekView';
import { addDays, formatMonthYear, isoWeek, startOfWeek } from './lib/dates';
import { openTextFile, saveTextFile } from './lib/files';
import { fromIcs, toIcs } from './lib/ics';
import type { CalendarEvent } from './lib/model';
import { isTauri, QUICK_ADD_KEYS } from './lib/platform';
import { onEventsChanged, store } from './lib/store';
import { loadSubscriptions, SYNC_EVERY_MS, syncAll } from './lib/subscriptions';
import { applyTheme, initialTheme } from './lib/theme';
import type { Theme } from './lib/theme';

type ModalState = Pick<QuickAddProps, 'initialText' | 'slot' | 'existing'> & { key: number };

export function CalendarApp() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [now, setNow] = useState(() => new Date());
  const [modal, setModal] = useState<ModalState | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [calendarsOpen, setCalendarsOpen] = useState(false);
  const busy = !!modal || calendarsOpen; // a dialog is open: shortcuts and paste belong to it

  // Subscribed calendars (Google, Outlook): refresh on start and every 15 minutes, quietly.
  useEffect(() => {
    if (!loadSubscriptions().length) return;
    const run = () => void syncAll();
    run();
    const t = setInterval(run, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  const load = useCallback(async () => setEvents(await store.all()), []);
  useEffect(() => {
    void load();
    return onEventsChanged(() => void load());
  }, [load]);

  useEffect(() => applyTheme(theme), [theme]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const showSaved = useCallback((ev: { id: string; start: string }) => {
    setFreshId(ev.id);
    setWeekStart(startOfWeek(new Date(ev.start)));
    setTimeout(() => setFreshId((id) => (id === ev.id ? null : id)), 1500);
  }, []);

  // Events saved from the floating quick-add window: jump to them and let them pop.
  useEffect(() => {
    if (!isTauri) return;
    let off: (() => void) | undefined;
    import('@tauri-apps/api/event').then(({ listen }) =>
      listen<{ id: string; start: string }>('smac:saved', (e) => showSaved(e.payload)).then((u) => (off = u)),
    );
    return () => off?.();
  }, [showSaved]);

  const open = (m: Omit<ModalState, 'key'>) => setModal({ ...m, key: Date.now() });

  // Keyboard: Ctrl/Cmd+E or N opens the card (in the app Ctrl+E is caught system-wide by the tray process),
  // T jumps to today, arrows move between weeks.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        open({ initialText: window.getSelection()?.toString() ?? '' });
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'n') {
        e.preventDefault();
        open({});
      } else if (e.key === 't') setWeekStart(startOfWeek(new Date()));
      else if (e.key === 'ArrowLeft') setWeekStart((w) => addDays(w, -7));
      else if (e.key === 'ArrowRight') setWeekStart((w) => addDays(w, 7));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  // Pasting anywhere in the calendar opens the card with the pasted text.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (busy || (e.target as HTMLElement).closest('input, textarea')) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text?.trim()) open({ initialText: text });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [busy]);

  // A soft glow follows the cursor, as on the hackathon site.
  const glow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = glow.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      el.style.setProperty('--gx', `${e.clientX}px`);
      el.style.setProperty('--gy', `${e.clientY}px`);
      el.classList.add('on');
    };
    const leave = () => el.classList.remove('on');
    window.addEventListener('pointermove', move);
    document.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', leave);
    };
  }, []);

  async function importIcs() {
    setMenuOpen(false);
    const text = await openTextFile();
    if (!text) return;
    try {
      const drafts = fromIcs(text);
      const added = await store.saveMany(drafts);
      setToast(added ? `Imported ${added} event${added === 1 ? '' : 's'}` : 'Nothing new in that file');
    } catch {
      setToast("That file doesn't look like a calendar (.ics)");
    }
  }

  async function exportIcs() {
    setMenuOpen(false);
    if (await saveTextFile('smac-calendar.ics', toIcs(events))) setToast(`Exported ${events.length} events`);
  }

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    setTheme(next);
  };

  return (
    <div className="app">
      <div className="cursor-glow" ref={glow} aria-hidden="true" />
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="cal" />
          </span>
          <span>
            <b>SMAC</b>
            <br />
            <small>smart calendar</small>
          </span>
        </div>

        <div className="nav">
          <button className="icon-btn" aria-label="Previous week" onClick={() => setWeekStart((w) => addDays(w, -7))}>
            <Icon name="prev" />
          </button>
          <button className="btn btn-sm" onClick={() => setWeekStart(startOfWeek(new Date()))}>
            Today
          </button>
          <button className="icon-btn" aria-label="Next week" onClick={() => setWeekStart((w) => addDays(w, 7))}>
            <Icon name="next" />
          </button>
        </div>
        <h1 className="period">
          {formatMonthYear(addDays(weekStart, 3))}
          <span className="muted">Week {isoWeek(weekStart)}</span>
        </h1>

        <button className="capture-bar" onClick={() => open({})}>
          <Icon name="spark" />
          <span>Type, paste or select anything with a date…</span>
          <span className="keys">
            <kbd>{QUICK_ADD_KEYS[0]}</kbd>
            <kbd>{QUICK_ADD_KEYS[1]}</kbd>
          </span>
        </button>

        <div className="actions">
          <div className="menu">
            <button className="icon-btn" aria-label="Import and export" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
              <Icon name="swap" />
            </button>
            {menuOpen && (
              <div className="menu-pop" onMouseLeave={() => setMenuOpen(false)}>
                <button onClick={importIcs}>
                  <Icon name="upload" /> Import .ics file
                </button>
                <button onClick={exportIcs}>
                  <Icon name="download" /> Export all as .ics
                </button>
                <hr />
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setCalendarsOpen(true);
                  }}
                >
                  <Icon name="sync" /> Google &amp; Outlook calendars…
                </button>
                <div className="menu-note">.ics files work with Google, Outlook and Apple Calendar.</div>
              </div>
            )}
          </div>
          <button className="icon-btn" aria-label="Toggle dark mode" onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </header>

      <div className="layout">
        <Sidebar
          weekStart={weekStart}
          events={events}
          now={now}
          onPickDay={(d) => setWeekStart(startOfWeek(d))}
          onOpen={(ev) => open({ existing: ev })}
        />
        <WeekView
          weekStart={weekStart}
          events={events}
          now={now}
          freshId={freshId}
          onOpen={(ev) => open({ existing: ev })}
          onSlot={(slot) => open({ slot })}
        />
      </div>

      {modal && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setModal(null)}>
          <QuickAdd
            key={modal.key}
            initialText={modal.initialText}
            slot={modal.slot}
            existing={modal.existing}
            onClose={() => setModal(null)}
            onSaved={(ev) => {
              setModal(null);
              showSaved(ev);
              setToast(modal.existing ? 'Saved' : `Added “${ev.title}”`);
            }}
          />
        </div>
      )}

      {calendarsOpen && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setCalendarsOpen(false)}>
          <Calendars onClose={() => setCalendarsOpen(false)} onToast={setToast} />
        </div>
      )}

      {toast && (
        <div className="toasts" role="status">
          <div className="toast">{toast}</div>
        </div>
      )}
    </div>
  );
}
