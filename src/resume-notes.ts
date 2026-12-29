// Takes the HTML comments out of a resume's Markdown for showing it. The file is never
// changed. No React in here, so it can be tested in Node.

/** `body` is the text without its comments; `notes` is what each comment says. A comment that
 *  never ends, and one inside code, stays in the text. */
export function splitNotes(text: string): { body: string; notes: string[] } {
  const notes: string[] = [];
  let body = "";
  let i = 0;
  let lineStart = true;
  const take = (to: number) => { body += text.slice(i, to); i = to; };
  while (i < text.length) {
    if (lineStart) {
      const fence = /[ \t]*(`{3,}(?=[^`\r\n]*(?:\r?\n|$))|~{3,})[^\n]*(?:\n|$)/y;
      fence.lastIndex = i;
      const open = fence.exec(text);
      if (open) {
        // Up to the closing fence, or to the end when there is none.
        const shut = new RegExp(`^[ \\t]*\\${open[1][0]}{${open[1].length},}[ \\t]*\\r?(?:\\n|$)`, "gm");
        shut.lastIndex = fence.lastIndex;
        take(shut.exec(text) ? shut.lastIndex : text.length);
        continue;
      }
    }
    if (text[i] === "`") {
      const run = /`+/y;
      run.lastIndex = i;
      const ticks = run.exec(text)![0];
      const line = text.indexOf("\n", i);
      const rest = text.slice(i + ticks.length, line < 0 ? text.length : line);
      const end = new RegExp(`(?<!\`)${ticks}(?!\`)`).exec(rest);
      take(i + ticks.length + (end ? end.index + ticks.length : 0));
      lineStart = false;
      continue;
    }
    if (text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      if (end >= 0) {
        const note = text.slice(i + 4, end).trim();
        if (note) notes.push(note);
        i = end + 3;
        // A comment on lines of its own leaves no empty line behind.
        const before = body.slice(body.lastIndexOf("\n") + 1);
        const after = /[ \t]*(?:\r?\n|$)/y;
        after.lastIndex = i;
        if (!before.trim() && after.test(text)) { body = body.slice(0, body.length - before.length); i = after.lastIndex; lineStart = true; }
        continue;
      }
    }
    lineStart = text[i] === "\n";
    take(i + 1);
  }
  return { body, notes };
}
