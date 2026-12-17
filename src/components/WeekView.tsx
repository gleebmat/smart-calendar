import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEscape } from '../lib/escape';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  addDays, addMinutes, DAY_MS, formatTime, formatWeekday, formatWhen, minutesOfDay, sameDay, startOfDay, startOfWeek,
} from '../lib/dates';
import type { CalendarEvent } from '../lib/model';
import { colorOf } from '../lib/model';
import { QUICK_ADD_KEYS } from '../lib/platform';
import { sourceLabel } from '../lib/subscriptions';
import { savedHour, usePinchHours, usePullToSync, useSwipe } from '../lib/gestures';
import { DeleteMenu } from './DeleteMenu';
import type { DeleteAt } from './DeleteMenu';
import { Icon } from './Icon';

interface Props {
  /** The days to show: one, three or seven. */
  days: Date[];
  events: CalendarEvent[];
  now: Date;
  freshId: string | null;
  /** Which way the last move went, for the slide-in. */
  slide: 'next' | 'prev' | null;
  /** A day on screen that was just picked: its column lights up (n counts the picks, to replay it). */
  flash: { day: string; n: number } | null;
  /** A sideways swipe with a finger: 1 = forward, -1 = back. */
  onSwipe: (dir: 1 | -1) => void;
  /** A day picked in the week strip (shown when fewer than seven days are on screen). */
  onPickDay: (d: Date) => void;
  /** Double click, or the Edit button of an opened card. */
  onOpen: (ev: CalendarEvent) => void;
  onSlot: (slot: { start: Date; end: Date; allDay: boolean }) => void;
  /** An event was deleted from its quick menu: the message to show, and an undo if there is one. */
  onDeleted: (message: string, undo: (() => Promise<void>) | null) => void;
  /** Pull down at the top (phone): sync everything. */
  onSync?: () => Promise<unknown>;
}

interface Placed {
  ev: CalendarEvent;
  top: number; // minutes from midnight
  bottom: number;
  col: number;
  cols: number;
}

const MIN_MINUTES = 26; // the shortest card still shows one line

export function WeekView({ days, events, now, freshId, slide, flash, onSwipe, onPickDay, onOpen, onSlot, onDeleted, onSync }: Props) {
  // The quick delete menu: right-click or long press on an event, Delete on a focused one, or Delete
  // in its card.
  const [delAt, setDelAt] = useState<DeleteAt | null>(null);
  const askDelete = (ev: CalendarEvent, x: number, y: number) => {
    setExpanded(null);
    setDelAt({ ev, x, y });
  };
  const askDeleteAt = (ev: CalendarEvent, el: Element) => {
    const r = el.getBoundingClientRect();
    askDelete(ev, r.left + 8, r.top + Math.min(r.height, 40));
  };
  const first = days[0];
  const scroller = useRef<HTMLDivElement>(null);
  // A sideways swipe with a finger moves to the next or previous days; up and down scrolls as usual.
  const swipe = useSwipe({ onSwipe });
  // Two fingers change how tall an hour is; pulling down at the top syncs.
  const host = useRef<HTMLElement>(null);
  const spinner = useRef<HTMLDivElement>(null);
  const mountKey = `${first.toDateString()}-${days.length}`;
  usePinchHours(scroller, host, mountKey);
  usePullToSync(scroller, spinner, onSync ?? (async () => undefined), mountKey);
  const hourSaved = savedHour();
  /** The kind of pointer that pressed last: a mouse click edits, a tap opens the card. */
  const pointer = useRef<string>('mouse');

  // Start the day at 07:30, or earlier if something happens before that in the days shown.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const until = addDays(first, days.length);
    const timed = events.filter((e) => !e.allDay && new Date(e.start) >= first && new Date(e.start) < until);
    const earliest = Math.min(7.5 * 60, ...timed.map((e) => minutesOfDay(new Date(e.start)) - 30));
    const hour = parseFloat(getComputedStyle(el).getPropertyValue('--hour')) || 52;
    el.style.scrollBehavior = 'auto';
    el.scrollTop = (Math.max(0, earliest) / 60) * hour;
    el.style.scrollBehavior = '';
    // only when the days change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first.getTime(), days.length]);

  // With a mouse: resting on an event opens its card in place (read only), leaving closes it, a click
  // edits. With a finger: a tap opens the card, its Edit button edits. Esc or a click elsewhere closes.
  const [expanded, setExpanded] = useState<string | null>(null);
  const hoverTimer = useRef(0);
  // Instant both ways: the card is there the moment the mouse is on the event, and gone the moment it
  // leaves (unless it moves into the card itself).
  const hoverIn = (id: string, at?: { top: number; left: number }) => {
    window.clearTimeout(hoverTimer.current);
    if (expanded === id) return;
    if (at) setPopAt(at);
    setExpanded(id);
  };
  const hoverOut = (e?: React.PointerEvent) => {
    window.clearTimeout(hoverTimer.current);
    const to = e?.relatedTarget as Element | null;
    if (to && typeof to.closest === 'function' && to.closest('.ev.expanded, .chip-pop, .chip-ev.open')) return;
    setExpanded(null);
  };
  const hoverStay = () => window.clearTimeout(hoverTimer.current);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  // All-day chips open a small card below them, placed on the screen (the header row clips its children).
  const [popAt, setPopAt] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  useEffect(() => {
    if (!expanded) return;
    const close = (e: Event) => {
      if (!(e.target as Element).closest?.('.ev.expanded, .chip-pop')) setExpanded(null);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [expanded]);
  useEscape(!!expanded, () => setExpanded(null));
  const toggle = (id: string) => setExpanded((cur) => (cur === id ? null : id));
  const edit = (ev: CalendarEvent) => {
    window.clearTimeout(hoverTimer.current);
    setExpanded(null);
    onOpen(ev);
  };

  const perDay = useMemo(() => days.map((d) => layoutDay(d, events)), [days, events]);
  const allDay = useMemo(() => days.map((d) => events.filter((e) => isAllDayOn(e, d))), [days, events]);
  const weekHasEvents = perDay.some((d) => d.length) || allDay.some((d) => d.length);

  return (
    <main
      className={`week days-${days.length} ${slide ? `slide-${slide}` : ''}`}
      key={mountKey}
      ref={host}
      style={{ ['--days' as string]: days.length, ...(hourSaved ? { ['--hour' as string]: `${hourSaved}px` } : {}) }}
    >
      {onSync && (
        <div className="pull-spinner" ref={spinner} aria-hidden="true">
          <Icon name="sync" />
        </div>
      )}
      {days.length < 7 && <DayStrip days={days} events={events} now={now} onPick={onPickDay} />}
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
                  data-day={i}
                  data-at={days[i].getTime()}
                  style={{ ['--c' as string]: colorOf(ev) }}
                  title={ev.title}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'mouse' || e.buttons) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    hoverIn(ev.id, { top: r.bottom - 1, left: Math.max(8, Math.min(r.left, window.innerWidth - 280)) });
                  }}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && hoverOut(e)}
                  onPointerDown={(e) => (pointer.current = e.pointerType)}
                  onFocus={(e) => {
                    // With the keyboard (arrows, Tab) the card shows as it would under the mouse.
                    if (!e.currentTarget.matches(':focus-visible')) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    hoverIn(ev.id, { top: r.bottom - 1, left: Math.max(8, Math.min(r.left, window.innerWidth - 280)) });
                  }}
                  onBlur={(e) => !(e.relatedTarget as Element | null)?.closest?.('.chip-pop') && expanded === ev.id && setExpanded(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      edit(ev);
                    } else if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.preventDefault();
                      askDeleteAt(ev, e.currentTarget);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    askDelete(ev, e.clientX, e.clientY);
                  }}
                  onClick={(e) => {
                    if (pointer.current === 'mouse' || e.detail === 0) return edit(ev);
                    const r = e.currentTarget.getBoundingClientRect();
                    setPopAt({ top: r.bottom - 1, left: Math.max(8, Math.min(r.left, window.innerWidth - 280)) });
                    toggle(ev.id);
                  }}
                >
                  {ev.kind === 'deadline' && <Icon name="flag" className="icon flag" />}
                  {ev.title}
                </button>
                {expanded === ev.id && (
                  <div className="chip-pop" style={{ ['--c' as string]: colorOf(ev), ...popAt }} onPointerEnter={hoverStay} onPointerLeave={(e) => e.pointerType === 'mouse' && hoverOut(e)}>
                    <b className="ev-title">{ev.title}</b>
                    <EventDetails ev={ev} onEdit={() => edit(ev)} onDelete={(el) => askDeleteAt(ev, el)} />
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div
        className="week-scroll swipe-x"
        ref={scroller}
        {...swipe}
      >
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
              flash={flash?.day === d.toDateString() ? flash.n : 0}
              alignRight={days.length === 7 ? i >= 5 : i >= days.length / 2}
              placed={perDay[i]}
              now={now}
              freshId={freshId}
              expanded={expanded}
              onToggle={toggle}
              onHoverIn={hoverIn}
              onHoverOut={hoverOut}
              onEdit={edit}
              onDelete={askDelete}
              onSlot={onSlot}
            />
          ))}
        </div>
        {!weekHasEvents && (
          <div className="week-empty">
            <h3>Nothing planned {days.length === 7 ? 'this week' : days.length === 1 ? 'this day' : 'these days'}</h3>
            <div className="keys">
              <kbd>{QUICK_ADD_KEYS[0]}</kbd>+<kbd>{QUICK_ADD_KEYS[1]}</kbd>
            </div>
            <p>Select any text with a date in it, in any app, and press the shortcut. Or click a free slot, or drag over the hours you need.</p>
          </div>
        )}
      </div>
      {delAt && <DeleteMenu at={delAt} onClose={() => setDelAt(null)} onDone={onDeleted} />}
    </main>
  );
}

/** Pixels kept free on the left of each day, so a busy time can still be clicked or dragged over. */
const FREE = 18;

function DayColumn({
  day, index, flash, alignRight, placed, now, freshId, expanded, onToggle, onHoverIn, onHoverOut, onEdit, onDelete, onSlot,
}: {
  day: Date;
  index: number;
  flash: number;
  alignRight: boolean;
  placed: Placed[];
  now: Date;
  freshId: string | null;
  expanded: string | null;
  onToggle: (id: string) => void;
  onHoverIn: (id: string) => void;
  onHoverOut: () => void;
  onEdit: (ev: CalendarEvent) => void;
  onDelete: (ev: CalendarEvent, x: number, y: number) => void;
  onSlot: Props['onSlot'];
}) {
  const [ghost, setGhost] = useState<number | null>(null); // minutes, while hovering a free spot
  // While dragging: the minute the drag started at and where the pointer is now.
  const [drag, setDrag] = useState<{ from: number; to: number; moved: boolean; y: number } | null>(null);
  // A finger scrolls the calendar, so on touch screens a tap (not a drag) makes the slot.
  const tap = useRef<{ x: number; y: number } | null>(null);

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
      data-day={index}
      className={`day-col ${isToday ? 'today' : ''} ${isWeekend(day) ? 'weekend' : ''} ${drag?.moved ? 'dragging' : ''}`}
      style={{ ['--i' as string]: index }}
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || e.button !== 0) return;
        if (e.pointerType !== 'mouse') {
          tap.current = { x: e.clientX, y: e.clientY };
          return;
        }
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
        if (e.pointerType === 'mouse') setGhost(e.target === e.currentTarget ? minutesAt(e.clientY, e.currentTarget, 30) : null);
      }}
      onPointerUp={(e) => {
        const t = tap.current;
        tap.current = null;
        if (t && e.target === e.currentTarget && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) {
          const start = addMinutes(day, minutesAt(e.clientY, e.currentTarget, 30));
          onSlot({ start, end: addMinutes(start, 60), allDay: false });
          return;
        }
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
      onPointerCancel={() => {
        setDrag(null);
        tap.current = null;
      }}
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
          alignRight={alignRight}
          onToggle={() => onToggle(p.ev.id)}
          onHoverIn={() => !drag && onHoverIn(p.ev.id)}
          onHoverOut={onHoverOut}
          onEdit={() => onEdit(p.ev)}
          onDelete={(x, y) => onDelete(p.ev, x, y)}
        />
      ))}
      {flash > 0 && <span key={flash} className="col-flash" aria-hidden />}
      {isToday && <div className="now-line" style={{ top: pct(minutesOfDay(now)) }} />}
    </div>
  );
}

// The card under the mouse (or the keyboard) is always in front: each one raised goes above the last.
// A card that is still shrinking back keeps its place until it is done, behind the newer one.
let topZ = 40;
function raise(el: HTMLElement) {
  if (topZ > 100000) topZ = 40;
  el.style.zIndex = String(++topZ);
}
function lower(el: HTMLElement) {
  if (el.matches(':hover, :focus-visible') || el.getAttribute('aria-expanded') === 'true') return;
  if (el.getAnimations().some((a) => a.playState === 'running' && a.effect instanceof KeyframeEffect && a.effect.target === el)) return;
  el.style.zIndex = '';
}

function EventCard({
  p, now, fresh, open, alignRight, onToggle, onHoverIn, onHoverOut, onEdit, onDelete,
}: {
  p: Placed;
  now: Date;
  fresh: boolean;
  open: boolean;
  alignRight: boolean;
  onToggle: () => void;
  onHoverIn: () => void;
  onHoverOut: () => void;
  onEdit: () => void;
  /** Opens the quick delete menu at this point on the screen. */
  onDelete: (x: number, y: number) => void;
}) {
  const { ev } = p;
  const pointer = useRef<string>('mouse');
  const box = useRef<HTMLDivElement>(null);
  // Where the card was in the last frame. When it opens or closes, it grows (or shrinks) from there to
  // its new place in one smooth step, instead of jumping to the new size.
  const last = useRef<{ left: number; top: number; width: number; height: number; padding: string } | null>(null);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const now = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight, padding: getComputedStyle(el).padding };
    const from = last.current;
    last.current = now;
    if (wasOpen.current === open || !from) return;
    wasOpen.current = open;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (from.width === now.width && from.height === now.height && from.left === now.left) return;
    el.style.overflow = 'hidden';
    // Opening: in front at once. Shrinking back: keeps its place in the stack, so the card the mouse is on
    // now (raised later, so higher) stays in front of it.
    if (open) raise(el);
    const a = el.animate(
      [
        { left: `${from.left}px`, width: `${from.width}px`, height: `${from.height}px`, padding: from.padding },
        { left: `${now.left}px`, width: `${now.width}px`, height: `${now.height}px`, padding: now.padding },
      ],
      { duration: open ? 240 : 170, easing: 'cubic-bezier(.2, .8, .2, 1)' },
    );
    const done = () => {
      el.style.overflow = '';
      lower(el);
      if (box.current) {
        const b = box.current;
        last.current = { left: b.offsetLeft, top: b.offsetTop, width: b.offsetWidth, height: b.offsetHeight, padding: getComputedStyle(b).padding };
      }
    };
    a.onfinish = done;
    a.oncancel = done;
  });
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
        // A free strip on the left of the day stays clickable, to add another event at a busy time.
        left: `calc(${FREE}px + (100% - ${FREE}px) * ${p.col / p.cols} + 2px)`,
        width: `calc((100% - ${FREE}px) / ${p.cols} - 4px)`,
      };

  return (
    <div
      ref={box}
      role="button"
      tabIndex={0}
      aria-expanded={open}
      className={`ev ${compact && !open ? 'compact' : ''} ${deadline ? 'deadline' : ''} ${end < now ? 'past' : ''} ${fresh ? 'fresh' : ''} ${open ? 'expanded' : ''}`}
      style={{ ['--c' as string]: colorOf(ev), ...place }}
      onPointerMove={onMove}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse' || e.buttons) return;
        raise(e.currentTarget);
        onHoverIn();
      }}
      onPointerLeave={(e) => {
        onLeave(e);
        const el = e.currentTarget;
        setTimeout(() => lower(el), 400);
        if (e.pointerType === 'mouse') onHoverOut();
      }}
      onPointerDown={(e) => (pointer.current = e.pointerType)}
      onClick={(e) => {
        if ((e.target as Element).closest('a, .ev-edit')) return;
        if (pointer.current === 'mouse') onEdit();
        else onToggle();
      }}
      onKeyDown={(e) => {
        // Enter edits, Space shows the card.
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter') onEdit();
        else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          onDelete(r.left + 8, r.top + Math.min(r.height, 40));
        } else if (e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onDelete(e.clientX, e.clientY);
      }}
      onFocus={(e) => {
        if (!e.currentTarget.matches(':focus-visible')) return;
        raise(e.currentTarget);
        onHoverIn();
      }}
      onBlur={(e) => {
        // Moving on with the keyboard closes the card (unless the focus went into it, to its Edit button).
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHoverOut();
      }}
      aria-label={`${ev.title}, ${meta}`}
      data-start={new Date(ev.start).getTime()}
      data-end={new Date(ev.end).getTime()}
    >
      {deadline && compact && !open && <Icon name="flag" className="icon flag" />}
      <span className="ev-title">{ev.title}</span>
      {open ? (
        <EventDetails
          ev={ev}
          onEdit={onEdit}
          onDelete={(el) => {
            const r = el.getBoundingClientRect();
            onDelete(r.left, r.bottom + 4);
          }}
        />
      ) : <span className="ev-meta">{compact && !deadline ? formatTime(start) : meta}</span>}
    </div>
  );
}

/** The read-only inside of an opened card: everything the event holds, nothing to type into. */
function EventDetails({ ev, onEdit, onDelete }: { ev: CalendarEvent; onEdit: () => void; onDelete: (from: Element) => void }) {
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
        <button
          type="button"
          className="ev-edit ev-del"
          aria-label="Delete"
          title="Delete"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(e.currentTarget);
          }}
        >
          <Icon name="trash" />
        </button>
        <button type="button" className="ev-edit" onClick={onEdit}>
          <Icon name="edit" /> Edit
        </button>
      </div>
    </div>
  );
}

/** The week around the days shown, as a strip of chips: tap one to go there. Dots mark busy days. */
function DayStrip({ days, events, now, onPick }: { days: Date[]; events: CalendarEvent[]; now: Date; onPick: (d: Date) => void }) {
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(days[0]), i));
  const shown = (d: Date) => days.some((x) => sameDay(x, d));
  const busy = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) set.add(startOfDay(new Date(e.start)).toDateString());
    return set;
  }, [events]);
  // A sideways swipe on the strip moves a week.
  const stripRef = useRef<HTMLDivElement>(null);
  const swipe = useSwipe({ onSwipe: (dir) => onPick(addDays(days[0], dir * 7)), live: stripRef, mouse: true });
  return (
    <div className="day-strip swipe-x" role="tablist" aria-label="Days of this week" ref={stripRef} {...swipe}>
      {week.map((d) => (
        <button
          key={d.toISOString()}
          type="button"
          role="tab"
          aria-selected={shown(d)}
          className={`${shown(d) ? 'on' : ''} ${sameDay(d, now) ? 'today' : ''}`}
          onClick={() => onPick(d)}
        >
          <small>{formatWeekday(d).slice(0, 2)}</small>
          <b>{d.getDate()}</b>
          <i className={busy.has(d.toDateString()) ? 'dot' : ''} />
        </button>
      ))}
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
