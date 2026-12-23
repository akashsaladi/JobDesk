// Send files to the Recycle Bin (Windows) or the Trash (macOS, Linux; see trash-unix.mjs), so a resume deleted from the shelf can be
// restored from there. Nothing is ever deleted for good: if Windows can't recycle a file
// (not on a local drive, the bin is turned off for that drive, the file is too big for
// it) the file is left where it is and reported in failed.
//
//  trash({ paths, ifExists, sent })  ->  { trashed: string[], failed: { path, error }[] }
//
//  paths     files that must exist; anything missing or not allowed is reported in failed
//  ifExists  extra files to take along only when they are there (an HTML draft next to
//            its PDF, say); missing ones are skipped quietly
//  sent      { resume, reports }: jobs that were applied to with this resume. Written down
//            before its files go, so the companies are still known afterwards
//
// Only regular files inside this person's data folder (CAREER_OPS_ROOT) are accepted:
// no folders, no links, nothing that resolves outside it. All the files go in ONE
// PowerShell call, because starting a process is slow on some machines.
//
// How a file is recycled (the C# below, run one file at a time):
//  1. The file must be on a fixed local drive. USB sticks, network drives and the like
//     have no Recycle Bin, and Windows deletes from them for good.
//  2. If another app has the file open (without letting others delete it), stop there:
//     the shell would otherwise show a "File In Use" dialog from a hidden window.
//  3. The shell's IFileOperation does the delete with recycling on and every dialog off,
//     so errors come back as codes. Just before it deletes, Windows tells us whether the
//     file will go to the Recycle Bin (TSF_DELETE_RECYCLE_IF_POSSIBLE in PreDeleteItem).
//     Without that flag it would be deleted for good, so the delete is cancelled. That is
//     Windows' own answer, so it covers a bin turned off for the drive, a file too big for
//     the bin, SUBST drives and policy settings alike.
//  4. Afterwards Windows hands back the item now in the Recycle Bin. A file that is gone
//     without one is reported as lost rather than as safely in the bin.
// Left over: if Windows still chose to delete for good after saying it would recycle,
// FOF_WANTNUKEWARNING makes it ask in a dialog first instead of doing it silently. That
// dialog would come from the hidden PowerShell and hold the call until the timeout, which
// leaves the file alone.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { forgetArchived, rememberSent } from "./resumes.mjs";
import { toTrash } from "./trash-unix.mjs";

const dataRoot = () => process.env.CAREER_OPS_ROOT;

const POWERSHELL = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
  : "powershell.exe";

// Compiled by PowerShell's Add-Type. Trash(path) returns a short code (see WHY below).
const CS = String.raw`
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace JobDeskTrash {
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IShellItem { }

  // IFileOperationProgressSink; only the two delete callbacks matter here.
  [ComImport, Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface ISink {
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int hr);
    [PreserveSig] int PreRenameItem(uint f, IntPtr item, IntPtr name);
    [PreserveSig] int PostRenameItem(uint f, IntPtr item, IntPtr name, int hr, IntPtr made);
    [PreserveSig] int PreMoveItem(uint f, IntPtr item, IntPtr dest, IntPtr name);
    [PreserveSig] int PostMoveItem(uint f, IntPtr item, IntPtr dest, IntPtr name, int hr, IntPtr made);
    [PreserveSig] int PreCopyItem(uint f, IntPtr item, IntPtr dest, IntPtr name);
    [PreserveSig] int PostCopyItem(uint f, IntPtr item, IntPtr dest, IntPtr name, int hr, IntPtr made);
    [PreserveSig] int PreDeleteItem(uint f, IntPtr item);
    [PreserveSig] int PostDeleteItem(uint f, IntPtr item, int hr, IntPtr made);
    [PreserveSig] int PreNewItem(uint f, IntPtr dest, IntPtr name);
    [PreserveSig] int PostNewItem(uint f, IntPtr dest, IntPtr name, IntPtr tmpl, uint attrs, int hr, IntPtr made);
    [PreserveSig] int UpdateProgress(uint total, uint done);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
  }

  [ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOperation {
    [PreserveSig] int Advise(ISink sink, out uint cookie);
    [PreserveSig] int Unadvise(uint cookie);
    [PreserveSig] int SetOperationFlags(uint flags);
    [PreserveSig] int SetProgressMessage(IntPtr msg);
    [PreserveSig] int SetProgressDialog(IntPtr dlg);
    [PreserveSig] int SetProperties(IntPtr props);
    [PreserveSig] int SetOwnerWindow(IntPtr hwnd);
    [PreserveSig] int ApplyPropertiesToItem(IntPtr item);
    [PreserveSig] int ApplyPropertiesToItems(IntPtr items);
    [PreserveSig] int RenameItem(IntPtr item, IntPtr name, IntPtr sink);
    [PreserveSig] int RenameItems(IntPtr items, IntPtr name);
    [PreserveSig] int MoveItem(IntPtr item, IntPtr dest, IntPtr name, IntPtr sink);
    [PreserveSig] int MoveItems(IntPtr items, IntPtr dest);
    [PreserveSig] int CopyItem(IntPtr item, IntPtr dest, IntPtr name, IntPtr sink);
    [PreserveSig] int CopyItems(IntPtr items, IntPtr dest);
    [PreserveSig] int DeleteItem(IShellItem item, IntPtr sink);
    [PreserveSig] int DeleteItems(IntPtr items);
    [PreserveSig] int NewItem(IntPtr dest, uint attrs, IntPtr name, IntPtr tmpl, IntPtr sink);
    [PreserveSig] int PerformOperations();
    [PreserveSig] int GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
  }

  [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
  public class Sink : ISink {
    public bool Refused, InBin; public int Hr;
    public int PreDeleteItem(uint f, IntPtr item) {
      // 0x80 = TSF_DELETE_RECYCLE_IF_POSSIBLE. Without it the file would be deleted for good.
      if ((f & 0x80) == 0) { Refused = true; return unchecked((int)0x800704C7); }
      return 0;
    }
    public int PostDeleteItem(uint f, IntPtr item, int hr, IntPtr made) { Hr = hr; InBin = made != IntPtr.Zero; return 0; }
    public int StartOperations() { return 0; }
    public int FinishOperations(int hr) { return 0; }
    public int PreRenameItem(uint f, IntPtr item, IntPtr name) { return 0; }
    public int PostRenameItem(uint f, IntPtr item, IntPtr name, int hr, IntPtr made) { return 0; }
    public int PreMoveItem(uint f, IntPtr item, IntPtr dest, IntPtr name) { return 0; }
    public int PostMoveItem(uint f, IntPtr item, IntPtr dest, IntPtr name, int hr, IntPtr made) { return 0; }
    public int PreCopyItem(uint f, IntPtr item, IntPtr dest, IntPtr name) { return 0; }
    public int PostCopyItem(uint f, IntPtr item, IntPtr dest, IntPtr name, int hr, IntPtr made) { return 0; }
    public int PreNewItem(uint f, IntPtr dest, IntPtr name) { return 0; }
    public int PostNewItem(uint f, IntPtr dest, IntPtr name, IntPtr tmpl, uint attrs, int hr, IntPtr made) { return 0; }
    public int UpdateProgress(uint total, uint done) { return 0; }
    public int ResetTimer() { return 0; }
    public int PauseTimer() { return 0; }
    public int ResumeTimer() { return 0; }
  }

  public static class Bin {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHCreateItemFromParsingName(string path, IntPtr bc, [In] ref Guid riid, out IShellItem item);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sa, uint disp, uint flags, IntPtr tmpl);
    [DllImport("kernel32.dll")]
    static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool GetVolumePathNameW(string file, StringBuilder root, int len);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern uint GetDriveTypeW(string root);

    public static string Trash(string p) {
      // The volume the file is really on (a drive mounted into a folder counts as its own).
      var root = new StringBuilder(1024);
      if (!GetVolumePathNameW(p, root, root.Capacity) || GetDriveTypeW(root.ToString()) != 3) return "remote";  // 3 = DRIVE_FIXED

      // Open it for delete with full sharing: this fails only if another app holds it
      // open without letting others delete it (32 sharing, 33 lock violation).
      IntPtr h = CreateFileW(p, 0x10080, 7, IntPtr.Zero, 3, 0x00200000, IntPtr.Zero);
      if (h == new IntPtr(-1)) { int e = Marshal.GetLastWin32Error(); if (e == 32 || e == 33) return "locked"; }
      else CloseHandle(h);

      var s = new Sink();
      var iid = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe");
      IShellItem item;
      int hr = SHCreateItemFromParsingName(p, IntPtr.Zero, ref iid, out item);
      if (hr < 0) return "hr:" + hr.ToString("X8");
      var op = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09")));
      bool aborted = false;
      try {
        uint cookie;
        // FOF_SILENT | FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_NOERRORUI | FOF_WANTNUKEWARNING
        // | FOFX_RECYCLEONDELETE | FOFX_EARLYFAILURE
        hr = op.SetOperationFlags(0x4 | 0x10 | 0x40 | 0x400 | 0x4000 | 0x80000 | 0x100000);
        if (hr >= 0) hr = op.Advise(s, out cookie);
        if (hr >= 0) hr = op.DeleteItem(item, IntPtr.Zero);
        if (hr >= 0) hr = op.PerformOperations();
        op.GetAnyOperationsAborted(out aborted);
      } finally { Marshal.ReleaseComObject(op); Marshal.ReleaseComObject(item); }

      if (s.Refused) return "refused";
      if (s.InBin) return "ok";
      if (s.Hr < 0) return "hr:" + s.Hr.ToString("X8");
      if (hr < 0) return "hr:" + hr.ToString("X8");
      if (!File.Exists(p)) return "lost";
      return aborted ? "aborted" : "kept";
    }
  }
}
`;

// The paths travel as JSON in an environment variable, and the C# in another one, so
// nothing is ever pasted into the script text.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition $env:JOBDESK_TRASH_CS
# Windows PowerShell 5.1 hands a JSON array down the pipe as one object, so assign
# first (that unrolls it) and only then make sure it is an array.
$paths = ConvertFrom-Json $env:JOBDESK_TRASH
if ($paths -isnot [array]) { $paths = @($paths) }
$res = @()
for ($i = 0; $i -lt $paths.Count; $i++) {
  try {
    $res += @{ i = $i; c = [JobDeskTrash.Bin]::Trash([string]$paths[$i]) }
  } catch {
    $res += @{ i = $i; c = 'error'; e = $_.Exception.Message }
  }
}
ConvertTo-Json -Compress -InputObject @($res)
`;

const NOT_LOCAL = "This file isn't on a local drive, so Windows can't put it in the Recycle Bin. Delete it yourself in Explorer if you're sure.";
const LOCKED = "It's open in another app. Close it there and try again.";

/** What to tell the person for a code from Trash(). */
function why(row) {
  const c = String(row?.c ?? "");
  if (c === "remote") return NOT_LOCAL;
  if (c === "locked") return LOCKED;
  if (c === "refused") return "Windows would have deleted it for good instead of putting it in the Recycle Bin (the bin may be turned off for this drive, or the file is too big for it), so it was left alone. Delete it yourself in Explorer if you're sure.";
  if (c === "lost") return "Windows removed it without putting it in the Recycle Bin, so it can't be restored from there.";
  if (c === "error") return `Windows could not move it to the Recycle Bin: ${String(row.e ?? "").trim()}`;
  const hr = /^hr:([0-9A-F]{8})$/i.exec(c)?.[1]?.toUpperCase();
  if (hr) {
    // Sharing / lock violations, from the shell's copy engine or from Win32.
    if (["80270027", "80270028", "80070020", "80070021"].includes(hr)) return LOCKED;
    if (["80270021", "80270022", "80270002", "80070005"].includes(hr)) return "Windows won't let Job Desk move it. Check that you can delete it in Explorer.";
    return `Windows could not move it to the Recycle Bin (error 0x${hr}).`;
  }
  return "";
}

/** True when a path relative to the data folder leads outside it. */
const outside = (rel) => !rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel);

/** Why a path is refused, or null when it is a regular file inside the data folder. */
function refuse(p, root) {
  if (typeof p !== "string" || !p.trim()) return "Not a file path.";
  if (!path.isAbsolute(p)) return "Only full paths are accepted.";
  const abs = path.resolve(p);
  if (outside(path.relative(root, abs))) return "That file is outside your data folder.";
  let st;
  try { st = fs.lstatSync(abs); } catch { return "That file does not exist."; }
  if (!st.isFile()) return "Only files can be deleted, not folders or links.";
  // A junction somewhere on the way could still lead outside, so check the real path too.
  try {
    if (outside(path.relative(fs.realpathSync(root), fs.realpathSync(abs)))) return "That file is outside your data folder.";
  } catch { return "That file does not exist."; }
  return null;
}

/** Where Windows really keeps the file. SUBST drives and junctions to other drives are
 *  followed, so the drive check looks at the right disk (deleting through a SUBST drive
 *  skips the Recycle Bin). Null if it can't be resolved. */
function realFile(abs) {
  try {
    let r = fs.realpathSync.native(abs);
    if (r.startsWith("\\\\?\\UNC\\")) r = "\\\\" + r.slice(8);
    else if (r.startsWith("\\\\?\\")) r = r.slice(4);
    return r;
  } catch { return null; }
}

function recycle(files) {
  return new Promise((resolve) => {
    execFile(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT], {
      env: { ...process.env, JOBDESK_TRASH: JSON.stringify(files), JOBDESK_TRASH_CS: CS },
      windowsHide: true, timeout: 60_000, maxBuffer: 4 << 20,
    }, (err, stdout, stderr) => {
      let rows = [];
      try { rows = JSON.parse(String(stdout ?? "").trim() || "[]"); } catch { /* fall through to the disk check */ }
      const fault = err?.killed ? "Windows took too long to move it to the Recycle Bin." : String(stderr || err?.message || "").trim().split(/\r?\n/)[0];
      resolve({ rows: Array.isArray(rows) ? rows : [rows], fault });
    });
  });
}

export async function trash(a = {}) {
  const root = dataRoot();
  if (!root) throw new Error("No data folder is set.");
  const base = path.resolve(root);
  const trashed = [];
  const failed = [];
  const ok = [];  // { abs, real }
  const seen = new Set();
  const take = (p, optional) => {
    const key = typeof p === "string" ? (process.platform === "linux" ? path.resolve(p) : path.resolve(p).toLowerCase()) : String(p);
    if (seen.has(key)) return;
    seen.add(key);
    let no = refuse(p, base);
    const abs = no ? null : path.resolve(p);
    const real = abs && realFile(abs);
    if (abs && !real) no = "That file does not exist.";
    else if (real && real.startsWith("\\\\")) no = NOT_LOCAL;
    if (!no) ok.push({ abs, real });
    else if (!(optional && no === "That file does not exist.")) failed.push({ path: String(p), error: no });
  };
  for (const p of Array.isArray(a.paths) ? a.paths : []) take(p, false);
  for (const p of Array.isArray(a.ifExists) ? a.ifExists : []) take(p, true);
  if (!ok.length) return { trashed, failed };
  if (a.sent) rememberSent(a.sent);
  const done = () => {
    try { forgetArchived(trashed); } catch { /* the files are in the bin either way */ }
    return { trashed, failed };
  };

  if (process.platform !== "win32") {
    const why = await toTrash(ok.map((f) => f.real));
    // As on Windows, what is on disk afterwards decides.
    ok.forEach(({ abs }, i) => {
      if (!why[i] && !fs.existsSync(abs)) trashed.push(abs);
      else failed.push({ path: abs, error: why[i] || "It could not be moved to the Trash." });
    });
    return done();
  }

  const { rows, fault } = await recycle(ok.map((f) => f.real));
  const byIndex = new Map(rows.filter((r) => r && Number.isInteger(r.i)).map((r) => [r.i, r]));
  // What is on disk afterwards is the answer: a file counts as trashed only if it's gone.
  ok.forEach(({ abs }, i) => {
    const row = byIndex.get(i);
    if (!fs.existsSync(abs)) {
      if (row?.c === "lost") failed.push({ path: abs, error: why(row) });
      else trashed.push(abs);
    } else failed.push({ path: abs, error: why(row) || fault || "Windows did not move it to the Recycle Bin." });
  });
  return done();
}
