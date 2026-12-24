#!/usr/bin/env node
// Pairs the real desktop app with the real APK and uses both, the way a person would:
// pair, read a report and a resume, change a status, go away from the computer, change
// more, come back, settle a clash, and unpair. Linux only, with a phone or emulator on adb.
//   node scripts/check-phone.mjs <job-desk program> <file.apk>
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [program, apk] = process.argv.slice(2);
const ADB = process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, "platform-tools", "adb") : "adb";
const ID = "io.github.akashsaladi.jobdesk";
const shots = path.resolve("screens");
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = async (name, f) => { const t = Date.now(); await f(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); };

/* ===== Someone's job search ===== */
const root = path.join(os.homedir(), "JobDesk");
const asha = path.join(root, "people", "asha");
const file = (rel, text) => { const f = path.join(asha, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
function pdf(line) {
  const body = `BT /F1 24 Tf 60 740 Td (${line}) Tj ET`;
  const parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const o = out.length; out += `${i + 1} 0 obj\n${p}\nendobj\n`; return o; });
  const x = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
}
const JOBS = [["1", "Acme", "Data Analyst"], ["2", "Globex", "Backend Engineer"], ["3", "Initech", "Support Engineer"]];
file("config/profile.yml", "candidate:\n  full_name: \"Asha Rao\"\n  email: \"asha@example.com\"\n");
file("cv.md", "# Asha Rao\n\n## Skills\n\n- Python, SQL\n");
file("data/applications.md", `# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n${JOBS.map(([n, c, r]) => `| ${n} | 2026-01-0${n} | ${c} | ${r} | 4.${n}/5 | Evaluated | ❌ | [${n}](reports/00${n}-${c.toLowerCase()}-2026-01-0${n}.md) | Phone test |`).join("\n")}\n`);
for (const [n, c, r] of JOBS) {
  file(`reports/00${n}-${c.toLowerCase()}-2026-01-0${n}.md`, `# Evaluation: ${c} - ${r}\n\n**Date:** 2026-01-0${n}\n**Archetype:** Analyst\n**Score:** 4.${n}/5\n**URL:** https://example.com/${c}\n\n---\n\n## Summary\n\nThe ${c} report reached this phone.\n`);
  const name = `Asha_Rao_${c}_${r.replace(/ /g, "_")}_Resume`;
  file(`output/latex/${name}.tex`, "\\documentclass{article}\\begin{document}Asha\\end{document}\n");
  file(`output/${name}.pdf`, pdf(`Resume for ${c}`));
}
const tracker = path.join(asha, "data", "applications.md");
const statusOf = (company) => fs.readFileSync(tracker, "utf8").split("\n").find((l) => l.includes(`| ${company} |`)).split("|")[6].trim();
async function until(what, f, ms = 60_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { const v = await f(); if (v) return v; last = v; } catch (e) { last = e; } await sleep(700); }
  throw new Error(`Never happened: ${what}. Last: ${last?.message ?? last}`);
}

/* ===== The computer, through WebDriver ===== */
const driver = spawn("WebKitWebDriver", ["--port=4455"], { stdio: "inherit", env: { ...process.env, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true" } });
let session = null;
async function wd(method, url, body) {
  const r = await fetch(`http://127.0.0.1:4455${url}`, { method, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (j.value?.error) throw new Error(`${j.value.error}: ${j.value.message}`);
  return j.value;
}
const js = (script, ...args) => wd("POST", `/session/${session}/execute/sync`, { script, args });
const native = (cmd, args = {}) => js("return window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1])", cmd, args);
const click = (text) => until(`"${text}" on the computer`, () => js("const b = [...document.querySelectorAll('button')].find((x) => (x.textContent.trim() === arguments[0] || x.getAttribute('aria-label') === arguments[0]) && !x.disabled); if (b) b.click(); return !!b", text));
const says = (text) => until(`"${text}" on the computer's screen`, () => js("return document.body.innerText.includes(arguments[0])", text));
const shot = async (name) => fs.writeFileSync(path.join(shots, `pair-${name}.png`), Buffer.from(await wd("GET", `/session/${session}/screenshot`), "base64"));
async function openDesk() {
  session = (await wd("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: path.resolve(program), args: [] } } } })).sessionId;
  await until("the desktop window", () => js("return document.readyState === 'complete' && !!window.__TAURI_INTERNALS__"));
}
const closeDesk = async () => { await wd("DELETE", `/session/${session}`).catch(() => {}); session = null; try { execFileSync("pkill", ["-x", "job-desk"]); } catch { /* already gone */ } };

/* ===== The phone, through its screen ===== */
const adb = (...a) => execFileSync(ADB, a, { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] });
/** What the app's page says, read through the phone's web inspector (open on test phones only). */
let page = null, top = null, asked = 0;
async function inspect() {
  const pid = adb("shell", `pidof ${ID}`).trim();
  const port = adb("forward", "tcp:0", `localabstract:webview_devtools_remote_${pid}`).trim();
  const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page");
  const ws = new WebSocket(t.webSocketDebuggerUrl.replace(/\/\/[^/]+/, `//127.0.0.1:${port}`));
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("The web inspector did not answer")); });
  const wait = new Map();
  ws.onmessage = (m) => { const r = JSON.parse(m.data); wait.get(r.id)?.(r); wait.delete(r.id); };
  ws.onclose = () => { if (page?.ws === ws) page = null; for (const f of wait.values()) f({ error: { message: "The app closed" } }); };
  page = { ws, send: (method, params) => new Promise((f) => { const id = ++asked; wait.set(id, f); ws.send(JSON.stringify({ id, method, params })); }) };
  top = null;
}
/** How far down the screen the page starts, below the status bar. */
function pageTop() {
  adb("shell", "uiautomator dump /sdcard/ui.xml");
  return Number(/class="android\.webkit\.WebView"[^>]*bounds="\[\d+,(\d+)\]/.exec(adb("shell", "cat /sdcard/ui.xml"))[1]);
}
async function phoneJs(expression) {
  if (!page) await inspect();
  const r = await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.error || r.result.exceptionDetails) throw new Error(r.error?.message ?? r.result.exceptionDetails.exception?.description);
  return r.result.result.value;
}
/** Everything with words on it, and whether a finger could touch it right now. */
const nodes = () => phoneJs(`[...document.querySelectorAll("body *")].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((e) => {
  const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
  return { text: (e.getAttribute("aria-label") || e.innerText || "").replace(/\\s+/g, " ").trim(), tag: e.localName, x: x * devicePixelRatio, y: y * devicePixelRatio, area: r.width * r.height, free: !!hit && (e.contains(hit) || hit.contains(e)) };
}).filter((n) => n.area > 0 && (n.text || n.tag === "textarea"))`);
let lastSeen = [];
const find = async (what, free) => {
  lastSeen = await nodes();
  return lastSeen.filter((n) => (what instanceof RegExp ? what.test(n.text) : n.tag === what) && (n.free || !free)).sort((a, b) => a.area - b.area)[0];
};
const see = (what, ms = 60_000) => until(`${what} on the phone`, () => find(what), ms);
/** A real touch, once the thing has stopped moving. */
const tap = async (what, ms) => {
  let was;
  const n = await until(`${what} within reach on the phone`, async () => { const n = await find(what, true), still = n && was && n.x === was.x && n.y === was.y; was = n; return still && n; }, ms);
  top ??= pageTop();
  adb("shell", `input tap ${Math.round(n.x)} ${Math.round(n.y + top)}`);
  await sleep(500);
};
const swipe = () => adb("shell", "input swipe 540 1700 540 900 250");
/** Tap something that may be further down the page. */
const reach = async (what) => { for (let i = 0; i < 12 && !(await find(what, true)); i++) { swipe(); await sleep(600); } return tap(what, 5000); };
const pic = (name) => fs.writeFileSync(path.join(shots, `phone-${name}.png`), execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 }));
/** A picture of the screen, on which nothing may stick out of the side. */
const look = async (name) => {
  pic(name);
  const wide = await phoneJs("[document.documentElement, ...document.querySelectorAll('.page.on, .main')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.localName}.${e.className} ${e.scrollWidth} > ${e.clientWidth}`).join()");
  assert.equal(wide, "", `${name} is wider than the phone`);
};
const back = async () => { adb("shell", "input keyevent 4"); await sleep(700); };
const tab = (name) => tap(new RegExp(`^(\\d+ ?)?${name}$`));
async function openJob(company) { await tab("Jobs"); await tap(new RegExp(`${company} ·`)); await see(new RegExp(`The ${company} report reached this phone`)); }
async function applied() { await reach(/^I already applied$/); await tap(/^Yes, I applied$/); }

try {
  await step("the computer opens someone's jobs", async () => {
    await openDesk();
    await js("localStorage.setItem('jd.root', JSON.stringify(arguments[0])); localStorage.setItem('jd.person', '\"asha\"'); location.reload()", root);
    await says("Globex");
    // The app under test has to be this version, not one that was lying around.
    assert.equal(await native("plugin:app|version"), JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8")).version);
  });
  const readCode = async (name) => {
    await click("Add a phone");
    await until("the QR code", () => js("return !!document.querySelector('svg.qr path')"));
    await sleep(1000);
    await shot(name);
    const code = execFileSync("zbarimg", ["--quiet", "--raw", path.join(shots, `pair-${name}.png`)], { encoding: "utf8" }).trim();
    assert.match(code, /^jobdesk:\/\/pair\?v=1&/);
    return code;
  };
  // The LaTeX editor adds its styles while it runs. When the packaged app refuses them, its
  // text can't be seen, and no test in an ordinary browser notices.
  await step("the computer accepts the editor's styles", async () => {
    const width = await js("const s = document.createElement('style'); s.textContent = '#style-check{width:7px}'; document.head.append(s); const d = document.createElement('div'); d.id = 'style-check'; document.body.append(d); const w = getComputedStyle(d).width; d.remove(); s.remove(); return w;");
    if (width !== "7px") throw new Error(`an added style was refused (${width})`);
  });
  await step("the computer shows a code a camera can read", async () => {
    await sleep(5000); // past the opening splash
    await click("Settings");
    await click("Use Job Desk on your phone");
    await readCode("code");
    // The same code, large, for the phone's camera to look at.
    const png = await js(`const qr = document.querySelector("svg.qr"), c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = c.height = 1024; g.fillStyle = "#fff"; g.fillRect(0, 0, 1024, 1024); g.fillStyle = "#000";
      g.scale(1024 / qr.viewBox.baseVal.width, 1024 / qr.viewBox.baseVal.width);
      g.fill(new Path2D(qr.querySelector("path").getAttribute("d"))); return c.toDataURL("image/png").split(",")[1];`);
    fs.writeFileSync("/tmp/code.png", Buffer.from(png, "base64"));
  });
  await step("the phone opens its camera and closes it again", async () => {
    adb("install", "-r", apk);
    adb("shell", `pm grant ${ID} android.permission.CAMERA`);
    adb("shell", `am start -W -n ${ID}/.MainActivity`);
    await see(/^Connect to your computer$/, 120_000);
    await sleep(6000);
    await look("1-pair");
    await tap(/^Scan the code$/);
    await see(/^Point the camera/);
    await sleep(1500);
    pic("2-camera");
    await tap(/^Cancel$/);
    await see(/^Connect to your computer$/);
  });
  await step("the phone scans the code and pairs", async () => {
    console.log(`    the code goes on the wall: ${adb("emu", "virtualscene-image", "wall", "/tmp/code.png").trim()}`);
    await tap(/^Scan the code$/);
    await sleep(500);
    pic("2-scan");
    await see(/^Good \w+, Asha$/, 90_000);
    await look("3-home");
    const s = await native("phones_status");
    assert.equal(s.phones.length, 1);
    assert.equal(s.phones[0].connected, true);
    await says("is connected");
    await shot("connected");
    await click("Done");
  });
  await step("the computer stops taking new phones", async () => {
    assert.equal((await native("phones_status")).pairing, false);
  });
  await step("the phone shows a report and the resume", async () => {
    await openJob("Acme");
    await look("4-job");
    await tap(/^Tailored resume$/);
    await see(/Resume for Acme/);
    await look("5-resume");
  });
  await step("the phone can ask GitHub for the newest version", async () => {
    // Until a release with the list of versions is published, GitHub answers 404.
    const said = await phoneJs("window.__TAURI_INTERNALS__.invoke('update_check').catch((e) => String(e))");
    assert.ok(/^\d+\.\d+\.\d+$/.test(said?.version ?? "") || /404/.test(said), JSON.stringify(said));
  });
  await step("a status changed on the phone reaches the computer", async () => {
    await applied();
    await until("Applied in the tracker", () => statusOf("Acme") === "Applied");
    await js("[...document.querySelectorAll('button.nav')].find((b) => b.textContent.startsWith('My jobs')).click()");
    await says("Applied");
    await shot("applied");
  });
  await step("a status changed on the computer reaches the phone", async () => {
    await native("engine_send", { person: "asha", root, line: JSON.stringify({ id: 900001, route: "status", method: "POST", body: { n: "1", status: "Interview", expectStatus: "Applied" }, query: {}, params: {} }) });
    await until("Interview in the tracker", () => statusOf("Acme") === "Interview");
    await tab("Jobs");
    await see(/Interview(?!s)/);
    await look("6-jobs");
  });
  await step("the phone keeps a copy", async () => {
    await tab("More");
    await look("7-more");
    await reach(/^Settings$/);
    await see(/3 jobs, with their reports and resumes, saved/, 120_000);
    await look("8-settings");
    adb("shell", "cmd uimode night yes");
    await sleep(1500);
    await look("8-settings-dark");
    await tab("Home");
    await sleep(1500);
    await look("8-home-dark");
    adb("shell", "cmd uimode night no");
  });
  await step("without the computer, a job never opened before still opens", async () => {
    await closeDesk();
    await see(/isn't reachable|Looking for/, 60_000);
    await openJob("Globex");
    await tap(/^Tailored resume$/);
    await see(/Resume for Globex/);
    await look("9-away");
  });
  await step("two statuses change without the computer", async () => {
    await applied();
    await see(/1 change waits/);
    await openJob("Initech");
    await applied();
    await see(/2 changes wait/);
    await look("10-waiting");
    assert.equal(statusOf("Globex"), "Evaluated");
    // Meanwhile the same job changes on the computer.
    fs.writeFileSync(tracker, fs.readFileSync(tracker, "utf8").replace(/(\| Initech \|.*?\| )Evaluated/, "$1Rejected"));
    assert.equal(statusOf("Initech"), "Rejected");
  });
  await step("they still wait after the phone app restarts", async () => {
    adb("shell", `am force-stop ${ID}`);
    page = null;
    adb("shell", `am start -W -n ${ID}/.MainActivity`);
    await see(/2 changes wait/, 90_000);
  });
  await step("back at the computer, one is saved and the other asks", async () => {
    await openDesk();
    await until("Globex saved", () => statusOf("Globex") === "Applied", 120_000);
    await see(/^One change needs your decision/, 90_000);
    assert.equal(statusOf("Initech"), "Rejected");
    await tap(/^Decide$/);
    await see(/changed in two places/);
    await look("11-clash");
    await tap(/^Use Applied$/);
    await until("Initech saved", () => statusOf("Initech") === "Applied");
  });
  await step("Back leaves a job, and forgetting the computer clears the phone", async () => {
    await openJob("Globex");
    await back();
    await see(/^Best fit$/);
    await tab("More");
    await reach(/^Settings$/);
    await reach(/^Forget$/);
    await see(/^Forget .+\?$/);
    await tap(/^Forget$/);
    await see(/^Connect to your computer$/, 90_000);
    assert.equal((await native("phones_status")).phones.length, 0);
  });
  await step("the phone pairs again with the code typed in", async () => {
    await click("Settings");
    const code = await readCode("code-2");
    await tap(/^Type the code instead$/);
    await tap("textarea");
    adb("shell", `input text '${code}'`);
    await until("the whole code in the box", async () => (await phoneJs("document.querySelector('textarea').value")) === code);
    adb("shell", "input keyevent 111");
    await reach(/^Connect$/);
    await see(/^Good \w+, Asha$/, 90_000);
    assert.equal((await native("phones_status")).phones.length, 1);
  });
  console.log("The phone and the computer work together.");
} catch (e) {
  console.error(`\nFAILED: ${e.stack}\n\nOn the phone: ${[...new Set(lastSeen.map((n) => n.text))].filter((x) => x.length < 90).join(" | ")}`);
  try { pic("failed"); } catch { /* no phone */ }
  try { await shot("failed"); console.error(`On the computer: ${await js("return document.body.innerText.slice(0, 1500)")}`); } catch { /* closed */ }
  process.exitCode = 1;
} finally {
  try { fs.writeFileSync(path.join(shots, "phone-log.txt"), adb("logcat", "-d")); } catch { /* no phone */ }
  page?.ws.close();
  await closeDesk();
  driver.kill();
}
