// Opens the built app in Edge (or Chrome) and clicks through it. The screens and the engine
// are the real ones; only the native window around them is a stand-in. The page can't
// reach the internet, and the person is made up.
//
//   node tests/screens.mjs [--show]
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { CV, HAVELOC, app, code, day, newHome, startEngine, tracker } from "./helper.mjs";

const ORIGIN = "http://tauri.localhost";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ttf": "font/ttf", ".json": "application/json", ".wasm": "application/wasm" };
const jobs = {
  open: { link: `${HAVELOC}/jobs/details?jid=1`, company: "Openco", role: "Campus Analyst", location: "Pune", applyBy: day(20) },
  closed: { link: `${HAVELOC}/jobs/details?jid=2`, company: "Closedco", role: "Campus Engineer", location: "Pune", applyBy: day(-4) },
};
const web = "https://jobs.example.com/data-analyst";
const moved = `${HAVELOC}/jobs/details?jid=3`;

// The build is kept and used again until something that goes into it changes.
const kept = path.join(app, "node_modules", ".cache", "job-desk-screens");
const dist = path.join(kept, "dist");
async function buildApp() {
  const hash = createHash("sha256");
  const add = (p) => {
    const abs = path.join(app, p);
    if (!fs.existsSync(abs)) return;
    if (fs.statSync(abs).isDirectory()) { for (const f of fs.readdirSync(abs).sort()) add(path.join(p, f)); return; }
    hash.update(`${p}\0`).update(fs.readFileSync(abs)).update("\0");
  };
  ["src", "public", "design/brand-kit", "index.html", "vite.config.ts", "package.json", "package-lock.json"].forEach(add);
  const key = hash.digest("hex"), mark = path.join(kept, "key");
  if (fs.existsSync(mark) && fs.readFileSync(mark, "utf8") === key) return;
  fs.rmSync(mark, { force: true });
  const { build } = await import("vite");
  await build({ root: app, logLevel: "error", build: { outDir: dist, emptyOutDir: true, reportCompressedSize: false } });
  fs.writeFileSync(mark, key);
}

const { home, person, remove } = newHome();
let page;
// What the screens asked the engine, to show what was slow or never answered when a step fails.
const asked = new Map();
const engine = startEngine(person, (line) => {
  try { const m = JSON.parse(line), a = asked.get(m.id); if (a && !m.event) a.ms = Date.now() - a.at; } catch { /* not a reply */ }
  page?.evaluate((l) => window.__fromEngine?.(l), line).catch(() => {});
});
let browser;
const problems = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`ok      ${name} (${Date.now() - t} ms)`); }
  catch (e) { problems.push(`${name}\n${e.message}`); console.log(`FAILED  ${name}`); }
};

async function open() {
  const { chromium } = createRequire(path.join(code, "package.json"))("playwright-core");
  const opts = { headless: !process.argv.includes("--show") };
  try { return await chromium.launch({ ...opts, channel: "msedge" }); }
  catch { return chromium.launch({ ...opts, channel: "chrome" }); }
}

try {
  const setUp = async () => {
    await engine.action({ action: "new-person", name: "Asha Rao", email: "asha@example.com", city: "Pune", country: "India", roles: "Data Analyst", salary: "", currency: "INR", timezone: "Asia/Kolkata", cv: CV });
    fs.writeFileSync(path.join(person, "data", "applications.md"), tracker([{ company: "Movedco", role: "Campus Tester", notes: moved }]));
    await engine.action({ action: "haveloc", step: "save", base: HAVELOC, jobs: Object.values(jobs) });
    fs.appendFileSync(path.join(person, "data", "pipeline.md"), `\n- [ ] ${web} | Webco | Data Analyst | Pune\n`);
  };
  [browser] = await Promise.all([open(), setUp(), buildApp()]);

  page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  // One engine answers everything in turn, so a busy computer can keep a screen waiting a while.
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== ORIGIN) return r.abort();
    const f = path.join(dist, u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname));
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] ?? "application/octet-stream" }) : r.fulfill({ status: 404 });
  });
  // Lines go to the same engine the setup used, so keep its ids apart from the page's.
  await page.exposeFunction("__toEngine", (line) => {
    const { id, ...m } = JSON.parse(line);
    asked.set(id + 100_000, { at: Date.now(), what: JSON.stringify(m).slice(0, 110) });
    engine.send(JSON.stringify({ ...m, id: id + 100_000 }));
  });
  await page.addInitScript(({ root }) => {
    localStorage.setItem("jd.root", JSON.stringify(root));
    localStorage.setItem("jd.person", JSON.stringify("asha"));
    const callbacks = new Map();
    let next = 1, engineEvent = 0;
    window.__calls = [];
    window.__fromEngine = (line) => {
      const m = JSON.parse(line);
      if (typeof m.id !== "number" || m.id < 100_000) return;
      callbacks.get(engineEvent)?.({ event: "engine", id: 1, payload: { person: "asha", gen: 1, line: JSON.stringify({ ...m, id: m.id - 100_000 }) } });
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
      transformCallback: (f) => { callbacks.set(next, f); return next++; },
      unregisterCallback: (id) => callbacks.delete(id),
      convertFileSrc: (p) => `http://asset.localhost/${encodeURIComponent(p)}`,
      async invoke(cmd, args) {
        if (cmd === "engine_send") { await window.__toEngine(args.line); return 1; }
        window.__calls.push({ cmd, args });
        if (cmd === "plugin:event|listen") { if (args.event === "engine") engineEvent = args.handler; return 1; }
        if (cmd === "list_people") return [{ id: "asha", name: "Asha Rao", ready: true }];
        if (cmd === "check_root") return true;
        if (cmd === "find_tools") return { node: "node", pdflatex: null, claude: null };
        if (cmd === "plugin:app|version") return "0.0.0";
        if (cmd === "haveloc_open") return { base: "https://placements.haveloc.com", existed: false };
        return null;
      },
    };
  }, { root: home });

  const side = (label) => page.locator("nav.side").getByRole("button", { name: label }).click();
  const calls = (cmd) => page.evaluate((c) => window.__calls.filter((x) => x.cmd === c).map((x) => x.args), cmd);
  const lastUrl = async (cmd) => (await calls(cmd)).at(-1)?.url;
  const row = (company) => page.locator(".list .item", { hasText: company });

  await page.goto(ORIGIN);
  await step("the app starts and shows Home", async () => {
    await page.locator("#startup-splash").waitFor({ state: "detached" });
    await page.locator("nav.side").waitFor();
  });

  for (const label of ["Find jobs", "My jobs", "Follow-ups", "Interview prep", "Resume shelf", "Insights", "My profile", "More tools", "Settings", "Home"]) {
    await step(`${label} opens`, async () => {
      errors.length = 0;
      await side(label);
      await page.locator("nav.side .nav.on", { hasText: label }).waitFor();
      await page.locator("main h1").first().waitFor();
      await page.waitForTimeout(300);
      assert.deepEqual(errors, []);
    });
  }

  await step("Find jobs: open and closed Haveloc jobs open in the Haveloc window", async () => {
    await side("Find jobs");
    for (const j of [jobs.open, jobs.closed]) {
      await row(j.company).getByRole("button", { name: j.role }).click();
      assert.equal(await lastUrl("haveloc_open"), j.link);
    }
  });
  await step("Find jobs: other jobs open in the browser", async () => {
    const before = (await calls("haveloc_open")).length;
    await row("Webco").getByRole("button", { name: "Data Analyst" }).click();
    assert.equal(await lastUrl("plugin:opener|open_url"), web);
    assert.equal((await calls("haveloc_open")).length, before);
  });
  await step("Find jobs: a closed job is marked, sits last, and can still be checked", async () => {
    const last = page.locator(".list .item").last();
    assert.match(await last.innerText(), /Closedco[\s\S]*Closed/);
    assert.ok(await last.getByRole("button", { name: "Check fit" }).isEnabled());
  });
  await step("Find jobs: the Haveloc and Other filters", async () => {
    await page.getByRole("radio", { name: "Other" }).click();
    assert.equal(await page.locator(".list .item").count(), 1);
    await page.getByRole("radio", { name: "Haveloc" }).click();
    assert.equal(await page.locator(".list .item").count(), 2);
    await page.getByRole("radio", { name: "All", exact: true }).click();
  });
  await step("Find jobs: a closed Haveloc job moves to My jobs and opens there", async () => {
    await row("Closedco").getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Move to My jobs" }).click();
    await row("Closedco").waitFor({ state: "detached" });
    await side("My jobs");
    await page.locator("main").getByText("Closedco").first().click();
    await page.locator("main h1", { hasText: jobs.closed.role }).waitFor();
  });
  assert.ok(browser.isConnected());
} catch (e) {
  problems.push(e.stack);
} finally {
  if (problems.length && page) {
    for (const a of asked.values()) if (!(a.ms < 5000)) console.log(`${a.ms ? `took ${a.ms} ms` : "no answer"}: ${a.what}`);
    const shot = path.join(os.tmpdir(), "job-desk-screens-failed.png");
    await page.screenshot({ path: shot }).then(() => console.log(`Screenshot: ${shot}`), () => {});
  }
  // Edge can take half a minute to close; what is left of it ends with this script.
  const close = browser?.close().catch(() => {});
  await Promise.all([engine.stop(), Promise.race([close, new Promise((r) => setTimeout(r, 3000))])]);
  remove();
}
for (const p of problems) console.error(`\nFAILED: ${p}`);
process.exit(problems.length ? 1 : 0);
