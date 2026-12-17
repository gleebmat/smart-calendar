import { useCallback, useEffect, useRef, useState } from 'react';
import { Calendars } from './components/Calendars';
import { RecentChanges } from './components/RecentChanges';
import { QuickAdd } from './components/QuickAdd';
import type { QuickAddProps } from './components/QuickAdd';
import { Icon } from './components/Icon';
import { Sidebar } from './components/Sidebar';
import { WeekView } from './components/WeekView';
import { addDays, formatMonthYear, isoWeek, startOfDay } from './lib/dates';
import { focusFirst } from './lib/arrowNav';
import { escapeTop, useEscape } from './lib/escape';
import { openTextFile, saveTextFile } from './lib/files';
import { fromIcs, toIcs } from './lib/ics';
import type { CalendarEvent } from './lib/model';
import { isTauri, QUICK_ADD_KEYS } from './lib/platform';
import { onEventsChanged, store } from './lib/store';
import { labelNext, loadHistory, sameKey } from './lib/history';
import { startAccountSync, syncAccounts } from './lib/accounts';
import { visible } from './lib/editing';
import { loadSubscriptions, SYNC_EVERY_MS, syncAll } from './lib/subscriptions';
import { applyTheme, initialTheme } from './lib/theme';
import type { Theme } from './lib/theme';
import { initialView, PHONE, saveView, useMedia, VIEW_DAYS, VIEW_LABEL, visibleDays } from './lib/view';
import type { ViewMode } from './lib/view';

type ModalState = Pick<QuickAddProps, 'initialText' | 'slot' | 'existing'> & { key: number };

export function CalendarApp() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  // The day the view is built around: the week containing it, or it and the next days.
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [chosenView, setView] = useState<ViewMode>(initialView);
  // A phone has no room for seven columns (and no Week button): a week chosen on a wider screen shows 3 days.
  const phone = useMedia(PHONE);
  const view: ViewMode = phone && chosenView === 'week' ? '3day' : chosenView;
  const days = visibleDays(anchor, view);
  const step = VIEW_DAYS[view];
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null);
  const go = (dir: 1 | -1) => {
    setSlide(dir > 0 ? 'next' : 'prev');
    setAnchor((a) => addDays(a, dir * step));
  };
  // A day picked anywhere (the month on the left, Today): the calendar slides towards it. A day that is
  // already on screen doesn't move the calendar; its column lights up instead.
  const [flash, setFlash] = useState<{ day: string; n: number } | null>(null);
  const jump = (d: Date) => {
    const day = startOfDay(d);
    const onScreen = day >= days[0] && day < addDays(days[days.length - 1], 1);
    if (onScreen) {
      setSlide(null);
      setFlash((f) => ({ day: day.toDateString(), n: (f?.n ?? 0) + 1 }));
    } else setSlide(day > anchor ? 'next' : 'prev');
    setAnchor(day);
  };
  const goToday = () => jump(new Date());
  // The slide is a moment, not a state: once it has played, opening cards animates as usual again.
  useEffect(() => {
    if (!slide) return;
    const t = window.setTimeout(() => setSlide(null), 800);
    return () => window.clearTimeout(t);
  }, [slide, anchor]);
  const pickView = (m: ViewMode) => {
    setView(m);
    saveView(m);
  };
  const narrow = useMedia('(max-width: 900px)');
  const [drawer, setDrawer] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [modal, setModal] = useState<ModalState | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // A toast after a quick delete can take it back for a few seconds.
  const [undo, setUndo] = useState<{ run: () => Promise<void> } | null>(null);
  const [calendarsOpen, setCalendarsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const busy = !!modal || calendarsOpen || historyOpen || drawer; // a dialog is open: shortcuts and paste belong to it

  // Subscribed calendars (Google, Outlook): refresh on start and every 15 minutes, quietly.
  useEffect(() => {
    if (!loadSubscriptions().length) return;
    const run = () => void syncAll();
    run();
    const t = setInterval(run, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  // Signed-in accounts (Google, Microsoft, Apple): SMAC's calendar and the account calendars stay in
  // step. A failure is shown once, not on every retry; the Calendars dialog keeps the details.
  useEffect(() => {
    let lastShown = '';
    return startAccountSync((message) => {
      if (message === lastShown) return;
      lastShown = message;
      setToast(`Sync: ${message}`);
    });
  }, []);

  // Edited link events show as SMAC's stand-ins; deleted ones not at all (editing.ts).
  const load = useCallback(async () => setEvents(visible(await store.all())), []);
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
    if (!toast) {
      setUndo(null);
      return;
    }
    const t = setTimeout(() => setToast(null), undo ? 7000 : 3200);
    return () => clearTimeout(t);
  }, [toast, undo]);

  const showSaved = useCallback((ev: { id: string; start: string }) => {
    setFreshId(ev.id);
    setSlide(null);
    setAnchor(startOfDay(new Date(ev.start)));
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

  // Keyboard: Ctrl/Cmd+E, / or N opens the card (in the app Ctrl+E is caught system-wide by the tray process),
  // T jumps to today, arrows move between weeks, M goes to the month and lists, C opens Calendars.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        open({ initialText: window.getSelection()?.toString() ?? '' });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        void undoLast();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      // Keys taken by the arrow navigation, or pressed inside a card or panel, aren't the calendar's.
      if (e.defaultPrevented || (e.target as HTMLElement).closest('[role="dialog"], [role="menu"], .overlay')) return;
      if (e.key === 'n' || e.key === '/') {
        e.preventDefault();
        open({});
      } else if (e.key === 't') goToday();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'm') {
        // The month, deadlines and up next: the panel on a narrow window, its mini month on a wide one.
        if (narrow) setDrawer(true);
        else document.querySelector<HTMLElement>('.sidebar .mini-day.today, .sidebar .mini-day')?.focus();
      } else if (e.key === 'c') setCalendarsOpen(true);
      else if (e.key === 'd') pickView('day');
      else if (e.key === 'w') pickView('week');
      else if (e.key === '3') pickView('3day');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, step, narrow]);

  useEscape(drawer, () => setDrawer(false));
  // The panel that slides in takes the focus (on today in its month), so the keyboard works in it.
  useEffect(() => {
    if (!drawer) return;
    const t = window.setTimeout(() => focusFirst(document.querySelector('.sidebar.drawer'), '.mini-day.today'), 60);
    return () => window.clearTimeout(t);
  }, [drawer]);
  // The drawer only exists on narrow screens; widening the window closes it.
  if (drawer && !narrow) setDrawer(false);

  // Android: text chosen with "SMAC" in another app's selection menu (or shared to SMAC) opens the card.
  // MainActivity.kt keeps the text and exposes it as window.SmacAndroid.takeShared().
  // On a cold start the text can arrive a moment after the page, so it also looks again for a few seconds
  // and whenever SMAC comes back to the front.
  useEffect(() => {
    const take = () => {
      const bridge = (window as unknown as { SmacAndroid?: { takeShared(): string | null } }).SmacAndroid;
      const text = bridge?.takeShared();
      if (text?.trim()) open({ initialText: text });
    };
    take();
    let tries = 0;
    const timer = window.setInterval(() => {
      take();
      if (++tries >= 12) window.clearInterval(timer);
    }, 400);
    const onVisible = () => document.visibilityState === 'visible' && take();
    window.addEventListener('smac:shared', take);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('smac:shared', take);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Android's Back button closes what is open, innermost first, like Esc (see escape.ts), before
  // leaving the app. MainActivity.kt calls window.smacBack() and only sends SMAC to the background when
  // it returns false.
  useEffect(() => {
    const w = window as unknown as { smacBack?: () => boolean };
    w.smacBack = escapeTop;
    return () => {
      delete w.smacBack;
    };
  }, []);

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
      // Leave out what is already in the calendar: the same event (title, start, end), SMAC's own export
      // read back in (its UIDs are "<id>@smac"), and copies inside the file itself.
      const have = await store.all();
      const ids = new Set(have.flatMap((e) => [e.id, e.externalId ?? '']).filter(Boolean));
      const keys = new Set(visible(have).map(sameKey));
      const drafts = fromIcs(text).filter((d) => {
        const uid = d.externalId?.replace(/@smac(#.*)?$/, '');
        if (uid && ids.has(uid)) return false;
        const k = sameKey(d);
        if (keys.has(k)) return false;
        keys.add(k);
        return true;
      });
      if (drafts.length) labelNext(`Imported ${drafts.length} event${drafts.length === 1 ? '' : 's'} from a file`);
      const added = drafts.length ? await store.saveMany(drafts) : 0;
      const last = loadHistory().at(-1);
      if (added && last) setUndo({ run: async () => void (await store.undo(last.id)) });
      setToast(added ? `Imported ${added} event${added === 1 ? '' : 's'}` : 'Nothing new in that file: all of it is already here');
    } catch {
      setToast("That file doesn't look like a calendar (.ics)");
    }
  }

  async function undoLast() {
    const last = loadHistory().at(-1);
    if (!last) return setToast('Nothing to undo');
    if (await store.undo(last.id)) setToast(`Undone: ${last.label}`);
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
        <button className="icon-btn drawer-btn" aria-label="Month, deadlines and up next" onClick={() => setDrawer(true)}>
          <Icon name="menu" />
        </button>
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
          <button className="icon-btn" aria-label={`Previous ${view === 'week' ? 'week' : 'days'}`} onClick={() => go(-1)}>
            <Icon name="prev" />
          </button>
          <button className="btn btn-sm" onClick={goToday}>
            Today
          </button>
          <button className="icon-btn" aria-label={`Next ${view === 'week' ? 'week' : 'days'}`} onClick={() => go(1)}>
            <Icon name="next" />
          </button>
        </div>
        <h1 className="period" key={formatMonthYear(days[Math.floor(days.length / 2)])}>
          {formatMonthYear(days[Math.floor(days.length / 2)])}
          <span className="muted">Week {isoWeek(days[0])}</span>
        </h1>
        <div className="seg views" role="radiogroup" aria-label="Days shown">
          {(Object.keys(VIEW_LABEL) as ViewMode[]).map((m) => (
            <button key={m} type="button" className={view === m ? 'on' : ''} aria-pressed={view === m} onClick={() => pickView(m)}>
              {VIEW_LABEL[m]}
            </button>
          ))}
        </div>

        <button className="capture-bar" onClick={() => open({})}>
          <Icon name="spark" />
          <span>{phone ? "Type or paste an event…" : "Type, paste or select anything with a date…"}</span>
          <span className="keys">
            <kbd title="Press / anywhere in SMAC">/</kbd>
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
                  <Icon name="sync" /> Calendars &amp; accounts…
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    setHistoryOpen(true);
                  }}
                >
                  <Icon name="repeat" /> Recent changes &amp; undo…
                </button>
                <div className="menu-note">Connect Google, Outlook or iCloud, or use .ics files.</div>
              </div>
            )}
          </div>
          <button className="icon-btn" aria-label="Toggle dark mode" onClick={toggleTheme}>
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
          </button>
        </div>
      </header>

      <div className="layout">
        {narrow && drawer && <div className="drawer-backdrop" onClick={() => setDrawer(false)} />}
        <Sidebar
          className={narrow ? `drawer ${drawer ? 'open' : ''}` : ''}
          days={days}
          events={events}
          now={now}
          onPickDay={(d) => {
            jump(d);
            setDrawer(false);
          }}
          onOpen={(ev) => {
            setDrawer(false);
            open({ existing: ev });
          }}
          onCalendars={() => {
            setDrawer(false);
            setCalendarsOpen(true);
          }}
        />
        <WeekView
          days={days}
          events={events}
          now={now}
          freshId={freshId}
          slide={slide}
          flash={flash}
          onOpen={(ev) => open({ existing: ev })}
          onSlot={(slot) => open({ slot })}
          onSwipe={go}
          onSync={async () => {
            const errors = [...(await syncAccounts({ calendars: true })), ...(await syncAll())];
            setToast(errors.length ? `Sync: ${errors[0]}` : 'Up to date');
          }}
          onDeleted={(message, back) => {
            setUndo(back ? { run: back } : null);
            setToast(message);
          }}
          onPickDay={(d) => {
            setSlide(d > anchor ? 'next' : 'prev');
            setAnchor(startOfDay(d));
          }}
        />
      </div>

      {narrow && !modal && (
        <button className="fab" aria-label="New event" onClick={() => open({})}>
          <Icon name="plus" />
        </button>
      )}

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

      {historyOpen && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && setHistoryOpen(false)}>
          <RecentChanges events={events} onClose={() => setHistoryOpen(false)} onToast={setToast} />
        </div>
      )}

      {toast && (
        <div className="toasts" role="status">
          <div className="toast">
            {toast}
            {undo && (
              <button
                type="button"
                onClick={() => {
                  const back = undo;
                  setUndo(null);
                  setToast(null);
                  void back.run().then(() => setToast('Restored'));
                }}
              >
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
