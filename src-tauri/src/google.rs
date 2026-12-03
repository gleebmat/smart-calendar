//! Google sign-in and a narrow proxy to the Google Calendar API.
//!
//! Sign-in is OAuth 2.0 for installed apps: PKCE plus a redirect to a port on 127.0.0.1 that SMAC
//! listens on for a few minutes. The tokens stay on this side (in the app's data folder); the web view
//! only asks for Calendar API calls and gets the answers, never a token.
//!
//! The OAuth client (ID and secret of a "Desktop app" client in the user's own Google Cloud project)
//! comes from the build (SMAC_GOOGLE_CLIENT_ID / SMAC_GOOGLE_CLIENT_SECRET) or is pasted once in the app.

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const API: &str = "https://www.googleapis.com";
/// Create and manage the calendars SMAC makes (and their events), and read the others. SMAC can never
/// change or delete anything in the user's other calendars.
const SCOPES: &str =
    "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.readonly";
const SIGN_IN_WAIT: Duration = Duration::from_secs(300);

#[derive(Serialize, Deserialize, Default, Clone)]
struct Stored {
    #[serde(default)]
    client_id: String,
    #[serde(default)]
    client_secret: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    access_token: Option<String>,
    /// Seconds since 1970 when the access token runs out.
    #[serde(default)]
    expires_at: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// An OAuth client is known (built in or pasted).
    configured: bool,
    /// The client came with the build; there is nothing to paste.
    built_in: bool,
    signed_in: bool,
}

#[derive(Serialize)]
pub struct ApiAnswer {
    status: u16,
    body: String,
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("google.json"))
}

fn load(app: &AppHandle) -> Stored {
    let mut s: Stored = path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    if let Some((id, secret)) = built_in_client() {
        if s.client_id.is_empty() {
            s.client_id = id.to_string();
            s.client_secret = secret.to_string();
        }
    }
    s
}

/// The OAuth client baked in at build time, if the build had one (an unset CI secret arrives empty).
fn built_in_client() -> Option<(&'static str, &'static str)> {
    let id = option_env!("SMAC_GOOGLE_CLIENT_ID").filter(|v| !v.trim().is_empty())?;
    Some((id.trim(), option_env!("SMAC_GOOGLE_CLIENT_SECRET").unwrap_or("").trim()))
}

fn save(app: &AppHandle, s: &Stored) -> Result<(), String> {
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    fs::write(path(app)?, text).map_err(|e| e.to_string())
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn random_token(bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; bytes];
    getrandom::getrandom(&mut buf).map_err(|e| e.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}

fn enc(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn dec(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(v) => {
                        out.push(v);
                        i += 2;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn ureq_error(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(code, r) => {
            let body = r.into_string().unwrap_or_default();
            let msg = serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| {
                    v.get("error_description")
                        .or_else(|| v.pointer("/error/message"))
                        .or_else(|| v.get("error"))
                        .and_then(|m| m.as_str().map(str::to_string))
                })
                .unwrap_or(body);
            format!("Google answered {code}: {msg}")
        }
        ureq::Error::Transport(t) => format!("Could not reach Google: {t}"),
    }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).build()
}

/// Stores the tokens from a token-endpoint answer.
fn take_tokens(s: &mut Stored, answer: &str) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(answer).map_err(|e| e.to_string())?;
    let token = v.get("access_token").and_then(|t| t.as_str()).ok_or("Google sent no access token")?;
    s.access_token = Some(token.to_string());
    s.expires_at = now() + v.get("expires_in").and_then(|t| t.as_u64()).unwrap_or(3600);
    if let Some(r) = v.get("refresh_token").and_then(|t| t.as_str()) {
        s.refresh_token = Some(r.to_string());
    }
    Ok(())
}

/// A valid access token, refreshed when it runs out within a minute.
fn access_token(app: &AppHandle, force_refresh: bool) -> Result<String, String> {
    let mut s = load(app);
    if !force_refresh {
        if let Some(t) = &s.access_token {
            if s.expires_at > now() + 60 {
                return Ok(t.clone());
            }
        }
    }
    let refresh = s.refresh_token.clone().ok_or("Not signed in to Google")?;
    let answer = agent()
        .post(TOKEN_URL)
        .send_form(&[
            ("client_id", s.client_id.as_str()),
            ("client_secret", s.client_secret.as_str()),
            ("refresh_token", refresh.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .map_err(|e| {
            let msg = ureq_error(e);
            if msg.contains("invalid_grant") {
                // Revoked in the Google account, or expired: forget it, so the app shows "Sign in" again.
                let mut s = load(app);
                s.refresh_token = None;
                s.access_token = None;
                let _ = save(app, &s);
                return "Google signed SMAC out (the access was revoked or ran out). Please sign in again.".to_string();
            }
            msg
        })?
        .into_string()
        .map_err(|e| e.to_string())?;
    take_tokens(&mut s, &answer)?;
    save(app, &s)?;
    Ok(s.access_token.unwrap_or_default())
}

#[tauri::command]
pub fn google_status(app: AppHandle) -> Status {
    let s = load(&app);
    Status {
        configured: !s.client_id.is_empty(),
        built_in: built_in_client().is_some(),
        signed_in: s.refresh_token.is_some(),
    }
}

/// Remembers the OAuth client the user created in their Google Cloud project.
#[tauri::command]
pub fn google_set_client(app: AppHandle, client_id: String, client_secret: String) -> Result<(), String> {
    let id = client_id.trim();
    if !id.ends_with(".apps.googleusercontent.com") {
        return Err("That is not an OAuth client ID: it ends in .apps.googleusercontent.com".into());
    }
    let mut s = load(&app);
    s.client_id = id.to_string();
    s.client_secret = client_secret.trim().to_string();
    s.refresh_token = None;
    s.access_token = None;
    save(&app, &s)
}

/// Opens Google's sign-in page in the browser and waits (up to five minutes) for the answer.
#[tauri::command]
pub async fn google_sign_in(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || sign_in(&app)).await.map_err(|e| e.to_string())?
}

fn sign_in(app: &AppHandle) -> Result<(), String> {
    let mut s = load(app);
    if s.client_id.is_empty() {
        return Err("Set up the Google client first.".into());
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}", listener.local_addr().map_err(|e| e.to_string())?.port());

    let verifier = random_token(48)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_token(16)?;
    let url = format!(
        "{AUTH_URL}?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={challenge}&code_challenge_method=S256&state={state}&access_type=offline&prompt=consent",
        enc(&s.client_id),
        enc(&redirect),
        enc(SCOPES),
    );
    app.opener().open_url(url, None::<&str>).map_err(|e| format!("Could not open the browser: {e}"))?;

    let deadline = Instant::now() + SIGN_IN_WAIT;
    let code = loop {
        if Instant::now() > deadline {
            return Err("Sign-in took longer than five minutes. Please try again.".into());
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(result) = answer_redirect(stream, &state) {
                    break result?;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    };

    let answer = agent()
        .post(TOKEN_URL)
        .send_form(&[
            ("client_id", s.client_id.as_str()),
            ("client_secret", s.client_secret.as_str()),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .map_err(ureq_error)?
        .into_string()
        .map_err(|e| e.to_string())?;
    take_tokens(&mut s, &answer)?;
    if s.refresh_token.is_none() {
        return Err("Google gave no lasting access. Remove SMAC under myaccount.google.com/permissions and sign in again.".into());
    }
    save(app, &s)
}

/// Reads the browser's request to the redirect address. None for requests that are not the answer
/// (the browser asking for /favicon.ico); otherwise the code, or the error Google reported.
fn answer_redirect(mut stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 8192];
    let n = stream.read(&mut buf).ok()?;
    let request = String::from_utf8_lossy(&buf[..n]);
    let target = request.lines().next()?.split_whitespace().nth(1)?.to_string();
    let Some(query) = target.strip_prefix("/?") else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return None;
    };
    let mut code = None;
    let mut error = None;
    let mut got_state = None;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        match k {
            "code" => code = Some(dec(v)),
            "error" => error = Some(dec(v)),
            "state" => got_state = Some(dec(v)),
            _ => {}
        }
    }
    let result = if got_state.as_deref() != Some(state) {
        Err("The sign-in answer did not match this request. Please try again.".to_string())
    } else if let Some(e) = error {
        Err(if e == "access_denied" { "Sign-in was cancelled.".to_string() } else { format!("Google said: {e}") })
    } else {
        code.ok_or_else(|| "Google sent no code.".to_string())
    };
    let (title, line) = if result.is_ok() {
        ("Signed in", "SMAC is connected to your Google Calendar. You can close this tab and go back to SMAC.")
    } else {
        ("Not signed in", "Something went wrong. Go back to SMAC and try again.")
    };
    let page = format!(
        "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>SMAC · {title}</title>\
         <body style='font:16px system-ui;display:grid;place-items:center;height:90vh;margin:0;background:#f3f5f8;color:#2a2420'>\
         <div style='max-width:420px;padding:24px;border-radius:10px;background:#fff;box-shadow:0 18px 40px -18px #0004'>\
         <h2 style='margin:0 0 8px;color:#2f5be0'>{title}</h2><p style='margin:0;line-height:1.5'>{line}</p></div>"
    );
    let _ = stream.write_all(
        format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len())
            .as_bytes(),
    );
    Some(result)
}

/// Forgets the tokens and asks Google to revoke them. The OAuth client stays, for signing in again.
#[tauri::command]
pub async fn google_sign_out(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = load(&app);
        if let Some(t) = s.refresh_token.take() {
            let _ = agent().post(REVOKE_URL).send_form(&[("token", t.as_str())]);
        }
        s.access_token = None;
        s.expires_at = 0;
        save(&app, &s)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// One Calendar API call: `path` under https://www.googleapis.com/calendar/v3/, an optional JSON body.
/// Only the Calendar API can be reached this way.
#[tauri::command]
pub async fn google_api(
    app: AppHandle,
    method: String,
    path: String,
    query: Option<Vec<(String, String)>>,
    body: Option<serde_json::Value>,
) -> Result<ApiAnswer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !path.starts_with("/calendar/v3/") || path.contains("..") {
            return Err("Only the Google Calendar API can be called".to_string());
        }
        let method = method.to_uppercase();
        if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
            return Err(format!("Method {method} is not allowed"));
        }
        let call = |token: &str| {
            let mut req = agent().request(&method, &format!("{API}{path}")).set("Authorization", &format!("Bearer {token}"));
            for (k, v) in query.iter().flatten() {
                req = req.query(k, v);
            }
            match &body {
                Some(b) => req.set("Content-Type", "application/json").send_string(&b.to_string()),
                None => req.call(),
            }
        };
        let mut result = call(&access_token(&app, false)?);
        if let Err(ureq::Error::Status(401, _)) = result {
            result = call(&access_token(&app, true)?);
        }
        match result {
            Ok(r) => Ok(ApiAnswer { status: r.status(), body: r.into_string().unwrap_or_default() }),
            Err(ureq::Error::Status(status, r)) => Ok(ApiAnswer { status, body: r.into_string().unwrap_or_default() }),
            Err(e) => Err(ureq_error(e)),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percent_round_trip() {
        let s = "4/0Ab_c-d.e~f g+h&i=j%";
        assert_eq!(dec(&enc(s)), s);
        assert_eq!(dec("a+b%2Fc"), "a b/c");
    }
}
