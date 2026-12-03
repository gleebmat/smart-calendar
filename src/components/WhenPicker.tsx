/**
 * Picking a time without typing: day chips for the next week, a month to click in, and four
 * scrollable columns (start hour and minute, end hour and minute). Every click updates the event
 * right away; the panel stays open until the When field is left.
 */
import { useLayoutEffect, useRef } from 'react';
import { addDays, addMinutes, formatWeekday, sameDay, startOfDay } from '../lib/dates';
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
  const chips = Array.from({ length: 8 }, (_, i) => addDays(today, i));

  return (
    <div className="picker" onMouseDown={(ev) => ev.preventDefault() /* keep focus in the When field */}>
      <div className="picker-days">
        {chips.map((d, i) => (
          <button type="button" key={i} className={sameDay(d, s) && start ? 'on' : ''} onClick={() => setDay(d)}>
            <small>{i === 0 ? 'Today' : i === 1 ? 'Tmrw' : formatWeekday(d)}</small>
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
    </div>
  );
}

/** One scrollable column of numbers. The chosen one is kept in view; the wheel scrolls as usual. */
function TimeColumn({ label, values, value, onPick }: { label: string; values: number[]; value: number; onPick: (v: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Minutes not on the 5-minute grid (14:37) still highlight the nearest one.
  const nearest = values.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), values[0]);
  useLayoutEffect(() => {
    const el = list.current;
    const on = el?.querySelector<HTMLElement>('.on');
    if (!el || !on) return;
    const target = on.offsetTop - el.clientHeight / 2 + on.offsetHeight / 2;
    if (Math.abs(el.scrollTop - target) > on.offsetHeight) el.scrollTo({ top: target, behavior: 'smooth' });
  }, [nearest]);
  return (
    <div className="tcol">
      <span className="tcol-label">{label}</span>
      <div className="tcol-list" ref={list}>
        {values.map((v) => (
          <button type="button" key={v} className={v === nearest ? 'on' : ''} onClick={() => onPick(v)}>
            {String(v).padStart(2, '0')}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The next full hour, or 9:00 tomorrow late in the evening. */
function defaultStart(now: Date): Date {
  const d = new Date(now);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  if (d.getHours() >= 21 || d.getHours() < 7) {
    const t = addDays(startOfDay(now), d.getHours() < 7 && sameDay(d, now) ? 0 : 1);
    t.setHours(9);
    return t;
  }
  return d;
}
