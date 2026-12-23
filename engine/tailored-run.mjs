// Makes a resume once, in the template that was picked.
//
//  buildAndRenderTailoredCv  the end of a tailoring run. loader.mjs sends career-ops' import
//                            of "@/lib/tailored-cv-run" here: same call, same events. A web
//                            page template goes on to career-ops' own function. A LaTeX one
//                            is laid out from the AI's words with no web page in between.
//  tailored                  lay a job's kept words out again in a template. No AI.
//  main                      the main resume. The AI is only asked when cv.md changed.
//
// The words are kept before anything can fail, so a run that stops here (no LaTeX on this
// computer, a page that doesn't compile) never has to be paid for twice.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { buildAndRenderTailoredCv as webRun } from "jobdesk-real:tailored-cv-run";
import * as checks from "jobdesk-real:cv-checks";
import { fillMissingDates, keepPayload, padded, readPayload } from "./cv-draft-keep.mjs";
import { TEX_APP, keepVersion, layOut, mainData, ownSections, pdfPath, pickEngine, profile, rareBold, safeName, sheetFor, str, texPath } from "./latex.mjs";
import { choice, exists, freeOf, nameFor, noteOld, settle, takeName, templateOf } from "./resumes.mjs";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const core = (file) => import(pathToFileURL(path.join(codeRoot(), ...file.split("/"))).href);
const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const messageOf = (e) => (e instanceof Error ? e.message : String(e));
const lines = (list) => list.map((msg) => ({ line: null, msg }));
const noLatex = () => `LaTeX isn't installed on this computer, so the PDF wasn't made, but the text of the resume is saved. Install ${TEX_APP} in Settings, then lay it out again without the AI, or pick a web page template.`;

/* ===== The words ===== */

/** The resume's words as a bare page, for career-ops' checks that read HTML. */
function asPage(p) {
  const safe = (v) => String(v ?? "").replace(/\*\*/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const rows = (list, line) => (Array.isArray(list) ? list : []).filter(isMap).map(line).join("\n");
  const points = (list) => `<ul>${(Array.isArray(list) ? list : []).map((b) => `<li>${safe(b)}</li>`).join("\n")}</ul>`;
  return `<html><body><p>${safe(p.summary)}</p><p>${safe((Array.isArray(p.competencies) ? p.competencies : []).join(", "))}</p>
<h2>Experience</h2>${rows(p.experience, (e) => `<h3>${safe(e.role)}</h3><p>${safe(e.company)}</p>${points(e.bullets)}`)}
<h2>Projects</h2>${rows(p.projects, (e) => `<h3>${safe(e.name)}</h3><p>${safe(e.tech)}</p><p>${safe(e.description)}</p>${points(e.bullets)}`)}
<h2>Skills</h2>${rows(p.skills, (k) => `<p>${safe(k.category)}: ${safe(k.items)}</p>`)}</body></html>`;
}

const readCv = () => fs.readFileSync(path.join(dataRoot(), "cv.md"), "utf8");
/** The AI's words with little bold, and with cv.md's dates for a role it left without any. */
async function tidy(raw) {
  const words = rareBold(raw);
  // Some AIs write "period" for the dates.
  words.experience = (Array.isArray(words.experience) ? words.experience : []).map((e) => (isMap(e) && !e.dates && e.period ? { ...e, dates: e.period } : e));
  const how = await (await core("web/src/lib/cv-preflight.mjs")).loadPreflightCore(codeRoot());
  return fillMissingDates(words, how.parseComplete(readCv()), how).payload;
}

/**
 * career-ops' own checks on a tailored resume, in its order: titles against cv.md, roles
 * newest first, structure, and bullets whose wording drifted put back. `error` is a resume
 * the title check can't read, or one with a list in a shape nothing here can read.
 */
async function checkWords(raw) {
  const [words, titles, order, structure, schema] = await Promise.all([tidy(raw), core("cv-title-check.mjs"), core("cv-experience-order.mjs"), core("verify-cv-structure.mjs"), core("lib/cv-payload-schema.mjs")]);
  const cv = readCv();
  const shape = schema.validatePayload(raw, "html");
  const bad = shape.errors.filter((e) => /expected an array/.test(e)).map((e) => e.split(":")[0]).filter((k) => Object.keys(Object(raw[k])).length);
  const odd = shape.warnings.filter((w) => /not a section/.test(w)).map((w) => w.split(":")[0]);
  const warnings = odd.length ? [`The AI also wrote ${odd.map((k) => `"${k}"`).join(", ")}, which no resume template knows, so it is left out.`] : [];
  const title = checks.titleWarnings?.(titles, words, cv) ?? { ok: true, warnings: [] };
  if (title.ok) warnings.push(...title.warnings);
  const sorted = checks.restoreNewestFirst(words.experience, order.parseExperienceStart);
  if (sorted.reordered) {
    words.experience = sorted.experience;
    warnings.push("Experience roles were put back into newest-first order. Bullets can move inside a role. Roles stay in date order.");
  }
  if (checks.structureWarnings) warnings.push(...checks.structureWarnings(structure.verifyStructure(words, cv)));
  if (checks.restoreDriftedBullets) warnings.push(...(await checks.restoreDriftedBullets({ coreRoot: codeRoot(), dataRoot: dataRoot(), payload: words, html: asPage(words) })).warnings);
  return { words, warnings, error: bad.length ? `the AI wrote ${bad.join(" and ")} in a form that can't be read. Make it again with the AI` : title.ok ? null : title.error };
}

/** What a LaTeX template has no place for, said in one line. Simple prints the key skills when there are no others. */
function noPlace(template, words) {
  const some = (v) => (Array.isArray(v) ? v.length > 0 : !!str(v));
  const key = some(words.competencies) && (template.id !== "one-page" || some(words.skills));
  const what = [some(words.summary) && "summary", key && "key skills"].filter(Boolean);
  return what.length ? [`This template has no place for your ${what.join(" and ")}, so ${key ? "they are" : "it is"} left out.`] : [];
}

// Where a web page template prints each list, in career-ops' names for them.
const SLOTS = {
  summary: ["SUMMARY_TEXT", "Professional Summary"], competencies: ["COMPETENCIES", "Core Competencies"], experience: ["EXPERIENCE", "Work Experience"],
  projects: ["PROJECTS", "Projects"], education: ["EDUCATION", "Education"], certifications: ["CERTIFICATIONS", "Certifications"],
  awards: ["AWARDS", "Awards"], interests: ["INTERESTS", "Interests"], skills: ["SKILLS", "Skills"],
};
/**
 * What a web page template leaves out, said in one line: a list its page has no slot for, and
 * the person's own sections (research, positions...), which none of them has a place for.
 */
function leftOut(template, words, own) {
  if (!template.file) return [];
  const page = fs.readFileSync(template.file, "utf8");
  const filled = (v) => (Array.isArray(v) ? v.length > 0 : !!str(v));
  const lists = Object.entries(SLOTS).filter(([k, [slot]]) => filled(words[k]) && !page.includes(`{{${slot}}}`)).map(([, [, title]]) => title);
  const titles = own.filter((t) => ![...lists, ...(filled(words.interests) ? ["Interests"] : [])].some((x) => x.toLowerCase() === t.toLowerCase()));
  const all = [...lists, ...titles];
  if (!all.length) return [];
  const many = all.length > 1;
  return [`This template has no place for ${all.join(", ")}, so ${many ? "they are" : "it is"} left out.${lists.length ? "" : ` The Simple and Classic templates show ${many ? "them" : "it"}.`}`];
}
const ownTitles = async (words) => (await ownSections(words)).map((s) => s.title);

/** What to say when the resume of that name stays as it is and this one gets the next name. */
const movedTo = (name, free, taken) => (free === name ? [] : [`${name}.pdf ${taken ? "was sent already, or another job uses it, so it" : "is in your archive and"} stays as it is. This one is ${free}.pdf.`]);
/** The file name to use: an archived resume keeps its own, so this one gets the next. */
function freeName(name) {
  const free = freeOf(name);
  return { name: free, moved: movedTo(name, free) };
}

/** Which of the job's keywords the resume doesn't have, as career-ops' own run says it. */
async function keywords(words, { reportFile, reportNum }) {
  const report = reportFile && path.resolve(dataRoot(), reportFile);
  if (!checks.keywordWarnings || !report || !fs.existsSync(report)) return [];
  const page = path.join(dataRoot(), ".career-ops-web", "pdf-tmp", `cv-words-${reportNum}.html`);
  try {
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, asPage(words));
    return await checks.keywordWarnings(codeRoot(), dataRoot(), report, page);
  } catch { return []; } finally { fs.rmSync(page, { force: true }); }
}

/* ===== A tailoring run ===== */

export async function buildAndRenderTailoredCv(opts) {
  const { envelope, pdfPaths, send } = opts;
  let release = null;
  try {
    const picked = choice.getStore() ?? {};
    const template = await templateOf(picked.template);
    // A finished HTML page bypasses both template builders.
    if (envelope.kind !== "json") {
      send({ type: "error", msg: `The AI returned a finished web page. To use the ${template.name} template, Job Desk needs the resume content as JSON. Try tailoring again.` });
      return "error";
    }
    await noteOld(pdfPaths.reportNum);
    const asked = picked.name ?? await nameFor(pdfPaths.reportNum);
    const got = await takeName(asked, pdfPaths.reportNum);
    release = got.release;
    for (const m of movedTo(asked, got.name, got.taken)) send({ type: "text", text: `${m}\n` });
    if (template.type === "LaTeX") return await latexRun(opts, template, got.name);
    return await pageRun(opts, template, got.name);
  } catch (e) {
    send({ type: "error", msg: `The resume could not be made: ${messageOf(e)}` });
    return "error";
  } finally { release?.(); }
}

async function latexRun({ envelope, pdfPaths, send, isClosed, doneFields }, template, name) {
  const warn = (list) => { for (const w of list) send({ type: "text", text: `⚠️ ${w}\n` }); };
  const stop = (msg) => { send({ type: "error", msg }); return "error"; };
  if (!isMap(envelope.payload)) return stop("The AI did not return the words of the resume. Try again.");
  const report = pdfPaths.reportNum;
  const sheet = await sheetFor(envelope.format, envelope.country);
  const { words, warnings, error } = await checkWords(envelope.payload);
  words.page_format = sheet;
  keepPayload(dataRoot(), report, words);
  if (isClosed()) return "closed";
  if (error) return stop(`The resume could not be made: ${error}`);
  warn(warnings);
  if (!pickEngine().name) return stop(noLatex());

  const isNew = !exists(name);
  const missing = keywords(words, pdfPaths);
  const r = await layOut({ name, template: template.id, from: "tailored", data: words, sheet, stopped: isClosed }, send);
  warn(await missing);
  if (!r.ok) return isClosed() ? "closed" : stop(`The PDF could not be made, but the text of the resume is saved: ${r.errors[0]?.msg ?? "see the log"}`);
  warn([...r.notes, ...noPlace(template, words), ...(r.factWarning ? [r.factWarning] : [])]);
  warn(await settle({ name, template: template.id, type: template.type, report, sheet, isNew }));
  send({ type: "done", ...doneFields() });
  return "done";
}

/** career-ops' options for a web page template: its file, from the code or the person's own folder. */
async function pageTemplate(template) {
  if (!template.file) return {};
  const from = (root, file) => path.relative(root, file).split(path.sep).join("/");
  if (!template.own) return { cvTemplate: from(codeRoot(), template.file), userTemplatesDir: null };
  return { cvTemplate: from(dataRoot(), template.file), userTemplatesDir: from(dataRoot(), (await core("cv-templates.mjs")).DEFAULT_USER_TEMPLATES_DIR()) };
}

/** After a web page resume was printed: write it down, and put away a LaTeX one of that name. */
async function settlePage({ name, template, report, sheet, isNew }) {
  const html = pdfPath(name).replace(/\.pdf$/, ".html");
  if (fs.existsSync(texPath(name))) {
    // The .tex stays in its history, where the editor can bring it back from.
    keepVersion(name);
    fs.rmSync(texPath(name), { force: true });
  }
  return settle({ name, template: template.file ? template.id : null, type: "Web page", report, sheet, html: fs.existsSync(html) ? html : "", isNew });
}

/** The web page templates: career-ops' own function, with the chosen template and file name. */
async function pageRun(opts, template, name) {
  const { envelope, pdfPaths, send } = opts;
  const isNew = !exists(name);
  const words = envelope.kind === "json" && isMap(envelope.payload) ? await tidy(envelope.payload) : null;
  const left = words ? leftOut(template, words, await ownTitles(words)) : [];
  let done = null;
  const result = await webRun({
    ...opts, ...(await pageTemplate(template)),
    envelope: words ? { ...envelope, payload: words } : envelope,
    pdfPaths: { ...pdfPaths, finalPdf: pdfPath(name) },
    failureNote: opts.failureNote && "The text of the resume is saved.",
    // "Done" is said once everything is written down.
    send: (e) => (e.type === "done" ? (done = e) : send(e)),
  });
  if (result !== "done") return result;
  for (const w of [...left, ...await settlePage({ name, template, report: pdfPaths.reportNum, isNew })]) send({ type: "text", text: `⚠️ ${w}\n` });
  send(done);
  return "done";
}

/* ===== Asked for by the screens: TexResult plus { type, template, notes } ===== */

// `notes` are the warnings a person should read, such as a resume that is too long.
const failed = (name, msg) => ({ ok: false, name, pdf: null, ms: 0, log: "", errors: lines([msg]), warnings: [], notes: [], pages: null, factBlocked: false, synctex: false });
const pageResult = (name, t0, r) => ({ ...failed(name, ""), ms: Date.now() - t0, ...(r.error ? { errors: lines([r.error]) } : { ok: true, errors: [], pdf: pdfPath(name), warnings: lines(r.warnings), notes: r.notes }) });
const add = (r, said) => { r.notes.push(...said); r.warnings.push(...lines(said)); };

/** Lay the words kept for a job out in a template. */
export async function tailored({ report, name: given, template: id }, send, signal) {
  const t0 = Date.now();
  const num = padded(report);
  const template = await templateOf(id);
  const { name, moved } = freeName(await nameFor(num, given));
  const kept = readPayload(dataRoot(), num);
  if (!kept) throw new Error("This resume was made before Job Desk kept its text. Make the tailored resume again first.");
  await noteOld(num);
  const what = { type: template.type, template: template.id };
  const isNew = !exists(name);
  if (template.type === "LaTeX") {
    if (!pickEngine().name) return { ...failed(name, noLatex()), ...what };
    const { words, warnings, error } = await checkWords(kept);
    if (error) return { ...failed(name, `The resume could not be made: ${error}`), ...what };
    const sheet = await sheetFor(words.page_format);
    const r = await layOut({ name, template: template.id, from: "tailored", data: words, sheet, stopped: () => signal?.aborted }, send);
    if (r.ok) add(r, [...moved, ...warnings, ...noPlace(template, words), ...await settle({ name, ...what, report: num, sheet, isNew })]);
    return { ...r, ...what };
  }
  const html = path.join(dataRoot(), ".career-ops-web", "pdf-tmp", `cv-web-${num}.html`);
  fs.mkdirSync(path.dirname(html), { recursive: true });
  const { readProfilePageSetting } = await core("lib/page-format.mjs");
  let error = null;
  const warnings = [];
  const words = await tidy(kept);
  const left = leftOut(template, words, await ownTitles(words));
  const end = await webRun({
    envelope: { ok: true, kind: "json", payload: words, format: await sheetFor(kept.page_format), country: null, warnings: [] },
    pdfPaths: { reportNum: num, reportFile: "", html, finalPdf: pdfPath(name) },
    codeRoot: codeRoot(), dataRoot: dataRoot(), ...(await pageTemplate(template)),
    pageFormat: { setting: readProfilePageSetting(path.join(dataRoot(), "config", "profile.yml")), coreUnavailable: false },
    ats: false, isClosed: () => !!signal?.aborted, doneFields: () => ({}),
    send: (e) => {
      if (e.type === "status") send(e);
      else if (e.type === "error") error = e.msg;
      else if (e.type === "text") warnings.push(String(e.text).replace(/^⚠️\s*/, "").trim());
    },
  });
  if (end !== "done") return { ...failed(name, error ?? "It was stopped."), ...what };
  const r = pageResult(name, t0, { warnings, notes: [] });
  add(r, [...moved, ...left, ...await settlePage({ name, template, report: num, isNew })]);
  return { ...r, ...what };
}

/** The main resume, from cv.md. */
export async function main({ name: given, template: id, source, fix }, send, signal) {
  const name = safeName(given);
  const template = await templateOf(id);
  const what = { type: template.type, template: template.id };
  // Before the AI is asked: without LaTeX its work could not be shown.
  if (template.type === "LaTeX" && !pickEngine().name) return { ...failed(name, `LaTeX isn't installed on this computer. Install ${TEX_APP} in Settings, or pick a web page template.`), ...what };
  const isNew = !exists(name);
  const { data, forget } = await mainData({ cli: source?.cli, again: !!fix }, send, signal);
  if (template.type === "LaTeX") {
    const r = await layOut({ name, template: template.id, from: "main", data, sheet: await sheetFor(), stopped: () => signal?.aborted }, send);
    // The AI changed something on the way: ask it again next time.
    if (r.factBlocked) forget();
    if (r.ok) add(r, [...noPlace(template, data), ...await settle({ name, ...what, isNew })]);
    return { ...r, ...what };
  }
  const r = await mainPage(name, template, data, send);
  if (r.ok) await settlePage({ name, template, isNew });
  return { ...r, ...what };
}

/**
 * The main resume's words in the shape the web page templates take. They have no place for
 * sections of the person's own (research, positions...): `left` names those. `alone` are jobs
 * with no company, which career-ops' builder refuses.
 */
function toPage(data) {
  const pc = profile().candidate ?? {};
  const rows = (list) => (Array.isArray(list) ? list : []).filter(isMap);
  const link = (u) => (str(u) ? { url: /^[a-z]+:/i.test(str(u)) ? str(u) : `https://${str(u)}`, display: str(u).replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "") } : undefined);
  const courses = (e) => [e.coursework ?? []].flat().map(str).filter(Boolean).join(", ");
  const titled = (list) => rows(list).filter((x) => str(x.title)).map((x) => ({ title: str(x.title), org: str(x.org), year: str(x.year), ...(str(x.url) ? { url: link(x.url).url } : {}) }));
  return {
    words: {
      candidate: {
        name: str(data.name) || str(pc.full_name), title: str(pc.title), phone: str(pc.phone), email: str(pc.email), location: str(pc.location),
        linkedin: link(pc.linkedin), github: link(pc.github), portfolio: link(pc.portfolio_url),
      },
      summary: str(data.summary), competencies: [],
      experience: rows(data.experience).filter((e) => str(e.company) && str(e.role)),
      projects: rows(data.projects).filter((e) => str(e.name)).map((e) => ({ name: str(e.name), url: str(e.url) ? link(e.url).url : "", badge: str(e.dates), tech: str(e.context), bullets: e.bullets ?? [] })),
      education: rows(data.education).filter((e) => str(e.degree) || str(e.institution)).map((e) => ({ title: str(e.degree) || str(e.institution), org: str(e.degree) ? str(e.institution) : "", year: str(e.dates), description: [str(e.location), courses(e) && `Coursework: ${courses(e)}`].filter(Boolean).join(" | ") })),
      certifications: titled(data.certifications), awards: titled(data.awards),
      skills: rows(data.skills).filter((k) => (Array.isArray(k.items) ? k.items.length : str(k.items))),
    },
    left: rows(data.sections).filter((s) => str(s.title) && rows(s.entries).length).map((s) => str(s.title)),
    alone: rows(data.experience).filter((e) => !str(e.company) !== !str(e.role)).map((e) => str(e.role) || str(e.company)),
  };
}

/** The main resume in a web page template: career-ops' builder and printer, without a job. */
async function mainPage(name, template, data, send) {
  const t0 = Date.now();
  const [{ materializeTailoredCv }, { spawnAtsPdf, keepTailoredHtml, undeliveredRenderError }] = await Promise.all([core("web/src/lib/cv-from-json.mjs"), core("web/src/lib/pdf-render.mjs")]);
  const { words, left, alone } = toPage(rareBold(data));
  const format = await sheetFor();
  const html = path.join(dataRoot(), ".career-ops-web", "pdf-tmp", "cv-main.html");
  fs.mkdirSync(path.dirname(html), { recursive: true });
  try {
    send({ type: "status", label: "Building the page…" });
    const built = await materializeTailoredCv({ envelope: { kind: "json", payload: words, format }, coreRoot: codeRoot(), dataRoot: dataRoot(), ...(await pageTemplate(template)), htmlPath: html, finalPdf: pdfPath(name) });
    if (!built.ok) return pageResult(name, t0, built);
    fs.writeFileSync(html, built.html, "utf8");
    send({ type: "status", label: "Rendering PDF…" });
    // The printer without a report number: the main resume belongs to no job.
    const paths = { html, finalPdf: pdfPath(name) };
    const print = await spawnAtsPdf({ spawnFn: spawn, execPath: process.execPath, coreRoot: codeRoot(), ...paths, format, dataRoot: dataRoot() });
    if (!print.delivered) return pageResult(name, t0, { error: undeliveredRenderError(print, paths.finalPdf) });
    const warnings = [...built.warnings];
    keepTailoredHtml(paths, warnings);
    const said = [...leftOut(template, words, left), ...(alone.length ? [`A web page template needs a company and a role for each job, so ${alone.join(", ")} ${alone.length > 1 ? "are" : "is"} left out. The Simple template shows ${alone.length > 1 ? "them" : "it"}.`] : [])];
    return pageResult(name, t0, { warnings: [...said, ...warnings], notes: said });
  } finally {
    fs.rmSync(html, { force: true });
  }
}
