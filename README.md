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
- **Sign in with Google, Microsoft or iCloud** (optional, see below): the same SMAC calendar on every device, and the account's own calendars shown next to it, read only. Nothing named SMAC appears in your Google, Outlook or Apple calendars.
- **Any calendar by link (Outlook, iCloud, Google, school timetables).** Paste a calendar's secret iCal link (Calendars dialog, with step-by-step help) and SMAC keeps a copy up to date: on start and every 15 minutes. One way, no login.
- **See what's connected.** The sidebar's *Calendars* list shows where your SMAC calendar is kept, every connected calendar and link, and a red dot when one has a problem.
- **Import / export `.ics`.** Works with Google Calendar, Outlook and Apple Calendar. Recurring events are expanded.
- **Light and dark theme**, keyboard first: <kbd>/</kbd> or <kbd>N</kbd> new event, <kbd>T</kbd> today, <kbd>←</kbd>/<kbd>→</kbd> back and forward; pasting anywhere opens the card.
- **Desktop app (Tauri 2).** A system-wide <kbd>Ctrl</kbd>+<kbd>E</kbd> (<kbd>⌘</kbd>+<kbd>E</kbd> on macOS) that works over Chrome and any other app, and a tray icon. The floating card is preloaded, so it appears instantly. Closing the window keeps SMAC in the tray.

## Android

- Select text in any app (Chrome, Gmail, WhatsApp, a PDF), open the **⋮** in the selection menu and tap **Add to SMAC**. The card opens filled in; tap Save.
- Or **Share → SMAC** from any app that shares text.
- The calendar itself works with one hand: Day / 3 days / Week, swipe between days, a + button for new events, wheels for the time that you flick with your thumb, the sidebar as a drawer (☰).

## Your data and sync

Your calendar is stored **on the device** (an SQLite file in the app's data folder; in a browser, in the browser's storage). It works offline and needs no account. Export to `.ics` at any time.

Open **Calendars** (menu, or *+ Connect…* in the sidebar). Each of Google, Outlook and iCloud has two ways in:

| | Sign in | Paste a link |
|---|---|---|
| Google | **Sign in with Google** | the calendar's *Secret address in iCal format* |
| Outlook / Microsoft 365 | **Sign in with Microsoft** | a *published* calendar's ICS link |
| iCloud | **Connect iCloud**: Apple ID + an app-specific password | a *Public Calendar* link (webcal://) |

**Signing in with Google or Microsoft** does two things:

- **Your SMAC calendar is kept in that account**, as one hidden file in the app's own storage (Google Drive's app data folder, OneDrive's *Apps* folder). It never shows up in Google Calendar or Outlook, and SMAC can't see your other files. On the phone, open SMAC, sign in with the same account, and the same calendar is there. Devices sync on start, every 2 minutes, when you come back to the app and a few seconds after a change; each event's newer change wins, and deletions carry over. Every device keeps a full copy and works offline. With both accounts signed in, you choose which one keeps it.
- **The account's calendars** (Personal, Work, Birthdays, shared ones) are shown next to yours, read only, every 5 minutes. Tick the ones you want and pick their colours. SMAC asks only for *read* access to calendars, so it can't change or add anything there.

**iCloud** has no app storage that other apps may use, so it only shows your iCloud calendars (read only). Apple doesn't let apps sign in with your real password: make an *app-specific password* at [account.apple.com](https://account.apple.com/account/manage) → *Sign-In and Security → App-Specific Passwords* and paste it into SMAC (the form links there). It is stored on the device and only sent to Apple.

There is no SMAC server: every device talks to Google, Microsoft or Apple directly. Sign out removes the account's calendars from SMAC (Google's access is revoked too); your SMAC events stay on the device.

### For the publisher: one-time setup of the sign-in apps

Google and Microsoft only let a registered app sign people in. **You do this once**, for the builds you hand out; people who install SMAC just click *Sign in*. Both are free.

**Google** (about 10 minutes)

1. [console.cloud.google.com](https://console.cloud.google.com): create a project, e.g. "SMAC".
2. *APIs & Services → Library*: enable **Google Drive API** and **Google Calendar API**.
3. *Google Auth Platform → Branding*: app name "SMAC", your support email. *Audience*: **External**, then **Publish app** (in "Testing", sign-ins expire after 7 days). *Data access*: add the scopes `.../auth/drive.appdata` and `.../auth/calendar.readonly`.
4. *Clients → Create client → Desktop app*. Copy the **Client ID** and **Client secret**.
5. GitHub → the repository → *Settings → Secrets and variables → Actions*: add `SMAC_GOOGLE_CLIENT_ID` and `SMAC_GOOGLE_CLIENT_SECRET`. The next Actions build includes them. (A desktop app's "secret" isn't secret in Google's sense: it is useless without the user's own sign-in.)

Until Google verifies the app (optional, needs a privacy-policy page), users see *"Google hasn't verified this app"*: *Advanced → Go to SMAC*, and at most 100 people can sign in. Neither scope is a "restricted" one, so verification is a review form, not a paid security audit.

**Microsoft** (about 5 minutes)

1. [entra.microsoft.com](https://entra.microsoft.com) (any Microsoft account works) → *App registrations → New registration*. Name "SMAC"; *Supported account types*: **Accounts in any organizational directory and personal Microsoft accounts**.
2. *Authentication → Add a platform → Mobile and desktop applications*: redirect URI `http://localhost`. Set **Allow public client flows** to *Yes*.
3. *API permissions → Add → Microsoft Graph → Delegated*: `Calendars.Read`, `Files.ReadWrite.AppFolder`, `User.Read`, `offline_access`.
4. Copy the *Application (client) ID* into the repository secret `SMAC_MICROSOFT_CLIENT_ID`. There is no secret.

Some work or school accounts only allow apps their admin has approved; personal Outlook.com and Hotmail accounts work as they are.

For a local build, set the same names as environment variables before `npm run app:build`. A build without them shows "not set up in this build" and still offers *Paste a link*.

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
                   gcalMap.ts (Google events -> SMAC), view.ts (day/3 days/week)
  App.tsx          the calendar window
  QuickWindow.tsx  the floating Ctrl+E window
src-tauri/src/
  desktop.rs       tray, global shortcut, showing the card on the screen you're working on
  selection.rs     reads the selected text: Linux primary selection, else copy and restore the clipboard
  accounts.rs      Google and Microsoft sign-in (OAuth with PKCE, loopback redirect), tokens, the allowed
                   API calls; iCloud CalDAV with an app-specific password
src-tauri/gen/android/
  .../MainActivity.kt   "Add to SMAC" in the text-selection menu and Share, handed to the web UI
```

## Roadmap

1. **Selection hint**: select something with a date and a small "Add?" bubble appears over the tray icon, no shortcut needed.
2. **Verify the Google app**, so the "unverified" screen and the 100-user limit go away.
3. **More languages** as optional packs (chrono-node already has French, Spanish, Dutch, Italian, Portuguese, Swedish and more; each needs its cue words and tests before it's offered).
4. Drag to move or resize events, month view, several events from one paste, a setting to change the shortcut, start with the OS.

On macOS SMAC needs the Accessibility permission to copy your selection. On Linux under Wayland, global shortcuts depend on the desktop environment.
