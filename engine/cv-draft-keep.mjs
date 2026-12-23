// career-ops keeps a tailored resume's content (the AI's JSON) as a "draft" until the
// PDF is on disk, then deletes it. JobDesk lays the same words out again in another
// template later, so it keeps a copy first. loader.mjs sends career-ops' imports of
// cv-draft-store.mjs here; everything else passes straight through.
import fs from "node:fs";
import path from "node:path";
import { clearCvDraft as clearReal, cvDraftPath } from "jobdesk-real:cv-draft-store";

export * from "jobdesk-real:cv-draft-store";

/** Do one file step. Another program (a virus scanner, a viewer) can hold a file for a moment on Windows: then try again. */
export function patient(step) {
  for (let i = 0; ; i++) {
    try { return step(); } catch (e) {
      if (i >= 6 || !/EBUSY|EPERM|EACCES/.test(String(e?.code))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (i + 1));
    }
  }
}

/** Write a file in one step: a reader sees the old text or the new one, never half of it. */
export function writeWhole(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = path.join(path.dirname(file), `.${path.basename(file).slice(0, 60)}.${process.pid}.part`);
  try {
    fs.writeFileSync(part, text, "utf8");
    patient(() => fs.renameSync(part, file));
  } catch (e) { fs.rmSync(part, { force: true }); throw e; }
}

/** A report number the way career-ops writes it in file names: "1" and "001" are both "001". */
export const padded = (reportNum) => {
  if (!/^\d+$/.test(String(reportNum))) throw new Error("No job was given.");
  return String(reportNum).replace(/^0+(?=\d)/, "").padStart(3, "0");
};
const contentDir = (dataRoot) => path.join(dataRoot, "output", "latex", "content");
/** Where JobDesk keeps the content of each tailored resume, by report number. */
export const keptPayloadPath = (dataRoot, reportNum) => path.join(contentDir(dataRoot), `${padded(reportNum)}.json`);
/** The main resume's content, with the fingerprint of the cv.md it was made from. */
export const keptMainPath = (dataRoot) => path.join(contentDir(dataRoot), "main.json");

const isPayload = (p) => !!p && typeof p === "object" && !Array.isArray(p);
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const draftOf = (dataRoot, reportNum) => {
  const d = json(cvDraftPath(dataRoot, padded(reportNum)));
  return d?.envelope?.kind === "json" && isPayload(d.envelope.payload) ? { savedAt: d.savedAt ?? 0, payload: d.envelope.payload } : null;
};

export function keepPayload(dataRoot, reportNum, payload) {
  writeWhole(keptPayloadPath(dataRoot, reportNum), JSON.stringify({ savedAt: Date.now(), report: padded(reportNum), payload }, null, 1));
}

/** The words of a job's resume: what was kept, or the draft of a run that stopped later than that. */
function newest(dataRoot, reportNum) {
  const kept = json(keptPayloadPath(dataRoot, reportNum));
  const draft = draftOf(dataRoot, reportNum);
  if (draft && !(isPayload(kept?.payload) && (kept.savedAt ?? 0) >= draft.savedAt)) return { payload: draft.payload, draft: true };
  return { payload: isPayload(kept?.payload) ? kept.payload : null, draft: false };
}
export const readPayload = (dataRoot, reportNum) => newest(dataRoot, reportNum).payload;

/** The reports whose words are kept, as plain numbers ("1", never "001"). */
export function keptReports(dataRoot) {
  const of = (dir, ok = () => true) => {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* none yet */ }
    return names.filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).filter(ok);
  };
  const plain = (n) => n.replace(/^0+(?=\d)/, "");
  return new Set([...of(contentDir(dataRoot)), ...of(path.join(dataRoot, ".career-ops-web", "cv-drafts"), (n) => draftOf(dataRoot, n))].map(plain));
}

export function clearCvDraft(dataRoot, reportNum) {
  try {
    // A run keeps the content itself, tidied up. Only a draft newer than that is copied.
    const { payload, draft } = newest(dataRoot, reportNum);
    if (draft) keepPayload(dataRoot, reportNum, payload);
  } catch {
    // Nothing to keep (an HTML-only run, or no draft). The resume itself is unaffected.
  }
  return clearReal(dataRoot, reportNum);
}
