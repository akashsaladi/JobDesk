// Run before packaging: renders build/icon.png from icon.svg and, for a local
// build, writes checkout.json so the installed app knows which checkout to open.
// `--release` leaves checkout.json out: a published installer must not carry
// this machine's path, and the app finds ~/career-ops or asks instead.
// Uses the Playwright that the career-ops checkout already installs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const checkout = path.resolve(here, "..");

const checkoutFile = path.join(here, "checkout.json");
if (process.argv.includes("--release")) {
  fs.rmSync(checkoutFile, { force: true });
  console.log("release build: no checkout.json");
} else {
  fs.writeFileSync(checkoutFile, JSON.stringify({ checkout }, null, 2) + "\n");
  console.log(`checkout.json → ${checkout}`);
}

const svg = fs.readFileSync(path.join(here, "icon.svg"), "utf8");
const { chromium } = createRequire(path.join(checkout, "package.json"))("playwright");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const sized = svg.replace(/width="\d+" height="\d+"/, 'width="512" height="512"');
  await page.setContent(`<html><body style="margin:0;background:transparent">${sized}</body></html>`);
  fs.mkdirSync(path.join(here, "build"), { recursive: true });
  await page.locator("svg").screenshot({ path: path.join(here, "build", "icon.png"), omitBackground: true });
  console.log("build/icon.png written");
} finally {
  await browser.close();
}
