//! The phone and the computer, end to end over this machine's own network.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::client::{Client, OFFLINE};
use super::server::{Host, Server};
use super::wire;

/// An engine that answers from memory, and a data folder on disk.
struct Fake {
    root: PathBuf,
    asked: Arc<Mutex<Vec<(String, Value)>>>,
    changed: Arc<Mutex<Vec<String>>>,
}

impl Host for Fake {
    fn root(&self) -> Option<PathBuf> {
        Some(self.root.clone())
    }
    fn people(&self, _: &Path) -> Value {
        json!([{ "id": "asha", "name": "Asha Rao" }])
    }
    fn tools(&self) -> Value {
        json!({ "pdflatex": null })
    }
    fn engine(&self, person: &str, _: &Path, line: &str) -> Result<u64, String> {
        self.asked.lock().unwrap().push((person.into(), serde_json::from_str(line).unwrap()));
        Ok(3)
    }
    fn phones_changed(&self) {}
    fn data_changed(&self, p: &str) {
        self.changed.lock().unwrap().push(p.into());
    }
}

struct Rig {
    dir: PathBuf,
    server: Arc<Server<Fake>>,
    client: Arc<Client>,
    asked: Arc<Mutex<Vec<(String, Value)>>>,
    changed: Arc<Mutex<Vec<String>>>,
    heard: Arc<Mutex<Vec<(String, Value)>>>,
}

/// Every test listens on the same few ports, so one at a time.
fn turn() -> std::sync::MutexGuard<'static, ()> {
    static ONE: OnceLock<Mutex<()>> = OnceLock::new();
    ONE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

fn rig(name: &str) -> Rig {
    let dir = std::env::temp_dir().join(format!("job desk sync {name} {}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("data/people/asha/output")).unwrap();
    std::fs::create_dir_all(dir.join("data/people/asha/data")).unwrap();
    let (asked, changed, heard): (Arc<Mutex<Vec<_>>>, Arc<Mutex<Vec<_>>>, Arc<Mutex<Vec<(String, Value)>>>) = Default::default();
    let host = Fake { root: dir.join("data"), asked: asked.clone(), changed: changed.clone() };
    let server = Server::new(host, dir.join("phones.json"), "Test PC".into());
    let h = heard.clone();
    let client = Client::new(dir.join("phone"), Box::new(move |e, v| h.lock().unwrap().push((e.into(), v))));
    Rig { dir, server, client, asked, changed, heard }
}

impl Rig {
    /// The code, pointed at this machine so the test needs no network.
    fn code(&self) -> String {
        here(&self.server.pair().unwrap())
    }
    fn wait(&self, what: &str, f: impl Fn() -> bool) {
        let t = Instant::now();
        while !f() {
            assert!(t.elapsed() < Duration::from_secs(12), "waited too long for {what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Rig {
    fn drop(&mut self) {
        self.client.disconnect();
        let _ = self.server.turn(false);
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn here(code: &str) -> String {
    format!("{}&a=127.0.0.1", code.split_once("&a=").unwrap().0)
}

fn json_of(v: impl serde::Serialize) -> Value {
    serde_json::to_value(v).unwrap()
}

#[test]
fn a_phone_pairs_asks_and_leaves() {
    let _t = turn();
    let r = rig("pair");
    let code = r.code();
    let s = json_of(r.client.pair(&code, "Pixel").unwrap());
    assert_eq!((&s["connected"], &s["name"]), (&json!(true), &json!("Test PC")));
    let s = json_of(r.server.status());
    assert_eq!((&s["phones"][0]["name"], &s["phones"][0]["connected"]), (&json!("Pixel"), &json!(true)));
    assert_eq!(r.client.request(json!({ "op": "people" })).unwrap()[0]["name"], "Asha Rao");

    // The code is used up: another phone that saw it gets nothing.
    let other = Client::new(r.dir.join("other"), Box::new(|_, _| {}));
    assert!(other.pair(&code, "Thief").is_err());

    // It comes back with its own key, not the one from the code.
    r.client.disconnect();
    assert_eq!(r.client.request(json!({ "op": "people" })).unwrap_err(), OFFLINE);
    assert!(r.client.connect("Pixel"));

    // Removed on the computer: cut off, and it can't come back.
    let id = json_of(r.server.status())["phones"][0]["id"].as_str().unwrap().to_string();
    r.server.remove(&id).unwrap();
    r.wait("the link to end", || json_of(r.client.status())["connected"] == false);
    assert!(!r.client.connect("Pixel"));
}

#[test]
fn engine_answers_reach_only_the_phone_that_asked() {
    let _t = turn();
    let r = rig("engine");
    r.client.pair(&r.code(), "Pixel").unwrap();
    let line = json!({ "id": 7, "route": "pipeline", "method": "GET" }).to_string();
    assert_eq!(r.client.request(json!({ "op": "engine", "person": "asha", "line": line })).unwrap(), json!(3));
    let (person, got) = r.asked.lock().unwrap()[0].clone();
    let id = got["id"].as_u64().unwrap();
    assert!(person == "asha" && got["route"] == "pipeline" && id != 7);

    // The window's own request 7 is not the phone's.
    assert!(!r.server.engine_line("asha", r#"{"id":7,"status":200,"json":{}}"#, 3));
    assert!(r.server.engine_line("asha", &format!(r#"{{"id":{id},"status":200,"event":{{"type":"text","text":"a"}}}}"#), 3));
    assert!(r.server.engine_line("asha", &format!(r#"{{"id":{id},"status":200,"json":{{"n":"é"}}}}"#), 3));
    r.wait("both lines", || r.heard.lock().unwrap().iter().filter(|(e, _)| e == "engine").count() == 2);
    let last = r.heard.lock().unwrap().last().unwrap().1.clone();
    assert_eq!(last, json!({ "person": "asha", "line": r#"{"id":7,"status":200,"json":{"n":"é"}}"#, "gen": 3 }));

    // Steps that open windows or read other files stay on the computer.
    for blocked in [json!({ "id": 8, "route": "apply/session" }), json!({ "id": 8, "route": "Apply/session" }), json!({ "id": 8, "route": "cv-reveal" }), json!({ "id": 8, "latex": { "action": "apply" } }), json!({ "id": 8, "latex": { "action": "profile", "op": "file", "path": "C:/x" } })] {
        assert!(r.client.request(json!({ "op": "engine", "person": "asha", "line": blocked.to_string() })).unwrap_err().contains("on your computer"));
    }
    // Other ways to spell the same thing.
    for odd in [json!({ "id": 8, "route": "/apply/session" }), json!({ "id": 8, "route": "apply//session" }), json!({ "id": 8, "route": ["apply/session"] }), json!({ "id": 8, "latex": { "action": ["apply"] } })] {
        assert_eq!(r.client.request(json!({ "op": "engine", "person": "asha", "line": odd.to_string() })).unwrap_err(), "bad request");
    }
    assert_eq!(r.asked.lock().unwrap().len(), 1);
}

#[test]
fn a_used_code_is_worth_nothing_even_to_someone_already_connecting() {
    let _t = turn();
    let r = rig("late");
    let code = r.code();
    let part = |k: &str| code.split(['?', '&']).find_map(|p| p.strip_prefix(k)).unwrap().to_string();
    let (id, key) = (wire::decode::<16>(&part("d=")).unwrap(), wire::decode::<32>(&part("k=")).unwrap());
    let to = std::net::SocketAddr::from(([127, 0, 0, 1], part("p=").parse().unwrap()));
    // Someone who photographed the code is through the door before the phone pairs.
    let (tx, mut rx) = wire::connect(std::net::TcpStream::connect(to).unwrap(), &id, &key).unwrap();
    r.client.pair(&code, "Pixel").unwrap();
    for op in ["hello", "saved", "people"] {
        let _ = tx.text(&json!({ "id": 1, "op": op, "name": "Thief" }));
    }
    let mut got = Vec::new();
    while let Ok((_, b)) = rx.next() {
        got.push(String::from_utf8(b).unwrap());
    }
    assert!(got.is_empty(), "{got:?}");
    assert_eq!(json_of(r.server.status())["phones"].as_array().unwrap().len(), 1);
    assert_eq!(r.client.request(json!({ "op": "people" })).unwrap()[0]["name"], "Asha Rao");
}

#[test]
fn a_phone_that_stops_reading_does_not_hold_up_the_engine() {
    let _t = turn();
    let r = rig("stalled");
    r.client.pair(&r.code(), "Pixel").unwrap();
    // The phone's own link, opened again by hand and never read from.
    let saved: Value = serde_json::from_str(&std::fs::read_to_string(r.dir.join("phone/computer.json")).unwrap()).unwrap();
    r.client.disconnect();
    let (id, key) = (wire::decode::<16>(saved["id"].as_str().unwrap()).unwrap(), wire::decode::<32>(saved["key"].as_str().unwrap()).unwrap());
    let to = std::net::SocketAddr::from(([127, 0, 0, 1], saved["port"].as_u64().unwrap() as u16));
    let (tx, _rx) = wire::connect(std::net::TcpStream::connect(to).unwrap(), &id, &key).unwrap();
    let line = json!({ "id": 1, "route": "run", "method": "POST" }).to_string();
    tx.text(&json!({ "id": 1, "op": "engine", "person": "asha", "line": line })).unwrap();
    r.wait("the request", || r.asked.lock().unwrap().len() == 1);
    let id = r.asked.lock().unwrap()[0].1["id"].as_u64().unwrap();
    let text = "x".repeat(100_000);
    let mut longest = Duration::ZERO;
    for _ in 0..3000 {
        let t = Instant::now();
        assert!(r.server.engine_line("asha", &format!(r#"{{"id":{id},"status":200,"event":{{"type":"text","text":"{text}"}}}}"#), 3));
        longest = longest.max(t.elapsed());
    }
    assert!(longest < Duration::from_secs(2), "the engine waited {longest:?} for one line");
    r.wait("it to be let go", || json_of(r.server.status())["phones"][0]["connected"] == false);
}

#[test]
fn off_and_remove_work_even_when_the_file_cannot_be_written() {
    let _t = turn();
    let r = rig("full");
    r.client.pair(&r.code(), "Pixel").unwrap();
    let id = json_of(r.server.status())["phones"][0]["id"].as_str().unwrap().to_string();
    // A folder where the file belongs: saving fails, as on a full disk.
    std::fs::remove_file(r.dir.join("phones.json")).unwrap();
    std::fs::create_dir_all(r.dir.join("phones.json/x")).unwrap();
    assert!(r.server.remove(&id).is_err());
    r.wait("the link to end", || json_of(r.client.status())["connected"] == false);
    assert!(!r.client.connect("Pixel"));

    // A phone that could not be saved is not half paired, and the code still works after.
    let code = r.code();
    let other = Client::new(r.dir.join("other"), Box::new(|_, _| {}));
    assert!(other.pair(&code, "Pixel 2").unwrap_err().contains("Could not save"));
    assert_eq!(json_of(other.status())["paired"], false);
    assert_eq!(json_of(r.server.status())["phones"], json!([]));
    std::fs::remove_dir_all(r.dir.join("phones.json")).unwrap();
    other.pair(&code, "Pixel 2").unwrap();
    other.disconnect();
}

#[test]
fn forgetting_wins_over_a_connection_under_way() {
    let _t = turn();
    let r = rig("forget");
    r.client.pair(&r.code(), "Pixel").unwrap();
    // Changes that wait are read back after a restart, and go with everything else.
    r.client.keep_waiting("[1]").unwrap();
    assert_eq!(Client::new(r.dir.join("phone"), Box::new(|_, _| {})).waiting().as_deref(), Some("[1]"));
    r.client.forget().unwrap();
    assert_eq!(r.client.waiting(), None);
    r.client.pair(&r.code(), "Pixel").unwrap();
    for _ in 0..5 {
        r.client.disconnect();
        let c = r.client.clone();
        let t = std::thread::spawn(move || c.connect("Pixel"));
        std::thread::sleep(Duration::from_millis(3));
        r.client.forget().unwrap();
        t.join().unwrap();
        let s = json_of(r.client.status());
        assert_eq!((&s["paired"], &s["connected"]), (&json!(false), &json!(false)));
        assert!(!r.dir.join("phone/computer.json").exists());
        r.client.pair(&r.code(), "Pixel").unwrap();
    }
}

#[test]
fn files_arrive_whole_and_stay_for_later() {
    let _t = turn();
    let r = rig("files");
    r.client.pair(&r.code(), "Pixel").unwrap();
    let pdf = r.dir.join("data/people/asha/output/Résumé 1.pdf");
    let bytes: Vec<u8> = (0..900_001u32).map(|n| (n * 7) as u8).collect();
    std::fs::write(&pdf, &bytes).unwrap();
    let path = pdf.to_string_lossy().to_string();
    let copy = r.client.file("asha", &path).unwrap();
    assert!(std::fs::read(&copy).unwrap() == bytes && copy.extension().unwrap() == "pdf");
    std::fs::write(&pdf, b"new").unwrap();
    assert_eq!(std::fs::read(r.client.file("asha", &path).unwrap()).unwrap(), b"new");

    // Nothing outside the person's own folder.
    let secret = r.dir.join("data/secret.txt");
    std::fs::write(&secret, "no").unwrap();
    for p in [secret.to_string_lossy().to_string(), format!("{}/../../secret.txt", r.dir.join("data/people/asha").display()), "output/Résumé 1.pdf".into(), r.dir.join("data/people/asha").to_string_lossy().to_string()] {
        assert!(r.client.file("asha", &p).is_err(), "{p}");
    }
    assert!(r.client.file("../..", &secret.to_string_lossy()).is_err());

    r.client.disconnect();
    assert_eq!(std::fs::read(r.client.file("asha", &path).unwrap()).unwrap(), b"new");
    assert!(r.client.file("asha", "/never/seen.pdf").unwrap_err().contains("Connect"));
}

#[test]
fn changes_on_disk_reach_both_sides() {
    let _t = turn();
    let r = rig("watch");
    r.client.pair(&r.code(), "Pixel").unwrap();
    std::thread::sleep(Duration::from_millis(2600));
    std::fs::write(r.dir.join("data/people/asha/data/applications.md"), "| 1 | Applied |").unwrap();
    r.wait("the change", || r.heard.lock().unwrap().iter().any(|(e, v)| e == "changed" && v == "asha"));
    r.wait("the window", || r.changed.lock().unwrap().contains(&"asha".to_string()));
}

#[test]
fn off_means_off() {
    let _t = turn();
    let r = rig("off");
    r.client.pair(&r.code(), "Pixel").unwrap();
    r.server.turn(false).unwrap();
    r.wait("the link to end", || json_of(r.client.status())["connected"] == false);
    assert!(!r.client.connect("Pixel"));
    r.server.turn(true).unwrap();
    assert!(r.client.connect("Pixel"));
}

#[test]
fn a_computer_that_moved_is_found_again() {
    let _t = turn();
    let r = rig("moved");
    r.client.pair(&r.code(), "Pixel").unwrap();
    // Off and on at once: whichever port it gets, it answers a search there.
    for _ in 0..3 {
        r.server.turn(false).unwrap();
        r.server.turn(true).unwrap();
    }
    r.client.disconnect();
    r.wait("the computer to be found", || r.client.connect("Pixel"));
}
