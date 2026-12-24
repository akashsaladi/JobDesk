#!/usr/bin/env node
// The text of a release: what changed, which file to download for each system, how to
// open it the first time, and the checksums. Prints Markdown.
//   node scripts/release-notes.mjs <version> <folder with the files>
import fs from "node:fs";
import path from "node:path";
import { changes } from "./changes.mjs";

const [version, dir] = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => f.startsWith("JobDesk_")).sort();
const mb = (f) => `${Math.round(fs.statSync(path.join(dir, f)).size / 1048576)} MB`;
const KINDS = [
  [/windows_x64/, "Windows 10 and 11 (most PCs)"],
  [/windows_arm64/, "Windows 11 on ARM"],
  [/macos_apple-silicon\.dmg/, "Mac with an Apple chip (M1 or newer)"],
  [/macos_intel\.dmg/, "Mac with an Intel chip"],
  [/linux_x64\.AppImage/, "Linux, any distribution"],
  [/linux_x64\.deb/, "Ubuntu, Debian, Mint"],
  [/linux_x64\.rpm/, "Fedora, openSUSE"],
  [/linux_arm64\.AppImage/, "Linux on ARM, any distribution"],
  [/linux_arm64\.deb/, "Ubuntu, Debian on ARM"],
  [/linux_arm64\.rpm/, "Fedora on ARM"],
  [/android/, "Android phones and tablets"],
];
const missing = KINDS.filter(([r]) => !files.some((f) => r.test(f)));
if (missing.length) { console.error(`Missing from this release: ${missing.map(([, n]) => n).join(", ")}`); process.exit(1); }

const rows = KINDS.map(([r, name]) => { const f = files.find((x) => r.test(x)); return `| ${name} | \`${f}\` | ${mb(f)} |`; });
console.log(`${changes(version)}

## Download

| Your device | File | Size |
| :-- | :-- | :-- |
${rows.join("\n")}

## Opening it the first time

- **Windows:** the installer isn't signed. If SmartScreen appears, choose **More info**, then **Run anyway**.
- **macOS:** the app isn't notarised by Apple. Drag it to Applications and open it once. When macOS blocks it, go to System Settings > Privacy & Security and choose **Open Anyway**.
- **Linux:** for the AppImage, run \`chmod +x\` on the file, then open it. For the others, use \`sudo apt install ./file.deb\` or \`sudo dnf install ./file.rpm\` (\`sudo zypper install\` on openSUSE).
- **Android:** open the APK on the phone and allow your browser or file app to install it. Then in Job Desk on your computer, open Settings, turn on **Use Job Desk on your phone**, choose **Add a phone** and scan the code with the phone.

From 0.3.7 on, Job Desk tells you about new versions and installs them on a computer when you choose **Update now**. To update an older one, close Job Desk and install this version over it. Your data folder stays as it is either way.

SHA-256 checksums are in \`SHA256SUMS.txt\`.`);
