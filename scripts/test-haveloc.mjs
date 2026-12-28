#!/usr/bin/env node
// Checks how Haveloc jobs are read and saved (engine/haveloc.mjs): new ones once and in order, a
// moved deadline, a posting that is read later, and a page that isn't a job list. The portal, the
// jobs and the person's folder are made up. Run: node scripts/test-haveloc.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const app = path.join(import.meta.dirname, ".."), root = fs.mkdtempSync(path.join(os.tmpdir(), "job desk haveloc-"));
process.env.CAREER_OPS_CODE_ROOT = path.join(app, "career-ops");
process.env.CAREER_OPS_ROOT = root;
fs.mkdirSync(path.join(root, "data"));
const { run } = await import(pathToFileURL(path.join(app, "engine", "haveloc.mjs")).href);

const base = "https://placements.haveloc.com", file = path.join(root, "data", "pipeline.md");
const inbox = () => fs.readFileSync(file, "utf8"), lines = () => inbox().split(/\r?\n/).filter((l) => l.startsWith("- ["));
const head = ["Title", "Salary", "Stipend", "Apply Before", "Date Of Visit", "Status", "Batch", "Job Posted Date"];
const record = (id, companyName, jobTitle) => ({ id, uuid: `u${id}`, companyId: 9, companyUuid: "c9", companyName, jobTitle });
const row = (company, title, by, posted, status = "Open For Applications") => [`${company} | ${title}`, "12 LPA | Full Time", "—", `${by} | 05:00 PM`, "—", status, "2027", posted];
const page = (rows, records, more = {}) => ({ ok: true, url: `${base}/jobs?jobView=eligible`, text: `Jobs\n${rows.length} Jobs Listed`, tables: [[head, ...rows]], links: [], records, ...more });
const list = (snap) => run({ step: "list", base, snap });
const jobs = [record(3, "Kestrel", "Data Engineer"), record(2, "Tarang", "Backend Developer"), record(1, "Nimbus", "QA Engineer")];
const three = (by = "30 Dec 2026") => page([row("Kestrel", "Data Engineer", by, "27 Dec 2026"), row("Tarang", "Backend Developer", "29 Dec 2026", "27 Dec 2026", "Yet to Open"), row("Nimbus", "QA Engineer", "28 Dec 2026", "20 Dec 2026")], jobs);
const detail = (text, jid = 3) => ({ ok: true, url: `${base}/jobs/details?jid=${jid}`, text });

const cases = {
  "jobs come with their link, status and dates": async () => {
    const r = await list(three());
    assert.equal(r.problem, ""); assert.equal(r.total, 3);
    assert.deepEqual([r.jobs[0].company, r.jobs[0].role, r.jobs[1].status, r.jobs[0].applyBy], ["Kestrel", "Data Engineer", "Yet to Open", "30 Dec 2026, 05:00 PM"]);
    assert.equal(r.jobs[0].link, `${base}/jobs/details?jid=3&juuid=u3&cId=9&cuuid=c9`);
    assert.equal((await list(page([], [], { text: "1,234 Jobs Listed\n" }))).total, 1234);
  },
  "a page that shows no list is a problem, an empty list is not": async () => {
    const at = async (text) => list({ ok: true, url: `${base}/jobs`, text, tables: [], links: [], records: [] });
    assert.match((await at("Home Jobs\nLess admin. More impact.")).problem, /could not find the job list/);
    assert.match((await at("Failed to load jobs.\n0 Jobs Listed")).problem, /could not load its job list/);
    assert.match((await at("We couldn't load your account\nCheck your connection")).problem, /could not load your account/);
    assert.equal((await at("0 Jobs Listed\nNo jobs found")).problem, "");
    assert.equal((await run({ step: "list", base, snap: { ok: true, url: `${base}/captcha`, text: "Verify" } })).signin, "signin");
  },
  "every new job is in the inbox before a posting is read, the newest last": async () => {
    const { jobs } = await list(three());
    const r = await run({ step: "rows", base, jobs });
    assert.deepEqual(r.added.map((j) => j.company), ["Kestrel", "Tarang", "Nimbus"]);
    assert.deepEqual(r.unread, jobs.map((j) => j.link));
    assert.deepEqual(lines().map((l) => l.split(" | ")[1]), ["Nimbus", "Tarang", "Kestrel"]);
    assert.match(lines()[2], /\| apply by 30 Dec 2026, 05:00 PM \| 12 LPA \| note: Haveloc \| posted: 2026-12-27$/);
  },
  "a posting read later is saved once, and its place goes into the row": async () => {
    const { jobs } = await list(three());
    const slow = await run({ step: "posting", base, job: jobs[0], detail: detail("") });
    assert.equal(slow.saved, false, "a page that showed nothing is read again");
    // What Haveloc shows while it loads, when it fails and when the job is gone. None is a posting.
    const why = async (text, more = {}) => { const r = await run({ step: "posting", base, job: jobs[0], detail: { ...detail(text), ...more } }); assert.equal(r.saved, false); return r.why; };
    assert.equal(await why("Home\nJobs\nLess admin. More impact."), "page");
    assert.equal(await why("Loading job details…"), "page");
    assert.equal(await why("Couldn't load this job\nCouldn't load this job.\nTry again\nBack to Jobs\nMore"), "page");
    assert.equal(await why("This job doesn't exist.\nBack to Jobs"), "gone");
    assert.equal(await why("Log in\nPassword", { url: `${base}/login` }), "signin");
    assert.equal((await run({ step: "ref", url: jobs[0].link })).ref, null);
    const listOnly = { ...jobs[0], link: `${base}/jobs?jobView=eligible&job=kestrel` };
    assert.equal((await run({ step: "posting", base, job: listOnly, detail: { ok: true, url: `${base}/jobs`, text: "Apply by\n30 Dec" } })).why, "link");
    const text = "back to jobs\nKestrel\nData Engineer\nLocation\nPune\nAbout the Job\nBuild pipelines in Python.";
    assert.equal((await run({ step: "posting", base, job: jobs[0], detail: detail(text, 2) })).saved, false, "another job's page");
    assert.equal((await run({ step: "posting", base, job: jobs[0], detail: detail(text) })).saved, true);
    assert.equal((await run({ step: "posting", base, job: jobs[0], detail: detail(text) })).saved, false);
    assert.match(lines()[2], /\| Pune · apply by 30 Dec 2026, 05:00 PM \|/);
    const r = await run({ step: "rows", base, jobs });
    assert.equal(r.added.length, 0); assert.equal(r.already, 3);
    assert.deepEqual(r.unread, jobs.slice(1).map((j) => j.link));
    const { ref } = await run({ step: "ref", url: jobs[0].link });
    assert.match(fs.readFileSync(path.join(root, ref.replace("local:", "")), "utf8"), /Build pipelines in Python/);
  },
  "a job read for a check needs only its link, and may ask about log in pages": async () => {
    const link = `${base}/jobs/details?jid=8&juuid=u8`;
    const text = "back to jobs\nOsprey\nWeb Developer\nApply by\n30 Dec 2026\nAbout the Job\nBuild the log in and password pages.";
    assert.equal((await run({ step: "posting", base, job: { link, company: "", role: "" }, detail: detail(text, 8) })).saved, true);
    const { ref } = await run({ step: "ref", url: link });
    const md = fs.readFileSync(path.join(root, ref.replace("local:", "")), "utf8");
    assert.match(md, /^# Web Developer — Osprey/); assert.match(md, /log in and password pages/);
  },
  "a loading screen an older version saved as a posting is read again": async () => {
    const { ref } = await run({ step: "ref", url: `${base}/jobs/details?jid=8&juuid=u8` });
    const f = path.join(root, ref.replace("local:", "")), good = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, good.replace(/\n---[\s\S]*$/, "\n---\n\nLess admin. More impact.\n"));
    const url = `${base}/jobs/details?jid=8&juuid=u8`;
    assert.equal((await run({ step: "ref", url })).ref, null);
    assert.equal((await run({ step: "posting", base, job: { link: url }, detail: detail("back to jobs\nOsprey\nWeb Developer\nApply by\n30 Dec 2026", 8) })).saved, true);
    assert.equal((await run({ step: "ref", url })).ref, ref, "in the file it had");
  },
  "a posting an older version saved without its text is filled in": async () => {
    const { jobs } = await list(three());
    const { captureIdentity } = await import(pathToFileURL(path.join(app, "career-ops", "jd-capture.mjs")).href);
    const old = path.join(root, "jds", `nimbus-qa-engineer_2026-12-20_${captureIdentity(jobs[2].link)}.md`);
    fs.writeFileSync(old, `# QA Engineer\n\n- **URL:** ${jobs[2].link}\n\n---\n\n(Only the job list was read; open the job on Haveloc for the full description.)\n`);
    assert.ok((await run({ step: "rows", base, jobs })).unread.includes(jobs[2].link));
    await run({ step: "posting", base, job: jobs[2], detail: detail("back to jobs\nNimbus\nQA Engineer\nAbout the Job\nWrite tests.", 1) });
    assert.match(fs.readFileSync(old, "utf8"), /Write tests/);
  },
  "a moved deadline changes its row and nothing else": async () => {
    const other = "- [ ] https://jobs.example.com/1 | Quill | Analyst | Pune | | note: mine";
    fs.writeFileSync(file, inbox().replace("- [ ] ", `${other}\r\n- [ ] `));
    const was = inbox();
    const { jobs } = await list(three("5 Jan 2027"));
    const r = await run({ step: "rows", base, jobs });
    assert.equal(r.changed, 1);
    assert.equal(inbox(), was.replace("apply by 30 Dec 2026, 05:00 PM", "apply by 5 Jan 2027, 05:00 PM"));
    assert.equal((await run({ step: "rows", base, jobs })).changed, 0);
  },
  "a skipped job stays skipped": async () => {
    fs.writeFileSync(file, inbox().replace(/- \[ \] (\S+jid=2&)/, "- [x] $1"));
    const was = inbox();
    const { jobs } = await list(three("5 Jan 2027"));
    const r = await run({ step: "rows", base, jobs });
    assert.equal(r.added.length, 0); assert.ok(!r.unread.some((u) => u.includes("jid=2&"))); assert.equal(inbox(), was);
  },
};

let failed = 0;
for (const [name, f] of Object.entries(cases)) {
  try { await f(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n${e.stack}`); }
}
fs.rmSync(root, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
