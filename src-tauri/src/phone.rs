//! Job Desk on a phone. It answers the same commands the screens use on a computer, but
//! the work happens on the paired computer (see sync/client.rs).

use std::sync::Arc;

use serde_json::{json, Value};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Emitter, Manager, State, Wry};

use crate::sync::client::{Client, Status};

type Phone = Arc<Client>;

/// DevicePlugin.kt: what the phone itself does.
struct Device(PluginHandle<Wry>);

fn device() -> TauriPlugin<Wry> {
    Builder::new("device")
        .setup(|app, api| {
            app.manage(Device(api.register_android_plugin("io.github.akashsaladi.jobdesk", "DevicePlugin")?));
            Ok(())
        })
        .build()
}

async fn on_device(d: &State<'_, Device>, what: &'static str, args: Value) -> Result<(), String> {
    let d = d.0.clone();
    tauri::async_runtime::spawn_blocking(move || d.run_mobile_plugin::<()>(what, args)).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

/// Waiting for the network never holds up the screen.
async fn off<T: Send + 'static>(phone: &State<'_, Phone>, f: impl FnOnce(Phone) -> T + Send + 'static) -> Result<T, String> {
    let p = phone.inner().clone();
    tauri::async_runtime::spawn_blocking(move || f(p)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn engine_send(phone: State<'_, Phone>, person: String, line: String) -> Result<Value, String> {
    off(&phone, move |p| p.request(json!({ "op": "engine", "person": person, "line": line }))).await?
}

/// Engines run on the computer, which stops them itself.
#[tauri::command]
fn engine_stop() {}

#[tauri::command]
async fn list_people(phone: State<'_, Phone>) -> Result<Value, String> {
    off(&phone, |p| p.request(json!({ "op": "people" }))).await?
}

#[tauri::command]
async fn find_tools(phone: State<'_, Phone>) -> Result<Value, String> {
    off(&phone, |p| p.request(json!({ "op": "tools" }))).await?
}

#[tauri::command]
fn phone_status(phone: State<'_, Phone>) -> Status {
    phone.status()
}

#[tauri::command]
async fn phone_pair(phone: State<'_, Phone>, code: String, name: String) -> Result<Status, String> {
    off(&phone, move |p| p.pair(&code, &name)).await?
}

#[tauri::command]
async fn phone_connect(phone: State<'_, Phone>, name: String) -> Result<bool, String> {
    off(&phone, move |p| p.connect(&name)).await
}

#[tauri::command]
async fn phone_forget(phone: State<'_, Phone>) -> Result<(), String> {
    off(&phone, |p| p.forget()).await?
}

/// Status changes that wait for the computer, as the screens wrote them down.
#[tauri::command]
fn phone_waiting(phone: State<'_, Phone>) -> Option<String> {
    phone.waiting()
}

#[tauri::command]
async fn phone_waiting_keep(phone: State<'_, Phone>, text: String) -> Result<(), String> {
    off(&phone, move |p| p.keep_waiting(&text)).await?
}

/// Where this phone keeps its copy of a file on the computer, fetched if needed.
#[tauri::command]
async fn phone_file(phone: State<'_, Phone>, person: String, path: String) -> Result<String, String> {
    off(&phone, move |p| p.file(&person, &path).map(|f| f.to_string_lossy().to_string())).await?
}

/// Share a file's copy with another app, or save it to Downloads. Only files this phone
/// keeps for Job Desk can leave this way.
#[tauri::command]
async fn phone_give(phone: State<'_, Phone>, device: State<'_, Device>, path: String, name: String, save: bool) -> Result<(), String> {
    let real = std::path::Path::new(&path).canonicalize().map_err(|_| "That file isn't on this phone any more.")?;
    if !phone.files_dir().canonicalize().is_ok_and(|d| real.starts_with(d)) {
        return Err("That file isn't one of yours.".into());
    }
    on_device(&device, if save { "save" } else { "share" }, json!({ "path": real, "name": name })).await
}

#[tauri::command]
async fn phone_bars(device: State<'_, Device>, dark: bool) -> Result<(), String> {
    on_device(&device, "bars", json!({ "dark": dark })).await
}

#[tauri::command]
async fn phone_leave(device: State<'_, Device>) -> Result<(), String> {
    on_device(&device, "leave", json!({})).await
}

const NEWEST: &str = "https://github.com/akashsaladi/JobDesk/releases/latest/download/latest.json";

/// The newest published version and what changed in it. The window compares it with this
/// one. Android installs apps itself, so there is nothing to download here.
#[tauri::command]
async fn update_check(device: State<'_, Device>) -> Result<Value, String> {
    let d = device.0.clone();
    let page = tauri::async_runtime::spawn_blocking(move || d.run_mobile_plugin::<Value>("page", json!({ "url": NEWEST }))).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
    let list: Value = serde_json::from_str(page["text"].as_str().unwrap_or_default()).map_err(|_| "The list of versions could not be read.")?;
    Ok(json!({ "version": list["version"], "notes": list["notes"] }))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_barcode_scanner::init())
        .plugin(device())
        .setup(|app| {
            let events: AppHandle = app.handle().clone();
            let client = Client::new(app.path().app_data_dir()?, Box::new(move |name, v| {
                let _ = events.emit(name, v);
            }));
            app.asset_protocol_scope().allow_directory(client.files_dir(), false)?;
            app.manage(client);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_send, engine_stop, list_people, find_tools, phone_status, phone_pair, phone_connect, phone_forget, phone_waiting, phone_waiting_keep, phone_file, phone_give, phone_bars, phone_leave, update_check])
        .run(tauri::generate_context!())
        .expect("Job Desk could not start");
}
