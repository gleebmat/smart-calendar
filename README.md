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

Runs on **Windows, macOS, Linux and Android** (phones and tablets, portrait and landscape).

## Install

| Platform | File | Notes |
| --- | --- | --- |
| Windows | `SMAC_x.y.z_x64-setup.exe` (installer) or `SMAC-portable.exe` (no install, runs from a USB stick) | SmartScreen may warn because the app isn't code-signed: *More info → Run anyway*. |
| macOS | `SMAC_x.y.z_universal.dmg` (Apple Silicon and Intel) | Not notarised: right-click the app → *Open* the first time. Allow SMAC under *Privacy & Security → Accessibility* so Ctrl/⌘+E can copy your selection. |
| Linux | `.AppImage` (any distro), `.deb`, `.rpm` | |
| Android | `SMAC-android.apk` | Allow "install unknown apps" for your browser or file manager, then open the APK. Android 7 or newer. |

Builds for every platform come from GitHub Actions: *Actions → Build → Run workflow*, then download them from the run's artifacts. Pushing a tag like `v0.2.0` also makes a draft release with all files attached.

## What it does

- **Quick-add card.** The source text is shown with colours for which part went into which field (title, when, where, deadline cue), so a wrong guess is visible before you press Enter. Unsure fields are marked "check". Fields you edit by hand are never overwritten when you change the text.
- **Careful parser (English + German), tested on 5,300+ sentences.** Each character goes into at most one field. Dates are cut out of the title, room numbers like `Raum 2.1.05` are never read as dates, lines that only held a date or a place don't reach the notes, greetings, small talk ("I hope you're doing well!") and "kurze Erinnerung:" are dropped. Handles whole pasted emails, chat messages ("lunch tmrw 12:30 at the canteen?"), event pages, `15.12.`, `14-15 Uhr`, `bis Freitag` (deadline), `call at 4` (afternoon), `12/03` (day first), `for 15 min`, "will take about 45 minutes", labelled emails (`Date:`, `Ort:`), meeting links and more. Any word order: place first ("At Cafe Luna tomorrow 3pm: coffee with Sarah"), time first, title in the middle. Spoken times (`half past 3`, `quarter to 4`, `halb drei`, `viertel nach 3`, `15h`), parts of the day (`tomorrow morning`, `heute Abend`, `morgen früh`; shown with "check" because the hour is a guess), `Freitag, den 11.12.`, `12.-14.12.`, `am Wochenende`, `Donnerstag nächster Woche`, `till late`, office shorthand (`by EOD Friday`, `after work`, `nach Feierabend`), listings ("Concert, Olympiahalle, 20.12., 19:30"), time zones (`3pm PST`), and `at Siemens in Munich`.
- **Repeating events.** "Standup 9:30 daily", "Gym every Monday and Thursday 18:00", "Work Mon–Fri 9–17 until 31 March", "Arbeit Mo–Fr 9–17 Uhr bis 31.03.", "every other Friday for 3 months". Or pick Daily / Weekly (with weekdays) / Monthly and an end (1, 3, 6 months, end of year, a date) in the card. Each occurrence is a normal event; edit or delete one, or this and all following.
- **No typing needed for times.** The When field opens a picker: the next eight days as chips, a month to click in (wheel, arrows or a swipe for months and years), and hour/minute wheels for start and end: scroll them, drag them with the mouse, flick them with a finger, or click a number. Plus duration chips. With the keyboard: <kbd>↑</kbd>/<kbd>↓</kbd> moves the event by 15 minutes, <kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> changes only the end, <kbd>PgUp</kbd>/<kbd>PgDn</kbd> moves it a day. Typing `fri 14:00-15:30` or `morgen 9 Uhr` still works.
- **Editing is retyping.** Open an event and type a new line ("Gym fri 18:00 at FitX") into the text field at the top: title, date, time and place change together. Anything you changed by hand stays.
- **Suggestions for Title and Where.** An arrow on the right opens a list: what you used before (often and lately first), then common defaults. It opens by itself when the field is empty or marked "check".
- **Day, 3 days or week** (<kbd>D</kbd>, <kbd>3</kbd>, <kbd>W</kbd>). Phones start in Day view with a strip of the week's days; swipe left or right to go on. Week view: drag over the hours you need to create an event for exactly that range (snaps to 15 minutes); a click gives a one-hour slot. One click on a card opens it in place with everything it holds, another click closes it, a double click edits. Cards lift and tilt toward the cursor (the same feel as the rooms on our hackathon 3D campus map).
- **Colours by themselves.** An event's colour follows from its title, so every "Work" looks the same and the week isn't one block of blue. Deadlines are rose; each subscribed calendar gets its own colour.
- **Sidebar.** Mini month, deadlines with the time left ("5 h 20 min left", "2 d left"), up next with a countdown; three at a time with a thin scrollbar.
- **Two-way Google Calendar sync** (optional, see below): events you make in SMAC appear in Google on all your devices, and events you add in Google appear in SMAC. Your other Google calendars can be shown alongside (read only).
- **Any calendar by link (Outlook, iCloud, Google, school timetables).** Paste a calendar's secret iCal link (Calendars dialog, with step-by-step help) and SMAC keeps a copy up to date: on start and every 15 minutes. One way, no login.
- **Import / export `.ics`.** Works with Google Calendar, Outlook and Apple Calendar. Recurring events are expanded.
- **Light and dark theme**, keyboard first: <kbd>/</kbd> or <kbd>N</kbd> new event, <kbd>T</kbd> today, <kbd>←</kbd>/<kbd>→</kbd> back and forward; pasting anywhere opens the card.
- **Desktop app (Tauri 2).** A system-wide <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>E</kbd> on macOS) that works over Chrome and any other app, and a tray icon. The floating card is preloaded, so it appears instantly. Closing the window keeps SMAC in the tray.

## Android

- Select text in any app (Chrome, Gmail, WhatsApp, a PDF), open the **⋮** in the selection menu and tap **Add to SMAC**. The card opens filled in; tap Save.
- Or **Share → SMAC** from any app that shares text.
- The calendar itself works with one hand: Day / 3 days / Week, swipe between days, a + button for new events, wheels for the time that you flick with your thumb, the sidebar as a drawer (☰).

## Your data and sync

Your calendar is stored **on the device** (an SQLite file in the app's data folder; in a browser, in the browser's storage). It works offline and needs no account. Export to `.ics` at any time.

To have the same calendar on your laptop and your phone, turn on **Google sync** (Calendars → Google Calendar → Sign in with Google). SMAC then:

- creates a calendar called **SMAC** in your Google account and keeps it two-way in sync with the device: on start, every 5 minutes, and a few seconds after each change. The last change wins.
- can show your other Google calendars (Personal, Work, Holidays, shared ones) next to yours, read only. Tick them in the list.
- only ever asks Google for "calendars this app created" (full access) and "read your calendars" (read only). It cannot touch your other calendars. There is no SMAC server: the phone and the laptop talk to Google directly. Sign out revokes the access.

### One-time Google setup (5 minutes)

Google requires each app that uses its Calendar API to have a "client". Because SMAC has no server, you create your own (free):

1. Open [console.cloud.google.com](https://console.cloud.google.com), create a project (e.g. "SMAC").
2. *APIs & Services → Library*: enable **Google Calendar API**.
3. *Google Auth Platform → Branding*: app name "SMAC", your email. *Audience*: External, then **Publish app** (in "Testing" Google signs you out every 7 days). Google shows an "unverified app" warning on sign-in: *Advanced → Go to SMAC*. That's fine for your own use.
4. *Clients → Create client → Desktop app*. Copy the **Client ID** and **Client secret**.
5. In SMAC: *Calendars → Google Calendar*, paste both into the setup form, Save, then **Sign in with Google**. Do the same on the phone (or bake them into the builds, below).

To skip step 5 on each device, add them as repository secrets `SMAC_GOOGLE_CLIENT_ID` and `SMAC_GOOGLE_CLIENT_SECRET`; the GitHub Actions builds then include them. (For a desktop app the "secret" isn't secret in Google's sense; it can't be used without your sign-in.)

## Run it

Needs [Node.js](https://nodejs.org) 20+ and, for the desktop app, [Rust](https://rustup.rs) plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: the C++ build tools).

```bash
npm install
npm run dev      # the UI in a browser at http://localhost:1420 (no global shortcut there)
npm test         # parser corpus (5,300+ cases), repeat rules, .ics, Google mapping, helpers
npm run app      # the desktop app with the global shortcut and tray
npm run app:build  # installers for this OS
npx tauri android build --apk   # the Android APK (needs JDK 17, Android SDK + NDK; see the workflow)
```

Android builds are signed with the standard debug key so they install as they are. Builds from different machines have different debug keys, so uninstall SMAC before installing an APK built elsewhere. For the Play Store, create your own key and set it in `src-tauri/gen/android/app/build.gradle.kts`.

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
  lib/             storage (SQLite in the app, localStorage in a browser), .ics, subscriptions, dates,
                   google.ts (two-way sync), gcalMap.ts (SMAC <-> Google events), view.ts (day/3 days/week)
  App.tsx          the calendar window
  QuickWindow.tsx  the floating Ctrl+E window
src-tauri/src/
  desktop.rs       tray, global shortcut, showing the card on the screen you're working on
  selection.rs     reads the selected text: Linux primary selection, else copy and restore the clipboard
  google.rs        Google sign-in (OAuth with PKCE, loopback redirect), tokens, Calendar API calls
src-tauri/gen/android/
  .../MainActivity.kt   "Add to SMAC" in the text-selection menu and Share, handed to the web UI
```

## Roadmap

1. **Selection hint**: select something with a date and a small "Add?" bubble appears over the tray icon, no shortcut needed.
2. **Outlook / Microsoft 365 two-way sync**, the same way as Google.
3. **Repeating events made in Google** inside the SMAC calendar (today SMAC skips those; its own repeating events sync as single events).
4. **More languages** as optional packs (chrono-node already has French, Spanish, Dutch, Italian, Portuguese, Swedish and more; each needs its cue words and tests before it's offered).
5. Drag to move or resize events, month view, several events from one paste, a setting to change the shortcut, start with the OS.

On macOS SMAC needs the Accessibility permission to copy your selection. On Linux under Wayland, global shortcuts depend on the desktop environment.
