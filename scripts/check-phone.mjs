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
  file(`output/latex/${name}.pdf`, pdf(`Resume for ${c}`));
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
const plain = (s) => s.replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(c)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
function nodes() {
  adb("shell", "uiautomator dump /sdcard/ui.xml");
  return [...adb("shell", "cat /sdcard/ui.xml").matchAll(/<node [^>]*>/g)].map(([n]) => {
    const g = (k) => plain(new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "");
    const [x1, y1, x2, y2] = g("bounds").match(/\d+/g).map(Number);
    return { text: g("text") || g("content-desc"), cls: g("class"), x: (x1 + x2) / 2, y: (y1 + y2) / 2, area: (x2 - x1) * (y2 - y1) };
  }).filter((n) => n.area > 0);
}
let lastSeen = [];
const see = (re, ms = 60_000) => until(`${re} on the phone`, () => { lastSeen = nodes(); return lastSeen.filter((n) => (re instanceof RegExp ? re.test(n.text) : n.cls === re)).sort((a, b) => a.area - b.area)[0]; }, ms);
const tap = async (re, ms) => { const n = await see(re, ms); adb("shell", `input tap ${Math.round(n.x)} ${Math.round(n.y)}`); await sleep(500); };
const swipe = () => adb("shell", "input swipe 540 1700 540 900 250");
/** Tap something that may be further down the page. */
const reach = async (re) => { for (let i = 0; i < 8; i++) { if (nodes().some((n) => re.test(n.text))) return tap(re); swipe(); await sleep(400); } return tap(re, 5000); };
const pic = (name) => fs.writeFileSync(path.join(shots, `phone-${name}.png`), execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 }));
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
  let code;
  await step("the computer shows a code a camera can read", async () => {
    await click("Settings");
    await click("Use Job Desk on your phone");
    await click("Add a phone");
    await until("the QR code", () => js("return !!document.querySelector('svg.qr path')"));
    await sleep(6000); // past the opening splash
    await shot("code");
    code = execFileSync("zbarimg", ["--quiet", "--raw", path.join(shots, "pair-code.png")], { encoding: "utf8" }).trim();
    assert.match(code, /^jobdesk:\/\/pair\?v=1&/);
  });
  await step("the phone opens its camera and closes it again", async () => {
    adb("install", "-r", apk);
    adb("shell", `pm grant ${ID} android.permission.CAMERA`);
    adb("shell", `am start -W -n ${ID}/.MainActivity`);
    await see(/^Connect to your computer$/, 120_000);
    await sleep(6000);
    pic("1-pair");
    await tap(/^Scan the code$/);
    await see(/^Point the camera/);
    await sleep(1500);
    pic("2-camera");
    await tap(/^Cancel$/);
    await see(/^Connect to your computer$/);
  });
  await step("the phone pairs", async () => {
    await tap(/^Type the code instead$/);
    await tap("android.widget.EditText");
    adb("shell", `input text '${code}'`);
    adb("shell", "input keyevent 111");
    await reach(/^Connect$/);
    await see(/^Good \w+, Asha$/, 90_000);
    pic("3-home");
    const s = await native("phones_status");
    assert.equal(s.phones.length, 1);
    assert.equal(s.phones[0].connected, true);
    await says("is connected");
    await shot("connected");
    await click("Done");
  });
  await step("a used code is refused", async () => {
    assert.equal((await native("phones_status")).pairing, false);
  });
  await step("the phone shows a report and the resume", async () => {
    await openJob("Acme");
    pic("4-job");
    await tap(/^Tailored resume$/);
    await see(/Resume for Acme/);
    pic("5-resume");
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
    pic("6-jobs");
  });
  await step("the phone keeps a copy", async () => {
    await tab("More");
    pic("7-more");
    await reach(/^Settings$/);
    await see(/3 jobs, with their reports and resumes, saved/, 120_000);
    pic("8-settings");
  });
  await step("without the computer, a job never opened before still opens", async () => {
    await closeDesk();
    await see(/isn't reachable|Looking for/, 60_000);
    await openJob("Globex");
    await tap(/^Tailored resume$/);
    await see(/Resume for Globex/);
    pic("9-away");
  });
  await step("two statuses change without the computer", async () => {
    await applied();
    await see(/1 change waits/);
    await openJob("Initech");
    await applied();
    await see(/2 changes wait/);
    pic("10-waiting");
    assert.equal(statusOf("Globex"), "Evaluated");
    // Meanwhile the same job changes on the computer.
    fs.writeFileSync(tracker, fs.readFileSync(tracker, "utf8").replace(/(\| Initech \|.*?\| )Evaluated/, "$1Rejected"));
    assert.equal(statusOf("Initech"), "Rejected");
  });
  await step("they still wait after the phone app restarts", async () => {
    adb("shell", `am force-stop ${ID}`);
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
    pic("11-clash");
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
  console.log("The phone and the computer work together.");
} catch (e) {
  console.error(`\nFAILED: ${e.stack}\n\nOn the phone: ${lastSeen.map((n) => n.text).filter(Boolean).join(" | ")}`);
  try { pic("failed"); } catch { /* no phone */ }
  try { await shot("failed"); console.error(`On the computer: ${await js("return document.body.innerText.slice(0, 1500)")}`); } catch { /* closed */ }
  process.exitCode = 1;
} finally {
  try { fs.writeFileSync(path.join(shots, "phone-log.txt"), adb("logcat", "-d")); } catch { /* no phone */ }
  await closeDesk();
  driver.kill();
}
