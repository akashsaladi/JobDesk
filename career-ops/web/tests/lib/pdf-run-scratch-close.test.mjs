// The PDF build in src/lib/tailored-cv-run.ts deletes its scratch dir in a
// finally. The route then close()s the stream, which also drops the
// tracker-write guard. fs.rmSync({ force: true }) still throws on EPERM and
// EBUSY, so an unguarded delete would reject the build, and a close() wired to
// success only would leave the next PDF run waiting on a guard that never
// comes back.
//
// Neither the route's start() closure nor the helper's finally is reachable
// without a real render, so this reads the source and asserts the shape. Same
// discipline as drive-stream-close.test.mjs: every anchor is asserted to exist
// first.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
const route = readFileSync(join(SRC_DIR, "app", "api", "run", "route.ts"), "utf8");
const helper = readFileSync(join(SRC_DIR, "lib", "tailored-cv-run.ts"), "utf8");

function blockBody(src, openBraceAt) {
  let depth = 0;
  for (let i = openBraceAt; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(openBraceAt + 1, i);
    }
  }
  return "";
}

function scratchFinally() {
  const rmAt = helper.indexOf("fs.rmSync(scratchDir");
  assert.ok(rmAt > 0, "tailored-cv-run.ts no longer deletes scratchDir");
  const finallyAt = helper.lastIndexOf("} finally {", rmAt);
  assert.ok(finallyAt > 0, "scratch delete is not inside a finally");
  return blockBody(helper, helper.indexOf("{", finallyAt));
}

test("self-check: the PDF build and its scratch finally still exist", () => {
  assert.match(helper, /fs\.rmSync\(scratchDir/, "tailored-cv-run.ts no longer deletes scratchDir");
  assert.match(helper, /return withSharedPdfPath\(pdfPaths\.html/, "the build no longer runs inside the shared PDF path");
  assert.match(route, /pdfRenderPromise = buildAndRenderTailoredCv\(/, "route.ts no longer tracks the build as pdfRenderPromise");
  scratchFinally();
});

test("a scratch delete that throws cannot reject the build", () => {
  const body = scratchFinally();
  const rmAt = body.indexOf("fs.rmSync(scratchDir");
  const tryAt = body.lastIndexOf("try {", rmAt);
  const catchAt = body.indexOf("} catch", rmAt);
  assert.ok(tryAt >= 0 && tryAt < rmAt, "rmSync(scratchDir) must sit inside its own try");
  assert.ok(catchAt > rmAt, "the scratch try must have a catch, or a throw rejects the build");
});

test("the route closes the stream however the build ends", () => {
  const start = route.indexOf("pdfRenderPromise = buildAndRenderTailoredCv(");
  const end = route.indexOf("return;", start);
  assert.ok(start > 0 && end > start, "the build call is no longer followed by its return");
  const chain = route.slice(start, end);
  assert.match(chain, /\.finally\(close\)/, "close() must run in a finally on the build, not only after success");
});
