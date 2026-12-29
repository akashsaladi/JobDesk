#!/usr/bin/env node
// Checks the employer directory (engine/find.mjs, engine/employer-picks.json): what it offers,
// what it leaves out, and what following an employer writes. The person is made up, and
// nothing goes to the internet. Run: node scripts/test-directory.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const code = process.env.CAREER_OPS_CODE_ROOT ??= path.join(repo, "career-ops");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "job desk directory-"));
process.env.CAREER_OPS_ROOT = temp;
process.env.CAREER_OPS_PORTALS = path.join(temp, "portals.yml");
globalThis.fetch = () => { throw new Error("this test must not use the internet"); };

const PORTALS = `# The list of a made-up person.
tracked_companies:
  - name: Acme
    careers_url: https://jobs.lever.co/acme-example
    enabled: false   # not now
    notes: keep this
  - name: Hand Made
    careers_url: https://careers.example.com/openings
    enabled: true
  - name: Named Scanner
    careers_url: https://careers.example.org
    provider: phenom
    enabled: true
  - name: Wrong Scanner
    careers_url: https://careers.example.net
    provider: no-such-scanner

job_boards: []
`;
const portals = process.env.CAREER_OPS_PORTALS;
const reset = () => fs.writeFileSync(portals, PORTALS);
const text = () => fs.readFileSync(portals, "utf8");
const yaml = createRequire(path.join(code, "package.json"))("js-yaml");
const saved = () => yaml.load(text()).tracked_companies;

// Each copy of the module keeps its own directory, so the made-up one doesn't mix with the real one.
const fresh = (n) => import(`${pathToFileURL(path.join(repo, "engine", "find.mjs")).href}?${n}`);
const find = await fresh("real");
const ask = (a) => find.act(a);
const directory = (query = "", x = {}) => ask({ action: "find-directory", query, companies: [], offset: 0, ...x });

const rows = [];
const boards = path.join(code, "employers", "boards");
const file = JSON.parse(fs.readFileSync(path.join(repo, "engine", "employer-picks.json"), "utf8"));
const wanted = new Set(file.picks.map((p) => p.url));

const cases = {
  "the list says at once what is followed, and which ones can be scanned when asked": async () => {
    reset();
    const quick = await ask({ action: "find-list" });
    assert.deepEqual(quick.companies.map((c) => [c.on, c.scannable]), [[false, undefined], [true, undefined], [true, undefined], [true, undefined]]);
    const checked = await ask({ action: "find-list", check: true });
    assert.deepEqual(checked.companies.map((c) => c.scannable), [true, false, true, false]);
    assert.deepEqual((await ask({ action: "find-list" })).companies.map((c) => c.scannable), [true, false, true, false], "known from then on");
    assert.equal(text(), PORTALS);
  },
  "the real directory opens, with the time it took": async () => {
    const start = performance.now();
    const first = await directory();
    console.log(`      first read: ${Math.round(performance.now() - start)} ms, ${first.employers} employers, ${first.total} boards`);
    assert.ok(first.total > 50_000 && first.employers <= first.total && first.hits.length === 30);
  },
  "a new engine takes the kept list, and a damaged one is made again": async () => {
    // Set only now: Node must not put its own cache there.
    process.env.NODE_COMPILE_CACHE = path.join(temp, "app", "node-cache");
    const again = async (n) => { const m = await import(`../engine/find.mjs?again=${n}`); const t = performance.now(); const r = await m.act({ action: "find-directory", query: "", companies: [], offset: 0 }, () => {}, new AbortController().signal); return { r, ms: Math.round(performance.now() - t) }; };
    const made = await again(1), kept = path.join(temp, "app", "employers.json");
    assert.ok(fs.existsSync(kept));
    const quick = await again(2);
    console.log(`      made: ${made.ms} ms, from the kept list: ${quick.ms} ms`);
    assert.deepEqual(quick.r, made.r);
    fs.writeFileSync(kept, "{ half");
    assert.deepEqual((await again(3)).r, made.r);
    delete process.env.NODE_COMPILE_CACHE;
  },
  "every place to start is a live row of the directory, copied exactly": async () => {
    for (const platform of fs.readdirSync(boards)) for (const f of fs.readdirSync(path.join(boards, platform)).filter((n) => n.endsWith(".ndjson")))
      for (const line of fs.readFileSync(path.join(boards, platform, f), "utf8").split("\n")) if (line.trim()) rows.push(JSON.parse(line));
    const byUrl = new Map(rows.filter((r) => wanted.has(r.careers_url)).map((r) => [r.careers_url, r]));
    assert.match(file.about, /career-ops.*2026-12-27/);
    assert.equal(wanted.size, file.picks.length, "a link is there twice");
    const groups = {};
    for (const p of file.picks) {
      assert.deepEqual(Object.keys(p), ["name", "url", "ats", "group"]);
      const r = byUrl.get(p.url);
      assert.ok(r && !r.retired && r.name === p.name && r.ats === p.ats, `${p.name} is not a row of the directory`);
      assert.ok(!find.LEFT_OUT.includes(p.ats), p.name);
      groups[p.group] = (groups[p.group] ?? 0) + 1;
    }
    assert.ok(Object.values(groups).every((n) => n >= 5 && n <= 12), JSON.stringify(groups));
    // All of them reach the screen, on the first page only.
    const shown = (await directory()).picks;
    assert.deepEqual(Object.fromEntries(shown.map((g) => [g.group, g.hits.length])), groups);
    assert.deepEqual((await directory("", { offset: 30 })).picks, []);
    assert.deepEqual((await directory("cisco")).picks, []);
  },
  "retired boards and the platforms career-ops leaves out are not offered": async () => {
    const { EXCLUDED_ATS } = await import(pathToFileURL(path.join(code, "employers-pick.mjs")).href);
    assert.deepEqual([...find.LEFT_OUT].sort(), Object.keys(EXCLUDED_ATS).sort());
    assert.equal((await directory("rippling")).hits.filter((h) => h.ats === "rippling").length, 0);
    assert.equal((await directory("bamboohr")).hits.filter((h) => h.ats === "bamboohr").length, 0);
    const gone = rows.filter((r) => r.retired).slice(0, 5);
    assert.ok(gone.length);
    for (const r of gone) assert.ok(!(await directory(r.name)).hits.some((h) => h.url === r.careers_url), r.name);
  },
  "every place to start can be followed": async () => {
    reset();
    for (const { hits } of (await directory()).picks) for (const h of hits) await ask({ action: "find-add", ...h });
    const now = saved(), { companies } = await ask({ action: "find-list" });
    assert.equal(now.length, 4 + file.picks.length);
    assert.deepEqual(companies.slice(4).filter((c) => !c.scannable || !c.on).map((c) => c.name), []);
    assert.deepEqual(now.slice(0, 4), yaml.load(PORTALS).tracked_companies);
  },
  "an employer on its own address is written with its scanner": async () => {
    reset();
    const hit = (await directory("boston consulting group")).hits.find((h) => h.url === "https://careers.bcg.com");
    assert.equal(hit.provider, "phenom");
    // Without its scanner, or with one the directory doesn't give it, nothing is written.
    await assert.rejects(ask({ action: "find-add", name: hit.name, url: hit.url }), /can't read jobs/);
    await assert.rejects(ask({ action: "find-add", name: hit.name, url: hit.url, provider: "successfactors" }), /can't read jobs/);
    await assert.rejects(ask({ action: "find-add", name: "Else", url: "https://careers.example.com/else", provider: "phenom" }), /can't read jobs/);
    assert.equal(text(), PORTALS);
    await ask({ action: "find-add", ...hit });
    assert.deepEqual(saved().at(-1), { name: hit.name, careers_url: hit.url, provider: "phenom", enabled: true });
    // One that needs no scanner named gets none.
    await ask({ action: "find-add", ...(await directory("thoughtworks")).hits[0] });
    assert.ok(!("provider" in saved().at(-1)));
  },
  "following one already in the list only switches it on": async () => {
    reset();
    const r = await ask({ action: "find-add", name: "Acme Again", url: "https://jobs.lever.co/acme-example/", provider: "phenom" });
    assert.ok(r.already);
    assert.equal(text(), PORTALS.replace("enabled: false   # not now", "enabled: true   # not now"));
    const before = text();
    assert.ok((await ask({ action: "find-add", name: "Named", url: "https://careers.example.org", provider: "successfactors" })).already);
    assert.equal(text(), before);
  },
  "bad lines, retired rows and repeats don't spoil the directory": async () => {
    const fake = path.join(temp, "code"), at = (p) => path.join(fake, "employers", "boards", p);
    for (const p of ["lever", "phenom", "bamboohr"]) fs.mkdirSync(at(p), { recursive: true });
    fs.mkdirSync(path.join(fake, "lib"));
    fs.copyFileSync(path.join(code, "lib", "ats-board-url.mjs"), path.join(fake, "lib", "ats-board-url.mjs"));
    const row = (name, slug, x) => JSON.stringify({ ats: "lever", board: slug, careers_url: `https://jobs.lever.co/${slug}`, name, ...x });
    fs.writeFileSync(at("lever/a.ndjson"), [row("Alder", "alder"), "{ half a li", "null", "7", "", row("Alder too", "alder"), row("Birch", "birch", { retired: true }), row("Cedar", "cedar", { careers_url: 5 }), row("Alder", "alder-two")].join("\r\n"));
    fs.writeFileSync(at("phenom/a.ndjson"), [{ ats: "phenom", board: "careers.example.com", name: "Dogwood", careers_url: "https://careers.example.com" }, { ats: "phenom", board: "careers.example.com", name: "Elsewhere", careers_url: "https://other.example.com" }].map((r) => JSON.stringify(r)).join("\n"));
    fs.writeFileSync(at("bamboohr/a.ndjson"), row("Fir", "fir", { ats: "bamboohr", careers_url: "https://fir.bamboohr.com" }));
    process.env.CAREER_OPS_CODE_ROOT = fake;
    try {
      const d = await (await fresh("fake")).act({ action: "find-directory", query: "", offset: 0 });
      assert.deepEqual(d.hits.map((h) => [h.name, h.url, h.provider]).filter(([, u]) => !u.includes("eightfold")).sort(), [
        ["Alder", "https://jobs.lever.co/alder", undefined], ["Alder", "https://jobs.lever.co/alder-two", undefined], ["Dogwood", "https://careers.example.com", "phenom"],
      ]);
      assert.deepEqual([d.total, d.employers, d.picks], [5, 4, []]);
    } finally { process.env.CAREER_OPS_CODE_ROOT = code; }
  },
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { await f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
fs.rmSync(temp, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
