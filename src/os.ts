// Which system Job Desk is running on, and what things are called there.
const ua = navigator.userAgent;
export type OS = "win" | "mac" | "linux" | "android";
export const os: OS = /Android/.test(ua) ? "android" : /Mac OS X|Macintosh/.test(ua) ? "mac" : /Windows/.test(ua) ? "win" : "linux";
/** Job Desk on a phone: it shows the computer's data and has no engine of its own. */
export const isPhone = os === "android";

export const trashName = os === "win" ? "Recycle Bin" : isPhone ? "computer's trash" : "Trash";
export const filesApp = os === "win" ? "Explorer" : os === "mac" ? "Finder" : "the file manager";
/** The LaTeX that Setup installs. */
export const latexApp = os === "win" ? "MiKTeX" : os === "mac" ? "BasicTeX" : "TeX Live";
export const latexUrl = os === "win" ? "https://miktex.org/download" : os === "mac" ? "https://tug.org/mactex/morepackages.html" : "https://tug.org/texlive/";
/** The key held for shortcuts, as printed on the keyboard. */
export const modKey = os === "mac" ? "⌘" : "Ctrl";

/** A path from folders and a file name, written the way the first folder is. On a phone
 *  the folders are the computer's, whichever system that runs. */
export const joinPath = (first: string, ...rest: string[]) => [first.replace(/[\\/]+$/, ""), ...rest].join(/^[A-Za-z]:|^\\\\/.test(first) ? "\\" : "/");
/** Engine messages can name a file by its full path. The person needs the message, not the path. */
export const hidePaths = (msg: string) => msg.replace(/[A-Z]:\\[^\s)]+|(?<![\w:/.])\/(?:Users|home|tmp|var|private|opt|usr|Applications|mnt|media|run)\/[^\s)]+/g, "a file");
