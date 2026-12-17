/**
 * Picking a time without typing: day chips for the next week, a month to click in, and four
 * scrollable columns (start hour and minute, end hour and minute). Every click updates the event
 * right away; the panel stays open until the When field is left.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSwipe } from '../lib/gestures';
import { addDays, addMinutes, defaultStart, formatWeekday, sameDay, startOfDay } from '../lib/dates';
import { MonthGrid } from './MonthGrid';

interface Props {
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  deadline: boolean;
  now: Date;
  onChange: (start: Date, end: Date, allDay: boolean) => void;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const DURATIONS: [string, number][] = [
  ['15 min', 15],
  ['30 min', 30],
  ['1 h', 60],
  ['1½ h', 90],
  ['2 h', 120],
  ['3 h', 180],
  ['8 h', 480],
];

export function WhenPicker({ start, end, allDay, deadline, now, onChange }: Props) {
  const s = start ?? defaultStart(now);
  const e = end && start ? end : addMinutes(s, 60);
  const duration = Math.max(0, e.getTime() - s.getTime());

  const setDay = (day: Date) => {
    if (allDay) {
      const span = Math.round((startOfDay(e).getTime() - startOfDay(s).getTime()) / 86_400_000);
      onChange(startOfDay(day), addDays(startOfDay(day), span), true);
      return;
    }
    const ns = new Date(day);
    ns.setHours(s.getHours(), s.getMinutes(), 0, 0);
    onChange(ns, deadline ? ns : new Date(ns.getTime() + duration), false);
  };
  const setStartTime = (h: number, m: number) => {
    const ns = new Date(s);
    ns.setHours(h, m, 0, 0);
    onChange(ns, deadline ? ns : new Date(ns.getTime() + duration), false);
  };
  const setEndTime = (h: number, m: number) => {
    let ne = new Date(s);
    ne.setHours(h, m, 0, 0);
    if (ne <= s) ne = addDays(ne, 1); // 22:00 – 01:00 ends the next day
    onChange(s, ne, false);
  };

  const today = startOfDay(now);
  // The chips start today; a sideways swipe on them shows the next or previous week.
  const [weeks, setWeeks] = useState(0);
  const chipsRef = useRef<HTMLDivElement>(null);
  const swipeChips = useSwipe({ onSwipe: (d) => setWeeks((w) => Math.max(0, w + d)), live: chipsRef, mouse: true });
  const chips = Array.from({ length: 8 }, (_, i) => addDays(today, i + weeks * 7));

  return (
    <div className="picker" onMouseDown={(ev) => ev.preventDefault() /* keep focus in the When field */}>
      <div className="picker-days swipe-x" ref={chipsRef} {...swipeChips}>
        {chips.map((d, i) => (
          <button type="button" key={i} className={sameDay(d, s) && start ? 'on' : ''} onClick={() => setDay(d)}>
            <small>{weeks === 0 && i === 0 ? 'Today' : weeks === 0 && i === 1 ? 'Tmrw' : formatWeekday(d)}</small>
            <b>{d.getDate()}</b>
          </button>
        ))}
      </div>
      <div className="picker-body">
        <MonthGrid value={start ? s : null} now={now} onPick={setDay} />
        {!allDay && (
          <div className="picker-times">
            <div className="picker-cols">
              <TimeColumn label={deadline ? 'Due' : 'Start'} values={HOURS} value={s.getHours()} onPick={(h) => setStartTime(h, s.getMinutes())} />
              <TimeColumn label="" values={MINUTES} value={s.getMinutes()} onPick={(m) => setStartTime(s.getHours(), m)} />
              {!deadline && (
                <>
                  <span className="picker-dash">–</span>
                  <TimeColumn label="End" values={HOURS} value={e.getHours()} onPick={(h) => setEndTime(h, e.getMinutes())} />
                  <TimeColumn label="" values={MINUTES} value={e.getMinutes()} onPick={(m) => setEndTime(e.getHours(), m)} />
                </>
              )}
            </div>
            {!deadline && (
              <div className="picker-durations">
                {DURATIONS.map(([label, min]) => (
                  <button
                    type="button"
                    key={label}
                    className={duration === min * 60_000 ? 'on' : ''}
                    onClick={() => onChange(s, addMinutes(s, min), false)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="picker-keys" aria-hidden="true">
        <kbd>↑</kbd> earlier <kbd>↓</kbd> later {allDay ? '(a day)' : '(15 min)'}
        {!allDay && !deadline && (
          <>
            {' · '}
            <kbd>Shift</kbd> end
          </>
        )}
        {' · '}
        <kbd>PgUp</kbd> <kbd>PgDn</kbd> day
      </div>
    </div>
  );
}

/**
 * One column of numbers that works like a wheel: whatever stops in the middle band is chosen. It can be
 * scrolled with a mouse wheel (one notch = one step), a touchpad, a finger (with momentum), dragged with
 * the mouse, or a number can simply be clicked.
 */
function TimeColumn({ label, values, value, onPick }: { label: string; values: number[]; value: number; onPick: (v: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Minutes not on the 5-minute grid (14:37) still highlight the nearest one.
  const index = values.reduce((best, v, i) => (Math.abs(v - value) < Math.abs(values[best] - value) ? i : best), 0);
  const live = useRef({ index, onPick, values });
  live.current = { index, onPick, values };
  const drag = useRef<{ y: number; top: number; moved: boolean } | null>(null);
  const settleTimer = useRef(0);
  const placed = useRef(false);

  const rowHeight = () => list.current?.querySelector('button')?.offsetHeight ?? 30;
  const indexAtCentre = () => {
    const el = list.current;
    if (!el) return live.current.index;
    return Math.max(0, Math.min(live.current.values.length - 1, Math.round(el.scrollTop / rowHeight())));
  };
  const choose = (i: number) => {
    if (i !== live.current.index) live.current.onPick(live.current.values[i]);
  };

  // Keep the chosen number in the middle when it changes from outside (a chip, the text, the keyboard).
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || drag.current) return;
    const top = index * rowHeight();
    if (Math.abs(el.scrollTop - top) < 2) return;
    el.scrollTo({ top, behavior: placed.current ? 'smooth' : 'auto' });
    placed.current = true;
  }, [index]);

  // A mouse wheel moves one step per notch. Touchpads send small deltas and scroll natively (snapping).
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 50;
      if (!notch) return;
      e.preventDefault();
      const i = Math.max(0, Math.min(live.current.values.length - 1, live.current.index + Math.sign(e.deltaY)));
      choose(i);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="tcol">
      <span className="tcol-label">{label}</span>
      <div className="tcol-wheel">
        <div
          className="tcol-list"
          ref={list}
          onScroll={() => {
            if (drag.current) return;
            window.clearTimeout(settleTimer.current);
            // Scrolling has stopped (momentum and snapping included): take the number in the middle.
            settleTimer.current = window.setTimeout(() => choose(indexAtCentre()), 140);
          }}
          onPointerDown={(e) => {
            if (e.pointerType !== 'mouse' || e.button !== 0 || !list.current) return;
            drag.current = { y: e.clientY, top: list.current.scrollTop, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            const el = list.current;
            if (!d || !el) return;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.abs(dy) > 3) {
              d.moved = true;
              el.setPointerCapture(e.pointerId);
              el.classList.add('grabbing');
            }
            if (d.moved) el.scrollTop = d.top - dy;
          }}
          onPointerUp={() => {
            const d = drag.current;
            const el = list.current;
            drag.current = null;
            if (!d?.moved || !el) return;
            el.classList.remove('grabbing');
            const i = indexAtCentre();
            el.scrollTo({ top: i * rowHeight(), behavior: 'smooth' });
            choose(i);
          }}
          onPointerCancel={() => {
            drag.current = null;
            list.current?.classList.remove('grabbing');
          }}
        >
          {values.map((v, i) => (
            <button type="button" tabIndex={-1} key={v} className={i === index ? 'on' : ''} onClick={() => choose(i)}>
              {String(v).padStart(2, '0')}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
