//! The Haveloc window (a college placement portal). The person signs in there
//! themselves, in its own window with its own saved profile; Job Desk never sees
//! the password. Job Desk only reads the text of pages in that window, when asked.
//!
//! The window gets no IPC: a remote page is refused every command unless a
//! capability names its address, and none does. Page text comes back as the
//! result of a script Job Desk runs there.
//!
//! There are two windows with the same sign-in: the one the person uses, and a hidden
//! one Job Desk reads in. Reading never moves the page someone is applying on.

use std::path::PathBuf;
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// The window the person signs in and applies in.
const LABEL: &str = "haveloc";
/// The hidden window Job Desk reads in.
const READER: &str = "haveloc-reader";
const READ_JS: &str = include_str!("haveloc_read.js");
const GO_JS: &str = include_str!("haveloc_go.js");
const NOT_LOADED: &str = "Haveloc did not finish loading. Check your internet connection and try again.";
const WINDOW_JS: &str = include_str!("haveloc_window.js");
/// The eligible jobs, newest first.
const LIST: &str = "/jobs?jobView=eligible&sort=jobPostedDate%2Cdesc";
/// The dialog plugin replaces the page's own questions in every window, and asks them through
/// Job Desk. A website may not reach that, so "Are you sure?" went ahead without asking.
/// Plugins run their scripts in the order they are added: this one goes first.
/// In the hidden window nobody can answer, so the answer there is no.
const QUESTIONS_JS: &str = r#"
if (window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label?.startsWith("haveloc")) {
  for (const name of ["alert", "confirm"]) {
    const own = window[name];
    const quiet = window.__TAURI_INTERNALS__.metadata.currentWindow.label === "haveloc-reader" && (() => false);
    Object.defineProperty(window, name, { get: () => quiet || own, set: () => {} });
  }
}"#;
pub fn own_questions<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("haveloc-questions").js_init_script(QUESTIONS_JS).build()
}

/// Whose sign-in each open window holds.
static OWNERS: Mutex<[String; 2]> = Mutex::new([String::new(), String::new()]);

/// The portal's address. A developer build can point it at a local test page.
fn base() -> String {
    #[cfg(debug_assertions)]
    if let Ok(b) = std::env::var("JOBDESK_HAVELOC_BASE") {
        if b.starts_with("http://localhost:") || b.starts_with("http://127.0.0.1:") {
            return b.trim_end_matches('/').to_string();
        }
    }
    "https://placements.haveloc.com".into()
}

/// Each person has their own Haveloc profile (cookies, sign-in), kept between runs.
fn profile_dir(app: &AppHandle, person: &str) -> Result<PathBuf, String> {
    let id = if person.is_empty() { "_" } else { person };
    app.path().app_local_data_dir().map(|d| d.join("haveloc").join(id)).map_err(|e| e.to_string())
}

/// The same 16 bytes every time for the same person (FNV-1a, 128 bit).
#[cfg(target_os = "macos")]
fn store_id(person: &str) -> [u8; 16] {
    let mut h: u128 = 0x6c62272e07bb014262b821756295c58d;
    for b in "haveloc:".bytes().chain(person.bytes()) {
        h = (h ^ b as u128).wrapping_mul(0x0000000001000000000000000000013b);
    }
    h.to_be_bytes()
}

fn owner(label: &str) -> String {
    OWNERS.lock().map(|o| o[usize::from(label == READER)].clone()).unwrap_or_default()
}

/// What a page may open besides itself. Haveloc's own pages, files and print views open in a
/// window that shares the sign-in; other sites open in the person's browser.
fn stays(url: &Url, base: &str) -> bool {
    let ours = url.host_str().is_some_and(|h| h == "haveloc.com" || h.ends_with(".haveloc.com"));
    matches!(url.scheme(), "blob" | "about") || (url.scheme() == "https" && ours) || url.as_str().starts_with(&format!("{base}/"))
}

#[derive(Serialize)]
pub struct Opened {
    base: String,
}

/// The window with this label for this person: the open one, or a new one at `start`.
fn window(app: &AppHandle, label: &str, person: &str, start: Url) -> Result<(WebviewWindow, bool), String> {
    if let Some(w) = app.get_webview_window(label) {
        if owner(label) == person {
            return Ok((w, true));
        }
        // Someone else's sign-in: their window closes, this person's opens.
        let _ = w.destroy();
    }
    let show = label == LABEL;
    let (opener, home) = (app.clone(), base());
    let w = WebviewWindowBuilder::new(app, label, WebviewUrl::External(start))
        .title("Haveloc · Job Desk")
        .inner_size(1120.0, 800.0)
        .min_inner_size(640.0, 480.0)
        .visible(show)
        .focused(show)
        .skip_taskbar(!show)
        .initialization_script(if show { WINDOW_JS } else { "" })
        .on_new_window(move |url, _| {
            if !show {
                return NewWindowResponse::Deny;
            }
            if stays(&url, &home) {
                return NewWindowResponse::Allow;
            }
            if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
                let _ = opener.opener().open_url(url.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        });
    // macOS names a saved profile with an id instead of a folder (macOS 14 and newer).
    #[cfg(target_os = "macos")]
    let w = w.profile_identifier(store_id(person));
    #[cfg(not(target_os = "macos"))]
    let w = w.data_directory(profile_dir(app, person)?);
    let w = w.build().map_err(|e| format!("Could not open Haveloc: {e}"))?;
    if let Ok(mut o) = OWNERS.lock() {
        o[usize::from(label == READER)] = person.to_string();
    }
    Ok((w, false))
}

/// Open (or show) the Haveloc window on the eligible-jobs list, or on `url` (a job's
/// Haveloc page) if given. `show: false` opens the hidden one, for reading.
#[tauri::command]
pub async fn haveloc_open(app: AppHandle, person: String, show: bool, url: Option<String>) -> Result<Opened, String> {
    if !crate::valid_person(&person) {
        return Err("That person name is not valid.".into());
    }
    let base = base();
    let target: Option<Url> = match url {
        Some(u) if u.starts_with(&format!("{base}/")) => Some(u.parse().map_err(|_| "Bad Haveloc address.")?),
        Some(_) => return Err("Job Desk only opens Haveloc pages here.".into()),
        None => None,
    };
    let start: Url = match &target {
        Some(t) => t.clone(),
        // The hidden window waits on an empty page: each read says where to go.
        None if !show => "about:blank".parse().map_err(|_| "Bad Haveloc address.")?,
        None => format!("{base}{LIST}").parse().map_err(|_| "Bad Haveloc address.")?,
    };
    let (w, was_open) = window(&app, if show { LABEL } else { READER }, &person, start)?;
    if show {
        if let (Some(t), true) = (target, was_open) {
            w.navigate(t).map_err(|e| e.to_string())?;
        }
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    Ok(Opened { base })
}

/// The address the person's own Haveloc window is on, or nothing when it is closed.
/// Tells when they have finished signing in.
#[tauri::command]
pub async fn haveloc_where(app: AppHandle, person: String) -> Option<String> {
    let w = app.get_webview_window(LABEL)?;
    if owner(LABEL) != person {
        return None;
    }
    w.url().ok().map(|u| u.to_string())
}

fn run_js(w: &WebviewWindow, js: &str) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    w.eval_with_callback(js, move |r| {
        let _ = tx.send(r);
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10)).map_err(|_| "The Haveloc window did not answer.".to_string())
}

/// Did Haveloc open another of its pages instead of the job asked for? Its sign-in pages don't
/// count: only the person can get past those.
fn elsewhere(at: &str, target: &Url) -> bool {
    let Ok(at) = at.parse::<Url>() else { return false };
    let path = at.path().to_lowercase();
    target.path().ends_with("/jobs/details")
        && at.path() != target.path()
        && !["captcha", "login", "log-in", "signin", "sign-in", "signup", "sso", "forgot", "reset"].iter().any(|p| path.contains(&format!("/{p}")))
}

fn has_text(v: &Value) -> bool {
    v["text"].as_str().is_some_and(|t| !t.trim().is_empty())
}

/// Read the page in the hidden Haveloc window, first moving it to `url` (a Haveloc address)
/// if given. Waits until the page has finished drawing: the same text twice in a row.
fn read(app: &AppHandle, url: Option<String>) -> Result<Value, String> {
    let w = app.get_webview_window(READER).ok_or("Open Haveloc first.")?;
    let base = base();
    let js = READ_JS.replace("__BASE__", &serde_json::to_string(&base).unwrap_or_default());
    let mut target: Option<Url> = None;
    if let Some(u) = url {
        if !u.starts_with(&format!("{base}/")) {
            return Err("Job Desk only reads Haveloc pages.".into());
        }
        let to: Url = u.parse().map_err(|_| "Bad Haveloc address.")?;
        target = Some(to.clone());
        // Without this mark the page before could pass for this one.
        run_js(&w, "window.__jdOld = 1; 1")?;
        w.navigate(to).map_err(|e| e.to_string())?;
    }
    let mut start = Instant::now();
    let mut last = String::new();
    let mut last_v = Value::Null;
    loop {
        std::thread::sleep(Duration::from_millis(if last.is_empty() { 400 } else { 700 }));
        let got = run_js(&w, &js).unwrap_or_default();
        let late = start.elapsed() > Duration::from_secs(45);
        let mut settled = false;
        if let Ok(v) = serde_json::from_str::<Value>(&got) {
            // Still the page from before the move: wait. On a slow computer that takes a while.
            if v["old"] != true {
                // Another site (a sign-in page of the college or Google): the person has to finish there.
                if v["ok"] == false {
                    // The browser's own page for "no connection" doesn't mean they were signed out.
                    if v["url"].as_str().is_some_and(|u| u.starts_with("chrome-error:")) {
                        return Err(NOT_LOADED.into());
                    }
                    return Ok(v);
                }
                // A small busy marker that never goes away is not waited on for long. The page's own
                // loading screen always is: under it there are no jobs yet, only a slogan.
                let busy = v["loading"] == true || (v["busy"] == true && start.elapsed() < Duration::from_secs(8));
                settled = has_text(&v) && !busy && got == last;
                last = got;
                last_v = v;
            }
        }
        if !settled && !late {
            continue;
        }
        // Should a job's address end on another page, the job is opened from there, once.
        if let Some(job) = target.take().filter(|t| elsewhere(last_v["url"].as_str().unwrap_or_default(), t)) {
            // Its answer can be late on a slow computer. The next reads show whether it worked.
            let _ = run_js(&w, &GO_JS.replace("__TO__", &serde_json::to_string(job.as_str()).unwrap_or_default()));
            last.clear();
            last_v = Value::Null;
            start = Instant::now();
            continue;
        }
        if settled || (last_v["loading"] == false && has_text(&last_v)) {
            return Ok(last_v);
        }
        return Err(NOT_LOADED.into());
    }
}

#[tauri::command]
pub async fn haveloc_read(app: AppHandle, url: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || read(&app, url)).await.map_err(|e| e.to_string())?
}

/// Close the hidden window. The person's own window is theirs to close.
#[tauri::command]
pub async fn haveloc_done(app: AppHandle) {
    if let Some(w) = app.get_webview_window(READER) {
        let _ = w.destroy();
    }
}

/// Sign this person out of Haveloc in Job Desk: delete their saved Haveloc profile.
#[tauri::command]
pub async fn haveloc_forget(app: AppHandle, person: String) -> Result<(), String> {
    if !crate::valid_person(&person) {
        return Err("That person name is not valid.".into());
    }
    for label in [LABEL, READER] {
        if let Some(w) = app.get_webview_window(label).filter(|_| owner(label) == person) {
            let _ = w.clear_all_browsing_data();
            let _ = w.destroy();
        }
    }
    #[cfg(target_os = "macos")]
    {
        // Fails when there is no such profile yet, which is what was asked for.
        let _ = app.remove_profile(store_id(&person)).await;
    }
    let dir = profile_dir(&app, &person)?;
    tauri::async_runtime::spawn_blocking(move || {
        // The browser behind the window can hold the folder for a moment after it closes.
        for _ in 0..20 {
            if !dir.exists() || std::fs::remove_dir_all(&dir).is_ok() {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        Err("Close the Haveloc window and try again.".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_job_answered_with_another_page_is_noticed() {
        let job: Url = "https://placements.haveloc.com/jobs/details?jid=1&juuid=u1".parse().unwrap();
        for u in ["https://placements.haveloc.com/", "https://placements.haveloc.com/jobs", "https://placements.haveloc.com/surveys/4"] {
            assert!(elsewhere(u, &job), "{u}");
        }
        for u in ["https://placements.haveloc.com/jobs/details?jid=7&juuid=u1", "https://placements.haveloc.com/captcha", "https://placements.haveloc.com/login", ""] {
            assert!(!elsewhere(u, &job), "{u}");
        }
        let list: Url = "https://placements.haveloc.com/jobs?jobView=eligible".parse().unwrap();
        assert!(!elsewhere("https://placements.haveloc.com/", &list));
    }

    #[test]
    fn only_haveloc_pages_open_beside_the_haveloc_window() {
        let base = "https://placements.haveloc.com";
        let stay = |u: &str| stays(&u.parse().unwrap(), base);
        for u in ["https://placements.haveloc.com/jobs", "https://files.haveloc.com/a.pdf", "about:blank", "blob:https://placements.haveloc.com/1"] {
            assert!(stay(u), "{u}");
        }
        for u in ["https://careers.example.com/apply", "https://nothaveloc.com/", "https://haveloc.com.example.org/", "http://haveloc.com/", "file:///C:/x", "mailto:hr@example.com"] {
            assert!(!stay(u), "{u}");
        }
    }
}
