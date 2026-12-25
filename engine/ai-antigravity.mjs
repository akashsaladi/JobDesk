// Antigravity's answers as events. As plain text it mixes what it says while it works with
// its answer, and it writes links to files on this computer into it.

/** [cv.md](file:///C:/...) becomes cv.md. */
export const noFileLinks = (s) => String(s).replace(/\[([^\]\n]*)\]\(<?file:\/\/[^)\n]*\)/gi, "$1").replace(/<?file:\/\/\/?[^\s)>"']*?([^\s/\\)>"']+)>?(?=[\s)"',.;]|$)/gi, "$1");

export const agyArgs = (prompt) => ["-p", prompt, "--output-format", "stream-json", "--disable-slash-commands"];

/** One line of its output: a tool it uses, its whole answer at the end, or what went wrong. */
export function parseAgy(line) {
  let e;
  try { e = JSON.parse(line); } catch { return null; }
  if (!e || typeof e !== "object") return null;
  const step = e.step_update;
  if (step?.step_type === "tool" && step.state === "ACTIVE" && step.tool_name) return { tool: String(step.tool_name) };
  const r = e.result;
  if (!r) return typeof e.error === "string" ? { error: e.error } : e.error?.message ? { error: String(e.error.message) } : null;
  const why = typeof r.error === "string" ? r.error : r.error?.message;
  if (r.status && r.status !== "SUCCESS") return { error: String(why || r.response || `Antigravity ended with ${r.status}`) };
  return { text: noFileLinks(r.response ?? ""), ...(Number.isFinite(r.usage?.total_tokens) ? { tokens: r.usage.total_tokens, tokensAreTotal: true } : {}) };
}
