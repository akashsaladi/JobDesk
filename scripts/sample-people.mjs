#!/usr/bin/env node
// Makes a data folder with two made-up people, to try Job Desk without anyone's real data:
// a final-year student and someone with six years of experience. Every company, posting and
// link is invented (example.com never has jobs).
//   node scripts/sample-people.mjs <new folder>
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const app = path.join(import.meta.dirname, "..");
const home = path.resolve(process.argv[2] ?? "");
if (!process.argv[2]) { console.error("Name a new folder."); process.exit(1); }
if (fs.existsSync(home)) { console.error(`${home} exists already. Choose a new folder.`); process.exit(1); }
process.env.CAREER_OPS_CODE_ROOT ??= path.join(app, "career-ops");

const url = (id) => `https://example.com/jobs/${id}`;
const J = (id, company, role, place, posting) => ({ id, company, role, place, posting });
const PEOPLE = {
  asha: {
    answers: { name: "Asha Rao", email: "asha@example.com", city: "Pune", country: "India", roles: ["Software Engineer", "Backend Developer", "QA Engineer"], jobTypes: ["internship", "full_time"], currency: "INR", timezone: "Asia/Kolkata",
      cv: "<!-- Imported from sample-resume.pdf. Assumed: graduation in 2027, because the file gives no year. -->\n# Asha Rao\n\nPune, India | asha@example.com\n\n## Education\n\n- B.Tech Computer Science, Example University, 2023 to 2027\n\n## Projects\n\n- **Route planner** -- Python. Finds bus routes with fewer changes.\n- **Seed library** -- Django and PostgreSQL. A catalogue of local seeds with search.\n\n## Skills\n\n- Python, SQL, Django, Git\n" },
    inbox: [
      J("qa-hyd", "Nimbus Labs", "QA Engineer", "Hyderabad", "About us\nNimbus Labs has built tools for 12 years.\n\nRequirements\n- 3+ years of experience in QA or SDET roles.\n- 2+ years of experience with test automation.\n- Bachelor's degree in Computer Science or similar."),
      J("qa-che", "Nimbus Labs", "QA Engineer", "Chennai", null),
      J("be-ggn", "Tarang", "Backend Developer", "Gurgaon / Bangalore", "Who can apply\n- Freshers with 0-2 years of experience.\n- Only candidates with a B.Tech from IITs, NITs, BITS or IIITs are eligible.\n\nSalary: ₹8 - 12 LPA.\nOn-site in Gurgaon or Bangalore."),
      J("intern-3", "Kestrel Works", "Software Engineer Intern", "Pune", "Open to pre-final year and 3rd year engineering students.\nStipend: ₹25,000 per month.\nHybrid, two days a week in Pune.\nApply by 31 January 2027."),
      J("final", "Marigold Systems", "Graduate Software Engineer", "Remote", "Final-year B.Tech students graduating in 2027 can apply.\nWork from home.\nLast date to apply: 15 February 2027."),
      J("silent", "Quill Data", "Software Engineer", "Pune", "You will build and run our reporting service with a small team. You will write clear code and talk to the people who use it."),
      J("unread", "Solstice", "Backend Developer", "Mumbai", null),
    ],
    jobs: [["Hooli Example", "Backend Developer", "3.6/5", "Evaluated", "Skip", "- 2+ years of experience in backend development.\n- Bachelor's degree in Computer Science.\nSalary: ₹9 - 12 LPA.\nOn-site in Pune.", ["SQL|high|✅ Strong", "Backend work in a company|critical|❌ Missing", "Docker|high|❌ Missing", "REST APIs|high|⚠️ Partial"]],
      ["Initech Example", "Software Engineer", "4.4/5", "Evaluated", "Apply", "Freshers can apply.\nFinal-year B.Tech students graduating in 2027 can apply.\nSalary: ₹7 - 9 LPA.\nHybrid, two days a week in Pune.\nApply by 20 January 2027.", ["Python|critical|✅ Strong", "SQL|high|✅ Strong", "Data structures|high|✅ Strong", "Cloud basics|meaningful|⚠️ Partial"]],
      ["Globex Example", "QA Engineer", "4.1/5", "Applied", "Apply", "Freshers with 0-2 years of experience can apply.\nYou will test our billing product with two other testers.", ["Test writing|critical|✅ Strong", "Python|high|✅ Strong", "Selenium|high|❌ Missing"]], ["Umbra Example", "Software Engineer", "N/A", "Evaluated", ""]],
  },
  vikram: {
    answers: { name: "Vikram Shah", email: "vikram@example.com", city: "Bengaluru", country: "India", roles: ["Platform Engineer", "Senior Backend Engineer"], jobTypes: ["full_time"], currency: "INR", timezone: "Asia/Kolkata",
      cv: "# Vikram Shah\n\nBengaluru, India | vikram@example.com\n\n## Work Experience\n\n### Backend Engineer -- Example Payments, Bengaluru\n\nJan 2020 - Present\n\n- Runs the settlement service used by the finance team.\n- Moved nightly jobs to a queue, so one slow job no longer holds up the rest.\n\n## Education\n\n- B.E. Information Technology, Example College, 2019\n\n## Skills\n\n- Go, Python, PostgreSQL, Kubernetes\n" },
    inbox: [
      J("plat", "Tarang", "Senior Platform Engineer", "Pune", "- 6 to 9 years of experience in backend engineering.\nHybrid, three days a week in Pune.\nSalary: ₹28 - 36 LPA.\nApply by 15 January 2027."),
      J("sb", "Quill Data", "Senior Backend Engineer", "Bengaluru", "Requirements\n- 5+ years of experience in software engineering, or an equivalent combination of education and experience.\nRemote within India."),
      J("sb2", "Solstice", "Senior Backend Engineer", "Bengaluru", null),
    ],
    jobs: [["Wayne Example", "Platform Engineer", "4.3/5", "Interview", "Apply"], ["Stark Example", "Senior Backend Engineer", "3.2/5", "Evaluated", "Consider"]],
  },
};

const sample = fs.readFileSync(path.join(process.env.CAREER_OPS_CODE_ROOT, "examples", "sample-report.md"), "utf8");
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function fill(id, p) {
  const root = path.join(home, "people", id), day = "2026-12-20";
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
  // The engine's own first setup, in a process of its own: it keeps the folder it started with.
  fs.mkdirSync(root, { recursive: true });
  const code = `const { newPerson } = await import(${JSON.stringify(pathToFileURL(path.join(app, "engine", "setup.mjs")).href)}); await newPerson(${JSON.stringify(p.answers)});`;
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", code], { env: { ...process.env, CAREER_OPS_ROOT: root }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  put("data/pipeline.md", `# Pipeline\n\n## Pending\n\n${p.inbox.map((j) => `- [ ] ${url(j.id)} | ${j.company} | ${j.role} | ${j.place}`).join("\n")}\n\n## Processed\n`);
  for (const j of p.inbox) if (j.posting) put(`jds/${day}_${slug(j.company)}_${slug(j.role)}_${createHash("sha256").update(url(j.id)).digest("hex").slice(0, 16)}.md`, `# ${j.role}\n\n**Company:** ${j.company}\n\n${j.posting}\n`);
  const rows = p.jobs.map(([company, role, score, status, decision, posting, points], i) => {
    const n = i + 1, num = String(n).padStart(3, "0"), file = `${num}-${slug(company)}-${day}.md`, link = url(`${id}-${n}`);
    let body = sample.slice(sample.search(/^## /m));
    // Its own posting and match, so two jobs can be told apart when they are compared.
    if (posting) body = body.replace(/(## Job Description[^\n]*\n)[\s\S]*?(?=\n## Machine Summary)/, (_, h) => `${h}\n${role} at ${company}\n\n${posting}\n`);
    if (points) body = body.replace(/(## B\) Match with CV\s*\n)[\s\S]*?(?=\n### Gaps)/, (_, h) => `${h}\n| Requirement | Importance | Match | JD signal | Evidence / gap |\n|---|---|---|---|---|\n${points.map((x) => { const [what, weight, match] = x.split("|"); return `| ${what} | ${weight} (stated) | ${match} | "${what}" | Made up |`; }).join("\n")}\n`);
    put(`reports/${file}`, `# Evaluation: ${company} - ${role}\n\n**Date:** ${day}\n**URL:** ${link}\n${score === "N/A" ? "**Score:** N/A (not checked yet)\n**Decision:** Not checked yet\n" : `**Score:** ${score}\n${decision ? `**Decision:** ${decision}\n` : ""}**Legitimacy:** High Confidence\n`}\n---\n\n${score === "N/A" ? "Moved to My jobs from the inbox without a fit check.\n" : body}`);
    return `| ${n} | ${day} | ${company} | ${role} | ${score} | ${status} | ❌ | [${num}](../reports/${file}) | Made-up job | ${link} |`;
  });
  put("data/applications.md", `# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes | URL |\n|---|------|---------|------|-------|--------|-----|--------|-------|-----|\n${rows.join("\n")}\n`);
}
for (const [id, p] of Object.entries(PEOPLE)) fill(id, p);
fs.writeFileSync(path.join(home, "MADE-UP-DATA.txt"), "Everything in this folder is invented, for trying Job Desk.\n");
console.log(`Made ${Object.keys(PEOPLE).join(" and ")} in ${home}`);
