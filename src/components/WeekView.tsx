import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  addDays, addMinutes, DAY_MS, formatTime, formatWeekday, formatWhen, minutesOfDay, sameDay, startOfDay,
} from '../lib/dates';
import type { CalendarEvent } from '../lib/model';
import { colorOf } from '../lib/model';
import { QUICK_ADD_KEYS } from '../lib/platform';
import { sourceLabel } from '../lib/subscriptions';
import { Icon } from './Icon';

interface Props {
  weekStart: Date;
  events: CalendarEvent[];
  now: Date;
  freshId: string | null;
  /** Double click, or the Edit button of an opened card. */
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

  // One click opens a card in place (read only), another click or Esc closes it, a double click edits.
  const [expanded, setExpanded] = useState<string | null>(null);
  // All-day chips open a small card below them, placed on the screen (the header row clips its children).
  const [popAt, setPopAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  useEffect(() => {
    if (!expanded) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest?.('.ev.expanded, .chip-pop')) setExpanded(null);
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', close);
    };
  }, [expanded]);
  const toggle = (id: string) => setExpanded((cur) => (cur === id ? null : id));
  const edit = (ev: CalendarEvent) => {
    setExpanded(null);
    onOpen(ev);
  };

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
              <div key={ev.id} className="chip-wrap">
                <button
                  className={`chip-ev ${ev.id === freshId ? 'fresh' : ''} ${expanded === ev.id ? 'open' : ''}`}
                  style={{ ['--c' as string]: colorOf(ev) }}
                  title={ev.title}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setPopAt({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 280)) });
                    toggle(ev.id);
                  }}
                  onDoubleClick={() => edit(ev)}
                >
                  {ev.kind === 'deadline' && <Icon name="flag" className="icon flag" />}
                  {ev.title}
                </button>
                {expanded === ev.id && (
                  <div className="chip-pop" style={{ ['--c' as string]: colorOf(ev), ...popAt }}>
                    <b className="ev-title">{ev.title}</b>
                    <EventDetails ev={ev} onEdit={() => edit(ev)} />
                  </div>
                )}
              </div>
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
              index={i}
              placed={perDay[i]}
              now={now}
              freshId={freshId}
              expanded={expanded}
              onToggle={toggle}
              onEdit={edit}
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
            <p>Select any text with a date in it, in any app, and press the shortcut. Or click a free slot, or drag over the hours you need.</p>
          </div>
        )}
      </div>
    </main>
  );
}

function DayColumn({
  day, index, placed, now, freshId, expanded, onToggle, onEdit, onSlot,
}: {
  day: Date;
  index: number;
  placed: Placed[];
  now: Date;
  freshId: string | null;
  expanded: string | null;
  onToggle: (id: string) => void;
  onEdit: (ev: CalendarEvent) => void;
  onSlot: Props['onSlot'];
}) {
  const [ghost, setGhost] = useState<number | null>(null); // minutes, while hovering a free spot
  // While dragging: the minute the drag started at and where the pointer is now.
  const [drag, setDrag] = useState<{ from: number; to: number; moved: boolean; y: number } | null>(null);

  const minutesAt = (clientY: number, el: HTMLElement, step: number) => {
    const rect = el.getBoundingClientRect();
    const m = ((clientY - rect.top) / rect.height) * 24 * 60;
    return Math.max(0, Math.min(24 * 60 - step, Math.floor(m / step) * step));
  };
  const range = (d: NonNullable<typeof drag>): [number, number] => [Math.min(d.from, d.to), Math.max(d.from, d.to) + DRAG_STEP];

  const isToday = sameDay(day, now);
  const shown: [number, number] | null = drag?.moved ? range(drag) : ghost !== null ? [ghost, ghost + 60] : null;
  return (
    <div
      className={`day-col ${isToday ? 'today' : ''} ${isWeekend(day) ? 'weekend' : ''} ${drag?.moved ? 'dragging' : ''}`}
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const m = minutesAt(e.clientY, e.currentTarget, DRAG_STEP);
        setDrag({ from: m, to: m, moved: false, y: e.clientY });
      }}
      onPointerMove={(e) => {
        if (drag) {
          const to = minutesAt(e.clientY, e.currentTarget, DRAG_STEP);
          const moved = drag.moved || Math.abs(e.clientY - drag.y) > 6;
          if (to !== drag.to || moved !== drag.moved) setDrag({ ...drag, to, moved });
          return;
        }
        setGhost(e.target === e.currentTarget ? minutesAt(e.clientY, e.currentTarget, 30) : null);
      }}
      onPointerUp={(e) => {
        if (!drag) return;
        if (drag.moved) {
          const [a, b] = range(drag);
          onSlot({ start: addMinutes(day, a), end: addMinutes(day, b), allDay: false });
        } else {
          // A plain click: the half hour under the pointer, one hour long.
          const start = addMinutes(day, minutesAt(e.clientY, e.currentTarget, 30));
          onSlot({ start, end: addMinutes(start, 60), allDay: false });
        }
        setDrag(null);
        setGhost(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => !drag && setGhost(null)}
    >
      {shown && (
        <div className={`slot-ghost ${drag?.moved ? 'range' : ''}`} style={{ top: pct(shown[0]), height: pct(shown[1] - shown[0]) }}>
          {formatTime(addMinutes(day, shown[0]))}
          {drag?.moved && ` – ${formatTime(addMinutes(day, shown[1]))}`}
        </div>
      )}
      {placed.map((p) => (
        <EventCard
          key={p.ev.id}
          p={p}
          now={now}
          fresh={p.ev.id === freshId}
          open={expanded === p.ev.id}
          alignRight={index >= 5}
          onToggle={() => onToggle(p.ev.id)}
          onEdit={() => onEdit(p.ev)}
        />
      ))}
      {isToday && <div className="now-line" style={{ top: pct(minutesOfDay(now)) }} />}
    </div>
  );
}

function EventCard({
  p, now, fresh, open, alignRight, onToggle, onEdit,
}: {
  p: Placed;
  now: Date;
  fresh: boolean;
  open: boolean;
  alignRight: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const { ev } = p;
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const height = p.bottom - p.top;
  const compact = height < 50;
  const deadline = ev.kind === 'deadline';
  const gap = 3;

  // Tilt towards the pointer, like the rooms lifting on the hackathon 3D map.
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (open) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    const s = e.currentTarget.style;
    s.setProperty('--ry', `${(x - 0.5) * 9}deg`);
    s.setProperty('--rx', `${(0.5 - y) * 7}deg`);
    s.setProperty('--px', `${x * 100}%`);
    s.setProperty('--py', `${y * 100}%`);
  };
  const onLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    const s = e.currentTarget.style;
    s.setProperty('--rx', '0deg');
    s.setProperty('--ry', '0deg');
  };

  const meta = deadline
    ? `due ${formatTime(start)}`
    : `${formatTime(start)} – ${formatTime(end)}${ev.location ? ` · ${ev.location}` : ''}`;

  const place = open
    ? {
        top: pct(p.top),
        minHeight: `calc(${pct(height)} - ${gap}px)`,
        ...(alignRight ? { right: '3px' } : { left: '3px' }),
        width: `max(calc(100% - 6px), 250px)`,
      }
    : {
        top: pct(p.top),
        height: `calc(${pct(height)} - ${gap}px)`,
        left: `calc(${(p.col / p.cols) * 100}% + 3px)`,
        width: `calc(${100 / p.cols}% - 6px)`,
      };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      className={`ev ${compact && !open ? 'compact' : ''} ${deadline ? 'deadline' : ''} ${end < now ? 'past' : ''} ${fresh ? 'fresh' : ''} ${open ? 'expanded' : ''}`}
      style={{ ['--c' as string]: colorOf(ev), ...place }}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      onClick={(e) => {
        if ((e.target as Element).closest('a, .ev-edit')) return;
        onToggle();
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        onEdit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) (e.ctrlKey || e.metaKey ? onEdit : onToggle)();
      }}
      title={open ? undefined : `${ev.title}\n${meta}\nClick to open · double-click to edit`}
    >
      {deadline && compact && !open && <Icon name="flag" className="icon flag" />}
      <span className="ev-title">{ev.title}</span>
      {open ? <EventDetails ev={ev} onEdit={onEdit} /> : <span className="ev-meta">{compact && !deadline ? formatTime(start) : meta}</span>}
    </div>
  );
}

/** The read-only inside of an opened card: everything the event holds, nothing to type into. */
function EventDetails({ ev, onEdit }: { ev: CalendarEvent; onEdit: () => void }) {
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const url = /^https?:\/\/\S+$/.test(ev.location.trim()) ? ev.location.trim() : null;
  return (
    <div className="ev-details">
      <div className="row">
        <Icon name={ev.kind === 'deadline' ? 'flag' : 'clock'} />
        <span>{formatWhen(start, end, ev.allDay, ev.kind === 'deadline')}</span>
      </div>
      {ev.repeatLabel && (
        <div className="row">
          <Icon name="repeat" />
          <span>{ev.repeatLabel}</span>
        </div>
      )}
      {ev.location && (
        <div className="row">
          <Icon name="pin" />
          {url ? (
            <a href={url} target="_blank" rel="noreferrer">
              {url.replace(/^https?:\/\//, '').slice(0, 40)}
            </a>
          ) : (
            <span>{ev.location}</span>
          )}
        </div>
      )}
      {ev.description && (
        <div className="row notes">
          <Icon name="note" />
          <span>{ev.description}</span>
        </div>
      )}
      <div className="ev-foot">
        {sourceLabel(ev.externalSource) && <span className="src">from {sourceLabel(ev.externalSource)}</span>}
        <button type="button" className="ev-edit" onClick={onEdit}>
          <Icon name="edit" /> Edit
        </button>
      </div>
    </div>
  );
}

const DRAG_STEP = 15; // minutes; a drag snaps to quarter hours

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
