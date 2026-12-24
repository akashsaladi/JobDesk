//! New versions of Job Desk on a computer.
//!
//! The window asks for the newest published version, shows what changed in it, and
//! installs it when someone says so. A package is only installed when it was signed with
//! our key (its public half is in tauri.conf.json) for the very version it claims to be.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Context, Emitter, Manager, State, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::desktop;
use crate::phones::Phones;

/// A package that is downloaded and checked, until it is a good moment to install it.
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
pub struct Newer {
    version: String,
    notes: String,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: Option<u64>,
}

async fn newest(app: &AppHandle) -> Result<Option<Update>, String> {
    app.updater_builder()
        .timeout(Duration::from_secs(20))
        // A slow download may take as long as it needs. One that goes silent is over.
        .configure_client(|c| c.connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(60)))
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())
}

/// The newest version, when it is newer than this one.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Newer>, String> {
    Ok(newest(&app).await?.map(|u| Newer { version: u.version, notes: u.body.unwrap_or_default() }))
}

/// Whether a phone is waiting for an answer. The window knows about its own work, not this.
#[tauri::command]
pub fn update_busy(phones: State<Phones>) -> bool {
    phones.busy()
}

/// Download the newest version and check its signature. The app stays usable meanwhile.
#[tauri::command]
pub async fn update_get(app: AppHandle) -> Result<(), String> {
    let update = newest(&app).await?.ok_or("You already have the newest version.")?;
    let (mut done, mut told) = (0u64, 0u64);
    let window = app.clone();
    let bytes = update
        .download(
            |n, total| {
                done += n as u64;
                // A download comes in thousands of pieces: tell the window every half megabyte.
                if done - told >= 512 * 1024 || Some(done) == total {
                    told = done;
                    let _ = window.emit_to("main", "update", Progress { done, total });
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    *app.state::<Ready>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some((update, bytes));
    Ok(())
}

/// Install what was downloaded and open the new version. Only comes back when it failed.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || install(&app)).await.map_err(|e| e.to_string())?
}

fn install(app: &AppHandle) -> Result<(), String> {
    let ready = app.state::<Ready>().0.lock().unwrap_or_else(|e| e.into_inner()).take();
    let (update, bytes) = ready.ok_or("Download the new version first.")?;
    desktop::stop_engines(app);
    // On Windows the installer takes over here: it ends this app and opens the new one.
    if let Err(e) = files_are_free(app).and_then(|()| update.install(&bytes).map_err(|e| e.to_string())) {
        desktop::allow_engines(app);
        return Err(e);
    }
    app.restart()
}

/// Windows can't replace a program that is running. An engine may need a moment to close,
/// and one that belongs to a second Job Desk window stays until that window does.
fn files_are_free(app: &AppHandle) -> Result<(), String> {
    const IN_USE: i32 = 32;
    if !cfg!(windows) {
        return Ok(());
    }
    let Some(node) = desktop::shipped(app, "node").map(|d| d.join(crate::programs::NODE)) else { return Ok(()) };
    for _ in 0..40 {
        match std::fs::OpenOptions::new().write(true).open(&node) {
            Err(e) if e.raw_os_error() == Some(IN_USE) => std::thread::sleep(Duration::from_millis(250)),
            _ => return Ok(()),
        }
    }
    Err("Job Desk is open in another window. Close that one, then try again.".into())
}

/// `scripts/check-update.mjs` hands out a package from this same computer, to see that a
/// real update works before anyone gets it. The signature is checked as always.
pub fn from_test_server(context: &mut Context) {
    let local = |u: &String| Url::parse(u).is_ok_and(|u| u.scheme() == "http" && u.host_str() == Some("127.0.0.1"));
    let Some(url) = std::env::var("JOBDESK_UPDATE_URL").ok().filter(local) else { return };
    if let Some(updater) = context.config_mut().plugins.0.get_mut("updater") {
        updater["endpoints"] = json!([url]);
        updater["dangerousInsecureTransportProtocol"] = json!(true);
    }
}

/// The same test on systems where nothing can press the button: updates without asking.
pub fn now_if_testing(app: &AppHandle) {
    if std::env::var_os("JOBDESK_UPDATE_URL").is_none() || std::env::var_os("JOBDESK_UPDATE_NOW").is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let done = match update_get(app.clone()).await {
            Ok(()) => update_install(app).await,
            e => e,
        };
        eprintln!("update: {done:?}");
    });
}
