//! Opens a terminal window for one of a few fixed setup steps the user starts with a
//! click (install the AI, sign in to it, install LaTeX). Nothing else can run here.

use tauri::AppHandle;

use crate::programs;

#[tauri::command(async)]
pub fn open_setup_terminal(app: AppHandle, kind: String) -> Result<(), String> {
    if kind == "install-latex" {
        return open(&app, &kind, "");
    }
    let (step, id) = kind.split_once('-').unwrap_or_default();
    let agent = programs::AGENTS.iter().find(|a| a.0 == id);
    let (Some(agent), true) = (agent, ["install", "login"].contains(&step)) else {
        return Err("Unknown setup step.".into());
    };
    let found = programs::find_agent(id).map(|p| p.to_string_lossy().to_string());
    if step == "login" && found.is_none() {
        return Err(format!("Install {} first.", agent.1));
    }
    open(&app, &kind, found.as_deref().unwrap_or_default())
}

/// What the sign-in window says first.
fn hello(kind: &str) -> String {
    let name = programs::AGENTS.iter().find(|a| kind.ends_with(a.0)).map_or("the assistant", |a| a.1);
    format!("Sign in to {name} below. Your browser may open. When it says you are signed in, type /exit and go back to Job Desk.")
}

#[cfg(windows)]
const LATEX: &str = include_str!("setup/latex-windows.ps1");
#[cfg(windows)]
const CLAUDE: &str = include_str!("setup/claude-windows.ps1");

#[cfg(windows)]
fn agent(name: &str, url: &str, exe: &str) -> String {
    include_str!("setup/agent-windows.ps1").replace("{NAME}", name).replace("{URL}", url).replace("{EXE}", exe)
}

#[cfg(windows)]
fn open(_app: &AppHandle, kind: &str, program: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let script = match kind {
        "install-claude" => CLAUDE.to_string(),
        "install-antigravity" => agent("Antigravity", "https://antigravity.google/cli/install.ps1", r"agy\bin\agy.exe"),
        "install-codex" => agent("Codex", "https://chatgpt.com/codex/install.ps1", r"Programs\OpenAI\Codex\bin\codex.exe"),
        k if k.starts_with("login-") => format!("Write-Host '{}'; & '{}'", hello(k), program.replace('\'', "''")),
        _ => LATEX.to_string(),
    };
    // By its full path: some computers don't have it on PATH.
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let mut cmd = programs::command(format!(r"{root}\System32\WindowsPowerShell\v1.0\powershell.exe"));
    cmd.args(["-NoProfile", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", &script]);
    cmd.creation_flags(0x0000_0010); // CREATE_NEW_CONSOLE: the user sees and answers it
    cmd.spawn().map(|_| ()).map_err(|e| format!("Could not open PowerShell: {e}"))
}

#[cfg(target_os = "macos")]
const LATEX: &str = include_str!("setup/latex-macos.sh");
#[cfg(target_os = "linux")]
const LATEX: &str = include_str!("setup/latex-linux.sh");

#[cfg(unix)]
fn install(name: &str, command: &str) -> String {
    format!("echo 'Installing {name}...'\n{command} && {{ echo; echo 'Done. Go back to Job Desk and click Sign in.'; }}\n")
}

#[cfg(unix)]
fn script(kind: &str, program: &str) -> String {
    let quoted = format!("'{}'", program.replace('\'', r"'\''"));
    let body = match kind {
        "install-claude" => install("Claude Code", "curl -fsSL https://claude.ai/install.sh | bash"),
        "install-antigravity" => install("Antigravity", "curl -fsSL https://antigravity.google/cli/install.sh | bash"),
        "install-codex" => install("Codex", "curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=true sh"),
        k if k.starts_with("login-") => format!("echo '{}'\n{quoted}\n", hello(k)),
        _ => LATEX.to_string(),
    };
    // Runs in its own shell, so a step that fails still leaves the window open to read.
    format!("#!/bin/bash\nclear\n(\n{body})\necho\nread -r -p 'Press Enter to close this window. '\n")
}

#[cfg(unix)]
fn open(app: &AppHandle, kind: &str, program: &str) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    use tauri::Manager;
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let file = dir.join(format!("{kind}.command"));
    std::fs::create_dir_all(&dir)
        .and_then(|_| std::fs::write(&file, script(kind, program)))
        .and_then(|_| std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700)))
        .map_err(|e| format!("Could not prepare the setup step: {e}"))?;
    launch(&file)
}

#[cfg(target_os = "macos")]
fn launch(file: &std::path::Path) -> Result<(), String> {
    programs::command("/usr/bin/open").args(["-a", "Terminal"]).arg(file).spawn().map(|_| ()).map_err(|e| format!("Could not open Terminal: {e}"))
}

#[cfg(target_os = "linux")]
fn launch(file: &std::path::Path) -> Result<(), String> {
    // Each terminal and what goes before the program to run in it.
    const TERMINALS: [(&str, &[&str]); 14] = [
        ("x-terminal-emulator", &["-e"]),
        ("ptyxis", &["--"]),
        ("kgx", &["-e"]),
        ("gnome-terminal", &["--"]),
        ("konsole", &["-e"]),
        ("xfce4-terminal", &["-x"]),
        ("mate-terminal", &["-x"]),
        ("tilix", &["-e"]),
        ("kitty", &[]),
        ("alacritty", &["-e"]),
        ("foot", &[]),
        ("wezterm", &["start", "--"]),
        ("lxterminal", &["-e"]),
        ("xterm", &["-e"]),
    ];
    for (name, args) in TERMINALS {
        if let Some(p) = programs::find(name) {
            if programs::command(p).args(args).arg(file).spawn().is_ok() {
                return Ok(());
            }
        }
    }
    Err(format!("No terminal app was found. Open one yourself and run: {}", file.display()))
}

#[cfg(all(test, unix))]
mod tests {
    #[test]
    fn scripts_are_valid_bash() {
        for kind in ["install-claude", "login-claude", "install-antigravity", "login-antigravity", "install-codex", "login-codex", "install-latex"] {
            let s = super::script(kind, "/home/o'neil/.local/bin/claude");
            let out = std::process::Command::new("bash").args(["-n", "-c", &s]).output().unwrap();
            assert!(out.status.success(), "{kind}: {}", String::from_utf8_lossy(&out.stderr));
        }
    }
}
