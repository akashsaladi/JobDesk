//! The encrypted link between Job Desk on a computer and on a phone.
//!
//! A phone and a computer share a random 32-byte key, first passed on in the QR code.
//! Both ends must hold it to get past the handshake (Noise NNpsk0: X25519,
//! ChaCha20-Poly1305, BLAKE2s), and every connection has fresh keys of its own, so
//! nobody else on the network can read, change or replay what goes over it.
//!
//! On the wire: "JDSK", a version byte and the phone's id, then the two handshake
//! messages, then packets of [length: u16][ciphertext]. Inside, packets make up
//! messages of [length: u32][kind: u8][bytes], so one message can span many packets.

use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use base64::Engine;
use snow::{Builder, HandshakeState, StatelessTransportState};

const PATTERN: &str = "Noise_NNpsk0_25519_ChaChaPoly_BLAKE2s";
const MAGIC: &[u8; 5] = b"JDSK\x01";
/// The most text one Noise packet carries: 65535 less its 16-byte tag.
const CHUNK: usize = 65_535 - 16;
/// No single message is bigger than this. Files go over in pieces.
const MAX_MESSAGE: usize = 64 << 20;
/// How long the other side has for the whole handshake, however slowly it sends.
const HELLO: Duration = Duration::from_secs(6);
/// Handshake messages are 48 bytes. Anything much bigger isn't one.
const MAX_HELLO: usize = 256;
/// The phone says something at least every 20 seconds, so longer than this means it is gone.
pub const QUIET: Duration = Duration::from_secs(50);

pub type Key = [u8; 32];
pub type Id = [u8; 16];

pub const TEXT: u8 = 0;
pub const DATA: u8 = 1;

pub fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::fill(&mut b).expect("the system has no random numbers");
    b
}

pub fn encode(b: &[u8]) -> String {
    B64.encode(b)
}

pub fn decode<const N: usize>(s: &str) -> Option<[u8; N]> {
    B64.decode(s).ok()?.try_into().ok()
}

fn bad(why: impl ToString) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why.to_string())
}

fn write_packet(s: &mut TcpStream, b: &[u8]) -> io::Result<()> {
    let len = u16::try_from(b.len()).map_err(bad)?;
    let mut out = Vec::with_capacity(b.len() + 2);
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(b);
    s.write_all(&out)
}

fn read_packet(s: &mut TcpStream) -> io::Result<Vec<u8>> {
    let mut len = [0u8; 2];
    s.read_exact(&mut len)?;
    let mut b = vec![0u8; u16::from_be_bytes(len) as usize];
    s.read_exact(&mut b)?;
    Ok(b)
}

/// Fill `b` before `until`. A read timeout alone starts again with every byte.
fn read_by(s: &mut TcpStream, mut b: &mut [u8], until: Instant) -> io::Result<()> {
    while !b.is_empty() {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(io::ErrorKind::TimedOut.into());
        }
        s.set_read_timeout(Some(left))?;
        match s.read(b) {
            Ok(0) => return Err(io::ErrorKind::UnexpectedEof.into()),
            Ok(n) => b = &mut b[n..],
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(())
}

fn read_hello(s: &mut TcpStream, until: Instant) -> io::Result<Vec<u8>> {
    let mut len = [0u8; 2];
    read_by(s, &mut len, until)?;
    let len = u16::from_be_bytes(len) as usize;
    if len > MAX_HELLO {
        return Err(bad("not a handshake"));
    }
    let mut b = vec![0u8; len];
    read_by(s, &mut b, until)?;
    Ok(b)
}

#[cfg(any(mobile, test))]
fn header(id: &Id) -> Vec<u8> {
    [MAGIC.as_slice(), id.as_slice()].concat()
}

fn handshake(key: &Key, head: &[u8], first: bool) -> io::Result<HandshakeState> {
    let b = Builder::new(PATTERN.parse().map_err(bad)?).psk(0, key).map_err(bad)?.prologue(head).map_err(bad)?;
    if first { b.build_initiator() } else { b.build_responder() }.map_err(bad)
}

/// The phone's side: open the link to a computer that knows this id and key.
#[cfg(any(mobile, test))]
pub fn connect(mut s: TcpStream, id: &Id, key: &Key) -> io::Result<(Sender, Receiver)> {
    let until = prepare(&s)?;
    let head = header(id);
    s.write_all(&head)?;
    let mut h = handshake(key, &head, true)?;
    let mut buf = [0u8; MAX_HELLO];
    let n = h.write_message(&[], &mut buf).map_err(bad)?;
    write_packet(&mut s, &buf[..n])?;
    let reply = read_hello(&mut s, until)?;
    h.read_message(&reply, &mut buf).map_err(bad)?;
    split(s, h)
}

/// The computer's side. `key_for` gives the key of a phone it knows. The key comes back
/// too: a phone's key can change between its first byte and the end of the handshake.
pub fn accept(mut s: TcpStream, key_for: impl FnOnce(&Id) -> Option<Key>) -> io::Result<(Id, Key, Sender, Receiver)> {
    let until = prepare(&s)?;
    let mut head = [0u8; MAGIC.len() + 16];
    read_by(&mut s, &mut head, until)?;
    if &head[..MAGIC.len()] != MAGIC {
        return Err(bad("not Job Desk"));
    }
    let id: Id = head[MAGIC.len()..].try_into().map_err(bad)?;
    let key = key_for(&id).ok_or_else(|| bad("unknown phone"))?;
    let mut h = handshake(&key, &head, false)?;
    let mut buf = [0u8; MAX_HELLO];
    // Fails here for anyone who doesn't hold the key.
    let first = read_hello(&mut s, until)?;
    h.read_message(&first, &mut buf).map_err(bad)?;
    let n = h.write_message(&[], &mut buf).map_err(bad)?;
    write_packet(&mut s, &buf[..n])?;
    let (tx, rx) = split(s, h)?;
    Ok((id, key, tx, rx))
}

/// When the handshake has to be over.
fn prepare(s: &TcpStream) -> io::Result<Instant> {
    s.set_nodelay(true)?;
    s.set_write_timeout(Some(Duration::from_secs(20)))?;
    Ok(Instant::now() + HELLO)
}

fn split(s: TcpStream, h: HandshakeState) -> io::Result<(Sender, Receiver)> {
    s.set_read_timeout(Some(QUIET))?;
    let keys = Arc::new(h.into_stateless_transport_mode().map_err(bad)?);
    let tx = Sender { keys: keys.clone(), out: Arc::new(Mutex::new((s.try_clone()?, 0))), raw: Arc::new(s.try_clone()?) };
    Ok((tx, Receiver { keys, s, nonce: 0, plain: Vec::new(), at: 0 }))
}

/// Sends messages. Any thread may hold a copy; each message goes out whole.
#[derive(Clone)]
pub struct Sender {
    keys: Arc<StatelessTransportState>,
    out: Arc<Mutex<(TcpStream, u64)>>,
    /// For closing the link while another thread is stuck sending.
    raw: Arc<TcpStream>,
}

impl Sender {
    pub fn send(&self, kind: u8, body: &[u8]) -> io::Result<()> {
        if body.len() >= MAX_MESSAGE {
            return Err(bad("That is too big to send."));
        }
        let mut plain = Vec::with_capacity(body.len() + 5);
        plain.extend_from_slice(&(body.len() as u32).to_be_bytes());
        plain.push(kind);
        plain.extend_from_slice(body);
        let mut out = self.out.lock().unwrap_or_else(|e| e.into_inner());
        let (s, nonce) = &mut *out;
        let mut buf = vec![0u8; CHUNK + 16];
        for part in plain.chunks(CHUNK) {
            let n = self.keys.write_message(*nonce, part, &mut buf).map_err(bad)?;
            *nonce += 1;
            if let Err(e) = write_packet(s, &buf[..n]) {
                // Half a packet may be out: nothing after it could be read, so end the link.
                let _ = s.shutdown(Shutdown::Both);
                return Err(e);
            }
        }
        Ok(())
    }

    pub fn text(&self, v: &serde_json::Value) -> io::Result<()> {
        self.send(TEXT, v.to_string().as_bytes())
    }

    pub fn close(&self) {
        let _ = self.raw.shutdown(Shutdown::Both);
    }
}

pub struct Receiver {
    keys: Arc<StatelessTransportState>,
    s: TcpStream,
    nonce: u64,
    plain: Vec<u8>,
    at: usize,
}

impl Receiver {
    fn take(&mut self, want: usize, into: &mut Vec<u8>) -> io::Result<()> {
        let mut left = want;
        while left > 0 {
            if self.at == self.plain.len() {
                let packet = read_packet(&mut self.s)?;
                let mut buf = vec![0u8; packet.len()];
                let n = self.keys.read_message(self.nonce, &packet, &mut buf).map_err(bad)?;
                self.nonce += 1;
                buf.truncate(n);
                self.plain = buf;
                self.at = 0;
                continue;
            }
            let n = left.min(self.plain.len() - self.at);
            into.extend_from_slice(&self.plain[self.at..self.at + n]);
            self.at += n;
            left -= n;
        }
        Ok(())
    }

    /// The next message: what kind it is, and its bytes.
    pub fn next(&mut self) -> io::Result<(u8, Vec<u8>)> {
        let mut head = Vec::with_capacity(5);
        self.take(5, &mut head)?;
        let len = u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize;
        if len >= MAX_MESSAGE {
            return Err(bad("message too big"));
        }
        // Grows as bytes really arrive, so a made-up length can't use up the memory.
        let mut body = Vec::with_capacity(len.min(1 << 20));
        self.take(len, &mut body)?;
        Ok((head[4], body))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn pair(phone: Key, computer: Option<Key>) -> (io::Result<(Sender, Receiver)>, io::Result<(Id, Key, Sender, Receiver)>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let to = l.local_addr().unwrap();
        let t = std::thread::spawn(move || connect(TcpStream::connect(to).unwrap(), &[7; 16], &phone));
        let got = accept(l.accept().unwrap().0, |_| computer);
        (t.join().unwrap(), got)
    }

    #[test]
    fn messages_of_every_size_arrive_whole_and_in_order() {
        let key = random();
        let (p, c) = pair(key, Some(key));
        let ((ptx, mut prx), (id, used, ctx, mut crx)) = (p.unwrap(), c.unwrap());
        assert_eq!((id, used), ([7; 16], key));
        let sizes = [0, 1, CHUNK - 5, CHUNK, CHUNK + 1, 300_000];
        let t = std::thread::spawn(move || sizes.iter().for_each(|&n| ptx.send(DATA, &vec![n as u8; n]).unwrap()));
        for n in sizes {
            assert_eq!(crx.next().unwrap(), (DATA, vec![n as u8; n]));
        }
        t.join().unwrap();
        ctx.text(&serde_json::json!({"hello": "नमस्ते"})).unwrap();
        assert_eq!(prx.next().unwrap(), (TEXT, r#"{"hello":"नमस्ते"}"#.as_bytes().to_vec()));
    }

    #[test]
    fn a_wrong_key_or_an_unknown_phone_is_turned_away() {
        let (p, c) = pair(random(), Some(random()));
        assert!(p.is_err() && c.is_err());
        let (p, c) = pair(random(), None);
        assert!(p.is_err() && c.is_err());
    }

    #[test]
    fn a_slow_or_talkative_stranger_is_cut_off() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let to = l.local_addr().unwrap();
        // One byte a second never trips a timeout for a single read.
        let slow = std::thread::spawn(move || {
            let mut s = TcpStream::connect(to).unwrap();
            for b in [MAGIC.as_slice(), &[0; 16]].concat() {
                if s.write_all(&[b]).is_err() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(900));
            }
        });
        let t = Instant::now();
        assert!(accept(l.accept().unwrap().0, |_| Some([1; 32])).is_err());
        assert!(t.elapsed() < HELLO + Duration::from_secs(2));
        drop(slow);

        // A handshake message far bigger than any real one is refused at its length.
        let mut big = TcpStream::connect(to).unwrap();
        big.write_all(&[MAGIC.as_slice(), &[0; 16], &[0xff, 0xff]].concat()).unwrap();
        let t = Instant::now();
        assert!(accept(l.accept().unwrap().0, |_| Some([1; 32])).is_err());
        assert!(t.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn a_changed_packet_is_refused() {
        // A relay in the middle that flips one bit after the handshake.
        let key: Key = random();
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let middle = TcpListener::bind("127.0.0.1:0").unwrap();
        let (to, via) = (l.local_addr().unwrap(), middle.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut a, _) = middle.accept().unwrap();
            let mut b = TcpStream::connect(to).unwrap();
            let mut head = [0u8; 21];
            a.read_exact(&mut head).unwrap();
            b.write_all(&head).unwrap();
            let p = read_packet(&mut a).unwrap();
            write_packet(&mut b, &p).unwrap();
            let p = read_packet(&mut b).unwrap();
            write_packet(&mut a, &p).unwrap();
            let mut p = read_packet(&mut a).unwrap();
            p[8] ^= 1;
            write_packet(&mut b, &p).unwrap();
            std::thread::sleep(Duration::from_millis(300));
        });
        let t = std::thread::spawn(move || {
            let (tx, _rx) = connect(TcpStream::connect(via).unwrap(), &[1; 16], &key).unwrap();
            tx.send(TEXT, b"status: Applied").unwrap();
            std::thread::sleep(Duration::from_millis(300));
        });
        let (_, _, _tx, mut rx) = accept(l.accept().unwrap().0, |_| Some(key)).unwrap();
        assert!(rx.next().is_err());
        t.join().unwrap();
    }
}
