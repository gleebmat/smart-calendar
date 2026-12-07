/**
 * The arrow keys, everywhere, so SMAC can be used without a mouse. Tab still works as always; arrows
 * are the quick way:
 *
 *  - In a row of choices (Event/Deadline, Repeat, colours, weekdays, ends, the day chips): ← → move.
 *    Where only one can be chosen (a radio group), moving also chooses, like any radio group.
 *  - In a list (deadlines, up next, calendars): ↑ ↓ move. In a month (the mini month, a date
 *    picker): all four arrows move by day and week.
 *  - Inside a card or panel, ↑ ↓ on a button or checkbox go to the control before or after it.
 *  - In the calendar: ↑ ↓ go to the event before or after (in time), ← → to the nearest event on the
 *    day before or after; past the first or last shown day the week changes. With nothing focused,
 *    ↓ or ↑ starts at the next event.
 *
 * Text fields keep their own arrows (the cursor, the When field's time, the suggestion lists).
 * Enter, Space and Esc are left to the controls themselves and to the Esc stack.
 */

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** A row of choices: ← → move; with `pick`, moving also chooses. */
const ROWS: { sel: string; pick: boolean }[] = [
  { sel: '[role="radiogroup"]', pick: true },
  { sel: '.seg', pick: true },
  { sel: '.weekdays, .ends, .picker-days, .picker-durations, [role="group"]', pick: false },
];
const LISTS = '.list, .cal-list, .prov-grid, .del-menu';
const GRIDS = '.mini-grid, .mgrid-days';
const SCOPES = '[role="dialog"], [role="menu"], .sidebar, .drawer';
const EVENTS = '.ev[role="button"], .chip-ev';

const visible = (el: Element) => (el as HTMLElement).getClientRects().length > 0;
const focusables = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => visible(el) && !el.closest('[inert]'));

/** Text the arrows belong to: the cursor moves in it. Checkboxes and buttons aren't text. */
function isText(el: HTMLElement): boolean {
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'range'].includes(type);
}

function go(to: HTMLElement | undefined, pick = false): boolean {
  if (!to) return false;
  to.focus({ preventScroll: false });
  to.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  if (pick && !to.classList.contains('on')) to.click();
  return true;
}

function inRow(t: HTMLElement, key: string): boolean | null {
  for (const { sel, pick } of ROWS) {
    const row = t.closest(sel);
    if (!row) continue;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return null;
    const items = focusables(row);
    const i = items.indexOf(t);
    if (i < 0) return null;
    const j = key === 'Home' ? 0 : key === 'End' ? items.length - 1 : i + (key === 'ArrowRight' ? 1 : -1);
    if (j < 0 || j >= items.length) return true; // at the end of the row: stay
    return go(items[j], pick);
  }
  return null;
}

function inList(t: HTMLElement, key: string): boolean | null {
  const list = t.closest(LISTS);
  if (!list || (key !== 'ArrowUp' && key !== 'ArrowDown')) return null;
  const items = focusables(list).filter((el) => !isText(el));
  const i = items.indexOf(t);
  if (i < 0) return null;
  const j = i + (key === 'ArrowDown' ? 1 : -1);
  if (j < 0 || j >= items.length) return null; // off the end: on to the next control
  return go(items[j]);
}

function inGrid(t: HTMLElement, key: string): boolean | null {
  const grid = t.closest(GRIDS);
  if (!grid || !t.matches('button')) return null;
  // Day buttons only (the weekday headers are spans); 7 to a week.
  const days = [...grid.querySelectorAll<HTMLButtonElement>(':scope > button')];
  const i = days.indexOf(t as HTMLButtonElement);
  if (i < 0) return null;
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[key];
  if (!step) return null;
  let j = i + step;
  while (days[j]?.disabled) j += Math.sign(step);
  if (j < 0 || j >= days.length) return true;
  return go(days[j]);
}

/** ↑ ↓ inside a card or panel: the control before or after, skipping the rest of a row of choices. */
function inScope(t: HTMLElement, key: string): boolean | null {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const scope = t.closest(SCOPES);
  if (!scope) return null;
  const all = focusables(scope);
  const groupOf = (el: Element) =>
    el.closest(ROWS.map((r) => r.sel).join(', ')) ?? el.closest(GRIDS) ?? el.closest(LISTS) ?? el;
  const own = groupOf(t);
  const down = key === 'ArrowDown';
  let i = all.indexOf(t);
  if (i < 0) return null;
  for (i += down ? 1 : -1; i >= 0 && i < all.length; i += down ? 1 : -1) {
    const g = groupOf(all[i]);
    if (g === own) continue;
    // Into a row of choices: land on the chosen one, or its first.
    if (g !== all[i]) {
      const members = all.filter((el) => groupOf(el) === g);
      return go(members.find((el) => el.classList.contains('on')) ?? (down ? members[0] : members[0]));
    }
    return go(all[i]);
  }
  return true; // the first or last control: stay
}

const pending = new Map<Element, number>();
let settle: ReturnType<typeof setTimeout> | undefined;

/** ↑ ↓ with no event to go to: the hours scroll, as if the week had been clicked first. */
function scrollHours(main: Element, key: string): boolean | null {
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;
  const grid = main.querySelector<HTMLElement>('.week-scroll');
  if (!grid) return null;
  const hour = parseFloat(getComputedStyle(grid).getPropertyValue('--hour')) || 50;
  return scrollGrid(grid, (key === 'ArrowDown' ? 2 : -2) * hour);
}

/** Scrolls the hours by `by` pixels, smoothly. */
function scrollGrid(grid: HTMLElement, by: number): boolean {
  // Quick presses add up: each goes on from where the last one is heading, not from where the smooth
  // scroll happens to be right now.
  const from = pending.get(grid) ?? grid.scrollTop;
  const to = Math.max(0, Math.min(grid.scrollHeight - grid.clientHeight, from + by));
  pending.set(grid, to);
  clearTimeout(settle);
  settle = setTimeout(() => pending.delete(grid), 450);
  grid.scrollTo({ top: to });
  return true;
}

/** The calendar: from event to event. Returns null to let the week change (no event that way). */
function inCalendar(t: HTMLElement, key: string): boolean | null {
  const here = t.closest<HTMLElement>(EVENTS);
  const main = document.querySelector('main');
  if (!main) return null;
  const events = [...main.querySelectorAll<HTMLElement>(EVENTS)].filter(visible);
  if (!events.length) return scrollHours(main, key);
  // Each event knows its day (the column) and its time; all-day ones come first in their day.
  const order = events
    .map((el) => {
      const chip = el.matches('.chip-ev');
      const col = Number(chip ? el.dataset.day : (el.closest<HTMLElement>('.day-col')?.dataset.day ?? -1));
      const at = Number(chip ? el.dataset.at : el.dataset.start);
      const end = Number(el.dataset.end ?? at);
      return { el, col, chip, at, end };
    })
    .sort((a, b) => a.col - b.col || Number(b.chip) - Number(a.chip) || a.at - b.at);

  if (!here) {
    // Nothing chosen: ↑ ↓ scroll the hours (← → change the week). Tab, or a click, picks an event, and
    // from there the arrows go from event to event.
    return scrollHours(main, key);
  }

  const i = order.findIndex((o) => o.el === here);
  if (i < 0) return null;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const j = i + (key === 'ArrowDown' ? 1 : -1);
    return j < 0 || j >= order.length ? (scrollHours(main, key) ?? true) : go(order[j].el);
  }
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  const me = order[i];
  const ahead = key === 'ArrowRight';
  const cand = order.filter((o) => (ahead ? o.col > me.col : o.col < me.col));
  if (!cand.length) return null; // no event that way in the shown days: the week changes
  const col = ahead ? Math.min(...cand.map((o) => o.col)) : Math.max(...cand.map((o) => o.col));
  const sameCol = cand.filter((o) => o.col === col);
  const clock = (o: { at: number; chip: boolean }) => (o.chip ? -1 : new Date(o.at).getHours() * 60 + new Date(o.at).getMinutes());
  sameCol.sort((a, b) => Math.abs(clock(a) - clock(me)) - Math.abs(clock(b) - clock(me)));
  return go(sameCol[0].el);
}

export function onArrowKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    // Page Up / Down scroll the hours, wherever the focus is, unless a card, panel or text field has it.
    const at = (document.activeElement as HTMLElement | null) ?? document.body;
    if (isText(at) || at.closest(SCOPES) || document.querySelector('.overlay')) return;
    const grid = document.querySelector<HTMLElement>('main .week-scroll');
    if (!grid) return;
    e.preventDefault();
    scrollGrid(grid, (e.key === 'PageDown' ? 1 : -1) * grid.clientHeight * 0.85);
    return;
  }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  const t = (document.activeElement as HTMLElement | null) ?? document.body;
  if (isText(t)) return;
  const inPanel = t.closest(SCOPES);
  let done: boolean | null = null;
  if (t !== document.body) done = inRow(t, e.key) ?? inGrid(t, e.key) ?? inList(t, e.key) ?? inScope(t, e.key);
  // The calendar, when nothing else took the key and no card or panel is in front.
  if (done === null && !inPanel && !document.querySelector('.overlay')) done = inCalendar(t, e.key);
  if (done !== null) e.preventDefault();
}

/** The card or panel in front, if any: Tab stays inside it. */
function front(): HTMLElement | null {
  const dialogs = document.querySelectorAll<HTMLElement>('.overlay [role="dialog"]');
  if (dialogs.length) return dialogs[dialogs.length - 1];
  return document.querySelector<HTMLElement>('.sidebar.drawer.open');
}

/** Tab and Shift+Tab go round inside the card or panel in front instead of to the page behind it. */
export function onTabKey(e: KeyboardEvent) {
  if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const scope = front();
  if (!scope) return;
  const items = focusables(scope);
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const inside = scope.contains(document.activeElement);
  if (inside && at > 0 && at < items.length - 1) return; // the browser's own Tab is right here
  if (inside && at === 0 && !e.shiftKey && items.length > 1) return;
  if (inside && at === items.length - 1 && e.shiftKey && items.length > 1) return;
  e.preventDefault();
  (e.shiftKey ? items[items.length - 1] : items[0]).focus();
}

/** Puts the focus on the first control of a card or panel that just opened (for the keyboard). */
export function focusFirst(scope: Element | null, prefer?: string) {
  if (!scope || scope.contains(document.activeElement)) return;
  const target = (prefer && scope.querySelector<HTMLElement>(prefer)) || focusables(scope)[0];
  target?.focus({ preventScroll: true });
}

/** Installs the arrow keys once, before the app's own window listeners (it marks the keys it takes). */
export function installArrowNav() {
  window.addEventListener('keydown', onArrowKey);
  window.addEventListener('keydown', onTabKey);
}
