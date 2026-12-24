//! The computer's side: off until the person turns it on in Settings, then it lets the
//! phones they paired read their data and use the engine. A phone can do what the Job
//! Desk window can, except the steps that open windows on this computer.

use std::collections::HashMap;
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::wire::{self, Key, Sender};
use super::{now, save, FIND, HERE, PORT, PORTS};

/// How long a QR code can be used.
const PAIR_FOR: Duration = Duration::from_secs(300);
/// Request ids at or above this belong to a phone; the window's own start at 1.
const PHONE_IDS: u64 = 1 << 40;
const MAX_FILE: u64 = 200 << 20;
/// Connections that have not shown their key yet: in all, and from one address. A phone
/// tries every address of this computer at once, so one address may need a few.
const MAX_WAITING: usize = 24;
const MAX_WAITING_EACH: usize = 6;
/// How much may wait for a phone that has stopped reading before it is let go.
const MAX_QUEUE: usize = 2000;
const MAX_QUEUE_BYTES: usize = 64 << 20;

/// What the server needs from the app around it.
pub trait Host: Send + Sync + 'static {
    /// The data folder in use, once there is one.
    fn root(&self) -> Option<PathBuf>;
    fn people(&self, root: &Path) -> Value;
    fn tools(&self) -> Value;
    /// Pass one line to a person's engine. Returns which start of the engine took it.
    fn engine(&self, person: &str, root: &Path, line: &str) -> Result<u64, String>;
    /// A phone was paired, removed, connected or left.
    fn phones_changed(&self);
    /// Someone's job list or files changed on disk.
    fn data_changed(&self, person: &str);
}

#[derive(Clone, Serialize, Deserialize)]
struct Phone {
    id: String,
    key: String,
    name: String,
    paired: u64,
    seen: u64,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    on: bool,
    phones: Vec<Phone>,
}

struct Pairing {
    id: String,
    key: Key,
    until: Instant,
}

struct Listening {
    port: u16,
    stop: Arc<AtomicBool>,
}

struct State {
    saved: Saved,
    listening: Option<Listening>,
    error: Option<String>,
    pairing: Option<Pairing>,
}

/// One connected phone.
struct Link {
    phone: String,
    tx: Sender,
    /// Lines for the phone from the engine and the folder watch, sent by a thread of their
    /// own: a phone that stops reading must never hold up the engine.
    queue: mpsc::SyncSender<String>,
    queued: Arc<AtomicUsize>,
    /// Let go: too far behind, removed, or phones turned off. Closing the connection can
    /// take the system a while to notice, so this counts from the first moment.
    dropped: Arc<AtomicBool>,
    /// The phone's own request ids, and the ids the engine knows them by.
    ids: Mutex<HashMap<u64, u64>>,
    /// People whose engine this phone has used.
    people: Mutex<Vec<String>>,
}

impl Link {
    fn new(phone: String, tx: Sender) -> Arc<Self> {
        let (queue, lines) = mpsc::sync_channel::<String>(MAX_QUEUE);
        let queued = Arc::new(AtomicUsize::new(0));
        let dropped = Arc::new(AtomicBool::new(false));
        let (out, left, over) = (tx.clone(), queued.clone(), dropped.clone());
        std::thread::spawn(move || {
            for line in lines {
                let sent = out.send(wire::TEXT, line.as_bytes());
                left.fetch_sub(line.len(), Ordering::SeqCst);
                if sent.is_err() {
                    // The phone would wait for this line for ever. It asks again when it is back.
                    over.store(true, Ordering::SeqCst);
                    out.close();
                    return;
                }
            }
        });
        Arc::new(Link { phone, tx, queue, queued, dropped, ids: Default::default(), people: Default::default() })
    }

    fn gone(&self) -> bool {
        self.dropped.load(Ordering::SeqCst)
    }

    fn close(&self) {
        self.dropped.store(true, Ordering::SeqCst);
        self.tx.close();
    }

    /// Send without waiting for the phone. One that is too far behind is disconnected.
    fn push(&self, v: &Value) {
        if self.gone() {
            return;
        }
        let line = v.to_string();
        let n = line.len();
        if self.queued.fetch_add(n, Ordering::SeqCst) > MAX_QUEUE_BYTES || self.queue.try_send(line).is_err() {
            self.queued.fetch_sub(n, Ordering::SeqCst);
            self.close();
        }
    }
}

pub struct Server<H: Host> {
    host: H,
    file: PathBuf,
    name: String,
    state: Mutex<State>,
    links: Mutex<HashMap<u64, Arc<Link>>>,
    /// Engine request id -> the phone waiting for it, and the id it used.
    routes: Mutex<HashMap<u64, (u64, u64)>>,
    next: AtomicU64,
    waiting: Mutex<HashMap<IpAddr, usize>>,
}

#[derive(Serialize)]
pub struct Status {
    on: bool,
    error: Option<String>,
    name: String,
    phones: Vec<PhoneStatus>,
    pairing: bool,
}

#[derive(Serialize)]
struct PhoneStatus {
    id: String,
    name: String,
    seen: u64,
    connected: bool,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl<H: Host> Server<H> {
    /// `file` keeps the paired phones; `name` is what a phone calls this computer.
    pub fn new(host: H, file: PathBuf, name: String) -> Arc<Self> {
        let saved = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
        Arc::new(Server {
            host,
            file,
            name,
            state: Mutex::new(State { saved, listening: None, error: None, pairing: None }),
            links: Default::default(),
            routes: Default::default(),
            next: AtomicU64::new(PHONE_IDS),
            waiting: Default::default(),
        })
    }

    /// At launch: listen again if it was on when Job Desk closed.
    pub fn resume(self: &Arc<Self>) {
        if lock(&self.state).saved.on {
            let _ = self.turn(true);
        }
    }

    pub fn status(&self) -> Status {
        let live: Vec<String> = lock(&self.links).values().filter(|l| !l.gone()).map(|l| l.phone.clone()).collect();
        let s = lock(&self.state);
        Status {
            on: s.saved.on,
            error: s.error.clone(),
            name: self.name.clone(),
            phones: s.saved.phones.iter().map(|p| PhoneStatus { id: p.id.clone(), name: p.name.clone(), seen: p.seen, connected: live.contains(&p.id) }).collect(),
            pairing: s.pairing.as_ref().is_some_and(|p| p.until > Instant::now()),
        }
    }

    fn keep(&self, s: &State) -> Result<(), String> {
        let text = serde_json::to_string_pretty(&s.saved).map_err(|e| e.to_string())?;
        save(&self.file, &text).map_err(|e| format!("Could not save the phone settings: {e}"))
    }

    /// Start or stop listening for phones.
    pub fn turn(self: &Arc<Self>, on: bool) -> Result<(), String> {
        let result = {
            let mut s = lock(&self.state);
            s.saved.on = on;
            s.error = None;
            if !on {
                s.pairing = None;
                if let Some(l) = s.listening.take() {
                    l.stop.store(true, Ordering::SeqCst);
                    // Wakes the thread that waits for the next phone, so it sees the flag.
                    let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, l.port)), Duration::from_millis(500));
                }
            } else if s.listening.is_none() {
                match self.listen() {
                    Ok(l) => s.listening = Some(l),
                    Err(e) => s.error = Some(format!("Could not listen for phones: {e}")),
                }
            }
            // Whatever happens to the file, off has to mean off right now.
            let kept = self.keep(&s);
            s.error.clone().map_or(kept, Err)
        };
        if !on {
            for l in lock(&self.links).values() {
                l.close();
            }
        }
        self.host.phones_changed();
        result
    }

    fn listen(self: &Arc<Self>) -> std::io::Result<Listening> {
        let mut last = None;
        for port in PORT..PORT + PORTS {
            match TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)) {
                Ok(l) => {
                    let stop = Arc::new(AtomicBool::new(false));
                    let (me, flag) = (self.clone(), stop.clone());
                    std::thread::spawn(move || me.welcome(l, flag));
                    let (me, flag) = (self.clone(), stop.clone());
                    std::thread::spawn(move || me.answer_search(port, flag));
                    let (me, flag) = (self.clone(), stop.clone());
                    std::thread::spawn(move || me.watch(flag));
                    return Ok(Listening { port, stop });
                }
                Err(e) => last = Some(e),
            }
        }
        Err(last.unwrap_or_else(|| std::io::Error::other("no free port")))
    }

    fn welcome(self: Arc<Self>, l: TcpListener, stop: Arc<AtomicBool>) {
        for s in l.incoming() {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            let Ok(s) = s else {
                std::thread::sleep(Duration::from_millis(200));
                continue;
            };
            let Ok(from) = s.peer_addr().map(|a| a.ip()) else { continue };
            {
                let mut w = lock(&self.waiting);
                if w.values().sum::<usize>() >= MAX_WAITING || w.get(&from).is_some_and(|n| *n >= MAX_WAITING_EACH) {
                    continue;
                }
                *w.entry(from).or_default() += 1;
            }
            let me = self.clone();
            std::thread::spawn(move || {
                let got = wire::accept(s, |id| me.key_of(&wire::encode(id)));
                {
                    let mut w = lock(&me.waiting);
                    if let Some(n) = w.get_mut(&from) {
                        *n -= 1;
                        if *n == 0 {
                            w.remove(&from);
                        }
                    }
                }
                if let Ok((id, key, tx, rx)) = got {
                    me.serve(wire::encode(&id), &key, tx, rx);
                }
            });
        }
    }

    /// A phone whose computer got a new address asks the network where it went. Only
    /// phones paired here get an answer, and the answer says nothing but "here".
    fn answer_search(&self, port: u16, stop: Arc<AtomicBool>) {
        // Turned off and on quickly, the port can still belong to the thread from before.
        let u = loop {
            if stop.load(Ordering::SeqCst) {
                return;
            }
            match UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port)) {
                Ok(u) => break u,
                Err(_) => std::thread::sleep(Duration::from_millis(500)),
            }
        };
        let _ = u.set_read_timeout(Some(Duration::from_secs(1)));
        let mut b = [0u8; 64];
        while !stop.load(Ordering::SeqCst) {
            let Ok((n, from)) = u.recv_from(&mut b) else { continue };
            if n == FIND.len() + 16 && b.starts_with(FIND) {
                let id = &b[FIND.len()..n];
                if self.key_of(&wire::encode(id)).is_some() {
                    let _ = u.send_to(&[HERE.as_slice(), id, &port.to_be_bytes()].concat(), from);
                }
            }
        }
    }

    fn key_of(&self, id: &str) -> Option<Key> {
        let s = lock(&self.state);
        if let Some(p) = s.saved.phones.iter().find(|p| p.id == id) {
            return wire::decode(&p.key);
        }
        s.pairing.as_ref().filter(|p| p.id == id && p.until > Instant::now()).map(|p| p.key)
    }

    /// The text for a new QR code. It works once, for five minutes.
    pub fn pair(self: &Arc<Self>) -> Result<String, String> {
        if lock(&self.state).listening.is_none() {
            self.turn(true)?;
        }
        let (id, key) = (wire::encode(&wire::random::<16>()), wire::random::<32>());
        let mut s = lock(&self.state);
        let port = s.listening.as_ref().map(|l| l.port).ok_or("Could not listen for phones.")?;
        let at = addresses();
        if at.is_empty() {
            return Err("This computer isn't on a network. Connect it to the same Wi-Fi as your phone, then try again.".into());
        }
        let code = format!("jobdesk://pair?v=1&d={id}&k={}&p={port}&a={}", wire::encode(&key), at.iter().map(|a| a.to_string()).collect::<Vec<_>>().join(","));
        s.pairing = Some(Pairing { id, key, until: Instant::now() + PAIR_FOR });
        Ok(code)
    }

    pub fn stop_pairing(&self) {
        lock(&self.state).pairing = None;
    }

    /// Forget a phone. Its key stops working at once.
    pub fn remove(&self, id: &str) -> Result<(), String> {
        let kept = {
            let mut s = lock(&self.state);
            s.saved.phones.retain(|p| p.id != id);
            self.keep(&s)
        };
        // Cut it off even when the file could not be written.
        for l in lock(&self.links).values().filter(|l| l.phone == id) {
            l.close();
        }
        self.host.phones_changed();
        kept
    }

    /// One phone's connection, from its first message until it leaves.
    /// `used` is the key it came in with.
    fn serve(self: Arc<Self>, phone: String, used: &Key, tx: Sender, mut rx: wire::Receiver) {
        let me = self.next.fetch_add(1, Ordering::SeqCst);
        let link = Link::new(phone.clone(), tx.clone());
        // Only the phone's own key makes it known. The key from the QR code is good for
        // pairing and nothing else, even if this connection began before the code was used.
        let mut known = self.arrive(me, &link, used);
        let mut offer: Option<(Key, String)> = None;
        if !known && !self.pairing_with(&phone, used) {
            tx.close();
            return;
        }
        while let Ok((kind, body)) = rx.next() {
            // Removed while this was on its way: it doesn't get one more request through.
            if link.gone() {
                break;
            }
            let Some(m) = (kind == wire::TEXT).then(|| serde_json::from_slice::<Value>(&body).ok()).flatten() else { break };
            let id = m["id"].clone();
            let op = m["op"].as_str().unwrap_or_default();
            // Until the phone has saved its own key, pairing is all it can do.
            if !known && !["hello", "saved"].contains(&op) {
                break;
            }
            if !known && op == "hello" && !self.pairing_with(&phone, used) {
                break;
            }
            let answer = match op {
                "hello" => {
                    let name: String = m["name"].as_str().unwrap_or("Phone").chars().filter(|c| !c.is_control()).take(40).collect();
                    let mut ok = json!({ "name": self.name, "root": self.host.root().map(|r| r.to_string_lossy().to_string()), "version": env!("CARGO_PKG_VERSION") });
                    if !known {
                        // The key in the QR code was on a screen. The phone gets one of its own.
                        let key = wire::random::<32>();
                        ok["key"] = json!(wire::encode(&key));
                        offer = Some((key, name));
                    }
                    Ok(ok)
                }
                "saved" => match offer.take() {
                    Some((key, name)) => self.adopt(&phone, &key, name).and_then(|_| {
                        known = self.arrive(me, &link, &key);
                        if known { Ok(json!(true)) } else { Err("Scan the code again.".into()) }
                    }),
                    None => Err("Scan the code again.".into()),
                },
                "bye" => {
                    let _ = tx.text(&json!({ "id": id, "ok": true }));
                    let _ = self.remove(&phone);
                    break;
                }
                "ping" => Ok(json!(true)),
                "people" => self.root().map(|r| self.host.people(&r)),
                "tools" => Ok(self.host.tools()),
                "engine" => self.engine(me, &link, &m),
                "file" => {
                    // Files can be big: send them from their own thread so nothing else waits.
                    let (server, link) = (self.clone(), link.clone());
                    std::thread::spawn(move || {
                        if let Err(e) = server.file(&link, &m) {
                            let _ = link.tx.text(&json!({ "id": m["id"], "error": e }));
                        }
                    });
                    continue;
                }
                _ => Err("This phone's Job Desk is newer than the one on your computer. Update Job Desk on the computer.".into()),
            };
            let sent = tx.text(&match answer {
                Ok(v) => json!({ "id": id, "ok": v }),
                Err(e) => json!({ "id": id, "error": e }),
            });
            if sent.is_err() {
                break;
            }
        }
        tx.close();
        // The engine carries on with what this phone started; nobody listens to it here.
        lock(&self.routes).retain(|_, (l, _)| *l != me);
        if lock(&self.links).remove(&me).is_some() {
            self.seen(&phone);
            self.host.phones_changed();
        }
    }

    fn root(&self) -> Result<PathBuf, String> {
        self.host.root().ok_or_else(|| "Finish setting up Job Desk on your computer first.".to_string())
    }

    /// Let a phone in if this is still its key and phones are still on. Checked and added
    /// under one lock, so turning phones off or removing this one can't miss it.
    fn arrive(&self, me: u64, link: &Arc<Link>, key: &Key) -> bool {
        {
            let s = lock(&self.state);
            let key = wire::encode(key);
            if s.listening.is_none() || !s.saved.phones.iter().any(|p| p.id == link.phone && p.key == key) {
                return false;
            }
            lock(&self.links).insert(me, link.clone());
        }
        self.seen(&link.phone);
        self.host.phones_changed();
        true
    }

    fn pairing_with(&self, id: &str, key: &Key) -> bool {
        lock(&self.state).pairing.as_ref().is_some_and(|p| p.id == id && p.key == *key && p.until > Instant::now())
    }

    fn seen(&self, phone: &str) {
        let mut s = lock(&self.state);
        if let Some(p) = s.saved.phones.iter_mut().find(|p| p.id == phone) {
            p.seen = now();
            let _ = self.keep(&s);
        }
    }

    /// The phone has its own key: it is paired, and the QR code is used up.
    fn adopt(&self, id: &str, key: &Key, name: String) -> Result<(), String> {
        let mut s = lock(&self.state);
        if !s.pairing.as_ref().is_some_and(|p| p.id == id && p.until > Instant::now()) {
            return Err("That code was already used or has expired. Show a new one.".into());
        }
        s.saved.phones.push(Phone { id: id.into(), key: wire::encode(key), name, paired: now(), seen: now() });
        if let Err(e) = self.keep(&s) {
            s.saved.phones.pop();
            return Err(e);
        }
        s.pairing = None;
        Ok(())
    }

    /// Pass a phone's request to the engine under an id of its own, so its answer can
    /// never be mistaken for one the window asked for.
    fn engine(&self, me: u64, link: &Arc<Link>, m: &Value) -> Result<Value, String> {
        let person = m["person"].as_str().unwrap_or_default();
        let mut line: Value = m["line"].as_str().and_then(|l| serde_json::from_str(l).ok()).ok_or("bad request")?;
        let theirs = line["id"].as_u64().ok_or("bad request")?;
        let id = if line["cancel"] == true {
            *lock(&link.ids).get(&theirs).ok_or("That is already finished.")?
        } else {
            allowed(&line)?;
            let id = self.next.fetch_add(1, Ordering::SeqCst);
            lock(&link.ids).insert(theirs, id);
            lock(&self.routes).insert(id, (me, theirs));
            id
        };
        line["id"] = json!(id);
        {
            let mut p = lock(&link.people);
            if !p.iter().any(|x| x == person) {
                p.push(person.to_string());
            }
        }
        let gen = self.host.engine(person, &self.root()?, &line.to_string()).inspect_err(|_| {
            lock(&self.routes).remove(&id);
        })?;
        Ok(json!(gen))
    }

    /// Whether a phone still waits for an answer from an engine.
    pub fn busy(&self) -> bool {
        !lock(&self.routes).is_empty()
    }

    /// Every line an engine prints comes through here first. True: it was a phone's.
    pub fn engine_line(&self, person: &str, line: &str, gen: u64) -> bool {
        let Some((id, rest)) = split_id(line) else {
            // The engine itself is leaving: the window and every phone using it need to know.
            let using: Vec<Arc<Link>> = lock(&self.links).values().filter(|l| lock(&l.people).iter().any(|p| p == person)).cloned().collect();
            for l in using {
                l.push(&json!({ "engine": { "person": person, "line": line, "gen": gen } }));
            }
            return false;
        };
        if id < PHONE_IDS {
            return false;
        }
        // Only a line with "event" after the status is followed by more for the same request.
        let more = rest.split_once(',').is_some_and(|(status, r)| status.starts_with("\"status\"") && r.starts_with("\"event\""));
        let to = if more { lock(&self.routes).get(&id).copied() } else { lock(&self.routes).remove(&id) };
        if let Some((link, theirs)) = to {
            let link = lock(&self.links).get(&link).filter(|l| !l.gone()).cloned();
            if let Some(l) = link {
                if !more {
                    lock(&l.ids).remove(&theirs);
                }
                l.push(&json!({ "engine": { "person": person, "line": format!("{{\"id\":{theirs},{rest}"), "gen": gen } }));
            }
        }
        true
    }

    /// Send a file from the person's folder, unless the phone already has this version.
    fn file(&self, link: &Link, m: &Value) -> Result<(), String> {
        let id = m["id"].as_u64().and_then(|i| u32::try_from(i).ok()).ok_or("bad request")?;
        let path = inside(&self.root()?, m["person"].as_str().unwrap_or_default(), m["path"].as_str().unwrap_or_default())?;
        let gone = |_| "That file isn't on your computer any more.".to_string();
        let mut f = std::fs::File::open(&path).map_err(gone)?;
        let meta = f.metadata().map_err(gone)?;
        let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or_default();
        if meta.len() > MAX_FILE {
            return Err("That file is too big to open on the phone.".into());
        }
        let same = m["size"].as_u64() == Some(meta.len()) && m["mtime"].as_u64() == Some(mtime);
        let say = |v: Value| link.tx.text(&v).map_err(|e| e.to_string());
        if same {
            return say(json!({ "id": id, "ok": { "same": true } }));
        }
        let mut buf = vec![0u8; 256 << 10];
        let mut sent = 0u64;
        loop {
            buf[..4].copy_from_slice(&id.to_be_bytes());
            let n = f.read(&mut buf[4..]).map_err(|e| format!("Could not read the file: {e}"))?;
            if n == 0 {
                break;
            }
            sent += n as u64;
            link.tx.send(wire::DATA, &buf[..n + 4]).map_err(|e| e.to_string())?;
        }
        say(json!({ "id": id, "ok": { "size": sent, "mtime": mtime } }))
    }

    /// While a phone is connected, notice changes to job lists and files (from the window,
    /// an AI run or the phone itself) and tell both sides to read them again.
    fn watch(&self, stop: Arc<AtomicBool>) {
        let mut last: HashMap<String, u64> = HashMap::new();
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_secs(2));
            let links: Vec<Arc<Link>> = lock(&self.links).values().cloned().collect();
            let Some(root) = self.host.root().filter(|_| !links.is_empty()) else {
                last.clear();
                continue;
            };
            let people = std::fs::read_dir(root.join("people")).map(|rd| rd.filter_map(Result::ok).map(|e| e.file_name().to_string_lossy().to_string()).collect::<Vec<_>>()).unwrap_or_default();
            for p in people {
                let mark = mark(&root.join("people").join(&p));
                if last.insert(p.clone(), mark).is_some_and(|m| m != mark) {
                    for l in &links {
                        l.push(&json!({ "changed": p }));
                    }
                    self.host.data_changed(&p);
                }
            }
        }
    }
}

/// A number that changes when a person's job list, inbox, reports or resumes do.
fn mark(dir: &Path) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for f in ["data/applications.md", "applications.md", "data/pipeline.md", "data/follow-ups.md", "cv.md", "portals.yml", "data/.career-ops-index.json", "reports", "output", "output/latex"] {
        std::fs::metadata(dir.join(f)).ok().and_then(|m| Some((m.modified().ok()?, m.len()))).hash(&mut h);
    }
    h.finish()
}

/// `{"id":123,...` -> (123, `...`). Every answer the engine prints starts this way.
fn split_id(line: &str) -> Option<(u64, &str)> {
    let r = line.strip_prefix("{\"id\":")?;
    let (n, rest) = r.split_once(',')?;
    Some((n.parse().ok()?, rest))
}

/// Steps that open a window on the computer, or read any file on it, stay on the computer.
fn allowed(line: &Value) -> Result<(), String> {
    let latex = &line["latex"];
    // The engine would read ["apply"] as "apply", and "apply//x" or "Apply/x" as "apply/x".
    let odd = [&line["route"], &latex["action"], &latex["op"], &latex["step"]].iter().any(|v| !v.is_null() && !v.is_string());
    let route = line["route"].as_str().map(str::to_lowercase);
    let first = route.as_deref().and_then(|r| r.split('/').next()).unwrap_or_default();
    if odd || route.as_deref().is_some_and(|r| r.split('/').any(str::is_empty)) {
        return Err("bad request".into());
    }
    let action = latex["action"].as_str().unwrap_or_default();
    let blocked = ["apply", "cv-reveal"].contains(&first)
        || action == "apply"
        // "ref" only looks up the posting saved for a job.
        || (action == "haveloc" && latex["step"] != "ref")
        || (action == "profile" && latex["op"] == "file");
    if blocked {
        return Err("Do this in Job Desk on your computer.".into());
    }
    Ok(())
}

/// A file a phone may read: a real file inside that person's own folder.
fn inside(root: &Path, person: &str, path: &str) -> Result<PathBuf, String> {
    let no = || "That file isn't in your Job Desk folder.".to_string();
    if !crate::valid_person(person) {
        return Err(no());
    }
    let base = if person.is_empty() { root.to_path_buf() } else { root.join("people").join(person) };
    let base = base.canonicalize().map_err(|_| no())?;
    let asked = Path::new(path);
    if !asked.is_absolute() {
        return Err(no());
    }
    let real = asked.canonicalize().map_err(|_| "That file isn't on your computer any more.".to_string())?;
    if !real.starts_with(&base) || !real.is_file() {
        return Err(no());
    }
    Ok(real)
}

/// This computer's addresses on local networks, the one it uses to go out first.
fn addresses() -> Vec<IpAddr> {
    let local = |ip: &IpAddr| matches!(ip, IpAddr::V4(v) if v.is_private());
    // Asks the system which address it would use. Nothing is sent.
    let main = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).and_then(|u| u.connect(("192.0.2.1", 9)).and_then(|_| u.local_addr())).ok().map(|a| a.ip());
    let mut v: Vec<IpAddr> = main.into_iter().filter(local).collect();
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        let ip = i.ip();
        if local(&ip) && !v.contains(&ip) {
            v.push(ip);
        }
    }
    v.truncate(6);
    v
}
