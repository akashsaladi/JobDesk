//! Job Desk on a computer.
//!
//! The career-ops engine runs in small Node "bridge" processes, one per person, so a
//! long AI run for one person can never write into another person's folder. This
//! file starts those bridges, passes messages to and from the window, and stops
//! them when the app closes. Everything else lives in the web view.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::programs::{self, NODE};
use crate::phones::{self, Phones, Root};
use crate::{account, haveloc, notice, terminal, update, valid_person};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Bridge {
    child: Child,
    stdin: ChildStdin,
    /// The data folder this bridge was started for; a different one means a new bridge.
    root: String,
    /// Which start of this person's engine this is. Its lines carry the number, so the
    /// window can tell an old bridge leaving from the one now answering.
    gen: u64,
    /// Set when the bridge says it is leaving (idle) or its output ends. Lines sent after
    /// that go to a fresh bridge instead of into a pipe nobody reads.
    gone: Arc<AtomicBool>,
}

static NEXT_GEN: AtomicU64 = AtomicU64::new(1);

/// One slot per person, each with its own lock: starting one person's engine never holds
/// up messages to anyone else's.
type Slot = Arc<Mutex<Option<Bridge>>>;

#[derive(Default)]
struct Engines {
    slots: Mutex<HashMap<String, Slot>>,
    /// An update is about to replace the engine's files, so none may start.
    closed: AtomicBool,
}

impl Engines {
    fn slot(&self, person: &str) -> Slot {
        let mut map = self.slots.lock().unwrap_or_else(|e| e.into_inner());
        map.entry(person.to_string()).or_default().clone()
    }

    fn take_all(&self) -> Vec<Slot> {
        self.slots.lock().unwrap_or_else(|e| e.into_inner()).drain().map(|(_, s)| s).collect()
    }
}

#[derive(Clone, Serialize)]
struct EngineLine {
    person: String,
    line: String,
    gen: u64,
}

fn is_career_ops(root: &Path) -> bool {
    root.join("web").join("src").join("app").join("api").is_dir() && root.join("modes").is_dir()
}

/// A data folder with at least one person in it (an empty people/ folder doesn't count).
fn has_people(root: &Path) -> bool {
    std::fs::read_dir(root.join("people"))
        .map(|rd| rd.filter_map(Result::ok).any(|e| e.path().is_dir() && valid_person(&e.file_name().to_string_lossy()) && !e.file_name().is_empty()))
        .unwrap_or(false)
}

/// The last data folder that had people in it, kept outside the web view's storage so
/// an update, a reset or a wrong click in setup can always find the data again.
pub fn remembered(app: &AppHandle) -> Option<PathBuf> {
    let f = app.path().app_config_dir().ok()?.join("last-data-folder.txt");
    let p = PathBuf::from(std::fs::read_to_string(f).ok()?.trim());
    has_people(&p).then_some(p)
}
fn remember(app: &AppHandle, root: &Path) {
    if !has_people(root) {
        return;
    }
    if let Ok(dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join("last-data-folder.txt"), root.to_string_lossy().as_bytes());
    }
}

/// Where engine/bridge.mjs lives: bundled resources in a release, the project folder in dev.
/// Windows hands back some paths in the `\\?\D:\...` long form. Node cannot run a
/// script from such a path, so drop the prefix when the plain form means the same thing.
fn plain(p: PathBuf) -> PathBuf {
    let stripped = p.to_string_lossy().strip_prefix(r"\\?\").filter(|rest| !rest.starts_with("UNC\\")).map(PathBuf::from);
    stripped.unwrap_or(p)
}

fn engine_dir(app: &AppHandle) -> PathBuf {
    if let Ok(res) = app.path().resource_dir() {
        let p = plain(res).join("engine");
        if p.join("bridge.mjs").is_file() {
            return p;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("engine")
}

/// Folders the installer ships next to the app: resources in a release, src-tauri in dev.
pub fn shipped(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let res = app.path().resource_dir().ok().map(|r| plain(r).join(name));
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(name);
    [res, Some(dev)].into_iter().flatten().find(|p| p.exists())
}

/// The engine Job Desk runs: always its own copy, never code from the data folder.
/// Release builds run the bundled engine-core. Dev builds run the repo's career-ops/
/// folder directly once `npm run engine:deps` has installed its packages.
fn code_root(app: &AppHandle) -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    {
        if let Some(dev) = Path::new(env!("CARGO_MANIFEST_DIR")).parent().map(|p| p.join("career-ops")) {
            if is_career_ops(&dev) && dev.join("node_modules").is_dir() {
                return Some(dev);
            }
        }
    }
    shipped(app, "engine-core").filter(|p| is_career_ops(p))
}

/// Node.js: the copy bundled with Job Desk first, then one installed on the computer.
fn find_node_for(app: &AppHandle) -> Option<PathBuf> {
    shipped(app, "node").map(|d| d.join(NODE)).filter(|p| p.is_file()).or_else(|| programs::find("node"))
}

fn spawn_bridge(app: &AppHandle, person: &str, root: &str) -> Result<Bridge, String> {
    let home = PathBuf::from(root);
    let code = code_root(app).ok_or("The Job Desk engine is missing. Reinstall Job Desk.")?;
    let data_root = if person.is_empty() { home.clone() } else { home.join("people").join(person) };
    if !data_root.is_dir() {
        return Err(format!("No folder for this person: {}", data_root.display()));
    }
    let node = find_node_for(app).ok_or("Node.js was not found. Reinstall Job Desk.")?;
    let engine = engine_dir(app);
    let cache = app.path().app_local_data_dir().map(|d| d.join("node-cache")).unwrap_or_default();
    // Scripts the engine starts run `node` too: put this Node.js first on their PATH.
    let mut path = vec![node.parent().map(Path::to_path_buf).unwrap_or_default()];
    path.extend(programs::search_dirs());

    let mut cmd = programs::command(&node);
    cmd.arg("--no-warnings")
        .arg(engine.join("bridge.mjs"))
        .env("CAREER_OPS_CODE_ROOT", &code)
        .env("CAREER_OPS_ROOT", &data_root)
        .env("NODE_COMPILE_CACHE", cache)
        .env("PATH", std::env::join_paths(path).unwrap_or_default())
        // PDFs render with the browser already on the computer (Edge on every Windows),
        // so the installer needs no browser of its own.
        .env("CAREER_OPS_BROWSER_AUTODETECT", "1")
        .env_remove("CAREER_OPS_DATA_DIR")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the engine: {e}"))?;

    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;

    let gen = NEXT_GEN.fetch_add(1, Ordering::Relaxed);
    let gone = Arc::new(AtomicBool::new(false));
    let handle = app.clone();
    let who = person.to_string();
    let leaving = gone.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            // Mark it before the window hears it, so nothing sent after goes to this bridge.
            if line.trim() == r#"{"idle":true}"# {
                leaving.store(true, Ordering::SeqCst);
            }
            // A phone's request goes back to that phone, not to the window.
            if !handle.state::<Phones>().engine_line(&who, &line, gen) {
                let _ = handle.emit("engine", EngineLine { person: who.clone(), line, gen });
            }
        }
        leaving.store(true, Ordering::SeqCst);
        let line = r#"{"exited":true}"#.to_string();
        handle.state::<Phones>().engine_line(&who, &line, gen);
        let _ = handle.emit("engine", EngineLine { person: who, line, gen });
    });
    // Engine logs go to a file the Help page can show, never to the user's face.
    let log = app.path().app_log_dir().ok();
    std::thread::spawn(move || {
        let mut file = log.and_then(|d| {
            std::fs::create_dir_all(&d).ok()?;
            std::fs::OpenOptions::new().create(true).append(true).open(d.join("engine.log")).ok()
        });
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if let Some(f) = file.as_mut() {
                let _ = writeln!(f, "{line}");
            }
        }
    });
    Ok(Bridge { child, stdin, root: root.to_string(), gen, gone })
}

pub fn send_line(app: &AppHandle, person: &str, root: &str, line: &str) -> Result<u64, String> {
    let slot = app.state::<Engines>().slot(person);
    let mut cur = slot.lock().map_err(|_| "engine lock")?;
    let alive = cur.as_mut().is_some_and(|b| b.root == root && !b.gone.load(Ordering::SeqCst) && matches!(b.child.try_wait(), Ok(None)));
    if !alive {
        if let Some(mut old) = cur.take() {
            let _ = old.child.kill();
        }
        if app.state::<Engines>().closed.load(Ordering::SeqCst) {
            return Err("Job Desk is updating.".into());
        }
        *cur = Some(spawn_bridge(app, person, root)?);
    }
    let b = cur.as_mut().ok_or("engine missing")?;
    b.stdin
        .write_all(line.as_bytes())
        .and_then(|_| b.stdin.write_all(b"\n"))
        .and_then(|_| b.stdin.flush())
        .map_err(|e| format!("The engine stopped: {e}"))?;
    Ok(b.gen)
}

/// Send one JSON line to a person's engine, starting it if needed. Returns which start
/// of the engine got it.
///
/// Starting Node takes 15 ms to over half a second (when the virus scanner checks it), and
/// a big write waits until the new engine starts reading its input. Plain commands run on the
/// window's thread, so all of this runs on a worker thread instead.
#[tauri::command]
async fn engine_send(app: AppHandle, person: String, root: String, line: String) -> Result<u64, String> {
    if !valid_person(&person) {
        return Err("That person name is not valid.".into());
    }
    tauri::async_runtime::spawn_blocking(move || send_line(&app, &person, &root, &line))
        .await
        .map_err(|e| format!("The engine stopped: {e}"))?
}

/// Stop a person's engine. Its stdin closes, so it stops any AI runs and exits.
#[tauri::command]
async fn engine_stop(app: AppHandle, person: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let slot = app.state::<Engines>().slot(&person);
        let taken = slot.lock().ok().and_then(|mut cur| cur.take());
        if let Some(b) = taken {
            drop(b.stdin);
            let mut child = b.child;
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                let _ = child.kill();
            });
        }
    })
    .await;
}

/// Stop every engine and wait until each has gone, so an update can replace its files.
/// None starts again until `allow_engines`.
pub fn stop_engines(app: &AppHandle) {
    let engines = app.state::<Engines>();
    engines.closed.store(true, Ordering::SeqCst);
    // Closing stdin asks for a clean end. Ask all of them first, then wait.
    let leaving: Vec<Child> = engines.take_all().iter().filter_map(|slot| slot.lock().ok()?.take()).map(|b| b.child).collect();
    let end = std::time::Instant::now() + std::time::Duration::from_secs(4);
    for mut child in leaving {
        while matches!(child.try_wait(), Ok(None)) && std::time::Instant::now() < end {
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// The update didn't go through: work goes on in this version.
pub fn allow_engines(app: &AppHandle) {
    app.state::<Engines>().closed.store(false, Ordering::SeqCst);
}

// The commands below touch the disk or start a program. `async` runs them off the
// window's thread, so a slow disk or virus scan never freezes the window.

/// Can this folder hold Job Desk data (a folder with people/ in it, or a career-ops
/// checkout)? Also lets the window show the PDFs in it.
#[tauri::command(async)]
fn check_root(app: AppHandle, root: String) -> bool {
    let p = Path::new(&root);
    let ok = p.is_dir() && (p.join("people").is_dir() || is_career_ops(p)) && code_root(&app).is_some();
    if ok {
        let _ = app.asset_protocol_scope().allow_directory(&root, true);
        remember(&app, p);
        if let Ok(mut r) = app.state::<Root>().0.lock() {
            *r = Some(root.clone());
        }
    }
    ok
}

/// Where a new user's data goes: Documents\JobDesk.
#[tauri::command(async)]
fn default_home(app: AppHandle) -> Option<String> {
    let docs = app.path().document_dir().or_else(|_| app.path().home_dir()).ok()?;
    Some(plain(docs).join("JobDesk").to_string_lossy().to_string())
}

/// Make a data folder (and its people/ folder).
#[tauri::command(async)]
fn create_home(root: String) -> Result<(), String> {
    std::fs::create_dir_all(Path::new(&root).join("people")).map_err(|e| format!("Could not make the folder: {e}"))
}

#[derive(Serialize)]
pub struct PersonInfo {
    id: String,
    name: String,
    ready: bool,
}

/// The people in a data folder: each folder under people/, named from its profile.
#[tauri::command(async)]
pub fn list_people(root: String) -> Vec<PersonInfo> {
    let dir = Path::new(&root).join("people");
    let mut out: Vec<PersonInfo> = std::fs::read_dir(&dir)
        .map(|rd| rd.filter_map(Result::ok).filter(|e| e.path().is_dir()).collect::<Vec<_>>())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            if !valid_person(&id) || id.is_empty() {
                return None;
            }
            let p = e.path();
            let profile = std::fs::read_to_string(p.join("config").join("profile.yml")).unwrap_or_default();
            let name = profile
                .lines()
                .find_map(|l| l.trim().strip_prefix("full_name:").map(|v| v.trim().trim_matches(['"', '\'']).to_string()))
                .filter(|n| !n.is_empty() && n != "Jane Smith")
                .unwrap_or_else(|| id.clone());
            Some(PersonInfo { ready: p.join("cv.md").is_file(), id, name })
        })
        .collect();
    out.sort_by_key(|a| a.name.to_lowercase());
    out
}

/// A new, empty person folder. The engine fills in the starter files.
#[tauri::command(async)]
fn create_person(root: String, id: String) -> Result<(), String> {
    if id.is_empty() || !valid_person(&id) {
        return Err("Use letters, numbers, - or _ for the folder name.".into());
    }
    let p = Path::new(&root).join("people").join(&id);
    if p.exists() {
        return Err("Someone with that name already exists.".into());
    }
    std::fs::create_dir_all(&p).map_err(|e| format!("Could not make the folder: {e}"))
}

#[derive(Serialize)]
struct EngineInfo {
    code: Option<String>,
    bundled: bool,
    version: Option<String>,
    node: Option<String>,
    node_bundled: bool,
}

/// Which engine and which Node.js a data folder runs with (for Settings and Setup).
#[tauri::command(async)]
fn engine_info(app: AppHandle, root: String) -> EngineInfo {
    let _ = root; // every data folder runs the same engine now
    let code = code_root(&app);
    let bundled = code.as_ref().is_some_and(|c| c.ends_with("engine-core"));
    let version = code.as_ref().and_then(|c| std::fs::read_to_string(c.join("ENGINE.json")).ok()).and_then(|t| {
        serde_json::from_str::<serde_json::Value>(&t).ok().map(|v| format!("{} @ {}", v["ref"].as_str().unwrap_or("?"), v["sha"].as_str().unwrap_or("?")))
    });
    let node = find_node_for(&app);
    let node_bundled = node.as_ref().zip(shipped(&app, "node")).is_some_and(|(n, d)| n.starts_with(d));
    EngineInfo { code: code.map(|c| c.to_string_lossy().to_string()), bundled, version, node: node.map(|n| n.to_string_lossy().to_string()), node_bundled }
}

/// Try the usual places for a career-ops checkout so most people never have to pick it.
#[tauri::command(async)]
fn guess_root(app: AppHandle) -> Option<String> {
    // The folder that last had people in it wins: that is this person's data.
    if let Some(p) = remembered(&app) {
        return Some(p.to_string_lossy().to_string());
    }
    let mut tries: Vec<PathBuf> = Vec::new();
    // The real Documents folder (OneDrive can move it), then the usual places.
    if let Ok(docs) = app.path().document_dir() {
        tries.push(docs.join("JobDesk"));
    }
    if let Ok(home) = app.path().home_dir() {
        for d in ["Documents/JobDesk", "career-ops", "Documents/career-ops", "Projects/career-ops", "Desktop/career-ops"] {
            tries.push(home.join(d));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            tries.push(dir.join("career-ops"));
        }
    }
    // Developer builds only: the career-ops checkout next to this source tree.
    #[cfg(debug_assertions)]
    tries.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("career-ops"));
    // A folder that already has people beats one that is only set up.
    let found: Vec<PathBuf> = tries.into_iter().filter_map(|p| p.canonicalize().ok().map(plain)).collect();
    found
        .iter()
        .find(|p| has_people(p))
        .or_else(|| found.iter().find(|p| p.join("people").is_dir() || is_career_ops(p)))
        .map(|p| p.to_string_lossy().to_string())
}

#[derive(Serialize)]
pub struct Tools {
    node: Option<String>,
    pdflatex: Option<String>,
    claude: Option<String>,
    antigravity: Option<String>,
    codex: Option<String>,
    browser: Option<String>,
}

#[tauri::command(async)]
pub fn find_tools(app: AppHandle) -> Tools {
    let text = |p: Option<PathBuf>| p.map(|p| p.to_string_lossy().to_string());
    Tools { node: text(find_node_for(&app)), pdflatex: text(programs::find("pdflatex")), claude: text(programs::find_claude()), antigravity: text(programs::find_agent("antigravity")), codex: text(programs::find_agent("codex")), browser: text(programs::find_browser()) }
}

pub fn run() {
    // Opened by hand in the middle of an update: the installer opens Job Desk when it is done.
    if update::going_on() {
        return;
    }
    let mut context = tauri::generate_context!();
    update::from_test_server(&mut context);
    let builder = tauri::Builder::default();
    #[cfg(not(windows))]
    let builder = builder.plugin(tauri_plugin_notification::init());
    builder
        // Before the dialog plugin, which it keeps away from Haveloc's pages.
        .plugin(haveloc::own_questions())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Engines::default())
        .manage(update::Ready::default())
        .setup(|app| {
            phones::setup(app.handle())?;
            update::now_if_testing(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![engine_send, engine_stop, check_root, guess_root, find_tools, default_home, create_home, list_people, create_person, engine_info, notice::notice_show, terminal::open_setup_terminal, account::ai_account,
            phones::phones_status, phones::phones_turn, phones::phones_pair, phones::phones_pair_stop, phones::phones_remove,
            update::update_check, update::update_busy, update::update_get, update::update_install,
            haveloc::haveloc_open, haveloc::haveloc_read, haveloc::haveloc_where, haveloc::haveloc_done, haveloc::haveloc_forget])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                // Closing stdin lets each engine stop its AI runs cleanly. A slot busy
                // starting an engine is skipped: its pipe closes when the app exits anyway.
                if let Some(engines) = window.try_state::<Engines>() {
                    for slot in engines.take_all() {
                        if let Ok(mut cur) = slot.try_lock() {
                            cur.take();
                        }
                    }
                }
            }
        })
        .run(context)
        .expect("Job Desk could not start");
}
