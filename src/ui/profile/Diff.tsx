// What a change does to the resume, line by line: added lines green, removed lines red,
// long unchanged stretches folded away.
import { useMemo } from "react";

type Row = { t: "same" | "add" | "del"; s: string };

function diff(a: string[], b: string[]): Row[] {
  // Longest common subsequence over lines; resumes are a few hundred lines at most.
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: Row[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: "same", s: a[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: "del", s: a[i++] });
    else out.push({ t: "add", s: b[j++] });
  }
  while (i < n) out.push({ t: "del", s: a[i++] });
  while (j < m) out.push({ t: "add", s: b[j++] });
  return out;
}

const lines = (s: string) => s.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");

export function Diff({ before, after, max = 420 }: { before: string; after: string; max?: number }) {
  const rows = useMemo(() => diff(lines(before), lines(after)), [before, after]);
  const added = rows.filter((r) => r.t === "add").length, removed = rows.filter((r) => r.t === "del").length;
  // Keep 2 lines of context around each change; fold the rest.
  const keep = rows.map((_, k) => rows.slice(Math.max(0, k - 2), k + 3).some((r) => r.t !== "same"));
  const shown: (Row | { t: "fold"; n: number })[] = [];
  for (let k = 0; k < rows.length; k++) {
    if (keep[k]) { shown.push(rows[k]); continue; }
    const last = shown[shown.length - 1];
    if (last && last.t === "fold") last.n++; else shown.push({ t: "fold", n: 1 });
  }
  return (
    <div className="pf-diff-wrap">
      <div className="small" style={{ marginBottom: 6 }}>
        {added || removed ? <><span className="pf-add-n">+{added} {added === 1 ? "line" : "lines"}</span> · <span className="pf-del-n">−{removed} {removed === 1 ? "line" : "lines"}</span></> : "No changes."}
      </div>
      <div className="pf-diff" style={{ maxHeight: max }}>
        {shown.map((r, k) => r.t === "fold"
          ? <div key={k} className="pf-fold">… {r.n} unchanged {r.n === 1 ? "line" : "lines"}</div>
          : <div key={k} className={`pf-line ${r.t}`}><span className="pf-mark">{r.t === "add" ? "+" : r.t === "del" ? "−" : " "}</span>{r.s || " "}</div>)}
      </div>
    </div>
  );
}
