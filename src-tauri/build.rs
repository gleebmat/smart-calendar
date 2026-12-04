//! Local builds take the sign-in clients from `src-tauri/oauth/` (git-ignored) when the environment
//! doesn't set them (CI sets them from repository secrets):
//!   oauth/google.json     the JSON Google Cloud offers to download for a Desktop client
//!   oauth/microsoft.json  {"client_id": "..."} (the Application (client) ID from Entra)
use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=oauth");
    for var in ["SMAC_GOOGLE_CLIENT_ID", "SMAC_GOOGLE_CLIENT_SECRET", "SMAC_MICROSOFT_CLIENT_ID"] {
        println!("cargo:rerun-if-env-changed={var}");
    }
    let read = |name: &str| -> Option<serde_json::Value> {
        let text = std::fs::read_to_string(Path::new("oauth").join(name)).ok()?;
        serde_json::from_str(&text).ok()
    };
    let set = |var: &str, value: Option<&str>| {
        if std::env::var(var).map(|v| v.trim().is_empty()).unwrap_or(true) {
            if let Some(v) = value.filter(|v| !v.is_empty()) {
                println!("cargo:rustc-env={var}={v}");
            }
        }
    };
    if let Some(g) = read("google.json") {
        let c = g.get("installed").unwrap_or(&g);
        set("SMAC_GOOGLE_CLIENT_ID", c.get("client_id").and_then(|v| v.as_str()));
        set("SMAC_GOOGLE_CLIENT_SECRET", c.get("client_secret").and_then(|v| v.as_str()));
    }
    if let Some(m) = read("microsoft.json") {
        set("SMAC_MICROSOFT_CLIENT_ID", m.get("client_id").and_then(|v| v.as_str()));
    }
    tauri_build::build()
}
