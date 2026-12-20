// career-ops keeps a tailored resume's content (the AI's JSON) as a "draft" until the
// HTML PDF is on disk, then deletes it. JobDesk builds the LaTeX resume from that same
// content, so it keeps a copy first. loader.mjs sends career-ops' imports of
// cv-draft-store.mjs here; everything else passes straight through.
import fs from "node:fs";
import path from "node:path";
import { clearCvDraft as clearReal, cvDraftPath } from "jobdesk-real:cv-draft-store";

export * from "jobdesk-real:cv-draft-store";

/** Where JobDesk keeps the content of each tailored resume, by report number. */
export const keptPayloadPath = (dataRoot, reportNum) => path.join(dataRoot, "output", "latex", "content", `${reportNum}.json`);

export function clearCvDraft(dataRoot, reportNum) {
  try {
    const draft = JSON.parse(fs.readFileSync(cvDraftPath(dataRoot, reportNum), "utf8"));
    const payload = draft?.envelope?.kind === "json" ? draft.envelope.payload : null;
    if (payload && typeof payload === "object") {
      const file = keptPayloadPath(dataRoot, reportNum);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ savedAt: Date.now(), report: String(reportNum), payload }, null, 1));
    }
  } catch {
    // Nothing to keep (an HTML-only run, or no draft). The HTML resume is unaffected.
  }
  return clearReal(dataRoot, reportNum);
}
