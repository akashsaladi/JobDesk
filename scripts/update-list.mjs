#!/usr/bin/env node
// Writes latest.json, which tells installed apps about a new version: what changed, and the
// signed package for each system. GitHub serves the one from the newest published release.
//   node scripts/update-list.mjs <version> <folder with the packages>
import fs from "node:fs";
import path from "node:path";
import { changes } from "./changes.mjs";
import { sign, verify } from "./signing.mjs";

const [version, dir] = process.argv.slice(2);
const FILES = {
  "windows-x86_64-nsis": "windows_x64-setup.exe", "windows-aarch64-nsis": "windows_arm64-setup.exe",
  "darwin-aarch64-app": "macos_apple-silicon.app.tar.gz", "darwin-x86_64-app": "macos_intel.app.tar.gz",
  "linux-x86_64-appimage": "linux_x64.AppImage", "linux-x86_64-deb": "linux_x64.deb", "linux-x86_64-rpm": "linux_x64.rpm",
  "linux-aarch64-appimage": "linux_arm64.AppImage", "linux-aarch64-deb": "linux_arm64.deb", "linux-aarch64-rpm": "linux_arm64.rpm",
};
const platforms = {};
for (const [system, end] of Object.entries(FILES)) {
  const name = `JobDesk_${version}_${end}`, file = path.join(dir, name);
  const signature = sign(file, version);
  verify(file, signature, version);
  platforms[system] = { url: `https://github.com/akashsaladi/JobDesk/releases/download/v${version}/${name}`, signature };
  console.log(`signed ${name}`);
}
fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ version, notes: changes(version), pub_date: new Date().toISOString(), platforms }, null, 2));
