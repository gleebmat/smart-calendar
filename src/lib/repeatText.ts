/** A repeat rule in words, for the card and the event details: "Weekly on Mon–Fri until 31 Mar 2027". */
import type { Repeat } from '../parser';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function describeRepeat(r: Repeat, start: Date): string {
  let s: string;
  if (r.freq === 'daily') s = r.interval > 1 ? `Every ${r.interval} days` : 'Daily';
  else if (r.freq === 'yearly')
    s = `${r.interval > 1 ? `Every ${r.interval} years` : 'Yearly'} on ${start.getDate()} ${start.toLocaleString('en-GB', { month: 'short' })}`;
  else if (r.freq === 'monthly') s = `${r.interval > 1 ? `Every ${r.interval} months` : 'Monthly'} on the ${ordinal(start.getDate())}`;
  else {
    const days = r.days.length ? r.days : [start.getDay()];
    s = `${r.interval > 1 ? `Every ${r.interval} weeks` : 'Weekly'} on ${dayList(days)}`;
  }
  if (r.until) s += ` until ${dateFmt.format(r.until)}`;
  if (r.count) s += `, ${r.count} times`;
  return s;
}

/** Mon, Tue, Wed, Thu, Fri -> "Mon–Fri"; Mon, Thu -> "Mon and Thu". */
export function dayList(days: number[]): string {
  const order = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const idx = order.map((d) => (d + 6) % 7);
  const run = idx.length > 2 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (run) return `${DAY[order[0]]}–${DAY[order[order.length - 1]]}`;
  const names = order.map((d) => DAY[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}
