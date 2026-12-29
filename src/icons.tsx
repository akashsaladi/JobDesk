// Line icons: one sprite, drawn once, used everywhere as <Icon name="..." />.
// Hand-drawn for Job Desk on a 24 px grid, 1.8 px stroke.

const PATHS: Record<string, string> = {
  "home": `<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>`,
  "find": `<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>`,
  "jobs": `<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18"/>`,
  "bell": `<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>`,
  "doc": `<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>`,
  "shelf": `<path d="M3 20h18M5 20V6h3v14M10 20V4h3v16M15.5 20l-1-12 3-.4 1.5 12.2"/>`,
  "mic": `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>`,
  "user": `<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>`,
  "chart": `<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`,
  "grid": `<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>`,
  "gear": `<circle cx="12" cy="12" r="3"/><path d="M10.3 5L10.4 2.1L13.6 2.1L13.7 5A7.2 7.2 0 0 1 17.2 7L19.8 5.7L21.3 8.4L18.9 10A7.2 7.2 0 0 1 18.9 14L21.3 15.6L19.8 18.3L17.2 17A7.2 7.2 0 0 1 13.7 19L13.6 21.9L10.4 21.9L10.3 19A7.2 7.2 0 0 1 6.8 17L4.2 18.3L2.7 15.6L5.1 14A7.2 7.2 0 0 1 5.1 10L2.7 8.4L4.2 5.7L6.8 7A7.2 7.2 0 0 1 10.3 5z"/>`,
  "help": `<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>`,
  "check": `<path d="M20 6 9 17l-5-5"/>`,
  "check-c": `<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>`,
  "alert": `<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>`,
  "x": `<path d="M18 6 6 18M6 6l12 12"/>`,
  "shield": `<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>`,
  "star": `<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>`,
  "github": `<path d="M9 19c-4.5 1.5-4.5-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12 12 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>`,
  "ext": `<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>`,
  "down": `<path d="m6 9 6 6 6-6"/>`,
  "right": `<path d="m9 6 6 6-6 6"/>`,
  "left": `<path d="m15 6-6 6 6 6"/>`,
  "arrow": `<path d="M5 12h14M13 6l6 6-6 6"/>`,
  "upload": `<path d="M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>`,
  "download": `<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>`,
  "mail": `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>`,
  "chat": `<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>`,
  "building": `<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 21v-4h6v4M8 7h2M14 7h2M8 11h2M14 11h2"/>`,
  "flag": `<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>`,
  "scan": `<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 12h8"/>`,
  "eye": `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
  "compare": `<path d="M8 3v18M16 3v18M3 8h5M16 16h5"/>`,
  "code": `<path d="m8 16-4-4 4-4M16 8l4 4-4 4"/>`,
  "plus": `<path d="M12 5v14M5 12h14"/>`,
  "list": `<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>`,
  "inbox": `<path d="M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>`,
  "refresh": `<path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"/>`,
  "book": `<path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2zM20 19v2H6"/>`,
  "bulb": `<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>`,
  "award": `<circle cx="12" cy="9" r="6"/><path d="m8.5 14-1.5 8 5-3 5 3-1.5-8"/>`,
  "send": `<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>`,
  "folder": `<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>`,
  "copy": `<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>`,
  "trend": `<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>`,
  "pen": `<path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>`,
  "play": `<path d="M6 4l14 8-14 8z"/>`,
  "min": `<path d="M5 12h14"/>`,
  "print": `<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/>`,
  "history": `<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>`,
  "target": `<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`,
  "max": `<rect x="5" y="5" width="14" height="14" rx="1"/>`,
  "sun": `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`,
  "moon": `<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>`,
  "monitor": `<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>`,
  "loader": `<path d="M12 3a9 9 0 1 0 9 9"/>`,
  "zap": `<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>`,
  "link": `<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>`,
  "sidebar": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>`,
  "image": `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-9 9"/>`,
  "table": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>`,
  "film": `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>`,
  "dots": `<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>`,
  "clock": `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`,
  "trash": `<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>`,
  "calendar": `<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>`,
};

export type IconName = keyof typeof PATHS;

export function IconSprite() {
  const html = Object.entries(PATHS).map(([n, b]) => `<symbol id="i-${n}" viewBox="0 0 24 24">${b}</symbol>`).join("");
  return <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<defs>${html}</defs>` }} />;
}

export function Icon({ name, size, className = "", style }: { name: string; size?: "sm" | "lg"; className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={`ic${size ? " " + size : ""}${className ? " " + className : ""}`} style={style} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}

/** The JobDesk mark (from the brand kit), drawn in the current text colour. */
export function BrandMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 300 238" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M113 0L223 0C268 0 300 36 300 83L300 155C300 202 273 238 223 238L78 238C31 238 0 204 0 156L0 139L39 139L39 154C39 178 53 197 76 197C98 197 113 178 113 152L113 0ZM149 35L221 35C249 35 265 60 265 95L265 150C265 181 248 202 221 202L149 202Z" />
      <path d="M145 125L244 125L244 138L145 138ZM217 130L230 130L230 208L217 208Z" />
    </svg>
  );
}
