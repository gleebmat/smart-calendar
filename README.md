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
| Windows | `SMAC_x.y.z_x64-setup.exe` (or the `.msi`) | SmartScreen may warn because the app isn't code-signed: *More info → Run anyway*. |
| macOS | `SMAC_x.y.z_universal.dmg` (Apple Silicon and Intel) | Not notarised: right-click the app → *Open* the first time. Allow SMAC under *Privacy & Security → Accessibility* so Ctrl/⌘+E can copy your selection. |
| Linux | `.AppImage` (any distro), `.deb`, `.rpm` | |
| Android | `SMAC-android.apk` | Allow "install unknown apps" for your browser or file manager, then open the APK. Android 7 or newer. |

Download the files from the [latest release](https://github.com/gleebmat/smart-calendar/releases/latest). They are built by GitHub Actions from this code (see `.github/workflows/build.yml`).

## What it does

- **Quick-add card.** The source text is shown with colours for which part went into which field (title, when, where; a deadline word like "due" counts as part of the time), so a wrong guess is visible before you press Enter. Unsure fields are marked "check". Fields you edit by hand are never overwritten when you change the text.
- **Careful parser (English + German), tested on 5,300+ sentences.** Each character goes into at most one field. Dates are cut out of the title, room numbers like `Raum 2.1.05` are never read as dates, lines that only held a date or a place don't reach the notes, greetings, small talk ("I hope you're doing well!") and "kurze Erinnerung:" are dropped. Handles whole pasted emails, chat messages ("lunch tmrw 12:30 at the canteen?"), event pages, `15.12.`, `14-15 Uhr`, `bis Freitag` (deadline), `call at 4` (afternoon), `12/03` (day first), `for 15 min`, "will take about 45 minutes", labelled emails (`Date:`, `Ort:`), meeting links and more. Any word order: place first ("At Cafe Luna tomorrow 3pm: coffee with Sarah"), time first, title in the middle. Spoken times (`half past 3`, `quarter to 4`, `halb drei`, `viertel nach 3`, `15h`), parts of the day (`tomorrow morning`, `heute Abend`, `morgen früh`; shown with "check" because the hour is a guess), `Freitag, den 11.12.`, `12.-14.12.`, `am Wochenende`, `Donnerstag nächster Woche`, `till late`, office shorthand (`by EOD Friday`, `after work`, `nach Feierabend`), listings ("Concert, Olympiahalle, 20.12., 19:30"), time zones (`3pm PST`), and `at Siemens in Munich`.
- **Repeating events.** "Standup 9:30 daily", "Gym every Monday and Thursday 18:00", "Work Mon–Fri 9–17 until 31 March", "Arbeit Mo–Fr 9–17 Uhr bis 31.03.", "every other Friday for 3 months", "Mum's birthday 14 March every year", "Hochzeitstag 5. Juni jährlich". Or pick Daily / Weekly (with weekdays) / Monthly / Yearly and an end (1, 3, 6 months, end of year, 5 or 10 years, a date) in the card. Each occurrence is a normal event; edit or delete one, or this and all following.
- **Undo.** Ctrl+Z takes back the last change (add, edit, delete, import). *Recent changes & undo…* in the ⇆ menu lists the last 30, each with Undo, and *Remove duplicates* clears identical copies (an .ics file imported twice) in one go. Importing a file skips what is already in the calendar. Adding a calendar link can be undone too, and if a connected calendar turns out to be a copy of another one, the dialog offers to remove it.
- **No typing needed for times.** The When field opens a picker: the next eight days as chips, a month to click in (wheel, arrows or a swipe for months and years), and hour/minute wheels for start and end: scroll them, drag them with the mouse, flick them with a finger, or click a number. Plus duration chips. With the keyboard, the way the wheels read (earlier is above): <kbd>↑</kbd> earlier, <kbd>↓</kbd> later, by 15 minutes and onto the quarter hour; <kbd>Shift</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> changes only the end; <kbd>PgUp</kbd>/<kbd>PgDn</kbd> a day earlier or later. Typing `fri 14:00-15:30` or `morgen 9 Uhr` still works.
- **Quick delete.** Right-click (or long-press) an event, press <kbd>Delete</kbd> on a focused one, or use the bin in its card. A single event asks once; a repeating one offers only this one, this and all following, or all of them. Events from Google are deleted there too; from a link they are hidden in SMAC. Undo is in the message that follows.
- **Editing is retyping.** Open an event and type a new line ("Gym fri 18:00 at FitX") into the text field at the top: title, date, time and place change together. Anything you changed by hand stays.
- **Suggestions for Title and Where.** An arrow on the right opens a list: what you used before (often and lately first), then common defaults. It opens only when you ask (the arrow, <kbd>↓</kbd>) or as you type, never by itself.
- **Esc closes one thing at a time**, innermost first: the month picker inside a card, then the card; a form inside Calendars, then Calendars, then the side panel. Android's Back button does the same.
- **Lively, not busy.** The calendar slides toward the day you pick (arrows, Today, or the small month on the left; a day already on screen lights up), events follow column by column, the small month slides between months. All of it switches off when the system asks for less motion.
- **Day, 3 days or week** (<kbd>D</kbd>, <kbd>3</kbd>, <kbd>W</kbd>). Phones start in Day view with a strip of the week's days; swipe left or right to go on. Week view: drag over the hours you need to create an event for exactly that range (snaps to 15 minutes); a click gives a one-hour slot. Rest the mouse on an event and its card opens in place with everything it holds; move away and it closes; one click edits. On a touch screen a tap opens the card and its Edit button edits. Cards lift and tilt toward the cursor (the same feel as the rooms on our hackathon 3D campus map).
- **Colours by themselves.** An event's colour follows from its title, so every "Work" looks the same and the week isn't one block of blue. Deadlines are rose. Events from Google and from links are coloured the same way: it's one calendar.
- **Sidebar.** Mini month, deadlines with the time left ("5 h 20 min left", "2 d left"), up next (the next 24 hours) with a countdown; three at a time with a thin scrollbar.
- **Sign in with Google** (optional, see below): the same SMAC calendar on every device, with the Google calendars you pick merged into it. Nothing named SMAC appears in your Google Calendar.
- **Any calendar by link (Outlook, iCloud, Google, school timetables).** Paste a calendar's secret iCal link (Calendars dialog, with step-by-step help) and SMAC keeps a copy up to date: on start and every 15 minutes. No login.
- **Edit any event.** Change or delete a Google event in SMAC and it changes in Google Calendar too. A linked calendar can't be changed through its link, so your edits of its events are kept in SMAC, on all your devices; the original calendar keeps its version.
- **See what's connected.** The sidebar's *Calendars* list shows where your SMAC calendar is kept, every connected calendar and link, and a red dot when one has a problem.
- **Import / export `.ics`.** Works with Google Calendar, Outlook and Apple Calendar. Recurring events are expanded.
- **Light and dark theme**, and everything works without a mouse: <kbd>/</kbd> or <kbd>N</kbd> new event, <kbd>T</kbd> today, <kbd>←</kbd>/<kbd>→</kbd> back and forward, <kbd>D</kbd>/<kbd>3</kbd>/<kbd>W</kbd> day, 3 days, week, <kbd>M</kbd> month, deadlines and up next, <kbd>C</kbd> calendars. <kbd>↑</kbd>/<kbd>↓</kbd> and <kbd>PgUp</kbd>/<kbd>PgDn</kbd> scroll the hours; once an event is picked (<kbd>Tab</kbd> or a click), <kbd>↑</kbd>/<kbd>↓</kbd> go from event to event (its card shows) and <kbd>←</kbd>/<kbd>→</kbd> to the day before or after (past the edge, the week changes), <kbd>Enter</kbd> edits, <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes. In a card or panel <kbd>↑</kbd>/<kbd>↓</kbd> move between fields, <kbd>←</kbd>/<kbd>→</kbd> choose (Event/Deadline, colour, repeat, weekdays), arrows move in the month and the lists, <kbd>Tab</kbd> stays inside, <kbd>Enter</kbd> saves, <kbd>Esc</kbd> closes. Pasting anywhere opens the card.
- **Desktop app (Tauri 2).** A system-wide <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>E</kbd> on macOS) that works over Chrome and any other app, and a tray icon. The floating card is preloaded, so it appears instantly. Closing the window keeps SMAC in the tray.

## Android

- Select text in any app (Chrome, Gmail, WhatsApp, a PDF), open the **⋮** in the selection menu and tap **Add to SMAC**. The card opens filled in; tap Save.
- Or **Share → SMAC** from any app that shares text.
- The calendar itself works with one hand: Day / 3 days / Week, swipe between days, a + button for new events, wheels for the time that you flick with your thumb, the sidebar as a drawer (☰).
- **Swipes instead of buttons.** Swipe sideways on the days, the strip of the week, the mini month and the month in the When picker (the days follow your finger), and on the date chips for the next week. Slide a finger across Day / 3 days, Event / Deadline or the repeat choices to pick one. **Pinch** the calendar to make hours taller or see more of the day (remembered), and **pull down** at the top to sync.

## Your data and sync

Your calendar is stored **on the device** (an SQLite file in the app's data folder; in a browser, in the browser's storage). It works offline and needs no account. Export to `.ics` at any time.

**Updates keep everything.** The data folder is named after the app (`app.smac.calendar`), not the version, so installing a new SMAC over an old one keeps your events, links, sign-in and settings. As a safety net, the first start of a new version copies the database to `backups/` in that folder before anything else touches it (the last five are kept). Only uninstalling with *delete app data* ticked removes it.

Open **Calendars** (menu, or *+ Connect…* in the sidebar):

| | How |
|---|---|
| Google | **Sign in with Google** (or paste the calendar's *Secret address in iCal format*) |
| Outlook / Microsoft 365 | **Paste a link**: a *published* calendar's ICS link |
| iCloud | **Paste a link**: a *Public Calendar* link (webcal://) |

**Signing in with Google** does two things:

- **Your SMAC calendar is kept in your Google account**, as one hidden file in Google Drive's app data folder. It never shows up in Google Calendar, and SMAC can't see your other files. On the phone, open SMAC, sign in with the same account, and the same calendar is there. Devices sync on start, every 2 minutes, when you come back to the app and a few seconds after a change; each event's newer change wins, and deletions carry over. Every device keeps a full copy and works offline.
- **Your Google calendars** (Personal, Work, Birthdays, shared ones) are merged into it, every 5 minutes: tick the ones you want (only the main one is on at first). Change or delete one of their events in SMAC and SMAC does the same in Google Calendar, where you may change that calendar. Google doesn't let any app change birthdays (they belong to your contacts), so SMAC keeps those changes itself.

**Links** are read only at the source. Edit or delete one of their events in SMAC and SMAC keeps your version instead (in its own calendar, so it reaches your other devices too); the original stays as it is.

There is no SMAC server: every device talks to Google, or downloads your links, directly. Sign out removes the account's calendars from SMAC (Google's access is revoked too); your SMAC events stay on the device.

### For the publisher: one-time setup of the sign-in apps

Google only lets a registered app sign people in. **You do this once**, for the builds you hand out; people who install SMAC just click *Sign in*. It is free.

**Google** (about 10 minutes)

1. [console.cloud.google.com](https://console.cloud.google.com): create a project, e.g. "SMAC".
2. *APIs & Services → Library*: enable **Google Drive API** and **Google Calendar API**.
3. *Google Auth Platform → Branding*: app name "SMAC", your support email. *Audience*: **External**, then **Publish app** (in "Testing", sign-ins expire after 7 days). *Data access*: add the scopes `.../auth/drive.appdata`, `.../auth/calendar.events` and `.../auth/calendar.calendarlist.readonly`.
4. *Clients → Create client → Desktop app*. Copy the **Client ID** and **Client secret**.
5. GitHub → the repository → *Settings → Secrets and variables → Actions*: add `SMAC_GOOGLE_CLIENT_ID` and `SMAC_GOOGLE_CLIENT_SECRET`. The next Actions build includes them. (A desktop app's "secret" isn't secret in Google's sense: it is useless without the user's own sign-in.)

Until Google verifies the app (optional, needs a privacy-policy page), users see *"Google hasn't verified this app"*: *Advanced → Go to SMAC*, and at most 100 people can sign in. None of these scopes is a "restricted" one, so verification is a review form, not a paid security audit.

**Microsoft** sign-in (Outlook calendars and SMAC's copy in OneDrive) is in the code but switched off: registering an app needs a Microsoft Entra tenant, which a personal Microsoft account doesn't have. Outlook is connected by link until then. With a tenant, register an app for *personal and organizational accounts*, redirect `http://localhost`, public client flows on, delegated `Calendars.Read`, `Files.ReadWrite.AppFolder`, `User.Read`, `offline_access`, and set `SMAC_MICROSOFT_CLIENT_ID`.

For a local build, put Google's downloaded client JSON at `src-tauri/oauth/google.json` (git-ignored), or set the same names as environment variables before `npm run app:build`. A build without them shows "not set up in this build" and still offers *Paste a link*.

## Run it

Needs [Node.js](https://nodejs.org) 20+ and, for the desktop app, [Rust](https://rustup.rs) plus the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (on Windows: the C++ build tools).

```bash
npm install
npm run dev      # the UI in a browser at http://localhost:1420 (no global shortcut there)
npm test         # parser corpus (5,300+ cases), repeat rules, .ics, Google and Outlook mapping, the sync merge, helpers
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
                   accounts.ts (Google, Microsoft, iCloud), cloudCopy.ts (the three-way merge of SMAC's copy),
                   gcalMap.ts (Google events <-> SMAC), editing.ts (where an edit goes: SMAC, Google, or a
                   stand-in for a linked event), view.ts (day/3 days/week)
  App.tsx          the calendar window
  QuickWindow.tsx  the floating Ctrl+E window
src-tauri/src/
  desktop.rs       tray, global shortcut, showing the card on the screen you're working on
  selection.rs     reads the selected text: Linux primary selection, else copy and restore the clipboard
  accounts.rs      Google and Microsoft sign-in (OAuth with PKCE, loopback redirect), tokens, the allowed
                   API calls (iCloud CalDAV code is kept but no longer offered)
src-tauri/gen/android/
  .../MainActivity.kt   "Add to SMAC" in the text-selection menu and Share, handed to the web UI
```

## Roadmap

1. **Selection hint**: select something with a date and a small "Add?" bubble appears over the tray icon, no shortcut needed.
2. **Verify the Google app**, so the "unverified" screen and the 100-user limit go away.
3. **More languages** as optional packs (chrono-node already has French, Spanish, Dutch, Italian, Portuguese, Swedish and more; each needs its cue words and tests before it's offered).
4. Drag to move or resize events, month view, several events from one paste, a setting to change the shortcut, start with the OS.

On macOS SMAC needs the Accessibility permission to copy your selection. On Linux under Wayland, global shortcuts depend on the desktop environment.
