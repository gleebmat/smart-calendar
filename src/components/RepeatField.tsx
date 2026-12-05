/**
 * The Repeat row: Never / Daily / Weekly / Monthly / Yearly, the weekdays for weekly, and an end.
 * Made for things like working hours: Weekly, Mon–Fri, for 3 months.
 */
import { useState } from 'react';
import type { Repeat } from '../parser';
import { addDays, startOfDay } from '../lib/dates';
import { describeRepeat } from '../lib/repeatText';
import { MonthGrid } from './MonthGrid';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']; // Monday first
const ENDS: [string, (start: Date) => Date | null][] = [
  ['No end', () => null],
  ['1 month', (s) => monthsAfter(s, 1)],
  ['3 months', (s) => monthsAfter(s, 3)],
  ['6 months', (s) => monthsAfter(s, 6)],
  ['End of year', (s) => new Date(s.getFullYear(), 11, 31, 23, 59, 59, 999)],
];
// Yearly things (birthdays, anniversaries) run for years, not months.
const YEARLY_ENDS: [string, (start: Date) => Date | null][] = [
  ['No end', () => null],
  ['5 years', (s) => monthsAfter(s, 5 * 12)],
  ['10 years', (s) => monthsAfter(s, 10 * 12)],
];

export function RepeatField({
  value,
  start,
  now,
  onChange,
}: {
  value: Repeat | null;
  start: Date | null;
  now: Date;
  onChange: (r: Repeat | null) => void;
}) {
  const [pickEnd, setPickEnd] = useState(false);
  const base = start ?? now;
  const set = (patch: Partial<Repeat>) =>
    onChange({ freq: 'weekly', interval: 1, days: [], until: null, count: null, ...value, ...patch });

  const days = value?.days.length ? value.days : [base.getDay()];
  const toggleDay = (jsDay: number) => {
    const next = days.includes(jsDay) ? days.filter((d) => d !== jsDay) : [...days, jsDay];
    set({ days: next.length ? next : [jsDay] });
  };
  const endIs = (f: (s: Date) => Date | null) => {
    const a = f(base);
    return a === null ? !value?.until : !!value?.until && startOfDay(a).getTime() === startOfDay(value.until).getTime();
  };

  return (
    <div className="field repeat-field">
      <span className="field-label">Repeat</span>
      <div className="repeat-body">
        <div className="field-row">
          <div className="seg" role="radiogroup" aria-label="Repeat">
            {(['never', 'daily', 'weekly', 'monthly', 'yearly'] as const).map((f) => (
              <button
                type="button"
                key={f}
                className={(value?.freq ?? 'never') === f ? 'on' : ''}
                onClick={() => (f === 'never' ? onChange(null) : set({ freq: f, interval: 1, days: f === 'weekly' ? days : [] }))}
              >
                {f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          {value?.freq === 'weekly' && (
            <div className="weekdays" role="group" aria-label="Days">
              {LETTERS.map((l, i) => {
                const jsDay = (i + 1) % 7;
                return (
                  <button type="button" key={i} className={days.includes(jsDay) ? 'on' : ''} onClick={() => toggleDay(jsDay)}>
                    {l}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {value && (
          <>
            <div className="field-row ends">
              <span className="muted">Ends</span>
              {(value.freq === 'yearly' ? YEARLY_ENDS : ENDS).map(([label, f]) => (
                <button type="button" key={label} className={`chip ${endIs(f) ? 'on' : ''}`} onClick={() => set({ until: f(base), count: null })}>
                  {label}
                </button>
              ))}
              <button type="button" className={`chip ${pickEnd ? 'on' : ''}`} onClick={() => setPickEnd((p) => !p)}>
                Pick date…
              </button>
            </div>
            {pickEnd && (
              <MonthGrid
                value={value.until}
                now={now}
                min={base}
                onPick={(d) => {
                  set({ until: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999), count: null });
                  setPickEnd(false);
                }}
              />
            )}
            <div className="repeat-summary">{describeRepeat(value, base)}</div>
          </>
        )}
      </div>
    </div>
  );
}

function monthsAfter(s: Date, n: number): Date {
  const d = new Date(s.getFullYear(), s.getMonth() + n, s.getDate(), 23, 59, 59, 999);
  return addDays(d, -1);
}
