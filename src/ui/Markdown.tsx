// Renders report Markdown. Reports quote job postings, which are untrusted, so any
// raw HTML inside them is shown as text, never run, and links open in the browser.
import { useEffect, useMemo, useRef } from "react";
import { Marked, type RendererObject } from "marked";
import { openUrl } from "@tauri-apps/plugin-opener";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const renderer: RendererObject = {
  html: ({ text }) => esc(text),
  image: ({ text }) => esc(text || ""),
  link({ href, tokens }) {
    const inner = this.parser.parseInline(tokens);
    const safe = /^https?:\/\//i.test(href) ? href : "";
    return safe ? `<a href="${esc(safe)}" data-ext="1">${inner}</a>` : inner;
  },
};
const md = new Marked({ gfm: true, breaks: true });
md.use({ renderer });

// For reports: each table can be scrolled by keyboard, says when it is wider than the page, and
// has its column names on every cell, so a narrow page can show rows as cards (report.css).
const plain = (s: string) => s.replace(/[*`]/g, "").trim();
let heading = "";
const RATED = /^(?:strong|partial|missing)$/i;
const wide = new Marked({ gfm: true, breaks: true });
wide.use({ renderer }, {
  renderer: {
    heading({ text }) { heading = plain(text); return false; },
    table({ header, rows }) {
      const cell = (tokens: typeof header[number]["tokens"]) => this.parser.parseInline(tokens);
      const size = header.length >= 4 ? " some" : "";
      return `<div class="rt${size}"><p class="rt-hint" hidden>Scroll sideways for more columns</p>`
        + `<div class="rt-in" tabindex="0" role="region" aria-label="${esc(heading ? `Table: ${heading}` : "Table")}"><table role="table">`
        + `<thead role="rowgroup"><tr role="row">${header.map((h) => `<th role="columnheader">${cell(h.tokens)}</th>`).join("")}</tr></thead>`
        + `<tbody role="rowgroup">${rows.map((r) => `<tr role="row">${r.map((c, i) => `<td role="cell" data-label="${esc(plain(header[i]?.text ?? ""))}"><div${RATED.test(plain(c.text)) ? ` class="rate-${plain(c.text).toLowerCase()}"` : ""}>${cell(c.tokens)}</div></td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`;
    },
  },
});

/** `tables`: the name for the tables before the first heading, and tables made for reading in a report. */
export function Markdown({ text, tables }: { text: string; tables?: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The same object while the text is the same, so the page isn't built again under the reader.
  const html = useMemo(() => {
    heading = tables ?? "";
    return { __html: (tables != null ? wide : md).parse(text, { async: false }) as string };
  }, [text, tables]);
  useEffect(() => {
    const all = tables != null ? [...(box.current?.querySelectorAll<HTMLElement>(".rt-in") ?? [])] : [];
    if (!all.length) return;
    const look = (e: HTMLElement) => { (e.previousElementSibling as HTMLElement).hidden = e.scrollWidth <= e.clientWidth + 1; };
    const sizes = new ResizeObserver((seen) => seen.forEach((s) => look(s.target as HTMLElement)));
    all.forEach((e) => sizes.observe(e));
    return () => sizes.disconnect();
  }, [html, tables]);
  return (
    <div className="md" ref={box} dangerouslySetInnerHTML={html}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a[data-ext]") as HTMLAnchorElement | null;
        if (a) { e.preventDefault(); openUrl(a.href); }
      }} />
  );
}
