//! Job Desk's native side.
//!
//! The career-ops engine runs in small Node "bridge" processes, one per person, so a
//! long AI run for one person can never write into another person's folder. This
//! file starts those bridges, passes messages to and from the window, and stops
//! them when the app closes. Everything else lives in the web view.

mod haveloc;

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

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
struct Engines(Mutex<HashMap<String, Slot>>);

impl Engines {
    fn slot(&self, person: &str) -> Slot {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        map.entry(person.to_string()).or_default().clone()
    }
}

#[derive(Clone, Serialize)]
struct EngineLine {
    person: String,
    line: String,
    gen: u64,
}

/// A person id is a folder name under people/. Same rule career-ops uses.
fn valid_person(id: &str) -> bool {
    id.is_empty()
        || (id.len() <= 64
            && id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
            && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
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
fn remembered(app: &AppHandle) -> Option<PathBuf> {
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
fn shipped(app: &AppHandle, name: &str) -> Option<PathBuf> {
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

const EXE: &str = if cfg!(windows) { "node.exe" } else { "node" };

/// Node.js: the copy bundled with Job Desk first, then one installed on the computer.
fn find_node_for(app: &AppHandle) -> Option<PathBuf> {
    shipped(app, "node").map(|d| d.join(EXE)).filter(|p| p.is_file()).or_else(find_node)
}

fn find_node() -> Option<PathBuf> {
    let exe = EXE;
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            let p = dir.join(exe);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    for p in [r"C:\Program Files\nodejs\node.exe", "/opt/homebrew/bin/node", "/usr/local/bin/node"] {
        if Path::new(p).is_file() {
            return Some(PathBuf::from(p));
        }
    }
    None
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
    path.extend(std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default());

    let mut cmd = Command::new(&node);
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
            let _ = handle.emit("engine", EngineLine { person: who.clone(), line, gen });
        }
        leaving.store(true, Ordering::SeqCst);
        let _ = handle.emit("engine", EngineLine { person: who, line: r#"{"exited":true}"#.into(), gen });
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

fn send_line(app: &AppHandle, person: &str, root: &str, line: &str) -> Result<u64, String> {
    let slot = app.state::<Engines>().slot(person);
    let mut cur = slot.lock().map_err(|_| "engine lock")?;
    let alive = cur.as_mut().is_some_and(|b| b.root == root && !b.gone.load(Ordering::SeqCst) && matches!(b.child.try_wait(), Ok(None)));
    if !alive {
        if let Some(mut old) = cur.take() {
            let _ = old.child.kill();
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
struct PersonInfo {
    id: String,
    name: String,
    ready: bool,
}

/// The people in a data folder: each folder under people/, named from its profile.
#[tauri::command(async)]
fn list_people(root: String) -> Vec<PersonInfo> {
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
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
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

/// Opens a PowerShell window for one of a few fixed setup steps the user starts with a
/// click (install the AI, sign in to it, install LaTeX). Nothing else can run here.
#[tauri::command(async)]
fn open_setup_terminal(kind: String) -> Result<(), String> {
    let claude = find_claude();
    let script = match kind.as_str() {
        "install-claude" => "Write-Host 'Installing Claude Code...'; irm https://claude.ai/install.ps1 | iex; Write-Host ''; Write-Host 'Done. Go back to Job Desk and click Sign in.'".to_string(),
        "login-claude" => match claude {
            Some(c) => format!("Write-Host 'Sign in to Claude below. When it says you are signed in, type /exit and go back to Job Desk.'; & '{}'", c.replace('\'', "''")),
            None => return Err("Install Claude Code first.".into()),
        },
        "install-latex" => "Write-Host 'Installing MiKTeX (LaTeX)...'; winget install --id MiKTeX.MiKTeX -e --accept-package-agreements; Write-Host ''; Write-Host 'Done. Restart Job Desk.'".to_string(),
        _ => return Err("Unknown setup step.".into()),
    };
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", &script]);
    #[cfg(windows)]
    cmd.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE: the user sees and answers it
    cmd.spawn().map(|_| ()).map_err(|e| format!("Could not open PowerShell: {e}"))
}

/// Claude Code: on PATH, or where its Windows installer puts it.
fn find_claude() -> Option<String> {
    let exe = if cfg!(windows) { "claude.exe" } else { "claude" };
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        dirs.push(PathBuf::from(home).join(".local").join("bin"));
    }
    let mut names = vec![exe.to_string()];
    if cfg!(windows) {
        names.push("claude.cmd".into());
    }
    dirs.iter().flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file()).map(|p| p.to_string_lossy().to_string())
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
struct Tools {
    node: Option<String>,
    pdflatex: Option<String>,
    claude: Option<String>,
}

#[tauri::command(async)]
fn find_tools(app: AppHandle) -> Tools {
    let which = |name: &str| -> Option<String> {
        let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
        std::env::split_paths(&std::env::var_os("PATH")?)
            .map(|d| d.join(&exe))
            .find(|p| p.is_file())
            .map(|p| p.to_string_lossy().to_string())
    };
    // A fresh MiKTeX install is not on this process's PATH until Job Desk restarts.
    let pdflatex = which("pdflatex").or_else(|| {
        let local = std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join(r"Programs\MiKTeX\miktex\bin\x64\pdflatex.exe"));
        [local, Some(PathBuf::from(r"C:\Program Files\MiKTeX\miktex\bin\x64\pdflatex.exe"))]
            .into_iter()
            .flatten()
            .find(|p| p.is_file())
            .map(|p| p.to_string_lossy().to_string())
    });
    Tools { node: find_node_for(&app).map(|p| p.to_string_lossy().to_string()), pdflatex, claude: find_claude() }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Engines::default())
        .invoke_handler(tauri::generate_handler![engine_send, engine_stop, check_root, guess_root, find_tools, default_home, create_home, list_people, create_person, engine_info, open_setup_terminal,
            haveloc::haveloc_open, haveloc::haveloc_read, haveloc::haveloc_window, haveloc::haveloc_forget])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                // Closing stdin lets each engine stop its AI runs cleanly. A slot busy
                // starting an engine is skipped: its pipe closes when the app exits anyway.
                if let Some(engines) = window.try_state::<Engines>() {
                    let slots: Vec<Slot> = engines.0.lock().map(|mut map| map.drain().map(|(_, s)| s).collect()).unwrap_or_default();
                    for slot in slots {
                        if let Ok(mut cur) = slot.try_lock() {
                            cur.take();
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Job Desk could not start");
}
