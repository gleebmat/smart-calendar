import { useMemo, useState } from 'react';
import {
  addDays, formatDayShort, formatMonthYear, formatTime, formatWeekday, sameDay, startOfDay, startOfMonth, startOfWeek,
  timeLeft,
} from '../lib/dates';
import type { CalendarEvent } from '../lib/model';
import { colorOf } from '../lib/model';
import { Icon } from './Icon';

interface Props {
  /** The days the calendar shows right now; they are marked in the mini month. */
  days: Date[];
  className?: string;
  events: CalendarEvent[];
  now: Date;
  onPickDay: (d: Date) => void;
  onOpen: (ev: CalendarEvent) => void;
}

export function Sidebar({ days, className = '', events, now, onPickDay, onOpen }: Props) {
  const upcoming = useMemo(
    () =>
      events
        .filter((e) => e.kind === 'event' && new Date(e.end) >= now)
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
          {upcoming.length === 0 && <div className="list-empty">Nothing coming up.</div>}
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
    </aside>
  );
}

/** A repeating event shows once in a list: its next occurrence. Use on a list sorted by time. */
const firstOfSeries = () => {
  const seen = new Set<string>();
  return (e: CalendarEvent) => !e.seriesId || (!seen.has(e.seriesId) && !!seen.add(e.seriesId));
};

/** When a deadline actually runs out: the end of its day if it has no time. */
const dueAt = (e: CalendarEvent) => (e.allDay ? addDays(startOfDay(new Date(e.start)), 1) : new Date(e.start));

function MiniMonth({ days, events, now, onPickDay }: Omit<Props, 'onOpen' | 'className'>) {
  const middle = days[Math.floor(days.length / 2)];
  const [month, setMonth] = useState(() => startOfMonth(middle));
  const shownFrom = days[0].getTime();
  const shownTo = addDays(days[days.length - 1], 1).getTime();

  // Keep the mini month in step when the calendar moves into another month.
  const [lastShown, setLastShown] = useState(shownFrom);
  if (lastShown !== shownFrom) {
    setLastShown(shownFrom);
    setMonth(startOfMonth(middle));
  }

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
    <div className="mini">
      <div className="mini-head">
        <button aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <Icon name="prev" />
        </button>
        <span>{formatMonthYear(month)}</span>
        <button aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <Icon name="next" />
        </button>
      </div>
      <div className="mini-grid">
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
