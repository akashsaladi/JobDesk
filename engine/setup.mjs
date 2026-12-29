// First-run setup for one person, done by career-ops' own onboarding tools:
//   doctor.mjs --init-templates  makes the starter files (modes/_profile.md, ...)
//   onboard-write.mjs            writes config/profile.yml and portals.yml from the answers
// Then the resume the person pasted becomes cv.md. Nothing here invents a fact.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;

function node(script, args, input) {
  return new Promise((resolve) => {
    const child = execFile(process.execPath, [path.join(codeRoot(), script), ...args], { cwd: codeRoot(), env: process.env, windowsHide: true, timeout: 120_000, maxBuffer: 8 << 20 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout, stderr: String(stderr || err?.message || "") }));
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const list = (s, max = 12) => (Array.isArray(s) ? s : String(s ?? "").split(/[,;\n]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, max);

export async function newPerson(a) {
  const name = String(a.name ?? "").trim();
  if (!name) throw new Error("Type your name.");
  const roles = list(a.roles);
  if (!roles.length) throw new Error("Name at least one kind of job you want.");

  const init = json((await node("doctor.mjs", ["--json", "--init-templates"])).stdout) ?? {};
  if (init.dataRootError) throw new Error(init.warnings?.[0] ?? "This folder cannot hold your data.");

  // What to look for in job titles: the app knows more names for the jobs on its list.
  const words = list(a.titleWords, 80);

  const city = String(a.city ?? "").trim(), country = String(a.country ?? "").trim();
  const answers = {
    candidate: { full_name: name, email: String(a.email ?? "").trim(), location: [city, country].filter(Boolean).join(", ") },
    target_roles: roles,
    compensation: { target_range: String(a.salary ?? "").trim() || "Open", currency: String(a.currency ?? "").trim() || undefined },
    location: { country, city: city || undefined, timezone: String(a.timezone ?? "").trim() || "UTC" },
    spend_tier: "standard",
    portals: { positive: words.length ? words : roles, negative: [], countries: country ? [country] : [], cities: city ? [city] : [] },
  };
  const w = await node("onboard-write.mjs", ["--answers", "-"], JSON.stringify(answers));
  if (!w.ok) throw new Error(w.stderr.split("\n").find((l) => l.trim())?.replace(/^onboard-write:\s*/, "") ?? "Could not save your profile.");

  const cvPath = path.join(dataRoot(), "cv.md");
  if (String(a.cv ?? "").trim() && !fs.existsSync(cvPath)) fs.writeFileSync(cvPath, String(a.cv).trim() + "\n", "utf8");

  // The kind of work is a search filter. Without it every kind is shown, so a problem here stops nothing.
  if (Array.isArray(a.jobTypes) && a.jobTypes.length) {
    try { await (await import("./profile.mjs")).run({ op: "save-prefs", prefs: { jobTypes: a.jobTypes } }, () => {}); } catch (e) { console.log("kind of work not saved:", e?.message ?? e); }
  }

  // The starter files name their author's jobs. Fit checks go by them, so the chosen ones go in.
  await (await import("./targets.mjs")).matchTargets({ fresh: true });

  return { written: json(w.stdout)?.written ?? [] };
}
