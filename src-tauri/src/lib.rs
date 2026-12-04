//! SMAC, the smart calendar.
//!
//! The web UI (React, in ../src) does the parsing and the calendar. This side owns what a web page
//! cannot do: a system-wide shortcut, a tray icon, reading the text selected in another app, and a
//! floating window that is already loaded (hidden) so it appears the moment the shortcut is pressed.

use std::sync::Mutex;
use tauri::State;

#[cfg(desktop)]
mod desktop;
mod accounts;
mod backup;
#[cfg(desktop)]
mod selection;

/// Text captured by the last shortcut press, waiting for the quick-add window to pick it up.
#[derive(Default)]
pub struct Capture(pub Mutex<Option<String>>);

/// Called by the quick-add window when it opens. Returns the captured text once.
#[tauri::command]
fn take_capture(state: State<'_, Capture>) -> Option<String> {
    state.0.lock().ok()?.take()
}

/// Largest calendar feed we read (a busy Google calendar over several years is around 1-3 MB).
const MAX_FEED_BYTES: u64 = 10 * 1024 * 1024;

/// Downloads a calendar subscription (the secret iCal link of a Google or Outlook calendar).
/// Only https, at most MAX_FEED_BYTES, and only an answer that really is a calendar. The web view
/// cannot fetch these itself: Google and Outlook do not allow cross-origin requests.
#[tauri::command]
async fn fetch_ics(url: String) -> Result<String, String> {
    let url = url.trim().replacen("webcal://", "https://", 1);
    if !url.starts_with("https://") {
        return Err("Only https:// calendar links are supported.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        let resp = ureq::get(&url)
            .timeout(std::time::Duration::from_secs(25))
            .set("User-Agent", "SMAC-calendar")
            .call()
            .map_err(|e| match e {
                ureq::Error::Status(code, _) => format!("The calendar server answered {code}. Is the link still valid?"),
                other => format!("Could not reach the calendar: {other}"),
            })?;
        let mut body = String::new();
        resp.into_reader()
            .take(MAX_FEED_BYTES)
            .read_to_string(&mut body)
            .map_err(|e| format!("Could not read the calendar: {e}"))?;
        if !body.contains("BEGIN:VCALENDAR") {
            return Err("That link did not return a calendar (.ics).".into());
        }
        Ok(body)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // A second launch (double-clicking the app again) just brings the running one forward.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        desktop::show_main(app);
    }));

    builder
        .manage(Capture::default())
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            take_capture,
            fetch_ics,
            accounts::account_status,
            accounts::account_set_client,
            accounts::account_sign_in,
            accounts::account_sign_out,
            accounts::account_api,
            accounts::apple_status,
            accounts::apple_sign_in,
            accounts::apple_sign_out,
            accounts::apple_caldav,
            accounts::open_help,
        ])
        .setup(|app| {
            // Before the web view opens the database (and migrates it): a copy, once per new version.
            backup::on_start(app);
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            #[cfg(desktop)]
            desktop::setup(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the calendar hides it to the tray, so the shortcut keeps working.
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            #[cfg(not(desktop))]
            let _ = (window, event);
        })
        .run(tauri::generate_context!())
        .expect("error while running SMAC");
}
