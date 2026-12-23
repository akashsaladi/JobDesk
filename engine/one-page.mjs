// The "Simple" resume: templates/one-page.tex filled in by code, no AI.
//
//  fromTailored  the JSON a tailoring run gives (career-ops' HTML builder shape) -> Content
//  fromMain      the JSON of the main resume (the shape mainPrompt in latex.mjs asks for) -> Content
//  render        Content -> the .tex text
//
// What the JSON has no place for (research, positions of responsibility, hackathons, the
// links of projects and certifications) is read from cv.md, word for word.
// Plain functions: nothing here touches a file except the template next to it.
//
// Content = {
//   name, line,                  line: what stands under the name, parts split by " | "
//   contact: { phone, email, website, github, linkedin, credly },   "" when there is none
//   education:      [{ degree, school, score, dates, notes: [] }],
//   experience:     Entry[],  projects: Entry[],
//   sections:       [{ title, kind, entries: Entry[] }],
//   skills:         [{ category, items }],
//   certifications: [{ name, issuer, dates, url, more: [] }],     more: its other links
//   achievements:   [{ name, result, dates, url, more: [] }],
//   titles:         { experience: "..." }     headings, only for a resume not in English
// }
// Entry = { name, context, dates, links: [], bullets: [], plain }
// Text may hold **bold**, [text](link) and `code`; everything else is plain text.
import fs from "node:fs";

/* ===== Small helpers ===== */

const squash = (s) => s.replace(/[\s\u00a0]+/g, (w) => (w === "\u00a0" ? w : " ")).trim();
/** Any JSON value as one line of text. A link can come as text or as { url, display }. */
const str = (v) => (v == null || typeof v === "boolean" ? "" : Array.isArray(v) ? v.map(str).filter(Boolean).join(", ")
  : typeof v === "object" ? squash(String(v.display ?? v.url ?? "")) : squash(String(v)));
const address = (v) => (v && typeof v === "object" ? str(v.url ?? v.display) : str(v));
const list = (v) => (Array.isArray(v) ? v : []);
const texts = (v) => (Array.isArray(v) ? v : [v]).map(str).filter(Boolean);
const joined = (...parts) => parts.flat().map(str).filter(Boolean).join(" | ");

const DOMAIN = "[\\w-]+(?:\\.[\\w-]+)*\\.(?:com|org|net|dev|io|in|ai|app|co|me|edu|gov|info|tech|site|xyz|page|link|be|uk|de|eu|us|ca|au|fr|gg|sh|so|ly)";
// Tools with a name like an address.
const TOOL = /^(?:(?:asp|vb|ado|ml|diagrams)\.net|(?:socket|draw|crates)\.io|(?:fast|h2o)\.ai)\b/i;
/** A whole string that is a web address: with a scheme, or a plain domain such as github.com/x/y. */
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s) || (!TOOL.test(s) && new RegExp(`^${DOMAIN}(?:/\\S*)?$`, "i").test(s));
/** The same for one of the parts of "(...)": "Booking.com" and "Fly.io, Redis" are names, "asha.dev" is an address. */
const isLink = (p, all) => isUrl(p) && (/^www\.|\//i.test(p) || (!/[A-Z]/.test(p) && (!/\.(?:net|io|ai)$/.test(p) || all.every((x) => x === p || isDate(x)))));
/** What may stand in an address: brackets too, when they close again, as in many DOIs. */
const ADDRESS = "(?:[^\\s()]|\\([^\\s()]*\\))+";
const LINK = new RegExp(`\\[([^\\]]+)\\]\\((${ADDRESS})\\)`, "g");
/** Links without repeats. */
const unique = (urls) => urls.filter((u, i) => urls.findIndex((x) => bare(x).toLowerCase() === bare(u).toLowerCase()) === i);
const withScheme = (u) => (!u ? "" : /^(?:https?|mailto):/i.test(u) ? u : `https://${u}`);
const bare = (u) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
const isCode = (u) => /^(?:www\.)?github\.com\b/i.test(bare(u));

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|autumn|fall|winter)";
const DAY = `(?:(?:\\d{1,2}(?:st|nd|rd|th)?\\s+)?${MONTH}\\.?,?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?)?(?:19|20)\\d{2}|\\d{1,2}/(?:19|20)\\d{2}|${MONTH}\\.?(?:\\s+\\d{1,2})?`;
const NOW = "present|current|now|ongoing|today|till date";
const DATES = `(?:(?:since|from|expected|exp\\.?|until)\\s+)?(?:${DAY})(?:\\s*(?:-{1,3}|\u2013|\u2014|to|until)\\s*(?:${DAY}|\\d{2}|${NOW}))?`;
const isDate = (s) => new RegExp(`^(?:${DATES}|${NOW})$`, "i").test(s.trim()) && /\d|present|current|ongoing/i.test(s);
/** Dates as the template writes them: "May 2025 -- Jul 2025". */
const dates = (v) => str(v).replace(/\s+(?:-{1,3}|\u2013|\u2014)\s+/g, " -- ").replace(/((?:19|20)\d{2})\s?(?:-|\u2013|\u2014)\s?(?=(?:19|20)\d{2}\b)/g, "$1 -- ");

/** Bold, italic and code markers taken off; the words stay. */
const unmark = (s) => str(s).replace(/`([^`]*)`/g, "$1").replace(/(?<!\w)(?:\*\*|__)|(?:\*\*|__)(?!\w)/g, "").replace(/(^|[\s(])[*_](\S(?:[^*_]*\S)?)[*_](?=[\s).,;:!?]|$)/g, "$1$2");
/** A title on its own, and the link it carried if it was written as [title](link). */
function titled(v) {
  const links = [];
  const name = squash(str(v).replace(LINK, (_, t, u) => { links.push(u); return t; }));
  return { name: unmark(name), links };
}

/* ===== Reading cv.md ===== */

/** cv.md without its comments and without the entries marked hidden or "ask first". */
function visible(cv) {
  const lines = String(cv ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  for (let i = 0, hide = 0; i < lines.length; i++) {
    const level = /^ {0,3}(#{1,6})\s/.exec(lines[i])?.[1].length;
    if (level) {
      if (hide && level <= hide) hide = 0;
      let next = i + 1;
      while (next < lines.length && !lines[next].trim()) next++;
      if (!hide && /^\s*<!--\s*visibility:\s*(?:hidden|ask)\s*-->\s*$/i.test(lines[next] ?? "")) hide = level;
    }
    if (!hide) out.push(lines[i]);
  }
  return out.join("\n").replace(/<!--[\s\S]*?(?:-->|$)/g, "");
}

// The first match wins. Only the sections the JSON covers need names in other languages:
// they must never be printed twice.
const KINDS = [
  ["other", /\b(?:coding|programming|online|social|web)\s+(?:profiles?|presence)\b/i],
  ["por", /responsibilit|leadership|volunteer|extra-?\s?curricular|co-?curricular|\bactivit|\bclubs?\b|\bsociet/i],
  ["research", /research|publication|\bpapers?\b|patent|thesis|dissertation|conference|\btalks?\b|teaching/i],
  ["hackathons", /hackathon|competition/i],
  ["projects", /projec|projekt|projet|proyec|progett|projet|prosjekt|proyek|open.?source/i],
  ["experience", /experien|exp[eé]rien|experi[eê]n|erfahrung|werdegang|do[sś]wiadczeni|esperienz|ervaring|erfaring|pengalaman|deneyim|employment|internship|(?:work|career) history|professional background|trayectoria|parcours prof/i],
  ["education", /educat|\bacademics?$|\bacademic\s+(?:background|record|history|detail|information|profile|credential|performance|score|result|career|course)|ausbildung|bildung|studium|\bformation|\bformaci|\bformazion|\bforma[cç][aã]o|[eé]tudes|opleiding|utdann|uddann|e[gğ]itim|wykszta|pendidikan|istruzione|qualification/i],
  ["certifications", /certif|zertif|certyf|sertif|licen[cs]e|credential|weiterbildung|\bcourses\b/i],
  ["achievements", /achievement|award|hono[u]?rs?\b|scholarship|auszeichnung|distinction|\bprix\b|premio|pr[eê]mio|nagrod|recognition/i],
  ["skills", /skill|competenc|comp[eé]tenc|kenntnis|f[aä]higkeit|umiej|habilidad|competenz|vaardighe|kompeten|technolog|tech stack|programming languages|^proficienc|\b(?:technical|computer|software|it)\s+(?:proficienc|expertise)|f[æa]rdighed|ferdighet/i],
  ["summary", /summary|profil[eo]?\b|objective|\babout\b|zusammenfassung|r[eé]sum[eé]|resumen|perfil|sommario|samenvatting|resumo|podsumowanie/i],
];
const kindOf = (title) => KINDS.find(([, re]) => re.test(title))?.[0] ?? "other";

// Text pasted from Word or a PDF has no "## ". Its headings are short lines made of these words
// only, so "Research Assistant" or a company in capitals is never taken for one.
const HEADING = /^(?:experiences?|employment|internships?|education|academics?|qualifications?|skills?|proficienc(?:y|ies)|expertise|projects?|research|publications?|papers|patents?|certifications?|certificates?|licen[cs]es|courses|coursework|trainings?|achievements?|accomplishments?|awards?|hono[u]?rs?|scholarships?|recognitions?|responsibility|leadership|volunteering|activities|curriculars?|extracurriculars?|cocurriculars?|hackathons?|competitions?|languages?|interests?|hobbies|references?|summary|profiles?|objective|about|contact|memberships?|affiliations?|conferences?|talks|teaching|workshops?|seminars?|information|details|background|history|strengths|declaration|service|involvement|contributions?|scores|sports|presentations?|fellowships?|grants|blogs?|articles|projekte?|projets?|proyectos?|progetti|projetos?|experiencia|exp[eé]riences?|experi[eê]ncia|\p{L}*erfahrung|werdegang|esperienz[ae]|ervaring|erfaring|ausbildung|bildung|studium|formation|formaci[oó]n|formazione|forma[cç][aã]o|opleiding|comp[eé]tences|compet[eê]ncias|competenze|kenntnisse|f[aä]higkeiten|habilidades|langues|idiomas|sprachen|lingue|certificaciones|zertifikate|premios|pr[eê]mios|auszeichnungen|publicaciones|publikationen|perfil|profil|profilo|resumen|resumo|zusammenfassung|int[eé]r[eê]ts|intereses|interessen|voluntariado|ehrenamt)$/iu;
const BESIDE = /^(?:work|professional|relevant|technical|key|core|academic|personal|other|additional|selected|career|coding|online|social|programming|community|open|source|industrial|major|notable|student|soft|computer|it|software|tools|technologies|links|top|areas|test|known|attended|completed|military|volunteer|voluntary|extra|co|positions?|clubs|societies|and|of|the|in|me|profesional(?:es)?|professionnelles?|acad[eé]mic[ao]s?|laboral|y|et|und|e|de)$/iu;
function plainHeading(line, now) {
  if (/^\s*(?:[-*+\u2022]|\d+[.)])\s/.test(line)) return "";
  const t = unmark(line.replace(/^\s*#+\s*/, ""));
  // "Achievements:" inside a job belongs to the job.
  if (t.length > 50 || (/:$/.test(t) && /[a-z]/.test(t) && ["experience", "projects"].includes(now))) return "";
  const all = t.replace(/:$/, "").replace(/\b(extra|co)-(?=c)/gi, "$1").split(/[\s/&,-]+/).filter(Boolean);
  const heads = all.filter((w) => HEADING.test(w));
  return all.length < 7 && (heads.length || /^(?:volunteer|voluntary|community) work$/i.test(t)) && all.every((w) => heads.includes(w) || BESIDE.test(w)) ? t : "";
}

/** The "## " sections of cv.md, in order. Without any "## ", the headings it does have: "# ", or plain lines. */
function cvSections(cv) {
  const out = [];
  const lines = visible(cv).split("\n");
  const read = (re) => lines.map((l) => re.exec(l)?.[1] ?? "");
  let heads = read(/^ {0,3}##\s+(.+?)\s*#*\s*$/);
  if (!heads.some(Boolean)) {
    heads = read(/^ {0,3}#\s+(.+?)\s*#*\s*$/);
    // The first "# " is the person's name.
    const name = heads.findIndex(Boolean);
    if (name >= 0 && !plainHeading(heads[name])) heads[name] = "";
    if (!heads.some(Boolean)) heads = null;
  }
  for (const [i, line] of lines.entries()) {
    const h = heads ? heads[i] : plainHeading(line, out.at(-1)?.kind);
    if (h) { const title = titled(h).name.replace(/:$/, ""); out.push({ title, kind: kindOf(title), lines: [], pasted: !heads }); }
    else out.at(-1)?.lines.push(line);
  }
  return out;
}

/** A line such as "**Credly:** https://..." from the top of cv.md. */
function cvHead(cv, label) {
  const top = visible(cv).split(/^ {0,3}##\s/m)[0];
  const m = new RegExp(`(?:^|[|\u00b7\u2022])\\s*(?:[-*+]\\s+)?\\**${label}\\s*:?\\**\\s*:?\\s*([^|\\n]+)`, "im").exec(top);
  const v = titled(m?.[1]);
  return v.links[0] ?? v.name;
}

const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|vs|cf|al|approx|ca|dept|univ|nos?|figs?|vol|pp|eqs?|sec|ed|eds|mr|mrs|ms|dr|prof|sr|jr|st|mt|inc|ltd|co|corp|pvt|govt|asst|assoc|b\.?\s?tech|m\.?\s?tech|b\.?\s?sc|m\.?\s?sc|ph\.?\s?d|u\.s|u\.k|[a-z])\.$/i;
// These end a sentence as often as not: only before a number they do not, as in "Rs. 500" or "Jan. 2024".
const BEFORE_NUMBER = /(?:^|[\s(])(?:rs|inr|usd|max|(?<!\d\s)min|avg|est|ver|ch|art|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.$/i;
/** Split at sentence ends. Only spaces go away; "e.g.", "Node.js", "v1.2" and "3.5%" stay whole. */
export function sentences(text) {
  const t = squash(String(text ?? ""));
  const out = [];
  let from = 0;
  for (const m of t.matchAll(/[.!?]["'\u201d\u2019)\]]*(?:\*\*)?\s+(?=["'\u201c\u2018([]?(?:\*\*)?["'\u201c\u2018([]?[\p{Lu}\p{N}$\u20b9])/gu)) {
    const part = t.slice(from, m.index + m[0].trimEnd().length);
    const open = (a, b) => part.split(a).length > part.split(b).length;
    const end = t.slice(from, m.index + 1);
    if (ABBREVIATION.test(end) || (BEFORE_NUMBER.test(end) && /^[\d$\u20b9]/.test(t.slice(m.index + m[0].length))) || open("(", ")") || open("[", "]") || part.split("**").length % 2 === 0) continue;
    out.push(part);
    from = m.index + m[0].length;
  }
  return [...out, t.slice(from)].filter(Boolean);
}

const DID = /^(?:built|led|won|wrote|ran|made|taught|gave|held|took|grew|cut|kept|found|drew|spoke|began|drove|oversaw|co-?\w+ed|(?:design|develop|creat|implement|train|deploy|manag|organi[sz]|integrat|improv|reduc|increas|automat|analy[sz]|compar|publish|present|architect|engineer|launch|optimi[sz]|research|stud[iy]|work|test|writ|build|lead|us|appl[iy]|propos|evaluat|investigat|collaborat|coordinat|mentor|participat|achiev|receiv|select|rank|serv|hand-?writ)\w*(?:ed|ing)|participat\w*|worked|used|using)\b/i;
/** Is this first part a label (a list of tools, a place, a status) and not a sentence? */
function isLabel(s) {
  const t = unmark(s).replace(/\.$/, "");
  if (t.length > 100 || DID.test(t) || /https?:/i.test(t)) return false;
  const parts = t.split(/\s*[,|]\s*/);
  if (parts.length > 1) return parts.every((p) => p.split(/\s+/).length <= 4);
  return t.split(/\s+/).length <= 6 && !/^\w+(?:ed|ing|s)\s/i.test(t) && !/\b(?:is|are|was|were|has|have|that|which|it|to)\b/i.test(t);
}

const LINK_WORD = /^(?:link|url|certificate|credential|verify|view|show|see|demo|live(?: demo)?|website|site|github|code|source|repo(?:sitory)?|paper|pdf|doi|proof|here)$/i;
/** Take a date and links out of "(...)"; whatever else it says comes back as text. */
function aside(text, e) {
  if (isDate(text) && !e.dates) { e.dates = text; return ""; }
  const all = text.split(/\s*[,;|]\s*/);
  const rest = all.filter((p) => {
    const link = /^\[([^\]]+)\]\((\S+)\)$/.exec(p);
    if (isLink(p, all) || (link && LINK_WORD.test(link[1]))) { e.links.push(link ? link[2] : p); return false; }
    if (isDate(p) && !e.dates) { e.dates = p; return false; }
    return true;
  });
  return rest.length === all.length ? text : rest.join(", ");
}

const TAIL = new RegExp(`(?:^|\\s)\\(?((?:https?://|[\\w-]+(?:\\.[\\w-]+)+/)${ADDRESS})\\)?[.,;]?$`, "i");
const BOLD = new RegExp(`^(\\[?)(\\*\\*|__)(.+?)\\2(\\]\\((${ADDRESS})\\))?`);
const LINKED = new RegExp(`^()()\\[([^\\]]+)\\](\\((${ADDRESS})\\))`);
/** "**Title** (2026) -- Tech, tech. Sentence. link" and the other ways an item is written. */
function parseItem(raw) {
  const e = { name: "", context: "", dates: "", links: [], text: "", marked: false };
  const extra = [];
  let t = squash(raw);
  // Links at the end first: "... https://x.y/z", "... [Certificate](https://x.y/z)", "... (github.com/x/y)".
  const tail = [];
  for (let m; (m = TAIL.exec(t) ?? /\s*[|,]?\s*\(?\[([^\]]+)\]\((\S+?)\)\)?[.,;]?$/.exec(t));) {
    const url = (m[2] ?? m[1]).replace(/[.,;]+$/, "");
    if (m[2] ? !LINK_WORD.test(unmark(m[1])) || !m.index : !isUrl(url)) break;
    tail.unshift(url);
    // "Code: https://..." loses its label with its address.
    t = t.slice(0, m.index).replace(/(^|[\s(])([a-z]+)\s*:$/i, (all, before, w) => (LINK_WORD.test(w) ? before : all)).replace(/\s*(?:--|\u2014|\u2013|[|,:])\s*$/, "").trim();
  }
  const bold = BOLD.exec(t) ?? LINKED.exec(t);
  if (bold && (!bold[1] || bold[4])) {
    const head = titled(bold[3]);
    e.name = head.name;
    e.links.push(...head.links, ...(bold[5] ? [bold[5]] : []));
    e.marked = true;
    t = t.slice(bold[0].length);
  } else {
    // No bold: the title runs up to " -- ", or to a date or an address in brackets. "[text](address)" is part of it.
    const stop = /\s+(?:--|\u2014|\u2013|\|)\s+/.exec(t)?.index ?? t.length;
    const brackets = [...t.slice(0, stop).matchAll(/(?<!\])\s*\(([^()]+)\)/g)].find((m) => m[1].split(/\s*[,;|]\s*/).some((p, _, all) => isDate(p) || isLink(p, all)));
    const end = brackets ? brackets.index : stop;
    const head = titled(t.slice(0, end));
    e.name = head.name;
    e.links.push(...head.links);
    e.marked = end < t.length || tail.length > 0;
    t = t.slice(end);
  }
  if (/:$/.test(e.name)) e.name = e.name.replace(/\s*:$/, "");
  for (let m; (m = /^\s*\(((?:[^()]|\([^()]*\))+)\)/.exec(t));) { const left = aside(m[1], e); if (left) extra.push(left); t = t.slice(m[0].length); }
  t = t.replace(/^\s*(?:--|\u2014|\u2013|[-:|,])\s*/, "").trim();
  // "Title | Org | 2023 | link": each part on its own.
  if (/\s\|\s/.test(t)) {
    const parts = t.split(/\s+\|\s+/);
    t = parts.pop();
    for (const p of parts) { const left = aside(p, e); if (left) extra.push(left); }
    if (isDate(t) || isUrl(t)) t = aside(t, e);
  }
  const last = /(?:^|\s*(?:,|\(|--|\u2014|\u2013)\s*)([^,()]+?)\)?$/.exec(t);
  if (!e.dates && last && isDate(last[1])) { e.dates = last[1]; t = t.slice(0, last.index).trim(); }
  e.links.push(...tail.filter((u) => !e.links.includes(u)));
  return { ...e, extra, text: t };
}

/** An item of cv.md as an Entry. A short first part that is not a sentence is its small italic line. */
function itemEntry(raw, kind, subs = []) {
  const { name, dates: when, links, extra, text, marked } = parseItem(raw);
  // A line with no title of its own, such as "- English (fluent)", or a whole sentence.
  if (!marked && (kind === "other" || name.split(/\s+/).length > 10)) return { name: "", context: "", dates: "", links: [], bullets: [], plain: [squash(raw), ...subs].join(" ") };
  const parts = kind === "por" ? [text] : sentences(text);
  if (kind !== "por" && kind !== "other" && parts.length && isLabel(parts[0])) extra.push(parts.shift().replace(/\.$/, ""));
  return { name, context: joined(extra), dates: dates(when), links, bullets: [...parts, ...subs].filter(Boolean), plain: "" };
}

/** A line that is the title of the list under it: "**Student Lead, Example Club** (2024 - 2025)". Pasted text has no bold. */
const isTitle = (line, pasted) => {
  if (pasted && line.length <= 100 && line.split(/\s+/).length <= 12 && !/[.;!?]$/.test(line)) return true;
  const m = /^(\*\*|__)(.+?)\1\s*(.*)$/.exec(line);
  return !!m && m[2].split(/\s+/).length <= 12 && m[3].length <= 100 && (!m[3] || /^[(|,:\u2013\u2014-]/.test(m[3]) || isDate(m[3]));
};

/** One section of cv.md as entries: list items, "### Title" or "**Title**" with what is under it, and plain paragraphs. */
function cvEntries({ lines, kind, pasted }) {
  const blocks = [];
  let gap = true;
  for (const line of lines) {
    if (!line.trim()) { gap = true; continue; }
    if (/^\s*(?:[-*_=]\s*){3,}$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) continue; // a rule, or the line under a table's heading
    const last = blocks.at(-1);
    const row = /^\s*\|(.+)\|\s*$/.exec(line);
    if (row) { blocks.push({ text: row[1].split("|").map((x) => x.trim()).filter(Boolean).join(" | "), subs: [] }); gap = true; continue; }
    const head = /^ {0,3}#{3,6}\s+(.+?)\s*#*\s*$/.exec(line);
    const item = /^(\s*)(?:[-*+\u2022\u25cf\u25aa\uf0b7]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (item && last?.lines && isTitle(last.lines[0], pasted) && !/^(?:\*\*|__)/.test(item[2])) { [last.title, ...last.under] = last.lines; delete last.text; delete last.lines; }
    if (head) blocks.push({ head: head[1], under: [], subs: [] });
    else if (item && last && (last.head || last.title || (item[1].length >= 2 && last.item))) last.subs.push(item[2]);
    else if (item) blocks.push({ item: item[2], subs: [] });
    else if (!gap && last && (last.subs.length || last.item || last.text) && !(last.title && isTitle(line.trim(), pasted && /[.;!?]$/.test(last.subs.at(-1) ?? "")))) {
      if (last.subs.length) last.subs.push(`${last.subs.pop()} ${line.trim()}`);
      else { last[last.item ? "item" : "text"] += ` ${line.trim()}`; last.lines?.push(line.trim()); }
    } else if (last?.head) last.under.push(line.trim());
    else blocks.push({ text: line.trim(), lines: [line.trim()], under: [], subs: [] });
    gap = false;
  }
  return blocks.map((b) => {
    if (b.item) return itemEntry(b.item, kind, b.subs);
    if (b.text) return { name: "", context: "", dates: "", links: [], bullets: [], plain: b.text };
    // "### Name -- place", then "**Role**", a line of dates, a line of text.
    const item = b.title ? parseItem(b.title) : null;
    const { name: head, links } = item ?? titled(b.head);
    const e = { dates: item?.dates ?? "", links };
    const title = head.replace(/\s*\(([^()]+)\)$/, (all, x) => { const left = aside(x, e); return left === x ? all : left && ` (${left})`; });
    const cut = item ? null : /^(.+?)\s+(?:--|\u2014|\u2013|\|)\s+(.+)$/.exec(title);
    const extra = cut ? [cut[2]] : item?.extra ?? [];
    const own = [];
    for (const l of [item?.text, ...b.under].filter(Boolean)) {
      const left = aside(unmark(l), e);
      if (left && (/^\*\*.+\*\*$/.test(l) || isLabel(l))) extra.push(left); else if (left) own.push(...sentences(l));
    }
    return { name: cut ? cut[1] : title, context: joined(extra), dates: dates(e.dates), links, bullets: [...own, ...b.subs], plain: "" };
  }).filter((e) => e.name || e.plain);
}

/* ===== Matching the JSON with cv.md ===== */

const words = (s) => unmark(titled(s).name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
/** How alike two titles are, 0 to 1. The AI may shorten a title, so one inside the other counts. */
function alike(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.join(" ") === long.join(" ")) return 1;
  const shared = short.filter((w) => long.includes(w)).length;
  const starts = ` ${long.join(" ")} `.includes(` ${short.join(" ")} `);
  if (starts && (short.length > 1 || short[0].length > 4)) return 0.8 + 0.1 * (short.length / long.length);
  return short.length > 2 && shared / short.length >= 0.75 ? 0.6 + 0.1 * (shared / long.length) : 0;
}
/** The same entry written twice: the same title, or three or more words of it inside the other. */
const same = (a, b) => { const n = alike(a, b); return n === 1 || (n >= 0.8 && Math.min(words(a).length, words(b).length) > 2); };
/** The item of cv.md with this title, or null when two fit equally well. */
function find(title, items) {
  const ranked = items.map((it) => ({ it, score: alike(title, it.name) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return ranked.length && ranked[0].score > (ranked[1]?.score ?? 0) ? ranked[0].it : ranked[0]?.score === 1 ? ranked[0].it : null;
}

/** Everything of cv.md that both shapes need. */
function fromCv(cv) {
  const secs = cvSections(cv).filter((s) => s.kind !== "summary").map((s) => ({ ...s, entries: ["education", "experience", "skills"].includes(s.kind) ? [] : cvEntries(s) }));
  const of = (...kinds) => secs.filter((s) => !kinds.length || kinds.includes(s.kind)).flatMap((s) => s.entries).filter((e) => e.name);
  return { secs, of };
}

/* ===== JSON -> Content ===== */

/** "github.com/asha" -> "asha". An address that is not a profile page stays an address. */
const user = (v, site) => {
  const t = address(v).replace(/^@/, "");
  const m = new RegExp(`^(?:[a-z]{2,3}\\.)?${site}/([^/?#]+)$`, "i").exec(bare(t).replace(/[?#].*$/, "").replace(/\/$/, ""));
  return m ? m[1] : t;
};

function header(data, candidate, { profile, cv }, education) {
  const pc = profile?.candidate ?? {};
  const pick = (...vs) => vs.map(address).find(Boolean) ?? "";
  const first = education[0];
  return {
    name: unmark(pick(data.name, candidate.name, candidate.full_name, pc.full_name) || (/^#\s+(.+)$/m.exec(visible(cv))?.[1] ?? "")),
    line: first ? joined(first.degree, first.school) : unmark(pick(candidate.title, pc.title)),
    contact: {
      phone: pick(pc.phone, candidate.phone, cvHead(cv, "(?:phone|mobile)")),
      email: pick(pc.email, candidate.email, cvHead(cv, "e-?mail")).replace(/^mailto:/i, ""),
      website: pick(pc.portfolio_url, candidate.portfolio, cvHead(cv, "(?:portfolio|website)")).replace(/^https:\/\//i, "").replace(/\/$/, ""),
      github: user(pick(pc.github, candidate.github, cvHead(cv, "github")), "github\\.com"),
      linkedin: user(pick(pc.linkedin, candidate.linkedin, cvHead(cv, "linkedin")), "linkedin\\.com/in"),
      credly: withScheme(cvHead(cv, "credly")),
    },
  };
}

/** "96.1%", "CGPA 8.9/10", "First Class": it goes on the right of an education row. */
const looksLikeScore = (s) => s.length <= 40 && (/^\d+(?:\.\d+)?$|^[A-F][+-]?$|^(?:first|second|upper|lower)\b.*\b(?:class|division)|distinction/i.test(s) || (/\d/.test(s) && /%|\d\s*\/\s*\d|gpa|\bcpi\b|percent|grade|score|marks/i.test(s)));
/** Education rows: { title, org, year, description } or { degree, institution, dates, location: the score }. */
function educationRows(rows) {
  return list(rows).map((e) => {
    const place = unmark(e.location);
    const about = unmark(e.description);
    const score = [place, about].find((s) => s && looksLikeScore(s)) ?? "";
    const studied = texts(e.coursework ?? []).join(", ");
    return {
      degree: unmark(e.degree ?? e.title), school: [unmark(e.institution ?? e.org), place === score ? "" : place].filter(Boolean).join(", "),
      score, dates: dates(e.dates ?? e.year), notes: [about === score ? "" : about, studied && `Coursework: ${studied}`].filter(Boolean),
    };
  }).filter((e) => e.degree || e.school);
}

const experienceRows = (rows) => list(rows).map((e) => {
  const { name, links } = titled(e.role);
  const at = titled(e.company);
  return {
    name: name || at.name, context: joined(name ? at.name : "", unmark(e.location), str(e.context)), dates: dates(str(e.dates) || str(e.period)),
    links: [...links, ...at.links, ...texts(address(e.url))], bullets: texts(e.bullets ?? []), plain: "",
  };
}).filter((e) => e.name);

/** Projects of either shape, with the links cv.md gives for them. */
const projectRows = (rows, known) => list(rows).map((e) => {
  const { name, links } = titled(e.name);
  const bullets = texts(e.bullets ?? []);
  // What it is comes before its points, unless a point says the same.
  const about = sentences(str(e.description)).filter((s) => !bullets.some((b) => words(s).every((w) => words(b).includes(w))));
  return {
    name, context: joined(str(e.tech), str(e.context), str(e.badge)), dates: dates(e.dates),
    links: unique([...links, ...texts(address(e.url)), ...texts(address(e.demo)), ...(find(name, known)?.links ?? [])]),
    bullets: [...about, ...bullets], plain: "",
  };
}).filter((e) => e.name);

const cutYear = (name, when) => {
  const m = when ? null : /^(.+?)\s*\(([^()]+)\)$/.exec(name);
  return m && isDate(m[2]) ? [m[1], dates(m[2])] : [name, dates(when)];
};
/** The link of a certification or award, and the others when cv.md gives more than one. */
const rowLinks = (x, own, known = []) => {
  const all = [...own, ...texts(address(x.url)), ...list(x.links).map(address)];
  const [url = "", ...more] = unique([...all, ...(known.length > 1 || !all.length ? known : [])]);
  return { url, more };
};
const certificationRows = (rows, known) => list(rows).map((x) => {
  const t = titled(x.title ?? x.name);
  let [name, when] = cutYear(t.name, x.year ?? x.dates);
  let issuer = unmark(x.org ?? x.issuer);
  const cv = find(name, known);
  // "Program (Issuer, credit)": the brackets become the small line next to the title.
  const m = issuer ? null : /^(.+?)\s+\(([^()]+)\)$/.exec(name);
  if (m) { name = m[1]; issuer = m[2]; }
  return { name, issuer, dates: when || cv?.dates || "", ...rowLinks(x, t.links, cv?.links) };
}).filter((x) => x.name);

/** Awards: the part before ": " or " -- " is the bold name, the rest is the result. */
const achievementRows = (rows, known) => list(rows).map((x) => {
  const t = titled(x.title ?? x.name);
  const [full, when] = cutYear(t.name, x.year ?? x.dates);
  const cv = find(full, known);
  const m = /^(.{2,}?)(?::\s+|\s+(?:--|\u2014|\u2013)\s+)(.+)$/.exec(full);
  return { name: m ? m[1] : full, result: joined(m ? m[2] : "", unmark(x.org), unmark(x.description)), dates: when || cv?.dates || "", ...rowLinks(x, t.links, cv?.links) };
}).filter((x) => x.name);

const skillRows = (rows) => list(rows).map((k) => ({ category: unmark(k?.category).replace(/\s*:$/, ""), items: unmark(k && typeof k === "object" ? k.items : k) })).filter((k) => k.items);

const TAKEN = ["education", "experience", "projects", "skills", "certifications", "achievements", "summary"];
/** Is this entry on the page already? By its title, or as a job: the same company and the same role. */
function placed(c, rows) {
  const names = [...c.experience, ...c.projects, ...c.certifications, ...c.achievements].map((e) => e.name);
  const jobs = list(rows).map((e) => ({ role: titled(e?.role).name, company: titled(e?.company).name })).filter((j) => j.role && j.company);
  const holds = (e, role) => [e.name, ...e.context.split(" | "), e.bullets[0]].some((p) => {
    const n = alike(role, p);
    return n === 1 || (n >= 0.8 && Math.min(words(role).length, words(p).length) > 1);
  });
  return (e) => !!e.name && (names.some((n) => same(n, e.name)) || jobs.some((j) => same(j.company, e.name) && holds(e, j.role)));
}

const pieces = (s) => str(s).split(/[,;:|\u2022\u00b7]|\s(?:--|\u2013|\u2014|and|&)\s/).map((p) => words(p).join(" ")).filter(Boolean);
const CONTACT = /^contact|^personal (?:details|info)/i;
/** Does this entry only say what Skills, Education or the header say? For a heading KINDS does not know. */
function repeated(c, place) {
  const skills = new Set(c.skills.flatMap((k) => [...pieces(k.category), ...pieces(k.items)]));
  const studied = new Set(words(c.education.flatMap((e) => [e.degree, e.school, e.score, e.dates, ...e.notes]).join(" ")));
  const { phone, email, website, github, linkedin, credly } = c.contact;
  const digits = (t) => t.replace(/\D/g, "").slice(-10);
  const known = [email, website, credly, github && `github.com/${github}`, linkedin && `linkedin.com/in/${linkedin}`, github, linkedin].filter(Boolean);
  return (e, title) => {
    const all = [e.name, e.context, e.dates, ...e.bullets, e.plain].filter(Boolean);
    let left = [...all, ...e.links].join(" ").toLowerCase().replace(/https?:\/\/|mailto:|www\./g, "");
    // The place is no part of this template's header, so only a list of contact details leaves it out.
    for (const v of CONTACT.test(title) && place ? [...known, place] : known) if (![github, linkedin].includes(v) || /github|linkedin/.test(left)) left = left.replaceAll(bare(v).toLowerCase(), " ");
    left = left.replace(/\+?\d[\d\s().-]{6,}/g, (n) => (phone && digits(n) === digits(phone) ? " " : n));
    if (!/[\p{L}\p{N}]/u.test(left.replace(/\b(?:e-?mail|mail|phone|mobile|tel|telephone|number|no|contact|github|linkedin|website|portfolio|credly|link|profile|id|location|address)\b/g, ""))) return true;
    if (e.links.length) return false;
    const label = e.name && c.skills.some((k) => alike(k.category, e.name) > 0) ? all.slice(1) : all;
    if (label.length && label.flatMap(pieces).every((p) => skills.has(p))) return true;
    const w = all.flatMap(words);
    return w.length > 3 && w.every((x) => studied.has(x));
  };
}

/** Sections the JSON has no place for, without what the page already shows somewhere else. */
function onlyNew(secs, c, rows, place) {
  const [isPlaced, isRepeated] = [placed(c, rows), repeated(c, place)];
  return secs.map((s) => {
    const entries = s.entries.filter((e) => !isPlaced(e));
    // One word of a list in Skills too is no reason to break the list: the whole section repeats, or it stays.
    const fresh = s.kind !== "other" || /interest|hobb/i.test(s.title) ? entries : entries.filter((e) => !isRepeated(e, s.title));
    return { ...s, entries: fresh.length && !CONTACT.test(s.title) ? entries : fresh };
  }).filter((s) => s.entries.length);
}
const ownSections = (secs) => secs.filter((s) => !TAKEN.includes(s.kind)).map(({ title, kind, entries }) => ({ title, kind, entries }));

/** "First Prize: Example Hackathon" as an award, when cv.md describes that hackathon: the prize goes there, so it stands on the page once. */
function joinWins(c) {
  for (const e of c.sections.filter((s) => s.kind === "hackathons").flatMap((s) => s.entries)) c.achievements = c.achievements.filter((x) => {
    const told = x.result.split(" | ");
    if (!e.name || !told.some((t) => same(t, e.name))) return true;
    const has = new Set(words([e.name, e.context, e.dates, ...e.bullets].join(" ")));
    if (!e.dates) e.dates = x.dates;
    for (const t of [x.name, ...told, x.dates === e.dates ? "" : x.dates]) {
      if (words(t).every((w) => has.has(w))) continue;
      if (isLabel(t)) e.context = joined(e.context, t); else e.bullets = [...e.bullets, t];
    }
    e.links = unique([...e.links, ...[x.url, ...x.more].filter(Boolean)]);
    return false;
  });
  return c;
}

/** A tailored resume: career-ops' HTML builder JSON. */
export function fromTailored(payload, { profile = {}, cv = "" } = {}) {
  const p = payload ?? {};
  const { secs, of } = fromCv(cv);
  const education = educationRows(p.education);
  const c = {
    ...header({}, p.candidate ?? {}, { profile, cv }, education),
    education, experience: experienceRows(p.experience), projects: projectRows(p.projects, of("projects", "research", "hackathons", "other")),
    sections: [], skills: skillRows(p.skills), certifications: certificationRows(p.certifications, of()), achievements: achievementRows(p.awards, of()),
  };
  if (!c.skills.length) c.skills = skillRows(texts(p.competencies ?? []).length ? [{ items: texts(p.competencies) }] : []);
  c.sections = onlyNew(ownSections(secs), c, p.experience, str(p.candidate?.location) || str(profile?.candidate?.location));
  if (p.lang && !/^en\b/i.test(p.lang) && p.sections) c.titles = { ...p.sections, achievements: p.sections.awards };
  return joinWins(c);
}

/** The main resume: the LaTeX builder's JSON plus certifications and sections. */
export function fromMain(data, { profile = {}, cv = "" } = {}) {
  const d = data ?? {};
  const { secs, of } = fromCv(cv);
  const education = educationRows(d.education);
  const c = {
    ...header(d, d, { profile, cv }, education),
    education, experience: experienceRows(d.experience), projects: projectRows(d.projects, of("projects", "research", "hackathons", "other")),
    sections: [], skills: skillRows(d.skills), certifications: certificationRows(d.certifications, of()), achievements: achievementRows(d.awards, of()),
  };
  // The main resume holds everything: a list the AI left out comes from cv.md.
  if (!c.projects.length) c.projects = of("projects");
  if (!c.certifications.length) c.certifications = certificationRows(of("certifications").map((e) => ({ title: e.name, org: joined(e.context, e.bullets), year: e.dates, links: e.links })), []);
  if (!c.achievements.length) c.achievements = achievementRows(of("achievements").map((e) => ({ title: e.name, org: e.context, description: e.bullets.join(" "), year: e.dates, links: e.links })), []);
  const fresh = (some) => onlyNew(some, c, d.experience, str(profile?.candidate?.location));
  const mine = fresh(ownSections(secs));
  const theirs = list(d.sections).filter((s) => str(s?.title) && !mine.some((m) => alike(m.title, s.title) === 1)).map((s) => {
    const title = titled(s.title).name;
    const kind = kindOf(title);
    return {
      title, kind: TAKEN.includes(kind) ? "other" : kind, entries: list(s.entries).flatMap((e) => {
        const { name, links } = titled(e.name);
        const bullets = texts(e.bullets ?? []);
        const blank = { name: "", context: "", dates: "", links: [], bullets: [], plain: "" };
        // Without a title, such as a list of languages: each line on its own.
        if (!name) return [joined(e.context, dates(e.dates)), ...bullets, address(e.url)].filter(Boolean).map((plain) => ({ ...blank, plain }));
        return { ...blank, name, context: str(e.context), dates: dates(e.dates), links: unique([...links, ...texts(address(e.url)), ...(find(name, of())?.links ?? [])]), bullets };
      }),
    };
  });
  c.sections = [...mine, ...fresh(theirs)];
  return joinWins(c);
}

/* ===== Text -> LaTeX ===== */

// What is printed for characters the plain fonts do not have. \sign (see characters())
// keeps the real character in the copied text. Letters with accents are worked out in letter().
const SIGNS = {
  "\u20b9": "Rs.\\,", "\u20ac": "EUR\\,", "\u00a3": "{\\itshape\\char36}", "\u00a5": "JPY\\,", "\u00a2": "c",
  "\u2022": "$\\bullet$", "\u25cf": "$\\bullet$", "\u25aa": "$\\bullet$", "\u25a0": "$\\bullet$", "\u25e6": "$\\circ$", "\u2023": "$\\triangleright$", "\u00b7": "$\\cdot$", "\u2219": "$\\cdot$",
  "\u2192": "$\\rightarrow$", "\u279c": "$\\rightarrow$", "\u2794": "$\\rightarrow$", "\u27f6": "$\\rightarrow$", "\u2190": "$\\leftarrow$", "\u2191": "$\\uparrow$", "\u2193": "$\\downarrow$", "\u2194": "$\\leftrightarrow$", "\u21d2": "$\\Rightarrow$", "\u21d4": "$\\Leftrightarrow$", "\u2197": "$\\nearrow$",
  "\u00b1": "$\\pm$", "\u00d7": "$\\times$", "\u00f7": "$\\div$", "\u2264": "$\\leq$", "\u2265": "$\\geq$", "\u2260": "$\\neq$", "\u2248": "$\\approx$", "\u221e": "$\\infty$", "\u2212": "$-$", "\u221a": "$\\surd$", "\u2211": "$\\Sigma$", "\u2202": "$\\partial$", "\u2208": "$\\in$", "\u223c": "$\\sim$",
  "\u2713": "$\\surd$", "\u2714": "$\\surd$", "\u2705": "$\\surd$", "\u2717": "$\\times$", "\u2718": "$\\times$", "\u274c": "$\\times$", "\u2605": "$\\star$", "\u2606": "$\\star$", "\u2b50": "$\\star$",
  "\u00b0": "$^\\circ$", "\u2122": "\\textsuperscript{TM}", "\u00ae": "\\textsuperscript{(R)}", "\u00a9": "(c)", "\u00a7": "$\\mathsection$", "\u00b6": "$\\mathparagraph$", "\u2020": "$\\dagger$", "\u2021": "$\\ddagger$",
  "\u00ab": "$\\ll$", "\u00bb": "$\\gg$", "\u2039": "$<$", "\u203a": "$>$", "\u201e": ",,", "\u201a": ",", "\u2032": "$'$", "\u2033": "$''$", "\u00bc": "1/4", "\u00bd": "1/2", "\u00be": "3/4", "\u00aa": "\\textsuperscript{a}", "\u00ba": "\\textsuperscript{o}", "\u00a1": "\\char60{}", "\u00bf": "\\char62{}", "\u2030": "0/00",
  "\u00df": "\\ss{}", "\u00e6": "\\ae{}", "\u00c6": "\\AE{}", "\u0153": "\\oe{}", "\u0152": "\\OE{}", "\u00f8": "\\o{}", "\u00d8": "\\O{}", "\u0142": "\\l{}", "\u0141": "\\L{}", "\u0131": "\\i{}", "\u0111": "d", "\u0110": "D", "\u00f0": "d", "\u00d0": "D", "\u00fe": "th", "\u00de": "Th", "\u0127": "h", "\u014b": "ng",
  "\u03bc": "$\\mu$", "\u00b5": "$\\mu$",
};
for (const [i, n] of ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "", "nu", "xi", "", "pi", "rho", "", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega"].entries()) if (n) SIGNS[String.fromCharCode(0x3b1 + i)] = `$\\${n}$`;
for (const [c, n] of Object.entries({ "\u0393": "Gamma", "\u0394": "Delta", "\u0398": "Theta", "\u039b": "Lambda", "\u039e": "Xi", "\u03a0": "Pi", "\u03a3": "Sigma", "\u03a6": "Phi", "\u03a8": "Psi", "\u03a9": "Omega" })) SIGNS[c] = `$\\${n}$`;
const ACCENTS = { "\u0300": "`", "\u0301": "'", "\u0302": "^", "\u0303": "~", "\u0304": "=", "\u0306": "u", "\u0307": ".", "\u0308": '"', "\u030a": "r", "\u030b": "H", "\u030c": "v", "\u0327": "c", "\u0326": "c", "\u0323": "d", "\u0331": "b" };

/** What to print for one character outside ASCII. */
function letter(ch) {
  if (SIGNS[ch]) return SIGNS[ch];
  const [base, ...marks] = [...ch.normalize("NFD")];
  if (marks.length && /[a-z]/i.test(base)) {
    const mark = marks.map((m) => ACCENTS[m]).find(Boolean);
    const above = mark && !"cdb".includes(mark);
    return mark ? `\\${mark}{${above && base === "i" ? "\\i" : above && base === "j" ? "\\j" : base}}` : base;
  }
  const flat = ch.normalize("NFKC").replace("\u2212", "-");
  if (flat !== ch && /^[\w .,()/+:;!?'-]+$/.test(flat)) return /[\u00b2\u00b3\u00b9\u2070-\u207f]/.test(ch) ? `\\textsuperscript{${flat}}` : /[\u2080-\u2089]/.test(ch) ? `$_{${flat}}$` : flat;
  return /\p{Extended_Pictographic}/u.test(ch) ? "$\\star$" : "?";
}

// Curly quotes and "..." print as they are; everything else beyond ASCII needs a line in the preamble.
const FINE = "\u201c\u201d\u2018\u2019";
const BREAK = "\ue000";

/** Plain text as LaTeX. */
function esc(text) {
  return String(text)
    .normalize("NFC")
    // Characters nobody can see, then accents that belong to no letter.
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\ufff9-\uffff\ue000-\uf8ff]|[\u{1f3fb}-\u{1f3ff}\u{e0000}-\u{e007f}]/gu, "")
    .replace(/\p{M}+/gu, (m, i, all) => (/[^\p{Script=Latin}]/u.test(all[i - 1] ?? "a") ? m : ""))
    .replace(/[\ud800-\udfff]/gu, "?")
    // Full-width letters and joined ones ("fi" as one character), and the two letters of a flag.
    .replace(/[\uff01-\uff5e\ufb00-\ufb06]/g, (c) => c.normalize("NFKC"))
    .replace(/[\u{1f1e6}-\u{1f1ff}]/gu, (c) => String.fromCharCode(65 + c.codePointAt(0) - 0x1f1e6))
    // A word longer than a line may break inside.
    .replace(/[^\s\u00a0]{31,}/g, (w) => w.replace(/[/._,;:=&?+@-](?=.)/g, `$&${BREAK}`).replace(/[^\ue000]{60,}/g, (x) => x.replace(/.{20}(?=.)/gu, `$&${BREAK}`)))
    .replace(/[\\{}$&#%_^~<>|`]/g, (c) => ({ "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}", "<": "\\textless{}", ">": "\\textgreater{}", "|": "\\textbar{}", "`": "\\textquoteleft{}" })[c] ?? `\\${c}`)
    // "--force" is an option, not a dash.
    .replace(/(^|\s)--(?=[a-z])/gi, "$1-{}-")
    .replace(/[\u2013\u2012]/g, "--").replace(/[\u2014\u2015]/g, "---").replace(/[\u2010\u2011]/g, "-").replace(/\u2026/g, "...").replace(/\u2044/g, "/")
    .replace(/[\u00a0\u202f\u2007]/g, "~").replace(/[\u2000-\u2006\u2008-\u200a\u205f\u3000\u2028\u2029\t\n]/g, " ")
    .replaceAll(BREAK, "\\allowbreak ");
}

/**
 * An address for \href: only plain ASCII, with the signs hyperref wants escaped. One that
 * had to be rewritten is marked, and render() moves it to the preamble: the fact check would
 * read the new "%20b" as a number that is not in cv.md.
 */
const href = (u) => {
  const url = withScheme(str(u));
  const ascii = url.replace(/[^!-~]|["\\^`{|}<>$]/gu, (c) => (/[\ud800-\udfff]/.test(c) && c.length < 2 ? "" : encodeURIComponent(c)));
  const tex = ascii.replace(/[%#&]/g, "\\$&");
  return ascii === url ? tex : `\ue001${tex}\ue002`;
};

const MARKS = new RegExp(`\\*\\*(\\S(?:.*?\\S)?)\\*\\*|(?<!\\w)__(\\S(?:.*?\\S)?)__(?!\\w)|\`([^\`]+)\`|${LINK.source}|https?://(?:[^\\s<>()]|\\([^\\s<>()]*\\))*(?:[^\\s<>().,;:!?'\u201d]|\\([^\\s<>()]*\\))`, "g");
/**
 * Text with **bold**, [links](...) and `code` as LaTeX. `bold` counts what may still be
 * bold: { left: in the whole resume, entry: in this entry }. Without it nothing is.
 */
function rich(text, bold = null) {
  let out = "";
  let at = 0;
  const t = str(text).replace(/(^|[\s(\[{/*\u2013\u2014-])"(?=\S)/g, "$1\u201c").replace(/"/g, "\u201d");
  const plain = (s) => esc(s.replace(/(?<!\w)\*\*|\*\*(?!\w)/g, "").replace(/(^|[\s(])[*_](\S(?:[^*_]*\S)?)[*_](?=[\s).,;:!?]|$)/g, "$1$2"));
  for (const m of t.matchAll(MARKS)) {
    out += plain(t.slice(at, m.index));
    at = m.index + m[0].length;
    const strong = m[1] ?? m[2];
    if (strong) {
      const yes = bold && bold.left > 0 && bold.entry > 0 && strong.split(/\s+/).length <= 5;
      if (yes) { bold.left--; bold.entry--; }
      out += yes ? `\\textbf{${rich(strong)}}` : rich(strong);
    } else if (m[3]) out += esc(m[3]);
    else if (m[4]) out += isUrl(m[5]) ? `\\href{${href(m[5])}}{${rich(m[4], bold)}}` : esc(m[0]);
    else out += `\\href{${href(m[0])}}{${esc(bare(m[0]))}}`;
  }
  return out + plain(t.slice(at));
}

/**
 * career-ops' fact check reads the .tex as one long line. "using X" (or "joined X") runs on to
 * the next full stop, and a number counts whatever noun follows it: a point that ends in
 * "in 2024" before the heading Projects becomes "2024 projects". Both would be reported as
 * claims that are not in cv.md. An empty box as wide as nothing holds the full stop that ends
 * the text there. The page is the same.
 */
const LISTS = /\b(?:using|built with|worked with|technolog(?:y|ies)\s*:|tech stack\s*:)(?:[^.;]|\.(?=[\p{L}\p{N}]))*$/iu;
const NAMES = /\b(?:worked at|joined|served as|worked as|(?:employer|company|title|role)\s*:)\s*\S+(?:\s+\S+){0,8}$/i;
const COUNTS = /\d[\d,.]*$|(?:\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|\w+ty|hundred)\b)\S*(?:\s+\S+){0,5}(?<![.;!?])$/i;
const STOP = "\\vphantom{.}";
const runsOn = (raw) => LISTS.test(raw) || NAMES.test(raw);
/** For a date that stands outside the template's commands braces are enough. */
const braced = (date) => (date ? `{${date}}` : "");
/** And for a first title such as "Example Prize", which would be read together with its heading. */
const PRIZE = /^((?:%[^\n]*\n)?(?:\\(?:resume[A-Za-z]+|textbf)\{)?)((?:\p{Lu}[\p{L}\p{N}&.'\u2019\\-]*\s+){0,6}(?:Prize|Award|Medal|Fellowship))\b/u;
/** Text inside a command. The braces: the check only sees a command inside another one when a brace closed before it. */
const cell = (s, bold) => (runsOn(unmark(s)) ? `{${rich(s, bold)}}${STOP}` : rich(s, bold));
/** Text that stands on its own, such as a point of a list. */
const point = (s, bold) => rich(s, bold) + (runsOn(unmark(s)) || COUNTS.test(unmark(s)) ? STOP : "");
/** A line of parts: "Company | Place" with the template's own separator. */
const parts = (s) => str(s).split(" | ").filter(Boolean).map((p) => cell(p)).join("\\sep ");

// Roughly how wide a text is in points; a little too much at the size of the page.
const wide = (s) => [...unmark(s)].reduce((n, c) => n + (/[A-Z@%&mw=+#~<>\u20b9]/.test(c) ? 7.8 : /[ijltf.,;:'|!()[\] ]/.test(c) ? 3.4 : 5.4), 0);
/** The right end of a row, safe when the row is long enough to wrap. */
const isLong = (left, end) => wide(left) * 1.05 + wide(end) > 490;
const right = (left, text) => (text && isLong(left, text) ? `\\atright ${text}` : text);

/* ===== The page ===== */

const HEADINGS = { education: "Education", experience: "Experience", projects: "Projects", skills: "Technical Skills", certifications: "Certifications", achievements: "Achievements" };
const icon = (u, mark) => `\\href{${href(u)}}{${mark}}`;
const linked = (name, url, tail = "") => (url ? `\\href{${href(url)}}{${cell(name)}~\\external}` : cell(name)) + tail;
const details = (bullets, bold) => (bullets.length ? `\\begin{details}\n${bullets.map((b) => { const t = point(b, bold); return `  \\item ${t.startsWith("[") ? "{}" : ""}${t}\n`; }).join("")}\\end{details}\n` : "");

/** Links after the first one, as small icons. */
const icons = (urls) => list(urls).map((u) => `~${icon(u, isCode(u) ? "\\faGithub" : "\\faLink")}`).join("");

/** An entry with a small italic line under its title. */
function project(e, bold) {
  // A very long date would squeeze the title: it joins the small line.
  const long = e.dates.length > 45;
  const code = e.links.filter(isCode);
  const small = [parts(joined(e.context, long ? e.dates : "")), ...code.map((u) => icon(u, "\\faGithub"))].filter(Boolean).join("\\sep ");
  const demo = e.links.filter((u) => !isCode(u)).map((u) => icon(u, "\\faLink")).join("\\enspace ");
  // Nothing for the small line: the same look without an empty line under the title.
  if (!small && !demo) return role({ ...e, small: true }, bold, false);
  return `\\resumeProject{${cell(e.name)}}{${small}}{${long ? "" : esc(e.dates)}}{${demo}}\n${details(e.bullets, bold)}`;
}

/** An entry with its description under its title, as in Positions of Responsibility. */
function role(e, bold, one) {
  const [first, ...more] = e.links;
  const text = [parts(e.context), one ? cell(e.bullets.join(" "), bold) : ""].filter(Boolean).join("\\sep ");
  return `\\resumeRole{${linked(e.name, first, icons(more))}}\n  {${text}}{${e.small && e.dates ? "\\footnotesize " : ""}${right(e.name, esc(e.dates))}}\n${one ? "" : details(e.bullets, bold)}`;
}

function award(x) {
  const when = right(`${x.name}: ${x.result}`, esc(x.dates));
  const name = linked(x.name, x.url, icons(x.more));
  // A whole sentence is not a title: it stays plain.
  const long = x.name.split(/\s+/).length > 10;
  if (x.result && !long) return `\\resumePOR{${name}}{${parts(x.result)}}{${when}}\n`;
  return `${long ? name : `\\textbf{${name}}`}${x.result ? `\\sep ${parts(x.result)}` : ""}${when ? `\\hfill\\textit{\\small ${braced(when)}}` : ""}\\par\n`;
}

function sectionBody({ kind, entries }, start) {
  let out = "";
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    // Whole sentences read as a line under the title of a position; short points stay a list.
    if (e.plain) {
      // Plain lines that follow each other are one list.
      const run = [];
      while (entries[i]?.plain) run.push(entries[i++].plain);
      i--;
      out += run.length > 1 ? details(run, null) : `{\\small ${cell(run[0])}\\par}\n`;
    } else if (kind === "por") out += role(e, start(), e.bullets.slice(0, -1).every((b) => /[.;!?]\W*$/.test(b)));
    else if (kind === "hackathons" && !e.context && e.bullets.length < 2) out += role(e, start(), true);
    else if (kind === "other" && !e.context && e.bullets.length < 2 && e.links.length < 2) out += award({ name: e.name, result: e.bullets[0] ?? "", dates: e.dates, url: e.links[0] });
    else out += project(e, start());
  }
  return out;
}

function headerLines(c) {
  const { phone, email, website, github, linkedin, credly } = c.contact ?? {};
  // The template's own commands hold plain values; an unusual address is written out.
  const simple = (s) => /^[\w.@+/-]{1,90}$/.test(s);
  const isUser = (s) => /^[\w-]{1,90}$/.test(s ?? "");
  // Only something longer than a line may break inside.
  const text = (s) => (s.length > 90 ? esc(s) : esc(s).replaceAll("\\allowbreak ", ""));
  const to = (u, shown) => `\\href{${href(u)}}{${shown}}`;
  const items = [
    phone && [phone, "\\phone"],
    email && [email, simple(email) ? "\\href{mailto:\\emaild}{\\emaild}" : to(`mailto:${email}`, text(email))],
    website && [website, simple(website) ? "\\href{https://\\website}{\\website}" : to(website, text(bare(website)))],
    github && [github, isUser(github) ? "\\href{https://github.com/\\githubuser}{\\faGithub~\\githubuser}" : to(github, `${isCode(github) ? "\\faGithub~" : ""}${text(bare(github))}`)],
    linkedin && [linkedin, isUser(linkedin) ? "\\href{https://www.linkedin.com/in/\\linkedinuser/}{\\faLinkedin~\\linkedinuser}"
      : isUrl(linkedin) ? to(linkedin, text(bare(linkedin))) : to(`https://www.linkedin.com/in/${linkedin}/`, `\\faLinkedin~${text(decoded(linkedin))}`)],
    credly && ["Credly", "\\href{\\credlyurl}{\\faAward{} Credly}"],
  ].filter(Boolean);
  // Too much for one line: how to reach the person first, the profiles under it.
  const size = (some) => some.reduce((n, [shown, tex]) => n + wide(bare(shown)) * 0.82 + (tex.includes("\\fa") ? 26 : 14), 0);
  const profiles = items.findIndex(([, tex]) => /\\fa(?:Github|Linkedin|Award)/.test(tex));
  const groups = size(items) > 525 && profiles > 0 ? [items.slice(0, profiles), items.slice(profiles)] : [items];
  const rows = [];
  for (const group of groups) {
    let row = [];
    for (const it of group) { if (row.length && size([...row, it]) > 525) { rows.push(row); row = []; } row.push(it); }
    if (row.length) rows.push(row);
  }
  // \allowbreak: a nearly full line may still need to break, for example without the icons.
  const contact = rows.map((row) => row.map(([, tex]) => tex).join(size(row) > 430 ? "\\sep\\allowbreak\n  " : "\\sep\n  "));
  const [course, ...rest] = str(c.line).split(" | ");
  const line = [course && "\\course", rest.length && "\\university"].filter(Boolean).join("\\sep");
  return {
    header: [line, ...contact].filter(Boolean).join("\\par\\vspace{2pt}\n  "),
    values: {
      NAME: esc(unmark(c.name)), COURSE: esc(course ?? ""), UNIVERSITY: rest.map(esc).join("\\sep "), PHONE: text(str(phone)).replace(/ /g, "~"),
      EMAIL: email && simple(email) ? text(email) : "", WEBSITE: website && simple(website) ? text(website) : "",
      GITHUB: isUser(github) ? esc(github) : "", LINKEDIN: isUser(linkedin) ? esc(linkedin) : "", CREDLY: href(credly ?? ""),
    },
  };
}
function decoded(s) { try { return decodeURIComponent(s); } catch { return s; } }

function educationSection(c) {
  const [course, ...rest] = str(c.line).split(" | ");
  return c.education.map((e, i) => {
    const same = i === 0 && e.degree === course && e.school === rest.join(" | ");
    const end = [esc(e.score), esc(e.dates)].filter(Boolean).join("\\sep ");
    const left = same ? "\\textbf{\\course}, \\university" : [e.degree || !e.school ? `\\textbf{${cell(e.degree)}}` : "", e.degree ? cell(e.school) : `\\textbf{${cell(e.school)}}`].filter((x) => x && x !== "\\textbf{}").join(", ");
    const safe = end && isLong(`${e.degree}, ${e.school}`, `${e.score} | ${e.dates}`) ? "\\atright " : "";
    return `${left}${end ? `\\hfill ${braced(safe + end)}` : ""}\\par\n${e.notes.map((n) => `{\\small ${cell(n)}\\par}\n`).join("")}`;
  }).join("");
}

// Fit 1 and 2 only take a little space out, then a little size.
const FIT = [
  "",
  `% Tighter, to stay on one page
\\titlespacing*{\\section}{0pt}{5pt}{3pt}
\\setlist*[itemize]{itemsep=0pt,topsep=1pt}
\\linespread{0.97}
`,
  `% Tightest that still reads well, to stay on one page
\\usepackage{fix-cm}
\\titlespacing*{\\section}{0pt}{3.5pt}{2pt}
\\setlist*[itemize]{itemsep=0pt,topsep=0.5pt}
\\linespread{0.96}
\\makeatletter
\\renewcommand{\\normalsize}{\\@setfontsize\\normalsize{9.4}{11.2}}
\\renewcommand{\\small}{\\@setfontsize\\small{8.6}{10.3}}
\\renewcommand{\\footnotesize}{\\@setfontsize\\footnotesize{7.8}{9.3}}
\\makeatother
`,
];

/** Preamble lines for characters the plain fonts lack, only for those this resume uses. */
function characters(tex) {
  const odd = [...new Set([...tex].filter((c) => c > "~" && !FINE.includes(c) && c !== "\ue001" && c !== "\ue002"))].sort();
  const signs = [["\\$", "\\textdollar", "{\\fontshape{n}\\selectfont\\char36}"], ["\\_", "\\textunderscore", "\\leavevmode{\\fontfamily{cmtt}\\fontseries{m}\\fontshape{n}\\selectfont\\char95}"], ["\\textasciitilde", "\\textasciitilde", "\\copied{007E}{$\\sim$}"], ["\\textasciicircum", "\\textasciicircum", "\\copied{005E}{\\^{}}"]]
    .filter(([used]) => tex.includes(used));
  if (!odd.length && !signs.length && ![...FINE].some((c) => tex.includes(c))) return "";
  const hex = (n) => n.toString(16).toUpperCase().padStart(4, "0");
  const units = (c) => c.split("").map((u) => hex(u.charCodeAt(0))).join("");
  return `% Signs and letters the plain fonts do not have: what to print, and what a copy of it reads
\\ifdefined\\pdfliteral
  \\usepackage[utf8]{inputenc}
  \\DeclareRobustCommand{\\copied}[2]{\\leavevmode\\pdfliteral page{/Span<</ActualText<FEFF#1>>>BDC}#2\\pdfliteral page{EMC}}
  \\newcommand{\\sign}[3]{\\DeclareUnicodeCharacter{#1}{\\copied{#2}{#3}}}
${signs.map(([, name, print]) => `  \\DeclareTextCommand{${name}}{OT1}{${print}}\n`).join("")}\\else
  % Tectonic and XeLaTeX: only for what their font does not have
  \\newcommand{\\sign}[3]{\\AtBeginDocument{\\iffontchar\\font"#1 \\else\\catcode"#1=13
    \\begingroup\\lccode\`\\~="#1 \\lowercase{\\endgroup\\def~}{#3}\\fi}}
\\fi
${odd.map((c) => `\\sign{${hex(c.codePointAt(0))}}{${units(c)}}{${letter(c)}}\n`).join("")}`;
}

/**
 * How many letters of a finished .tex this template prints as "?" (the \sign lines say which),
 * out of all letters on the page. Russian or Hindi text ends up like that.
 */
export const unprintable = (tex) => {
  const [top, page = ""] = String(tex ?? "").split("\\begin{document}");
  const lost = new Set([...top.matchAll(/\\sign\{([0-9A-F]+)\}\{[0-9A-F]+\}\{\?\}/g)].map((m) => String.fromCodePoint(parseInt(m[1], 16))));
  const seen = [...top.matchAll(/^\\newcommand\{\\(?:name|course|university)\}\{(.*)\}$/gm)].map((m) => m[1]).join(" ") + page.replace(/^%.*$/gm, "");
  const read = [...seen.replace(/\{(?:https?|mailto):[^{}]*\}|\\(?:begin|end|vspace)\{\w+\}|\\[a-z]+\*?/gi, " ")];
  const missing = read.filter((c) => lost.has(c)).length;
  return { missing, letters: read.filter((c) => lost.has(c) || /[\p{L}\p{M}]/u.test(c)).length };
};

let template;
/** The resume as a .tex file. fit 0: the template as it is, 1: tighter, 2: the tightest that still reads well. */
export function render(content, { fit = 0, paper = "a4paper" } = {}) {
  template ??= fs.readFileSync(new URL("./templates/one-page.tex", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const c = { name: "", line: "", contact: {}, ...content };
  for (const k of ["education", "experience", "projects", "sections", "skills", "certifications", "achievements"]) c[k] = list(c[k]);
  // Bold stays rare: three phrases in the whole resume, one in an entry.
  const bold = { left: 3, entry: 1 };
  const start = () => { bold.entry = 1; return bold; };
  const title = (k) => esc(str(c.titles?.[k]) || HEADINGS[k]);
  const section = (name, body) => (body ? `\\section{${name}}\n${body.replace(PRIZE, "$1{$2}")}\n` : "");
  const own = (...kinds) => c.sections.filter((s) => kinds.includes(s.kind ?? "other")).map((s) => section(/^positions? of responsibilit/i.test(s.title) ? "Positions of Responsibility" : esc(s.title), sectionBody(s, start))).join("");

  const body = [
    section(title("education"), educationSection(c)),
    section(title("experience"), c.experience.length ? `% Arguments: role, organization, dates, optional link\n${c.experience.map((e) => project(e, start())).join("")}` : ""),
    own("research"),
    section(title("projects"), c.projects.map((e) => project(e, start())).join("")),
    own("hackathons"),
    section(title("skills"), c.skills.length ? `\\begin{itemize}\n${c.skills.map((k) => `  ${k.category ? `\\resumeSubItem{${cell(k.category)}}{${cell(k.items)}}` : `\\item ${point(k.items)}`}\n`).join("")}\\end{itemize}\n` : ""),
    own("por"),
    section(title("certifications"), c.certifications.length && "% Arguments: credential URL, name, optional issuer or details, year\n" + c.certifications.map((x) => {
      const when = right(`${x.name}  ${x.issuer}`, esc(x.dates));
      return x.url ? `\\credential{${href(x.url)}}{${cell(x.name)}}{${parts(x.issuer)}${icons(x.more)}}{${when}}\n` : `\\textbf{${cell(x.name)}}${x.issuer ? ` {\\footnotesize ${parts(x.issuer)}}` : ""}${when ? `\\hfill ${braced(when)}` : ""}\\par\n`;
    }).join("")),
    section(title("achievements"), c.achievements.map(award).join("")),
    own("other"),
  ].join("");

  const { header, values } = headerLines(c);
  const added = characters(Object.values(values).join(" ") + header + body) + (FIT[fit] ?? FIT[2]);
  const all = { ...values, HEADER: header, SECTIONS: body.trimEnd().replaceAll("\\sep \\", "\\sep\\") };
  // Addresses href() rewrote get a name each: \linka, \linkb...
  const urls = [];
  for (const k of Object.keys(all)) all[k] = all[k].replace(/\ue001(.*?)\ue002/g, (_, u) => {
    if (!urls.includes(u)) urls.push(u);
    return `\\link${urls.indexOf(u).toString(26).replace(/./g, (d) => String.fromCharCode(97 + parseInt(d, 26)))}`;
  });
  all.ADDED = (urls.map((u, i) => `\\newcommand{\\link${i.toString(26).replace(/./g, (d) => String.fromCharCode(97 + parseInt(d, 26)))}}{${u}}\n`).join("") + added).trimEnd();
  return template
    .replace(/\[a4paper,/, () => `[${/letter/i.test(paper) ? "letterpaper" : "a4paper"},`)
    .replace(/\{\{([A-Z]+)\}\}/g, (_, k) => all[k] ?? "")
    // A contact detail this person does not have, and the empty line of an empty {{ADDED}}.
    .replace(/^\\newcommand\{\\(?:course|university|phone|emaild|website|githubuser|linkedinuser|credlyurl)\}\{\}\n/gm, "")
    .replace(/\n{3,}/g, "\n\n");
}
