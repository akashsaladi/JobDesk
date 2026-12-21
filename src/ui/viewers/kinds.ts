// Which viewer shows which file, picked by extension, plus small helpers for
// reading a local file through Tauri's asset protocol.
import { convertFileSrc } from "@tauri-apps/api/core";

export type Kind = "pdf" | "image" | "docx" | "markdown" | "text" | "table" | "html" | "video" | "audio" | "other";

const BY_EXT: Record<string, Kind> = {};
const add = (kind: Kind, exts: string) => exts.split(" ").forEach((e) => { BY_EXT[e] = kind; });
add("pdf", "pdf");
add("image", "png jpg jpeg gif webp bmp svg ico avif");
add("docx", "docx");
add("markdown", "md markdown");
add("text", "txt log tex json yml yaml xml ini cfg js mjs ts tsx py css bib sty cls");
add("table", "csv tsv");
add("html", "html htm");
add("video", "mp4 webm mov m4v");
add("audio", "mp3 wav ogg m4a");

export const extOf = (path: string) => {
  const name = path.split(/[\\/]/).pop() || "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};

export const kindOf = (path: string): Kind => BY_EXT[extOf(path)] ?? "other";

export const KIND_ICON: Record<Kind, string> = {
  pdf: "doc", image: "image", docx: "doc", markdown: "doc", text: "code", table: "table",
  html: "code", video: "film", audio: "mic", other: "doc",
};

/** The asset URL for a file, with a stamp so a rewritten file isn't served from cache. */
export const assetUrl = (path: string, stamp: number) => {
  const src = convertFileSrc(path);
  return `${src}${src.includes("?") ? "&" : "?"}v=${stamp}`;
};

async function get(path: string, stamp: number) {
  const res = await fetch(assetUrl(path, stamp), { cache: "no-store" });
  if (!res.ok) throw new Error(res.status === 404 ? "The file isn't there any more." : `Could not read the file (HTTP ${res.status}).`);
  return res;
}

export const readBytes = async (path: string, stamp: number) => (await get(path, stamp)).arrayBuffer();

/** Text as UTF-8 (a UTF-16 file with a BOM is decoded as such). */
export async function readText(path: string, stamp: number) {
  const buf = new Uint8Array(await readBytes(path, stamp));
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  return new TextDecoder("utf-8").decode(buf); // drops a UTF-8 BOM by itself
}
