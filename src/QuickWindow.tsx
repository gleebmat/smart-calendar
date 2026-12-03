/**
 * The floating window that Ctrl+E opens on top of any app. The Rust side copies the selected text,
 * shows this window and emits "smac:capture"; we fetch the text with take_capture. The window is
 * transparent and resized to the card, so only the card is visible.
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
    const offs: (() => void)[] = [];
    (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const take = async () => {
        const text = await invoke<string | null>('take_capture');
        applyTheme(initialTheme());
        setSession({ key: Date.now(), text: text ?? '' });
      };
      await take();
      offs.push(await listen('smac:capture', take));
      // Clicking anywhere else dismisses the card, like a launcher.
      offs.push(await getCurrentWindow().onFocusChanged(({ payload }) => !payload && void hide()));
    })();
    return () => offs.forEach((f) => f());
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
    <div ref={box} style={{ width: 620, padding: '14px 20px 26px' }}>
      <QuickAdd
        key={session.key}
        initialText={session.text}
        onClose={() => void hide()}
        onSaved={async (ev) => {
          if (isTauri) {
            const { emit } = await import('@tauri-apps/api/event');
            await emit('smac:saved', { id: ev.id, start: ev.start });
          }
          await hide();
        }}
      />
    </div>
  );
}

async function hide() {
  if (!isTauri) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().hide();
}
