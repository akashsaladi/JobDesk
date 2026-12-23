import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import * as history from "../engine/history.mjs";
import { forward, parseSynctex, reverse } from "../engine/synctex.mjs";
import { needsRerun, texErrors, texPages, texWarnings } from "../engine/texlog.mjs";

test("errors carry their line, and TeX's closing lines are dropped", () => {
  const log = "! Undefined control sequence.\n<recently read> \\badcommand\n\nl.12 \\badcommand\n                 here\n! Emergency stop.\n";
  assert.deepEqual(texErrors(log), [{ line: 12, msg: "Undefined control sequence.", context: "\\badcommand", token: "\\badcommand" }]);
});

test("warnings, page count and the need for another pass", () => {
  assert.deepEqual(texWarnings("Overfull \\hbox (0.4pt too wide) in paragraph at lines 3--4\nOverfull \\hbox (12.6pt too wide) in paragraph at lines 8--9"), [{ line: 8, msg: "Text runs 13pt into the right margin" }]);
  assert.equal(texPages("Output written on cv.pdf (2 pages, 51234 bytes)."), 2);
  assert.equal(texPages("No pages of output."), null);
  assert.equal(needsRerun("Rerun to get outlines right"), true);
});

test("a source line and its place in the PDF map both ways", () => {
  const pt = 65536 * 72.27 / 72;
  const at = (n) => Math.round(n * pt);
  const row = (line, y) => `(1,${line}:${at(50)},${at(y)}:${at(200)},${at(10)},${at(2)}\nx1,${line}:${at(60)},${at(y)}\n)`;
  const pages = parseSynctex(`Input:1:cv.tex\nUnit:1\nContent:\n{1\n${row(5, 100)}\n${row(9, 140)}\n}1\n`, "cv.tex");
  const spot = forward(pages, 9);
  assert.equal(spot.page, 1);
  assert.equal(Math.round(spot.y), 130);
  assert.deepEqual(reverse(pages, 1, 70, 98), { line: 5 });
  // A line with no output goes to the next one that has some.
  assert.equal(forward(pages, 6).line, 9);
});

test("versions: no copies of the same text, auto-saves spaced out, 100 kept", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "job desk history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (min) => new Date(2026, 0, 5, 9, min);
  const first = history.save(dir, "one", { now: at(0) });
  assert.equal(history.save(dir, "one", { now: at(1) }), null);
  assert.equal(history.save(dir, "two", { auto: true, now: at(2) }), null);
  assert.ok(history.save(dir, "two", { now: at(2) }));
  assert.ok(history.save(dir, "three", { auto: true, now: at(8) }));
  assert.equal(history.read(dir, first), "one");
  // Only version files can be read, even when the other file exists.
  fs.writeFileSync(path.join(dir, "secret.tex"), "secret");
  assert.throws(() => history.read(dir, "secret"));
  for (let i = 0; i < 110; i++) history.save(dir, `text ${i}`, { now: at(10 + i) });
  const kept = history.list(dir);
  assert.equal(kept.length, 100);
  assert.equal(history.read(dir, kept[0].id), "text 109");
});
