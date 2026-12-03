//! SMAC, the smart calendar.
//!
//! The web UI (React, in ../src) does the parsing and the calendar. This side owns what a web page
//! cannot do: a system-wide shortcut, a tray icon, reading the text selected in another app, and a
//! floating window that is already loaded (hidden) so it appears the moment the shortcut is pressed.

use std::sync::Mutex;
use tauri::State;

#[cfg(desktop)]
mod desktop;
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
        .invoke_handler(tauri::generate_handler![take_capture])
        .setup(|app| {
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
