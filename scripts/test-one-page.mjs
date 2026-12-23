#!/usr/bin/env node
// Checks the "Simple" resume (engine/one-page.mjs) with made-up people: the mapping from
// both JSON shapes, the order, how rare bold is, the escaping, and that no word is lost.
//
//   node scripts/test-one-page.mjs                  text only, a second or two
//   node scripts/test-one-page.mjs --latex          also makes PDFs with pdfLaTeX, one at a time
//   node scripts/test-one-page.mjs --latex=long     only one of them: student, long, signs, plain, links, tight, noicons
//   ... --keep=<folder>                             leaves the .tex and .pdf files there to look at
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { fromTailored, fromMain, render, sentences, unprintable } from "../engine/one-page.mjs";

const run = promisify(execFile);
const app = path.resolve(import.meta.dirname, "..");
const arg = (f) => process.argv.find((a) => a === f || a.startsWith(`${f}=`));
const only = arg("--latex")?.split("=")[1];
const keep = arg("--keep")?.split("=")[1];

let failed = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`ok    ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split("\n").slice(0, 12).join("\n      ")}`); }
};

/* ===== Made-up people ===== */

const profile = { candidate: { full_name: "Asha Rao", phone: "+91 90000 00000", email: "asha.rao@example.com", linkedin: "https://www.linkedin.com/in/asha-rao-example/", github: "github.com/asharao-example", portfolio_url: "https://asharao.example.com", location: "Pune, India" } };

const student = {
  profile,
  cv: `# Asha Rao

**Email:** asha.rao@example.com | **Location:** Pune, India
**Credly:** https://www.credly.com/users/asha-rao-example

## Professional Summary

Final year student who builds small, useful software.

## Education

- **B.Tech in Computer Science and Engineering**, Example Institute of Technology, 2023 - 2027
- **Class XII**, Example Junior College, 95.2%, 2021 - 23
- **Class X**, Example High School, 98%, 2020 - 21

## Experience

### Example Labs -- Pune

**Software Intern**
May 2025 - Jul 2025

- Built a stock counter in Python and SQLite that 40 shops use every day.
- Cut the nightly report from 12 minutes to 50 seconds; **report time down 93%**.
- Wrote the tests and the setup guide the next intern started from.

<!-- Do not print this: salary was 10000 a month -->

## Research

- **Crop Disease Detection on Small Boards** (2026) -- Example Institute of Technology, TensorFlow Lite. Trained a small image model that runs without a network, e.g. in a field. Led the invention disclosure; **patent filed**. https://example.org/papers/crop-disease
- **Reading Number Plates in Rain** (Aug 2025 - Present) -- Developing a computer vision system for wet roads.

## Projects

- **Campus Map: Find a Free Room** (github.com/asharao-example/campus-map) -- React, Node.js, PostgreSQL. Shows which rooms are free right now from the timetable. Used by 300 students in the first month.
- **Invoice Maker** (2024) -- Python, Tkinter. Makes tax invoices for a small shop. [Code](https://github.com/asharao-example/invoice-maker) [Demo](https://invoice.example.com/try)

## Hackathons

- **Example River Hackathon** (2025) -- Built a flood warning map in 24 hours with a team of four.

## Skills

- **Languages:** Python, Java, C++, SQL
- **Web:** React, Node.js, FastAPI
- **Tools:** Git, Linux, Docker

## Positions of Responsibility

- **Student Lead, Example Coding Club** (2026) -- Led weekly sessions for 60 members. Ran the first inter-college contest.
- **Organiser, Example Tech Week** (2025) -- 5-day event, March 3 to 7: 40 participants from 9 colleges. https://example.org/tech-week

## Certifications

- Example Certified Java Developer (Example Corp) (2026) https://www.credly.com/badges/1111-2222
- Hands-on Workshop: Antenna Design using Fieldmark Studio (2026) https://example.org/verify?id=7&name=asha%20rao
- Data Basics Program (Example Academy; 1 credit; ID EX12) (2025) https://example.org/c/EX12

## Achievements

- **Example Entrance Test 2023**: State Rank 412 out of 90,000+ candidates (2023)
- **Best Paper Award**: Example Student Conference (2025)
`,
  tailored: {
    lang: "en", page_format: "a4",
    candidate: { name: "Asha Rao", phone: "+91 90000 00000", email: "asha.rao@example.com", location: "Pune, India" },
    summary: "Final year student who builds small, useful software.",
    experience: [{ company: "Example Labs", role: "Software Intern", location: "Pune", dates: "May 2025 - Jul 2025", bullets: [
      "Built a stock counter in **Python and SQLite** that **40 shops** use every day.",
      "Cut the nightly report from 12 minutes to 50 seconds; **report time down 93%**.",
      "Wrote the tests and the setup guide the next intern started from."] }],
    projects: [
      { name: "Campus Map: Find a Free Room", url: "https://github.com/asharao-example/campus-map", tech: "React, Node.js, PostgreSQL", description: "Shows which rooms are free right now from the timetable. **Used by 300 students** in the first month." },
      { name: "Invoice Maker", tech: ["Python", "Tkinter"], bullets: ["Makes tax invoices for a small shop."] }],
    education: [
      { title: "B.Tech in Computer Science and Engineering", org: "Example Institute of Technology", year: "2023 - 2027" },
      { title: "Class XII", org: "Example Junior College", year: "2021 - 23", description: "95.2%" },
      { title: "Class X", org: "Example High School", year: "2020 - 21", description: "98%" }],
    certifications: [
      { title: "Example Certified Java Developer", org: "Example Corp", year: "2026" },
      { title: "Hands-on Workshop: Antenna Design using Fieldmark Studio", year: "2026" },
      { title: "Data Basics Program (Example Academy; 1 credit; ID EX12)", year: "2025" }],
    awards: [{ title: "Example Entrance Test 2023: State Rank 412 out of 90,000+ candidates", year: "2023" }, { title: "Best Paper Award", org: "Example Student Conference", year: "2025" }],
    skills: [{ category: "Languages", items: "Python, Java, C++, SQL" }, { category: "Web", items: ["React", "Node.js", "FastAPI"] }, { category: "Tools", items: "Git, Linux, Docker" }],
  },
};
student.main = {
  name: "Asha Rao",
  education: [
    { institution: "Example Institute of Technology", degree: "B.Tech in Computer Science and Engineering", dates: "2023 - 2027" },
    { institution: "Example Junior College", degree: "Class XII", location: "95.2%", dates: "2021 - 23" },
    { institution: "Example High School", degree: "Class X", location: "98%", dates: "2020 - 21" }],
  experience: student.tailored.experience.map(({ dates, ...e }) => ({ ...e, dates })),
  projects: [
    { name: "Campus Map: Find a Free Room", context: "React, Node.js, PostgreSQL", dates: "", bullets: ["Shows which rooms are free right now from the timetable.", "Used by 300 students in the first month."] },
    { name: "Invoice Maker", context: "Python, Tkinter", dates: "2024", bullets: ["Makes tax invoices for a small shop."] }],
  awards: [{ title: "Example Entrance Test 2023: State Rank 412 out of 90,000+ candidates", year: "2023" }, { title: "Best Paper Award: Example Student Conference", year: "2025" }],
  skills: student.tailored.skills,
  certifications: student.tailored.certifications,
  sections: [
    { title: "Research", entries: [
      { name: "Crop Disease Detection on Small Boards", context: "Example Institute of Technology, TensorFlow Lite", dates: "2026", bullets: ["Trained a small image model that runs without a network, e.g. in a field.", "Led the invention disclosure; patent filed."] },
      { name: "Reading Number Plates in Rain", context: "", dates: "Aug 2025 - Present", bullets: ["Developing a computer vision system for wet roads."] }] },
    { title: "Positions of Responsibility", entries: [
      { name: "Student Lead, Example Coding Club", context: "", dates: "2026", bullets: ["Led weekly sessions for 60 members.", "Ran the first inter-college contest."] },
      { name: "Organiser, Example Tech Week", context: "", dates: "2025", bullets: ["5-day event, March 3 to 7: 40 participants from 9 colleges."] }] }],
};

const job = (company, role, place, dates, bullets) => ({ company, role, location: place, dates, bullets });
const long = {
  profile: { candidate: { full_name: "Asha Rao", title: "Principal Engineer, Payments", phone: "+1 555 010 0100", email: "asha.venkataraman.rao.professional@mail.engineering.example.com", linkedin: "linkedin.com/in/asha-rao-principal-engineer-payments-platforms-example", github: "https://github.com/asharao-payments-example/", portfolio_url: "https://asha-rao-writes-about-payments.example.com/notes" } },
  tailored: {
    experience: [
      job("Example Payments International Private Limited", "Principal Engineer and Technical Lead, Cross-Border Settlement, Reconciliation and Ledger Platforms", "Singapore", "January 2021 - Present", [
        "Own the ledger that settles payments for 14 countries; it has not lost an entry since launch.",
        "Moved 220 services from a shared database to one each, with no planned downtime and a way back at every step of the move, over nineteen months.",
        "Set the review rules three teams of engineers now follow, and wrote the course every new engineer takes in the first week.",
        "Cut the cost of a settlement run by **41 percent** by batching the writes."]),
      job("Example Bank", "Senior Software Engineer", "Bengaluru, India", "Mar 2016 - Dec 2020", [
        "Built the fraud rules engine that checks each card payment in under 80 ms.",
        "Ran the on-call rota for the card systems and halved the pages per week.",
        "Mentored 6 engineers; 4 now lead teams of their own."]),
      job("Example Retail Systems", "Software Engineer", "Pune, India", "Jul 2012 - Feb 2016", [
        "Wrote the stock service behind 300 stores.", "Replaced a nightly file copy with events, so shops see stock changes within a minute."])],
    skills: [{ category: "Languages", items: "Go, Java, Kotlin, Python, SQL" }, { items: "PostgreSQL, Kafka, Redis, Kubernetes, Terraform, AWS, Google Cloud, gRPC, Prometheus, Grafana, OpenTelemetry, Jenkins, GitHub Actions, Bazel" }],
    certifications: [{ title: "Example Certified Solutions Architect for Large Payment Systems in Regulated Markets, Professional Level", org: "Example Cloud Training and Certification", year: "2023", url: "https://example.org/certificates/a/very/long/address/that/goes/on/0123456789" }, { title: "Example Scrum Course", org: "Example Institute", year: "2019" }],
    awards: [{ title: "Example Engineering Prize for the settlement platform that kept running through the longest network outage the region has had", org: "Example Payments", year: "2022" }],
  },
};
long.cv = `# Asha Rao\n\n## Experience\n\n${long.tailored.experience.map((e) => `### ${e.company} -- ${e.location}\n\n**${e.role}**\n${e.dates}\n\n${e.bullets.map((b) => `- ${b}`).join("\n")}\n`).join("\n")}\n## Volunteering\n\n- **Weekend Mentor, Example Code School for Working Parents and Returning Professionals in South East Asia and Oceania** (2020 - 2024) -- Taught Python to 25 adults over four years.\n\n## Languages\n\n- English (fluent)\n- Hindi (native)\n\n## Skills\n\n${long.tailored.skills.map((k) => `- ${k.items}`).join("\n")}\n\n## Certifications\n\n${long.tailored.certifications.map((x) => `- ${x.title} (${x.org}) (${x.year})`).join("\n")}\n\n## Awards\n\n${long.tailored.awards.map((x) => `- ${x.title}, ${x.org} (${x.year})`).join("\n")}\n`;

const signs = {
  profile: { candidate: { full_name: "Ásha Ráo-Škvorecký", phone: "+91 (90000) 00000", email: "asha_rao+jobs@mail_server.example.com", linkedin: "linkedin.com/in/asha-r%C3%A1o", github: "asha-rao", portfolio_url: "https://example.edu/~asha_rao/index.html?a=1&b=2#top" } },
  tailored: {
    experience: [job("R&D #1 {Labs} 100%", "Engineer_II ~ C# / C++ & F# <core> | ^infra \\ tools", "", "2020 – 2022", [
      "Saved $5,000 & ₹3,00,000 (≈ 12%) with a_b_c {x} ~40 people, x^2 and C:\\temp\\new_file #7.",
      "[Internal] Moved “smart quotes”, ‘single’ ones, \"straight\" ones and it's fine → p99 < 100 ms > 50 ms | done.",
      "Wrote café, naïve, Zürich, Łódź, Señor, Çelik, Dvořák, Đorđe, Straße, Ærø, İzmir and ế in one line…",
      "Used 25 °C ± 2, 3 × 4, 10⁻⁹, H₂O, µm, Ω, α, β, ½, ™, ®, ©, €20, £30, ✓, ★, • and 🚀.",
      "Ran `git push --force` and `npm_run` on /very/long/path/that/never/ends/without/any/space/in/it/at/all/because/it/is/a/path/to/a/file/deep/inside/a/tree/of/folders/named_by_nobody.tar.gz once.",
      "Kept a\u00a0fixed space, a zero\u200bwidth one, 5 % and 50% apart, and आशा as written."])],
    projects: [{ name: "100% *Pure* & _Simple_ {v1.2}", url: "https://example.com/a_b/c%20d?x=1&y=2#part~1", tech: "C#, F#, .NET, TeX $x$", description: "Works at 3.5% loss, e.g. on Node.js v1.2. See https://example.com/docs/a_very_long_page_name?with=query&and=more#anchor for more." }],
    education: [{ title: "B.Sc. (Hons.) Maths & Physics", org: "Université de Montréal", year: "2016–2020", description: "CGPA: 9.1/10" }],
    certifications: [{ title: "50% Off & More #1", org: "A_B {C}", year: "2024", url: "https://example.com/é?q=a b&c=50%25" }],
    awards: [{ title: "1st Prize: R&D_Expo #4", year: "2021" }],
    skills: [{ category: "C#/F#", items: "C#, F#, C++, R&D_tools, 100% {braces}, <xml>, a|b, x^y, ~tilde" }],
  },
};
signs.cv = `# Ásha Ráo-Škvorecký\n\n## Résumé notes & more\n\n- **Déjà vu** (2021) -- Ran 5 & 6 at 7%.\n\n## Experience\n\n### ${signs.tailored.experience[0].company}\n\n**${signs.tailored.experience[0].role}**\n2020 – 2022\n\n${signs.tailored.experience[0].bullets.map((b) => `- ${b}`).join("\n")}\n\n## Projects\n\n- **${signs.tailored.projects[0].name}** -- ${signs.tailored.projects[0].tech}. ${signs.tailored.projects[0].description}\n\n## Education\n\n- B.Sc. (Hons.) Maths & Physics, Université de Montréal, CGPA: 9.1/10, 2016–2020\n\n## Skills\n\n- ${signs.tailored.skills[0].items}\n\n## Certifications\n\n- 50% Off & More #1 (A_B {C}) (2024)\n\n## Achievements\n\n- 1st Prize: R&D_Expo #4 (2021)\n`;

/** Hardly anything: one job, no education, no links. */
const plain = {
  profile: { candidate: { full_name: "Asha Rao", phone: "+91 90000 00000" } },
  tailored: { experience: [job("Example Stores", "Shop Manager", "", "2019 - Present", ["Run a shop with 12 staff.", "Trained 9 of them."])], skills: [{ items: "Stock, Rotas, Tally" }] },
  cv: "# Asha Rao\n\n## Experience\n\n### Example Stores\n\n**Shop Manager**\n2019 - Present\n\n- Run a shop with 12 staff.\n- Trained 9 of them.\n\n## Skills\n\n- Stock, Rotas, Tally\n",
};

/** Links of every sort, and a hackathon win the AI gave as an award. */
const links = {
  profile,
  tailored: {
    projects: [{ name: "Library System", tech: "ASP.NET, C#", description: "Lends books to 200 readers.", bullets: ["Sends a note on Jan. 5 and Feb. 5."] }],
    certifications: [{ title: "Example Java Course", org: "Example Academy", year: "2024" }],
    awards: [{ title: "First Prize: Example River Hackathon", year: "2025" }, { title: "Best Talk", org: "Example Day", year: "2023" }],
    skills: [{ category: "Languages", items: "Java, C#" }],
  },
  cv: "# Asha Rao\n\n## Projects\n\n- **Library System** (ASP.NET, C#) -- Lends books to 200 readers. Sends a note on Jan. 5 and Feb. 5.\n\n## Publications\n\n- **Rain Notes** (2023) -- Measured rain in ten towns, see [the data](https://doi.org/10.1016/S0140-6736(20)30183-5). Wrote the guide. https://doi.org/10.1016/S0140-6736(20)30184-7\n\n## Hackathons\n\n- **Example River Hackathon** (2025) -- Built a flood warning map in 24 hours. First Prize.\n\n## Volunteering\n\n**Driver, Example Food Bank** (2022 - 2023)\n\n- Drove a van on Sundays.\n- Packed boxes.\n\n## Writing\n\n- **Example Blog** (2024) -- Notes on databases. [Site](https://blog.example.com) [Code](https://github.com/asharao-example/blog)\n\n## Certifications\n\n- **Example Java Course** (Example Academy) (2024) https://example.org/c/1 https://example.org/c/2\n\n## Awards\n\n- **Best Talk**, Example Day (2023) [Proof](https://example.org/a/1) [Code](https://github.com/asharao-example/talk)\n\n## Skills\n\n- **Languages:** Java, C#\n",
};

const people = { student, long, signs, plain, links };
const make = (p, opts) => render(fromTailored(p.tailored, p), opts);

/* ===== Reading the .tex back ===== */

const body = (tex) => tex.slice(tex.indexOf("\\begin{document}"));
const headings = (tex) => [...tex.matchAll(/\\section\{(.+)\}/g)].map((m) => m[1]);
/** What the .tex says, as words with single spaces. */
const said = (tex) => wordsOf(body(tex)
  .replace(/\\(name|course|university|phone|emaild|website)\b/g, (_, k) => new RegExp(`\\\\newcommand\\{\\\\${k}\\}\\{(.*)\\}`).exec(tex)?.[1] ?? "")
  .replace(/\\(?:allowbreak|vphantom\{\.\}|sep|external|textbf|resume\w+|item|section|credential|atright)\s?/g, (m) => (/allow|vphan/.test(m) ? "" : " "))
  .replace(/\\text(?:asciitilde|asciicircum|backslash|less|greater|bar|quoteleft)\{\}/g, " ")
  .replace(/\\href\{(?:[^{}\\]|\\.)*\}/g, " ")
  .replace(/\\([%&#$_{}])/g, "$1"));
const wordsOf = (s) => ` ${s.normalize("NFC").replace(/\u200b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
/** Every string in a JSON value. */
const strings = (v) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.entries(v).filter(([k]) => k !== "url").flatMap(([, x]) => strings(x)) : []);
const nothingLost = (tex, input) => {
  const out = said(tex);
  const lost = strings(input).filter((s) => !/^https?:/.test(s)).filter((s) => !out.includes(wordsOf(s.replace(/https?:\/\/\S+/g, (u) => u.replace(/^https?:\/\//, "")).replace(/\*\*/g, ""))));
  // A title may be split in two around its date or its brackets, so words may move apart but never go.
  const gone = lost.flatMap((s) => wordsOf(s).trim().split(" ").filter((w) => w && !out.includes(` ${w} `)).map((w) => `${w}  (in: ${s.slice(0, 80)})`));
  assert.deepEqual(gone, []);
};

/* ===== Text only ===== */

await test("a tailored resume keeps the order of the template", () => {
  const tex = make(student);
  assert.deepEqual(headings(tex), ["Education", "Experience", "Research", "Projects", "Hackathons", "Technical Skills", "Positions of Responsibility", "Certifications", "Achievements"]);
  assert.ok(!/\{\{[A-Z]+\}\}/.test(tex), "a placeholder is left");
});
await test("the main resume has the same sections in the same order", () => {
  const tex = render(fromMain(student.main, student));
  assert.deepEqual(headings(tex), headings(make(student)));
  nothingLost(tex, student.main);
});
await test("no word of the tailored JSON is lost", () => {
  for (const [name, p] of Object.entries(people)) {
    const { summary, candidate, lang, page_format, ...rest } = p.tailored;
    try { nothingLost(make(p), rest); } catch (e) { e.message = `${name}: ${e.message}`; throw e; }
  }
});
await test("sections only cv.md has come word for word, comments stay out", () => {
  const tex = make(student);
  const lines = student.cv.split("\n");
  const from = (h) => lines.slice(lines.indexOf(h) + 1, lines.findIndex((l, i) => i > lines.indexOf(h) && l.startsWith("## "))).filter((l) => l.trim()).map((l) => l.replace(/https?:\S+$/, ""));
  nothingLost(tex, [...from("## Research"), ...from("## Positions of Responsibility"), ...from("## Hackathons")]);
  assert.ok(!/salary/.test(tex));
  assert.ok(!/Final year student/.test(tex), "the summary is not part of this template");
});
await test("the header has what the profile has", () => {
  const tex = make(student);
  assert.match(tex, /\\newcommand\{\\course\}\{B\.Tech in Computer Science and Engineering\}/);
  assert.match(tex, /\\newcommand\{\\university\}\{Example Institute of Technology\}/);
  assert.match(tex, /\\newcommand\{\\githubuser\}\{asharao-example\}/);
  assert.match(tex, /\\newcommand\{\\linkedinuser\}\{asha-rao-example\}/);
  assert.match(tex, /\\newcommand\{\\credlyurl\}\{https:\/\/www\.credly\.com\/users\/asha-rao-example\}/);
  assert.ok(!body(tex).includes("Pune, India"));
});
await test("a long header goes on tidy lines, a short one stays as the template has it", () => {
  const head = (p) => /\\small ([\s\S]*?)\\par\}/.exec(body(make(p)))[1].split("\\par\\vspace{2pt}").map((l) => l.trim());
  assert.equal(head(student).length, 2);
  const lines = head(long);
  assert.equal(lines.length, 4);
  assert.match(lines[3], /^\\href\{https:\/\/github\.com\/\\githubuser\}.*\\sep\n.*\\linkedinuser\}$/s);
});
await test("missing details leave no gap and no lonely separator", () => {
  const tex = make(plain);
  const head = /\\small ([\s\S]*?)\\par\}/.exec(body(tex))[1];
  assert.equal(head, "\\phone");
  assert.deepEqual(headings(tex), ["Experience", "Technical Skills"]);
  assert.ok(!/\\newcommand\{\\(?:emaild|website|githubuser|linkedinuser|credlyurl|course|university)\}/.test(tex));
  const none = render({ name: "Asha Rao" });
  assert.deepEqual(headings(none), []);
});
await test("links of projects, certifications and positions come from cv.md", () => {
  const c = fromTailored(student.tailored, student);
  assert.deepEqual(c.projects.map((p) => p.links), [["https://github.com/asharao-example/campus-map"], ["https://github.com/asharao-example/invoice-maker", "https://invoice.example.com/try"]]);
  assert.deepEqual(c.certifications.map((x) => x.url), ["https://www.credly.com/badges/1111-2222", "https://example.org/verify?id=7&name=asha%20rao", "https://example.org/c/EX12"]);
  assert.equal(c.certifications[2].issuer, "Example Academy; 1 credit; ID EX12");
  const por = c.sections.find((s) => s.kind === "por");
  assert.deepEqual(por.entries.map((e) => [e.name, e.dates, e.links.length]), [["Student Lead, Example Coding Club", "2026", 0], ["Organiser, Example Tech Week", "2025", 1]]);
  const tex = render(c);
  assert.match(tex, /\\resumeProject\{Invoice Maker\}\{Python, Tkinter\\sep\\href\{[^}]*invoice-maker\}\{\\faGithub\}\}\{\}\{\\href\{[^}]*\/try\}\{\\faLink\}\}/);
  assert.match(tex, /\\credential\{https:\/\/example\.org\/verify\?id=7\\&name=asha\\%20rao\}/);
});
await test("a short first part of a cv.md item is the small line, the rest are points", () => {
  const research = fromTailored(student.tailored, student).sections.find((s) => s.kind === "research").entries;
  assert.equal(research[0].context, "Example Institute of Technology, TensorFlow Lite");
  assert.deepEqual(research[0].bullets, ["Trained a small image model that runs without a network, e.g. in a field.", "Led the invention disclosure; **patent filed**."]);
  assert.deepEqual([research[1].context, research[1].dates, research[1].bullets.length], ["", "Aug 2025 -- Present", 1]);
});
await test("sentences are split only where they end", () => {
  assert.deepEqual(sentences("Uses Node.js v1.2, e.g. for 3.5% of calls. It was built by J. Rao at Example Inc. Pune. Done (see fig. 2. Yes) now! \"Good.\" Next"), ["Uses Node.js v1.2, e.g. for 3.5% of calls.", "It was built by J. Rao at Example Inc. Pune.", "Done (see fig. 2. Yes) now!", "\"Good.\"", "Next"]);
});
await test("bold stays rare: one short phrase in an entry, three in a resume", () => {
  const bullets = ["**One** and **two**.", "**three**."];
  const c = fromTailored({ experience: [job("A", "B", "", "", bullets), job("C", "D", "", "", ["**this one is far too long to stay bold** but **four** is not."]), job("E", "F", "", "", bullets), job("G", "H", "", "", bullets)], skills: [{ category: "**X**", items: "**Python**, SQL" }], projects: [{ name: "**P**", description: "**five**" }] }, {});
  const points = [...body(render(c)).matchAll(/\\item (.*)/g)].map((m) => m[1]).join("\n");
  assert.deepEqual([...points.matchAll(/\\textbf\{(.*?)\}/g)].map((m) => m[1]), ["One", "four", "One"]);
  assert.ok(!render(c).includes("**"));
  assert.match(points, /this one is far too long to stay bold but/);
  assert.match(render(c), /\\resumeSubItem\{X\}\{Python, SQL\}/);
});
await test("special characters are escaped", () => {
  const tex = make(signs);
  assert.ok(tex.includes("R\\&D \\#1 \\{Labs\\} 100\\%"));
  assert.ok(tex.includes("Engineer\\_II \\textasciitilde{} C\\# / C++ \\& F\\# \\textless{}core\\textgreater{} \\textbar{} \\textasciicircum{}infra \\textbackslash{} tools"));
  assert.ok(tex.includes("Saved \\$5,000 \\& ₹3,00,000"));
  assert.ok(tex.includes("\\item {}[Internal]"), "a point that starts with [ is not an option of \\item");
  assert.ok(tex.includes("git push -{}-force"));
  // Every character beyond ASCII has a line that says what to print for it.
  const known = new Set([...tex.matchAll(/\\sign\{([0-9A-F]+)\}/g)].map((m) => String.fromCodePoint(parseInt(m[1], 16))));
  const odd = [...new Set(body(tex))].filter((c) => c > "~" && !"“”‘’".includes(c) && !known.has(c));
  assert.deepEqual(odd, []);
  assert.ok(!/E00[012]|[\ue000-\uf8ff]/.test(tex), "a mark meant for the code itself is left");
  assert.match(tex, /\\sign\{20B9\}\{20B9\}\{Rs\.\\,\}/);
  assert.match(tex, /\\sign\{1F680\}\{D83DDE80\}/);
});
await test("a resume with plain letters only gets no extra lines", () => {
  assert.ok(!/\\sign|inputenc|fix-cm|linespread/.test(make(student)));
});
await test("fit and paper change only the lines after the preamble and the paper size", () => {
  const [a, b, c] = [0, 1, 2].map((fit) => make(student, { fit }));
  assert.ok(a !== b && b !== c);
  assert.equal(body(a), body(b));
  assert.equal(body(a), body(c));
  assert.match(make(student, { paper: "letter" }), /\\documentclass\[letterpaper,10pt\]/);
});
await test("hidden entries and other languages in cv.md are not printed twice or at all", () => {
  const cv = "# Asha Rao\n\n## Berufserfahrung\n\n### Beispiel GmbH -- Berlin\n\n**Ingenieurin**\n2020 - 2022\n\n- Baute Dinge.\n\n## Research\n\n### Secret Study\n<!-- visibility: hidden -->\n- Hidden work.\n\n### Open Study (2024)\n- Shown work.\n\n## Interests\n\nChess and long walks.\n";
  const tex = render(fromTailored({ experience: [job("Beispiel GmbH", "Ingenieurin", "Berlin", "2020 - 2022", ["Baute Dinge."])] }, { cv }));
  assert.deepEqual(headings(tex), ["Experience", "Research", "Interests"]);
  assert.ok(!/Secret|Hidden work/.test(tex));
  assert.match(tex, /\\resumeRole\{Open Study\}\n {2}\{\}\{\\footnotesize 2024\}\n\\begin\{details\}\n {2}\\item Shown work\./);
  assert.match(tex, /Chess and long walks\./);
});
await test("what the AI already placed is not repeated from cv.md", () => {
  const c = fromTailored({ experience: [job("Example Institute of Technology", "Research Intern: Crop Disease Detection on Small Boards", "", "2026", ["Trained a small image model."])] }, student);
  assert.deepEqual(c.sections.find((s) => s.kind === "research").entries.map((e) => e.name), ["Reading Number Plates in Rain"]);
});

/** The sections a tailoring finds in cv.md: { "Research": [entries] }. */
const own = (cv, words = {}, about = {}) => Object.fromEntries(fromTailored(words, { ...about, cv: `# Asha Rao\n\n${cv}\n` }).sections.map((s) => [s.title, s.entries]));
const times = (tex, text) => body(tex).split(text).length - 1;

await test("a cv.md without \"## \" headings still has its sections", () => {
  const cv = "Asha Rao\nPune, India\n\nEDUCATION\nB.Tech, Example Institute, 2023 - 2027\n\nWORK EXPERIENCE\nEXAMPLE LABS\nResearch Assistant\n2024 - 2025\nAchievements:\n• Cut the run time in half.\n\nRESEARCH\n• Crop Disease Detection (2026)\n\nTechnical Skills\nLanguages\nPython, SQL\n\nPositions of Responsibility\nStudent Lead, Example Coding Club\n2024 - 2025\n• Led 60 members.\nTreasurer, Example Tech Week\n• Kept the books.\n\nLanguages:\nEnglish, Hindi\n\nVOLUNTEERING\nExample Food Bank, driver\n";
  const words = { experience: [job("Example Labs", "Research Assistant", "", "2024 - 2025", ["Cut the run time in half."])], skills: [{ items: "Python, SQL" }] };
  const tex = render(fromTailored(words, { cv }));
  assert.deepEqual(headings(tex), ["Experience", "RESEARCH", "Technical Skills", "Positions of Responsibility", "VOLUNTEERING", "Languages"]);
  nothingLost(tex, ["Crop Disease Detection (2026)", "Student Lead, Example Coding Club", "2024 - 2025", "English, Hindi", "Example Food Bank, driver"]);
  assert.equal(times(tex, "\\resumeRole{Student Lead, Example Coding Club}"), 1);
  assert.equal(times(tex, "\\resumeRole{Treasurer, Example Tech Week}"), 1);
  assert.equal(times(tex, "Cut the run time"), 1);
  assert.equal(times(tex, "Python"), 1);
  // "# " for every heading, and **bold** ones.
  assert.deepEqual(fromTailored({}, { cv: "# Asha Rao\n\n# Education\n\nB.Tech\n\n# Beekeeping Notes\n\n- Kept two hives.\n" }).sections.map((s) => s.title), ["Beekeeping Notes"]);
  assert.deepEqual(fromTailored({}, { cv: "Asha Rao\n\n**Research**\n- Rain notes\n\n**Hobbies**\n- Chess\n" }).sections.map((s) => s.title), ["Research", "Hobbies"]);
});
await test("headings that only look like Education or a summary keep their section", () => {
  const cv = "## Additional Information\n\n- Can move to any city.\n\n## Academic Service\n\n- Reviewed papers for a student journal.\n\n## Coding Profiles\n\n- LeetCode: 400 solved\n\n## Language Proficiency\n\n- Hindi\n\n## Academic Background\n\n- Hidden here\n\n## Profile\n\n- Hidden too\n\n## Technical Proficiency\n\n- Hidden as well";
  assert.deepEqual(Object.keys(own(cv)), ["Additional Information", "Academic Service", "Coding Profiles", "Language Proficiency"]);
  // The main resume: entries without a title are kept too.
  const c = fromMain({ sections: [{ title: "More", entries: [{ name: "", context: "Since 2024", bullets: ["English (fluent)", "Hindi"] }] }] }, {});
  assert.deepEqual(c.sections[0].entries.map((e) => e.plain), ["Since 2024", "English (fluent)", "Hindi"]);
});
await test("a section of cv.md that only repeats Skills or the header is not printed again", () => {
  const words = { skills: [{ category: "Programming Languages", items: "Python, Java" }, { category: "Spoken", items: "English, Hindi" }] };
  const cv = "## Programs\n\n- **Languages:** Python, Java\n\n## Languages\n\nEnglish and Hindi\n\n## Contact\n\n- **Email:** asha.rao@example.com\n- Phone: +91 90000-00000\n- LinkedIn: https://linkedin.com/in/asha-rao-example\n- Location: Pune, India\n- Pager: 5550\n\n## Links\n\n- GitHub: https://github.com/asharao-example";
  const left = own(cv, words, { profile });
  assert.deepEqual(Object.keys(left), ["Contact"]);
  assert.deepEqual(left.Contact.map((e) => e.plain), ["Pager: 5550"]);
  // One new fact and the whole list stays; hobbies are not skills.
  const more = own("## Languages\n\n- English\n- Hindi (native)\n\n## Interests\n\n- Python\n\n## Teaching\n\n- **Taught:** Python, Java\n\n## Preferred Location\n\n- Pune, India", words, { profile });
  assert.deepEqual(Object.values(more).map((x) => x.length), [2, 1, 1, 1]);
  assert.deepEqual(fromMain({ ...words, sections: [{ title: "Languages", entries: [{ name: "English" }, { name: "Hindi" }] }] }, { cv: "# Asha Rao\n\n## Languages\n\n- English\n- Hindi\n" }).sections, []);
});
await test("a bold line with a list under it is a title with its points", () => {
  const { "Positions of Responsibility": por, Notes: notes } = own("## Positions of Responsibility\n\n**Student Lead, Example Coding Club** (2024 - 2025)\n\n- Led weekly sessions for 60 members.\n- Ran the first contest.\n**Treasurer**\nExample Tech Week, 2023\n- Kept the books.\n\n## Notes\n\n**Rust** is what I like to write on a quiet day.\n\n- Read a book on it.");
  assert.deepEqual(por.map((e) => [e.name, e.context, e.dates, e.bullets]), [["Student Lead, Example Coding Club", "", "2024 -- 2025", ["Led weekly sessions for 60 members.", "Ran the first contest."]], ["Treasurer", "Example Tech Week", "2023", ["Kept the books."]]]);
  assert.deepEqual(notes.map((e) => e.plain), ["**Rust** is what I like to write on a quiet day.", "Read a book on it."]);
});
await test("links keep their place, tool names are not links", () => {
  const { Volunteering: vol, Research: papers, Writing: blog } = own("## Volunteering\n\n- Speaker at [Example Meetup](https://meetup.example.com) in 2023, on caches.\n\n## Research\n\n- Rao A., [Crop Notes](https://doi.org/10.1016/S0140-6736(20)30183-5), Example Journal (2024)\n- **Rain Notes** (2023) -- Measured rain. https://doi.org/10.1016/S0140-6736(20)30183-5\n\n## Writing\n\n- **Example Blog** (2024) -- Notes on databases. [Site](https://blog.example.com) [Code](https://github.com/asharao-example/blog)");
  assert.deepEqual([vol[0].name, vol[0].links], ["Speaker at Example Meetup in 2023, on caches.", ["https://meetup.example.com"]]);
  const doi = "https://doi.org/10.1016/S0140-6736(20)30183-5";
  assert.deepEqual(papers.map((e) => [e.name, e.dates, e.links]), [["Rao A., Crop Notes, Example Journal", "2024", [doi]], ["Rain Notes", "2023", [doi]]]);
  assert.match(render({ projects: [{ name: "P", context: "", dates: "", links: [], bullets: [`See ${doi}, or [this](${doi}) (${doi}).`] }] }).replaceAll("\\allowbreak ", ""), /See \\href\{(\S+\(20\)30183-5)\}\{[^}]*30183-5\}, or \\href\{\1\}\{this\} \(\\href\{\1\}\{[^}]*30183-5\}\)\./);
  const tex = render({ sections: [{ title: "Writing", kind: "other", entries: blog }] });
  for (const u of ["https://blog.example.com", "https://github.com/asharao-example/blog"]) assert.equal(times(tex, `\\href{${u}}`), 1, u);

  const cv = "# Asha Rao\n\n## Projects\n\n- **Library System** (ASP.NET, C#, SQL Server) -- Lends books.\n- **Chat Room** (Socket.io) -- Sends messages.\n- **Tiny Site** (campusmap.example.dev) -- Shows rooms.\n- Shop Helper (Booking.com, 2024) -- Books rooms.\n";
  const c = fromMain({}, { cv });
  assert.deepEqual(c.projects.map((e) => [e.name, e.context, e.links]), [["Library System", "ASP.NET, C#, SQL Server", []], ["Chat Room", "Socket.io", []], ["Tiny Site", "", ["campusmap.example.dev"]], ["Shop Helper", "Booking.com", []]]);
});
await test("every link of a certification or an award is on the page", () => {
  const cv = "# Asha Rao\n\n## Certifications\n\n- **Example Java Course** (2024) https://example.org/c/1 https://example.org/c/2\n\n## Awards\n\n- **Best Talk** (2023) [Proof](https://example.org/a/1) [Code](https://github.com/asharao-example/talk)\n";
  for (const c of [fromTailored({ certifications: [{ title: "Example Java Course" }], awards: [{ title: "Best Talk" }] }, { cv }), fromMain({}, { cv })]) {
    const tex = render(c);
    for (const u of ["example.org/c/1", "example.org/c/2", "example.org/a/1", "github.com/asharao-example/talk"]) assert.equal(times(tex, `{https://${u}}`), 1, u);
  }
});
await test("a full stop after Rs., a month or max. ends no sentence before a number", () => {
  assert.deepEqual(sentences("Handles Rs. 5,00,000 a day. Ran from Jan. 2024 to Sept. 2025 with max. 40 users. It took 5 min. Built in Dec. Used daily."), ["Handles Rs. 5,00,000 a day.", "Ran from Jan. 2024 to Sept. 2025 with max. 40 users.", "It took 5 min.", "Built in Dec.", "Used daily."]);
});
await test("a hackathon win stands once, with everything both say", () => {
  const cv = "# Asha Rao\n\n## Hackathons\n\n- **Example River Hackathon** (2025) -- Built a flood warning map in 24 hours.\n- **Example Sea Hackathon** (2024) -- Took the first prize with a tide clock.\n";
  for (const awards of [[{ title: "First Prize: Example River Hackathon", year: "2025" }], [{ title: "First Prize", org: "Example River Hackathon", url: "https://example.org/win" }]]) for (const from of [fromTailored, fromMain]) {
    const tex = render(from({ awards: [...awards, { title: "First Prize", org: "Example Sea Hackathon" }, { title: "Best Paper", org: "Example Day" }] }, { cv }));
    assert.deepEqual(["Example River Hackathon", "Example Sea Hackathon", "First Prize", "flood warning map", "first prize with a tide clock", "Best Paper"].map((t) => times(tex, t)), [1, 1, 1, 1, 1, 1]);
    assert.equal(times(tex, "https://example.org/win"), awards[0].url ? 1 : 0);
  }
});
await test("a company in Experience hides only the same job in the other sections", () => {
  const at = "Example Institute of Technology";
  const cv = `## Volunteering\n\n### ${at} -- Pune\n\n**Maths Tutor**\n2023\n\n- Taught 12 children.\n\n## Teaching\n\n- **${at}** (2023) -- Teaching assistant for Algorithms.\n\n## Research Experience\n\n### ${at} -- Pune\n\n**Research Assistant**\n2024\n\n- Measured rain.`;
  const experience = [job(at, "Research Assistant", "Pune", "2024", ["Measured rain."])];
  assert.deepEqual(Object.keys(own(cv, { experience })), ["Volunteering", "Teaching"]);
  assert.deepEqual(fromMain({ experience }, { cv: `# Asha Rao\n\n${cv}\n` }).sections.map((s) => s.title), ["Volunteering", "Teaching"]);
});
await test("a project with a description and points shows both, once", () => {
  const [a, b] = fromTailored({ projects: [
    { name: "Campus Map", description: "Shows which rooms are free right now. Used by 300 students.", bullets: ["Used by 300 students in a month."] },
    { name: "Invoice Maker", description: "Makes tax invoices.", bullets: ["Makes tax invoices."] }] }, {}).projects;
  assert.deepEqual([a.bullets, b.bullets], [["Shows which rooms are free right now.", "Used by 300 students in a month."], ["Makes tax invoices."]]);
});
await test("letters the template can't print are counted", () => {
  assert.deepEqual(unprintable(make(student)).missing, 0);
  assert.ok(unprintable(make(student)).letters > 1000);
  assert.deepEqual(unprintable(render({ name: "Анна é", experience: [{ name: "हिन्दी", context: "", dates: "", links: ["https://example.org/abc"], bullets: ["Wrote α and ñ."] }] })), { missing: 10, letters: 21 + "Experience".length });
});

/* ===== The fact check and real PDFs ===== */

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "jobdesk-one-page-"));
process.on("exit", () => fs.rmSync(temp, { recursive: true, force: true }));
const { runLatexFactGate } = await import(pathToFileURL(path.join(app, "career-ops", "generate-latex.mjs")).href);
const factCheck = async (name, tex) => {
  const root = path.join(temp, `data-${name}`);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "cv.md"), people[name].cv);
  return runLatexFactGate(tex, { root, label: `${name}.tex` });
};
for (const name of Object.keys(people)) await test(`career-ops' fact check lets it through: ${name}`, async () => {
  const r = await factCheck(name, make(people[name]));
  assert.notEqual(r.verdict, "block", String(r.reason));
});
await test("the fact check does not read a point and the next heading as one claim", async () => {
  const points = ["Grew sales in 2024", "Ran 3 live labs", "Made forms using React and Node.js", "Joined Example Corp", "Wrote guides for one hundred shops", "Shipped it in 2023."];
  const p = {
    education: [{ title: "B.Tech in Computing", org: "Example Institute", year: "2023 - 2027" }],
    projects: points.map((x, i) => ({ name: `Projects Board ${"ABCDEF"[i]}`, tech: "Python", bullets: [x] })),
    certifications: [{ title: "Course on Testing using Fieldmark Studio", year: "2024" }, { title: "Cloud Basics", year: "2025" }],
    awards: [{ title: "Best Paper Award", year: "2023" }],
  };
  people.points = { cv: `# Asha Rao\n\n## Education\n\n- B.Tech in Computing, Example Institute, 2023 - 2027\n\n## Projects\n\n${p.projects.map((x) => `- **${x.name}** -- Python. ${x.bullets[0]}`).join("\n")}\n\n## Certifications\n\n- Course on Testing using Fieldmark Studio (2024)\n- Cloud Basics (2025)\n\n## Awards\n\n- Best Paper Award (2023)\n` };
  const r = await factCheck("points", render(fromTailored(p, people.points)));
  delete people.points;
  assert.notEqual(r.verdict, "block", String(r.reason));
});
await test("the fact check still stops an invented tool", async () => {
  const bad = structuredClone(student.tailored);
  bad.certifications[1].title = "Hands-on Workshop: Antenna Design using Kubernetes";
  assert.equal((await factCheck("student", render(fromTailored(bad, student)))).verdict, "block");
});

if (arg("--latex")) {
  const dir = keep ? path.resolve(keep) : temp;
  fs.mkdirSync(dir, { recursive: true });
  const pages = { student: 1, long: 1, signs: 1, plain: 1, links: 1 };
  const words = {
    student: ["GitHub asharao-example", "LinkedIn asha-rao-example", "patent filed", "Fieldmark Studio", "Example River Hackathon", "State Rank 412"],
    long: ["Cross-Border Settlement", "Weekend Mentor", "Hindi (native)", "asha.venkataraman.rao.professional@mail.engineering.example.com"],
    signs: ["asha_rao+jobs@mail_server.example.com", "café", "Zürich", "Łódź", "₹3,00,000", "C:\\temp\\new_file", "<core>", "R&D #1 {Labs} 100%", "~40 people", "x^2"],
    plain: ["Shop Manager", "Stock, Rotas, Tally"],
    links: ["Driver, Example Food Bank", "flood warning map", "Library System", "Example Java Course", "Example Blog"],
  };
  const jobs = Object.keys(people).filter((n) => !only || n === only).map((n) => [n, make(people[n])]);
  if (!only || only === "tight") jobs.push(["tight", make(student, { fit: 2 })]);
  // Without the icon package the template prints words instead.
  if (!only || only === "noicons") jobs.push(["noicons", make(student).replace("\\IfFileExists{fontawesome5.sty}", "\\IfFileExists{no-such-package.sty}")]);
  for (const [name, tex] of jobs) await test(`pdfLaTeX makes it: ${name}`, async () => {
    fs.writeFileSync(path.join(dir, `${name}.tex`), tex);
    await run("pdflatex", ["-no-shell-escape", "-interaction=nonstopmode", `-output-directory=${dir}`, path.join(dir, `${name}.tex`)], { cwd: dir, timeout: 110_000, maxBuffer: 16 << 20, env: { ...process.env, max_print_line: "1000" } }).catch(() => {});
    const log = fs.readFileSync(path.join(dir, `${name}.log`), "latin1");
    assert.deepEqual(log.split(/\r?\n/).filter((l) => /^!/.test(l)), []);
    const over = [...log.matchAll(/Overfull \\hbox \(([\d.]+)pt too wide\)[^\n]*/g)].filter((m) => Number(m[1]) > 5).map((m) => m[0]);
    assert.deepEqual(over, []);
    assert.ok(!/Missing character/.test(log), "a character is missing in the PDF");
    assert.ok(!/\.pk\b|mktexpk|makepk/i.test(log), "a font was drawn as pictures");
    assert.equal(Number(/Output written on .*?\((\d+) page/s.exec(log)?.[1]), pages[name] ?? 1);
    const { stdout } = await run("pdftotext", ["-enc", "UTF-8", path.join(dir, `${name}.pdf`), "-"], { maxBuffer: 8 << 20 });
    const text = stdout.replace(/\s+/g, " ");
    for (const w of words[name] ?? []) assert.ok(text.replace(/ /g, "").includes(w.replace(/ /g, "")), `"${w}" cannot be read in the PDF`);
  });
}

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exitCode = failed ? 1 : 0;
