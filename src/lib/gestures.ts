/**
 * Touch gestures, so a phone needs as few button taps as possible.
 *
 *  - useSwipe: a sideways swipe on a small calendar, a strip of days or the week moves it to the next or
 *    previous month/week. What is under the finger follows it while it moves, then the new one slides in.
 *    The element gets `touch-action: pan-y`: without it a phone's browser takes over any movement that could
 *    be a scroll and cancels the gesture halfway (which is why swipes used to get lost on Android).
 *  - installChoiceSwipe: sliding a finger across a row of choices (Day / 3 days / Week, Event / Deadline,
 *    the repeat options) picks the one it stops on, like a switch.
 *  - usePinchHours: two fingers on the week change how tall an hour is (kept for next time).
 *  - usePullToSync: pulling down at the top of the week syncs everything.
 */
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

type Start = { x: number; y: number; t: number; id: number; axis: 'x' | 'y' | null };

const SLOP = 8; // px before a movement counts as a gesture
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Slides `el` in from the side it came from: from the right after a swipe to the left (dir 1). */
export function slideIn(el: HTMLElement | null | undefined, dir: 1 | -1) {
  if (!el || reduced()) {
    if (el) Object.assign(el.style, { transform: '', opacity: '', transition: '' });
    return;
  }
  el.style.transition = 'none';
  el.style.transform = `translateX(${dir * 36}px)`;
  el.style.opacity = '0.35';
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      el.style.transition = 'transform .26s cubic-bezier(.2,.8,.2,1), opacity .26s cubic-bezier(.2,.8,.2,1)';
      el.style.transform = '';
      el.style.opacity = '';
    }),
  );
}

export interface SwipeOptions {
  /** 1 = forward (finger moved left), -1 = back. */
  onSwipe: (dir: 1 | -1) => void;
  /** The part that follows the finger and slides in afterwards. */
  live?: RefObject<HTMLElement | null>;
  /** Mouse drags count too (default: only fingers and pens). */
  mouse?: boolean;
}

/** Pointer handlers for a sideways swipe. Spread them on the element, and give it the class "swipe-x". */
export function useSwipe({ onSwipe, live, mouse = false }: SwipeOptions) {
  const start = useRef<Start | null>(null);
  const swiped = useRef(false);
  const cb = useRef(onSwipe);
  cb.current = onSwipe;

  const back = (animate: boolean) => {
    const el = live?.current;
    if (!el) return;
    el.style.transition = animate ? 'transform .22s cubic-bezier(.2,.8,.2,1), opacity .22s' : 'none';
    el.style.transform = '';
    el.style.opacity = '';
  };

  return {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (e.pointerType === 'mouse' && (!mouse || e.button !== 0)) return;
      if (!e.isPrimary) {
        start.current = null; // a second finger: a pinch, not a swipe
        back(true);
        return;
      }
      start.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId, axis: null };
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!s.axis) {
        if (Math.hypot(dx, dy) < SLOP) return;
        s.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
        if (s.axis === 'x') {
          try {
            e.currentTarget.setPointerCapture(e.pointerId); // keep getting the moves outside the element
          } catch {
            /* the pointer is already gone */
          }
        }
      }
      if (s.axis !== 'x') return;
      const el = live?.current;
      if (el && !reduced()) {
        el.style.transition = 'none';
        el.style.transform = `translateX(${dx * 0.55}px)`;
        el.style.opacity = String(1 - Math.min(Math.abs(dx) / 500, 0.45));
      }
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      start.current = null;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x;
      const fast = Math.abs(dx) / Math.max(1, e.timeStamp - s.t) > 0.35;
      if (s.axis === 'x' && (Math.abs(dx) > 48 || (fast && Math.abs(dx) > 22))) {
        swiped.current = true;
        window.setTimeout(() => (swiped.current = false), 400);
        const dir: 1 | -1 = dx < 0 ? 1 : -1;
        cb.current(dir);
        slideIn(live?.current, dir);
      } else back(true);
    },
    onPointerCancel() {
      start.current = null;
      back(true);
    },
    /** The tap that ends a swipe must not also pick the day under the finger. */
    onClickCapture(e: React.MouseEvent) {
      if (!swiped.current) return;
      swiped.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };
}

/**
 * A finger sliding across a row of choices picks the one it ends on. Works for every `.seg` (and other
 * rows marked `data-choices`) in the app, present and future, through one listener on the document.
 */
export function installChoiceSwipe() {
  let s: { x: number; y: number; id: number; row: HTMLElement; moved: boolean } | null = null;
  const ROWS = '.seg, [data-choices]';
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const row = (e.target as Element).closest<HTMLElement>(ROWS);
    s = row ? { x: e.clientX, y: e.clientY, id: e.pointerId, row, moved: false } : null;
  });
  document.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved && Math.abs(e.clientX - s.x) > 14 && Math.abs(e.clientX - s.x) > Math.abs(e.clientY - s.y)) s.moved = true;
  });
  document.addEventListener('pointerup', (e) => {
    const g = s;
    s = null;
    if (!g?.moved || e.pointerId !== g.id) return;
    const buttons = [...g.row.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
    if (!buttons.length) return;
    // The choice under the finger, or past the end: the first or last.
    const r = g.row.getBoundingClientRect();
    const x = Math.max(r.left + 1, Math.min(r.right - 1, e.clientX));
    const pick =
      buttons.find((b) => {
        const br = b.getBoundingClientRect();
        return x >= br.left && x <= br.right;
      }) ?? (e.clientX < g.x ? buttons[0] : buttons[buttons.length - 1]);
    if (pick.classList.contains('on') || pick.getAttribute('aria-checked') === 'true') return;
    pick.click();
    navigator.vibrate?.(8);
  });
  // The click the browser sends after the slide would pick the button it started on: drop it.
  document.addEventListener(
    'click',
    (e) => {
      if (s?.moved) e.stopPropagation();
    },
    true,
  );
}

const HOUR_KEY = 'smac.hour';
const HOUR_MIN = 30;
const HOUR_MAX = 160;

/** The hour height chosen with a pinch last time, or null for the default. */
export function savedHour(): number | null {
  const v = Number(localStorage.getItem(HOUR_KEY));
  return v >= HOUR_MIN && v <= HOUR_MAX ? v : null;
}

/**
 * Two fingers on the week: spread them for taller hours, pinch for more of the day at once. The time
 * between the fingers stays between them while it changes. Touch events, not pointer events: those
 * keep coming while the browser scrolls, pointer events are cancelled.
 */
export function usePinchHours(scroller: RefObject<HTMLElement | null>, host: RefObject<HTMLElement | null>, dep?: unknown) {
  useEffect(() => {
    const el = scroller.current;
    const h = host.current;
    if (!el || !h) return;
    let pinch: { dist: number; hour: number; mid: number; top: number } | null = null;
    const hourNow = () => parseFloat(getComputedStyle(h).getPropertyValue('--hour')) || 60;
    const gap = (t: TouchList) => ({
      dist: Math.abs(t[0].clientY - t[1].clientY) + Math.abs(t[0].clientX - t[1].clientX) * 0.25,
      mid: (t[0].clientY + t[1].clientY) / 2,
    });
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      const g = gap(e.touches);
      pinch = { dist: Math.max(g.dist, 20), hour: hourNow(), mid: g.mid - el.getBoundingClientRect().top, top: el.scrollTop };
    };
    const move = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault(); // no scrolling while pinching
      const hour = Math.round(Math.max(HOUR_MIN, Math.min(HOUR_MAX, (pinch.hour * gap(e.touches).dist) / pinch.dist)));
      h.style.setProperty('--hour', `${hour}px`);
      const at = (pinch.top + pinch.mid) / pinch.hour; // the time between the fingers, in hours
      el.style.scrollBehavior = 'auto';
      el.scrollTop = at * hour - pinch.mid;
    };
    const end = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      pinch = null;
      el.style.scrollBehavior = '';
      localStorage.setItem(HOUR_KEY, String(Math.round(hourNow())));
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [scroller, host, dep]);
}

/**
 * Pull down at the top of the week to sync. Shows a small round arrow that turns as it is pulled and spins
 * while syncing. `onSync` returns when done.
 */
export function usePullToSync(
  scroller: RefObject<HTMLElement | null>,
  spinner: RefObject<HTMLElement | null>,
  onSync: () => Promise<unknown>,
  dep?: unknown,
) {
  const cb = useRef(onSync);
  cb.current = onSync;
  useEffect(() => {
    const el = scroller.current;
    const sp = spinner.current;
    if (!el || !sp) return;
    const PULL = 70;
    let s: { y: number; dy: number } | null = null;
    let busy = false;
    const show = (dy: number) => {
      const p = Math.min(1, dy / PULL);
      sp.style.transition = 'none';
      sp.style.opacity = String(p);
      sp.style.transform = `translate(-50%, ${Math.min(dy, PULL * 1.3) * 0.6}px) rotate(${p * 270}deg) scale(${0.6 + p * 0.4})`;
      sp.classList.toggle('ready', p >= 1);
    };
    const hide = () => {
      sp.style.transition = 'opacity .2s, transform .25s cubic-bezier(.2,.8,.2,1)';
      sp.style.opacity = '0';
      sp.style.transform = 'translate(-50%, 0) scale(.6)';
      sp.classList.remove('ready', 'spin');
    };
    const start = (e: TouchEvent) => {
      s = !busy && e.touches.length === 1 && el.scrollTop <= 0 ? { y: e.touches[0].clientY, dy: 0 } : null;
    };
    const move = (e: TouchEvent) => {
      if (!s) return;
      if (e.touches.length !== 1 || el.scrollTop > 0) {
        s = null;
        hide();
        return;
      }
      s.dy = e.touches[0].clientY - s.y - SLOP;
      if (s.dy > 0) show(s.dy);
      else hide();
    };
    const end = () => {
      const g = s;
      s = null;
      if (!g || g.dy <= 0) return;
      if (g.dy < PULL) return hide();
      busy = true;
      sp.classList.add('spin');
      sp.style.transition = 'transform .2s';
      sp.style.transform = 'translate(-50%, 28px)';
      navigator.vibrate?.(10);
      void cb.current().finally(() => {
        busy = false;
        hide();
      });
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: true });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    hide();
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [scroller, spinner, dep]);
}
