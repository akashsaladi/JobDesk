// Why an AI run failed, in plain words, and what to do about it.
// The engine and the app's screens both use this file, so it imports nothing. career-ops'
// own patterns (cli-failure-patterns.mjs) come in as `shared`: what they cover is not here.
// scripts/test-ai-errors.mjs lists where the assistants' messages were found.

const HELP = "If it happens again, use Test it in Help.";

/** Every sentence people see, and how to know it again: the screens get only the text. */
const SAY = {
  missing: { kind: "missing", is: /^(.+?) is not installed on this computer\./, say: (n) => `${n} is not installed on this computer. Install it, or choose another assistant in Settings.` },
  signin: { kind: "signin", is: /^(.+?) is not signed in, or its sign-in has ended\./, say: (n) => `${n} is not signed in, or its sign-in has ended. Sign in, then try again.` },
  limit: { kind: "limit", is: /^You have used up (.+?)'s limit for now\./, say: (n, o) => `You have used up ${n}'s limit for now. ${o.resets ? `It resets ${o.resets}. Wait until then` : "Wait a while"}, or use another assistant.` },
  modelLimit: { kind: "limit", model: true, is: /^You have used up (.+?)'s limit for this model\./, say: (n, o) => `You have used up ${n}'s limit for this model. ${o.resets ? `It resets ${o.resets}. Wait until then` : "Wait a while"}, or choose another model in Settings.` },
  credit: { kind: "limit", is: /^Your (.+?) account has no credit left/, say: (n) => `Your ${n} account has no credit left, or it reached its spending limit. Add credit on its website, or use another assistant.` },
  // Google sends the same message for a used up limit and for a busy service.
  refused: { kind: "limit", is: /^(.+?) is not taking more requests right now\./, say: (n, o) => `${n} is not taking more requests right now. Your limit is used up, or its service is busy. ${o.resets ? `It says to try again ${o.resets}` : "Wait a while"}, or use another assistant.` },
  busy: { kind: "busy", is: /^(.+?)'s service is busy or has a problem\./, say: (n) => `${n}'s service is busy or has a problem. Wait a few minutes, then try again.` },
  model: { kind: "model", is: /^The model chosen for (.+?) is not available on your account\./, say: (n) => `The model chosen for ${n} is not available on your account. Choose another model in Settings.` },
  update: { kind: "update", is: /^This version of (.+?) does not know the model or effort chosen for it\./, say: (n) => `This version of ${n} does not know the model or effort chosen for it. Choose another in Settings, or update ${n}.` },
  old: { kind: "old", is: /^This version of (.+?) is too old\./, say: (n) => `This version of ${n} is too old. Update it, then try again.` },
  offline: { kind: "offline", is: /^(.+?) could not reach the internet\./, say: (n) => `${n} could not reach the internet. Check your connection, then try again.` },
  permission: { kind: "permission", is: /^(.+?) asked for a permission that Job Desk does not give it/, say: (n) => `${n} asked for a permission that Job Desk does not give it, so it stopped. Try again, or use another assistant.` },
  barred: { kind: "permission", is: /^Job Desk does not use (.+?) for this,/, say: (n) => `Job Desk does not use ${n} for this, because it can't stop it from running commands on your computer. Use another assistant.` },
  long: { kind: "long", is: /^This was too much text for (.+?) to read at once\./, say: (n) => `This was too much text for ${n} to read at once. Use a shorter job description or resume, then try again.` },
  timeout: { kind: "timeout", is: /^(.+?) took too long/, say: (n, o) => `${n} took too long${o.minutes ? `, so it was stopped after ${o.minutes === 1 ? "1 minute" : `${o.minutes} minutes`}` : " to answer"}. Try again.` },
  other: { kind: "other", is: /^(.+?) stopped before it finished( and gave no reason)?\. (?:It said:|Try again\. If it)/, say: (n, o) => (o.said ? `${n} stopped before it finished. It said: ${o.said}` : `${n} stopped before it finished and gave no reason. Try again. ${HELP}`) },
};
const why = (what, name, o = {}) => ({ kind: SAY[what].kind, name, message: SAY[what].say(name, o), ...(SAY[what].model ? { model: true } : {}) });

/** A message this file wrote, read back: which reason it is and which assistant it names. */
export function read(message) {
  const text = String(message ?? "");
  for (const s of Object.values(SAY)) {
    const m = s.is.exec(text);
    if (m) return { kind: s.kind, name: m[1], message: text, ...(s.model ? { model: true } : {}) };
  }
  return null;
}

const called = (name) => String(name || "").replace(/^Antigravity CLI$/, "Antigravity") || "Your AI assistant";

/* ===== What the assistants print ===== */

const HTTP = (code) => new RegExp(`(?:status:?|error:?|code:?|http/?[\\d.]*|\\()\\s*["']?(?:${code})\\b`, "i");
const CHOICE = /(?:--?|\b)(?:model|effort|reasoning)/i;

// The first that fits a line wins, so the narrow ones come before the wide ones.
const SIGNS = [
  ["old", /older than the minimum version|or later is required for your organization|needs a newer version of claude code|(?:version|client) (?:is )?(?:no longer supported|too old|out of date)|please (?:update|upgrade) (?:to the latest|your (?:cli|version))(?!.*\bmodel\b)/i],
  ["update", /does not support this model; version|model requires a newer version|requires a newer version of codex|invalid effort level|effort '[^']*' (?:isn't available|is not supported)|not a recognized model id|unknown variant .* expected one of .*(?:low|medium|high)|unsupported value: .*(?:low|medium|high)|reasoning[._ ]effort.*(?:invalid|not supported|unsupported)|thinking\.type\.\w+" is not supported/i],
  ["long", /prompt is too long|input is too long|request too large|context (?:window|length|limit)|maximum (?:context|number of tokens)|exceeds the maximum.*token|ran out of room|ENAMETOOLONG|E2BIG|argument list too long|command line is too long/i],
  ["busy", /overloaded|at capacity|capacity (?:is )?(?:unavailable|exceeded)|temporary capacity issue|exhausted your capacity|MODEL_CAPACITY_EX|experiencing high|high (?:demand|traffic)|temporarily limiting requests|internal server error|server error mid|bad gateway|service unavailable|\bmodel is unavailable/i],
  ["busy", /\bUNAVAILABLE\b/],
  ["busy", HTTP("50[0234]|529")],
  ["model", /requires? usage credits|usage credits required/i],
  ["credit", /credit balance (?:is )?too low|out of (?:usage )?credits|usage credits ran out|insufficient[_ ](?:quota|credits|balance|funds)|INSUFFICIENT_G1_CREDITS|insufficient (?:account )?balance|spend(?:ing)? (?:limit|cap)|shared budget|group's budget/i],
  ["modelLimit", /hit your (?:opus|sonnet|haiku|fable) limit|usage limit for .*switch to another model|(?:quota|limit)\b.{0,20}\b(?:on|for) this model|exhausted your .*quota on this model/i],
  ["limit", /hit your (?:[\w'-]+ ){0,3}limit|usage limit reached|(?:daily|weekly|session|request) limit (?:reached|exceeded)|reached (?:your|the) .{0,40}limit|quota (?:reached|exceeded|exhausted)|exceeded your (?:current )?quota|exhausted your .{0,30}quota|QUOTA_EXHAUSTED/i],
  ["refused", /RESOURCE_EXHAUSTED|resource (?:has been )?exhausted|rate limit exceeded/i],
  ["model", /issue with the selected model|not supported when using codex with a chatgpt account|(?:model|opus|sonnet|fable|haiku)\b.*\bnot available|do(?:es)? not (?:exist or you )?.*have access to (?:it|the model|this model)|model\b.{0,80}\b(?:not found|does not exist|not in accessible catalog|is restricted by)|model_not_found|ModelNotFoundError/i],
  ["signin", /not logged in|not signed in|run \/login|\blog ?in again|login expired|sign in again|authentication (?:required|timed out)|waiting for authentication|re-?authenticate|invalid (?:auth|authentication|bearer)|missing bearer|failed to (?:authenticate|refresh oauth)|could not resolve authentication|oauth.*(?:expired|revoked)|token (?:has |has been |was )?(?:expired|revoked|invalidated)|refresh token|set an auth method/i],
  ["signin", HTTP("401")],
  ["offline", /ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|ETIMEDOUT|getaddrinfo|no such host|dns error|dial tcp|unable to connect|can't reach the api|no internet|fetch failed|failed to connect|connection (?:refused|dropped|failed|lost|reset)|error sending request|network (?:error|is unreachable)|check your (?:internet|network)|stream disconnected before completion(?!: incomplete)|certificate verif/i],
  ["permission", /headless mode cannot prompt|needs? (?:approval|permission) before|requires? (?:your )?(?:approval|permission)\b|not run · permission denied|sandbox denied/i],
  ["timeout", /request timed out|timed? ?out waiting for|timeout waiting for|operation timed out|deadline exceeded|DEADLINE_EXCEEDED|stream idle timeout|no response from api/i],
];
/** Lines that are about something else, or about a problem the assistant is still working on. */
const NOISE = /\bmcp\b|\bwarn(?:ing)?\b|deprecat|\bdebug\b|\binfo\b|update available/i;
const RETRY = /\bretrying\b|\bwill retry\b|\breconnecting\b/i;
/** How a line starts when the program wrote it, and not the AI model. */
const PROGRAM = /^(?:\W*(?:api )?error\b|\w*error:|you've hit your|not logged in|login expired|invalid api key|credit balance|failed to authenticate|authentication required|prompt is too long|unable to connect|there's an issue with the selected model|quota exceeded|you have exhausted|request timed out|jetski:)/i;

const plain = (s) => String(s ?? "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/[\u2018\u2019]/g, "'");
const linesOf = (s) => plain(s).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
/** The words inside a line of JSON, when it is one. */
function words(line) {
  const m = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(line);
  if (!m) return line;
  try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
}

/** When the limit is over, ready to follow "It resets", or "". */
function resets(line) {
  const at = (s) => {
    const t = s.replace(/\s*\([^)]*\)?/g, "").replace(/[\s,;]+$/, "").trim();
    if (!/\d/.test(t) || t.length > 40) return "";
    return /^(?:at|on|in)\b/i.test(t) ? t : /^(?:\d+\s*(?:d|h|m|s|day|hour|min|sec)[a-z]*\s*)+$/i.test(t) ? `in ${t}` : /^\d{1,2}(?::\d\d)?(?::\d\d)?\s*(?:am|pm)?$/i.test(t) ? `at ${t}` : `on ${t}`;
  };
  const m = /\bresets?\s+(?:after\s+)?([^·.|\n]{2,60})/i.exec(line) ?? /\b(?:try again|resume using this model) at ([^·.|\n]{2,60})/i.exec(line);
  if (m) return at(m[1]);
  const wait = /\bretry (?:in|after) ((?:[\d.]+\s*(?:h|m|s|ms)\s*)+)/i.exec(line);
  return wait ? `in ${wait[1].trim().replace(/(\d+)\.\d+/g, "$1")}` : "";
}

function signOf(line, shared) {
  const text = words(line);
  // A choice this version has no switch for, or a switch of Job Desk's that is newer than it.
  if (/unknown (?:option|argument|flag)|unexpected argument|unrecognized (?:option|argument)|flags? provided but not defined|argument .* is invalid|invalid value .* for '--/i.test(text)) return CHOICE.test(text) ? "update" : "old";
  const hit = SIGNS.find(([, re]) => re.test(text));
  if (hit) return hit[0];
  if (!shared) return null;
  if (shared.RATE_LIMIT_RE?.test(text)) return "refused";
  const keyFailed = shared.KEY_FAILURE_RE?.test(text);
  if (shared.SIGN_IN_REQUEST_RE?.test(text) || shared.AUTH_FAILURE_RE?.test(text) || shared.NOT_CONFIGURED_RE?.test(text)) return "signin";
  return keyFailed ? "signin" : null;
}

/** The last line that says why, of what a program printed. */
function look(text, shared, only) {
  const all = linesOf(text).filter((l) => !only || only.test(l)).reverse();
  for (const lines of [all.filter((l) => !NOISE.test(l) && !RETRY.test(l)), all.filter((l) => RETRY.test(l))]) {
    for (const line of lines) {
      const what = signOf(line, shared);
      if (what) return { what, resets: resets(words(line)) };
    }
  }
  return null;
}

/** The assistant's own words, short, with nothing private in them. */
export function ownWords(text) {
  const lines = linesOf(text).filter((l) => !NOISE.test(l) && !/^\s*at\s.+[:(]\d+|^[{}[\]\s]+$/.test(l)).map(words);
  const line = [...lines].reverse().find((l) => /error|fail|denied|cannot|can't|could not|couldn't|unable|invalid|not |no /i.test(l)) ?? lines.at(-1) ?? "";
  const said = line
    .replace(/^\W*(?:fatal |api )?error:?\s+/i, "")
    .replace(/https?:\/\/([\w.-]+)[^\s)"'>]*/gi, "$1")
    .replace(/[^\s@<>"'(]+@[^\s@<>"')]+\.\w+/g, "…")
    .replace(/(["'])(?:[a-z]:[\\/]|\\\\|~\/|\/)[^"']+\1/gi, "a file")
    .replace(/(?:\b[a-z]:[\\/]|\\\\)[^"'<>|:*?\n,;]*/gi, "a file ")
    .replace(/(?<![\w.])(?:~|\.{1,2})?\/(?:[^\s/"',;:()]+\/)*[^\s"',;:()]+/g, "a file")
    .replace(/\bbearer\s+\S+/gi, "…")
    .replace(/\b((?:api[_ -]?key|token|secret|password)["']?)\s*[:=]\s*\S+/gi, "$1 …")
    .replace(/[,(]?\s*\b(?:request|session|trace|conversation)[ _-]?id\b[:=]?\s*[\w-]+\)?|,\s*cf-ray:?\s*[\w-]+/gi, "")
    .replace(/\b(?:sk|pk|rk|ghp|gho|xox[abp]|ya29|AIza)[-_.]?[\w-]{8,}\S*/g, "…")
    .replace(/(?=[\w+/=-]*\d)[\w+/=-]{28,}/g, "…")
    .replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
  return said.length > 160 ? `${said.slice(0, 160).replace(/\s+\S*$/, "")}…` : said;
}

/**
 * Why a run of Job Desk's own failed.
 * name: the assistant. code: how it exited. errors: the errors in its own event stream.
 * err: the end of what it printed as errors. out: lines it printed that are not its answer.
 * text: its answer so far. started: the error from starting it. minutes: set when time ran out.
 * Null when it ended well and its answer doesn't look like an error.
 */
export function explain({ cli, name, code, errors = [], err = "", out = "", text = "", started, minutes, shared }) {
  const n = called(name);
  if (started) {
    const what = /ENAMETOOLONG|E2BIG/.test(`${started.code} ${started.message}`) ? "long" : started.code === "ENOENT" ? "missing" : "other";
    return why(what, n, { said: ownWords(started.message) });
  }
  // The assistant's own account of it comes first, then what it printed on the side.
  const answer = linesOf(text).slice(-3).join("\n");
  const seen = look(errors.join("\n"), shared) ?? look(out, shared) ?? look(err, shared) ?? look(answer, shared, PROGRAM);
  if (minutes) return seen && ["signin", "limit", "busy", "offline"].includes(SAY[seen.what].kind) ? why(seen.what, n, seen) : why("timeout", n, { minutes });
  if (code === 0 && !errors.length && text.trim()) {
    // It ended well. A short answer can still be the program's error, as Gemini CLI and Antigravity print them.
    const only = text.length < 600 ? look(answer, shared, PROGRAM) : null;
    return only && why(only.what, n, only);
  }
  if (seen) return why(seen.what, n, seen);
  if (cli === "gemini" && code === 41) return why("signin", n);
  const said = ownWords(errors.join("\n")) || ownWords(out) || (code === 0 && !/error|fail|denied|cannot|could not|unable/i.test(err) ? "" : ownWords(err)) || ownWords(linesOf(answer).filter((l) => PROGRAM.test(l)).join("\n"));
  return why("other", n, { said });
}

/** career-ops' own words for a run that didn't end well. What the program printed is in the brackets. */
const LABEL = /^(?:The CLI (?:exited with an error|returned nothing|produced no output)|Rate limit\. Wait|This run hit an error before finishing)/;
/** What it says when the answer had nothing to save. The error before it says why. */
const NOTHING = /^This (?:run|evaluation) didn't produce/;

/**
 * Why a run of career-ops' own (/api/run) failed, from the error events it sent, in order.
 * said: the text that came with them. Null when career-ops' own message is the explanation.
 */
export function explainRoute(errors, { name, said = "", shared } = {}) {
  const last = String(errors.at(-1) ?? "");
  const known = read(last);
  if (known) return known;
  const n = called(name);
  const gone = /^CLI '([^']+)' not found on this machine\. Installed:/.exec(last);
  if (gone) return why("missing", n);
  if (/^CLI '[^']+' cannot run /.test(last)) return why("barred", n);
  const limit = /^This run passed the (\d+)s time limit/.exec(last);
  if (limit) return why("timeout", n, { minutes: Math.round(limit[1] / 60) });
  if (/^spawn /.test(last)) return why(/ENAMETOOLONG|E2BIG/.test(last) ? "long" : /ENOENT/.test(last) ? "missing" : "other", n, { said: ownWords(last) });
  const before = errors.slice(0, -1).map(String);
  if (!LABEL.test(last) && !(before.length && NOTHING.test(last))) return null;
  const quote = LABEL.test(last) ? (/ \((.*?)\)?$/s.exec(last.replace(/ \(career-ops is best on Claude Code\.\)$/, ""))?.[1] ?? "") : "";
  const answer = linesOf(said).slice(-3).join("\n");
  const seen = look(before.join("\n"), shared) ?? look(quote, shared) ?? look(answer, shared, PROGRAM);
  if (seen) return why(seen.what, n, seen);
  if (/is it installed and authenticated\?/.test(last)) return why("signin", n);
  if (/^Rate limit\./.test(last)) return why("refused", n);
  return why("other", n, { said: ownWords(before.join("\n")) || ownWords(quote) });
}
