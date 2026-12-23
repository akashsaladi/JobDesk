//! Job Desk on a phone and on a computer, talking over the same Wi-Fi.
//!
//! wire.rs is the encrypted link, server.rs the computer's side and client.rs the
//! phone's. Neither side knows about windows, so the tests run both in one process.

#[cfg(any(mobile, test))]
pub mod client;
#[cfg(any(desktop, test))]
pub mod server;
pub mod wire;

/// Where the computer listens, or the first free port after it.
pub const PORT: u16 = 47_615;
pub const PORTS: u16 = 10;

pub const FIND: &[u8; 6] = b"JDSK?\x01";
pub const HERE: &[u8; 6] = b"JDSK!\x01";

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or_default()
}

/// Write a small file in one step, so a crash never leaves half of it.
pub fn save(file: &std::path::Path, text: &str) -> std::io::Result<()> {
    if let Some(d) = file.parent() {
        std::fs::create_dir_all(d)?;
    }
    let part = file.with_extension("part");
    use std::io::Write;
    let mut f = std::fs::File::create(&part)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    drop(f);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o600))?;
    }
    std::fs::rename(&part, file)
}

#[cfg(test)]
mod tests;
