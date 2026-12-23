#!/usr/bin/env node
// Checks that a word clicked in the PDF is found at the right place in the LaTeX
// (src/ui/tex-words.ts). Run: node scripts/test-tex-words.mjs
import assert from "node:assert/strict";
import { findWord } from "../src/ui/tex-words.ts";

const TEX = "\\newcommand{\\name}{Asha Rao}\n\\begin{document}\n\\section{Projects}\nBuilt a \\textbf{fast} search for shops. % Built for shops\nBuilt a slow search for schools and the ﬁnal office.\n\\item Résumé tools in C\\# and Python \\& SQL, for reproducibility.\n\\end{document}";
const at = (words, index, at = 0, line) => { const r = findWord(TEX, { words, index, at }, line); return r && { word: TEX.slice(r.from, r.to), line: TEX.slice(0, r.from).split("\n").length, left: TEX.slice(r.from, r.cursor) }; };
const cases = {
  "the same word twice: its neighbours decide": () => { assert.equal(at(["Built", "a", "slow", "search"], 3).line, 5); assert.equal(at(["Built", "a", "fast", "search"], 3).line, 4); },
  "the cursor goes between the same letters": () => assert.equal(at(["for", "schools"], 1, 3).left, "sch"),
  "a comment is not what was clicked": () => assert.equal(at(["search", "for", "shops"], 2).line, 4),
  "ligatures and accents": () => { assert.equal(at(["the", "final", "office"], 1).word, "ﬁnal"); assert.equal(at(["Resume", "tools"], 0).word, "Résumé"); },
  "a name set at the top of the file": () => assert.equal(at(["Asha", "Rao"], 1, 0, 3).line, 1),
  "a word cut at the end of a printed line": () => assert.equal(at(["SQL", "for", "repro"], 2).word, "reproducibility"),
  "a word that isn't there": () => assert.equal(at(["elephant"], 0), null),
};
let bad = 0;
for (const [name, f] of Object.entries(cases)) try { f(); console.log(`ok    ${name}`); } catch (e) { bad++; console.log(`FAIL  ${name}\n      ${e.message}`); }
process.exit(bad ? 1 : 0);
