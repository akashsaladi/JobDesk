// Reads a resume someone picks on this computer. The engine reads PDF, LaTeX and text; Word
// files are read here with mammoth.
import { open as pickFile } from "@tauri-apps/plugin-dialog";
import { readResumeFile } from "./api";

/** `text` is what the AI lays out. `words` is the same to read as it is, without LaTeX commands. */
export type ResumeText = { name: string; kind: "pdf" | "docx" | "latex" | "markdown" | "text"; text: string; words: string };

export async function pickResume() {
  const path = await pickFile({ title: "Choose your resume", filters: [{ name: "Resume", extensions: ["pdf", "docx", "tex", "md", "markdown", "txt"] }] });
  return typeof path === "string" ? path : null;
}

// Word -> plain text: mammoth's HTML, one line per paragraph or list item.
async function wordText(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const { default: mammoth } = await import("mammoth/mammoth.browser.js");
  const { value } = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer });
  const doc = new DOMParser().parseFromString(value, "text/html");
  return [...doc.body.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6, td")]
    .map((el) => (el.tagName === "LI" ? "- " : "") + (el.textContent ?? "").trim()).filter((l) => l && l !== "- ").join("\n");
}

export async function readResume(person: string, path: string): Promise<ResumeText> {
  const f = await readResumeFile(person, path);
  const text = f.kind === "docx" ? await wordText(f.base64 ?? "") : (f.text ?? "");
  const words = f.words ?? text;
  if (words.trim().length < 40) throw new Error("That file has too little text to be a resume. If it's a scan, use the Word or LaTeX version, or paste the text.");
  return { name: f.name, kind: f.kind, text, words };
}

/** The name and email a resume starts with, to fill in a form the person then checks. */
export function whoseResume(words: string) {
  const lines = words.split("\n").map((l) => l.replace(/^[#*\s]+|[*\s]+$/g, "").trim()).filter(Boolean);
  const name = lines.slice(0, 4).map((l) => l.split(/\s*[|•·]\s*/)[0].trim()).find((l) => /^[\p{L}.'’ -]{3,60}$/u.test(l) && l.split(/\s+/).length >= 2 && l.split(/\s+/).length <= 5 && !/\b(?:resume|curriculum|vitae|profile|summary|engineer|developer|student|objective)\b/i.test(l)) ?? "";
  return {
    name: name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s.'’-])\p{L}/gu, (c) => c.toUpperCase()) : name,
    email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(words)?.[0] ?? "",
  };
}
