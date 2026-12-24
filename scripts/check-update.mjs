#!/usr/bin/env node
// A real update, before anyone gets it. The packaged app finds a newer version on a server
// on this computer, downloads it, checks its signature, replaces itself and opens again.
//   node scripts/check-update.mjs <windows|macos|linux>-<x64|arm64>
// Run it after check-packages.sh. The "newer" version is the same package signed as 99.0.0,
// and that signature never leaves this computer.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { hasKey, sign } from "./signing.mjs";

if (!hasKey()) { console.log("Skipped: signing needs the key, which pull requests from other people don't get."); process.exit(0); }
const [system, arch] = process.argv[2].split("-");
const version = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8")).version;
// macOS reaches its temporary folder through a link, and an app opened through one refuses to update.
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "job desk update-")));
const cpu = arch === "arm64" ? "aarch64" : "x86_64";
const out = (end) => path.resolve("out", `JobDesk_${version}_${end}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });

/** Each kind of package: how to make the installed copy look old, and whether it still does. */
const KINDS = {
  windows: () => {
    const dir = path.join(process.env.LOCALAPPDATA, "Job Desk"), file = path.join(dir, "engine", "history.mjs"), good = sha(file);
    return [{
      key: `windows-${cpu}-nsis`, pack: out(`windows_${arch}-setup.exe`), app: path.join(dir, "job-desk.exe"),
      age: () => fs.appendFileSync(file, "\n// old\n"), isNew: () => sha(file) === good,
      // An engine that takes a moment to close keeps node.exe in use, and the update has to wait for it.
      meanwhile: () => spawn(path.join(dir, "node", "node.exe"), ["-e", "setTimeout(() => {}, 4000)"], { stdio: "ignore" }),
    }];
  },
  macos: () => {
    const pack = out(`macos_${arch === "arm64" ? "apple-silicon" : "intel"}.app.tar.gz`);
    run("tar", "-xzf", pack, "-C", work);
    const app = path.join(work, "Job Desk.app"), mark = path.join(app, "Contents/Resources/old.txt");
    return [{
      key: `darwin-${cpu}-app`, pack, app: path.join(app, "Contents/MacOS/job-desk"),
      age: () => fs.writeFileSync(mark, "old"), isNew: () => !fs.existsSync(mark) && fs.existsSync(path.join(app, "Contents/MacOS/job-desk")),
      after: () => run("codesign", "--verify", "--deep", "--strict", app),
    }];
  },
  linux: () => {
    const image = path.join(work, "JobDesk.AppImage"), pack = out(`linux_${arch}.AppImage`), good = sha(pack);
    fs.copyFileSync(pack, image);
    fs.chmodSync(image, 0o755);
    const file = "/usr/lib/Job Desk/engine/history.mjs", was = sha(file);
    // An .rpm can't be installed on Ubuntu, so that one is not tried here.
    return [
      { key: `linux-${cpu}-appimage`, pack, app: image, age: () => fs.appendFileSync(image, "old"), isNew: () => sha(image) === good },
      { key: `linux-${cpu}-deb`, pack: out(`linux_${arch}.deb`), app: "/usr/bin/job-desk", age: () => run("sudo", "sh", "-c", `echo '// old' >> '${file}'`), isNew: () => sha(file) === was },
    ];
  },
};

/** The app's processes. An AppImage starts under another name, so Linux goes by the program itself. */
const running = () => (system === "windows" ? spawnSync("tasklist", ["/FI", "IMAGENAME eq job-desk.exe", "/FO", "CSV", "/NH"], { encoding: "utf8" }).stdout.split("\n").map((l) => l.split('","')[1])
  : system === "macos" ? spawnSync("pgrep", ["-x", "job-desk"], { encoding: "utf8" }).stdout.split("\n")
  : fs.readdirSync("/proc").filter((p) => { try { return /^\d+$/.test(p) && /\/job-desk( \(deleted\))?$/.test(fs.readlinkSync(`/proc/${p}/exe`)); } catch { return false; } })).filter(Boolean).map(Number);
/** Ends the app by force. On Windows the browser inside it needs a moment to notice, and an app
 *  opened before that can't draw its window. This is only for between tests: a real update,
 *  which closes the app and opens it again by itself, gets no such wait. */
const stop = async () => {
  for (const pid of running()) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ }
  await sleep(1500);
  const browser = () => /msedgewebview2/i.test(spawnSync("tasklist", ["/FI", "IMAGENAME eq msedgewebview2.exe", "/NH"], { encoding: "utf8" }).stdout);
  for (let i = 0; system === "windows" && i < 90 && browser(); i++) await sleep(1000);
};
/** Windows that belong to an installer. An update must not show any. */
const installers = () => (system !== "windows" ? [] : spawnSync("tasklist", ["/V", "/FO", "CSV", "/NH"], { encoding: "utf8" }).stdout.split("\n").map((l) => l.trim().replace(/^"|"$/g, "").split('","')).filter((c) => /setup|installer/i.test(`${c[0]} ${c.at(-1)}`) && c.at(-1) && !/^(N\/A|OleMainThreadWndName)$/i.test(c.at(-1))).map((c) => `${c[0]}: ${c.at(-1)}`));
const browsers = () => (system !== "windows" ? "" : spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | ForEach-Object { \"$($_.ProcessId) from $($_.ParentProcessId), $($_.CreationDate): $($_.CommandLine.Substring(0, [Math]::Min(300, $_.CommandLine.Length)))\" }"], { encoding: "utf8" }).stdout);

async function update(kind, { broken }) {
  const bytes = Buffer.from(fs.readFileSync(kind.pack));
  const copy = path.join(work, "package");
  fs.writeFileSync(copy, bytes);
  const signature = sign(copy, "99.0.0");
  // One wrong byte in the middle: what a damaged or swapped download looks like.
  if (broken) bytes[bytes.length >> 1] ^= 1;
  let served = 0;
  const server = http.createServer((q, r) => {
    if (q.url === "/package") { served++; kind.meanwhile?.(); r.setHeader("Content-Length", bytes.length); return r.end(bytes); }
    // Once it was handed out, there is nothing newer any more.
    r.setHeader("Content-Type", "application/json");
    r.end(JSON.stringify({ version: served ? "0.0.1" : "99.0.0", notes: "Test", platforms: { [kind.key]: { url: `http://127.0.0.1:${server.address().port}/package`, signature } } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  kind.age();
  if (kind.isNew()) throw new Error("The installed copy could not be made to look old.");
  let said = "";
  const app = spawn(kind.app, [], { env: { ...process.env, JOBDESK_UPDATE_URL: `http://127.0.0.1:${server.address().port}/latest.json`, JOBDESK_UPDATE_NOW: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (d) => { said += d; });
  const first = new Set();
  const until = async (what, f, s = 150) => {
    for (const end = Date.now() + s * 1000; Date.now() < end; await sleep(500)) if (f()) return;
    throw new Error(`${kind.key}: never happened: ${what}. Packages handed out: ${served}. Running: ${running()}.\n${said.slice(-2000)}\n${browsers()}`);
  };
  try {
    await until("the app to open", () => { running().forEach((p) => first.add(p)); return first.size; });
    await until("the download", () => { if (!served) running().forEach((p) => first.add(p)); return served; });
    if (broken) {
      await until("a refusal", () => /update: Err\(/.test(said));
      if (kind.isNew()) throw new Error(`${kind.key}: a damaged package was installed!`);
      if (!running().length) throw new Error(`${kind.key}: the app closed after refusing a damaged package.`);
      console.log(`ok    ${kind.key}: refused a damaged package. ${said.match(/update: .*/)[0]}`);
      return;
    }
    const windows = new Set();
    let gone = 0;
    const look = () => { installers().forEach((w) => windows.add(w)); if (!gone && ![...first].some((p) => running().includes(p))) gone = Date.now(); };
    await until("the new version in place", () => { look(); try { return kind.isNew(); } catch { return false; } });
    await until("the app to open again", () => { look(); return running().some((p) => !first.has(p)); });
    if (gone) console.log(`      closed for about ${Math.round((Date.now() - gone) / 1000)} s`);
    if (windows.size) throw new Error(`${kind.key}: the update showed a window: ${[...windows].join(", ")}`);
    if (system === "windows" && fs.existsSync(path.join(path.dirname(kind.app), "updating"))) throw new Error("The installer left its mark behind, so Job Desk would not open.");
    await sleep(8000);
    if (!running().some((p) => !first.has(p))) throw new Error(`${kind.key}: the new version closed by itself.\n${said.slice(-2000)}`);
    kind.after?.();
    console.log(`ok    ${kind.key}: updated itself and opened again`);
  } finally {
    await stop();
    server.close();
  }
}

try {
  await stop(); // what check-packages.sh left
  for (const kind of KINDS[system]()) {
    await update(kind, { broken: true });
    await update(kind, { broken: false });
  }
} finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
process.exit(0);
