/** True inside the Tauri app (desktop or Android), false in a plain browser tab (dev preview). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Which window this page is: the calendar, or the floating quick-add card. */
export async function windowLabel(): Promise<string> {
  if (!isTauri) return new URLSearchParams(location.search).get('window') ?? 'main';
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().label;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The quick-add shortcut as shown to the user. */
export const QUICK_ADD_KEYS = isMac ? ['⌘', 'E'] : ['Ctrl', 'E'];
