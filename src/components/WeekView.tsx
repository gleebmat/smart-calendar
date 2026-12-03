import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  addDays, addMinutes, DAY_MS, formatTime, formatWeekday, minutesOfDay, sameDay, startOfDay,
} from '../lib/dates';
import type { CalendarEvent } from '../lib/model';
import { colorOf } from '../lib/model';
import { QUICK_ADD_KEYS } from '../lib/platform';
import { Icon } from './Icon';

interface Props {
  weekStart: Date;
  events: CalendarEvent[];
  now: Date;
  freshId: string | null;
  onOpen: (ev: CalendarEvent) => void;
  onSlot: (slot: { start: Date; end: Date; allDay: boolean }) => void;
}

interface Placed {
  ev: CalendarEvent;
  top: number; // minutes from midnight
  bottom: number;
  col: number;
  cols: number;
}

const MIN_MINUTES = 26; // the shortest card still shows one line

export function WeekView({ weekStart, events, now, freshId, onOpen, onSlot }: Props) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const scroller = useRef<HTMLDivElement>(null);

  // Start the day at 07:30, or earlier if something happens before that this week.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const weekEnd = addDays(weekStart, 7);
    const timed = events.filter((e) => !e.allDay && new Date(e.start) >= weekStart && new Date(e.start) < weekEnd);
    const earliest = Math.min(7.5 * 60, ...timed.map((e) => minutesOfDay(new Date(e.start)) - 30));
    const hour = parseFloat(getComputedStyle(el).getPropertyValue('--hour')) || 52;
    el.style.scrollBehavior = 'auto';
    el.scrollTop = (Math.max(0, earliest) / 60) * hour;
    el.style.scrollBehavior = '';
    // only when the week changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart]);

  const perDay = useMemo(() => days.map((d) => layoutDay(d, events)), [days, events]);
  const allDay = useMemo(() => days.map((d) => events.filter((e) => isAllDayOn(e, d))), [days, events]);
  const weekHasEvents = perDay.some((d) => d.length) || allDay.some((d) => d.length);

  return (
    <main className="week">
      <div className="week-head">
        <div />
        {days.map((d) => (
          <div key={d.toISOString()} className={`day-head ${sameDay(d, now) ? 'today' : ''} ${isWeekend(d) ? 'weekend' : ''}`}>
            <span className="dow">{formatWeekday(d)}</span>
            <span className="dnum">{d.getDate()}</span>
          </div>
        ))}
      </div>

      <div className="allday-row">
        <div className="label">all day</div>
        {days.map((d, i) => (
          <div
            key={d.toISOString()}
            className="allday-cell"
            onDoubleClick={(e) => e.target === e.currentTarget && onSlot({ start: d, end: d, allDay: true })}
          >
            {allDay[i].map((ev) => (
              <button
                key={ev.id}
                className={`chip-ev ${ev.id === freshId ? 'fresh' : ''}`}
                style={{ ['--c' as string]: colorOf(ev) }}
                title={ev.title}
                onClick={() => onOpen(ev)}
              >
                {ev.kind === 'deadline' && <Icon name="flag" className="icon flag" />}
                {ev.title}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="week-scroll" ref={scroller}>
        <div className="week-grid">
          <div className="hours">
            {Array.from({ length: 23 }, (_, h) => (
              <div key={h} className="hour-label" style={{ top: `calc(var(--hour) * ${h + 1})` }}>
                {String(h + 1).padStart(2, '0')}:00
              </div>
            ))}
          </div>
          {days.map((d, i) => (
            <DayColumn
              key={d.toISOString()}
              day={d}
              placed={perDay[i]}
              now={now}
              freshId={freshId}
              onOpen={onOpen}
              onSlot={onSlot}
            />
          ))}
        </div>
        {!weekHasEvents && (
          <div className="week-empty">
            <h3>Nothing planned this week</h3>
            <div className="keys">
              <kbd>{QUICK_ADD_KEYS[0]}</kbd>+<kbd>{QUICK_ADD_KEYS[1]}</kbd>
            </div>
            <p>Select any text with a date in it, in any app, and press the shortcut. Or click a free slot.</p>
          </div>
        )}
      </div>
    </main>
  );
}

function DayColumn({
  day, placed, now, freshId, onOpen, onSlot,
}: {
  day: Date;
  placed: Placed[];
  now: Date;
  freshId: string | null;
  onOpen: Props['onOpen'];
  onSlot: Props['onSlot'];
}) {
  const [ghost, setGhost] = useState<number | null>(null); // minutes, while hovering a free spot

  const minutesAt = (e: ReactPointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const m = ((e.clientY - rect.top) / rect.height) * 24 * 60;
    return Math.max(0, Math.min(23.5 * 60, Math.floor(m / 30) * 30));
  };

  const isToday = sameDay(day, now);
  return (
    <div
      className={`day-col ${isToday ? 'today' : ''} ${isWeekend(day) ? 'weekend' : ''}`}
      onPointerMove={(e) => setGhost(e.target === e.currentTarget ? minutesAt(e) : null)}
      onPointerLeave={() => setGhost(null)}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const start = addMinutes(day, minutesAt(e));
        onSlot({ start, end: addMinutes(start, 60), allDay: false });
      }}
    >
      {ghost !== null && (
        <div className="slot-ghost" style={{ top: pct(ghost), height: pct(60) }}>
          {formatTime(addMinutes(day, ghost))}
        </div>
      )}
      {placed.map((p) => (
        <EventCard key={p.ev.id} p={p} now={now} fresh={p.ev.id === freshId} onOpen={onOpen} />
      ))}
      {isToday && <div className="now-line" style={{ top: pct(minutesOfDay(now)) }} />}
    </div>
  );
}

function EventCard({ p, now, fresh, onOpen }: { p: Placed; now: Date; fresh: boolean; onOpen: Props['onOpen'] }) {
  const { ev } = p;
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const height = p.bottom - p.top;
  const compact = height < 50;
  const deadline = ev.kind === 'deadline';
  const gap = 3;

  // Tilt towards the pointer, like the rooms lifting on the hackathon 3D map.
  const onMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const s = e.currentTarget.style;
    s.setProperty('--ry', `${(x - 0.5) * 9}deg`);
    s.setProperty('--rx', `${(0.5 - y) * 7}deg`);
    s.setProperty('--px', `${x * 100}%`);
    s.setProperty('--py', `${y * 100}%`);
  };
  const onLeave = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const s = e.currentTarget.style;
    s.setProperty('--rx', '0deg');
    s.setProperty('--ry', '0deg');
  };

  const meta = deadline
    ? `due ${formatTime(start)}`
    : `${formatTime(start)} – ${formatTime(end)}${ev.location ? ` · ${ev.location}` : ''}`;

  return (
    <button
      className={`ev ${compact ? 'compact' : ''} ${deadline ? 'deadline' : ''} ${end < now ? 'past' : ''} ${fresh ? 'fresh' : ''}`}
      style={{
        ['--c' as string]: colorOf(ev),
        top: pct(p.top),
        height: `calc(${pct(height)} - ${gap}px)`,
        left: `calc(${(p.col / p.cols) * 100}% + 3px)`,
        width: `calc(${100 / p.cols}% - 6px)`,
      }}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      onClick={() => onOpen(ev)}
      title={`${ev.title}\n${meta}`}
    >
      {deadline && compact && <Icon name="flag" className="icon flag" />}
      <span className="ev-title">{ev.title}</span>
      <span className="ev-meta">{compact && !deadline ? formatTime(start) : meta}</span>
    </button>
  );
}

// ------------------------------------------------------------------------------------------------

const pct = (minutes: number) => `${(minutes / (24 * 60)) * 100}%`;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

function isAllDayOn(e: CalendarEvent, day: Date): boolean {
  if (!e.allDay) return false;
  const s = startOfDay(new Date(e.start)).getTime();
  const en = startOfDay(new Date(e.end)).getTime();
  const d = day.getTime();
  return d >= s && d <= en;
}

/** Timed events of one day, placed side by side where they overlap. */
function layoutDay(day: Date, events: CalendarEvent[]): Placed[] {
  const dayStart = day.getTime();
  const dayEnd = dayStart + DAY_MS;
  const items = events
    .filter((e) => !e.allDay)
    .map((ev) => {
      const s = new Date(ev.start).getTime();
      const e = Math.max(new Date(ev.end).getTime(), s);
      return { ev, s, e };
    })
    .filter(({ s, e }) => (e > dayStart || s >= dayStart) && s < dayEnd)
    .map(({ ev, s, e }) => {
      const top = (Math.max(s, dayStart) - dayStart) / 60_000;
      const bottom = Math.max(top + MIN_MINUTES, (Math.min(e, dayEnd) - dayStart) / 60_000);
      return { ev, top, bottom: Math.min(bottom, 24 * 60), col: 0, cols: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  const out: Placed[] = [];
  let cluster: Placed[] = [];
  let columns: number[] = []; // bottom of the last card in each column
  let clusterEnd = -1;
  const flush = () => {
    for (const p of cluster) p.cols = columns.length;
    out.push(...cluster);
    cluster = [];
    columns = [];
  };
  for (const it of items) {
    if (it.top >= clusterEnd && cluster.length) flush();
    let col = columns.findIndex((b) => b <= it.top);
    if (col < 0) {
      col = columns.length;
      columns.push(it.bottom);
    } else columns[col] = it.bottom;
    it.col = col;
    cluster.push(it);
    clusterEnd = Math.max(clusterEnd, it.bottom);
  }
  flush();
  return out;
}
