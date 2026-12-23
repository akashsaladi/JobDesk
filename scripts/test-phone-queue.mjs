#!/usr/bin/env node
// Status changes made on a phone while the computer is away, or while the answer gets
// lost. Runs src/phone.ts itself against a pretend computer that follows the same rules
// as career-ops' status route.
//   node scripts/test-phone-queue.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";

const OFFLINE = "Not connected to your computer.";
const stubs = {
  "@tauri-apps/api/core": "export const invoke = (...a) => globalThis.t.invoke(...a);",
  "@tauri-apps/api/event": "export const listen = async (n, f) => { globalThis.t.heard = f; return () => {}; };",
  "./engine": "export const callNow = (...a) => globalThis.t.call(...a); export const dropPending = () => {}; export const lib = async () => null; export const latexNow = async () => [];",
  "./kept": "export const kept = async () => undefined, keep = async () => true, dropKept = async () => {};",
  "./os": "export const isPhone = true, joinPath = (...p) => p.join('/');",
};
const { outputFiles } = await build({
  entryPoints: ["src/phone.ts"], bundle: true, write: false, format: "esm", platform: "neutral", external: ["react"],
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => (a.path in stubs ? { path: a.path, namespace: "stub" } : a.path === "react" ? { path: "react", namespace: "stub" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path] ?? "export const useSyncExternalStore = () => {};" }));
  } }],
});

/** A phone that has just started, and a computer with one job. */
let copy = 0;
Date.now = () => 1_000_000; // a clock that stands still, or was set back, must not matter
async function rig(file = null, computer = { status: "Evaluated", report: "[1](reports/1.md)" }) {
  const data = new Map(Object.entries({ "jd.data.asha": JSON.stringify({ applications: [{ n: "1", company: "Acme", role: "Analyst", status: "Evaluated", report: "[1](reports/1.md)" }] }) }));
  globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
  globalThis.document = { hidden: false, addEventListener() {} };
  globalThis.setInterval = () => 0;
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "" }, configurable: true });
  const t = globalThis.t = {
    on: true, posts: [], computer, plan: [], file,
    invoke: async (c, a) => {
      if (c === "phone_waiting") return t.file;
      if (c !== "phone_waiting_keep") return c === "phone_connect" ? t.on : { paired: true, connected: t.on, name: "PC", root: "/r", seen: 1 };
      await new Promise((r) => setTimeout(r, 2)); // writing takes a moment
      t.file = a.text;
    },
    call: async (_p, route, o = {}) => {
      // What goes wrong with this request: "away" before it is sent, "lost" after it is saved,
      // "busy" for a 504, or a function that runs while it is on its way.
      const how = route === "status" || t.planReads ? t.plan.shift() : undefined;
      if (!t.on || how === "away") throw new Error(OFFLINE);
      if (typeof how === "function") await how();
      if (route === "pipeline") {
        assert.equal(o.live, true, "the computer's list must never come from the phone's own copy");
        return { applications: t.computer ? [{ n: "1", company: "Acme", ...t.computer }] : [] };
      }
      t.posts.push(`${o.body.expectStatus}>${o.body.status}`);
      const no = (status) => { throw Object.assign(new Error("no"), { status }); };
      if (!t.computer) no(404);
      if (t.computer.status !== o.body.status) {
        if (o.body.expectStatus && o.body.expectStatus !== t.computer.status) no(409);
        if (o.body.expectReport && o.body.expectReport !== t.computer.report) no(409);
      }
      t.computer.status = o.body.status;
      if (how === "lost") throw new Error(OFFLINE);
      if (how === "busy") no(504);
      return { ok: true };
    },
  };
  const phone = await import(`data:text/javascript;base64,${Buffer.from(`${outputFiles[0].text}\n//${copy++}`).toString("base64")}`);
  phone.startPhone();
  for (let i = 0; i < 200 && !phone.phoneState().connected; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(phone.phoneState().connected, true);
  const away = () => { t.on = false; t.heard({ payload: { connected: false } }); };
  return {
    t, phone, data, away,
    back: async () => { t.on = true; await phone.connect(); },
    drop: () => { t.heard({ payload: { connected: false } }); },
    set: (status, from) => phone.setStatus("asha", { n: "1", status, expectStatus: from }),
    waiting: () => phone.phoneState().waiting,
  };
}
const tests = {
  "a change made away is sent once": async () => {
    const r = await rig(); r.away();
    await r.set("Applied", "Evaluated"); await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length, r.t.posts.length], ["Applied", 0, 1]);
  },
  "a change is in a file by the time it is called done, even a second one": async () => {
    const r = await rig(); r.away();
    await r.set("Applied", "Evaluated");
    assert.equal(JSON.parse(r.t.file)[0].to, "Applied");
    await r.set("Interview", "Applied");
    const again = await rig(r.t.file, r.t.computer);
    assert.deepEqual([again.t.computer.status, again.waiting().length], ["Interview", 0]);
  },
  "undone while away: nothing is sent": async () => {
    const r = await rig(); r.away();
    await r.set("Applied", "Evaluated"); await r.set("Evaluated", "Applied"); await r.back();
    assert.deepEqual([r.t.posts.length, r.waiting().length], [0, 0]);
  },
  "saved but the answer is lost, then changed and undone": async () => {
    const r = await rig();
    r.t.plan = ["lost"]; const first = r.set("Applied", "Evaluated"); r.away(); await first;
    await r.set("Interview", "Applied"); await r.set("Evaluated", "Interview"); await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Evaluated", 0]);
  },
  "never arrived, then changed again": async () => {
    const r = await rig();
    r.t.plan = ["away"]; const first = r.set("Applied", "Evaluated"); r.away(); await first;
    await r.set("Interview", "Applied"); await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Interview", 0]);
  },
  "undone while it is on its way": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.plan = [() => r.set("Evaluated", "Applied")]; await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Evaluated", 0]);
  },
  "changed again while it is on its way": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.plan = [() => r.set("Interview", "Applied")]; await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Interview", 0]);
  },
  "the app is closed after sending, then changed again": async () => {
    let r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.plan = ["lost"]; await r.back();
    const { file, computer } = r.t;
    assert.equal(computer.status, "Applied");
    r = await rig(JSON.stringify([{ ...JSON.parse(file)[0], to: "Interview" }]), computer);
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Interview", 0]);
  },
  "a busy computer saved it anyway, then changed again": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.plan = ["busy"]; await r.back();
    assert.equal(r.waiting().length, 1);
    await r.set("Interview", "Applied"); await new Promise((x) => setTimeout(x, 20));
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Interview", 0]);
  },
  "changed in both places: the person decides, either way": async () => {
    for (const mine of [true, false]) {
      const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
      r.t.computer.status = "Rejected"; await r.back();
      assert.deepEqual([r.waiting()[0].clash, r.t.computer.status], [{ now: "Rejected" }, "Rejected"]);
      await r.phone.settle(r.waiting()[0], mine);
      assert.deepEqual([r.t.computer.status, r.waiting().length], [mine ? "Applied" : "Rejected", 0]);
    }
  },
  "deciding on the job's own page settles it too": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.computer.status = "Rejected"; await r.back();
    await r.set("Interview", "Rejected");
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Interview", 0]);
  },
  "taken back on the phone while the computer moved on: no question": async () => {
    const r = await rig();
    r.t.plan = ["lost"]; const first = r.set("Applied", "Evaluated"); r.away(); await first;
    await r.set("Evaluated", "Applied"); r.t.computer.status = "Rejected"; await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Rejected", 0]);
  },
  "only the report was made again: no question": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.computer.report = "[9](reports/9.md)"; await r.back();
    assert.deepEqual([r.t.computer.status, r.waiting().length], ["Applied", 0]);
  },
  "the job is gone from the computer: the person is told": async () => {
    const r = await rig(); r.away(); await r.set("Applied", "Evaluated");
    r.t.computer = null; await r.back();
    assert.deepEqual(r.waiting()[0].clash, { now: null });
  },
  "the link drops again before the check: it still waits": async () => {
    const r = await rig();
    r.t.plan = ["lost"]; const first = r.set("Applied", "Evaluated"); r.away(); await first;
    await r.set("Evaluated", "Applied");
    r.t.planReads = true; r.t.plan = ["away"]; await r.back();
    assert.deepEqual([r.waiting().length, r.t.computer.status], [1, "Applied"]);
    r.t.planReads = false; r.drop(); await r.back();
    assert.deepEqual([r.waiting().length, r.t.computer.status], [0, "Evaluated"]);
  },
};
let bad = 0;
for (const [name, f] of Object.entries(tests)) {
  try { await f(); console.log(`ok  ${name}`); } catch (e) { bad++; console.log(`FAILED  ${name}\n${e.message}`); }
}
process.exit(bad ? 1 : 0);
