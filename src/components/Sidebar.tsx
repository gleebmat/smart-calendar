import { useSwipe } from '../lib/gestures';
import { useEffect, useMemo, useState } from 'react';
import {
  addDays, formatDayShort, formatMonthYear, formatTime, formatWeekday, sameDay, startOfDay, startOfMonth, startOfWeek,
  timeLeft,
} from '../lib/dates';
import type { Provider } from '../lib/accounts';
import { loadAccounts, PROVIDER_NAMES } from '../lib/accounts';
import type { CalendarEvent } from '../lib/model';
import { colorOf } from '../lib/model';
import { loadSubscriptions } from '../lib/subscriptions';
import { Icon } from './Icon';

interface Props {
  /** The days the calendar shows right now; they are marked in the mini month. */
  days: Date[];
  className?: string;
  events: CalendarEvent[];
  now: Date;
  onPickDay: (d: Date) => void;
  onOpen: (ev: CalendarEvent) => void;
  /** Opens the Calendars dialog. */
  onCalendars: () => void;
}

export function Sidebar({ days, className = '', events, now, onPickDay, onOpen, onCalendars }: Props) {
  const upcoming = useMemo(
    () =>
      events
        // What is on now or starts within the next 24 hours.
        .filter((e) => e.kind === 'event' && new Date(e.end) >= now && +new Date(e.start) < +now + 24 * 3600_000)
        .sort((a, b) => +new Date(a.start) - +new Date(b.start))
        .filter(firstOfSeries())
        .slice(0, 20),
    [events, now],
  );
  const deadlines = useMemo(
    () =>
      events
        .filter((e) => e.kind === 'deadline' && dueAt(e) >= startOfDay(now))
        .sort((a, b) => +dueAt(a) - +dueAt(b))
        .filter(firstOfSeries())
        .slice(0, 20),
    [events, now],
  );

  return (
    <aside className={`sidebar ${className}`}>
      <MiniMonth days={days} events={events} now={now} onPickDay={onPickDay} />

      <section>
        <div className="side-title">
          Deadlines{deadlines.length > 3 && <span className="count">{deadlines.length}</span>}
        </div>
        <div className="list">
          {deadlines.length === 0 && <div className="list-empty">No deadlines ahead. Nice.</div>}
          {deadlines.map((e) => {
            const left = timeLeft(dueAt(e), now);
            const urgent = !left || dueAt(e).getTime() - now.getTime() < 86_400_000;
            return (
              <button key={e.id} className="list-item" style={{ ['--c' as string]: colorOf(e) }} onClick={() => onOpen(e)} title={e.title}>
                <span className="bar" />
                <span className="text">
                  <b>{e.title}</b>
                  <small>{formatDayShort(new Date(e.start))}{e.allDay ? ' · end of day' : ` · ${formatTime(new Date(e.start))}`}</small>
                </span>
                <span className={`when-chip ${urgent ? 'urgent' : ''}`}>{left ? `${left} left` : 'overdue'}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <div className="side-title">
          Up next{upcoming.length > 3 && <span className="count">{upcoming.length}</span>}
        </div>
        <div className="list">
          {upcoming.length === 0 && <div className="list-empty">Nothing in the next 24 hours.</div>}
          {upcoming.map((e) => {
            const s = new Date(e.start);
            const live = s <= now && new Date(e.end) > now;
            return (
              <button key={e.id} className="list-item" style={{ ['--c' as string]: colorOf(e) }} onClick={() => onOpen(e)} title={e.title}>
                <span className="bar" />
                <span className="text">
                  <b>{e.title}</b>
                  <small>
                    {formatDayShort(s)}
                    {e.allDay ? '' : ` · ${formatTime(s)}`}
                    {e.location ? ` · ${e.location}` : ''}
                  </small>
                </span>
                <span className="when-chip">{live ? 'now' : `in ${timeLeft(s, now)}`}</span>
              </button>
            );
          })}
        </div>
      </section>

      <Connected onCalendars={onCalendars} />
    </aside>
  );
}

/** What is connected to SMAC: where SMAC's calendar is kept, the account calendars shown, the links. */
function Connected({ onCalendars }: { onCalendars: () => void }) {
  const [accounts, setAccounts] = useState(loadAccounts);
  const [subs, setSubs] = useState(loadSubscriptions);
  useEffect(() => {
    const a = () => setAccounts(loadAccounts());
    const b = () => setSubs(loadSubscriptions());
    window.addEventListener('smac:accounts', a);
    window.addEventListener('smac:subscriptions', b);
    return () => {
      window.removeEventListener('smac:accounts', a);
      window.removeEventListener('smac:subscriptions', b);
    };
  }, []);

  // One calendar: SMAC. Accounts and links only feed events into it, so they are listed under it.
  const holder = accounts.holder;
  const parts: { key: string; text: string; bad: boolean }[] = [];
  for (const p of Object.keys(accounts.accounts) as Provider[]) {
    const acc = accounts.accounts[p]!;
    const on = acc.calendars.filter((x) => x.on);
    const what = on.length === 1 ? on[0].name : `${on.length} calendars`;
    parts.push({ key: p, text: `${PROVIDER_NAMES[p]}${on.length ? ` · ${what}` : ''}`, bad: !!acc.lastError });
  }
  for (const s of subs) parts.push({ key: s.id, text: s.name, bad: !!s.lastError });
  const bad = !!accounts.copy.lastError || parts.some((x) => x.bad);

  return (
    <section className="connected">
      <div className="side-title">Calendar</div>
      <button className="conn-line" onClick={onCalendars} title="Calendars and accounts">
        <span className={`conn-state ${bad ? 'bad' : holder ? 'ok' : ''}`} />
        <span className="text">
          <b>SMAC</b>
          <small>{holder ? (accounts.copy.lastError ? 'sync problem, tap to see' : `synced via ${PROVIDER_NAMES[holder]}`) : 'this device only'}</small>
          {parts.map((x) => (
            <small key={x.key} className={`conn-part ${x.bad ? 'bad' : ''}`}>
              {x.bad ? `${x.text}: problem, tap to see` : `+ ${x.text}`}
            </small>
          ))}
        </span>
      </button>
      {!parts.length && (
        <button className="link-btn conn-add" onClick={onCalendars}>
          + Connect Google, Outlook or iCloud
        </button>
      )}
    </section>
  );
}

/** A repeating event shows once in a list: its next occurrence. Use on a list sorted by time. */
const firstOfSeries = () => {
  const seen = new Set<string>();
  return (e: CalendarEvent) => !e.seriesId || (!seen.has(e.seriesId) && !!seen.add(e.seriesId));
};

/** When a deadline actually runs out: the end of its day if it has no time. */
const dueAt = (e: CalendarEvent) => (e.allDay ? addDays(startOfDay(new Date(e.start)), 1) : new Date(e.start));

function MiniMonth({ days, events, now, onPickDay }: Omit<Props, 'onOpen' | 'className' | 'onCalendars'>) {
  const middle = days[Math.floor(days.length / 2)];
  const [month, setMonthNow] = useState(() => startOfMonth(middle));
  // Which way the month last moved, so the grid slides in from that side.
  const [dir, setDir] = useState<'next' | 'prev' | null>(null);
  const setMonth = (m: Date) => {
    if (m.getTime() === month.getTime()) return;
    setDir(m > month ? 'next' : 'prev');
    setMonthNow(m);
  };
  const shownFrom = days[0].getTime();
  const shownTo = addDays(days[days.length - 1], 1).getTime();

  // Keep the mini month in step when the calendar moves into another month.
  const [lastShown, setLastShown] = useState(shownFrom);
  if (lastShown !== shownFrom) {
    setLastShown(shownFrom);
    setMonth(startOfMonth(middle));
  }

  // A sideways swipe moves a month (the grid already slides in from that side).
  const swipe = useSwipe({ onSwipe: (d) => setMonth(new Date(month.getFullYear(), month.getMonth() + d, 1)), mouse: true });
  const gridStart = startOfWeek(month);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const colorsByDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const e of events) {
      const k = startOfDay(new Date(e.start)).toDateString();
      const list = m.get(k) ?? [];
      if (list.length < 3) list.push(colorOf(e));
      m.set(k, list);
    }
    return m;
  }, [events]);

  return (
    <div className="mini swipe-x" {...swipe}>
      <div className="mini-head">
        <button aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <Icon name="prev" />
        </button>
        <span key={month.getTime()} className="mini-title">{formatMonthYear(month)}</span>
        <button aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <Icon name="next" />
        </button>
      </div>
      <div className={`mini-grid ${dir ? `m-${dir}` : ''}`} key={month.getTime()}>
        {cells.slice(0, 7).map((d) => (
          <span key={`h${d.getDay()}`} className="dow">{formatWeekday(d).slice(0, 2)}</span>
        ))}
        {cells.map((d) => {
          const inWeek = d.getTime() >= shownFrom && d.getTime() < shownTo;
          const dots = colorsByDay.get(d.toDateString()) ?? [];
          return (
            <button
              key={d.toISOString()}
              className={`mini-day ${d.getMonth() !== month.getMonth() ? 'out' : ''} ${inWeek ? 'in-week' : ''} ${sameDay(d, now) ? 'today' : ''}`}
              onClick={() => onPickDay(d)}
            >
              {d.getDate()}
              {dots.length > 0 && (
                <span className="dots">
                  {dots.map((c, i) => (
                    <i key={i} style={{ ['--c' as string]: c }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
