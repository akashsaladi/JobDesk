import { createPortal } from "react-dom";
import { setOpenSettings } from "./ui/ai-errors";
import { Boundary } from "./ui/Boundary";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { openUrl } from "@tauri-apps/plugin-opener";
import { BrandMark, Icon } from "./icons";
import { useApp, store, type Page } from "./state";
import { Avatar, WindowButtons } from "./ui/bits";
import { Bell, Drawer, Notifications } from "./ui/notify";
import { useRuns } from "./runs";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { isPhone, modKey, os } from "./os";
import { PhoneBar } from "./pages/Phone";
import { PdfReaderHost, closePdf } from "./ui/PdfReader";
import { HavelocAuto, useHavelocNeedsYou } from "./haveloc";
import { ScheduledScans } from "./ui/FindScan";
import { UpdateHost } from "./ui/UpdateDialog";
import { ResumeFirst } from "./ui/ResumeFirst";
import { EditorStart } from "./pages/EditorStart";
import { suits, useFits } from "./my-field";
import { REPO } from "./update";
import Home from "./pages/Home";
import Jobs from "./pages/Jobs";
import Job from "./pages/Job";
import Settings from "./pages/Settings";
import Setup from "./pages/Setup";

// Screens used less often load only when opened, to keep start-up quick.
const Find = lazy(() => import("./pages/Find"));
const Compare = lazy(() => import("./pages/Compare"));
const Followups = lazy(() => import("./pages/Followups"));
const Prep = lazy(() => import("./pages/Prep"));
const Shelf = lazy(() => import("./pages/Shelf"));
const Editor = lazy(() => import("./pages/Editor"));
const Insights = lazy(() => import("./pages/Insights"));
const Me = lazy(() => import("./pages/Me"));
const Tools = lazy(() => import("./pages/Tools"));
const Files = lazy(() => import("./pages/Files"));
const Apply = lazy(() => import("./pages/Apply"));
const Help = lazy(() => import("./pages/Help"));

const TITLES: Record<string, string> = {
  home: "Home", find: "Find jobs", jobs: "My jobs", job: "Job", compare: "Compare jobs", apply: "Apply", followups: "Follow-ups", prep: "Interview prep",
  shelf: "Resume shelf", editor: "LaTeX editor", insights: "Insights", me: "My profile", tools: "More tools", files: "My files", settings: "Settings", setup: "Welcome", help: "Help",
};

export default function App() {
  const { page, go, back, canBack, root, person } = useApp();
  const [drawer, setDrawer] = useState(false);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      if (e.altKey && e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [back]);

  // A note that says why an AI run failed can open Settings.
  useEffect(() => setOpenSettings(() => go({ name: "settings" })), [go]);

  // Going to another screen closes an open PDF.
  useEffect(() => closePdf(), [page]);

  // The phone's back button: close what is open, then go back, then leave.
  const onBack = useRef(() => {});
  onBack.current = () => {
    if (palette) setPalette(false);
    else if (document.querySelector(".scrim.on, .drawer.on, .pswitch.on") || (document.querySelector(".pdfr") && !document.querySelector(".pdfr-empty"))) (document.querySelector(".pswitch.on") ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    else if (document.querySelector(".pdfr")) closePdf();
    else if (canBack) back();
    else invoke("phone_leave").catch(() => {});
  };
  useEffect(() => {
    if (!isPhone) return;
    const l = onBackButtonPress(() => onBack.current());
    return () => { l.then((x) => x.unregister()).catch(() => {}); };
  }, []);

  if (isPhone) {
    return (
      <div className="window" data-os={os}>
        <section className="content">
          <div className="toolbar">
            {canBack && <button className="tb-btn" aria-label="Back" onClick={back}><Icon name="left" /></button>}
            <span className="tb-title">{TITLES[page.name]}</span>
            <div className="drag" />
            <button className="tb-btn" aria-label="Search" onClick={() => setPalette(true)}><Icon name="find" /></button>
            <Bell open={drawer} onClick={() => setDrawer((d) => !d)} />
            <PersonSwitch />
          </div>
          <PhoneBar />
          <main className="main" id="main">
            <Suspense fallback={<div className="page on"><div className="sk" style={{ height: 120 }} /></div>}><Boundary key={`${person} ${page.name}`} onHome={() => go({ name: "home" })}><Screen key={person} page={page} /></Boundary></Suspense>
          </main>
          <PdfReaderHost />
          <Tabs />
        </section>
        <Drawer open={drawer} onClose={closeDrawer} />
        <Notifications />
        <UpdateHost />
        {palette && <Palette onClose={() => setPalette(false)} go={(p) => { setPalette(false); go(p); }} />}
      </div>
    );
  }

  if (!root || page.name === "setup") return <><Setup /><Notifications /></>;

  return (
    <div className="window" data-os={os}>
      <Sidebar />
      <section className="content">
        <div className="toolbar" data-tauri-drag-region>
          <button className="tb-btn" title="Back (Alt + Left)" onClick={back} disabled={!canBack} style={{ opacity: canBack ? 1 : 0.35 }}><Icon name="left" /></button>
          <span className="tb-title" data-tauri-drag-region>{TITLES[page.name]}</span>
          <div className="drag" data-tauri-drag-region />
          <button className="search-cap" onClick={() => setPalette(true)}><Icon name="find" size="sm" /><span>Search or jump to</span><span className="kbd">{modKey} K</span></button>
          <Bell open={drawer} onClick={() => setDrawer((d) => !d)} />
          <button className="tb-btn" title="Help" onClick={() => go({ name: "help" })}><Icon name="help" /></button>
          {os === "win" && <WindowButtons />}
        </div>
        <main className="main" id="main">
          <Suspense fallback={<div className="page on"><div className="sk" style={{ height: 120 }} /></div>}>
            {/* A new person gets a fresh screen: nothing from the last person's page stays behind. */}
            <Boundary key={`${person} ${page.name}`} onHome={() => go({ name: "home" })}><Screen key={person} page={page} /></Boundary>
          </Suspense>
        </main>
        <PdfReaderHost />
      </section>
      <Drawer open={drawer} onClose={closeDrawer} />
      <Notifications />
      <UpdateHost />
      <HavelocAuto />
      <ScheduledScans />
      <ResumeFirst />
      {palette && <Palette onClose={() => setPalette(false)} go={(p) => { setPalette(false); go(p); }} />}
    </div>
  );
}

/** The phone's five tabs, along the bottom. */
function Tabs() {
  const { page, go, data, person } = useApp();
  const fits = useFits(person);
  const inbox = data.inbox.filter((j) => !j.done && suits(j, fits) === "yes").length;
  const tabs: [Page["name"], string, string, Page["name"][]][] = [
    ["home", "home", "Home", []], ["find", "find", "Find", []], ["jobs", "list", "Jobs", ["job", "apply", "compare"]],
    ["shelf", "shelf", "Resumes", ["editor"]], ["tools", "grid", "More", ["followups", "prep", "insights", "me", "files", "settings"]],
  ];
  return (
    <nav className="ph-tabs">
      {tabs.map(([to, icon, label, also]) => {
        const on = page.name === to || also.includes(page.name);
        return <button key={to} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => go({ name: to } as Page)}><span className="ph-ic"><Icon name={icon} />{to === "find" && inbox > 0 && <b>{inbox > 99 ? "99+" : inbox}</b>}</span>{label}</button>;
      })}
    </nav>
  );
}

function Screen({ page }: { page: Page }) {
  switch (page.name) {
    case "home": return <Home />;
    case "find": return <Find />;
    case "jobs": return <Jobs />;
    case "compare": return <Compare />;
    case "job": return <Job key={page.n} n={page.n} />;
    case "apply": return <Apply n={page.n} />;
    case "followups": return <Followups />;
    case "prep": return <Prep />;
    case "shelf": return <Shelf />;
    case "editor": return page.file || page.n ? <Editor file={page.file} n={page.n} /> : <EditorStart />;
    case "insights": return <Insights />;
    case "me": return <Me />;
    case "tools": return <Tools />;
    case "files": return <Files />;
    case "settings": return <Settings />;
    case "help": return <Help />;
    default: return <Home />;
  }
}

function Sidebar() {
  const { page, go, data, person } = useApp();
  const havelocNeedsYou = useHavelocNeedsYou(person);
  const fits = useFits(person);
  const runs = useRuns();
  const active = runs.filter((r) => r.state === "running").length;
  const ready = data.applications.filter((a) => a.status === "Evaluated").length;
  const Nav = ({ to, icon, label, count, tone, attn }: { to: Page["name"]; icon: string; label: string; count?: string | number; tone?: string; attn?: string }) => (
    <button className={`nav${page.name === to || (to === "jobs" && (page.name === "job" || page.name === "apply" || page.name === "compare")) || (to === "shelf" && page.name === "editor") || (to === "tools" && page.name === "files") ? " on" : ""}`} onClick={() => go({ name: to } as Page)}>
      <Icon name={icon} />{label}
      {count != null && count !== 0 && <span className="count" style={tone ? { color: tone } : undefined}>{count}</span>}
      {attn && <span className="nav-dot" title={attn} aria-label={attn} />}
    </button>
  );
  return (
    <nav className="side">
      <div className="side-top" data-tauri-drag-region />
      <div className="brand" data-tauri-drag-region><div className="logo brand-logo"><BrandMark size={17} /></div><span className="wordmark">JobDesk</span></div>
      <PersonSwitch />
      <div className="group">Job search</div>
      <Nav to="home" icon="home" label="Home" count={active ? `${active} running` : undefined} tone="var(--brand)" />
      <Nav to="find" icon="find" label="Find jobs" count={data.inbox.filter((j) => !j.done && suits(j, fits) === "yes").length} />
      <Nav to="jobs" icon="list" label="My jobs" count={data.applications.length} />
      <Nav to="followups" icon="bell" label="Follow-ups" />
      <Nav to="prep" icon="mic" label="Interview prep" />
      <div className="group">Library</div>
      <Nav to="shelf" icon="shelf" label="Resume shelf" count={ready ? undefined : undefined} />
      <Nav to="insights" icon="chart" label="Insights" />
      <div className="group">You</div>
      <Nav to="me" icon="user" label="My profile" />
      <Nav to="tools" icon="grid" label="More tools" />
      <div className="grow" />
      <Nav to="settings" icon="gear" label="Settings" attn={havelocNeedsYou ? "Haveloc needs you to sign in" : undefined} />
      <div className="appear-row"><span>Appearance</span><Appearance /></div>
      <div className="credit">
        <a href="#" onClick={(e) => { e.preventDefault(); openUrl(REPO); }} title="Open source on GitHub"><Icon name="github" size="sm" />An app by&nbsp;<b style={{ color: "var(--text)", fontWeight: 600 }}>Akash Saladi</b></a>
      </div>
    </nav>
  );
}

/* ===== Appearance: Light, Dark, or the same as the computer ===== */
type Mode = "light" | "dark" | "auto";
export function Appearance() {
  const [mode, setMode] = useState<Mode>(() => store.get("appearance", "auto"));
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = mode === "dark" || (mode === "auto" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "";
      // Tint the window glass to match.
      if (isPhone) invoke("phone_bars", { dark }).catch(() => {});
      else getCurrentWindow().setTheme(mode === "auto" ? null : mode).catch(() => {});
    };
    apply();
    try { localStorage.setItem("jd.appearance", JSON.stringify(mode)); localStorage.setItem("jd.appearance.raw", mode); } catch { /* */ }
    window.dispatchEvent(new CustomEvent("jd-appearance", { detail: mode }));
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [mode]);
  useEffect(() => {
    const on = (e: Event) => setMode((e as CustomEvent).detail);
    window.addEventListener("jd-appearance", on);
    return () => window.removeEventListener("jd-appearance", on);
  }, []);
  const order: Mode[] = ["light", "dark", "auto"];
  return (
    <div className="appear" role="radiogroup" aria-label="Appearance">
      <span className="thumb" style={{ transform: `translateX(${order.indexOf(mode) * 36}px)` }} />
      {([["light", "sun", "Light"], ["dark", "moon", "Dark"], ["auto", "monitor", isPhone ? "Same as phone" : "Same as computer"]] as const).map(([m, ic, label]) => (
        <button key={m} role="radio" aria-checked={mode === m} aria-label={label} title={label} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
          <Icon name={ic} size="sm" />
        </button>
      ))}
    </div>
  );
}

/* ===== Switch person ===== */
// True only once `on` has stayed true for `ms`, so a quick refresh never flickers.
function useLate(on: boolean, ms: number) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) { setLate(false); return; }
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && late;
}

function PersonSwitch() {
  const { people, person, personName, switchPerson, preload, loading } = useApp();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ left: 10, top: 126 });
  const [said, setSaid] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const other = people.find((p) => p.id !== person);
  const updating = useLate(loading, 300);

  // A switch: the new avatar and name fade in where the old ones were. Runs before paint,
  // so the old person never shows for a frame. Name updates for the same person don't animate.
  const shown = useRef({ person, other: other?.id });
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { person, other: other?.id };
    if (was.person === person || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = (sel: string) => btn.current?.querySelector<HTMLElement>(sel);
    const ease = "cubic-bezier(.2,.8,.2,1)";
    el(".avatar.front")?.animate([{ opacity: 0, transform: "scale(.8)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: ease });
    el(".who-in")?.animate([{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: ease });
    if (was.other !== other?.id) el(".avatar.back")?.animate([{ opacity: 0 }, { opacity: 0.75 }], { duration: 200, easing: "ease-out" });
  }, [person, other?.id]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    const f = requestAnimationFrame(() => (box.current?.querySelector<HTMLElement>(".pi.cur") ?? box.current?.querySelector<HTMLElement>(".pi"))?.focus());
    return () => { document.removeEventListener("mousedown", down); cancelAnimationFrame(f); };
  }, [open]);

  const toggle = () => {
    if (!open) {
      const r = btn.current?.getBoundingClientRect();
      if (r) setAt({ left: Math.max(8, Math.min(r.left, innerWidth - 300)), top: r.bottom + 6 });
      // Their engines start while the menu is open, so a pick shows fresh jobs sooner.
      people.filter((p) => p.id !== person).slice(0, 3).forEach((p) => preload(p.id));
    }
    setOpen((o) => !o);
  };

  const pick = (id: string) => {
    setOpen(false);
    btn.current?.focus();
    if (id === person) return;
    switchPerson(id);
    setSaid(`Now working as ${people.find((x) => x.id === id)?.name ?? id}`);
  };

  const keys = (e: React.KeyboardEvent) => {
    const items = [...(box.current?.querySelectorAll<HTMLElement>(".pi") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
  };

  return (
    <>
      <button ref={btn} className="person" onClick={toggle} title="Switch person" aria-haspopup="menu" aria-expanded={open}>
        <span className="stack">
          {other && <Avatar id={other.id} name={other.name} className="back" />}
          <Avatar id={person} name={personName} className="front" />
        </span>
        <span className="who">
          <span className="who-in">
            <span className="nm">{personName}</span>
            <span className="small">{updating ? <><i className="sync-dot" />Updating…</> : "Switch person"}</span>
          </span>
        </span>
        <Icon name="down" size="sm" className="chev" />
      </button>
      <span className="sr-only" aria-live="polite">{said}</span>
      {createPortal(
      <div ref={box} className={`pswitch${open ? " on" : ""}`} role="menu" aria-label="Switch person" aria-hidden={!open} onKeyDown={keys} style={{ left: at.left, top: at.top }}>
        <div className="ph">Whose job search?</div>
        {people.map((p) => (
          <button key={p.id} className={`pi${p.id === person ? " cur" : ""}`} role="menuitemradio" aria-checked={p.id === person} tabIndex={open ? 0 : -1}
            onPointerEnter={() => preload(p.id)} onFocus={() => preload(p.id)} onClick={() => pick(p.id)}>
            <Avatar id={p.id} name={p.name} size="lg" />
            <span style={{ minWidth: 0 }}><div className="t">{p.name}</div><div className="s">people/{p.id}</div></span>
            {p.id === person && <Icon name="check" size="sm" className="tick" />}
          </button>
        ))}
        {people.length === 0 && <div className="hint" style={{ padding: "6px 10px" }}>One person. Add a folder under people/ to add more.</div>}
      </div>,
        document.body,
      )}
    </>
  );
}

/* ===== Ctrl K: jump to any screen, job or action ===== */
function Palette({ onClose, go }: { onClose: () => void; go: (p: Page) => void }) {
  const { data } = useApp();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const items = useMemo(() => {
    const pages = (Object.keys(TITLES) as Page["name"][]).filter((k) => !["job", "apply", "editor", "setup"].includes(k)).map((k) => ({ label: TITLES[k], hint: "Go to", run: () => go({ name: k } as Page) }));
    // Tools without a screen of their own in the menu. The LaTeX editor stays on the computer, and the health check starts from More tools.
    if (!isPhone) pages.push({ label: TITLES.editor, hint: "Go to", run: () => go({ name: "editor" }) });
    pages.push({ label: "Health check", hint: "In More tools", run: () => go({ name: "tools" }) });
    const jobs = data.applications.map((a) => ({ label: `${a.company}: ${a.role}`, hint: "Job", run: () => go({ name: "job", n: a.n }) }));
    const all = [...pages, ...jobs];
    const s = q.trim().toLowerCase();
    return (s ? all.filter((i) => i.label.toLowerCase().includes(s)) : all).slice(0, 14);
  }, [q, data, go]);
  useEffect(() => setSel(0), [q]);
  return (
    <div className="scrim sheet-mode on" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="dialog palette" role="dialog" aria-label="Search">
        <div className="row" style={{ padding: "12px 14px", borderBottom: "1px solid var(--hair)" }}>
          <Icon name="find" />
          <input autoFocus className="input" style={{ boxShadow: "none", padding: 0, background: "none" }} placeholder="Search screens and jobs" value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              if (e.key === "Enter") items[sel]?.run();
            }} />
        </div>
        <div style={{ padding: 6, maxHeight: 380, overflowY: "auto" }}>
          {items.map((it, i) => (
            <button key={it.label + i} className={`pi${i === sel ? " cur" : ""}`} style={{ display: "flex", width: "100%", justifyContent: "space-between", padding: "8px 10px", border: 0, borderRadius: 8, background: i === sel ? "var(--brand-soft)" : "none", cursor: "pointer", textAlign: "left" }} onMouseEnter={() => setSel(i)} onClick={it.run}>
              <span>{it.label}</span><span className="hint">{it.hint}</span>
            </button>
          ))}
          {items.length === 0 && <div className="hint" style={{ padding: 12 }}>Nothing matches.</div>}
        </div>
      </div>
    </div>
  );
}
