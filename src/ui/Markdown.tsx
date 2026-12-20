// Renders report Markdown. Reports quote job postings, which are untrusted, so any
// raw HTML inside them is shown as text, never run, and links open in the browser.
import { useMemo } from "react";
import { Marked } from "marked";
import { openUrl } from "@tauri-apps/plugin-opener";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const md = new Marked({ gfm: true, breaks: true });
md.use({
  renderer: {
    html: ({ text }) => esc(text),
    image: ({ text }) => esc(text || ""),
    link({ href, tokens }) {
      const inner = this.parser.parseInline(tokens);
      const safe = /^https?:\/\//i.test(href) ? href : "";
      return safe ? `<a href="${esc(safe)}" data-ext="1">${inner}</a>` : inner;
    },
  },
});

export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => md.parse(text, { async: false }) as string, [text]);
  return (
    <div className="md" dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a[data-ext]") as HTMLAnchorElement | null;
        if (a) { e.preventDefault(); openUrl(a.href); }
      }} />
  );
}
