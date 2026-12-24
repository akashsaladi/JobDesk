// Resumes a person writes themselves in the LaTeX editor: start one, rename one, add a picture.
//
//  create   { name, start, from?, content? }  start: "one-page" | "classic" | "blank" | "copy" | "code"
//  rename   { from, to }                       every file, and every job that uses it, follows
//  mainFile { content }                       the main resume becomes a LaTeX file they have already
//  makeMain { name }                          a resume on the shelf becomes the main one
//  words    { name }                          what a LaTeX resume says, to put in My profile
//  picture  { name, file, data }               for \includegraphics; kept in output/latex/files/<name>/
//
// They are marked `own` in data/resumes.json. The fact check then only gives a note: what
// someone writes about themselves doesn't have to be in their profile first.
import fs from "node:fs";
import path from "node:path";
import { compile, filesDir, inTurn, historyDir, buildDir, keepVersion, pdfPath, profile, safeName, startText, texPath, withFontMaps } from "./latex.mjs";
import { patient, writeWhole } from "./cv-draft-keep.mjs";
import { exists, isMain, moved, noteMain, noteOwn, noteOwnMain, settleMain } from "./resumes.mjs";
import { plainTex } from "./profile.mjs";

const lower = (s) => s.toLowerCase();
/** On Linux "Lab" and "lab" can both exist. Elsewhere they are one file, so they count as one name everywhere. */
const taken = (name) => [pdfPath(name), texPath(name)].some((f) => { try { return fs.readdirSync(path.dirname(f)).some((x) => lower(x) === lower(path.basename(f))); } catch { return false; } });
function free(name) {
  if (isMain(name)) throw new Error("That is the name of your main resume. Pick another name.");
  if (taken(name)) throw new Error("A resume with that name is there already. Pick another name.");
  return name;
}

function whole(content) {
  const text = String(content ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (text.length > 2_000_000) throw new Error("That file is too big to be a resume.");
  if (!text.includes("\\begin{document}")) throw new Error("This isn't a whole LaTeX file: it has no \\begin{document}.");
  return text;
}

function mainName() {
  const name = safeName(String(profile()?.candidate?.full_name ?? ""));
  if (!name || !isMain(name)) throw new Error("Write your full name in My profile first.");
  return name;
}

/** Fit scores read cv.md. With nothing in it yet, it gets the words of this resume. */
function fillProfile(text) {
  const cv = path.join(process.env.CAREER_OPS_ROOT, "cv.md");
  if (fs.existsSync(cv) && fs.readFileSync(cv, "utf8").trim()) return false;
  const words = plainTex(text).trim();
  if (words.length < 40) return false;
  writeWhole(cv, `${words}\n`);
  return true;
}

/** The main resume is this file from now on. What it was before stays under History. */
export async function mainFile({ content }) {
  const text = whole(content), name = mainName();
  keepVersion(name);
  noteOwnMain(name);
  const filled = fillProfile(text);
  return { name, filled, ...(await compile(name, text)) };
}

export function words({ name }) {
  const tex = texPath(name);
  if (!fs.existsSync(tex)) throw new Error("That resume has no LaTeX code to read.");
  const text = fs.readFileSync(tex, "utf8");
  return { name: `${safeName(name)}.tex`, text, words: plainTex(text) };
}

const webPage = (name) => pdfPath(name).replace(/\.pdf$/, ".html");
/** Every file of a resume, in the same order for any name. The last two are folders. */
const filesOf = (name) => [pdfPath(name), texPath(name), webPage(name), historyDir(name), filesDir(name)];
/** Moves all of them or none of them. */
async function moveAll(from, to, then) {
  const pairs = filesOf(from).map((f, i) => [f, filesOf(to)[i]]), done = [];
  try {
    for (const p of pairs) if (move(...p)) done.push(p);
    await then?.();
  } catch (e) {
    for (const [x, y] of done.reverse()) { try { patient(() => fs.renameSync(y, x)); } catch { /* said below */ } }
    throw e;
  }
}
const why = (e, what) => new Error(/EBUSY|EPERM|EACCES/.test(String(e?.code)) ? "The resume is open in another app. Close it there and try again." : `${what}: ${e.message}`);
const sameFile = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));

/**
 * A resume on the shelf becomes the main one, and stays where it is too. The one that was
 * main gets a card of its own, unless a resume on the shelf is the very same file already.
 */
export async function makeMain({ name: given }) {
  const from = safeName(given), name = mainName();
  if (isMain(from)) return { name, old: null };
  if (!exists(from)) throw new Error("That resume isn't there any more.");
  return inTurn(name, async () => {
    let old = null, twin = null;
    if (exists(name)) {
      const dir = path.dirname(texPath(name)), kind = fs.existsSync(texPath(name)) ? texPath : pdfPath;
      const others = [...new Set([dir, path.dirname(pdfPath(name))].filter((d) => fs.existsSync(d)).flatMap((d) => fs.readdirSync(d)).filter((f) => /\.(tex|pdf)$/.test(f)).map((f) => f.replace(/\.\w+$/, "")))].filter((n) => !isMain(n));
      twin = others.find((n) => sameFile(kind(n), kind(name))) ?? null;
      old = twin ?? `${name} old main`;
      for (let n = 2; !twin && taken(old); n++) old = `${name} old main ${n}`;
    }
    const put = () => {
      for (const [i, f] of filesOf(from).entries()) {
        // Its history stays with the card it belongs to.
        if (i === 3 || !fs.existsSync(f)) continue;
        patient(() => fs.cpSync(f, filesOf(name)[i], { recursive: true }));
      }
    };
    const clear = () => { for (const [i, f] of filesOf(name).entries()) if (i !== 3) patient(() => fs.rmSync(f, { recursive: true, force: true })); };
    try {
      if (old && !twin) await moveAll(name, old, async () => { try { put(); } catch (e) { clear(); throw e; } });
      else {
        // The same file is on the shelf, so nothing is lost when this one goes.
        keepVersion(name);
        clear();
        put();
      }
      if (old) await settleMain(name, old);
    } catch (e) { throw why(e, "It could not be made the main resume"); }
    noteMain(name, from, old, !!old && !twin);
    try { fs.rmSync(buildDir(name), { recursive: true, force: true }); } catch { /* only a cache */ }
    return { name, old: twin ? null : old };
  });
}

export async function create({ name: given, start, from, content }) {
  const name = free(safeName(given));
  let text, template = null;
  if (start === "copy") {
    const src = texPath(from);
    if (!fs.existsSync(src)) throw new Error("That resume has no LaTeX code to copy.");
    text = fs.readFileSync(src, "utf8");
    if (fs.existsSync(filesDir(from))) fs.cpSync(filesDir(from), filesDir(name), { recursive: true });
  } else if (start === "code") {
    text = whole(content);
  } else {
    text = await startText(start);
    if (start !== "blank") template = start;
  }
  writeWhole(texPath(name), withFontMaps(text));
  noteOwn(name, template);
  return { name };
}

/** Windows refuses to rename a file for a moment while a viewer has it open. */
const move = (a, b) => { if (fs.existsSync(a)) { fs.mkdirSync(path.dirname(b), { recursive: true }); patient(() => fs.renameSync(a, b)); return true; } return false; };

export const rename = ({ from: a, to: b }) => inTurn(safeName(a), async () => {
  const from = safeName(a), to = safeName(b);
  if (isMain(from)) throw new Error("Your main resume is named after you. Duplicate it to have one with another name.");
  if (!exists(from)) throw new Error("That resume isn't there any more.");
  if (from === to) return { name: to };
  if (lower(from) !== lower(to)) free(to);
  // Something left from a deleted resume of the new name: this one's history doesn't mix with it.
  if (lower(from) !== lower(to)) for (const x of filesOf(to).slice(3)) if (fs.existsSync(x)) fs.renameSync(x, `${x}.old-${Date.now()}`);
  try { await moveAll(from, to, () => moved(from, to)); } catch (e) { throw why(e, "It could not be renamed"); }
  // Working files carry the old name inside; the next compile makes new ones.
  try { fs.rmSync(buildDir(from), { recursive: true, force: true }); } catch { /* only a cache */ }
  return { name: to };
});

export function picture({ name, file, data }) {
  const ext = /\.(png|jpe?g|pdf)$/i.exec(String(file ?? ""))?.[0].toLowerCase();
  if (!ext) throw new Error("Use a PNG, JPG or PDF picture.");
  const bytes = Buffer.from(String(data ?? ""), "base64");
  if (!bytes.length || bytes.length > 10 << 20) throw new Error("The picture has to be smaller than 10 MB.");
  if (!fs.existsSync(texPath(name))) throw new Error("That resume isn't there any more.");
  const base = path.basename(String(file), path.extname(String(file))).normalize("NFKD").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "picture";
  let out = `${base}${ext}`;
  for (let n = 2; fs.existsSync(path.join(filesDir(name), out)); n++) out = `${base}-${n}${ext}`;
  writeWhole(path.join(filesDir(name), out), bytes);
  return { file: out };
}
