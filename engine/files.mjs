// Every file in this person's data folder, for the "My files" screen.
//
//  list   walks {data} and returns { root, files, cut }: newest first, with each
//         file's absolute path, path relative to {data} (forward slashes), name,
//         lowercase extension, size and modified time.
//
// Hidden folders (.build, .history, .git…) and node_modules are skipped, as are
// hidden files and Office lock files (~$…). Symlinks are not followed.
// Saved web answers (data/cache) are read last, so when there are too many files
// it is those that are left out, not someone's documents.
import fs from "node:fs";
import path from "node:path";

const dataRoot = () => process.env.CAREER_OPS_ROOT;
const MAX_DEPTH = 5;
const MAX_FILES = 3000;
const LAST = "data/cache";

const skipDir = (name) => name.startsWith(".") || name === "node_modules";
const skipFile = (name) => name.startsWith(".") || name.startsWith("~$");

export async function list() {
  const root = dataRoot();
  if (!root) throw new Error("No data folder is set for this person.");
  const files = [];
  let cut = false;
  const last = [];

  async function walk(dir, depth) {
    if (cut) return;
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; } // unreadable folder
    const subdirs = [];
    for (const e of entries) {
      // Dirent says isSymbolicLink() for links, and neither file nor directory, so they drop out here.
      if (e.isDirectory()) { if (!skipDir(e.name)) subdirs.push(path.join(dir, e.name)); continue; }
      if (!e.isFile() || skipFile(e.name)) continue;
      if (files.length >= MAX_FILES) { cut = true; return; }
      const abs = path.join(dir, e.name);
      let st;
      try { st = await fs.promises.stat(abs); } catch { continue; } // gone or locked
      const dot = e.name.lastIndexOf(".");
      files.push({
        path: abs,
        rel: path.relative(root, abs).split(path.sep).join("/"),
        name: e.name,
        ext: dot > 0 ? e.name.slice(dot + 1).toLowerCase() : "",
        bytes: st.size,
        mtime: Math.round(st.mtimeMs),
      });
    }
    if (depth >= MAX_DEPTH) return;
    for (const d of subdirs) {
      if (path.relative(root, d).split(path.sep).join("/") === LAST) last.push([d, depth + 1]);
      else await walk(d, depth + 1);
    }
  }

  await walk(path.resolve(root), 0);
  for (const [d, depth] of last) await walk(d, depth);
  files.sort((a, b) => b.mtime - a.mtime);
  return { root: path.resolve(root), files, cut, limit: MAX_FILES };
}
