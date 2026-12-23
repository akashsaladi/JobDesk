//! Settings > Phone: turning the sync on, showing the QR code and removing phones, and
//! what the sync server needs from the rest of the app (see sync/server.rs).

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::desktop;
use crate::sync::server::{Host, Server, Status};

/// The data folder the window uses, exactly as the window writes it.
#[derive(Default)]
pub struct Root(pub Mutex<Option<String>>);

pub struct App(AppHandle);
pub type Phones = Arc<Server<App>>;

impl Host for App {
    fn root(&self) -> Option<PathBuf> {
        let set = self.0.state::<Root>().0.lock().ok().and_then(|r| r.clone()).map(PathBuf::from);
        set.or_else(|| desktop::remembered(&self.0))
    }
    fn people(&self, root: &Path) -> Value {
        serde_json::to_value(desktop::list_people(root.to_string_lossy().to_string())).unwrap_or_default()
    }
    fn tools(&self) -> Value {
        serde_json::to_value(desktop::find_tools(self.0.clone())).unwrap_or_default()
    }
    fn engine(&self, person: &str, root: &Path, line: &str) -> Result<u64, String> {
        if !crate::valid_person(person) {
            return Err("That person name is not valid.".into());
        }
        desktop::send_line(&self.0, person, &root.to_string_lossy(), line)
    }
    fn phones_changed(&self) {
        let _ = self.0.emit("phones", ());
    }
    fn data_changed(&self, person: &str) {
        let _ = self.0.emit("changed", person);
    }
}

fn computer_name() -> String {
    let run = |cmd: &str, args: &[&str]| crate::programs::command(cmd).args(args).output().ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let name = if cfg!(windows) {
        std::env::var("COMPUTERNAME").ok()
    } else if cfg!(target_os = "macos") {
        run("/usr/sbin/scutil", &["--get", "ComputerName"])
    } else {
        std::fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string())
    };
    name.filter(|n| !n.is_empty()).unwrap_or_else(|| "Your computer".into())
}

/// Called once at launch. Nothing listens unless the person turned it on.
pub fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    app.manage(Root::default());
    let phones: Phones = Server::new(App(app.clone()), app.path().app_config_dir()?.join("phones.json"), computer_name());
    app.manage(phones.clone());
    std::thread::spawn(move || phones.resume());
    Ok(())
}

#[tauri::command(async)]
pub fn phones_status(phones: State<Phones>) -> Status {
    phones.status()
}

#[tauri::command(async)]
pub fn phones_turn(phones: State<Phones>, on: bool) -> Result<(), String> {
    phones.turn(on)
}

/// The text of a new QR code. It works once, for five minutes.
#[tauri::command(async)]
pub fn phones_pair(phones: State<Phones>) -> Result<String, String> {
    phones.pair()
}

#[tauri::command(async)]
pub fn phones_pair_stop(phones: State<Phones>) {
    phones.stop_pairing();
}

#[tauri::command(async)]
pub fn phones_remove(phones: State<Phones>, id: String) -> Result<(), String> {
    phones.remove(&id)
}
