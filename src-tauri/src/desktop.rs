//! Tray icon, the Ctrl+E (Cmd+E on macOS) shortcut, and showing the quick-add window.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, PhysicalPosition};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

use crate::{selection, Capture};

#[cfg(target_os = "macos")]
const PRIMARY: Modifiers = Modifiers::SUPER;
#[cfg(not(target_os = "macos"))]
const PRIMARY: Modifiers = Modifiers::CONTROL;

#[cfg(target_os = "macos")]
const SHORTCUT_LABEL: &str = "Cmd+E";
#[cfg(not(target_os = "macos"))]
const SHORTCUT_LABEL: &str = "Ctrl+E";

pub fn setup(app: &mut App) -> tauri::Result<()> {
    build_tray(app)?;

    let quick_add = Shortcut::new(Some(PRIMARY), Code::KeyE);
    app.handle().plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, shortcut, event| {
                if shortcut == &quick_add && event.state() == ShortcutState::Pressed {
                    let app = app.clone();
                    // Copying the selection waits a few milliseconds; keep that off the event loop.
                    std::thread::spawn(move || {
                        let text = selection::grab();
                        open_quick(&app, text);
                    });
                }
            })
            .build(),
    )?;
    if let Err(e) = app.global_shortcut().register(quick_add) {
        // Another program already owns the shortcut. The tray menu still works.
        log::warn!("could not register {SHORTCUT_LABEL}: {e}");
    }
    Ok(())
}

fn build_tray(app: &mut App) -> tauri::Result<()> {
    let quick = MenuItem::with_id(app, "quick", format!("Quick add\t{SHORTCUT_LABEL}"), true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open calendar", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit SMAC", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&quick, &open, &PredefinedMenuItem::separator(app)?, &quit])?;

    let mut tray = TrayIconBuilder::with_id("smac")
        .tooltip(format!("SMAC: select text anywhere, press {SHORTCUT_LABEL}"))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quick" => open_quick(app, None),
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Hands the captured text to the (already loaded, hidden) quick-add window and shows it
/// near the top of the screen the mouse is on.
pub fn open_quick(app: &AppHandle, text: Option<String>) {
    if let Ok(mut slot) = app.state::<Capture>().0.lock() {
        *slot = Some(text.unwrap_or_default());
    }
    let Some(win) = app.get_webview_window("quick") else { return };

    let placed = (|| {
        let cursor = app.cursor_position().ok()?;
        let monitor = app.monitor_from_point(cursor.x, cursor.y).ok()??;
        let area = monitor.work_area();
        let size = win.outer_size().ok()?;
        let x = area.position.x + (area.size.width as i32 - size.width as i32) / 2;
        let y = area.position.y + (area.size.height as f64 * 0.16) as i32;
        win.set_position(PhysicalPosition::new(x, y)).ok()
    })();
    if placed.is_none() {
        let _ = win.center();
    }

    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit_to("quick", "smac:capture", ());
}
