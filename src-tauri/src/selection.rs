//! Reads the text selected in whatever app is in front.
//!
//! Linux has a "primary selection" that holds the selected text without copying, so we just read it.
//! Windows and macOS do not: we briefly empty the clipboard, send Ctrl+C / Cmd+C to the app in front,
//! read what arrives, and put the user's clipboard back the way it was.

use std::thread::sleep;
use std::time::Duration;

use arboard::Clipboard;

/// The selected text, or None when nothing is selected.
pub fn grab() -> Option<String> {
    #[cfg(target_os = "linux")]
    if let Some(text) = primary_selection() {
        return Some(text);
    }
    copy_selection()
}

#[cfg(target_os = "linux")]
fn primary_selection() -> Option<String> {
    use arboard::{GetExtLinux, LinuxClipboardKind};
    let mut cb = Clipboard::new().ok()?;
    let text = cb.get().clipboard(LinuxClipboardKind::Primary).text().ok()?;
    non_empty(text)
}

fn copy_selection() -> Option<String> {
    let mut cb = Clipboard::new().ok()?;

    // Remember what the user had on the clipboard (text or an image) to restore it afterwards.
    let saved_text = cb.get_text().ok();
    let saved_image = if saved_text.is_none() { cb.get_image().ok() } else { None };

    // Empty it, so that anything showing up afterwards must be the selection.
    if let Err(e) = cb.clear() {
        log::warn!("selection: cannot clear the clipboard: {e}");
    }

    // The user is still holding the shortcut keys. A short pause lets E come up first.
    sleep(Duration::from_millis(60));
    send_copy();

    let mut grabbed = None;
    for _ in 0..16 {
        sleep(Duration::from_millis(20));
        if let Ok(text) = cb.get_text() {
            if !text.is_empty() {
                grabbed = Some(text);
                break;
            }
        }
    }

    log::info!("selection: copied {} chars", grabbed.as_ref().map_or(0, |t| t.chars().count()));

    // Put the clipboard back.
    match (saved_text, saved_image) {
        (Some(text), _) => {
            let _ = cb.set_text(text);
        }
        (None, Some(image)) => {
            let _ = cb.set_image(image);
        }
        _ => {
            let _ = cb.clear();
        }
    }

    grabbed.and_then(non_empty)
}

fn send_copy() {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    let Ok(mut enigo) = Enigo::new(&Settings::default()) else {
        log::warn!("cannot simulate keys (on macOS: allow SMAC under Privacy & Security > Accessibility)");
        return;
    };

    // Physical key codes, so the copy works with any keyboard layout (Cyrillic, German, ...).
    #[cfg(target_os = "windows")]
    let (modifier, c) = (Key::Control, Key::Other(0x43)); // VK_C
    #[cfg(target_os = "macos")]
    let (modifier, c) = (Key::Meta, Key::Other(8)); // kVK_ANSI_C
    #[cfg(target_os = "linux")]
    let (modifier, c) = (Key::Control, Key::Unicode('c'));

    // No key-up for Shift or Alt here: they are not part of the shortcut, and on Windows a lone
    // Alt key-up puts an app with a menu bar (Notepad, Explorer) into menu mode, which eats the copy.
    let sent = enigo
        .key(modifier, Direction::Press)
        .and_then(|_| enigo.key(c, Direction::Click))
        .and_then(|_| enigo.key(modifier, Direction::Release));
    if let Err(e) = sent {
        log::warn!("selection: cannot send the copy keys: {e}");
    }
}

fn non_empty(text: String) -> Option<String> {
    let trimmed = text.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_string())
}
