/**
 * A small month to click a day in. Used by the When picker and by "repeat until".
 * Month and year move with the arrows, the mouse wheel or a touchpad (a month per notch or swipe), and a
 * sideways swipe with a finger or the mouse.
 */
import { useRef, useState } from 'react';
import { addDays, formatMonthYear, formatWeekday, sameDay, startOfMonth, startOfWeek } from '../lib/dates';
import { Icon } from './Icon';

export function MonthGrid({
  value,
  now,
  onPick,
  min,
}: {
  value: Date | null;
  now: Date;
  onPick: (d: Date) => void;
  /** Days before this are shown faded and cannot be picked. */
  min?: Date;
}) {
  const [month, setMonth] = useState(() => startOfMonth(value ?? now));
  const move = (months: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + months, 1));
  const cells = Array.from({ length: 42 }, (_, i) => addDays(startOfWeek(month), i));
  const minDay = min && new Date(min.getFullYear(), min.getMonth(), min.getDate());
  // Touchpads send dozens of small wheel events per gesture: add them up, one month per 60 px, then rest.
  const wheel = useRef({ sum: 0, until: 0 });
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false); // the click that ends a swipe must not also pick a day

  return (
    <div
      className="mgrid"
      onWheel={(e) => {
        const w = wheel.current;
        const now = performance.now();
        if (now < w.until) return;
        w.sum += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(w.sum) < 60 && e.deltaMode === 0) return;
        move(w.sum > 0 ? 1 : -1);
        w.sum = 0;
        w.until = now + 220;
      }}
      onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 50 && Math.abs(e.clientY - s.y) < 40) {
          swiped.current = true;
          move(dx < 0 ? 1 : -1);
        }
      }}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.stopPropagation();
      }}
      onPointerCancel={() => (swipe.current = null)}
    >
      <div className="mgrid-head">
        <button type="button" aria-label="Previous year" onClick={() => move(-12)}>
          <Icon name="prev" />
          <Icon name="prev" className="icon second" />
        </button>
        <button type="button" aria-label="Previous month" onClick={() => move(-1)}>
          <Icon name="prev" />
        </button>
        <span>{formatMonthYear(month)}</span>
        <button type="button" aria-label="Next month" onClick={() => move(1)}>
          <Icon name="next" />
        </button>
        <button type="button" aria-label="Next year" onClick={() => move(12)}>
          <Icon name="next" />
          <Icon name="next" className="icon second" />
        </button>
      </div>
      <div className="mgrid-days">
        {cells.slice(0, 7).map((d) => (
          <span key={`h${d.getDay()}`} className="dow">
            {formatWeekday(d).slice(0, 2)}
          </span>
        ))}
        {cells.map((d) => (
          <button
            type="button"
            key={d.toISOString()}
            disabled={!!minDay && d < minDay}
            className={`${d.getMonth() !== month.getMonth() ? 'out' : ''} ${sameDay(d, now) ? 'today' : ''} ${value && sameDay(d, value) ? 'on' : ''}`}
            onClick={() => onPick(d)}
          >
            {d.getDate()}
          </button>
        ))}
      </div>
    </div>
  );
}
