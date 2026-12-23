//! The Haveloc window (a college placement portal). The person signs in there
//! themselves, in its own window with its own saved profile; Job Desk never sees
//! the password. Job Desk only reads the text of pages in that window, when asked.
//!
//! The window gets no IPC: a remote page is refused every command unless a
//! capability names its address, and none does. Page text comes back as the
//! result of a script Job Desk runs there.

use std::path::PathBuf;
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "haveloc";
const READ_JS: &str = include_str!("haveloc_read.js");
/// Whose sign-in the open window holds.
static PERSON: Mutex<String> = Mutex::new(String::new());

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

fn owner() -> String {
    PERSON.lock().map(|p| p.clone()).unwrap_or_default()
}

#[derive(Serialize)]
pub struct Opened {
    base: String,
    /// The window was already open (so a sync leaves it open afterwards).
    existed: bool,
}

/// Open (or show) the Haveloc window on the eligible-jobs list, or on `url` (a job's
/// Haveloc page) if given. `show: false` opens it hidden, for a sync.
#[tauri::command]
pub async fn haveloc_open(app: AppHandle, person: String, show: bool, url: Option<String>) -> Result<Opened, String> {
    if !crate::desktop::valid_person(&person) {
        return Err("That person name is not valid.".into());
    }
    let base = base();
    let target: Option<Url> = match url {
        Some(u) if u.starts_with(&format!("{base}/")) => Some(u.parse().map_err(|_| "Bad Haveloc address.")?),
        Some(_) => return Err("Job Desk only opens Haveloc pages here.".into()),
        None => None,
    };
    if let Some(w) = app.get_webview_window(LABEL) {
        if owner() == person {
            if let Some(t) = target {
                w.navigate(t).map_err(|e| e.to_string())?;
            }
            if show {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            return Ok(Opened { base, existed: true });
        }
        // Someone else's sign-in: their window closes, this person's opens.
        let _ = w.destroy();
    }
    let start: Url = match target {
        Some(t) => t,
        None => format!("{base}/jobs?jobView=eligible").parse().map_err(|_| "Bad Haveloc address.")?,
    };
    let w = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(start))
        .title("Haveloc · Job Desk")
        .inner_size(1120.0, 800.0)
        .min_inner_size(640.0, 480.0)
        .visible(show);
    // macOS names a saved profile with an id instead of a folder (macOS 14 and newer).
    #[cfg(target_os = "macos")]
    let w = w.profile_identifier(store_id(&person));
    #[cfg(not(target_os = "macos"))]
    let w = w.data_directory(profile_dir(&app, &person)?);
    let w = w.build()
        .map_err(|e| format!("Could not open Haveloc: {e}"))?;
    if show {
        let _ = w.set_focus();
    }
    if let Ok(mut p) = PERSON.lock() {
        *p = person;
    }
    Ok(Opened { base, existed: false })
}

fn run_js(w: &WebviewWindow, js: &str) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    w.eval_with_callback(js, move |r| {
        let _ = tx.send(r);
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(10)).map_err(|_| "The Haveloc window did not answer.".to_string())
}

/// Read the page in the Haveloc window, first moving it to `url` (a Haveloc address)
/// if given. Waits until the page has finished drawing: the same text twice in a row.
fn read(app: &AppHandle, url: Option<String>) -> Result<Value, String> {
    let w = app.get_webview_window(LABEL).ok_or("Open Haveloc first.")?;
    let base = base();
    let js = READ_JS.replace("__BASE__", &serde_json::to_string(&base).unwrap_or_default());
    if let Some(u) = url {
        if !u.starts_with(&format!("{base}/")) {
            return Err("Job Desk only reads Haveloc pages.".into());
        }
        let target: Url = u.parse().map_err(|_| "Bad Haveloc address.")?;
        let _ = run_js(&w, "window.__jdOld = 1; 1");
        w.navigate(target).map_err(|e| e.to_string())?;
    }
    let start = Instant::now();
    let mut last = String::new();
    let mut last_v = Value::Null;
    loop {
        std::thread::sleep(Duration::from_millis(if last.is_empty() { 400 } else { 700 }));
        let got = run_js(&w, &js).unwrap_or_default();
        let late = start.elapsed() > Duration::from_secs(25);
        if let Ok(v) = serde_json::from_str::<Value>(&got) {
            // Still the page from before the move: wait, unless the window never reloaded (same address).
            if v["old"] != true || start.elapsed() > Duration::from_secs(5) {
                // Another site (a sign-in page of the college or Google): the person has to finish there.
                if v["ok"] == false {
                    return Ok(v);
                }
                // A busy marker that never goes away is not waited on for long.
                let busy = v["busy"] == true && start.elapsed() < Duration::from_secs(8);
                let has_text = v["text"].as_str().is_some_and(|t| !t.trim().is_empty());
                if has_text && !busy && got == last {
                    return Ok(v);
                }
                last = got;
                last_v = v;
            }
        }
        if late {
            if let Value::Object(m) = &mut last_v {
                m.insert("stable".into(), Value::Bool(false));
                return Ok(last_v);
            }
            return Err("Haveloc did not finish loading. Check the Haveloc window.".into());
        }
    }
}

#[tauri::command]
pub async fn haveloc_read(app: AppHandle, url: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || read(&app, url)).await.map_err(|e| e.to_string())?
}

/// Show the Haveloc window, or close it.
#[tauri::command]
pub async fn haveloc_window(app: AppHandle, show: bool) {
    if let Some(w) = app.get_webview_window(LABEL) {
        if show {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        } else {
            let _ = w.destroy();
        }
    }
}

/// Sign this person out of Haveloc in Job Desk: delete their saved Haveloc profile.
#[tauri::command]
pub async fn haveloc_forget(app: AppHandle, person: String) -> Result<(), String> {
    if !crate::desktop::valid_person(&person) {
        return Err("That person name is not valid.".into());
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        if owner() == person {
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
