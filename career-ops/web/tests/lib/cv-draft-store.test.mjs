// The AI's tailored CV is kept on disk the moment the run gets it, so a gate
// that stops the run afterwards (a job with no dates) costs a no-AI rebuild,
// not a second AI run. A kept draft must never outlive the report it was
// written for, and the rebuild fills only dates cv.md itself holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DRAFT_MAX_AGE_MS, clearCvDraft, cvDraftPath, fillMissingDates, loadCvDraft, saveCvDraft,
} from "../../src/lib/cv-draft-store.mjs";
import { loadPreflightCore } from "../../src/lib/cv-preflight.mjs";

const REPO = path.resolve(import.meta.dirname, "../../..");
const ENVELOPE = { ok: true, kind: "json", format: null, country: null, payload: { experience: [{ company: "Acme", role: "Engineer", dates: "" }] }, warnings: ["w"] };

function scratch() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cv-draft-store-"));
}

test("a saved draft loads back while the report is unchanged", () => {
  const root = scratch();
  try {
    const saved = saveCvDraft({ dataRoot: root, reportNum: "001", envelope: ENVELOPE, reportText: "report", now: 1000 });
    assert.equal(saved.ok, true);
    assert.equal(path.relative(root, saved.file), path.join(".career-ops-web", "cv-drafts", "001.json"));
    const loaded = loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "report", now: 2000 });
    assert.deepEqual(loaded, { ok: true, envelope: ENVELOPE, savedAt: 1000 });
    assert.deepEqual(fs.readdirSync(path.dirname(saved.file)), ["001.json"], "no temp file left behind");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a draft for an edited report, an old draft, a broken file and no file are all refused", () => {
  const root = scratch();
  try {
    assert.deepEqual(loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "r" }), { ok: false, reason: "none" });
    saveCvDraft({ dataRoot: root, reportNum: "001", envelope: ENVELOPE, reportText: "report", now: 1000 });
    assert.equal(loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "report v2", now: 2000 }).reason, "stale");
    assert.equal(loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "report", now: 1001 + DRAFT_MAX_AGE_MS }).reason, "expired");
    fs.writeFileSync(cvDraftPath(root, "001"), "{not json");
    assert.equal(loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "report" }).reason, "unreadable");
    fs.writeFileSync(cvDraftPath(root, "001"), JSON.stringify({ version: 1, savedAt: 1, reportHash: "x", envelope: { kind: "nope" } }));
    assert.equal(loadCvDraft({ dataRoot: root, reportNum: "001", reportText: "report" }).reason, "unreadable");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("clearing removes the draft, and a report number cannot leave the drafts folder", () => {
  const root = scratch();
  try {
    saveCvDraft({ dataRoot: root, reportNum: "002", envelope: ENVELOPE, reportText: "r" });
    clearCvDraft(root, "002");
    assert.equal(fs.existsSync(cvDraftPath(root, "002")), false);
    clearCvDraft(root, "002"); // a second clear is harmless
    assert.throws(() => cvDraftPath(root, "../cv"));
    assert.equal(saveCvDraft({ dataRoot: root, reportNum: "../x", envelope: ENVELOPE, reportText: "r" }).ok, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("empty dates are copied from the one cv.md job that matches, and never guessed", async () => {
  const core = await loadPreflightCore(REPO);
  const cvEntries = [
    { company: "SRM University AP (UROP)", title: "Undergraduate Researcher", dates: "Aug 2026 - Dec 2026" },
    { company: "Acme", title: "Engineer", dates: "2020 - 2022" },
    { company: "Beta", title: "Engineer", dates: "2022 - 2024" },
  ];
  const payload = {
    name: "kept",
    experience: [
      { company: "SRM University AP", role: "Undergraduate Researcher", dates: "" },
      { company: "Beta", role: "Engineer", dates: " " },
      { company: "Gamma", role: "Engineer", dates: "" },
      { company: "Acme", role: "Engineer", dates: "2020 - 2022" },
    ],
  };
  const { payload: out, filled } = fillMissingDates(payload, cvEntries, core);
  assert.deepEqual(out.experience.map((e) => e.dates), ["Aug 2026 - Dec 2026", "2022 - 2024", "", "2020 - 2022"]);
  assert.deepEqual(filled.map((f) => f.company), ["SRM University AP", "Beta"]);
  assert.equal(out.name, "kept");
  assert.equal(payload.experience[0].dates, "", "the input payload is not changed");
});
