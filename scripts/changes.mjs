// What changed in a version, from CHANGELOG.md. The release page and the note inside the
// app both show it, so a version can't go out without it.
import fs from "node:fs";

export function changes(version) {
  const all = fs.readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const part = all.split(/^## /m).find((p) => p.split("\n")[0].trim() === version);
  const text = part?.split("\n").slice(1).join("\n").trim();
  if (!text) throw new Error(`CHANGELOG.md has nothing about ${version}. Write what changed first.`);
  return text;
}
