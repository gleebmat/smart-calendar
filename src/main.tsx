import '@fontsource-variable/instrument-sans';
import './styles/tokens.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CalendarApp } from './App';
import { QuickWindow } from './QuickWindow';
import { windowLabel } from './lib/platform';
import { applyTheme, initialTheme } from './lib/theme';
import { installArrowNav } from './lib/arrowNav';

applyTheme(initialTheme());
installArrowNav();

windowLabel().then((label) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{label === 'quick' ? <QuickWindow /> : <CalendarApp />}</StrictMode>,
  );
});
