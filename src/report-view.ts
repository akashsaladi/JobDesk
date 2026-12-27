// Turns a stored job report into parts with plain names, for reading only. The stored report is
// never changed, and "Original report" on the job page always shows it word for word.
// No React and no Tauri in here, so it can be tested in Node.

export type Section = { id: string; title: string; original: string; kind: "main" | "detail" | "posting" | "data"; text: string };

/* ----- Sections ----- */
const KNOWN: [RegExp, string, string, Section["kind"]][] = [
  [/^role summary\b/i, "role", "The role", "main"],
  [/^match with (?:cv|resume)\b/i, "match", "How your resume matches", "main"],
  [/^level and strategy\b/i, "level", "Level, and how to present yourself", "main"],
  [/^comp(?:ensation)? and demand\b/i, "pay", "Pay and demand", "main"],
  [/^customi[sz]ation plan\b/i, "changes", "Suggested changes to your resume", "main"],
  [/^interview plan\b/i, "interview", "Preparing for the interview", "main"],
  [/^posting legitimacy\b/i, "genuine", "Is the posting genuine?", "main"],
  [/^verdict\b/i, "verdict", "The advice in short", "main"],
  [/^risk summary\b/i, "risks", "Points to check", "main"],
  [/^draft application answers\b/i, "answers", "Draft answers for the application", "main"],
  [/^cover letter draft\b/i, "cover", "Draft cover letter", "main"],
  [/^score evidence\b/i, "evidence", "What the score is based on", "detail"],
  [/^keywords extracted\b/i, "keywords", "Keywords from the posting", "detail"],
  [/^keyword coverage\b/i, "coverage", "Keywords found in your resume", "detail"],
  [/^job description\b/i, "posting", "The posting as it was saved", "posting"],
  [/^machine summary\b/i, "data", "Technical data", "data"],
];
/** The same rule as career-ops/lib/jd-archive-section.mjs: a posting can have "## " headings of its own. */
const AFTER_POSTING = /^##\s+(?:Machine Summary|Keywords extracted|[A-Z]\)|Block\s[A-Z]\b|Risk Summary|Cover Letter Draft|Post-evaluation|Liveness gate|Blacklist gate|Bounded Research Budget|Step 0\b)/i;

/** Inside a code block or not, after this line. The state is the marks that opened it. */
function fence(open: string, line: string) {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return open;
  if (!open) return m[1];
  return m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim() ? "" : open;
}

function named(original: string): Omit<Section, "text"> {
  const letter = /^(?:Block\s+)?([A-Z])(?:\)|\.|:|\s+[-–—])\s*/.exec(original);
  const name = (letter ? original.slice(letter[0].length) : original).trim();
  for (const [re, id, title, kind] of KNOWN) if (re.test(name)) return { id, title, original, kind };
  // In another language the letter still says which part it is.
  return { id: letter?.[1] === "G" ? "genuine" : "", title: name || original, original, kind: "main" };
}

/** The report's parts, in order. A heading nobody knows keeps its own title and stays visible. */
export function splitReport(body: string): Section[] {
  const out: (Omit<Section, "text"> & { lines: string[] })[] = [{ id: "intro", title: "", original: "", kind: "main", lines: [] }];
  let open = "";
  for (const line of String(body ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const now = out[out.length - 1];
    const posting = now.kind === "posting";
    const head = !open && /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (head && (!posting || AFTER_POSTING.test(line))) { out.push({ ...named(head[1]), lines: [] }); continue; }
    // A code mark in a posting may never be closed, so it doesn't count there.
    if (!posting) open = fence(open, line);
    now.lines.push(line);
  }
  return out.map(({ lines, ...s }) => ({ ...s, text: lines.join("\n").replace(/\n\s*-{3,}\s*$/, "").trim() }))
    .filter((s) => s.original || (s.text && !/^-{3,}$/.test(s.text)));
}

/* ----- Tables ----- */
/** The cells of a table row. "\|" is a sign inside a cell. */
function cellsOf(line: string) {
  const cells = [""];
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && i + 1 < line.length) cells[cells.length - 1] += line[i] + line[++i];
    else if (line[i] === "|") cells.push("");
    else cells[cells.length - 1] += line[i];
  }
  if (!cells[0].trim()) cells.shift();
  if (cells.length && !cells[cells.length - 1].trim()) cells.pop();
  return cells.map((c) => c.trim());
}
const rowOf = (cells: string[]) => `| ${cells.join(" | ")} |`;
const isRule = (line: string | undefined) => !!line && line.includes("|") && /^[\s|:-]+$/.test(line) && line.includes("-");

/** Goes through the text once: tables as rows, other lines one by one, code blocks untouched. */
function walk(text: string, line: (l: string) => string | null, table: (head: string[], rows: string[][]) => { head: string[]; rows: string[][] } | null) {
  const lines = text.split("\n"), out: string[] = [];
  let open = "";
  for (let i = 0; i < lines.length; i++) {
    const was = open;
    open = fence(open, lines[i]);
    if (was || open) { out.push(lines[i]); continue; }
    if (lines[i].includes("|") && isRule(lines[i + 1])) {
      const head = cellsOf(lines[i]), rule = lines[i + 1], rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) rows.push(cellsOf(lines[i]));
      i--;
      const t = table(head, rows);
      if (t) out.push(rowOf(t.head), rule, ...t.rows.map(rowOf));
      continue;
    }
    const l = line(lines[i]);
    if (l !== null) out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/* ----- Plain words ----- */
const BLOCKS: Record<string, string> = { A: "the role summary", B: "the resume match", C: "the level section", D: "the pay section", E: "the resume changes", F: "the interview plan", G: "the posting check" };
const TIERS: [RegExp, string, string][] = [
  [/suspicious/i, "Suspicious: check first", "c-bad"],
  [/proceed with caution/i, "Some warning signs", "c-warn"],
  [/high confidence/i, "No warning signs found", "c-neutral"],
];
/** Only these words are changed, and only for display. */
const PHRASES: [RegExp, string | ((...m: string[]) => string)][] = [
  [/\bBlock G returned High Confidence\b/g, "the posting check found no warning signs"],
  [/\bBlock G returned Proceed with Caution\b/g, "the posting check found some warning signs"],
  [/\bBlock G returned Suspicious\b/g, "the posting check found the posting suspicious"],
  [/\bBlock ([A-G])\b/g, (_, b) => BLOCKS[b]],
  [/\bNorth Star alignment\b/g, "match with your goals"],
  [/\bNorth Star\b/g, "your goals"],
  [/\bSTAR\+R stor(y|ies)\b/gi, (_, e) => `stor${e.toLowerCase()}`],
  [/\bSTAR\+R\b/g, "story"],
  [/\barchetype\b/gi, "role type"],
  [/\bTL;DR/g, "in short"],
  [/\s*\(Signals? \d+\)/g, ""],
  [/\bSignal \d+\s*[:–—-]\s*/g, ""],
  [/\bSignal \d+\b/g, "one of the checks"],
  [/\bATS coverage\b/g, "keywords found"],
  [/\b[Tt]he JD\b/g, "the posting"],
  [/\bJD\b/g, "posting"],
  [/`?\bmodes\/_profile\.md\b`?/g, "your profile"],
  [/`?\bconfig\/profile\.yml\b`?/g, "your profile"],
  [/`?\bcv\.md\b`?/g, "your resume"],
  [/\+0 lower-importance requirements(?: not listed)?/g, "no lower-importance requirements"],
  [/\+(\d+) lower-importance requirements? not listed/g, (_, n) => `${n} less important ${n === "1" ? "requirement is" : "requirements are"} not listed`],
];
// Quotes, code, link targets, addresses and file paths stay as they are. A file name the list
// knows is the one exception among code.
/** The report's coloured marks. Next to a word they add nothing; alone they stand for one. */
const MARK = /([✅✔☑⚠❌✗✖⛔🚫])\uFE0F?[ \t]*/gu;
function unmark(s: string) {
  return s.replace(MARK, (all, mark: string, at: number) => {
    const after = s.slice(at + all.length);
    if (/^[*_"“(]*[\p{L}\d]/u.test(after)) return "";
    return `${/[✅✔☑]/u.test(mark) ? "Yes" : mark === "⚠" ? "Partly" : "No"}${/[ \t]*$/.exec(all)![0]}`;
  });
}
const KEEP = /("[^"\n]*"|“[^”\n]*”|`(?!(?:cv\.md|modes\/_profile\.md|config\/profile\.yml)`)[^`\n]*`|\]\([^)\n]*\)|https?:\/\/[^\s|)]+)/;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function words(text: string) {
  let out = "";
  for (const [i, part] of text.split(KEEP).entries()) {
    if (i % 2) { out += part; continue; }
    let s = unmark(part);
    for (const [re, to] of PHRASES) s = s.replace(re, (...m) => {
      const found = m[0] as string, at = m.find((x, k) => k > 0 && typeof x === "number") as unknown as number;
      const said = typeof to === "string" ? to : to(...(m.filter((x) => typeof x === "string") as string[]));
      const before = (out + s.slice(0, at)).replace(/[*_\s"”>#(-]+$/, "");
      const starts = !before || /[.!?]$/.test(before);
      return starts && /^[`+]?[A-Zcm+]/.test(found) ? upper(said) : said;
    });
    out += s;
  }
  return out;
}

/** Commands of the engine: the two that have a button here name it, the others are left out. */
const command = (s: string) => s.replace(/(?:[ \t]*[–—-])?[ \t]*\b(?:Run|Use) `\/career-ops ?([\w-]*)[^`\n]*`[^.\n|]*\.?/gi, (_, what: string) =>
  what === "cover" ? " To write one, use Write a cover letter on this page." : what === "pdf" ? " To make one, use Make tailored resume on this page." : "");
const tierWords = (s: string) => TIERS.reduce((t, [re, said]) => t.replace(new RegExp(`(?:[✅⚠⛔❌🚫]\\uFE0F?\\s*)?${re.source}`, "iu"), said), s);
const COLUMNS: Record<string, string> = { "JD signal": "Where the posting says it", "JD Requirement": "What they ask for", "STAR+R Story": "Your story" };
const STAR: Record<string, string> = { S: "Situation", T: "Task", A: "Action", R: "Result" };

const MISSING = /^(?:[❌✗✖⛔🚫]\uFE0F?\s*)?\**missing\**$/iu;
const YOURS = /\b(?:cv|resume|résumé|profile|candidate)\b/i;
const SILENT = /\b(?:posting|JD|job description|advert)\b[^.;,|]{0,20}?(?:\bis silent|\bsilent (?:on|about)|\b(?:does not|doesn['’]t) (?:say|state|mention|specify)|\bsays nothing|\bgives no|\bmakes no mention)|\b(?:not (?:stated|mentioned|specified|disclosed)|unstated|no mention) (?:in|by|of it in) (?:the )?(?:posting|JD|job description|advert)\b/i;
const BARE = /\b(?:not (?:stated|mentioned|specified|disclosed)|unstated|silent)\b/i;
/** The posting says nothing about this row. A gap in the person's own resume doesn't count. */
function postingSilent(head: string[], cells: string[], status: number) {
  const permit = /\b(?:work auth\w*|work permit|sponsor\w*|visa)\b/i.test(cells[0] ?? "");
  return cells.some((c, i) => i !== status && c.split(/[.;]/).some((part) => {
    const said = SILENT.exec(part);
    return said ? !YOURS.test(said[0]) : BARE.test(part) && !YOURS.test(part) && (permit || /\b(?:JD|posting|signal)\b/i.test(head[i] ?? ""));
  }));
}

/** The text in plain words. `id` is the section's, for the few tables that need more than that. */
export function tidy(text: string, id = ""): string {
  const line = (l: string) => {
    if (/^\s*_Scanned:.*_\s*$/.test(l) || /^[\s_*(]*\+0 lower-importance requirements(?: not listed)?[\s_*).]*$/.test(l)) return null;
    let s = command(l);
    if (l.trim() && !s.trim()) return null;
    if (id === "genuine") s = s.replace(/^(\s*\**)Assessment:(\**\s*)(.*)$/, (_, a, b, rest) => `${a}What the check found:${b}${tierWords(rest)}`);
    return words(s);
  };
  return walk(text, line, (head, rows) => {
    const star = ["S", "T", "A", "R"].every((x) => head.includes(x));
    const weight = id === "genuine" ? head.indexOf("Weight") : -1;
    const clarity = id === "genuine" && head[0] === "Point" ? head.indexOf("Status") : -1;
    return {
      head: head.map((h, i) => COLUMNS[h] ?? (star && STAR[h]) ?? (i === weight ? "What it suggests" : words(h))).map((h, i) => h || words(head[i])),
      rows: rows.map((cells) => cells.map((c, i) => {
        if (MISSING.test(c) && (i === clarity || postingSilent(head, cells, i))) return "Not stated";
        if (i === clarity && /^present$/i.test(c)) return "Stated";
        if (i === weight) {
          // A button only shows that the page is open.
          const button = cells.some((x) => /\bapply (?:button|link)\b/i.test(x)) && !cells.some((x) => /\b\d+\+? (?:hour|day|week|month)s?\b/i.test(x));
          if (/^positive$/i.test(c)) return button ? "Says nothing either way" : "Looks normal";
          if (/^neutral$/i.test(c)) return "Says nothing either way";
          if (/^concerning$/i.test(c)) return "Worth checking";
        }
        if (i > 0 && /^posting legitimacy$/i.test(cells[0])) return words(tierWords(c));
        return words(command(c));
      })),
    };
  });
}

const NOT_DONE = /^[—–-]?\s*not evaluated\.?$/i;
/** Rows nobody checked go apart from the ones that say something. */
export function splitUnchecked(text: string): { shown: string; unchecked: string } {
  const apart: string[] = [];
  const shown = walk(text, (l) => l, (head, rows) => {
    const no = rows.filter((r) => r.slice(1).some((c) => NOT_DONE.test(c)));
    apart.push(...no.map((r) => `- ${r[0]}`));
    const yes = rows.filter((r) => !no.includes(r));
    return yes.length ? { head, rows: yes } : null;
  });
  return { shown, unchecked: apart.join("\n") };
}

/* ----- The match, counted ----- */
type Point = { what: string; /** critical, high or meaningful, in the report's own word. */ weight: string };
export type Match = { strong: number; total: number; partial: Point[]; missing: Point[] };
/** The points of the resume match table. null: this report has no such table, so nothing is known.
 *  A point the posting says nothing about isn't a gap, and one that doesn't apply isn't counted. */
export function matchOf(body: string): Match | null {
  const text = splitReport(body).filter((s) => s.id === "match").map((s) => s.text).join("\n\n");
  const out: Match = { strong: 0, total: 0, partial: [], missing: [] };
  walk(text, (l) => l, (head, rows) => {
    const at = head.findIndex((h) => /^match$/i.test(h)), heavy = head.findIndex((h) => /^importance$/i.test(h));
    if (at < 1) return null;
    for (const cells of rows) {
      const said = (cells[at] ?? "").replace(/^[^\p{L}]+/u, "").toLowerCase();
      const point = { what: words((cells[0] ?? "").replace(/\*\*|__|`/g, "").replace(/\\\|/g, "|")).trim(), weight: heavy < 0 ? "" : (cells[heavy] ?? "").replace(/\*|\(.*$/g, "").trim().toLowerCase() };
      if (!point.what) continue;
      if (said.startsWith("strong")) out.strong++;
      else if (said.startsWith("partial")) out.partial.push(point);
      else if (said.startsWith("missing") && !postingSilent(head, cells, at)) out.missing.push(point);
      else continue;
      out.total++;
    }
    return null;
  });
  return out.total ? out : null;
}

/* ----- Advice ----- */
export type Verdict = "apply" | "consider" | "skip" | "research";
export type Advice = { verdict: Verdict | null; words: string; from: "decision" | "summary" | null; hardStops: string[]; workAuth: string };
type Summary = { final_decision: string; hard_stops: string[]; legitimacy_tier: string; work_auth: string };

function scalar(raw: string) {
  const s = raw.trim();
  const q = /^"((?:[^"\\]|\\.)*)"|^'((?:[^']|'')*)'/.exec(s);
  if (q) return q[1] != null ? q[1].replace(/\\(["\\])/g, "$1") : q[2].replace(/''/g, "'");
  const plain = s.replace(/\s+#.*$/, "").replace(/^#.*$/, "").trim();
  return /^(?:null|~|\[\]|\{.*\})$/i.test(plain) ? "" : plain;
}
/** Only the four values the page needs, from their simple lines. Anything else is passed over. */
export function readSummary(text: string): Summary {
  const out: Summary = { final_decision: "", hard_stops: [], legitimacy_tier: "", work_auth: "" };
  let list = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const item = list && /^\s*-\s+(.*)$/.exec(line);
    if (item) { const v = scalar(item[1]); if (v) out.hard_stops.push(v); continue; }
    const m = /^([a-z_]+):(?:\s+(.*))?$/.exec(line);
    if (!m) { if (line.trim()) list = false; continue; }
    list = m[1] === "hard_stops";
    if (m[1] === "final_decision" || m[1] === "legitimacy_tier" || m[1] === "work_auth") out[m[1]] = scalar(m[2] ?? "");
  }
  return out;
}

function verdictOf(said: string | undefined): Verdict | null {
  const s = (said ?? "").replace(/^[^\p{L}]+/u, "").toLowerCase();
  if (/^(?:skip|(?:do not|don['’]t) apply)\b/.test(s)) return "skip";
  if (/^research\b/.test(s)) return "research";
  if (/^(?:consider\b|apply (?:only )?(?:if|with caution)\b)/.test(s)) return "consider";
  return /^apply\b/.test(s) ? "apply" : null;
}
const ADVICE: Record<Verdict, string> = {
  apply: "The report suggests applying",
  consider: "The report suggests thinking it over first",
  skip: "The report suggests skipping this job",
  research: "The report suggests finding out more before you decide",
};
const PERMIT: Record<string, string> = {
  sponsors: "Work permission: the report says this employer sponsors visas.",
  unstated: "Work permission: the posting doesn't say if they sponsor a visa.",
  no_sponsorship: "Work permission: the report says this job doesn't sponsor a visa.",
};
/** What the report suggests. It is never the person's own decision, and changes no status. */
export function advice(fields: { label: string; value: string }[] | undefined, body: string): Advice {
  const data = readSummary(splitReport(body).filter((s) => s.kind === "data").map((s) => s.text).join("\n"));
  const decision = verdictOf(fields?.find((f) => f.label.toLowerCase() === "decision")?.value);
  const verdict = decision ?? verdictOf(data.final_decision);
  return {
    verdict, words: verdict ? ADVICE[verdict] : "This report gives no clear advice",
    from: decision ? "decision" : verdict ? "summary" : null,
    hardStops: data.hard_stops, workAuth: PERMIT[data.work_auth] ?? "",
  };
}

/** The posting check in words that don't promise safety. A word nobody knows is shown as it is. */
export function legitimacy(said: string): { label: string; tone: string } {
  const t = TIERS.find(([re]) => re.test(said));
  return t ? { label: t[1], tone: t[2] } : { label: said, tone: "c-neutral" };
}

/* ----- The saved posting ----- */
export type PostingState = "none" | "short" | "starts-with-navigation" | "ok";
const MENU = "skip to (?:main )?content|home|jobs|all jobs|search jobs|find jobs|careers|companies|sign in|log ?in|sign up|register|join now|search|menu|about(?: us)?|contact(?: us)?|blog|help|language|english|saved jobs|job alerts|create alert|back to (?:jobs|search|results)|cookie settings|privacy(?: policy)?";
const IS_MENU = new RegExp(`^(?:${MENU})$`, "i");
/** A guess from the first lines and the length, so it is only ever told as a possibility. */
export function postingState(text: string): PostingState {
  const t = text.trim();
  if (!t || /^\{[^}]*\}$/.test(t)) return "none";
  const bits = t.split("\n").map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[\s#>*+-]+|[*_\s]+$/g, "")).filter(Boolean).slice(0, 12)
    .flatMap((l) => l.split(/\s*[|·•›»>\t]\s*|\s{2,}/)).filter(Boolean);
  const run = bits[0].length <= 120 && !/[.!?]/.test(bits[0]) ? bits[0].match(new RegExp(`\\b(?:${MENU})\\b`, "gi"))?.length ?? 0 : 0;
  if (/^skip to (?:main )?content\b/i.test(bits[0]) || run >= 4 || bits.filter((b) => IS_MENU.test(b)).length >= 3) return "starts-with-navigation";
  return t.length < 300 ? "short" : "ok";
}
export const POSTING_NOTE: Record<PostingState, string> = {
  none: "The posting's text wasn't saved with this report.",
  short: "The saved copy may be incomplete: it is very short.",
  "starts-with-navigation": "The saved copy may be incomplete: it seems to start with the site's menu.",
  ok: "",
};
