//! Job Desk's native side.
//!
//! On a computer it starts the career-ops engine, opens the windows and, when it is
//! turned on, lets paired phones in (desktop.rs, phones.rs). On a phone there is no
//! engine: phone.rs passes requests to the computer over the same Wi-Fi (sync/).

#[cfg(desktop)]
mod account;
#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
mod haveloc;
#[cfg(desktop)]
mod notice;
#[cfg(mobile)]
mod phone;
#[cfg(desktop)]
mod phones;
#[cfg(desktop)]
mod programs;
mod sync;
#[cfg(desktop)]
mod terminal;
#[cfg(desktop)]
mod update;

/// A person id is a folder name under people/. Same rule career-ops uses.
#[cfg_attr(mobile, allow(dead_code))]
fn valid_person(id: &str) -> bool {
    id.is_empty()
        || (id.len() <= 64
            && id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
            && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    desktop::run();
    #[cfg(mobile)]
    phone::run();
}
