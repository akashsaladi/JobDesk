// SyncTeX lookups without the synctex program: on some machines every MiKTeX program
// takes seconds just to start, which is too slow for a click. The .synctex.gz file
// pdfTeX writes is plain text once unzipped; this reads the boxes and positions in it.
//
// Coordinates going in and out are PDF points (1/72 in) from the page's top-left
// corner, the same numbers the synctex program prints.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// "(1,10:8799518,9651486:22609920,455111,127431"  -> type, input tag, line, h, v, [W, H, D]
const RECORD = /^([[(vhxkg$])(\d+),(\d+):(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/;

// Windows and macOS ignore case in file names; Linux does not.
const fold = (p) => (process.platform === "linux" ? p : p.toLowerCase());
const norm = (p) => fold(path.resolve(p).replace(/\\/g, "/"));

// Glue and kerns at the end of a printed line are tagged with the NEXT source line
// (TeX has read ahead by the time it ends the paragraph), so characters and boxes are
// the reliable records; glue and kerns count only where a line has nothing else.
const SOLID = new Set(["x", "h", "v", "$"]);
const solidFirst = (recs) => { const s = recs.filter((r) => SOLID.has(r.type)); return s.length ? s : recs; };

/**
 * Parse a SyncTeX file into per-page boxes (h- and v-boxes) and points (glue, kerns,
 * characters...), each with the line of `texFile` it came from. Records from other
 * inputs (class files, packages) are kept only as containers.
 */
export function parseSynctex(text, texFile) {
  const want = norm(texFile);
  const base = fold(path.basename(texFile));
  const inputs = new Map();
  let unit = 1, mag = 1000, xOff = 0, yOff = 0;
  const pages = new Map();
  let page = null;
  const stack = [];
  const toPt = (sp) => (sp * unit * (mag / 1000)) / 65536 * (72 / 72.27);

  for (const line of text.split(/\r?\n/)) {
    if (page === null) {
      let m;
      if ((m = /^Input:(\d+):(.*)$/.exec(line))) inputs.set(m[1], m[2]);
      else if ((m = /^Unit:(-?\d+)/.exec(line))) unit = Number(m[1]);
      else if ((m = /^Magnification:(-?\d+)/.exec(line))) mag = Number(m[1]) || 1000;
      else if ((m = /^X Offset:(-?\d+)/.exec(line))) xOff = Number(m[1]);
      else if ((m = /^Y Offset:(-?\d+)/.exec(line))) yOff = Number(m[1]);
      else if ((m = /^\{(\d+)/.exec(line))) { page = Number(m[1]); pages.set(page, { boxes: [], points: [] }); }
      continue;
    }
    if (line.startsWith("}")) { page = null; stack.length = 0; continue; }
    if (line === ")" || line === "]") { stack.pop(); continue; }
    if (line.startsWith("Input:")) { const m = /^Input:(\d+):(.*)$/.exec(line); if (m) inputs.set(m[1], m[2]); continue; }
    const m = RECORD.exec(line);
    if (!m) continue;
    const [, type, tag, ln, h, v, W, H, D] = m;
    const file = inputs.get(tag) ?? "";
    const ours = norm(file) === want || fold(path.basename(file)) === base;
    const rec = {
      type, line: ours ? Number(ln) : null,
      x: toPt(Number(h) + xOff), y: toPt(Number(v) + yOff),
      w: W != null ? toPt(Number(W)) : 0, h: H != null ? toPt(Number(H)) : 0, d: D != null ? toPt(Number(D)) : 0,
      parent: stack.length ? stack[stack.length - 1] : null,
    };
    const pg = pages.get(page);
    if (type === "(" || type === "[") { pg.boxes.push(rec); stack.push(rec); }
    else if (type === "h" || type === "v") pg.boxes.push(rec);
    else pg.points.push(rec);
  }
  return pages;
}

/** The innermost horizontal box (a line of text) around a record, as a rectangle. */
function lineBox(rec) {
  for (let b = rec.parent; b; b = b.parent) {
    if (b.type === "(" && b.w > 0) return { x: b.x, y: b.y - b.h, w: b.w, h: Math.max(b.h + b.d, 6) };
  }
  return { x: rec.x, y: rec.y - 8, w: Math.max(rec.w, 40), h: 10 };
}

/**
 * Source line -> where it shows in the PDF. Uses the line itself, or the nearest
 * line after it that produced output (a blank line or a command with no output
 * maps to what follows). Returns the page and one rectangle around the matching
 * text lines on the first page they appear on.
 */
export function forward(pages, line, reach = 30) {
  for (let target = line; target <= line + reach; target++) {
    for (const [page, { boxes, points }] of [...pages].sort((a, b) => a[0] - b[0])) {
      const all = [...points, ...boxes.filter((b) => b.type === "h")].filter((r) => r.line === target);
      if (!all.length) continue;
      const hits = solidFirst(all);
      const rects = hits.map(lineBox);
      const x0 = Math.min(...rects.map((r) => r.x)), y0 = Math.min(...rects.map((r) => r.y));
      const x1 = Math.max(...rects.map((r) => r.x + r.w)), y1 = Math.max(...rects.map((r) => r.y + r.h));
      return { page, line: target, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
  }
  return null;
}

/**
 * A point in the PDF -> the source line. Finds the text line (h-box) under the
 * point, or the nearest one on that page, then the record in it closest to the
 * left of the point.
 */
export function reverse(pages, page, x, y) {
  const pg = pages.get(page);
  if (!pg) return null;
  const lines = pg.boxes.filter((b) => b.type === "(" && b.w > 0);
  if (!lines.length) return null;
  const dist = (b) => {
    const top = b.y - b.h, bottom = b.y + b.d;
    const dy = y < top ? top - y : y > bottom ? y - bottom : 0;
    const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - (b.x + b.w) : 0;
    return dy * 4 + dx; // a line above or below is further away than one to the side
  };
  // Closest first; among boxes containing the point, the smallest (innermost) wins.
  const best = lines.reduce((a, b) => {
    const da = dist(a), db = dist(b);
    if (da !== db) return db < da ? b : a;
    return b.w * (b.h + b.d) < a.w * (a.h + a.d) ? b : a;
  });
  const inside = solidFirst([...pg.points, ...pg.boxes].filter((r) => r.line != null && r !== best && within(r, best)));
  const left = inside.filter((r) => r.x <= x + 0.5).sort((a, b) => b.x - a.x)[0];
  const pick = left ?? inside.sort((a, b) => a.x - b.x)[0];
  const ln = pick?.line ?? best.line;
  return ln != null ? { line: ln } : null;
}

const within = (r, box) => { for (let p = r.parent; p; p = p.parent) if (p === box) return true; return false; };

const cache = new Map();

/** Parsed SyncTeX for a compiled file, cached until the file changes. */
export function load(synctexPath, texFile) {
  let stat;
  try { stat = fs.statSync(synctexPath); } catch { return null; }
  const hit = cache.get(synctexPath);
  if (hit && hit.mtime === stat.mtimeMs && hit.tex === texFile) return hit.pages;
  const text = zlib.gunzipSync(fs.readFileSync(synctexPath)).toString("utf8");
  const pages = parseSynctex(text, texFile);
  cache.set(synctexPath, { mtime: stat.mtimeMs, tex: texFile, pages });
  return pages;
}
