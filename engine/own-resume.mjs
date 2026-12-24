// Resumes a person writes themselves in the LaTeX editor: start one, rename one, add a picture.
//
//  create   { name, start, from?, content? }  start: "one-page" | "classic" | "blank" | "copy" | "code"
//  rename   { from, to }                       every file, and every job that uses it, follows
//  mainFile { content }                       the main resume becomes a LaTeX file they have already
//  picture  { name, file, data }               for \includegraphics; kept in output/latex/files/<name>/
//
// They are marked `own` in data/resumes.json. The fact check then only gives a note: what
// someone writes about themselves doesn't have to be in their profile first.
import fs from "node:fs";
import path from "node:path";
import { compile, filesDir, inTurn, historyDir, buildDir, keepVersion, pdfPath, profile, safeName, startText, texPath, withFontMaps } from "./latex.mjs";
import { patient, writeWhole } from "./cv-draft-keep.mjs";
import { exists, isMain, moved, noteOwn, noteOwnMain } from "./resumes.mjs";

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

/** The main resume is this file from now on. What it was before stays under History. */
export async function mainFile({ content }) {
  const text = whole(content), name = safeName(String(profile()?.candidate?.full_name ?? ""));
  if (!name || !isMain(name)) throw new Error("Write your full name in My profile first.");
  keepVersion(name);
  noteOwnMain(name);
  return { name, ...(await compile(name, text)) };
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
  const html = (n) => pdfPath(n).replace(/\.pdf$/, ".html");
  const pairs = [[pdfPath(from), pdfPath(to)], [texPath(from), texPath(to)], [html(from), html(to)], [historyDir(from), historyDir(to)], [filesDir(from), filesDir(to)]];
  // Something left from a deleted resume of the new name: this one's history doesn't mix with it.
  if (lower(from) !== lower(to)) for (const [, x] of pairs.slice(3)) if (fs.existsSync(x)) fs.renameSync(x, `${x}.old-${Date.now()}`);
  const done = [];
  try {
    for (const p of pairs) if (move(...p)) done.push(p);
    await moved(from, to);
  } catch (e) {
    // All of it or none of it.
    for (const [x, y] of done.reverse()) { try { patient(() => fs.renameSync(y, x)); } catch { /* said below */ } }
    throw new Error(/EBUSY|EPERM|EACCES/.test(String(e?.code)) ? "The resume is open in another app. Close it there and try again." : `It could not be renamed: ${e.message}`);
  }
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
