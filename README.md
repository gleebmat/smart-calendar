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

## What it does

- **Quick-add card.** The source text is shown with colours for which part went into which field (title, when, where, deadline cue), so a wrong guess is visible before you press Enter. Unsure fields are marked "check". Fields you edit by hand are never overwritten when you change the text.
- **Careful parser (English + German), tested on 3,500+ sentences.** Each character goes into at most one field. Dates are cut out of the title, room numbers like `Raum 2.1.05` are never read as dates, lines that only held a date or a place don't reach the notes, greetings, small talk ("I hope you're doing well!") and "kurze Erinnerung:" are dropped. Handles whole pasted emails, chat messages ("lunch tmrw 12:30 at the canteen?"), event pages, `15.12.`, `14-15 Uhr`, `bis Freitag` (deadline), `call at 4` (afternoon), `12/03` (day first), `for 15 min`, "will take about 45 minutes", labelled emails (`Date:`, `Ort:`), meeting links and more.
- **Repeating events.** "Standup 9:30 daily", "Gym every Monday and Thursday 18:00", "Work Mon–Fri 9–17 until 31 March", "Arbeit Mo–Fr 9–17 Uhr bis 31.03.", "every other Friday for 3 months". Or pick Daily / Weekly (with weekdays) / Monthly and an end (1, 3, 6 months, end of year, a date) in the card. Each occurrence is a normal event; edit or delete one, or this and all following.
- **No typing needed for times.** The When field opens a picker: the next eight days as chips, a month to click in (wheel or arrows for months and years), and scrollable hour/minute columns for start and end, plus duration chips. Typing `fri 14:00-15:30` or `morgen 9 Uhr` still works.
- **Suggestions for Title and Where.** An arrow on the right opens a list: what you used before (often and lately first), then common defaults. It opens by itself when the field is empty or marked "check".
- **Week view.** Drag over the hours you need to create an event for exactly that range (snaps to 15 minutes); a click gives a one-hour slot. One click on a card opens it in place with everything it holds, another click closes it, a double click edits. Cards lift and tilt toward the cursor (the same feel as the rooms on our hackathon 3D campus map).
- **Colours by themselves.** An event's colour follows from its title, so every "Work" looks the same and the week isn't one block of blue. Deadlines are rose; each subscribed calendar gets its own colour.
- **Sidebar.** Mini month, deadlines with the time left ("5 h 20 min left", "2 d left"), up next with a countdown; three at a time with a thin scrollbar.
- **Google Calendar and Outlook.** Paste a calendar's secret iCal link (Calendars dialog, with step-by-step help) and SMAC keeps a copy up to date: on start and every 15 minutes. No Google login, no cloud project, revocable in Google at any time.
- **Import / export `.ics`.** Works with Google Calendar, Outlook and Apple Calendar. Recurring events are expanded.
- **Light and dark theme**, keyboard first: <kbd>N</kbd> new, <kbd>T</kbd> today, <kbd>←</kbd>/<kbd>→</kbd> weeks; pasting anywhere opens the card.
- **Desktop app (Tauri 2).** A system-wide <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>E</kbd> on macOS) that works over Chrome and any other app, and a tray icon. The floating card is preloaded, so it appears instantly. Closing the window keeps SMAC in the tray.

## Run it

Needs [Node.js](https://nodejs.org) 20+ and, for the desktop app, [Rust](https://rustup.rs) plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: the C++ build tools).

```bash
npm install
npm run dev      # the UI in a browser at http://localhost:1420 (no global shortcut there)
npm test         # parser corpus (3,500+ cases), repeat rules, .ics, helpers
npm run app      # the desktop app with the global shortcut and tray
npm run app:build  # installers for this OS
```

In the browser preview, `?window=quick&text=...` shows the floating card on its own.

## How it's built

```
src/
  parser/          text → event. chrono-node for dates + our own rules for title, place, deadline, notes
    packs/en.ts    one file per language: cue words, labels, greetings, venues, repetition words
    packs/de.ts
    repeat.ts      "every Monday", "Mo-Fr bis 31.03." -> a rule, and its occurrences
    corpus/        the recognition corpus: generated sentences + real emails and chats
  components/      QuickAdd (the card), WhenPicker, RepeatField, SuggestInput, WeekView, Sidebar, Calendars
  lib/             storage (SQLite in the app, localStorage in a browser), .ics, subscriptions, dates
  App.tsx          the calendar window
  QuickWindow.tsx  the floating Ctrl+E window
src-tauri/src/
  desktop.rs       tray, global shortcut, showing the card on the screen you're working on
  selection.rs     reads the selected text: Linux primary selection, else copy and restore the clipboard
```

## Roadmap

1. **Android**: "SMAC" in the text-selection menu (`PROCESS_TEXT`) and the Share sheet.
2. **Selection hint**: select something with a date and a small "Add?" bubble appears over the tray icon, no shortcut needed.
3. **Two-way Google Calendar sync** (OAuth): events made in SMAC also appear in Google. Subscriptions (one way) work today.
4. **More languages** as optional packs (chrono-node already has French, Spanish, Dutch, Italian, Portuguese, Swedish and more; each needs its cue words and tests before it's offered).
5. Drag to move or resize events, month view, several events from one paste, a setting to change the shortcut, start with the OS.

On macOS SMAC needs the Accessibility permission to copy your selection. On Linux under Wayland, global shortcuts depend on the desktop environment.
