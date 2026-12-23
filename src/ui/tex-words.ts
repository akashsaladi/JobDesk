// From a spot in the PDF to the exact letter in the LaTeX. SyncTeX only knows the line, and a
// line can be a whole paragraph, so the word under the pointer and the words around it on the
// page are looked for in the source.

/** The words of one printed line, and the one that was clicked. `at`: letters into it. */
export type PageWord = { words: string[]; index: number; at: number };
type Word = { text: string; from: number; size: number; line: number };

/** The same letters however they are written: ligatures, accents and capitals. */
export const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const WORD = /[\p{L}\p{N}]+/gu;
export const wordsOf = (s: string) => [...s.matchAll(WORD)].map((m) => ({ text: m[0], from: m.index }));

/** The words a source prints: no command names, comments or accents' own marks. */
export function sourceWords(tex: string): Word[] {
  const out: Word[] = [];
  let at = 0;
  tex.split("\n").forEach((raw, i) => {
    // Blanked with spaces, so every place stays where it was.
    const text = raw.replace(/(?<!\\)%.*$/, (m) => " ".repeat(m.length)).replace(/\\[A-Za-z@]+\*?/g, (m) => " ".repeat(m.length));
    for (const m of text.matchAll(WORD)) out.push({ text: plain(m[0]), from: at + m.index, size: m[0].length, line: i + 1 });
    at += raw.length + 1;
  });
  return out;
}

/** Where the clicked word is in the source, near `line` when it is known. Null: not found. */
export function findWord(tex: string, hit: PageWord, line?: number | null): { from: number; to: number; cursor: number } | null {
  const want = hit.words.map(plain), target = want[hit.index];
  if (!target) return null;
  const all = sourceWords(tex);
  let best: { score: number; w: Word } | null = null;
  all.forEach((w, i) => {
    // A word cut at the end of a line has only its first or last part on the page.
    const whole = w.text === target;
    const part = !whole && target.length > 3 && ((hit.index === want.length - 1 && w.text.startsWith(target)) || (hit.index === 0 && w.text.endsWith(target)));
    if (!whole && !part) return;
    let score = whole ? 3 : 1;
    // The words before and after it. The nearest ones say most.
    for (const dir of [-1, 1]) for (let k = 1; k <= 4; k++) {
      const near = want[hit.index + dir * k];
      if (near == null) break;
      if (all[i + dir * k]?.text === near) score += 3 / k;
    }
    if (line) { const far = Math.abs(w.line - line); score += far === 0 ? 2.5 : far <= 2 ? 1.5 : -Math.min(2, far / 60); }
    if (!best || score > best.score) best = { score, w };
  });
  if (!best) return null;
  const { w } = best as { score: number; w: Word };
  const ending = w.text !== target && w.text.endsWith(target) ? w.text.length - target.length : 0;
  return { from: w.from, to: w.from + w.size, cursor: w.from + Math.min(w.size, ending + hit.at) };
}
