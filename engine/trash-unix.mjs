// Moving files to the Trash on macOS and Linux (trash.mjs does Windows itself).
//
//  toTrash(files)  ->  one entry per file: null when it is in the Trash, else why not
//
// Nothing is ever deleted for good: a file that can't go to the Trash stays where it is.
//
// macOS: Foundation's own trashItemAtURL, called through osascript's JavaScript. It needs
// no permission prompt (asking Finder would) and takes every file in one call.
// Linux: the freedesktop.org Trash specification, the one GNOME, KDE and the others read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";

const JXA = `
ObjC.import("Foundation");
function run(argv) {
  return JSON.stringify(argv.map(function (p) {
    var err = Ref();
    var ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(p), null, err);
    return ok ? null : (ObjC.unwrap(err[0].localizedDescription) || "macOS could not move it to the Trash.");
  }));
}`;

function mac(files) {
  return new Promise((resolve) => {
    execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", JXA, ...files], { timeout: 60_000, maxBuffer: 4 << 20 }, (err, stdout, stderr) => {
      try {
        const rows = JSON.parse(String(stdout).trim());
        if (Array.isArray(rows) && rows.length === files.length) return resolve(rows);
      } catch { /* below */ }
      const why = err?.killed ? "macOS took too long to move it to the Trash." : String(stderr || err?.message || "macOS could not move it to the Trash.").trim().split("\n")[0];
      resolve(files.map(() => why));
    });
  });
}

const dev = (p) => fs.statSync(p).dev;
const pad = (n) => String(n).padStart(2, "0");
/** Local time as the spec wants it: YYYY-MM-DDThh:mm:ss. */
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** The top folder of the disk a file is on. */
function mountTop(file) {
  let at = path.dirname(file);
  const d = dev(at);
  for (;;) {
    const up = path.dirname(at);
    if (up === at || dev(up) !== d) return at;
    at = up;
  }
}

/** The Trash for a file: the home one on the same disk, else the one at the top of its own disk. */
function trashFor(file) {
  const home = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "Trash");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  if (dev(home) === fs.lstatSync(file).dev) return { dir: home, stored: file };
  const top = mountTop(file);
  const uid = process.getuid();
  // An admin-made .Trash counts only when it is a real, sticky folder.
  const shared = path.join(top, ".Trash");
  let dir = path.join(top, `.Trash-${uid}`);
  try { const s = fs.lstatSync(shared); if (s.isDirectory() && (s.mode & 0o1000)) dir = path.join(shared, String(uid)); } catch { /* none */ }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw new Error("The Trash on this disk is not usable.");
  return { dir, stored: path.relative(top, file) };
}

function linuxOne(file) {
  try {
    const { dir, stored } = trashFor(file);
    fs.mkdirSync(path.join(dir, "files"), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(dir, "info"), { recursive: true, mode: 0o700 });
    const { name, ext } = path.parse(file);
    const text = `[Trash Info]\nPath=${stored.split("/").map(encodeURIComponent).join("/")}\nDeletionDate=${stamp()}\n`;
    for (let i = 1; i < 10_000; i++) {
      const as = i === 1 ? name + ext : `${name}.${i}${ext}`;
      const info = path.join(dir, "info", `${as}.trashinfo`);
      const to = path.join(dir, "files", as);
      // Creating the info file claims the name, so two apps never pick the same one.
      try { fs.writeFileSync(info, text, { flag: "wx", mode: 0o600 }); } catch (e) { if (e.code === "EEXIST") continue; throw e; }
      if (fs.existsSync(to)) { fs.rmSync(info, { force: true }); continue; }
      try { fs.renameSync(file, to); return null; } catch (e) { fs.rmSync(info, { force: true }); throw e; }
    }
    return "The Trash already holds too many files with this name.";
  } catch (e) {
    if (e.code === "EACCES" || e.code === "EPERM" || e.code === "EROFS") return "You don't have permission to move it to the Trash.";
    return `It could not be moved to the Trash: ${e.message}`;
  }
}

export async function toTrash(files) {
  return process.platform === "darwin" ? mac(files) : files.map(linuxOne);
}
