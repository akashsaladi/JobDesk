// /api/cv-preflight: what a tailored-CV run needs from cv.md, asked before
// the AI starts, and the save of what the user typed. A form opened before
// cv.md changed must not overwrite that change, and a save keeps a backup.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import "../helpers/web-ts-alias-loader.mjs";
import { saveCvDraft } from "../../src/lib/cv-draft-store.mjs";

const REPO = path.resolve(import.meta.dirname, "../../..");

const nextServerStub = `export class NextResponse extends Response {
  static json(body, init = {}) {
    const headers = new Headers(init.headers || {});
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
  }
}`;
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return { url: "data:text/javascript," + encodeURIComponent(${JSON.stringify(nextServerStub)}), shortCircuit: true };
    return nextResolve(specifier, context);
  }
`)}`, import.meta.url);

const { GET, POST } = await import("../../src/app/api/cv-preflight/route.ts");

const CV = [
  "# CV -- Fixture",
  "",
  "## Work Experience",
  "",
  "### Lab (UROP) -- City",
  "",
  "**Undergraduate Researcher**",
  "",
  "- Built an autoencoder.",
  "",
  "### Acme -- Remote",
  "",
  "**Engineer**",
  "Jan 2024 - Present",
  "",
].join("\n");

async function withDataRoot(fn) {
  const saved = new Map(Object.entries(process.env).filter(([k]) => k.startsWith("CAREER_OPS_")));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cv-preflight-route-"));
  try {
    for (const key of Object.keys(process.env)) if (key.startsWith("CAREER_OPS_")) delete process.env[key];
    process.env.CAREER_OPS_DATA_DIR = root;
    process.env.CAREER_OPS_CODE_ROOT = REPO;
    fs.writeFileSync(path.join(root, "cv.md"), CV);
    fs.mkdirSync(path.join(root, "reports"));
    fs.writeFileSync(path.join(root, "reports", "001-acme-2026-12-19.md"), "# Acme\n\n**Score:** 4.1/5\n");
    await fn(root);
  } finally {
    for (const key of Object.keys(process.env)) if (key.startsWith("CAREER_OPS_")) delete process.env[key];
    for (const [key, value] of saved) process.env[key] = value;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const get = (n = "1") => GET(new Request(`http://fixture.invalid/api/cv-preflight?n=${n}`));
const post = (body) => POST(new Request("http://fixture.invalid/api/cv-preflight", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

test("GET lists the job with no dates, before any AI run", async () => {
  await withDataRoot(async () => {
    const res = await get();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.issues.map((i) => [i.index, i.kind]), [[0, "experience-dates"]]);
    assert.equal(typeof body.cvHash, "string");
    assert.equal(body.draft, null);
  });
});

test("GET reports a kept AI draft for this report", async () => {
  await withDataRoot(async (root) => {
    const reportText = fs.readFileSync(path.join(root, "reports", "001-acme-2026-12-19.md"), "utf8");
    const savedAt = Date.now() - 60_000;
    saveCvDraft({ dataRoot: root, reportNum: "001", envelope: { ok: true, kind: "json", payload: {}, format: null, country: null, warnings: [] }, reportText, now: savedAt });
    const body = await (await get()).json();
    assert.deepEqual(body.draft, { savedAt });
  });
});

test("POST writes the typed dates with a backup and answers with no issues left", async () => {
  await withDataRoot(async (root) => {
    const { cvHash } = await (await get()).json();
    const res = await post({ cvHash, fixes: [{ index: 0, dates: "Aug 2026 - Dec 2026" }] });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.issues, []);
    const cv = fs.readFileSync(path.join(root, "cv.md"), "utf8");
    assert.match(cv, /\*\*Undergraduate Researcher\*\*\nAug 2026 - Dec 2026\n<!-- Dates user-stated \d{4}-\d{2}-\d{2}\. -->\n/);
    const files = fs.readdirSync(root);
    assert.ok(files.some((f) => f !== "cv.md" && f.startsWith("cv.md")) || fs.existsSync(path.join(root, ".backups")),
      `no backup of cv.md among ${files.join(", ")}`);
  });
});

test("POST refuses a form opened before cv.md changed, and bad dates", async () => {
  await withDataRoot(async (root) => {
    const { cvHash } = await (await get()).json();
    fs.appendFileSync(path.join(root, "cv.md"), "\n- edited meanwhile\n");
    const stale = await post({ cvHash, fixes: [{ index: 0, dates: "2026" }] });
    assert.equal(stale.status, 409);
    assert.doesNotMatch(fs.readFileSync(path.join(root, "cv.md"), "utf8"), /2026\n<!--/);

    const fresh = (await (await get()).json()).cvHash;
    const bad = await post({ cvHash: fresh, fixes: [{ index: 0, dates: "Present" }] });
    assert.equal(bad.status, 422);
    assert.equal((await bad.json()).index, 0);
    assert.equal((await post({})).status, 409);
  });
});
