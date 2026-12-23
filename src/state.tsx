// App-wide state: where career-ops is, who is searching, and their jobs.
// The last-known job list is kept per person so the window paints instantly,
// then the engine's fresh answer replaces it about a second later.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { call, getRoot, setRoot as setEngineRoot } from "./engine";
import { isPhone, joinPath } from "./os";
import { onConnected, saveForLater, usePhone, withWaiting } from "./phone";

export type Application = {
  n: string; date: string; company: string; role: string; location?: string; score: string; status: string;
  pdf: string; report: string; notes: string; url: string; applyLink?: string; followUp?: string; via?: string;
};
export type InboxJob = { url: string; company: string; role: string; location?: string; compensation?: string; done: boolean; postedAt?: string };
export type Person = { id: string; name: string; ready?: boolean };

type Data = { applications: Application[]; inbox: InboxJob[] };
type Ctx = {
  root: string; setRoot: (r: string) => Promise<boolean>;
  people: Person[]; person: string; personName: string; switchPerson: (id: string) => void; reloadPeople: () => Promise<void>;
  /** Start someone's engine and read their jobs ahead of a switch (cheap to call often). */
  preload: (id: string) => void;
  data: Data; loading: boolean; fresh: boolean; refresh: () => Promise<void>;
  page: Page; go: (p: Page) => void; back: () => void; canBack: boolean;
};
export type Page =
  | { name: "home" | "find" | "jobs" | "followups" | "prep" | "shelf" | "insights" | "me" | "tools" | "files" | "settings" | "setup" }
  | { name: "job"; n: string }
  | { name: "apply"; n: string }
  | { name: "editor"; file?: string; n?: string };

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem("jd." + k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem("jd." + k, JSON.stringify(v)); } catch { /* full */ } },
};
export { store };

const EMPTY: Data = { applications: [], inbox: [] };

// Pipeline reads. Each person has a counter so an older answer never replaces a newer
// one, and a switch can pick up a read that a preload already started.
const seqs = new Map<string, number>();
const inflight = new Map<string, { seq: number; p: Promise<Data | null> }>();
const loadedAt = new Map<string, number>();

function readPipeline(who: string, reuse: boolean): Promise<Data | null> {
  const cur = inflight.get(who);
  if (reuse && cur) return cur.p;
  const seq = (seqs.get(who) ?? 0) + 1;
  seqs.set(who, seq);
  const root = getRoot();
  const p = call<{ applications: Application[]; inbox: InboxJob[] }>(who, "pipeline")
    .then((r) => {
      // A newer read for this person is on its way, or the data folder changed.
      if (seqs.get(who) !== seq || getRoot() !== root) return null;
      const d = { applications: withWaiting(who, r.applications ?? []), inbox: r.inbox ?? [] };
      store.set(`data.${who}`, d);
      loadedAt.set(who, Date.now());
      return d;
    })
    .finally(() => { if (inflight.get(who)?.seq === seq) inflight.delete(who); });
  inflight.set(who, { seq, p });
  return p;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [root, setRootState] = useState<string>(() => store.get("root", ""));
  const [people, setPeople] = useState<Person[]>(() => store.get("people", []));
  const [person, setPerson] = useState<string>(() => store.get("person", ""));
  const [data, setData] = useState<Data>(() => store.get(`data.${store.get("person", "")}`, EMPTY));
  const [loading, setLoading] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [history, setHistory] = useState<Page[]>([{ name: root ? "home" : "setup" }]);
  const page = history[history.length - 1];
  const personRef = useRef(person);
  personRef.current = person;

  const go = useCallback((p: Page) => setHistory((h) => (JSON.stringify(h[h.length - 1]) === JSON.stringify(p) ? h : [...h.slice(-30), p])), []);
  const back = useCallback(() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)), []);

  // reuse: a switch can take a read a preload already has on its way. A refresh after a
  // change always reads again.
  const load = useCallback(async (reuse: boolean) => {
    if (!root) return;
    const who = personRef.current;
    setLoading(true);
    try {
      const d = await readPipeline(who, reuse);
      if (d && personRef.current === who) { setData(d); setFresh(true); } // null: a newer read wins
    } finally {
      // Keep the indicator while a newer read for this person is still out.
      if (personRef.current === who && !inflight.has(who)) setLoading(false);
    }
  }, [root]);
  const refresh = useCallback(() => load(false), [load]);

  const preload = useCallback((id: string) => {
    if (!root || id === personRef.current || inflight.has(id)) return;
    if (Date.now() - (loadedAt.get(id) ?? 0) < 20_000) return;
    readPipeline(id, true).catch(() => {});
  }, [root]);

  // Show someone else's jobs right away from the cache, then read them fresh.
  const applyPerson = useCallback((id: string, toHome: boolean) => {
    personRef.current = id;
    setPerson(id); store.set("person", id);
    setData(store.get(`data.${id}`, EMPTY));
    setFresh(Date.now() - (loadedAt.get(id) ?? 0) < 60_000);
    if (toHome) setHistory([{ name: "home" }]);
    load(true).catch(() => {});
  }, [load]);

  const reloadPeople = useCallback(async () => {
    if (!root) return;
    // Read straight from the data folder: no engine has to start for this.
    const list = await invoke<Person[]>("list_people", { root });
    if (!list.length) {
      // Nobody here, but the data the app used before is still on disk: go back to it
      // instead of asking to start from scratch.
      const prev = isPhone ? null : await invoke<string | null>("guess_root").catch(() => null);
      if (prev && prev !== root && (await invoke<Person[]>("list_people", { root: prev })).length && (await invoke<boolean>("check_root", { root: prev }))) {
        setEngineRoot(prev); setRootState(prev); store.set("root", prev);
        setHistory([{ name: "home" }]);
        return;
      }
    }
    setPeople(list); store.set("people", list);
    // A data folder with nobody in it yet: finish setup first.
    if (!list.length && !isPhone) setHistory([{ name: "setup" }]);
    // The saved person is gone (or none yet): move to the first one, with their own jobs.
    if (list.length && !list.some((p) => p.id === personRef.current)) applyPerson(list[0].id, false);
  }, [root, applyPerson]);

  const setRoot = useCallback(async (r: string) => {
    // A phone uses the folder its computer uses.
    const ok = isPhone || await invoke<boolean>("check_root", { root: r });
    if (!ok) return false;
    setEngineRoot(r); setRootState(r); store.set("root", r);
    return true;
  }, []);

  // On launch: hand the folder to the engine, then load people and jobs.
  useEffect(() => {
    if (!root) return;
    setEngineRoot(root);
    if (!isPhone) invoke("check_root", { root }).catch(() => {});
    const before = personRef.current;
    if (before) refresh().catch(() => {});
    reloadPeople().catch(() => {}).finally(() => {
      // Nobody was picked yet and the list didn't pick anyone either: load the folder itself.
      if (!before && personRef.current === before) refresh().catch(() => {});
    });
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps

  // Someone's jobs or files changed on disk while a phone was connected, on either side.
  useEffect(() => {
    let t = 0;
    const off = listen<string>("changed", ({ payload }) => {
      if (payload !== personRef.current) return;
      clearTimeout(t);
      t = window.setTimeout(() => refresh().catch(() => {}), 400);
    });
    return () => { clearTimeout(t); off.then((f) => f()); };
  }, [refresh]);

  // On a phone: read again when the computer is back, and use the folder it uses.
  const computer = usePhone();
  useEffect(() => { if (isPhone && computer.root && computer.root !== root) setRoot(computer.root); }, [computer.root, root, setRoot]);
  useEffect(() => (isPhone ? onConnected(() => { refresh().catch(() => {}); reloadPeople().catch(() => {}); }) : undefined), [refresh, reloadPeople]);

  const switchPerson = useCallback((id: string) => {
    if (id === personRef.current) return;
    applyPerson(id, true);
  }, [applyPerson]);

  const personName = people.find((p) => p.id === person)?.name ?? (person || "Me");

  // Then keep a copy of this person's jobs for later, once the list has settled.
  useEffect(() => {
    if (!isPhone || !computer.connected || !fresh) return;
    const t = setTimeout(() => saveForLater(person, data.applications, (a) => resumeName(personName, a.company, a.role)), 3000);
    return () => clearTimeout(t);
  }, [computer.connected, fresh, person, personName, data]);

  const value = useMemo<Ctx>(() => ({
    root, setRoot, people, person, personName, switchPerson, reloadPeople, preload,
    data, loading, fresh, refresh, page, go, back, canBack: history.length > 1,
  }), [root, setRoot, people, person, personName, switchPerson, reloadPeople, preload, data, loading, fresh, refresh, page, go, back, history.length]);

  return <C.Provider value={value}>{children}</C.Provider>;
}

/* Small helpers used by many screens */
export const scoreOf = (s: string) => { const m = /([\d.]+)\s*\/\s*5/.exec(s || ""); return m ? Number(m[1]) : null; };
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
export const reportNum = (a: Application) => /\[(\d+)\]/.exec(a.report || "")?.[1] ?? null;
export const hasPdf = (a: Application) => /✅/.test(a.pdf || "");
const PALETTE = [["#1E5F74", "#4FA3B8"], ["#7A4FB8", "#B48CE6"], ["#B8602E", "#E8A06A"], ["#2E7D4F", "#6CC28F"], ["#B03A5B", "#E57C98"], ["#3A5FB0", "#7C9BE5"]];
export function colorsFor(id: string) {
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
export const fileSafe = (s: string) => s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_");
/** A person's data folder, the same rule the native side uses when it starts their engine. */
export const dataRootOf = (root: string, person: string) => (person ? joinPath(root, "people", person) : root);
/** The tailored-resume file name for a job: Full_Name_Company_Role_Resume. */
export const resumeName = (personName: string, company: string, role: string) => fileSafe(`${personName} ${company} ${role} Resume`).slice(0, 110);
