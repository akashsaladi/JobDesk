// Versions of a .tex file, saved after each successful compile so any of them can be
// restored. Kept beside the file: {data}/output/latex/.history/<Name>/<stamp>.tex
//
// A compile you start yourself (Ctrl+S, the Compile button, a rebuild) always saves
// a version. Compiles that run on their own while you type save at most one version
// every few minutes, so an hour of editing doesn't leave hundreds of near copies.
import fs from "node:fs";
import path from "node:path";

const KEEP = 100;
const AUTO_GAP_MS = 5 * 60_000;
const ID = /^\d{8}-\d{6}-\d{3}$/;

const two = (n, w = 2) => String(n).padStart(w, "0");
const stampOf = (d) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}-${two(d.getMilliseconds(), 3)}`;
function timeOf(id) {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})$/.exec(id);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime() : 0;
}

/** Newest first: [{ id, time, bytes, lines }] */
export function list(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".tex") && ID.test(f.slice(0, -4))).sort().reverse().map((f) => {
    const id = f.slice(0, -4);
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    return { id, time: timeOf(id), bytes: Buffer.byteLength(text), lines: text.split("\n").length };
  });
}

export function read(dir, id) {
  if (!ID.test(String(id))) throw new Error("That version does not exist.");
  const file = path.join(dir, `${id}.tex`);
  if (!fs.existsSync(file)) throw new Error("That version does not exist.");
  return fs.readFileSync(file, "utf8");
}

/** Save `content` as a new version unless it matches the newest one. Returns the new id or null. */
export function save(dir, content, { auto = false, now = new Date() } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".tex") && ID.test(f.slice(0, -4))).sort();
  const newest = files[files.length - 1];
  if (newest) {
    if (fs.readFileSync(path.join(dir, newest), "utf8") === content) return null;
    if (auto && now.getTime() - timeOf(newest.slice(0, -4)) < AUTO_GAP_MS) return null;
  }
  let id = stampOf(now);
  while (fs.existsSync(path.join(dir, `${id}.tex`))) id = stampOf(new Date(timeOf(id) + 1));
  fs.writeFileSync(path.join(dir, `${id}.tex`), content, "utf8");
  for (const old of [...files, `${id}.tex`].sort().slice(0, -KEEP)) fs.rmSync(path.join(dir, old), { force: true });
  return id;
}
