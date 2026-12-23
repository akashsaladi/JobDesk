#!/usr/bin/env node
// Makes the pictures the app shows when it asks which resume template to use: the first page
// of a made-up student's resume in each built-in template, as src/assets/templates/<id>.png.
// The resumes come from the engine itself (its "tailored" action) in a throwaway folder, so a
// picture always shows what the template really makes. No AI is asked.
//
//   node scripts/template-previews.mjs one-page         one template (about 15 seconds)
//   node scripts/template-previews.mjs                  every template, one after the other
//   node scripts/template-previews.mjs --list           only their ids
//   node scripts/template-previews.mjs one-page --keep <folder>   keep the PDF there too
//
// Run it again when a template changes. It needs `npm run engine:deps` once, Chrome or Edge,
// and pdfLaTeX for the LaTeX templates.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";

const app = path.resolve(import.meta.dirname, "..");
const code = path.join(app, "career-ops");
const out = path.join(app, "src", "assets", "templates");
const WIDTH = 480;
const COLORS = 16;
// The same browser prints the web page templates and draws the pictures.
const BROWSER = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find((p) => p && fs.existsSync(p));
if (!BROWSER) { console.log("Chrome or Edge is needed to draw the pictures (or set CHROME_PATH)."); process.exit(1); }

const args = process.argv.slice(2);
const keep = args.includes("--keep") ? args.splice(args.indexOf("--keep"), 2)[1] : null;
const only = args.filter((a) => !a.startsWith("--"));
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
/** Nothing here may wait for ever: it would leave a hidden browser running. */
const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what} took more than ${ms / 1000} seconds`)), ms); })]).finally(() => clearTimeout(t)); };

/* ===== The made-up person ===== */

const link = (display) => ({ url: `https://${display}`, display });
const WORDS = {
  lang: "en", page_format: "a4",
  candidate: {
    name: "Asha Rao", title: "Computer Science Student", phone: "+91 90000 00000", email: "asha.rao@example.com", location: "Pune, India",
    linkedin: link("linkedin.com/in/asha-rao-example"), github: link("github.com/asharao-example"), portfolio: link("asha.example.com"),
  },
  summary: "Final year Computer Science student who builds web apps and data tools in Python and TypeScript. Interned with two teams and runs the coding club at college.",
  competencies: ["Web development", "REST APIs", "SQL", "Automated testing", "Data analysis", "Docker"],
  experience: [
    { company: "Example Labs", role: "Software Engineering Intern", location: "Pune", dates: "May 2025 - Jul 2025", bullets: [
      "Built a stock counter in Django and PostgreSQL that **40 shops** use every day.",
      "Cut the nightly report from 18 minutes to 4 by rewriting its slowest queries.",
      "Wrote the tests and the setup guide that the next interns started from.",
    ] },
    { company: "Sample Retail", role: "Data Intern", location: "Pune", dates: "May 2024 - Jul 2024", bullets: [
      "Cleaned two years of sales records and drew the weekly charts the store managers read.",
      "Moved three spreadsheets into one Python script that runs every Monday.",
    ] },
    { company: "Example University", role: "Research Assistant, Rain Records", location: "Pune", dates: "Jan 2024 - Apr 2024", bullets: [
      "Compared ten years of rain records from 12 stations and marked the gaps that change monthly totals.",
    ] },
  ],
  projects: [
    { name: "Bus Buddy", url: "https://github.com/asharao-example/bus-buddy", demo: "https://bus.example.com", tech: "React, TypeScript, Node.js", description: "Shows when the next campus bus arrives, from the phones of the people on it. Keeps the last known times when the network drops." },
    { name: "Leaf Check", url: "https://github.com/asharao-example/leaf-check", tech: "PyTorch, OpenCV", description: "Names 9 leaf diseases from a photo, with **91% accuracy** on 1,200 test pictures." },
    { name: "Lab Booker", url: "https://github.com/asharao-example/lab-booker", tech: "Flask, SQLite", description: "Lets students book a lab computer and frees the seat when nobody comes within 15 minutes." },
    { name: "Split Fair", url: "https://github.com/asharao-example/split-fair", tech: "Kotlin, Android", description: "Works out who owes whom after a trip, without an account or the internet." },
  ],
  education: [
    { title: "B.Tech in Computer Science", org: "Example University", year: "2022 - 2026", description: "CGPA 8.7/10" },
    { title: "Class XII", org: "Example Junior College", year: "2020 - 2022", description: "92.4%" },
    { title: "Class X", org: "Example Public School", year: "2019 - 2020", description: "94.2%" },
  ],
  certifications: [
    { title: "Python for Data Analysis", org: "Example Academy", year: "2025", url: "https://example.com/certificates/1" },
    { title: "SQL in Practice", org: "Example Academy", year: "2024", url: "https://example.com/certificates/2" },
    { title: "Cloud Basics", org: "Sample Institute", year: "2024", url: "https://example.com/certificates/3" },
    { title: "Machine Learning Workshop", org: "Example University", year: "2023", url: "https://example.com/certificates/4" },
  ],
  awards: [
    { title: "Campus Hackathon: First place among 64 teams", year: "2025" },
    { title: "State Maths Contest: Rank 23", year: "2021" },
  ],
  skills: [
    { category: "Languages", items: "Python, TypeScript, SQL, Java, Kotlin" },
    { category: "Data and ML", items: "Pandas, scikit-learn, PyTorch, OpenCV" },
    { category: "Web Development", items: "React, Django, Flask, Node.js" },
    { category: "Databases and Tools", items: "PostgreSQL, SQLite, Git, Docker, Linux" },
    { category: "CS Fundamentals", items: "Data Structures, Operating Systems, Networks" },
  ],
};

// Templates with more space get a shorter resume, so that it stays on one page and the picture
// shows every section. The number is how much is left out, up to 3.
const SHORTER = { classic: 1, "web-leadership": 1, "web-executive": 2, "web-modern": 2, "web-ats": 3, "web-standard": 3, "web-zh-minimal": 3 };
function wordsFor(id) {
  const n = SHORTER[id] ?? 0;
  const less = (list, by) => list.slice(0, list.length - by[n]);
  return {
    ...WORDS, experience: less(WORDS.experience, [0, 0, 1, 1]).map((x) => (n > 2 ? { ...x, bullets: x.bullets.slice(0, 2) } : x)),
    projects: less(WORDS.projects, [0, 1, 2, 2]), education: less(WORDS.education, [0, 1, 2, 2]),
    certifications: less(WORDS.certifications, [0, 1, 2, 3]), awards: less(WORDS.awards, [0, 1, 1, 1]), skills: less(WORDS.skills, [0, 0, 2, 3]),
  };
}

/** The same person as cv.md, which the engine checks every resume against. */
function cvText({ candidate: c, ...w }) {
  const part = (title, lines) => `## ${title}\n\n${lines.join("\n")}\n`;
  return [
    `# ${c.name}\n\n**Credly:** https://example.com/badges/asha-rao\n`,
    part("Professional Summary", [w.summary]),
    part("Education", w.education.map((e) => `- **${e.title}**, ${e.org}, ${e.year}, ${e.description}`)),
    part("Experience", w.experience.map((e) => `### ${e.company} -- ${e.location}\n\n**${e.role}**\n${e.dates}\n\n${e.bullets.map((b) => `- ${b.replaceAll("**", "")}`).join("\n")}\n`)),
    part("Projects", w.projects.map((p) => `- **${p.name}** -- ${p.tech}. ${p.description.replaceAll("**", "")} ${p.url}${p.demo ? ` ${p.demo}` : ""}`)),
    part("Skills", w.skills.map((k) => `- **${k.category}:** ${k.items}`)),
    part("Core Competencies", w.competencies.map((k) => `- ${k}`)),
    // The One page and Classic templates take this from cv.md; the web page ones have no place for it.
    part("Positions of Responsibility", [
      "- **President, Coding Club** (2025) -- Leads a team of 12 and runs a weekly practice evening for 80 students.",
      "- **Volunteer Teacher, Weekend School** (2024) -- Taught basic computing to 30 school children. https://example.com/weekend-school",
    ]),
    part("Certifications", w.certifications.map((x) => `- **${x.title}** (${x.year}) -- ${x.org}. ${x.url}`)),
    part("Achievements", w.awards.map((x) => `- **${x.title}** (${x.year})`)),
  ].join("\n");
}

/** Their folder, with one job whose resume text is there already. */
function person(at, words) {
  const c = words.candidate;
  put(path.join(at, "cv.md"), cvText(words));
  put(path.join(at, "config", "profile.yml"), `candidate:\n  full_name: "${c.name}"\n  title: "${c.title}"\n  email: "${c.email}"\n  phone: "${c.phone}"\n  location: "${c.location}"\n  linkedin: "${c.linkedin.display}"\n  github: "${c.github.display}"\n  portfolio_url: "${c.portfolio.url}"\n`);
  put(path.join(at, "data", "applications.md"), "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | Notes |\n|---|------|---------|------|-------|--------|-----|--------|-------|\n| 1 | 2026-01-05 | Acme | Software Engineer | 4.2/5 | Evaluated | ✅ | [001](../reports/001-acme-2026-01-05.md) | |\n");
  put(path.join(at, "reports", "001-acme-2026-01-05.md"), "# Acme - Software Engineer\n\n**Score:** 4.2/5\n");
  put(path.join(at, "output", "latex", "content", "001.json"), JSON.stringify({ savedAt: Date.now(), report: "001", payload: words }, null, 1));
}

/* ===== The engine ===== */

function engine(at) {
  // career-ops leaves its printing browser open for half an hour. The last setting makes it
  // print without that one, so nothing stays behind.
  const env = { ...process.env, CAREER_OPS_CODE_ROOT: code, CAREER_OPS_ROOT: at, PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: BROWSER, CAREER_OPS_PDF_SERVER_PROCESS: "1" };
  const child = spawn(process.execPath, ["--no-warnings", path.join(app, "engine", "bridge.mjs")], { env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const waiting = new Map();
  let errors = "", nextId = 1;
  child.stderr.on("data", (d) => { errors = (errors + d).slice(-3000); });
  const failAll = (why) => { for (const w of waiting.values()) w.reject(new Error(`${why}\n${errors}`)); waiting.clear(); };
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    const m = JSON.parse(l);
    if (m.fatal) return failAll(m.fatal);
    if (m.event || !waiting.has(m.id)) return;
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve(m.json);
  });
  child.on("exit", (c) => failAll(`The engine stopped (${c}).`));
  child.on("error", (e) => failAll(e.message));
  return {
    ask: (action, more = {}) => within(120_000, action, new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ id, latex: { action, ...more } }) + "\n"); })),
    stop: () => new Promise((r) => { if (child.exitCode !== null || child.signalCode) return r(); child.on("exit", r); child.stdin.end(); setTimeout(() => child.kill(), 4000).unref(); }),
  };
}

/* ===== PDF -> picture ===== */

/** A hidden browser that draws the first page of a PDF with pdf.js. */
async function painter() {
  const { chromium } = createRequire(path.join(code, "package.json"))("playwright");
  const server = await chromium.launchServer({ headless: true, executablePath: BROWSER });
  const page = await (await chromium.connect(server.wsEndpoint())).newPage();
  // Nothing listens on this address: every request is answered here.
  const library = path.join(code, "node_modules", "pdfjs-dist", "build");
  await page.route("**/*", (route) => {
    const file = new URL(route.request().url()).pathname.slice(1);
    if (!file) return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Preview</title>" });
    return /^pdf(?:\.worker)?\.min\.mjs$/.test(file) ? route.fulfill({ contentType: "text/javascript", body: fs.readFileSync(path.join(library, file)) }) : route.abort();
  });
  await page.goto("http://localhost/");
  return {
    /** { width, height, pages, rgba } of page 1. Drawn four times as large, then made smaller, so thin letters stay even. */
    draw: async (pdf) => {
      const r = await within(60_000, "Drawing the page", page.evaluate(async ({ data, width }) => {
        const [lib, worker] = await Promise.all([import("/pdf.min.mjs"), import("/pdf.worker.min.mjs")]);
        globalThis.pdfjsWorker = worker;
        const task = lib.getDocument({ data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) });
        const doc = await task.promise;
        const first = await doc.getPage(1);
        const by = 4, height = Math.round(width * first.view[3] / first.view[2]);
        const canvas = Object.assign(document.createElement("canvas"), { width: width * by, height: height * by });
        const context = canvas.getContext("2d", { willReadFrequently: true });
        await first.render({ canvas, canvasContext: context, viewport: first.getViewport({ scale: width * by / first.view[2] }), background: "#fff" }).promise;
        const big = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const small = new Uint8Array(width * height * 3);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) sum += big[((y * by + j) * canvas.width + x * by + i) * 4 + c];
          small[(y * width + x) * 3 + c] = Math.round(sum / (by * by));
        }
        let text = "";
        for (let i = 0; i < small.length; i += 30_000) text += String.fromCharCode(...small.subarray(i, i + 30_000));
        const pages = doc.numPages;
        await task.destroy();
        return { width, height, pages, rgb: btoa(text) };
      }, { data: fs.readFileSync(pdf).toString("base64"), width: WIDTH }));
      return { ...r, rgb: Buffer.from(r.rgb, "base64") };
    },
    // It has nothing to save, and closing it politely can take minutes.
    stop: () => server.kill(),
  };
}

/** The few colours that show a picture best: white, and the middle of each group of similar ones. */
function paletteOf(rgb) {
  const seen = new Map();
  for (let i = 0; i < rgb.length; i += 3) { const k = rgb.readUIntBE(i, 3); seen.set(k, (seen.get(k) ?? 0) + 1); }
  seen.delete(0xffffff);
  const colors = [...seen].map(([k, n]) => ({ at: [k >> 16, (k >> 8) & 255, k & 255], n }));
  const spread = (box) => [0, 1, 2].map((c) => { let lo = 255, hi = 0; for (const x of box) { lo = Math.min(lo, x.at[c]); hi = Math.max(hi, x.at[c]); } return hi - lo; });
  const boxes = colors.length ? [colors] : [];
  while (boxes.length && boxes.length < COLORS - 1) {
    const widest = boxes.map((b, i) => ({ i, s: spread(b), n: b.reduce((a, x) => a + x.n, 0) })).filter((b) => boxes[b.i].length > 1).sort((a, b) => Math.max(...b.s) * Math.sqrt(b.n) - Math.max(...a.s) * Math.sqrt(a.n))[0];
    if (!widest) break;
    const c = widest.s.indexOf(Math.max(...widest.s));
    const box = boxes[widest.i].sort((a, b) => a.at[c] - b.at[c]);
    const middle = (box[0].at[c] + box.at(-1).at[c]) / 2;
    const cut = Math.max(1, box.findIndex((x) => x.at[c] > middle));
    boxes.splice(widest.i, 1, box.slice(0, cut), box.slice(cut));
  }
  return [[255, 255, 255], ...boxes.map((b) => { const n = b.reduce((a, x) => a + x.n, 0); return [0, 1, 2].map((c) => Math.round(b.reduce((a, x) => a + x.at[c] * x.n, 0) / n)); })];
}

/** A PNG with 16 colours, half a byte per dot. */
function png({ width, height, rgb }) {
  const palette = paletteOf(rgb);
  const known = new Map();
  const nearest = (k) => {
    if (!known.has(k)) {
      const d = palette.map(([r, g, b]) => ((k >> 16) - r) ** 2 + (((k >> 8) & 255) - g) ** 2 + ((k & 255) - b) ** 2);
      known.set(k, d.indexOf(Math.min(...d)));
    }
    return known.get(k);
  };
  const row = 1 + Math.ceil(width / 2);
  const dots = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) dots[y * row + 1 + (x >> 1)] |= nearest(rgb.readUIntBE((y * width + x) * 3, 3)) << (x % 2 ? 0 : 4);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([4, 3, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("PLTE", Buffer.from(palette.flat())), chunk("IDAT", zlib.deflateSync(dots, { level: 9, memLevel: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/* ===== All of it ===== */

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "job desk previews-")));
// The engine and the browsers keep their own temporary files in there too.
for (const k of ["TEMP", "TMP", "TMPDIR"]) process.env[k] = root;
let e, paint, failed = 0;
try {
  const at = path.join(root, "people", "asha");
  person(at, WORDS);
  e = engine(at);
  const { templates } = await e.ask("resume-templates");
  const unknown = only.filter((id) => !templates.some((t) => t.id === id));
  if (unknown.length) throw new Error(`No template is called ${unknown.join(", ")}. There are: ${templates.map((t) => t.id).join(", ")}`);
  if (args.includes("--list")) for (const t of templates) console.log(`${t.id}  (${t.name}, ${t.type})`);
  else for (const t of templates.filter((x) => !only.length || only.includes(x.id))) {
    const t0 = Date.now();
    try {
      person(at, wordsFor(t.id));
      const r = await e.ask("tailored", { report: "1", name: `Preview ${t.id}`, template: t.id });
      if (!r.ok) throw new Error(r.errors.map((x) => x.msg).join("\n") || "The resume was not made.");
      if (keep) { fs.mkdirSync(keep, { recursive: true }); fs.copyFileSync(r.pdf, path.join(keep, `${t.id}.pdf`)); }
      const t1 = Date.now();
      const shot = await (paint ??= await painter()).draw(r.pdf);
      const picture = png(shot);
      put(path.join(out, `${t.id}.png`), picture);
      console.log(`ok    ${t.id}: ${shot.width} x ${shot.height}, ${Math.ceil(picture.length / 1024)} KB, page 1 of ${shot.pages} (resume ${t1 - t0} ms, picture ${Date.now() - t1} ms)`);
      for (const w of r.notes ?? []) console.log(`      ${w}`);
    } catch (err) { failed++; console.log(`FAIL  ${t.id}\n      ${String(err?.message ?? err).split("\n").slice(0, 12).join("\n      ")}`); }
  }
} catch (err) { failed++; console.log(`FAIL  ${err?.message ?? err}`); } finally {
  // A busy laptop can take minutes to close them. They end with this script too.
  await Promise.all([paint, e].map((x) => within(10_000, "Closing", Promise.resolve(x?.stop())).catch(() => {})));
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { console.log(`Could not delete ${root}`); }
}
process.exit(failed ? 1 : 0);
