// Signs packages for updates inside the app, and checks a signature the way the app does.
// The key comes from TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = (b64) => Buffer.from(b64, "base64").toString("utf8");

export const hasKey = () => !!process.env.TAURI_SIGNING_PRIVATE_KEY;

/** The signature of a file, bound to one version of the app. */
export function sign(file, version) {
  execFileSync(process.execPath, [path.join(repo, "node_modules/@tauri-apps/cli/tauri.js"), "signer", "sign", "--app-version", version, path.resolve(file)], { stdio: ["ignore", "ignore", "inherit"] });
  const signature = fs.readFileSync(`${file}.sig`, "utf8").trim();
  fs.rmSync(`${file}.sig`);
  return signature;
}

/** Throws unless the key in tauri.conf.json, which is inside every installed app, accepts it. */
export function verify(file, signature, version) {
  const conf = JSON.parse(fs.readFileSync(path.join(repo, "src-tauri/tauri.conf.json"), "utf8"));
  const pub = Buffer.from(text(conf.plugins.updater.pubkey).trim().split("\n")[1], "base64");
  const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pub.subarray(10)]), format: "der", type: "spki" });
  const [, main, comment, whole] = text(signature).trim().split("\n");
  const raw = Buffer.from(main, "base64"), trusted = comment.replace(/^trusted comment: /, "").trimEnd();
  const fail = (why) => { throw new Error(`${path.basename(file)}: ${why}`); };
  if (raw.subarray(0, 2).toString() !== "ED") fail("unknown kind of signature");
  if (!raw.subarray(2, 10).equals(pub.subarray(2, 10))) fail("signed with a different key than the one in tauri.conf.json");
  if (!crypto.verify(null, crypto.createHash("blake2b512").update(fs.readFileSync(file)).digest(), key, raw.subarray(10))) fail("the signature doesn't match the file");
  if (!crypto.verify(null, Buffer.concat([raw.subarray(10), Buffer.from(trusted)]), key, Buffer.from(whole, "base64"))) fail("the signature's comment was changed");
  if (!trusted.split("\t").includes(`version:${version}`)) fail(`not signed as version ${version}`);
}
