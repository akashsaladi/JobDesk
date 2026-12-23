//! Finding the programs Job Desk uses (Node.js, Claude Code, LaTeX, a browser) and
//! starting them, on Windows, macOS and Linux.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

pub const NODE: &str = if cfg!(windows) { "node.exe" } else { "node" };

pub fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

/// Every folder inside `dir`, newest name first (2026 before 2025, v24 before v22).
#[cfg(not(windows))]
fn subfolders(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|rd| rd.filter_map(Result::ok).map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default();
    v.sort();
    v.reverse();
    v
}

/// PATH, plus the usual install folders. An app opened from the Dock or the applications
/// menu gets a short PATH that leaves these out, and a program installed while Job Desk
/// is open is not on its PATH until it restarts.
pub fn search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(app) = appdir() {
        dirs.retain(|d| !d.starts_with(&app));
    }
    let mut more: Vec<PathBuf> = Vec::new();
    if let Some(h) = home() {
        more.push(h.join(".local").join("bin"));
        #[cfg(not(windows))]
        {
            more.extend([".npm-global/bin", ".bun/bin", ".volta/bin"].map(|d| h.join(d)));
            more.extend(subfolders(&h.join(".nvm/versions/node")).into_iter().map(|d| d.join("bin")));
        }
    }
    #[cfg(windows)]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local);
            more.push(local.join(r"Programs\MiKTeX\miktex\bin\x64"));
            more.push(local.join(r"agy\bin")); // Antigravity
            more.push(local.join(r"Programs\OpenAI\Codex\bin"));
        }
        if let Some(roaming) = std::env::var_os("APPDATA") {
            more.push(PathBuf::from(roaming).join("npm"));
        }
        more.push(PathBuf::from(r"C:\Program Files\MiKTeX\miktex\bin\x64"));
        more.push(PathBuf::from(r"C:\Program Files\nodejs"));
    }
    #[cfg(not(windows))]
    {
        more.extend(["/opt/homebrew/bin", "/usr/local/bin", "/Library/TeX/texbin", "/usr/bin", "/bin", "/snap/bin"].map(PathBuf::from));
        // TeX Live's own installer: /usr/local/texlive/2026/bin/x86_64-linux
        for year in subfolders(Path::new("/usr/local/texlive")) {
            more.extend(subfolders(&year.join("bin")));
        }
    }
    // Folders that aren't there yet stay in: the engine keeps this list while it runs, and
    // LaTeX may be installed in the meantime.
    for d in more {
        if !dirs.contains(&d) {
            dirs.push(d);
        }
    }
    dirs
}

/// The full path of a program, or None.
pub fn find(name: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    search_dirs().into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}

/// The AI assistants Setup can install: id, name and program.
pub const AGENTS: [(&str, &str, &str); 3] = [("claude", "Claude Code", "claude"), ("antigravity", "Antigravity", "agy"), ("codex", "Codex", "codex")];

/// One of them, on PATH or where its own installer puts it.
pub fn find_agent(id: &str) -> Option<PathBuf> {
    let bin = AGENTS.iter().find(|a| a.0 == id)?.2;
    let names = if cfg!(windows) { vec![format!("{bin}.exe"), format!("{bin}.cmd")] } else { vec![bin.to_string()] };
    search_dirs().iter().flat_map(|d| names.iter().map(move |n| d.join(n))).find(|p| p.is_file())
}

pub fn find_claude() -> Option<PathBuf> {
    find_agent("claude")
}

/// The browser the engine prints PDFs with. The same places career-ops looks in
/// (lib/browser-launch.mjs); every Windows has Edge.
pub fn find_browser() -> Option<PathBuf> {
    let known: &[&str] = if cfg!(target_os = "macos") {
        &[
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
    } else if cfg!(windows) {
        &[
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        ]
    } else {
        &["/usr/bin/brave-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"]
    };
    known.iter().map(PathBuf::from).find(|p| p.is_file())
}

/// Where an AppImage is mounted while it runs (Linux only).
fn appdir() -> Option<PathBuf> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    std::env::var_os("APPDIR").map(PathBuf::from).filter(|p| p.is_absolute() && p.as_os_str().len() > 1)
}

/// A program to start, with an environment it can use: an AppImage points variables such
/// as XDG_DATA_DIRS at its own copies of system files, which break other programs.
pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(program);
    if let Some(app) = appdir() {
        for (k, v) in std::env::vars_os() {
            if let Some(kept) = without(&v, &app) {
                match kept {
                    Some(v) => cmd.env(&k, v),
                    None => cmd.env_remove(&k),
                };
            }
        }
        for k in ["APPDIR", "APPIMAGE", "ARGV0", "OWD"] {
            cmd.env_remove(k);
        }
    }
    cmd
}

/// A variable's value without the entries inside `dir`. None: it has none, leave it
/// alone. Some(None): nothing else was in it.
fn without(value: &OsString, dir: &Path) -> Option<Option<OsString>> {
    let parts: Vec<PathBuf> = std::env::split_paths(value).collect();
    let kept: Vec<&PathBuf> = parts.iter().filter(|p| !p.starts_with(dir)).collect();
    if kept.len() == parts.len() {
        return None;
    }
    let kept: Vec<&PathBuf> = kept.into_iter().filter(|p| !p.as_os_str().is_empty()).collect();
    Some(if kept.is_empty() { None } else { std::env::join_paths(kept).ok() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appimage_entries_are_dropped() {
        let join = |v: &[&str]| std::env::join_paths(v).unwrap();
        let app = Path::new("/tmp/.mount_job");
        assert_eq!(without(&join(&["/usr/share", "/tmp/.mount_job/usr/share"]), app), Some(Some(join(&["/usr/share"]))));
        assert_eq!(without(&join(&["/tmp/.mount_job/usr/lib/gtk"]), app), Some(None));
        assert_eq!(without(&join(&["/usr/share", "/opt/share"]), app), None);
        // A folder that only starts with the same letters is not inside it.
        assert_eq!(without(&join(&["/tmp/.mount_job2/usr"]), app), None);
    }
}
