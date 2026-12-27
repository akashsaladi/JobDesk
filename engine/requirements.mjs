// What a posting says about who can apply: years of experience, students and freshers, the
// year of study or of graduation, the degree, and the colleges it is limited to.
//
// Every answer keeps the sentence it came from, so the person can check it. Nothing is worked
// out from what a posting leaves out: that is "not stated", and a posting nobody has read is
// "not read". It never says that someone can apply. Rules only, no AI.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const codeRoot = () => process.env.CAREER_OPS_CODE_ROOT;
const dataRoot = () => process.env.CAREER_OPS_ROOT;
const load = (rel) => import(pathToFileURL(path.join(codeRoot(), rel)).href);

/* ── Reading the text ──────────────────────────────────────────────────── */

const plain = (s) => String(s ?? "").replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "\n").replace(/<(?:br|\/p|\/li|\/div|\/h\d|\/tr)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;|&rsquo;/gi, "'").replace(/[ \t\u00a0]+/g, " ");
/** One sentence or bullet each. A dot inside B.Tech, B.E. or 2.5 doesn't end one. */
function sentences(text) {
  const out = [];
  for (const line of plain(text).split(/\r?\n/)) {
    const held = line.replace(/\b(B|M|Ph|e|i|Bach|Mast|approx|min|yrs?|no|vs)\.(?=\s?[A-Za-z])/gi, "$1\u0001").replace(/\b([BM])\u0001\s?(E|S|A)\./g, "$1\u0001$2\u0001").replace(/(\d)\.(?=\d)/g, "$1\u0001");
    for (const s of held.split(/(?<=[.!?;])\s+/)) {
      const t = s.replace(/\u0001/g, ".").replace(/^[\s*•·▪◦‣>#-]+/, "").replace(/\*\*|__/g, "").trim();
      if (t.length > 2) out.push(t);
    }
  }
  return out;
}
const cut = (s, max = 260) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

const SOFT = /\b(?:prefer(?:red|ably|ence)?|nice to have|good to have|desirable|desired|bonus|ideally|advantage|(?:a|an added|is a) plus)\b/i;
const NO = /\b(?:not|no|never|cannot|can't|won't|don't|aren't|isn't|ineligible|except|excluding|without)\b/i;

const COLLEGE = /\b(IITs?|NITs?|IIITs?|BITS|IISc|IIMs?|ISI|DTU|NSUT)\b/g;
const COLLEGE_WORDS = /\b(?:(?:indian|national) institutes? of (?:technology|information technology)|(?:tier|tier-)\s?-?(?:1|one|i)\s+(?:engineering\s+)?(?:colleges?|institut\w+|universit\w+|campus\w*)|(?:premier|top|reputed|target)\s+(?:engineering\s+|technical\s+|indian\s+)*(?:colleges?|institut\w+|universit\w+|campus(?:es)?))\b/i;
const FROM = /\b(?:only|must|should|restricted|limited|eligib\w+|require[ds]?|requirements?|mandatory|open to|graduates?\s+(?:of|from)|degrees?\s+from|students?\s+(?:of|from)|candidates?\s+from|alumni|passouts?\s+from|qualification|b\.?\s?tech\b.*\bfrom|from)\b/i;

const DEGREE = /\b(?:B\.?\s?Tech|M\.?\s?Tech|B\.E\.?|M\.E\.|BE\s?\/|B\.?\s?Sc|M\.?\s?Sc|BCA|MCA|MBA|Ph\.?\s?D|[Bb]achelor(?:['’]?s)?(?: of [A-Z]\w+| degree| in )|[Mm]aster(?:['’]?s)(?: degree| in )|[Ee]ngineering (?:degree|graduates?|students?)|[Aa]ny graduates?|[Dd]egree in )/;
// "B.Tech" named as a topic ("our B.Tech program manager") still quotes its own sentence.

const FRESHER = /\b(?:freshers?|fresh graduates?|recent graduates?|new\s*-?grad(?:uate)?s?|entry[ -]level|no (?:prior |previous |work )*experience (?:is )?(?:required|needed|necessary)|campus hir\w+|graduate (?:engineer )?trainee)\b/i;
const STUDENT = /\b(?:students?|undergraduates?|currently (?:pursuing|enrolled|studying)|pursuing (?:a|an|your|their|b|m)\b)/i;
const FINAL = /\b(?:(?<!pre[ -])final[ -]year|last year of (?:your|their|the) (?:degree|studies|course)|4th[ -]year|fourth[ -]year)\b/i;
const THIRD = /\b(?:3rd[ -]year|third[ -]year|pre[ -]?final[ -]year|penultimate(?:[ -]year)?)\b/i;
const INTERN = /\b(?:interns?|internships?|co-?ops?|apprentices?(?:hips?)?|working student)\b/i;
// "Work with our student community" or "mentor interns" says nothing about who can apply.
const OPEN_TO = /\b(?:eligib\w+|open to|can apply|may apply|welcome|encouraged|looking for|hiring|we (?:want|seek)|you are|you're|must be|should be|are you|candidates?|applicants?|pursuing|enrolled|for)\b/i;
const ABOUT_OTHERS = /\b(?:mentor(?:ing)?|teach(?:ing)?|coach(?:ing)?|train(?:ing)? (?:students|interns|freshers)|manage (?:interns|students)|platform for students|student (?:success|loans?|community|affairs|platform|information)|our (?:students|interns)|helps? students|millions? of students|products? for students)\b/i;

const YEAR = "20[2-3]\\d";
const BATCH = new RegExp(`\\b(?:batch(?:es)?(?: of)?|class of|graduat(?:e|es|ed|ing)(?: in| by| between)?|pass(?:ed|ing)?[ -]?outs?(?: of| in| year)?|year of (?:passing|graduation)|passing(?: out)?(?: in| year)?)\\s*[:(-]?\\s*(?:[A-Za-z]+ )?((?:${YEAR})(?:\\s*(?:,|/|&|and|or|to|-|–)\\s*(?:[A-Za-z]+ )?${YEAR})*)|((?:${YEAR})(?:\\s*(?:,|/|&|and|or|to|-|–)\\s*${YEAR})*)\\s*(?:batch(?:es)?|graduates?|grads?|pass(?:ed)?[ -]?outs?|passing)\\b`, "i");

// Things both a student and someone with a job want to know. Shown as written, never worked out.
const DAY = "(?:\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9}\\.?,?(?:\\s+20\\d\\d)?|[A-Za-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?(?:\\s+20\\d\\d)?|20\\d\\d-\\d\\d-\\d\\d|\\d{1,2}[/-]\\d{1,2}[/-]20\\d\\d)";
const CLOSES = new RegExp(`\\b(?:apply (?:by|before)|last date|deadline|applications? (?:close|end|are due)|closing date|closes? on)\\b[^.]{0,40}?(${DAY})`, "i");
const PAY = /(?:(?:₹|\bRs\.?|\bINR|\$|\bUSD|€|£)\s?\d[\d,.]*\s?(?:k|lakhs?|lpa|crores?)?(?:\s?(?:-|–|to)\s?(?:₹|Rs\.?|INR|\$|€|£)?\s?\d[\d,.]*\s?(?:k|lakhs?|lpa|crores?)?)?|\b\d+(?:\.\d+)?\s?(?:(?:-|–|to)\s?\d+(?:\.\d+)?\s?)?(?:LPA|lakhs? per (?:annum|year)))/i;
const PAID = /\b(?:salary|pay|stipend|compensation|ctc|package|per (?:month|year|annum|hour)|lpa|\/\s?(?:month|year|hour))\b/i;
const PLACE = /\b(?:(?:fully |100% )?remote(?:ly)?|work from home|hybrid|on-?site|in[- ]office|work from (?:the |our )?office)\b/i;

/** "₹25,000" alone could be a month or a year, so what follows it is kept. */
function per(rest) {
  const m = /^\s*(?:\/-)?\s*(?:\(?(?:per|a|an|every|each|\/)\s*(month|year|annum|hour|week|day)\b|(p\.?\s?m|p\.?\s?a)\b|(monthly|yearly|annually|hourly|weekly)\b)/i.exec(rest);
  if (!m) return "";
  const w = (m[1] ?? m[2] ?? m[3]).toLowerCase().replace(/[\s.]/g, "");
  return ` per ${{ annum: "year", pm: "month", pa: "year", monthly: "month", yearly: "year", annually: "year", hourly: "hour", weekly: "week" }[w] ?? w}`;
}

/** The years a batch line names. "2025-2027" is all three. */
function yearsIn(s) {
  const ys = (s.match(new RegExp(YEAR, "g")) ?? []).map(Number);
  if (ys.length === 2 && /(?:-|–|\bto\b)/.test(s) && ys[1] - ys[0] > 1 && ys[1] - ys[0] < 6) return Array.from({ length: ys[1] - ys[0] + 1 }, (_, i) => ys[0] + i);
  return [...new Set(ys)].sort();
}

const collegeName = (s) => s.replace(/^(IIT|NIT|IIIT|IIM)$/, "$1s");

/**
 * What a posting says. `text` null: nobody has read it, so only its title speaks.
 * parseYears: career-ops' parseYearsRequirement.
 */
export function requirementsOf({ title = "", text = null, source = null, at = null }, parseYears) {
  const read = typeof text === "string" && text.trim().length > 0;
  const lines = [...(title ? [{ q: title.trim(), from: "title" }] : []), ...(read ? sentences(text).map((q) => ({ q, from: "posting" })) : [])];
  const says = [];
  const add = (id, label, kind, line, more = {}) => { if (!says.some((s) => s.id === id)) says.push({ id, label, kind, quote: cut(line.q), from: line.from, ...more }); };

  // Years of experience: the engine's own reader, which skips company age, contracts and degrees.
  const y = read ? parseYears(text) : null;
  if (y?.status === "stated" && y.min != null) {
    const m = y.mentions.find((x) => x.floor === y.min && x.scope === "overall") ?? null;
    // "No experience needed" has no figure of its own.
    const bare = !m && lines.find((l) => l.from === "posting" && FRESHER.test(l.q));
    if (m || bare) add("years", yearsLabel(y.min, y.max, !!m?.alternative), y.min >= 1 ? "asks" : "open", { q: m?.quote ?? bare.q, from: "posting" }, { min: y.min, max: y.max, firm: !m?.alternative });
    // A second, higher figure ("3+ in QA, 2+ in automation") is worth reading too.
    const others = y.mentions.filter((x) => x !== m && x.kind !== "preferred" && x.floor >= 1).slice(0, 2);
    others.forEach((x, i) => add(`years-${i + 2}`, yearsLabel(x.floor, x.ceiling, !!x.alternative, x.scope === "skill" ? "in one skill" : ""), "asks", { q: x.quote, from: "posting" }, { min: x.floor, max: x.ceiling, firm: false }));
  } else if (y && y.status !== "none") {
    const m = y.mentions[0];
    if (m) add("years-soft", y.status === "preferred-only" ? `Prefers ${yearsLabel(m.floor, m.ceiling).replace("Asks for ", "")}` : yearsLabel(m.floor, m.ceiling, true, "in one skill"), "asks", { q: m.quote, from: "posting" }, { min: m.floor, max: m.ceiling, firm: false });
  }

  for (const l of lines) {
    const { q, from } = l, title_ = from === "title", no = NO.test(q), others = ABOUT_OTHERS.test(q);
    // Colleges. Only words that limit who can apply; "our founders are from IIT" doesn't.
    const named = [...new Set([...q.matchAll(COLLEGE)].map((m) => collegeName(m[1])))], wide = COLLEGE_WORDS.exec(q)?.[0];
    if ((named.length || wide) && FROM.test(q) && !/\b(?:founders?|founded|our team|our engineers|alumni of|led by|backed by|we are from|team from|irrespective|regardless|not limited|any college)\b/i.test(q)) {
      const who = named.length ? named.join(", ") : wide;
      if (SOFT.test(q)) add("college-soft", `Prefers ${who}`, "limits", l, { colleges: named, firm: false });
      else add("college", `Limited to ${who}`, "limits", l, { colleges: named, firm: true });
    }
    // Students and freshers.
    if (FRESHER.test(q) && !others) {
      if (no && /\bfreshers?\b/i.test(q) && !/\bno (?:prior |previous |work )*experience/i.test(q)) add("no-freshers", "Not for freshers", "limits", l, { firm: true });
      else if (title_ || OPEN_TO.test(q) || /\bno (?:prior |previous |work )*experience/i.test(q) || q.length < 60) add("fresher", "Freshers", "open", l);
    }
    if (INTERN.test(q) && title_) add("intern", "Internship", "open", l);
    if (!others && (title_ || OPEN_TO.test(q) || q.length < 80)) {
      const shut = no && /\b(?:students?|final[ -]year|third[ -]year|3rd[ -]year)\b/i.test(q);
      if (shut) add("no-students", "Not for current students", "limits", l, { firm: true });
      else {
        if (FINAL.test(q)) add("final-year", "Final-year students", "open", l);
        if (THIRD.test(q)) add("third-year", "Third-year students", "open", l);
        if (STUDENT.test(q) && !FINAL.test(q) && !THIRD.test(q)) add("student", "Current students", "open", l);
      }
    }
    const b = BATCH.exec(q);
    if (b && !/\b(?:founded|established|since|fiscal|revenue)\b/i.test(q)) {
      const ys = yearsIn(b[1] ?? b[2]);
      if (ys.length) add("batch", `Graduating in ${ys.join(", ")}`, "limits", l, { years: ys, firm: !SOFT.test(q) });
    }
    const c = CLOSES.exec(q);
    if (c) add("closes", `Apply by ${c[1]}`, "facts", l);
    const pay = PAY.exec(q);
    if (pay && PAID.test(q) && !/\b(?:revenue|funding|raised|valued|budget|insurance|bonus of|referral)\b/i.test(q)) add("pay", `Pay: ${pay[0].trim().replace(/[.,]+$/, "")}${per(q.slice(pay.index + pay[0].length))}`, "facts", l);
    const where = PLACE.exec(q);
    if (where && !/\b(?:remote (?:teams?|sensing|control|procedure|access|servers?|debugging)|hybrid (?:cloud|apps?|mobile|search|models?|quantum))\b/i.test(q)) add("place", no ? "Says where you work" : `Work: ${where[0].toLowerCase()}`, "facts", l);
    if (!title_ && DEGREE.test(q)) add("degree", degreeLabel(q), "asks", l, { firm: !SOFT.test(q) && !/\bor (?:an )?equivalent\b/i.test(q) });
  }

  const has = (...ids) => says.some((s) => ids.includes(s.id));
  // What someone would want to know and the posting doesn't say.
  const unknown = !read ? [] : [
    !has("years", "years-soft") && "Years of experience",
    !has("degree") && "Degree",
    !has("batch", "final-year", "third-year", "student", "fresher") && "Year of study",
    !has("college", "college-soft") && "College limits",
    !has("pay") && "Pay",
    !has("place") && "Remote or on site",
    !has("closes") && "Closing date",
  ].filter(Boolean);
  return { read, source: read ? source : null, at, says, unknown, early: earlyOf(says, read) };
}

const yearsLabel = (min, max, about = false, tail = "") => {
  const n = max != null && max !== min ? `${min} to ${max} years` : min === 0 ? "no experience" : `${min}+ ${min === 1 ? "year" : "years"}`;
  return `${min === 0 && max == null ? "Asks for no experience" : `Asks for ${n}`}${tail ? ` ${tail}` : ""}${about && !tail ? ", or similar" : ""}`;
};
const degreeLabel = (q) => {
  const has = (re) => re.test(q);
  const names = [has(/\bB\.?\s?Tech|\bB\.E\.?|\bBE\s?\//) && "B.Tech or B.E.", has(/\bM\.?\s?Tech|\bM\.E\./) && "M.Tech", has(/\bBCA\b/) && "BCA", has(/\bMCA\b/) && "MCA", has(/\bB\.?\s?Sc\b/) && "B.Sc", has(/\bM\.?\s?Sc\b/) && "M.Sc", has(/\bMBA\b/) && "MBA", has(/\bPh\.?\s?D\b/) && "PhD",
    has(/[Aa]ny graduate/) && "any degree"].filter(Boolean);
  // "Open to engineering students" names the subject; it doesn't ask for a finished degree.
  if (!names.length && has(/[Ee]ngineering (?:students?|graduates?)/)) return "Subject: engineering";
  return names.length ? `Degree: ${names.join(", ")}` : "Asks for a degree";
};

/**
 * Where a job goes in the student list.
 *   says    it names students, freshers, interns, or no experience
 *   asks    it asks for a year or more, or says freshers or students can't apply
 *   silent  it doesn't say, or offers another way to meet it
 *   unread  nobody has read it
 * A college or batch limit never moves a job: it is shown on it, and the person decides.
 */
function earlyOf(says, read) {
  const get = (id) => says.find((s) => s.id === id);
  if (get("no-freshers") && !["intern", "final-year", "third-year", "student"].some(get)) return "asks";
  const open = says.some((s) => ["fresher", "intern", "final-year", "third-year", "student"].includes(s.id));
  const years = get("years");
  // "0 to 2 years" takes someone with none. "Freshers welcome, 3+ years" contradicts itself: the figure counts.
  if (years && years.min >= 1 && years.firm && !get("intern")) return "asks";
  if (open || (years && years.min === 0)) return "says";
  // "or an equivalent combination of education and experience": another way in, so it isn't put away.
  return read ? "silent" : "unread";
}

/* ── The inbox ─────────────────────────────────────────────────────────── */

// What was read from postings on request, kept so it isn't fetched twice.
const keepFile = () => path.join(dataRoot(), "data", "posting-text.json");
const KEEP = 400;
function kept() {
  try { const j = JSON.parse(fs.readFileSync(keepFile(), "utf8")); return j && j.version === 1 && j.items && typeof j.items === "object" ? j.items : {}; } catch { return {}; }
}
async function keep(add) {
  const all = Object.entries({ ...kept(), ...add }).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at))).slice(0, KEEP);
  const { atomicWrite } = await load("web/src/lib/core/safe-write.ts");
  fs.mkdirSync(path.dirname(keepFile()), { recursive: true });
  atomicWrite(keepFile(), JSON.stringify({ version: 1, items: Object.fromEntries(all) }));
}

/** The posting's words on this computer: the file it was pasted into, a capture, or one read on request. */
async function savedText(url, store, findCapture) {
  const jds = path.join(dataRoot(), "jds");
  if (/^local:jds\/[^/\\]+$/.test(url)) {
    const f = path.join(jds, url.slice(10));
    if (/\.(?:md|txt)$/i.test(f) && fs.existsSync(f)) return { text: fs.readFileSync(f, "utf8"), source: "saved", at: fs.statSync(f).mtime.toISOString() };
    return null;
  }
  const hit = findCapture(jds, url, { extensions: [".md", ".txt"] });
  if (hit) return { text: fs.readFileSync(path.join(jds, hit.filename), "utf8"), source: "saved", at: fs.statSync(path.join(jds, hit.filename)).mtime.toISOString() };
  const k = store[url];
  return typeof k?.text === "string" ? { text: k.text, source: "read", at: k.at } : null;
}

async function tools() {
  const { parseYearsRequirement, fetchJdText } = await load("jd-years.mjs");
  const { findCaptureForUrl } = await load("jd-capture.mjs");
  return { parseYearsRequirement, fetchJdText, findCaptureForUrl };
}

/** Requirements of every open inbox job, from what is on this computer. No network. */
export async function inboxRequirements() {
  const { readInbox } = await load("web/src/lib/career-ops.ts");
  const t = await tools(), store = kept(), out = {};
  for (const j of readInbox()) {
    if (j.done) continue;
    let hit = null;
    try { hit = await savedText(j.url, store, t.findCaptureForUrl); } catch { /* an unreadable file is an unread posting */ }
    out[j.url] = requirementsOf({ title: j.role, ...(hit ?? {}) }, t.parseYearsRequirement);
  }
  return { jobs: out };
}

const MOST = 25;
/** Read these postings from their job sites, because the person asked. Three at a time.
 *  Sends only the posting's own address. `get` stands in for the network in tests. */
export async function readPostings(a, emit, signal, get) {
  const { readInbox } = await load("web/src/lib/career-ops.ts");
  const t = await tools();
  const fetchText = get ?? t.fetchJdText;
  const open = new Map(readInbox().filter((j) => !j.done).map((j) => [j.url, j]));
  // Only jobs that are in the inbox: a page can't make Job Desk fetch something else.
  const urls = [...new Set((a.urls ?? []).map(String))].filter((u) => open.has(u) && /^https:\/\//i.test(u)).slice(0, MOST);
  const jobs = {}, failed = {}, got = {}, boardCache = new Map();
  let done = 0, next = 0;
  const one = async () => {
    while (next < urls.length && !signal?.aborted) {
      const url = urls[next++];
      try {
        const text = await fetchText(url, { boardCache });
        if (text == null) failed[url] = "site";
        else {
          const at = new Date().toISOString();
          got[url] = { at, text: String(text).slice(0, 30_000) };
          jobs[url] = requirementsOf({ title: open.get(url).role, text: got[url].text, source: "read", at }, t.parseYearsRequirement);
        }
      } catch (e) { failed[url] = /closed/i.test(String(e?.message)) ? "closed" : "error"; }
      emit?.({ type: "reading", done: ++done, total: urls.length });
    }
  };
  await Promise.all([one(), one(), one()]);
  if (Object.keys(got).length) await keep(got);
  return { jobs, failed, stopped: !!signal?.aborted };
}

/** The same for one checked job, from the posting kept in its report. */
export async function reportRequirements({ report, title = "" }) {
  const n = String(report ?? "");
  if (!/^\d+$/.test(n)) throw new Error("unknown report");
  const { readReport } = await load("web/src/lib/career-ops.ts");
  const { JD_HEADING_RE } = await load("lib/jd-archive-section.mjs");
  const { parseYearsRequirement } = await tools();
  const md = (await readReport(n))?.content ?? "";
  const at = JD_HEADING_RE.exec(md);
  const text = at ? md.slice(at.index + at[0].length) : "";
  return requirementsOf({ title, text: /^\s*Not saved\./.test(text) ? null : text || null, source: "report" }, parseYearsRequirement);
}
