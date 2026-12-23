// "Companies you follow": the list "Scan my companies" reads (tracked_companies and
// job_boards in the person's portals.yml). Add a company by name or careers link,
// switch one off for a while, or remove it. Also switches the India job sites on.
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../icons";
import { Dialog } from "./bits";
import { notify, fail } from "./notify";
import { addCompany, followList, lookupCompany, setBoard, setFollowed, unfollow, type BoardId, type FollowList, type Followed, type LookupHit } from "../find";
import "./find.css";
import { directory } from "../find";
import { useApp } from "../state";
import { openUrl } from "@tauri-apps/plugin-opener";

type Row = Followed & { list: "tracked_companies" | "job_boards" };
const INDIA: { id: BoardId; text: string }[] = [
  { id: "internshala", text: "Jobs for freshers and students across India (not its internships)" },
  { id: "instahyre", text: "Tech jobs at Indian companies" },
  { id: "wellfound", text: "Jobs at startups, in India" },
];
const INDIA_PROVIDERS = new Set(["internshala", "instahyre", "wellfound"]);
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

export function CompaniesDialog({ open, onClose, person, onChanged }: { open: boolean; onClose: () => void; person: string; onChanged: () => void }) {
  const [list, setList] = useState<FollowList | null>(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"on" | "off" | "all">("all");
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState("");
  const [add, setAdd] = useState("");
  const [found, setFound] = useState<{ name: string; kind: "name" | "link"; hits: LookupHit[] } | null>(null);
  const [addErr, setAddErr] = useState("");
  const { data, go } = useApp();
  const [detail, setDetail] = useState<LookupHit | null>(null);
  const [browse, setBrowse] = useState(false);
  const [term, setTerm] = useState("");
  const [offset, setOffset] = useState(0);
  const [results, setResults] = useState<{ total: number; hits: LookupHit[] } | null>(null);
  const [directoryError, setDirectoryError] = useState(false);
  // Taken once each time the directory opens: new jobs arriving must not reorder the pages
  // under someone reading them.
  const suggested = useMemo(() => [...new Set(data.inbox.filter(j => !j.done).map(j => j.company).filter(Boolean))].slice(0, 300), [open, browse, person]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !browse) return;
    let active = true;
    setResults(null);
    setDirectoryError(false);
    const timer = setTimeout(() => {
      directory(person, term, suggested, offset).then(r => {
        if (active) setResults(r);
      }).catch(() => { if (active) setDirectoryError(true); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [open, browse, term, suggested, offset, person]);

  useEffect(() => {
    if (!open) return;
    followList(person).then(setList).catch((e) => fail("Could not read your company list", e));
  }, [open, person]);

  const rows = useMemo<Row[]>(() => !list ? [] : [
    ...list.companies.map((c) => ({ ...c, list: "tracked_companies" as const })),
    ...list.boards.filter((b) => !INDIA_PROVIDERS.has(b.provider.toLowerCase())).map((b) => ({ ...b, list: "job_boards" as const })),
  ], [list]);
  const s = q.trim().toLowerCase();
  const shown = rows.filter((r) => (show === "all" || (show === "on") === r.on) && (!s || `${r.name} ${r.url}`.toLowerCase().includes(s)));
  const onCount = rows.filter((r) => r.on).length;

  // Each change answers with the fresh list, so the screen always shows the file as it is.
  const change = async (key: string, f: () => Promise<FollowList>, done?: string) => {
    setBusy(key);
    try { setList(await f()); onChanged(); if (done) notify({ type: "ok", title: done, dur: 4000 }); }
    catch (e) { fail("Could not change your company list", e); }
    finally { setBusy(""); setConfirm(""); }
  };

  const look = async () => {
    const v = add.trim();
    setAddErr(""); setFound(null);
    if (!v) { setAddErr("Type a company name or paste its careers page link."); return; }
    setBusy("lookup");
    try {
      const r = await lookupCompany(person, v);
      setFound(r);
      if (!r.hits.length) setAddErr(r.kind === "link"
        ? "Job Desk can't read jobs from that page by itself. Try the company's name, or a link to its jobs on Greenhouse, Lever, Ashby, Workday or a similar site."
        : `Couldn't find ${r.name} on Greenhouse, Lever or Ashby. Paste the link to its careers page instead.`);
    } catch (e) { setAddErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  };
  const toggleCompany = (row: Row) => change(`${row.list}:${row.index}`,
    () => setFollowed(person, row.list, row, !row.on),
    `${row.on ? "Unfollowed" : "Following"} ${row.name}`);

  const follow = (h: LookupHit) => change("add", async () => {
    const r = await addCompany(person, h.name, h.url);
    if (r.already) notify({ type: "info", title: `${h.name} is already in your list`, desc: "It is switched on.", dur: 5000 });
    else notify({ type: "ok", title: `Now following ${h.name}`, desc: "Its jobs come in with your next scan.", dur: 5000 });
    setAdd(""); setFound(null); setQ(""); setShow("all");
    return r;
  });

  if (detail) {
    const saved = rows.find(r => r.url === detail.url);
    const matches = (name: string) => name.trim().toLowerCase() === detail.name.trim().toLowerCase();
    const inbox = data.inbox.filter(j => !j.done && matches(j.company));
    const tracked = data.applications.filter(j => matches(j.company));
    return <Dialog open={open} onClose={() => setDetail(null)} label={detail.name} wide>
      <button className="btn ghost" onClick={() => setDetail(null)}>← Companies</button>
      <h2 className="co-head">{detail.name}</h2>
      <p className="small" style={{ overflowWrap: "anywhere" }}>{detail.ats} · {detail.url}</p>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary" disabled={!!busy || !list} onClick={() => saved ? toggleCompany(saved) : follow(detail)}>
          {saved?.on ? "Unfollow" : "Follow"}
        </button>
        {detail.url.startsWith("https://") && <button className="btn" onClick={() => openUrl(detail.url).catch(e => fail("Could not open careers page", e))}>Careers page ↗</button>}
      </div>
      <h3 className="co-head">Inbox ({inbox.length})</h3>
      {inbox.map(j => <p key={j.url}>{j.role} · {j.location}</p>)}
      <h3 className="co-head">My jobs ({tracked.length})</h3>
      {tracked.map(j => <div key={j.n}><button className="link-btn" onClick={() => go({ name: "job", n: j.n })}>{j.role} · {j.status}</button></div>)}
      {!inbox.length && !tracked.length && <p className="small">Follow this company and run a scan to find matching openings.</p>}
    </Dialog>;
  }

  return (
    <Dialog open={open} onClose={onClose} label="Companies you follow" wide>
      <div className="row between"><h2 style={{ margin: 0 }}>Companies you follow</h2><button className="btn ghost" onClick={onClose} title="Close"><Icon name="x" size="sm" /></button></div>
      <p className="small">"Scan my companies" reads the career pages of every company that is switched on here.</p>
      <div className="seg">
        <button className={!browse ? "on" : ""} onClick={() => setBrowse(false)}>My companies</button>
        <button className={browse ? "on" : ""} onClick={() => setBrowse(true)}>Discover companies</button>
      </div>
      {browse ? <>
        <p className="small">Companies from your inbox appear first, followed by popular employers. Search by name or platform.</p>
        <input className="input" placeholder="Search the employer directory" value={term}
          onChange={e => { setTerm(e.target.value); setOffset(0); }} />
        {directoryError ? <p role="alert">Could not read the employer directory.</p> : !results ? <p>Loading directory…</p> : <>
          <div className="row between co-head">
            <span>{results.total.toLocaleString()} boards</span>
            <button className="btn" disabled={!offset} onClick={() => setOffset(offset - 30)}>Previous</button>
            <button className="btn" disabled={offset + 30 >= results.total} onClick={() => setOffset(offset + 30)}>Next</button>
          </div>
          <div key={offset} className="list co-list">
            {results.hits.map(h => {
              const saved = rows.find(r => r.url === h.url);
              return <div key={h.url} className="item co-row">
                <Icon name="building" />
                <div><button className="link-btn" onClick={() => setDetail(h)}>{h.name}</button><div className="small">{h.ats}</div></div>
                <button className="btn" disabled={!!busy || !list} onClick={() => saved ? toggleCompany(saved) : follow(h)}>{saved?.on ? "Unfollow" : "Follow"}</button>
              </div>;
            })}
          </div>
        </>}
        <button className="btn ghost" onClick={() => { setBrowse(false); setAdd(term); }}>Look up a live board, including Eightfold</button>
      </> : <>

      <div className="fld" style={{ marginTop: 12 }}>
        <span className="fld-label">Follow a company</span>
        <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); look(); }}>
          <input className="input" disabled={!!busy} placeholder="Company name, or a link to its careers page" value={add} onChange={(e) => { setAdd(e.target.value); setAddErr(""); setFound(null); }} aria-invalid={!!addErr || undefined} />
          <button className="btn" type="submit" disabled={!!busy}>{busy === "lookup" ? "Looking…" : "Look up"}</button>
        </form>
        {addErr ? <span className="fld-err" role="alert">{addErr}</span>
          : <span className="fld-hint">{busy === "lookup" ? "Checking saved companies and live job boards…" : "Search Greenhouse, Lever, Ashby and Eightfold by name or paste the employer’s careers URL."}</span>}
      </div>
      {found && found.hits.length > 0 && (
        <div className="list" style={{ marginTop: 8 }}>
          {found.hits.slice(0, 5).map((h) => {
            const saved = rows.find((row) => row.url === h.url);
            return (
            <div key={h.url} className="item act co-row">
              <Icon name="building" />
              <div style={{ minWidth: 0 }}><div className="t">{h.name}</div><div className="s">{h.ats}{h.jobs != null ? ` · ${h.jobs} open ${h.jobs === 1 ? "job" : "jobs"} now` : ""} · {hostOf(h.url)}{h.url.replace(/^https?:\/\/[^/]+/i, "")}</div></div>
              <button className="btn primary" disabled={!!busy} onClick={() => saved ? toggleCompany(saved) : follow(h)}>
                {saved?.on ? "Unfollow" : "Follow"}
              </button>
            </div>
            );
          })}
        </div>
      )}

      <h3 className="co-head">Job sites in India</h3>
      <div className="list">
        {INDIA.map(({ id, text }) => {
          const b = list?.india[id];
          return (
            <div key={id} className="item act co-row">
              <Icon name="flag" />
              <div style={{ minWidth: 0 }}><div className="t">{b?.name ?? id}</div><div className="s">{text}</div></div>
              <button className={`toggle${b?.on ? "" : " off"}`} role="switch" aria-checked={!!b?.on} aria-label={`Scan ${b?.name ?? id}`} disabled={!list || !!busy}
                onClick={() => change(id, () => setBoard(person, id, !b?.on))} />
            </div>
          );
        })}
      </div>

      <div className="row between co-head">
        <h3 style={{ margin: 0, whiteSpace: "nowrap" }}>Your companies <span className="small">{onCount} on</span></h3>
        <div className="row" style={{ gap: 8 }}>
          <div className="seg">
            <button className={show === "on" ? "on" : ""} onClick={() => setShow("on")}>On</button>
            <button className={show === "off" ? "on" : ""} onClick={() => setShow("off")}>Off</button>
            <button className={show === "all" ? "on" : ""} onClick={() => setShow("all")}>All</button>
          </div>
          <input className="input search-in" placeholder="Search your list" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {!list ? <div className="small">Reading your list…</div>
        : list.missing ? <div className="small">This person has no company list yet. Finish setting up first.</div>
        : shown.length === 0 ? <div className="small" style={{ padding: "10px 0" }}>{s ? "No company in your list matches." : show === "off" ? "Every company is switched on." : "No companies are switched on."}</div>
        : <div className="list co-list">
            {shown.map((r) => {
              const key = `${r.list}:${r.index}`;
              return (
                <div key={key} className="item act co-row">
                  <Icon name={r.list === "job_boards" ? "list" : "building"} />
                  <div style={{ minWidth: 0 }}><button className="link-btn" onClick={() => setDetail({ name: r.name, url: r.url, ats: r.provider || hostOf(r.url), jobs: null })}>{r.name}</button><div className="s">{r.url ? hostOf(r.url) : r.provider}</div></div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn ghost" aria-pressed={r.on} aria-label={`${r.on ? "Unfollow" : "Follow"} ${r.name}`} title={r.on ? "Switched on: scanned" : "Switched off: not scanned"} disabled={!!busy}
                      onClick={() => toggleCompany(r)}>{r.on ? "Unfollow" : "Follow"}</button>
                    {confirm === key
                      ? <button className="btn danger-soft" disabled={!!busy} onClick={() => change(key, () => unfollow(person, r.list, r), `Removed ${r.name}`)}>Remove?</button>
                      : <button className="btn ghost" title="Remove from your list" onClick={() => { setConfirm(key); setTimeout(() => setConfirm((c) => (c === key ? "" : c)), 6000); }}><Icon name="x" size="sm" /></button>}
                  </div>
                </div>
              );
            })}
          </div>}
      </>}
    </Dialog>
  );
}
