// Interview guides made easy to study, and what is ready for an interview. No AI and no
// writing: a guide is read as it is on disk, and readiness comes from files that exist.
//   kit-ready { op: "guide", file }     its sections, main points and likely questions
//   kit-ready { op: "look", jobs, n }   what is done for a job (n, or the next interview)
import fs from "node:fs";
import { inData, slug } from "./interview.mjs";

/* ===== Reading a guide ===== */
// An AI writes the guides, so nothing here counts on one shape. What isn't recognised
// stays in its section as it is: the sections put together are always the whole guide.

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
/** Marks lines inside code blocks: a "# comment" there is not a heading. */
function fenced(lines) {
  let open = null;
  return lines.map((l) => {
    const f = FENCE.exec(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").trimStart())?.[1];
    if (open) { if (f && f[0] === open[0] && f.length >= open.length && /^[`~\s]+$/.test(l.trim())) open = null; return true; }
    if (f) { open = f; return true; }
    return false;
  });
}

/** Markdown as plain words. */
const plain = (s) => String(s ?? "")
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1").replace(/<(https?:[^>]+)>/g, "$1")
  .replace(/\*\*|__|~~|`/g, "").replace(/(^|[\s("“])[*_](\S(?:[^*_]*\S)?)[*_](?=$|[\s).,;:?!"”])/g, "$1$2")
  .replace(/\s+/g, " ").trim();
const words = (s) => plain(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

// Questions the person asks the interviewer. They are never practised as the interviewer's.
const ASK_THEM = /\bquestions? (?:for you )?to ask\b|\bto ask (?:back|them|the|your)\b|\basks? (?:them|back|the interviewers?|your interviewers?)\b|\breverse questions?\b|\byour questions? (?:for|to)\b|\bsharp questions?\b|\bclosing questions?\b|\bquestions? (?:you (?:can|could|should|might|may|want to) ask|for (?:the|your) (?:interviewers?|recruiter|team|manager|panel|company)|for them)\b/i;
const KINDS = [
  ["ask", ASK_THEM],
  ["sources", /^(?:all )?(?:sources?|references?|links|citations?)\b/i],
  ["summary", /\btl;?\s?dr\b|\b(?:summary|cheat ?sheet|at a glance|in short|takeaways?)\b|\b(?:key|main|important) (?:points|things)\b|\bmost important\b|\bnight before\b|\bif you (?:only|just)\b/i],
  ["plan", /\bprep(?:aration)? plan\b|\bschedule\b|\bstudy plan\b/i],
  ["audience", /\baudience map\b/i],
  ["questions", /\bquestions?\b|^audience\b|\bq ?(?:&|and) ?a\b|\bwhat (?:they|you)(?:'ll| will| may| might)?(?: likely)? (?:be asked|ask)\b/i],
  ["stories", /\bstor(?:y|ies)\b/i],
  ["checklist", /\bchecklist\b|\btechnical prep\b|\bbrush up\b|\btopics?\b|\bwhat to (?:revise|review|study|learn)\b/i],
  ["signals", /\bsignals?\b|\bwhat to (?:say|avoid)\b|\bthings to (?:say|do|avoid)\b|\bdo'?s and don'?ts\b|^to (?:the|a) /i],
  ["rounds", /\brounds?\b|\bstages?\b/i],
  ["overview", /\bprocess\b|\boverview\b|\binterview format\b/i],
];
const kindOf = (title) => KINDS.find(([, re]) => re.test(title))?.[0] ?? null;

// The kinds of interview the practice tab knows.
const ROUNDS = [
  ["system-design", /\bsystem.?design\b|\bdesign round\b|\bcase study\b/i],
  ["technical", /\btech(?:nical)?\b|\bcoding\b|\bpeer\b|\bprogramming\b|\bdsa\b|\bdata structures?\b|\bsql\b|\brole[- ]specific\b/i],
  ["hiring-manager", /\bmanager\b|\bleadership\b/i],
  ["behavioral", /\bbehaviou?ral\b|\bpanel\b|\bculture\b|\bcompetenc/i],
  ["screen", /\brecruiter\b|\bhr\b|\bscreen(?:ing)?\b|\btalent\b/i],
];
const roundOf = (s) => ROUNDS.find(([, re]) => re.test(s))?.[0] ?? null;

/** Every heading: its line, level and words. */
function headings(lines, code) {
  const all = lines.flatMap((l, i) => { const m = !code[i] && HEADING.exec(l); return m && plain(m[2]) ? [{ at: i, level: m[1].length, title: plain(m[2]) }] : []; });
  if (all.length > 1) return all;
  // Some guides have bold lines where headings should be.
  const bold = lines.flatMap((l, i) => {
    const m = !code[i] && !(lines[i - 1] ?? "").trim() && /^(?:\*\*|__)([^*_]+)(?:\*\*|__):?\s*$/.exec(l.trim());
    return m && !/[?？؟"”]\s*$/.test(m[1]) ? [{ at: i, level: 2, title: plain(m[1]).replace(/:$/, "") }] : [];
  });
  return bold.length > 1 ? [...all, ...bold].sort((a, b) => a.at - b.at) : all;
}

/** Cut a guide into its sections. `head`, `before` and each section's `head` and `body` are its own lines. */
export function split(text) {
  let lines = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  // A guide that came back inside one code block is still a guide.
  const first = lines.findIndex((l) => l.trim()), last = lines.findLastIndex((l) => l.trim());
  if (first >= 0 && last > first && /^```(?:markdown|md)\s*$/i.test(lines[first]) && /^```\s*$/.test(lines[last])) lines = lines.slice(first + 1, last);
  const code = fenced(lines);
  const heads = headings(lines, code);
  const start = lines.findIndex((l) => l.trim());
  const ones = heads.filter((h) => h.level === 1).length;
  const top = heads[0]?.at === start && heads[0].level === 1 && (ones === 1 || !kindOf(heads[0].title)) ? heads[0] : null;
  const rest = top ? heads.slice(1) : heads;
  const count = (l) => rest.filter((h) => h.level === l).length;
  const levels = [...new Set(rest.map((h) => h.level))].sort();
  const cut = levels.find((l) => count(l) > 1) ?? levels.at(-1) ?? 0;
  const cuts = rest.filter((h) => h.level <= cut);
  const body = (from, to) => lines.slice(from, to).join("\n");
  const sections = cuts.map((h, i) => {
    const md = body(h.at + 1, cuts[i + 1]?.at ?? lines.length);
    const title = h.title.replace(/^step\s+[\d.]+\s*[—–:.-]\s*/i, "") || h.title;
    const hint = md.split("\n").map((l) => plain(l.replace(/^\s*(?:#{1,6}\s+|[-*+>]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, ""))).find((l) => l && !/^[|`~\-=]/.test(l)) ?? "";
    return { id: i, title, level: h.level, kind: kindOf(title), hint: hint.length > 110 ? `${hint.slice(0, 107).replace(/\s+\S*$/, "")}…` : hint, head: lines[h.at], body: md };
  });
  // Links like [text][1] need their "[1]: https://…" lines, which may be in another section.
  const refs = lines.filter((l, i) => !code[i] && /^ {0,3}\[[^\]]+\]:\s*<?\S+>?(?:\s+["'(].*)?\s*$/.test(l)).join("\n");
  return { title: top?.title ?? null, head: top ? lines[top.at] : null, before: body(top ? top.at + 1 : 0, cuts[0]?.at ?? lines.length), sections, refs, lines, code, heads, cuts };
}

/* ----- Questions ----- */
const IMPERATIVE = /^(?:tell (?:me|us)|walk (?:me|us)|talk (?:me|us)|take (?:me|us) through|describe|explain|introduce yourself|give (?:me|us|an example)|share (?:an example|a time)|design|implement|compare|estimate|solve|sell (?:me|us)|write (?:a|an|the|code|sql)\b)/i;
const WHY = /^why (?:this|us\b|our\b|do you|did you|are you|should we)(?! matters| is asked)/i;
const SITES = /glassdoor|\bblind\b|teamblind|leetcode|reddit|ambitionbox|geeksforgeeks|\bgfg\b|interviewbit|indeed|quora|linkedin|levels\.fyi/i;
const endsAsking = (s) => /[?？؟]["”»*_)\s]*$/.test(s);

/** Take the "where it comes from" notes off a line: [inferred from JD], [source: …], (Glassdoor, 2026). */
function sourced(s) {
  let from = null;
  const note = (label, t) => {
    if (/\binferred\b|\bfrom (?:the )?(?:jd|job (?:ad|post|description))\b|^jd$/i.test(label)) from ??= { kind: "guess" };
    else {
      const url = /https?:\/\/[^\s)\]>]+/.exec(t)?.[0];
      const name = plain(label).replace(/^sources?\s*:?\s*/i, "").replace(/\(?https?:\/\/\S+\)?/g, "").replace(/\s*\(\s*\)|[\s,;:—–-]+$/g, "").trim();
      from ??= { kind: "reported", name: name.slice(0, 80) || "a link in the guide", ...(url ? { url } : {}) };
    }
    return " ";
  };
  const text = String(s)
    .replace(/\[\s*(inferred[^\]]*|jd|from (?:the )?(?:jd|job)[^\]]*)\](?!\()/gi, (t, l) => note(l, t))
    .replace(/\[\s*(sources?\s*:(?:\[[^\]]*\](?:\([^)]*\))?|[^[\]])*)\](?!\()/gi, (t, l) => note(l, t))
    .replace(/\(\s*((?:sources?|via|reported|asked)\b(?:\[[^\]]*\]\([^)]*\)|\([^)]*\)|[^()])*)\)/gi, (t, l) => note(l, t))
    .replace(/[([]*\[([^\]]+)\]\((https?:[^)]+)\)[)\]]*\s*$/, (t, l) => (SITES.test(t) || /^(?:source|link|\d+)$/i.test(l.trim()) ? note(l, t) : t))
    .replace(/(?:[—–|-]\s*|\(|\[)([^()[\]—–|?]{2,60})[)\]]?\s*$/, (t, l) => (SITES.test(l) ? note(l, t) : t))
    .replace(/\s*\[\^?\d+\](?!\()\s*$/, " ");
  return { text: text.replace(/[\s—–:|-]+$/, "").trim(), from };
}

const tidy = (s) => plain(s).replace(/^["“”«']+|["“”»]+$/g, "").replace(/^(?:q(?:uestion)?\s*\d*\s*[:.)]|\d+[.)])\s*/i, "").replace(/^["“”«]+|["“”»]+$/g, "").trim();
const isQ = (q) => q.length >= 8 && q.length <= 320 && /\s|[^\x00-\x7F]/.test(q);

/** What a line asks: { q, rest, from, label } or null. `loose`: in a list of questions, "Explain X" counts too. */
export function asked(raw, loose) {
  let t = raw.replace(/^\[[ xX]\]\s+/, "").trim();
  const tag = /^(?:\*\*|__)?\s*q(?:uestion)?\s*\d*\s*[:.)](?:\*\*|__)?\s*/i.exec(t);
  if (tag) {
    // "**Q1: Why us?** Because…" keeps its bold, "**Q1:** Why us?" loses it.
    const bold = /^(?:\*\*|__)/.test(t) && !/(?:\*\*|__)\s*$/.test(tag[0]);
    t = (bold ? "**" : "") + t.slice(tag[0].length); loose = true;
  }
  if (/^(?:\*\*|__)?\s*(?:a|answer|headline|effect|rationale|operations)\s*[:.](?:\*\*|__)?\s/i.test(t)) return null;
  const mark = /^(\*\*|__)(.+?)\1\s*(.*)$/s.exec(t) ?? /^(["“«])(.+?)["”»]\s*(.*)$/s.exec(t);
  if (mark && !(mark[1] === "**" && /^\s*:/.test(mark[3]) && !endsAsking(mark[2])) && !/:\s*$/.test(mark[2])) {
    const own = sourced(mark[2]);
    const q = tidy(own.text);
    if (isQ(q) && (endsAsking(q) || IMPERATIVE.test(q) || (loose && WHY.test(q)))) {
      const after = sourced(mark[3]);
      const rest = (after.from ? after.text : mark[3]).replace(/^[\s—–:|.→-]+/, "");
      return { q, rest, from: own.from ?? after.from, sure: true };
    }
    if (mark[1] === "**" || mark[1] === "__") return null;
  }
  const { text, from } = sourced(t);
  if (endsAsking(text)) { const q = tidy(text); return isQ(q) ? { q, rest: "", from, sure: !!tag } : null; }
  // "How does X work? — a strong answer…"
  const head = /^(.{6,320}?[?？؟])["”*_]*\s*(?:[—–:|→(-]+\s*)(.*)$/s.exec(text);
  if (head) { const q = tidy(head[1]); return isQ(q) ? { q, rest: head[2].trim(), from, sure: !!tag } : null; }
  if (loose && IMPERATIVE.test(tidy(text))) {
    const [q, ...more] = text.split(/\s+[—–|→]\s+|\s+-\s+/);
    return isQ(tidy(q)) ? { q: tidy(q), rest: more.join(" "), from, sure: !!tag } : null;
  }
  return null;
}

/** The guide as a tree: headings hold paragraphs, lists and tables, list items hold what is under them. */
function tree({ lines, code, heads }) {
  const at = new Map(heads.map((h) => [h.at, h]));
  const root = { type: "root", level: 0, text: "", kids: [], from: 0, to: 0 };
  let open = [root], items = [], para = null, last = null, gap = true;
  const add = (parent, node, i) => { node.kids = []; node.from = node.to = i; node.up = parent; parent.kids.push(node); last = node; return node; };
  const touch = (node, i) => { for (let n = node; n; n = n.up) n.to = Math.max(n.to, i); };
  const home = () => open[open.length - 1];
  let table = null;
  lines.forEach((l, i) => {
    if (code[i]) { if (last) touch(last, i); return; }
    if (!l.trim()) { gap = true; table = null; return; }
    const h = at.get(i);
    if (h) {
      while (home().level >= h.level) open.pop();
      open.push(add(home(), { type: "heading", level: h.level, text: h.title }, i));
      items = []; para = null; gap = true; table = null;
      return touch(home(), i);
    }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const cells = l.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
      if (!table) table = { head: cells, parent: items.at(-1)?.node ?? home(), n: 0 };
      else if (cells.every((c) => /^:?-+:?$/.test(c))) table.ruled = true;
      else add(table.parent, { type: "row", text: l, cells, head: table.ruled ? table.head : null }, i);
      gap = true;
      return touch(table.parent, i);
    }
    table = null;
    const indent = /^\s*/.exec(l)[0].replace(/\t/g, "    ").length;
    const item = /^\s*(?:[-*+]|\d{1,3}[.)])\s+(.*)$/.exec(l);
    if (item) {
      while (items.length && items.at(-1).indent >= indent) items.pop();
      const node = add(items.at(-1)?.node ?? para ?? home(), { type: "item", text: item[1] }, i);
      items.push({ indent, node });
      gap = false;
      return touch(node, i);
    }
    const s = l.trim(), quote = s.startsWith(">");
    const fresh = /^(?:\*\*|__|["“«]|q(?:uestion)?\s*\d*\s*[:.)]|(?:a|answer)\s*[:.]\s)/i.test(s);
    // A wrapped line goes on with the one above it, unless that one already asked something.
    if (!gap && last && last.type !== "row" && !fresh && !quote && !endsAsking(sourced(last.text).text)) { last.text += ` ${s}`; return touch(last, i); }
    while (items.length && gap && items.at(-1).indent >= indent) items.pop();
    const holder = items.at(-1)?.node;
    if (holder && (indent > 0 || !gap)) { gap = false; return touch(add(holder, { type: quote ? "quote" : "para", text: s.replace(/^>\s?/, "") }, i), i); }
    items = [];
    // Plain words after a question are its answer.
    const under = para && !(fresh && !/^(?:\*\*)?(?:a|answer)\b/i.test(s)) && !endsAsking(s) && asked(para.text, true) ? para : null;
    const node = add(under ?? home(), { type: quote ? "quote" : "para", text: s.replace(/^>\s?/, "") }, i);
    if (!under) para = node;
    gap = false;
    touch(node, i);
  });
  return root;
}

const STORY = /\b(?:a|the|any) time\b|\btime (?:when|you)\b|\bexample of\b|\bdescribe a (?:situation|time|challeng|conflict|project)|\bconflict\b|\bdisagree|\bmost proud\b|\bfail(?:ed|ure)\b|\bmistake\b|\bwalk me through a (?:project|time)\b|\btell me about a\b/i;
const labelOf = (t) => { const m = /^(?:\*\*|__)(.+?)(?:\*\*|__)\s*(:?)\s*(.*)$/s.exec(t); if (m && (m[2] || /:\s*$/.test(m[1]) || /^[—–-]/.test(m[3]) || !m[3])) return [plain(m[1]).replace(/:$/, ""), m[3].replace(/^[—–:-]+\s*/, "")]; const p = /^([^:?]{3,60}):\s*(.*)$/s.exec(t); return p ? [plain(p[1]), p[2]] : null; };

function questions(doc) {
  const { lines } = doc;
  const list = [], ask = [], seen = new Set();
  const put = (to, q) => { const k = words(q.q); if (!k || seen.has(k) || to.length >= 80) return; seen.add(k); to.push(q); };
  /** The guide's own words under a question, without the list's indent. */
  const under = (node, rest) => {
    const own = lines.slice(node.from + 1, node.to + 1);
    const pad = Math.min(...own.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length), 99);
    return [rest, own.map((l) => l.slice(pad)).join("\n")].filter((s) => s?.trim()).join("\n\n").trim();
  };
  const strict = (n) => (n.type === "item" || n.type === "para") && !!asked(n.text, false) && endsAsking(asked(n.text, false).q);

  const row = (n, ctx) => {
    const col = (re) => (n.head ?? []).findIndex((h) => re.test(plain(h)));
    const theirs = ctx.ask || ASK_THEM.test((n.head ?? []).map(plain).join(" "));
    const qAt = col(/\bquestion|\bprompt\b|\basks?\b/i);
    const cells = qAt >= 0 ? [n.cells[qAt] ?? ""] : n.cells;
    for (const c of cells) {
      const hit = asked(c, qAt >= 0);
      if (!hit) continue;
      const src = col(/\bsource|\bwhere\b/i);
      const from = hit.from ?? (src >= 0 && n.cells[src] ? sourced(`[source: ${n.cells[src]}]`).from : null);
      const others = n.cells.map((v, i) => [n.head?.[i], v, i]).filter(([h, v, i]) => v && v !== c && i !== src && !/^#?\d*$/.test(plain(v)) && h).map(([h, v]) => `**${plain(h)}:** ${v}`);
      const who = col(/\baudience|\bround\b/i);
      put(theirs ? ask : list, make(hit, { ...ctx, round: (who >= 0 && roundOf(n.cells[who] ?? "")) || ctx.round }, others.join("\n\n"), from));
    }
  };
  const make = (hit, ctx, answer, from = hit.from) => ({ q: hit.q, round: ctx.round ?? null, from: from ?? null, story: STORY.test(hit.q), answer, section: ctx.section });

  const visit = (n, ctx) => {
    if (n.type === "row") { if (!ctx.skip) row(n, ctx); return; }
    let c = ctx;
    if (n.type === "heading") {
      const kind = kindOf(n.text), cut = doc.cuts.findIndex((h) => h.at === n.from);
      c = { ...ctx, section: cut >= 0 ? cut : ctx.section };
      const hit = cut < 0 && !ctx.ask && !ctx.skip ? asked(n.text, ctx.loose) : null;
      if (hit && n.kids.filter(strict).length < 2 && !ASK_THEM.test(n.text)) return put(list, make(hit, { ...c, round: ctx.round }, under(n, hit.rest)));
      const round = roundOf(n.text) ?? ctx.round;
      if (kind === "ask") c = { ...c, ask: true, skip: false, loose: true };
      else if (kind === "questions") c = { ...c, ask: false, skip: false, loose: true, round };
      else if (kind === "rounds") c = { ...c, ask: false, skip: false, loose: false, round };
      else if (["overview", "sources", "plan", "audience", "summary", "checklist"].includes(kind)) c = { ...c, skip: true };
      else c = { ...c, round };
    } else if (n.type !== "root") {
      const label = labelOf(n.text);
      const hit = !ctx.skip && (n.type !== "quote" || ctx.loose) && !(label && (ASK_THEM.test(label[0]) || /^(?:how to prepare|what they evaluate)/i.test(label[0]))) ? asked(n.text, ctx.loose) : null;
      if (hit) {
        const group = !hit.sure && !hit.rest && n.kids.filter(strict).length > 1;
        if (!group) return put(ctx.ask ? ask : list, make(hit, ctx, under(n, hit.rest)));
      } else if (label) {
        const [name, value] = label;
        if (ASK_THEM.test(name)) { c = { ...c, ask: true, skip: false, loose: true }; const own = asked(value, true); if (own && !ctx.skip) put(ask, make(own, c, "")); }
        else if (/\bquestions?\b|\basked\b/i.test(name)) c = { ...c, skip: false, loose: true, round: roundOf(name) ?? ctx.round };
        else if (ctx.loose && roundOf(name) && !value) c = { ...c, round: roundOf(name) };
        else if (!ctx.ask) c = { ...c, loose: false, skip: ctx.skip || /\bprepare|\bevaluat|\bheadline|\banswer|\bangle|\bfollow/i.test(name) };
      }
    }
    n.kids.forEach((k) => visit(k, c));
  };
  visit(tree(doc), { section: null });
  return { list, ask };
}

/* ----- The most important things, in the guide's own words ----- */
const NOTHING = /^(?:unknown|n\/?a|none|not (?:stated|known|enough|available)|tbd|-|—)\b/i;
function short(s) {
  const t = plain(s).replace(/\s*\[(?:inferred|source)[^\]]*\]/gi, "");
  if (t.length <= 240) return t;
  const end = t.slice(0, 240).lastIndexOf(". ");
  return end > 90 ? t.slice(0, end + 1) : `${t.slice(0, 236).replace(/\s+\S*$/, "")}…`;
}
const FACTS = [
  ["overview", /^rounds?$/i, 1], ["overview", /^format$/i, 1], ["overview", /quirks?/i, 1],
  ["rounds", /^what they (?:evaluate|look for|test)/i, 4],
  ["signals", /\blead with\b/i, 3], ["signals", /\bnot to (?:volunteer|say|repeat)\b|\bto avoid\b|\bavoid\b/i, 2],
];
function important(doc) {
  const root = tree(doc), out = [];
  const flat = (n) => n.kids.flatMap((k) => [k, ...flat(k)]);
  const all = flat(root);
  const words = (n) => [n.text, ...n.kids.map((k) => plain(k.text))];
  const kindAt = (n) => { for (let u = n; u; u = u.up) if (u.type === "heading") { const k = kindOf(u.text); if (k) return k; } return null; };
  const sectionAt = (n) => { for (let u = n; u; u = u.up) { const i = doc.cuts.findIndex((h) => h.at === u.from); if (u.type === "heading" && i >= 0) return i; } return null; };
  const put = (label, text, n) => { const t = short(text); if (t.length > 3 && !NOTHING.test(t)) out.push({ label, text: t, section: sectionAt(n) }); };
  // The guide's own summary is the best one.
  const own = all.find((n) => n.type === "heading" && kindOf(n.text) === "summary");
  if (own) {
    const points = own.kids.some((k) => k.type === "item") ? own.kids.filter((k) => k.type === "item") : own.kids.flatMap((k) => (k.kids.length ? k.kids : [k])).filter((k) => k.type !== "row");
    points.slice(0, 8).forEach((n) => put(null, words(n).join(" "), n));
    if (out.length) return out;
  }
  for (const [kind, re, max] of FACTS) {
    let n = 0;
    for (const x of all) {
      if (n >= max || (x.type !== "item" && x.type !== "para")) continue;
      const l = labelOf(x.text);
      if (!l || !re.test(l[0]) || (kindAt(x) !== kind && !(kind === "rounds" && /^round/i.test(x.up?.text ?? "")))) continue;
      const value = l[1] || x.kids.map((k) => plain(k.text)).join("; ");
      const label = kind === "overview" ? l[0] : `${plain(x.up.text).split(/\s+[—–-]\s+|\s*\(/)[0]}: ${l[0].charAt(0).toLowerCase()}${l[0].slice(1)}`;
      const before = out.length;
      put(label, value, x);
      n += out.length - before;
    }
  }
  const study = all.filter((n) => n.type === "item" && kindAt(n) === "checklist" && /^\[[ xX]\]/.test(n.text));
  if (study.length) put("Brush up first", study.slice(0, 4).map((n) => plain(n.text.replace(/^\[[ xX]\]\s*/, "").split(/\s+[—–]\s+|\s+-\s+/)[0])).join("; "), study[0]);
  return out.slice(0, 9);
}

/** Everything the guide screen shows. */
export function readGuide(text) {
  const doc = split(text);
  const { list, ask } = questions(doc);
  const { title, head, before, sections, refs } = doc;
  return { title, head, before, sections, refs, top: important(doc), questions: list, ask };
}

/* ===== What is ready ===== */
const bankFiles = /^(?:story-bank|question-bank|retracted-claims|readme)\.md$/i;
/** Which files in interview-prep/ are guides. src/pages/prep/guide-job.ts has the same rule. */
export const isGuide = (name) => /\.md$/.test(name) && !/\.bak\.md$/.test(name) && !bankFiles.test(name);
const guideFile = (j) => `interview-prep/${slug(j.company)}-${slug(j.role)}.md`;
const same = (a, b) => slug(a.company) === slug(b.company) && slug(a.role) === slug(b.role);
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Ask another part of the kit. One that can't answer leaves its line out. */
const part = async (file, a) => { try { return await (await import(file)).handle(a, () => {}); } catch { return null; } };

/** Saved interviews for a job: the ones practised and the ones noted after a real round. */
function sessions(job) {
  const dir = inData("interview-prep", "sessions");
  const out = { practice: { sessions: 0, answers: 0, last: null }, real: { count: 0, last: null }, said: new Set() };
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".md") || f === "README.md") continue;
    let text; try { text = fs.readFileSync(inData("interview-prep", "sessions", f), "utf8").replace(/\r\n/g, "\n"); } catch { continue; }
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
    if (!front) continue;
    const get = (k) => { const v = new RegExp(`^${k}:[ \\t]*(.*)$`, "m").exec(front)?.[1].trim() ?? ""; if (v.startsWith('"')) { try { return String(JSON.parse(v)); } catch { /* as it is */ } } return v.replace(/^(['"])(.*)\1$/, "$2"); };
    if (!same(job, { company: get("company"), role: get("role") })) continue;
    const date = /^\d{4}-\d{2}-\d{2}/.exec(get("date"))?.[0] ?? null;
    const later = (a, b) => (!a || (b && b > a) ? b : a);
    if (get("source") === "debrief") { out.real.count++; out.real.last = later(out.real.last, date); continue; }
    if (!/^(?:practice|mock)$/.test(get("source"))) continue;
    out.practice.sessions++; out.practice.last = later(out.practice.last, date);
    for (const turn of text.split(/^## /m).slice(1)) {
      if (!/^\*\*Candidate:\*\*[ \t]*\S/m.test(turn)) continue;
      out.practice.answers++;
      const q = /^\*\*Interviewer:\*\*[ \t]*(.+)$/m.exec(turn)?.[1];
      if (q) out.said.add(words(q));
    }
  }
  return out;
}

const roundsOf = async (j) => (await part("./interview-plan.mjs", { action: "kit-plan", company: j.company, role: j.role }))?.plan ?? null;
const ends = (r) => +new Date(r.start) + (Number(r.minutes) || 60) * 60_000;

/** What is done for one job, and the next thing to do. `n` picks the job; without it, the next interview. */
export async function look(a, now = new Date()) {
  const jobs = (Array.isArray(a.jobs) ? a.jobs : []).filter((j) => j?.company && j?.role).slice(0, 300)
    .map((j) => ({ n: String(j.n), company: String(j.company), role: String(j.role), status: String(j.status ?? "") }));
  const dir = inData("interview-prep");
  const names = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);
  const planOf = async (j) => (names.has(`${slug(j.company)}-${slug(j.role)}-plan.json`) ? roundsOf(j) : null);
  const coming = (plan) => (plan?.rounds ?? []).filter((r) => ends(r) > +now).sort((x, y) => x.start.localeCompare(y.start))[0] ?? null;

  let job = a.n ? jobs.find((j) => j.n === String(a.n)) : null, plan = job ? await planOf(job) : null;
  if (!job) {
    let first = null;
    for (const j of jobs) { const p = await planOf(j), r = coming(p); if (r && (!first || r.start < first.r.start)) first = { j, p, r }; }
    job = first?.j ?? ["Interview", "Assessment", "Responded"].map((s) => jobs.find((j) => j.status === s)).find(Boolean) ?? null;
    if (!job) return { n: null };
    plan = first?.j === job ? first.p : await planOf(job);
  }

  const file = guideFile(job), full = inData(file), has = names.has(file.slice("interview-prep/".length));
  const list = has ? readGuide(fs.readFileSync(full, "utf8")).questions : [];
  const { practice, real, said } = sessions(job);
  const left = list.filter((q) => !said.has(words(q.q)));

  // Which story fits is worked out by the stories tab's own matching.
  const bank = await part("./interview-stories.mjs", { action: "kit-stories" });
  const total = (bank?.stories ?? []).filter((s) => s.valid !== false).length;
  const need = list.filter((q) => q.story).slice(0, 20);
  const missing = [];
  if (total) for (const q of need) { const m = await part("./interview-stories.mjs", { action: "kit-match", question: q.q }); if (m && !m.questions?.[0]?.matches?.length) missing.push(q.q); }

  const tests = ((await part("./interview-tests.mjs", { action: "kit-tests" }))?.tests ?? []).filter((t) => slug(t.company) === slug(job.company));
  const count = (r) => tests.filter((t) => t.result === r).length;
  const pack = await part("./interview-pack.mjs", { action: "kit-pack", company: job.company, role: job.role });

  const next = coming(plan);
  const past = (plan?.rounds ?? []).filter((r) => ends(r) <= +now).sort((x, y) => y.start.localeCompare(x.start))[0] ?? null;
  const later = (plan?.sessions ?? []).filter((s) => ends(s) > +now);
  const out = {
    n: job.n, today: day(now),
    guide: has ? { file, made: day(fs.statSync(full).mtime) } : null,
    questions: { total: list.length, practised: list.length - left.length, left: left.map((q) => q.q) },
    stories: { total, asked: need.length, fit: total ? need.length - missing.length : 0, missing: missing.slice(0, 2) },
    practice, real,
    tests: { total: tests.length, waiting: count("waiting"), cleared: count("cleared"), failed: count("not-cleared") },
    plan: { next: next && { title: next.title, start: next.start }, past: past && { title: past.title, start: past.start }, sessions: plan?.sessions?.length ?? 0, left: later.length },
    // Left out when that part of the kit can't answer.
    ...(pack && "pack" in pack ? { pack: pack.pack ? { questions: pack.pack.questions?.length ?? 0, changed: !!pack.pack.changed } : null } : {}),
  };
  const done = {
    pack: out.pack !== null, guide: has, plan: !!next, practice: practice.answers > 0,
    stories: total > 0 && (need.length ? missing.length === 0 : total >= 5),
  };
  // With less than a day to go, saying answers out loud comes before writing plans.
  const soon = next && +new Date(next.start) - +now < 86_400_000;
  const order = soon ? ["guide", "practice", "stories", "pack"] : ["pack", "guide", "plan", "stories", "practice"];
  const noted = past && real.last && real.last >= past.start.slice(0, 10);
  return { ...out, done, todo: past && !next && !noted ? "after" : order.find((k) => !done[k]) ?? null };
}

/* ===== */
function guide(a) {
  const file = String(a.file ?? "");
  if (!/^interview-prep\/[^/\\]+\.md$/.test(file)) throw new Error("bad guide file");
  if (!fs.existsSync(inData(file))) throw new Error("This guide is no longer there.");
  const text = fs.readFileSync(inData(file), "utf8");
  return { file, text, ...readGuide(text) };
}

export async function handle(a) {
  if (a.op === "guide") return guide(a);
  if (a.op === "look") return look(a);
  throw new Error("unknown readiness action");
}
