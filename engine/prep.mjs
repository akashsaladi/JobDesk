// Interview prep guides. career-ops' interview-prep mode does the thinking (run through
// modes.mjs: read-only tools plus web search), returns the guide as text, and this file
// saves it where the mode would: interview-prep/{company-slug}-{role-slug}.md.
import fs from "node:fs";
import path from "node:path";
import { runMode } from "./modes.mjs";

const dataRoot = () => process.env.CAREER_OPS_ROOT;
const slug = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";

export async function make({ company, role, report, cli, language = "en" }, send, signal) {
  if (!company || !role) throw new Error("Pick a job first.");
  const file = `${slug(company)}-${slug(role)}.md`;
  const rel = `interview-prep/${file}`;
  // The evaluation is optional: its number, from a "reports/NNN-....md" path, if that file is there.
  const n = /^reports\/(\d{1,5})-[\w.-]+\.md$/.exec(String(report ?? ""))?.[1];
  const reports = path.join(dataRoot(), "reports");
  const has = n && fs.existsSync(reports) && fs.readdirSync(reports).some((f) => f.startsWith(`${n}-`) && f.endsWith(".md"));
  const { text: md } = await runMode({ mode: "interview-prep", report: has ? n : undefined, company, role, cli, language }, send, signal);
  const dir = path.join(dataRoot(), "interview-prep");
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, file);
  // Keep an earlier guide (it may hold notes from past rounds) next to the new one.
  if (fs.existsSync(full)) fs.copyFileSync(full, full.replace(/\.md$/, `.${new Date().toISOString().slice(0, 10)}.bak.md`));
  fs.writeFileSync(full, md + "\n", "utf8");
  return { file: rel };
}
