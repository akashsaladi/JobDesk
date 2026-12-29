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
const detail = (text, n = 3) => ({ ok: true, url: `${base}/jobs/details?jid=${n}&juuid=u${n}`, text });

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
    assert.equal(await why("Couldn't load this job\nCouldn't load this job.\nTry again\nBack to Jobs\nMore"), "failed");
    assert.equal(await why("Complete required surveys", { url: `${base}/student-payments` }), "moved");
    assert.equal(await why("404 · Not Found\nCouldn't load this job\nNo such job\nTry again"), "gone");
    assert.equal(await why("Home\nJobs\n3 Jobs Listed\nTitle\nJob Type\nFull Time"), "page", "the list, still on the screen");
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
  "Haveloc's page corrects the job number in its address": async () => {
    // The list and the job's page count jobs apart. Haveloc finds the job by its juuid and then
    // writes the page's own number into the address.
    const text = "back to jobs\nHeron\nCloud Engineer\nApply by\n30 Dec 2026\nAbout the Job\nRun our servers.";
    const read = (link, url) => run({ step: "posting", base, job: { link, company: "", role: "" }, detail: { ok: true, url, text } });
    const link = `${base}/jobs/details?jid=9001&juuid=u40&cId=9`;
    assert.equal((await read(link, `${base}/jobs/details?jid=40&juuid=u41&cId=9`)).why, "moved", "another job's page");
    assert.equal((await read(link, `${base}/jobs/details?jid=40&juuid=u40&cId=9&_daily=2026-12-29`)).saved, true);
    assert.match((await run({ step: "ref", url: link })).ref, /^local:jds\//);
    // A list that gives no number at all.
    assert.equal((await read(`${base}/jobs/details?juuid=u42`, `${base}/jobs/details?juuid=u42&jid=42`)).saved, true);
    // Without a juuid Haveloc says "doesn't exist" of every job.
    assert.equal((await run({ step: "posting", base, job: { link: `${base}/jobs/details?jid=43` }, detail: { ok: true, url: `${base}/jobs/details?jid=43`, text: "This job doesn't exist.\nBack to Jobs" } })).why, "link");
  },
  "a job's page as Haveloc draws it: its title, pay and dates, not the lines beside them": async () => {
    // Company, link, size, where it stands, title, facts without names; then value, name, note.
    const text = (status, stats) => `Home\nCompanies\nJobs\nback to jobs\nLumen\nView company\n200+ alumni here\n${status}\nPlatform Engineer\nPune\nEngineering\nCriteria\nQuestions\n41\nApplicants\n${stats}\n6 days left\nApply by\n4 Jan '27 by 5:00 PM\n9 Jan '27\nDate of visit\nTentative\nNotices\nHR Contacts\nAbout the Job\nKeep our platform up.\nJob & Internship Details\nJob\nStart date\n1 Jul 2027\nInternship\nMode\nOn-site\nDuration\n6 months`;
    const read = async (n, t) => { const link = `${base}/jobs/details?jid=${n}&juuid=u${n}`; assert.equal((await run({ step: "posting", base, job: { link, company: "", role: "" }, detail: detail(t, n) })).saved, true); const { ref } = await run({ step: "ref", url: link }); return fs.readFileSync(path.join(root, ref.replace("local:", "")), "utf8"); };
    // Not in the inbox: all of it comes from the page.
    let md = await read(60, text("OPEN FOR APPLICATIONS", "₹12,00,000 – ₹15,00,000\nCTC\nPer Year\n₹25,000\nInternship Stipend\nPer Month"));
    assert.match(md, /^# Platform Engineer — Lumen/);
    for (const line of ["CTC:** ₹12,00,000 – ₹15,00,000 per year", "Stipend:** ₹25,000 per month", "Apply by:** 4 Jan '27 by 5:00 PM", "Date of visit:** 9 Jan '27", "Mode:** On-site", "Duration:** 6 months"]) assert.ok(md.includes(line), line);
    md = await read(61, text("COMPLETED WITHOUT HIRING", "Not Specified\nCTC\nPer Year").replace("9 Jan '27\nDate of visit\nTentative", "—\nDate of visit"));
    assert.match(md, /^# Platform Engineer — Lumen/); assert.doesNotMatch(md, /\*\*(CTC|Date of visit):/);
    // Words in the description are the description's. Haveloc's own facts and messages count.
    const said = "Batch: 2025\nMode: Online\nDuration: 90 minutes\nLocation: Be ready to relocate\nHandle it when this job doesn't exist.\nCouldn't load this job\nsession limit reached\n1,200 jobs listed\n";
    const wordy = text("OPEN FOR APPLICATIONS", "₹12,00,000\nCTC\nPer Year").replace("Keep our platform up.\n", `Keep our platform up.\n${said}`);
    const listed = { link: `${base}/jobs/details?jid=64&juuid=u64`, company: "Lumen", role: "Platform Engineer", batch: "2027", location: "Pune", ctc: "12L" };
    assert.equal((await run({ step: "posting", base, job: listed, detail: detail(wordy, 64) })).saved, true);
    md = fs.readFileSync(path.join(root, (await run({ step: "ref", url: listed.link })).ref.replace("local:", "")), "utf8").split("\n---")[0];
    for (const line of ["Batch:** 2027", "Mode:** On-site", "Duration:** 6 months", "Location:** Pune", "CTC:** 12L"]) assert.ok(md.includes(line), line);
    assert.doesNotMatch(md, /2025|90 minutes|relocate/);
    // In the inbox: the row's names are used, and its pay and deadline stay as the list wrote them.
    const row = `- [ ] ${base}/jobs/details?jid=62&juuid=u62 | Lumen Labs | Platform Engineer II | Pune · apply by 4 Jan 2027, 05:00 PM | 12L | note: Haveloc`;
    fs.appendFileSync(file, `${row}\n`);
    md = await read(62, wordy);
    assert.match(md, /^# Platform Engineer II — Lumen Labs/); assert.ok(md.includes("Location:** Pune"));
    assert.ok(inbox().includes(row), "the row is as it was");
    const bare = `- [ ] ${base}/jobs/details?jid=63&juuid=u63 | ? | ? |  |  | note: Haveloc`;
    fs.appendFileSync(file, `${bare}\n`);
    assert.match(await read(63, text("HOLD", "₹12,00,000\nCTC\nPer Year")), /^# Platform Engineer — Lumen/);
    assert.match(inbox(), /jid=63&juuid=u63 \| \? \| \? \| apply by 4 Jan '27 by 5:00 PM \| ₹12,00,000 per year \| note: Haveloc/);
    fs.writeFileSync(file, inbox().split("\n").filter((l) => !/jid=6[23]&/.test(l)).join("\n"));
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
    // Older versions could write "Per Year" as the pay.
    const unpaid = jobs.map((j) => ({ ...j, ctc: "", stipend: "" }));
    fs.writeFileSync(file, inbox().replace(/(Kestrel \| .*?) \| 12 LPA \|/, "$1 | Per Year |"));
    assert.match(inbox(), /Kestrel.*Per Year/);
    await run({ step: "rows", base, jobs: unpaid }); assert.doesNotMatch(inbox(), /Per Year/);
    await run({ step: "rows", base, jobs }); assert.match(inbox(), /Kestrel.* \| 12 LPA \|/);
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
