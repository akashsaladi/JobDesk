// Resume checks that use no AI, for one job. Each one is career-ops' own check, run
// through the script runner (scripts.mjs):
//
//   keywords  which of the job's keywords the resume covers (keyword-match.mjs)
//   ats       how well an ATS reads the resume PDF (verify-ats.mjs)
//   text      the resume as plain text for application forms: this job's PDF, or the
//             main resume by section (scripts/export-ats-text.mjs)
//   all       "Check before sending": facts, ATS, keywords and wording for the resume,
//             facts and wording for the cover letter, and the links if asked. The same
//             checks verify-all.mjs runs (it prints no JSON, so they run here one by one).
//
// Bridge: {latex:{action:"checks", check, report, pdf?, main?, links?}}
// pdf is the resume PDF the job page shows. Without one, the main resume (cv.md).
import fs from "node:fs";
import path from "node:path";
import dns from "node:dns";
import { runScript, rootModule, pdfText, pdfTextIssues, dataFile, ICONISH, UNREADABLE } from "./scripts.mjs";

const dataRoot = () => process.env.CAREER_OPS_ROOT;

export async function run(a, signal) {
  const opts = { signal };
  if (a.check === "keywords") return keywords(a, opts);
  if (a.check === "ats") return ats(a, opts);
  if (a.check === "text") return plainText(a, opts);
  if (a.check === "all") return all(a, opts);
  throw new Error("unknown check");
}

/** The resume PDF and the files it was made from (HTML for a first draft, .tex for LaTeX). */
function resume(pdf) {
  if (!pdf) return null;
  const abs = dataFile(pdf, [".pdf"]);
  const out = path.join(dataRoot(), "output");
  if (path.relative(out, abs).startsWith("..")) throw new Error("That resume is outside your output folder.");
  const base = abs.slice(0, -4);
  const tex = path.join(out, "latex", path.basename(base) + ".tex");
  return { pdf: abs, html: fs.existsSync(base + ".html") ? base + ".html" : null, tex: fs.existsSync(tex) ? tex : null };
}

/* ===== Keywords ===== */

async function keywords(a, opts) {
  const r = resume(a.pdf);
  const cv = r ? r.html ?? r.pdf : undefined;
  const cov = await runScript("keyword-match", { report: a.report, cv }, opts);
  return { ...cov, tailored: !!r };
}

/* ===== ATS ===== */

const ATS_WORDS = {
  "text-layer": () => "An ATS can read almost no text in this PDF. It may be saved as a picture.",
  "section-headings": (m) => `An ATS may not find these sections: ${(/heading\(s\): ([^.]+)/.exec(m)?.[1] ?? "some").trim()}. Use plain headings like Experience, Education and Skills.`,
  "email-missing": () => "No email address that an ATS can read.",
  "email-in-header-footer": () => "Your email is only in the page header or footer, which many ATS skip. Put it in the main text.",
  "phone-missing": () => "No phone number found. Many application forms expect one.",
  "contact-glyphs": () => "Contact icons may vanish when an ATS reads the file. Plain words read better.",
  "date-format-consistency": () => "Dates are written in more than one style. Pick one, like Jan 2024 - Mar 2025.",
  "layout-tables": () => "The layout uses tables, which can jumble the reading order for an ATS.",
  "multi-column": () => "The layout has more than one column, which an ATS may read in the wrong order.",
  "absolute-positioning": () => "Some parts are placed at fixed spots on the page, which can jumble the reading order.",
  "images-text-baked": () => "Some text is inside pictures, which an ATS can't read.",
  "images-non-photo": () => "The resume has pictures. Make sure no words are inside them.",
  "fonts": () => "It uses an unusual font. Common fonts are read most reliably.",
  "hidden-text": () => "The file has hidden parts. Make sure no words are hidden: ATS and recruiters treat hidden keywords as stuffing.",
};
const LEVEL = { critical: "fail", warning: "warn", info: "info" };

async function ats(a, opts) {
  const r = resume(a.pdf);
  if (!r) throw new Error("Make a tailored resume first. The ATS check reads its PDF.");
  // The HTML a first draft was printed from gives the full check; a LaTeX PDF is read as text.
  const res = await runScript("verify-ats", { file: r.html ?? r.pdf }, opts);
  if (r.html) {
    res.issues.push(...pdfTextIssues((await pdfText(r.pdf)).text));
  }
  return {
    score: res.score, grade: res.grade, pass: res.pass, from: res.from ?? "html", file: res.file,
    issues: res.issues.map((i) => ({ level: LEVEL[i.severity] ?? "info", text: ATS_WORDS[i.id]?.(i.message) ?? i.message })),
  };
}

/* ===== Plain text ===== */

const LIGATURES = { "\uFB00": "ff", "\uFB01": "fi", "\uFB02": "fl", "\uFB03": "ffi", "\uFB04": "ffl", "\uFB05": "st", "\uFB06": "st" };

async function plainText(a, opts) {
  const r = a.main ? null : resume(a.pdf);
  if (!r) {
    const { text } = await runScript("export-ats-text", {}, opts);
    return { text, from: "main" };
  }
  const exp = await rootModule("scripts/export-ats-text.mjs").catch(() => ({}));
  const clean = typeof exp.sanitizeAtsText === "function" ? exp.sanitizeAtsText : (s) => s.trim();
  const { clean: text } = await pdfText(r.pdf);
  const lines = text
    .replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c])
    .replace(UNREADABLE, "")
    .replace(ICONISH, "")
    .split(/\n/)
    .map((l) => clean(l.replace(/\s*\|\s*(\|\s*)*/g, " | ").replace(/\s+/g, " ")).replace(/^\|\s*|\s*\|$/g, "").trim());
  // Join a line the PDF wrapped onto the next one (it continues in lower case).
  const out = [];
  for (const l of lines) {
    if (!l) { if (out.length && out[out.length - 1] !== "") out.push(""); continue; }
    const prev = out[out.length - 1];
    if (prev && /^[a-z(]/.test(l) && !/[.:!?]$/.test(prev)) out[out.length - 1] = `${prev} ${l}`;
    else out.push(l);
  }
  return { text: out.join("\n").trim(), from: "pdf", file: path.basename(r.pdf) };
}

/* ===== Check before sending ===== */

const say = (level, area, text) => ({ level, area, text });

/** Facts the documents state that cv.md and article-digest.md don't back up, in plain words. */
function factItems(f, area, doc) {
  if (!f) return [];
  const items = [];
  for (const m of f.invented ?? []) items.push(say("fail", area, `The ${doc} says "${m}", but that number isn't in your main resume.`));
  for (const c of f.unsupportedFacts ?? []) {
    const what = { employer: "employer", title: "job title", tool: "skill or tool", drift: "claim", scope: "claim", hidden: "entry you hid", "ask-first": "entry you marked ask first" }[c.kind] ?? "claim";
    items.push(say("fail", area, `The ${doc} names a ${what} your main resume doesn't back up: "${c.value}".`));
  }
  for (const p of f.forbidden ?? []) items.push(say("fail", area, `The ${doc} uses a phrase you said never to use: "${p}".`));
  for (const p of f.warnings ?? []) items.push(say("warn", area, `The ${doc} uses a phrase you asked to be warned about: "${p}".`));
  const adv = f.advisoryFacts ?? [];
  if (adv.length) {
    const short = (v) => (String(v).length > 70 ? `${String(v).slice(0, 70).trim()}…` : String(v));
    items.push(say("warn", area, `${adv.length === 1 ? "One line" : `${adv.length} lines`} in the ${doc} ${adv.length === 1 ? "is" : "are"} worded differently from your main resume. Read ${adv.length === 1 ? "it" : "them"} once more to be sure ${adv.length === 1 ? "it's" : "they're"} true, for example: "${short(adv[0].line ?? adv[0].value)}".`));
  }
  return items;
}

/** Stock wording and long dashes that aren't in the candidate's own words. */
function voiceItems(issues, area) {
  const items = [];
  const phrases = [...new Set(issues.filter((i) => i.kind === "banned-phrase").map((i) => i.value))];
  if (phrases.length) items.push(say("warn", area, `Stock wording that isn't in your resume or your own words: ${phrases.map((p) => `"${p}"`).join(", ")}.`));
  if (issues.some((i) => i.kind === "em-dash")) items.push(say("info", area, "It has long dashes. Some forms show them as odd symbols when you paste the text."));
  for (const i of issues) if (i.kind === "connector" || i.kind === "bullet-verb-ed") items.push(say("info", area, `${i.value}.`));
  return items;
}

/** The text a voice check reads: what a reader sees, not LaTeX or HTML code. */
async function readableText(r) {
  if (r.html) return fs.readFileSync(r.html, "utf8");
  return (await pdfText(r.pdf)).text.replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c]);
}

/** The newest cover letter PDF for a report, and the content it was made from, if kept. */
function coverFor(report) {
  const n = Number(report);
  const out = path.join(dataRoot(), "output");
  const files = fs.existsSync(out) ? fs.readdirSync(out).filter((f) => /\.pdf$/i.test(f) && /-cover-/.test(f) && /^\d+-/.test(f) && Number(f.split("-")[0]) === n) : [];
  if (!files.length) return null;
  const stamp = (f) => `${/(\d{4}-\d{2}-\d{2})\.pdf$/i.exec(f)?.[1] ?? ""}|${fs.statSync(path.join(out, f)).mtimeMs.toFixed(0).padStart(15, "0")}`;
  const pdf = path.join(out, files.sort((x, y) => stamp(y).localeCompare(stamp(x)))[0]);
  const payloadFile = [String(n).padStart(3, "0"), String(n)].map((p) => path.join(out, "diagnostics", `${p}-cover-payload.json`)).find((p) => fs.existsSync(p));
  let payload = null;
  // Kept content belongs to this PDF only when both were written together.
  if (payloadFile && Math.abs(fs.statSync(payloadFile).mtimeMs - fs.statSync(pdf).mtimeMs) < 10 * 60_000) {
    try { payload = JSON.parse(fs.readFileSync(payloadFile, "utf8")); } catch { payload = null; }
  }
  return { pdf, payload };
}

async function coverItems(report, opts) {
  const c = coverFor(report);
  if (!c) return { items: [say("info", "Cover letter", "No cover letter for this job yet.")], file: null };
  const area = "Cover letter";
  const items = [];
  const gcl = await rootModule("generate-cover-letter.mjs").catch(() => ({}));
  if (c.payload && typeof gcl.buildHtml === "function" && typeof gcl.letterInputTexts === "function") {
    // The same checks the letter passed when it was made, run again on today's resume.
    const html = gcl.buildHtml(c.payload);
    const plans = gcl.letterInputTexts(c.payload);
    items.push(...factItems(await runScript("verify-cv-facts", { text: html, plans }, opts), area, "cover letter"));
    const voice = await rootModule("cv-voice.mjs");
    const own = [readCv(), voice.candidateOwnWords(dataRoot()), ...plans].join("\n");
    items.push(...voiceItems(voice.voiceIssues(html, own), area));
  } else {
    const rel = path.relative(dataRoot(), c.pdf);
    items.push(...factItems(await runScript("verify-cv-facts", { file: rel }, opts), area, "cover letter"));
    const voice = await rootModule("cv-voice.mjs");
    const text = (await pdfText(c.pdf)).text;
    items.push(...voiceItems(voice.voiceIssues(text, `${readCv()}\n${voice.candidateOwnWords(dataRoot())}`), area));
  }
  return { items, file: path.basename(c.pdf) };
}

const readCv = () => { try { return fs.readFileSync(path.join(dataRoot(), "cv.md"), "utf8"); } catch { return ""; } };

async function all(a, opts) {
  const r = resume(a.pdf);
  const items = [];
  const ran = async (area, fn) => {
    try { return await fn(); } catch (e) {
      if (opts.signal?.aborted) throw e;
      items.push(say("info", area, `This check couldn't run: ${e instanceof Error ? e.message : String(e)}`));
      return null;
    }
  };
  let atsRes = null, kw = null;
  if (!r) {
    items.push(say("warn", "Resume", "There's no tailored resume for this job yet, so only your main resume was checked."));
  } else {
    // Facts: the file the resume was made from, which is what the build checked too.
    const facts = await ran("Resume facts", () => runScript("verify-cv-facts", { file: path.relative(dataRoot(), r.tex ?? r.html ?? r.pdf) }, opts));
    items.push(...factItems(facts, "Resume facts", "resume"));
    atsRes = await ran("ATS", () => ats(a, opts));
    if (atsRes) {
      items.push(...atsRes.issues.map((i) => say(i.level, "ATS", i.text)));
      if (atsRes.score < 70) items.push(say("fail", "ATS", `ATS score ${atsRes.score} out of 100. Fix the items above so the resume is read correctly.`));
    }
    const voice = await ran("Wording", async () => {
      const v = await rootModule("cv-voice.mjs");
      return v.voiceIssues(await readableText(r), `${readCv()}\n${v.candidateOwnWords(dataRoot())}`);
    });
    if (voice) items.push(...voiceItems(voice, "Wording"));
  }
  kw = await ran("Keywords", () => keywords(a, opts));
  if (kw && kw.total) {
    // Advice, never a problem to fix: a keyword belongs on the resume only if it's true.
    if (kw.coveragePct < 70) items.push(say("warn", "Keywords", `Covers ${kw.presentCount} of the job's ${kw.total} keywords. Missing: ${kw.missing.slice(0, 8).join(", ")}${kw.missing.length > 8 ? " and more" : ""}. Add one only if it's true for you.`));
  }
  const cover = await ran("Cover letter", () => coverItems(a.report, opts));
  if (cover) items.push(...cover.items);
  if (a.links && r) {
    const links = await ran("Links", () => checkLinks(r, opts));
    if (links) items.push(...links.items);
  }
  const counts = { fail: items.filter((i) => i.level === "fail").length, warn: items.filter((i) => i.level === "warn").length };
  return { items, counts, ats: atsRes, keywords: kw, resume: r ? path.basename(r.pdf) : null, cover: cover?.file ?? null };
}

/* ===== Links ===== */

const SOFT = /(^|\.)linkedin\.com$/i;

/** Every web link on the resume answers. Private and local addresses are never fetched. */
async function checkLinks(r, { signal }) {
  const va = await rootModule("verify-all.mjs");
  const guard = await rootModule("providers/_ip-guard.mjs");
  if (typeof va.isPrivateHost !== "function" || typeof guard.isBlockedAddress !== "function") throw new Error("this engine can't check links");
  const { text, links } = await pdfText(r.pdf);
  const found = [...links, ...(typeof va.extractUrls === "function" ? va.extractUrls(text) : [])].filter((u) => /^https?:\/\//i.test(u));
  const seen = new Set();
  const urls = found.filter((u) => { const k = u.replace(/\/+$/, "").toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 25);
  const items = [];
  let dead = 0;
  const queue = [...urls];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let u; (u = queue.shift());) {
      const s = await linkStatus(u, va, guard, signal);
      if (s.blocked || (typeof s.status === "number" && s.status < 400)) continue;
      const host = new URL(u).hostname;
      if (SOFT.test(host) || [401, 403, 429, 999].includes(s.status)) items.push(say("info", "Links", `${host} didn't let the check in, so open it yourself to be sure: ${u}`));
      else { dead++; items.push(say("fail", "Links", `This link doesn't open (${s.status}): ${u}`)); }
    }
  }));
  if (!dead) items.push(say("ok", "Links", `${urls.length} link${urls.length === 1 ? "" : "s"} checked, none broken.`));
  return { items };
}

async function linkStatus(url, va, guard, signal) {
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    if (va.isPrivateHost(current)) return { blocked: true };
    const host = new URL(current).hostname.replace(/^\[|\]$/g, "");
    const addrs = await dns.promises.lookup(host, { all: true }).catch(() => null);
    if (!addrs?.length) return { status: "the address doesn't exist" };
    if (addrs.some((x) => guard.isBlockedAddress(x.address))) return { blocked: true };
    let res;
    try {
      res = await fetch(current, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]) });
      await res.body?.cancel().catch(() => {});
    } catch {
      if (signal?.aborted) throw new Error("Stopped.");
      return { status: "no answer" };
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return { status: res.status };
      try { current = new URL(loc, current).href; } catch { return { status: res.status }; }
      continue;
    }
    return { status: res.status };
  }
  return { status: "too many redirects" };
}
