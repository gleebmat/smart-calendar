export type Theme = 'light' | 'dark';

const KEY = 'smac.theme';

export function initialTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(t: Theme, remember = false) {
  document.documentElement.dataset.theme = t;
  if (remember) localStorage.setItem(KEY, t);
}
