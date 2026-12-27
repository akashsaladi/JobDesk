// The jobs a person chose, where a fit check looks for them.
//
// career-ops scores a job against the "Your Target Roles" table in modes/_profile.md. A new
// file starts as its template, and the template lists its author's jobs, so everyone was partly
// scored against those. This fills in the parts that are still the template, from the jobs in
// config/profile.yml. A part someone changed is theirs and is never touched.
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const load = (rel) => import(pathToFileURL(path.join(codeRoot(), rel)).href);

const MARK = "<!-- Filled in by Job Desk from your job preferences. Change it and Job Desk leaves it alone. -->";
/** A role goes into a table, so it can't hold the signs that build one. */
const cell = (s) => String(s).replace(/[|<>`*#\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

/** What Job Desk writes. It names the jobs and claims nothing about the person. */
export const PARTS = {
  targetRoles: (roles) => `${MARK}

| Archetype | Thematic axes | What they buy |
|-----------|---------------|---------------|
${roles.map((r) => `| **${r}** | What the posting asks for in this role | What cv.md shows for it |`).join("\n")}

These are the jobs the candidate chose. Another common name for the same work is the same target. The level is judged on its own.`,
  adaptiveFraming: (roles) => `${MARK}

| If the role is... | Emphasize about you... | Proof point sources |
|-------------------|------------------------|---------------------|
${roles.map((r) => `| ${r} | The work in cv.md closest to the posting | cv.md |`).join("\n")}`,
  crossCuttingAdvantage: () => `${MARK}

Not written yet. Use only what cv.md shows, and claim nothing more.`,
};

/** The roles in a table Job Desk wrote, to tell an untouched one from one that was changed. */
const rolesIn = (body) => [...body.matchAll(/^\| (?:\*\*)?(.+?)(?:\*\*)? \| (?:What the posting asks|The work in cv\.md)/gm)].map((m) => m[1]);
const same = (a, b) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** The new text of _profile.md, or null when there is nothing to change. */
export function fill(text, template, roles, core, mergeSections) {
  const want = [...new Set(roles.map(cell).filter(Boolean))];
  if (!want.length) return null;
  const { heads } = core.scanHeadings(text), patch = {};
  for (const s of core.sectionState(text, template)) {
    const write = PARTS[s.id];
    if (!write) continue;
    const h = heads.find((x) => x.level === 2 && x.heading === s.heading);
    if (!h) continue; // a heading somebody took out stays out
    const body = text.slice(h.bodyStart, h.end);
    const ours = body.includes(MARK) && same(body, write(rolesIn(body)));
    if ((s.state === "template" || ours) && !same(body, write(want))) patch[s.id] = write(want);
  }
  return Object.keys(patch).length ? mergeSections(text, patch, core) : null;
}

/** Sample facts in a new config/profile.yml that aren't about the person. */
function samples(doc, example, fresh) {
  const c = doc?.cover_letter, e = example?.cover_letter, out = {};
  if (!c || !e) return out;
  if (Array.isArray(c.language_learning) && c.language_learning.length && isDeepStrictEqual(c.language_learning, e.language_learning)) out.language_learning = [];
  if (c.primary_domain && c.primary_domain === e.primary_domain) out.primary_domain = "";
  // Nobody was asked for a notice period yet. Later, 30 days can be somebody's own answer.
  if (fresh && c.notice_period_days != null && c.notice_period_days === e.notice_period_days) out.notice_period_days = null;
  return out;
}

/** Bring both files in line. It never throws: a check must not stop because of this. */
export async function matchTargets({ fresh = false } = {}) {
  const changed = [];
  try {
    const [core, { mergeSections, templatePath }, { profilePath }, { getProfilePath }, { loadYaml }, { patchProfileText }, { atomicWriteWithBackup, resolveUserFileWriteTarget }] = await Promise.all([
      load("lib/personalization.mjs"), load("web/src/lib/personalization-file.mjs"), load("web/src/lib/profile-memory.mjs"), load("web/src/lib/core/profile-path.mjs"),
      load("web/src/lib/core/yaml-document.mjs"), load("web/src/lib/profile-yaml-edit.mjs"), load("web/src/lib/core/safe-write.ts")]);
    const save = (file, text) => { atomicWriteWithBackup(resolveUserFileWriteTarget(file), text); changed.push(path.basename(file)); };
    const yml = getProfilePath(dataRoot());
    if (!fs.existsSync(yml)) return changed;
    const source = fs.readFileSync(yml, "utf8"), doc = loadYaml(source);

    const md = profilePath(dataRoot());
    const roles = (Array.isArray(doc?.target_roles?.primary) ? doc.target_roles.primary : []).filter((r) => typeof r === "string");
    if (fs.existsSync(md)) {
      const next = fill(fs.readFileSync(md, "utf8"), fs.readFileSync(templatePath(codeRoot()), "utf8"), roles, core, mergeSections);
      if (next) save(md, next);
    }

    const gone = samples(doc, loadYaml(fs.readFileSync(path.join(codeRoot(), "config", "profile.example.yml"), "utf8")), fresh);
    if (Object.keys(gone).length) {
      // null: it can't be changed without losing notes in the file, so it stays as it is.
      const text = patchProfileText(source, { cover_letter: gone }, { ...doc, cover_letter: { ...doc.cover_letter, ...gone } });
      if (text != null) save(yml, text);
    }
  } catch (e) { console.log("target roles not filled in:", e?.message ?? e); }
  return changed;
}
