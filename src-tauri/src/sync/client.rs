//! The phone's side: pair once from the QR code, then find the computer again whenever
//! both are on the same Wi-Fi. Files opened from the computer are kept, so they open
//! without it too.

use std::collections::HashMap;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::wire::{self, Id, Key, Sender};
use super::{now, save, FIND, HERE, PORT, PORTS};

const ANSWER: Duration = Duration::from_secs(30);
/// What every request says when the computer can't be reached. The screens look for it.
pub const OFFLINE: &str = "Not connected to your computer.";

#[derive(Clone, Serialize, Deserialize)]
struct Saved {
    id: String,
    key: String,
    name: String,
    root: Option<String>,
    port: u16,
    at: Vec<IpAddr>,
    seen: u64,
}

#[derive(Debug, Serialize)]
pub struct Status {
    paired: bool,
    connected: bool,
    name: Option<String>,
    root: Option<String>,
    seen: Option<u64>,
}

/// A file on its way from the computer.
struct Incoming {
    to: std::fs::File,
    failed: bool,
}

struct Link {
    tx: Sender,
    alive: AtomicBool,
    waiting: Mutex<HashMap<u64, mpsc::Sender<Value>>>,
    files: Mutex<HashMap<u64, Incoming>>,
}

type Emit = Box<dyn Fn(&str, Value) + Send + Sync>;

pub struct Client {
    dir: PathBuf,
    saved: Mutex<Option<Saved>>,
    link: Mutex<Option<Arc<Link>>>,
    /// One attempt to connect at a time.
    trying: Mutex<()>,
    next: AtomicU64,
    emit: Emit,
}

/// What a QR code says.
struct Code {
    id: Id,
    key: Key,
    port: u16,
    at: Vec<IpAddr>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn read_code(text: &str) -> Option<Code> {
    let q = text.trim().strip_prefix("jobdesk://pair?")?;
    let f: HashMap<&str, &str> = q.split('&').filter_map(|p| p.split_once('=')).collect();
    if f.get("v") != Some(&"1") {
        return None;
    }
    let at: Vec<IpAddr> = f.get("a")?.split(',').filter_map(|a| a.parse().ok()).collect();
    Some(Code { id: wire::decode(f.get("d")?)?, key: wire::decode(f.get("k")?)?, port: f.get("p")?.parse().ok()?, at }).filter(|c| !c.at.is_empty())
}

impl Client {
    /// `dir` is the app's own folder; `emit` passes events on to the screens.
    pub fn new(dir: PathBuf, emit: Emit) -> Arc<Self> {
        let saved = std::fs::read_to_string(dir.join("computer.json")).ok().and_then(|t| serde_json::from_str(&t).ok());
        Arc::new(Client { dir, saved: Mutex::new(saved), link: Mutex::new(None), trying: Mutex::new(()), next: AtomicU64::new(1), emit })
    }

    pub fn files_dir(&self) -> PathBuf {
        self.dir.join("files")
    }

    pub fn status(&self) -> Status {
        let connected = self.live().is_some();
        let s = lock(&self.saved);
        Status { paired: s.is_some(), connected, name: s.as_ref().map(|s| s.name.clone()), root: s.as_ref().and_then(|s| s.root.clone()), seen: s.as_ref().map(|s| s.seen) }
    }

    fn live(&self) -> Option<Arc<Link>> {
        lock(&self.link).clone().filter(|l| l.alive.load(Ordering::SeqCst))
    }

    fn keep(&self, s: Option<Saved>) -> Result<(), String> {
        self.keep_in(&mut lock(&self.saved), s)
    }

    fn keep_in(&self, saved: &mut Option<Saved>, s: Option<Saved>) -> Result<(), String> {
        let file = self.dir.join("computer.json");
        let done = match &s {
            Some(s) => serde_json::to_string(s).map_err(|e| e.to_string()).and_then(|t| save(&file, &t).map_err(|e| e.to_string())),
            None => std::fs::remove_file(&file).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) }).map_err(|e| e.to_string()),
        };
        *saved = s;
        done.map_err(|e| format!("Could not save it on this phone: {e}"))
    }

    /// Pair with the computer that shows this code. `me` is what the computer calls this phone.
    pub fn pair(self: &Arc<Self>, text: &str, me: &str) -> Result<Status, String> {
        let c = read_code(text).ok_or("That isn't a Job Desk code. On your computer, open Settings, then Phone.")?;
        let _one = lock(&self.trying);
        let (at, (tx, rx)) = reach(&c.at, c.port, &c.id, &c.key)
            .ok_or("Could not reach your computer. Check that both are on the same Wi-Fi and that the code is still on its screen. If the computer asks whether Job Desk may use the network, allow it.")?;
        let link = self.start(tx, rx);
        let done = self.finish_pairing(&link, &c, at, me);
        if done.is_err() {
            link.tx.close();
        }
        done?;
        self.clear_files();
        self.attach(link);
        Ok(self.status())
    }

    fn finish_pairing(&self, link: &Link, c: &Code, at: IpAddr, me: &str) -> Result<(), String> {
        let hi = self.ask(link, json!({ "op": "hello", "name": me }))?;
        let key = hi["key"].as_str().filter(|k| wire::decode::<32>(k).is_some()).ok_or("Your computer did not finish pairing. Show a new code and try again.")?;
        let mut all = c.at.clone();
        all.retain(|a| *a != at);
        all.insert(0, at);
        let s = Saved {
            id: wire::encode(&c.id),
            key: key.into(),
            name: hi["name"].as_str().unwrap_or("Your computer").into(),
            root: hi["root"].as_str().map(str::to_string),
            port: c.port,
            at: all,
            seen: now(),
        };
        // The computer switches to the new key only once this phone really has it.
        let before = lock(&self.saved).clone();
        if let Err(e) = self.keep(Some(s)) {
            let _ = self.keep(before);
            return Err(e);
        }
        self.ask(link, json!({ "op": "saved" })).map(|_| ()).inspect_err(|_| {
            let _ = self.keep(before);
        })
    }

    /// Connect to the paired computer if it is on this network. True when connected.
    pub fn connect(self: &Arc<Self>, me: &str) -> bool {
        let _one = lock(&self.trying);
        if let Some(l) = self.live() {
            // A phone that slept or changed networks can hold a link that is long dead.
            let id = self.next.fetch_add(1, Ordering::SeqCst);
            if self.ask_as(&l, id, json!({ "id": id, "op": "ping" }), Duration::from_secs(8)).is_ok() {
                return true;
            }
            self.disconnect();
            (self.emit)("phone", json!({ "connected": false }));
        }
        let Some(mut s) = lock(&self.saved).clone() else { return false };
        let (Some(id), Some(key)) = (wire::decode::<16>(&s.id), wire::decode::<32>(&s.key)) else { return false };
        let found = reach(&s.at, s.port, &id, &key).map(|(at, l)| (at, s.port, l)).or_else(|| {
            // Not where it was: ask the network. Its address or port may have changed.
            let (at, port) = search(&id)?;
            reach(&[at], port, &id, &key).map(|(at, l)| (at, port, l))
        });
        let Some((at, port, (tx, rx))) = found else { return false };
        let link = self.start(tx, rx);
        let Ok(hi) = self.ask(&link, json!({ "op": "hello", "name": me })) else {
            link.tx.close();
            return false;
        };
        s.at.retain(|a| *a != at);
        s.at.insert(0, at);
        s.at.truncate(8);
        s.port = port;
        s.seen = now();
        s.name = hi["name"].as_str().unwrap_or(&s.name).into();
        if let Some(r) = hi["root"].as_str() {
            s.root = Some(r.into());
        }
        {
            // Forgotten or paired again meanwhile: this connection must not bring it back.
            let mut saved = lock(&self.saved);
            if saved.as_ref().map(|n| (&n.id, &n.key)) != Some((&s.id, &s.key)) {
                link.tx.close();
                return false;
            }
            let _ = self.keep_in(&mut saved, Some(s));
            self.hold(link);
        }
        (self.emit)("phone", json!({ "connected": true }));
        true
    }

    fn hold(&self, link: Arc<Link>) {
        if let Some(old) = lock(&self.link).replace(link) {
            old.tx.close();
        }
    }

    fn attach(&self, link: Arc<Link>) {
        self.hold(link);
        (self.emit)("phone", json!({ "connected": true }));
    }

    pub fn disconnect(&self) {
        let l = lock(&self.link).take();
        if let Some(l) = l {
            l.tx.close();
        }
    }

    /// Unpair, and delete everything kept from the computer on this phone.
    pub fn forget(&self) -> Result<(), String> {
        if let Some(l) = self.live() {
            let _ = self.ask(&l, json!({ "op": "bye" }));
        }
        // First, so an attempt to connect that is under way finds nothing to come back to.
        let done = self.keep(None);
        self.disconnect();
        self.clear_files();
        let _ = std::fs::remove_file(self.waiting_file());
        done
    }

    fn waiting_file(&self) -> PathBuf {
        self.dir.join("waiting.json")
    }

    /// Changes made without the computer, as the screens wrote them down.
    pub fn waiting(&self) -> Option<String> {
        std::fs::read_to_string(self.waiting_file()).ok()
    }

    pub fn keep_waiting(&self, text: &str) -> Result<(), String> {
        save(&self.waiting_file(), text).map_err(|e| format!("Could not save the change on this phone: {e}"))
    }

    fn clear_files(&self) {
        let _ = std::fs::remove_dir_all(self.files_dir());
    }

    /// Read what the computer sends until the link ends, and keep it awake with a word
    /// every 20 seconds.
    fn start(self: &Arc<Self>, tx: Sender, mut rx: wire::Receiver) -> Arc<Link> {
        let link = Arc::new(Link { tx, alive: AtomicBool::new(true), waiting: Default::default(), files: Default::default() });
        let (me, l) = (self.clone(), link.clone());
        std::thread::spawn(move || {
            while let Ok((kind, body)) = rx.next() {
                if kind == wire::DATA {
                    let Some((id, bytes)) = body.split_first_chunk::<4>() else { break };
                    if let Some(f) = lock(&l.files).get_mut(&u64::from(u32::from_be_bytes(*id))) {
                        f.failed |= f.to.write_all(bytes).is_err();
                    }
                    continue;
                }
                let Ok(mut m) = serde_json::from_slice::<Value>(&body) else { break };
                if m["engine"].is_object() {
                    (me.emit)("engine", m["engine"].take());
                } else if m["changed"].is_string() {
                    (me.emit)("changed", m["changed"].take());
                } else if let Some(w) = m["id"].as_u64().and_then(|id| lock(&l.waiting).remove(&id)) {
                    let _ = w.send(m);
                }
            }
            l.alive.store(false, Ordering::SeqCst);
            l.tx.close();
            // Dropping the senders wakes every request that still waits.
            lock(&l.waiting).clear();
            let current = lock(&me.link).as_ref().is_some_and(|c| Arc::ptr_eq(c, &l));
            if current {
                (me.emit)("phone", json!({ "connected": false }));
            }
        });
        let (me, l) = (self.clone(), link.clone());
        std::thread::spawn(move || loop {
            for _ in 0..20 {
                std::thread::sleep(Duration::from_secs(1));
                if !l.alive.load(Ordering::SeqCst) {
                    return;
                }
            }
            if me.ask(&l, json!({ "op": "ping" })).is_err() {
                l.tx.close();
            }
        });
        link
    }

    fn ask(&self, l: &Link, mut m: Value) -> Result<Value, String> {
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        m["id"] = json!(id);
        self.ask_as(l, id, m, ANSWER)
    }

    fn ask_as(&self, l: &Link, id: u64, m: Value, wait: Duration) -> Result<Value, String> {
        let (tx, rx) = mpsc::channel();
        lock(&l.waiting).insert(id, tx);
        // The link may have ended before the line above: nobody would wake this request.
        if !l.alive.load(Ordering::SeqCst) || l.tx.text(&m).is_err() {
            lock(&l.waiting).remove(&id);
            return Err(OFFLINE.into());
        }
        let r = rx.recv_timeout(wait);
        lock(&l.waiting).remove(&id);
        match r {
            Ok(mut m) if m["error"].is_null() => Ok(m["ok"].take()),
            Ok(m) => Err(m["error"].as_str().unwrap_or("Something went wrong on your computer.").into()),
            Err(mpsc::RecvTimeoutError::Timeout) => Err(format!("{OFFLINE} It took too long to answer.")),
            Err(_) => Err(OFFLINE.into()),
        }
    }

    pub fn request(&self, m: Value) -> Result<Value, String> {
        let l = self.live().ok_or(OFFLINE)?;
        self.ask(&l, m)
    }

    /// This phone's copy of a file on the computer, fetched again if it changed there.
    /// Without the computer, the last copy.
    pub fn file(&self, person: &str, path: &str) -> Result<PathBuf, String> {
        let dir = self.files_dir();
        let ext: String = Path::new(path.rsplit(['/', '\\']).next().unwrap_or_default()).extension().map(|e| e.to_string_lossy().chars().filter(char::is_ascii_alphanumeric).take(8).collect()).unwrap_or_default();
        let name = format!("{:032x}", fnv(&format!("{person}\n{path}")));
        let to = dir.join(if ext.is_empty() { name.clone() } else { format!("{name}.{ext}") });
        let note = dir.join(format!("{name}.meta"));
        let have = std::fs::read_to_string(&note).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(|_| to.is_file());
        let Some(l) = self.live() else {
            return if have.is_some() { Ok(to) } else { Err("This file isn't on your phone yet. Connect to your computer to open it.".into()) };
        };
        std::fs::create_dir_all(&dir).map_err(|e| format!("Could not save the file on this phone: {e}"))?;
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let part = dir.join(format!("{name}.{id}.part"));
        let f = std::fs::File::create(&part).map_err(|e| format!("Could not save the file on this phone: {e}"))?;
        lock(&l.files).insert(id, Incoming { to: f, failed: false });
        let mut m = json!({ "id": id, "op": "file", "person": person, "path": path });
        if let Some(h) = &have {
            m["size"] = h["size"].clone();
            m["mtime"] = h["mtime"].clone();
        }
        let r = self.ask_as(&l, id, m, Duration::from_secs(180));
        let got = lock(&l.files).remove(&id);
        let out = (|| {
            let r = r?;
            if r["same"] == true {
                return Ok(());
            }
            let got = got.filter(|g| !g.failed).ok_or("There may not be enough space on this phone for the file.")?;
            let size = got.to.metadata().map(|m| m.len()).ok();
            drop(got);
            if size != r["size"].as_u64() {
                return Err("The file did not arrive whole. Try again.".to_string());
            }
            std::fs::rename(&part, &to).and_then(|_| save(&note, &r.to_string())).map_err(|e| format!("Could not save the file on this phone: {e}"))
        })();
        let _ = std::fs::remove_file(&part);
        match out {
            Ok(()) => Ok(to),
            // The connection dropped half way: the copy from before is still good.
            Err(e) if e.starts_with(OFFLINE) && have.is_some() => Ok(to),
            Err(e) => Err(e),
        }
    }
}

/// FNV-1a, 128 bit: the same short name every time for the same file.
fn fnv(s: &str) -> u128 {
    s.bytes().fold(0x6c62272e07bb014262b821756295c58d, |h, b| (h ^ u128::from(b)).wrapping_mul(0x0000000001000000000000000000013b))
}

/// Try every address at once and take the first that is this computer: a laptop has
/// several, and the wrong ones only time out.
fn reach(at: &[IpAddr], port: u16, id: &Id, key: &Key) -> Option<(IpAddr, (Sender, wire::Receiver))> {
    let (tx, rx) = mpsc::channel();
    for ip in at.iter().copied() {
        let (tx, id, key) = (tx.clone(), *id, *key);
        std::thread::spawn(move || {
            let r = TcpStream::connect_timeout(&SocketAddr::new(ip, port), Duration::from_secs(3)).and_then(|s| wire::connect(s, &id, &key));
            if let Ok(l) = r {
                let _ = tx.send((ip, l));
            }
        });
    }
    drop(tx);
    let first = rx.recv().ok();
    std::thread::spawn(move || rx.iter().for_each(|(_, (tx, _)): (IpAddr, (Sender, wire::Receiver))| tx.close()));
    first
}

/// Ask the whole network for the computer this phone is paired with.
fn search(id: &Id) -> Option<(IpAddr, u16)> {
    let u = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    u.set_broadcast(true).ok()?;
    u.set_read_timeout(Some(Duration::from_millis(300))).ok()?;
    let ask = [FIND.as_slice(), id].concat();
    let until = Instant::now() + Duration::from_millis(1800);
    let mut b = [0u8; 64];
    // Every network this phone is on as well: when it is the hotspot itself, the general
    // address can go out over mobile data instead.
    let mut all = vec![Ipv4Addr::BROADCAST];
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        if let if_addrs::IfAddr::V4(v) = i.addr {
            all.extend(v.broadcast.filter(|_| v.ip.is_private()));
        }
    }
    while Instant::now() < until {
        for port in PORT..PORT + PORTS {
            for to in &all {
                let _ = u.send_to(&ask, (*to, port));
            }
        }
        while let Ok((n, from)) = u.recv_from(&mut b) {
            if n == HERE.len() + 18 && b.starts_with(HERE) && &b[HERE.len()..HERE.len() + 16] == id {
                return Some((from.ip(), u16::from_be_bytes([b[n - 2], b[n - 1]])));
            }
        }
    }
    None
}
