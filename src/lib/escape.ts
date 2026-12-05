/**
 * Esc (and Android's Back button) close one layer at a time, innermost first: an open month inside the
 * card, then the card; a form inside the Calendars dialog, then the dialog, then the drawer behind it.
 *
 * Every open layer registers itself with useEscape. The layer opened last is on top and gets the key.
 * A layer with something open inside it (a picker, a confirm) closes that and stays.
 * Inputs whose own Esc means something (an open suggestion list) stop the key before it gets here.
 */
import { useEffect, useRef } from 'react';

type Layer = { close: () => void };
const layers: Layer[] = [];

/** Closes the innermost open layer. False when nothing was open. */
export function escapeTop(): boolean {
  const top = layers.at(-1);
  if (!top) return false;
  top.close();
  return true;
}

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
  if (escapeTop()) e.preventDefault();
}

if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);

/** While `open`, this layer is closable with Esc; `close` is called when it is the innermost one. */
export function useEscape(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const layer: Layer = { close: () => latest.current() };
    layers.push(layer);
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
    };
  }, [open]);
}
