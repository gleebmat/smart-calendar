/**
 * The floating window that Ctrl+E opens on top of any app. The Rust side copies the selected text,
 * shows this window and emits "smac:capture"; we fetch the text with take_capture. The window is
 * transparent and resized to the card, so only the card is visible.
 *
 * Before the window hides, its card is taken away and one empty frame is painted. A hidden window
 * shows its last picture again for a moment when it comes back, so without this the previous card
 * flashed up before the new one.
 */
import { useEffect, useRef, useState } from 'react';
import { QuickAdd } from './components/QuickAdd';
import { isTauri } from './lib/platform';
import { applyTheme, initialTheme } from './lib/theme';

export function QuickWindow() {
  const [session, setSession] = useState<{ key: number; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.body.classList.add('floating');
    applyTheme(initialTheme());
    if (!isTauri) {
      setSession({ key: 1, text: new URLSearchParams(location.search).get('text') ?? '' });
      return;
    }
    // Listeners are registered asynchronously, so the cleanup may run before they exist (React runs
    // this effect twice in development). A second, stale listener would call take_capture again,
    // get nothing, and overwrite the captured text with an empty card.
    let disposed = false;
    const offs: (() => void)[] = [];
    const keep = (off: () => void) => (disposed ? off() : offs.push(off));
    (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const take = async () => {
        if (disposed) return;
        const text = await invoke<string | null>('take_capture');
        if (disposed || text === null) return; // null: already taken, nothing new to show
        applyTheme(initialTheme());
        setSession({ key: Date.now(), text });
      };
      await take();
      keep(await listen('smac:capture', take));
      // Clicking anywhere else dismisses the card, like a launcher.
      keep(await getCurrentWindow().onFocusChanged(({ payload }) => !payload && void hide(() => setSession(null))));
    })();
    return () => {
      disposed = true;
      offs.forEach((f) => f());
    };
  }, []);

  // Size the window to the card so nothing around it catches clicks.
  useEffect(() => {
    if (!isTauri || !box.current) return;
    const el = box.current;
    const ro = new ResizeObserver(async () => {
      const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setSize(new LogicalSize(Math.ceil(el.offsetWidth), Math.ceil(el.offsetHeight)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [session]);

  if (!session) return null;
  return (
    // Wider than 640: at 640 and below app.css switches to the phone layout (a full-screen sheet).
    <div ref={box} style={{ width: 660, padding: '14px 20px 26px' }}>
      <QuickAdd
        key={session.key}
        initialText={session.text}
        onClose={() => void hide(() => setSession(null))}
        onSaved={async (ev) => {
          if (isTauri) {
            const { emit } = await import('@tauri-apps/api/event');
            await emit('smac:saved', { id: ev.id, start: ev.start });
          }
          await hide(() => setSession(null));
        }}
      />
    </div>
  );
}

/** Clears the card, waits until the empty (transparent) window is painted, then hides it. */
async function hide(clear: () => void) {
  clear();
  if (!isTauri) return;
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().hide();
}
