//! Accounts SMAC can sign in to, and a narrow proxy to their APIs.
//!
//! - Google and Microsoft: OAuth 2.0 for installed apps, PKCE plus a redirect to a port on this
//!   machine that SMAC listens on for a few minutes. With them SMAC keeps its own copy of the calendar
//!   in the account's hidden app storage (Google Drive's app data folder, OneDrive's app folder), so
//!   every device that signs in sees the same SMAC calendar, and it shows the account's calendars.
//! - Apple (iCloud): Apple offers no sign-in for other apps' calendar access, only CalDAV with an
//!   app-specific password. SMAC stores the Apple ID and that password and reads the calendars.
//!
//! Tokens and the Apple password stay on this side, in the app's data folder; the web view asks for
//! single API calls to a fixed list of addresses and gets the answers, never a token.
//!
//! The OAuth clients are SMAC's own, registered once by whoever publishes the app and built in
//! (SMAC_GOOGLE_CLIENT_ID / SMAC_GOOGLE_CLIENT_SECRET / SMAC_MICROSOFT_CLIENT_ID). A build without
//! them can be given a client in the app ("Use your own client").

use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

const SIGN_IN_WAIT: Duration = Duration::from_secs(300);
const MAX_ANSWER_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq)]
enum Provider {
    Google,
    Microsoft,
}

impl Provider {
    fn parse(s: &str) -> Result<Self, String> {
        match s {
            "google" => Ok(Self::Google),
            "microsoft" => Ok(Self::Microsoft),
            _ => Err(format!("Unknown account type {s}")),
        }
    }
    fn name(self) -> &'static str {
        match self {
            Self::Google => "Google",
            Self::Microsoft => "Microsoft",
        }
    }
    fn file(self) -> &'static str {
        match self {
            Self::Google => "google.json",
            Self::Microsoft => "microsoft.json",
        }
    }
    fn auth_url(self) -> &'static str {
        match self {
            Self::Google => "https://accounts.google.com/o/oauth2/v2/auth",
            Self::Microsoft => "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        }
    }
    fn token_url(self) -> &'static str {
        match self {
            Self::Google => "https://oauth2.googleapis.com/token",
            Self::Microsoft => "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        }
    }
    /// What SMAC asks for. Google: its own hidden app-data folder in Drive (nothing else in Drive), the
    /// list of the user's calendars, and their events, to show them and to save the user's edits back.
    /// Microsoft: its own app folder in OneDrive, reading calendars, the user's name.
    fn scopes(self) -> &'static str {
        match self {
            Self::Google => "https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly",
            Self::Microsoft => "offline_access User.Read Calendars.Read Files.ReadWrite.AppFolder",
        }
    }
    /// The only addresses the web view may call through account_api.
    fn api_prefixes(self) -> &'static [&'static str] {
        match self {
            Self::Google => &[
                "https://www.googleapis.com/calendar/v3/",
                "https://www.googleapis.com/drive/v3/files",
                "https://www.googleapis.com/upload/drive/v3/files",
            ],
            Self::Microsoft => &["https://graph.microsoft.com/v1.0/me/"],
        }
    }
    fn allows(self, url: &str) -> bool {
        !url.contains("..")
            && (self.api_prefixes().iter().any(|pre| url.starts_with(pre))
                || (self == Self::Microsoft && url == "https://graph.microsoft.com/v1.0/me"))
    }
    fn built_in_client(self) -> Option<(&'static str, &'static str)> {
        let (id, secret) = match self {
            Self::Google => (option_env!("SMAC_GOOGLE_CLIENT_ID"), option_env!("SMAC_GOOGLE_CLIENT_SECRET")),
            Self::Microsoft => (option_env!("SMAC_MICROSOFT_CLIENT_ID"), None),
        };
        // An unset CI secret arrives as an empty string.
        let id = id.filter(|v| !v.trim().is_empty())?;
        Some((id.trim(), secret.unwrap_or("").trim()))
    }
    /// Google takes 127.0.0.1; Microsoft wants "localhost" (any port) for desktop apps.
    fn redirect_host(self) -> &'static str {
        match self {
            Self::Google => "127.0.0.1",
            Self::Microsoft => "localhost",
        }
    }
}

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
    /// The scopes the tokens were granted for; tokens from an older SMAC with other scopes are dropped.
    #[serde(default)]
    scopes: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// An OAuth client is known (built in or given in the app).
    configured: bool,
    /// The client came with the build; there is nothing to set up.
    built_in: bool,
    signed_in: bool,
}

#[derive(Serialize)]
pub struct ApiAnswer {
    status: u16,
    body: String,
    /// The answer's ETag, for a later conditional write (OneDrive).
    etag: Option<String>,
}

fn data_file(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

fn load(app: &AppHandle, p: Provider) -> Stored {
    let mut s: Stored = data_file(app, p.file())
        .ok()
        .and_then(|f| fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    if s.client_id.is_empty() {
        if let Some((id, secret)) = p.built_in_client() {
            s.client_id = id.to_string();
            s.client_secret = secret.to_string();
        }
    }
    if s.refresh_token.is_some() && s.scopes != p.scopes() {
        s.refresh_token = None;
        s.access_token = None;
    }
    s
}

fn save(app: &AppHandle, p: Provider, s: &Stored) -> Result<(), String> {
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    fs::write(data_file(app, p.file())?, text).map_err(|e| e.to_string())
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

fn http_error(who: &str, e: ureq::Error) -> String {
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
            format!("{who} answered {code}: {msg}")
        }
        ureq::Error::Transport(t) => format!("Could not reach {who}: {t}"),
    }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(30)).redirects(0).build()
}

fn read_body(r: ureq::Response) -> String {
    let mut body = String::new();
    let _ = r.into_reader().take(MAX_ANSWER_BYTES).read_to_string(&mut body);
    body
}

/// Stores the tokens from a token-endpoint answer.
fn take_tokens(p: Provider, s: &mut Stored, answer: &str) -> Result<(), String> {
    let v: serde_json::Value = serde_json::from_str(answer).map_err(|e| e.to_string())?;
    let token = v.get("access_token").and_then(|t| t.as_str()).ok_or_else(|| format!("{} sent no access token", p.name()))?;
    s.access_token = Some(token.to_string());
    s.expires_at = now() + v.get("expires_in").and_then(|t| t.as_u64()).unwrap_or(3600);
    if let Some(r) = v.get("refresh_token").and_then(|t| t.as_str()) {
        s.refresh_token = Some(r.to_string());
    }
    s.scopes = p.scopes().to_string();
    Ok(())
}

fn token_form<'a>(s: &'a Stored, extra: Vec<(&'a str, &'a str)>) -> Vec<(&'a str, &'a str)> {
    let mut form = vec![("client_id", s.client_id.as_str())];
    if !s.client_secret.is_empty() {
        form.push(("client_secret", s.client_secret.as_str()));
    }
    form.extend(extra);
    form
}

/// A valid access token, refreshed when it runs out within a minute.
fn access_token(app: &AppHandle, p: Provider, force_refresh: bool) -> Result<String, String> {
    let mut s = load(app, p);
    if !force_refresh {
        if let Some(t) = &s.access_token {
            if s.expires_at > now() + 60 {
                return Ok(t.clone());
            }
        }
    }
    let refresh = s.refresh_token.clone().ok_or_else(|| format!("Not signed in to {}", p.name()))?;
    let scopes = p.scopes();
    let mut extra = vec![("refresh_token", refresh.as_str()), ("grant_type", "refresh_token")];
    if p == Provider::Microsoft {
        extra.push(("scope", scopes));
    }
    let answer = agent()
        .post(p.token_url())
        .send_form(&token_form(&s, extra))
        .map_err(|e| {
            let msg = http_error(p.name(), e);
            if msg.contains("invalid_grant") {
                // Revoked in the account, or expired: forget it, so the app shows "Sign in" again.
                let mut s = load(app, p);
                s.refresh_token = None;
                s.access_token = None;
                let _ = save(app, p, &s);
                return format!("{} signed SMAC out (the access was revoked or ran out). Please sign in again.", p.name());
            }
            msg
        })?;
    let answer = read_body(answer);
    take_tokens(p, &mut s, &answer)?;
    save(app, p, &s)?;
    Ok(s.access_token.unwrap_or_default())
}

#[tauri::command]
pub fn account_status(app: AppHandle, provider: String) -> Result<Status, String> {
    let p = Provider::parse(&provider)?;
    let s = load(&app, p);
    Ok(Status { configured: !s.client_id.is_empty(), built_in: p.built_in_client().is_some(), signed_in: s.refresh_token.is_some() })
}

/// Remembers an OAuth client given in the app (for builds without a built-in one).
#[tauri::command]
pub fn account_set_client(app: AppHandle, provider: String, client_id: String, client_secret: String) -> Result<(), String> {
    let p = Provider::parse(&provider)?;
    let id = client_id.trim();
    match p {
        Provider::Google if !id.ends_with(".apps.googleusercontent.com") => {
            return Err("That is not a Google client ID: it ends in .apps.googleusercontent.com".into())
        }
        Provider::Microsoft if id.len() != 36 || id.chars().filter(|c| *c == '-').count() != 4 => {
            return Err("That is not a Microsoft application (client) ID: it looks like 1a2b3c4d-…-…".into())
        }
        _ => {}
    }
    let mut s = load(&app, p);
    s.client_id = id.to_string();
    s.client_secret = client_secret.trim().to_string();
    s.refresh_token = None;
    s.access_token = None;
    save(&app, p, &s)
}

/// Opens the sign-in page in the browser and waits (up to five minutes) for the answer.
#[tauri::command]
pub async fn account_sign_in(app: AppHandle, provider: String) -> Result<(), String> {
    let p = Provider::parse(&provider)?;
    tauri::async_runtime::spawn_blocking(move || sign_in(&app, p)).await.map_err(|e| e.to_string())?
}

fn sign_in(app: &AppHandle, p: Provider) -> Result<(), String> {
    let mut s = load(app, p);
    if s.client_id.is_empty() {
        return Err(format!("This SMAC build has no {} sign-in set up.", p.name()));
    }
    let v4 = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = v4.local_addr().map_err(|e| e.to_string())?.port();
    let mut listeners = vec![v4];
    // "localhost" can mean ::1 to the browser; listen there too when the system has IPv6.
    if p.redirect_host() == "localhost" {
        if let Ok(v6) = TcpListener::bind(("::1", port)) {
            listeners.push(v6);
        }
    }
    for l in &listeners {
        l.set_nonblocking(true).map_err(|e| e.to_string())?;
    }
    let redirect = format!("http://{}:{port}", p.redirect_host());

    let verifier = random_token(48)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_token(16)?;
    let mut url = format!(
        "{}?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={challenge}&code_challenge_method=S256&state={state}",
        p.auth_url(),
        enc(&s.client_id),
        enc(&redirect),
        enc(p.scopes()),
    );
    url.push_str(match p {
        Provider::Google => "&access_type=offline&prompt=consent",
        Provider::Microsoft => "&prompt=select_account",
    });
    app.opener().open_url(url, None::<&str>).map_err(|e| format!("Could not open the browser: {e}"))?;

    let deadline = Instant::now() + SIGN_IN_WAIT;
    let code = 'wait: loop {
        if Instant::now() > deadline {
            return Err("Sign-in took longer than five minutes. Please try again.".into());
        }
        for l in &listeners {
            match l.accept() {
                Ok((stream, _)) => {
                    if let Some(result) = answer_redirect(stream, &state, p) {
                        break 'wait result?;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        std::thread::sleep(Duration::from_millis(100));
    };

    let scopes = p.scopes();
    let mut extra = vec![
        ("code", code.as_str()),
        ("code_verifier", verifier.as_str()),
        ("redirect_uri", redirect.as_str()),
        ("grant_type", "authorization_code"),
    ];
    if p == Provider::Microsoft {
        extra.push(("scope", scopes));
    }
    let answer = agent().post(p.token_url()).send_form(&token_form(&s, extra)).map_err(|e| http_error(p.name(), e))?;
    take_tokens(p, &mut s, &read_body(answer))?;
    if s.refresh_token.is_none() {
        return Err(format!("{} gave no lasting access. Remove SMAC from your account's connected apps and sign in again.", p.name()));
    }
    save(app, p, &s)
}

/// Reads the browser's request to the redirect address. None for requests that are not the answer
/// (the browser asking for /favicon.ico); otherwise the code, or the error the provider reported.
fn answer_redirect(mut stream: TcpStream, state: &str, p: Provider) -> Option<Result<String, String>> {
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
        Err(if e == "access_denied" { "Sign-in was cancelled.".to_string() } else { format!("{} said: {e}", p.name()) })
    } else {
        code.ok_or_else(|| format!("{} sent no code.", p.name()))
    };
    let (title, line) = if result.is_ok() {
        ("Signed in", "SMAC is connected. You can close this tab and go back to SMAC.")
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

/// Forgets the tokens (and asks Google to revoke them). The client stays, for signing in again.
#[tauri::command]
pub async fn account_sign_out(app: AppHandle, provider: String) -> Result<(), String> {
    let p = Provider::parse(&provider)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = load(&app, p);
        if let Some(t) = s.refresh_token.take() {
            if p == Provider::Google {
                let _ = agent().post("https://oauth2.googleapis.com/revoke").send_form(&[("token", t.as_str())]);
            }
        }
        s.access_token = None;
        s.expires_at = 0;
        save(&app, p, &s)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Headers the web view may set on an API call.
const ALLOWED_HEADERS: &[&str] = &["Prefer", "If-Match", "Content-Type"];

/// One API call to the signed-in account: a full https URL under the provider's allowed addresses,
/// an optional text body and a few headers.
#[tauri::command]
pub async fn account_api(
    app: AppHandle,
    provider: String,
    method: String,
    url: String,
    query: Option<Vec<(String, String)>>,
    body: Option<String>,
    headers: Option<Vec<(String, String)>>,
) -> Result<ApiAnswer, String> {
    let p = Provider::parse(&provider)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !p.allows(&url) {
            return Err(format!("SMAC may not call {url}"));
        }
        let method = method.to_uppercase();
        if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
            return Err(format!("Method {method} is not allowed"));
        }
        for (k, _) in headers.iter().flatten() {
            if !ALLOWED_HEADERS.iter().any(|h| h.eq_ignore_ascii_case(k)) {
                return Err(format!("Header {k} is not allowed"));
            }
        }
        #[allow(clippy::result_large_err)] // ureq's own error type
        let call = |token: &str| {
            let mut req = agent().request(&method, &url).set("Authorization", &format!("Bearer {token}"));
            for (k, v) in query.iter().flatten() {
                req = req.query(k, v);
            }
            for (k, v) in headers.iter().flatten() {
                req = req.set(k, v);
            }
            match &body {
                Some(b) => req.send_string(b),
                None => req.call(),
            }
        };
        let mut result = call(&access_token(&app, p, false)?);
        if let Err(ureq::Error::Status(401, _)) = result {
            result = call(&access_token(&app, p, true)?);
        }
        let answer = |status: u16, r: ureq::Response| {
            let etag = r.header("ETag").map(str::to_string);
            ApiAnswer { status, body: read_body(r), etag }
        };
        // OneDrive hands out a file's content through a short-lived, pre-signed link: fetch it without the token.
        if let Ok(r) = &result {
            if p == Provider::Microsoft && method == "GET" && matches!(r.status(), 302 | 303 | 307) {
                if let Some(loc) = r.header("Location").filter(|l| l.starts_with("https://")).map(str::to_string) {
                    result = agent().get(&loc).call();
                }
            }
        }
        match result {
            Ok(r) => Ok(answer(r.status(), r)),
            Err(ureq::Error::Status(status, r)) => Ok(answer(status, r)),
            Err(e) => Err(http_error(p.name(), e)),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ------------------------------------------------------------------------------------------------
// Apple (iCloud) over CalDAV
// ------------------------------------------------------------------------------------------------

const APPLE_FILE: &str = "apple.json";
const ICLOUD_CALDAV: &str = "https://caldav.icloud.com/";

#[derive(Serialize, Deserialize, Default)]
struct AppleStored {
    email: String,
    password: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppleStatus {
    signed_in: bool,
    email: Option<String>,
}

fn apple_load(app: &AppHandle) -> Option<AppleStored> {
    let text = fs::read_to_string(data_file(app, APPLE_FILE).ok()?).ok()?;
    serde_json::from_str(&text).ok().filter(|s: &AppleStored| !s.email.is_empty())
}

/// Only Apple's CalDAV servers (caldav.icloud.com and the pNN-caldav.icloud.com it sends you to).
fn icloud_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false };
    let host = rest.split(['/', ':', '?']).next().unwrap_or("");
    (host == "caldav.icloud.com" || (host.ends_with("-caldav.icloud.com") && !host.contains('@'))) && !url.contains("..")
}

/// One CalDAV request with the stored Apple ID. Follows Apple's redirects (to its pNN servers).
fn caldav_request(creds: &AppleStored, method: &str, url: &str, depth: &str, body: &str) -> Result<ApiAnswer, String> {
    let auth = format!("Basic {}", STANDARD.encode(format!("{}:{}", creds.email, creds.password)));
    let mut url = url.to_string();
    for _ in 0..4 {
        if !icloud_url(&url) {
            return Err(format!("SMAC may not call {url}"));
        }
        let req = agent()
            .request(method, &url)
            .set("Authorization", &auth)
            .set("Depth", depth)
            .set("Content-Type", "application/xml; charset=utf-8");
        let result = if body.is_empty() { req.call() } else { req.send_string(body) };
        let r = match result {
            Ok(r) => r,
            Err(ureq::Error::Status(_, r)) => r,
            Err(e) => return Err(http_error("iCloud", e)),
        };
        let status = r.status();
        if (300..400).contains(&status) {
            if let Some(loc) = r.header("Location") {
                url = if loc.starts_with("https://") { loc.to_string() } else { format!("https://caldav.icloud.com{loc}") };
                continue;
            }
        }
        return Ok(ApiAnswer { status, etag: None, body: read_body(r) });
    }
    Err("iCloud sent SMAC around in circles. Please try again later.".into())
}

#[tauri::command]
pub fn apple_status(app: AppHandle) -> AppleStatus {
    let s = apple_load(&app);
    AppleStatus { signed_in: s.is_some(), email: s.map(|s| s.email) }
}

/// Checks the Apple ID and app-specific password with iCloud, then keeps them.
#[tauri::command]
pub async fn apple_sign_in(app: AppHandle, email: String, password: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let creds = AppleStored { email: email.trim().to_string(), password: password.trim().replace(' ', "") };
        if !creds.email.contains('@') {
            return Err("Enter the email address of your Apple ID.".to_string());
        }
        let probe = r#"<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>"#;
        let r = caldav_request(&creds, "PROPFIND", ICLOUD_CALDAV, "0", probe)?;
        match r.status {
            200..=299 => {}
            401 | 403 => {
                return Err("Apple did not accept this. Use an app-specific password (not your Apple ID password), made at account.apple.com.".into())
            }
            s => return Err(format!("iCloud answered {s}. Please try again later.")),
        }
        let text = serde_json::to_string(&creds).map_err(|e| e.to_string())?;
        fs::write(data_file(&app, APPLE_FILE)?, text).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn apple_sign_out(app: AppHandle) -> Result<(), String> {
    let f = data_file(&app, APPLE_FILE)?;
    if f.exists() {
        fs::remove_file(f).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// A CalDAV PROPFIND or REPORT to iCloud with the stored Apple ID. An empty URL means iCloud's start.
#[tauri::command]
pub async fn apple_caldav(app: AppHandle, method: String, url: String, depth: String, body: String) -> Result<ApiAnswer, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let creds = apple_load(&app).ok_or("Not connected to iCloud")?;
        let method = method.to_uppercase();
        if !matches!(method.as_str(), "PROPFIND" | "REPORT") {
            return Err(format!("Method {method} is not allowed"));
        }
        if !matches!(depth.as_str(), "0" | "1") {
            return Err("Depth must be 0 or 1".into());
        }
        let url = if url.is_empty() { ICLOUD_CALDAV.to_string() } else { url };
        caldav_request(&creds, &method, &url, &depth, &body)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens one of a few fixed help pages in the browser (the web view cannot open links itself).
#[tauri::command]
pub fn open_help(app: AppHandle, page: String) -> Result<(), String> {
    let url = match page.as_str() {
        "apple-passwords" => "https://account.apple.com/account/manage",
        _ => return Err(format!("Unknown page {page}")),
    };
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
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

    #[test]
    fn only_icloud_caldav() {
        assert!(icloud_url("https://caldav.icloud.com/"));
        assert!(icloud_url("https://p52-caldav.icloud.com:443/123/calendars/"));
        assert!(!icloud_url("http://caldav.icloud.com/"));
        assert!(!icloud_url("https://evil.com/caldav.icloud.com/"));
        assert!(!icloud_url("https://caldav.icloud.com.evil.com/"));
        assert!(!icloud_url("https://p1-caldav.icloud.com/../x"));
    }

    #[test]
    fn api_addresses_are_fixed() {
        let ok = |p: Provider, u: &str| p.allows(u);
        assert!(ok(Provider::Google, "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder"));
        assert!(!ok(Provider::Google, "https://www.googleapis.com/gmail/v1/users/me"));
        assert!(ok(Provider::Microsoft, "https://graph.microsoft.com/v1.0/me/drive/special/approot"));
        assert!(ok(Provider::Microsoft, "https://graph.microsoft.com/v1.0/me"));
        assert!(!ok(Provider::Microsoft, "https://graph.microsoft.com/v1.0/users"));
        assert!(!ok(Provider::Microsoft, "https://graph.microsoft.com/v1.0/messages"));
    }
}
