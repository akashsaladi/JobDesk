import assert from "node:assert/strict";
import { test } from "node:test";
import { detailLink, mergeJob, parseDetail, parseList, postingFile, signInState } from "../engine/haveloc.mjs";
import { HAVELOC as base } from "./helper.mjs";

const table = [["Job Title", "Salary", "Stipend", "Apply before", "Status"], ["Acme | Data Analyst", "8 LPA | Full Time", "-", "24 Dec 2026 | 10:00 AM", "Open"]];

test("a job's link carries its ids, and is empty without any", () => {
  assert.equal(detailLink(base, { id: 7, uuid: "u-1", companyId: 3, companyUuid: "c-1" }), `${base}/jobs/details?jid=7&juuid=u-1&cId=3&cuuid=c-1`);
  assert.equal(detailLink(base, { jobTitle: "Data Analyst" }), "");
});

test("a table row and its record become one job, with a link to its page", () => {
  const { jobs, total } = parseList({ text: "1 job listed", tables: [table], records: [{ id: 7, uuid: "u-1", companyName: "ACME", jobTitle: "Data  Analyst", jobLocation: "Pune" }] }, base);
  assert.equal(total, 1);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].link, `${base}/jobs/details?jid=7&juuid=u-1`);
  assert.equal(jobs[0].company, "Acme");
  assert.equal(jobs[0].applyBy, "24 Dec 2026, 10:00 AM");
  assert.equal(jobs[0].location, "Pune");
  assert.equal(jobs[0].stipend, "");
});

test("a job with no ids gets the same stand-in link every time", () => {
  const read = () => parseList({ text: "", tables: [table] }, base).jobs[0].link;
  assert.ok(read().startsWith(`${base}/jobs?`));
  assert.equal(read(), read());
});

test("sign-in pages are told apart from job pages", () => {
  assert.equal(signInState(null), "signin");
  assert.equal(signInState({ url: `${base}/login`, text: "" }), "signin");
  assert.equal(signInState({ url: `${base}/jobs`, text: "Session limit reached" }), "session-limit");
  assert.equal(signInState({ url: `${base}/jobs`, text: "12 jobs listed" }), "");
});

test("a job page's details are used over the list's, and fill its gaps", () => {
  const detail = parseDetail({ text: "Home\nBack to jobs\nAcme\nData Analyst\nCTC\n9 LPA\nLocation: Pune\nCGPA\n7.5\nAbout the job\nBuild reports in SQL." });
  assert.equal(detail.company, "Acme");
  assert.equal(detail.role, "Data Analyst");
  assert.match(detail.eligibility, /CGPA 7\.5/);
  const job = mergeJob({ link: `${base}/jobs/details?jid=7`, company: "Acme", role: "Data Analyst", ctc: "8 LPA", location: "-" }, detail);
  assert.equal(job.ctc, "9 LPA");
  assert.equal(job.location, "Pune");
  const file = postingFile(job, "2026-12-23");
  assert.match(file, /\*\*URL:\*\* https:\/\/placements\.haveloc\.com\/jobs\/details\?jid=7/);
  assert.match(file, /Build reports in SQL\./);
});
