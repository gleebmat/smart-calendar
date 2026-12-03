# SMAC · Smart Calendar

**Select text anywhere. Press <kbd>Ctrl</kbd>+<kbd>E</kbd>. Press <kbd>Enter</kbd>. Done.**

Adding an event to Google Calendar or Outlook means opening it, clicking a day, and filling in five fields: one to two minutes for something that is already written down in an email, a chat or a PDF. SMAC reads the text you selected, works out the title, date, time, place and whether it's a deadline, and shows you a card that is already filled in. You glance at it and press Enter.

```
"Hi, quick reminder that our design review is tomorrow 3-4:30pm at Nordkraft. Bring the prototype!"

  Title   Design review
  When    Fri 4 Dec · 15:00 – 16:30
  Where   Nordkraft
  Notes   Bring the prototype!
```

Parsing is local and offline. It takes a few milliseconds, and nothing you select leaves your machine.

## What's in this first version

- **Quick-add card.** The source text is shown with colours for which part went into which field (title, when, where, deadline cue), so a wrong guess is visible before you press Enter. Unsure fields are marked "check". Fields you edit by hand are never overwritten when you change the text.
- **Careful parser (English + German).** Each character goes into at most one field. Dates are cut out of the title, room numbers like `Raum 2.1.05` are never read as dates, lines that only held a date or a place don't reach the notes, greetings and "kurze Erinnerung:" are dropped. Handles `15.12.`, `14-15 Uhr`, `bis Freitag` (deadline), `Tue 2pm`, `12/03` (day first), `for 15 min`, labelled emails (`Date:`, `Ort:`), meeting links and more. 36 tests.
- **"When" accepts typing.** Write `fri 14:00-15:30` or `morgen 9 Uhr` in the When field and it re-reads it.
- **Week view.** Overlapping events sit side by side, there's a now line and an all-day/deadline row, and cards lift and tilt toward the cursor (the same feel as the rooms on our hackathon 3D campus map). Click a free slot to add there.
- **Sidebar.** Mini month, deadline countdowns, up next.
- **Import / export `.ics`.** Works with Google Calendar, Outlook and Apple Calendar. Recurring events are expanded.
- **Light and dark theme**, keyboard first: <kbd>N</kbd> new, <kbd>T</kbd> today, <kbd>←</kbd>/<kbd>→</kbd> weeks; pasting anywhere opens the card.
- **Desktop app (Tauri 2).** A system-wide <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>E</kbd> on macOS) and a tray icon. The floating card is preloaded, so it appears instantly. Closing the window keeps SMAC in the tray.

## Run it

Needs [Node.js](https://nodejs.org) 20+ and, for the desktop app, [Rust](https://rustup.rs) plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: the C++ build tools).

```bash
npm install
npm run dev      # the UI in a browser at http://localhost:1420 (no global shortcut there)
npm test         # parser and .ics tests
npm run app      # the desktop app with the global shortcut and tray
npm run app:build  # installers for this OS
```

In the browser preview, `?window=quick&text=...` shows the floating card on its own.

## How it's built

```
src/
  parser/          text → event. chrono-node for dates + our own rules for title, place, deadline, notes
    packs/en.ts    one file per language: cue words, labels, greetings
    packs/de.ts
  components/      QuickAdd (the card), WeekView, Sidebar
  lib/             storage (SQLite in the app, localStorage in a browser), .ics, dates
  App.tsx          the calendar window
  QuickWindow.tsx  the floating Ctrl+E window
src-tauri/src/
  desktop.rs       tray, global shortcut, showing the card on the screen you're working on
  selection.rs     reads the selected text: Linux primary selection, else copy and restore the clipboard
```

## Roadmap

1. **Android**: "SMAC" in the text-selection menu (`PROCESS_TEXT`) and the Share sheet.
2. **Selection hint**: select something with a date and a small "Add?" bubble appears over the tray icon, no shortcut needed.
3. **Google Calendar sync** (two-way, OAuth).
4. **More languages** as optional packs (chrono-node already has French, Spanish, Dutch, Italian, Portuguese, Swedish and more; each needs its cue words and tests before it's offered).
5. Drag to move or resize events, month view, a setting to change the shortcut, start with the OS.

On macOS SMAC needs the Accessibility permission to copy your selection. On Linux under Wayland, global shortcuts depend on the desktop environment.
