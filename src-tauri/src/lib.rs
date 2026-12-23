//! Job Desk's native side.
//!
//! On a computer it starts the career-ops engine and opens the windows (desktop.rs).

#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod haveloc;
#[cfg(desktop)]
mod programs;
#[cfg(desktop)]
mod terminal;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    desktop::run();
}
