//! A copy of the calendar before an update touches it.
//!
//! Everything SMAC stores lives in per-user folders named after the app's identifier, which updates
//! never change, so an update keeps it. New versions only add to the database (new columns, never a
//! rewrite), but as a safety net the first start of a new version copies the database to
//! `backups/` first, before the web view opens it and runs its migrations. The last five are kept.

use std::fs;
use std::path::Path;
use tauri::Manager;

const KEEP: usize = 5;

pub fn on_start(app: &tauri::App) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    let version = app.package_info().version.to_string();
    if let Err(e) = backup_if_new_version(&dir, &version) {
        log::warn!("backup before update failed: {e}");
    }
}

fn backup_if_new_version(dir: &Path, version: &str) -> std::io::Result<()> {
    let mark = dir.join("version.txt");
    let before = fs::read_to_string(&mark).unwrap_or_default();
    let before = before.trim();
    if before == version {
        return Ok(());
    }
    let db = dir.join("smac.db");
    if db.exists() {
        let backups = dir.join("backups");
        fs::create_dir_all(&backups)?;
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let from = if before.is_empty() { "earlier" } else { before };
        let name = format!("smac-{from}-to-{version}-{stamp}");
        // The write-ahead log holds the latest changes until SQLite folds them in: copy it too.
        for ext in ["db", "db-wal", "db-shm"] {
            let src = dir.join(format!("smac.{ext}"));
            if src.exists() {
                fs::copy(&src, backups.join(format!("{name}.{ext}")))?;
            }
        }
        prune(&backups)?;
    } else {
        fs::create_dir_all(dir)?;
    }
    fs::write(&mark, version)
}

/// Keeps the newest KEEP backups (each is a .db with its -wal/-shm).
fn prune(backups: &Path) -> std::io::Result<()> {
    let mut sets: Vec<String> = fs::read_dir(backups)?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter_map(|n| n.strip_suffix(".db").map(str::to_string))
        .collect();
    sets.sort_by_key(|n| n.rsplit('-').next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0));
    let drop = sets.len().saturating_sub(KEEP);
    for name in &sets[..drop] {
        for ext in ["db", "db-wal", "db-shm"] {
            let _ = fs::remove_file(backups.join(format!("{name}.{ext}")));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_once_per_version_and_keeps_five() {
        let dir = std::env::temp_dir().join(format!("smac-backup-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("smac.db"), b"events").unwrap();
        fs::write(dir.join("smac.db-wal"), b"latest").unwrap();

        backup_if_new_version(&dir, "0.2.0").unwrap();
        let count = || fs::read_dir(dir.join("backups")).unwrap().filter(|e| e.as_ref().unwrap().file_name().to_string_lossy().ends_with(".db")).count();
        assert_eq!(count(), 1);
        let wal = fs::read_dir(dir.join("backups")).unwrap().filter_map(|e| e.ok()).find(|e| e.file_name().to_string_lossy().ends_with(".db-wal")).unwrap();
        assert_eq!(fs::read(wal.path()).unwrap(), b"latest");

        backup_if_new_version(&dir, "0.2.0").unwrap(); // same version: nothing new
        assert_eq!(count(), 1);

        for v in 3..10 {
            fs::write(dir.join("backups").join(format!("smac-x-to-y-{v}.db")), b"").unwrap();
        }
        backup_if_new_version(&dir, "0.3.0").unwrap();
        assert_eq!(count(), KEEP);
        assert_eq!(fs::read_to_string(dir.join("version.txt")).unwrap(), "0.3.0");
        let _ = fs::remove_dir_all(&dir);
    }
}
