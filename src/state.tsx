// App-wide state: where career-ops is, who is searching, and their jobs.
// The last-known job list is kept per person so the window paints instantly,
// then the engine's fresh answer replaces it about a second later.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { call, setRoot as setEngineRoot } from "./engine";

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
  data: Data; loading: boolean; fresh: boolean; refresh: () => Promise<void>;
  page: Page; go: (p: Page) => void; back: () => void; canBack: boolean;
};
export type Page =
  | { name: "home" | "find" | "jobs" | "followups" | "prep" | "shelf" | "insights" | "me" | "tools" | "files" | "settings" | "setup" }
  | { name: "job"; n: string }
  | { name: "editor"; file?: string; n?: string };

const C = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(C);

const store = {
  get: <T,>(k: string, d: T): T => { try { const v = localStorage.getItem("jd." + k); return v == null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem("jd." + k, JSON.stringify(v)); } catch { /* full */ } },
};
export { store };

export function AppProvider({ children }: { children: ReactNode }) {
  const [root, setRootState] = useState<string>(() => store.get("root", ""));
  const [people, setPeople] = useState<Person[]>(() => store.get("people", []));
  const [person, setPerson] = useState<string>(() => store.get("person", ""));
  const [data, setData] = useState<Data>(() => store.get(`data.${store.get("person", "")}`, { applications: [], inbox: [] }));
  const [loading, setLoading] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [history, setHistory] = useState<Page[]>([{ name: root ? "home" : "setup" }]);
  const page = history[history.length - 1];
  const personRef = useRef(person);
  personRef.current = person;

  const go = useCallback((p: Page) => setHistory((h) => (JSON.stringify(h[h.length - 1]) === JSON.stringify(p) ? h : [...h.slice(-30), p])), []);
  const back = useCallback(() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)), []);

  const refresh = useCallback(async () => {
    if (!root) return;
    const who = personRef.current;
    setLoading(true);
    try {
      const r = await call<{ applications: Application[]; inbox: InboxJob[] }>(who, "pipeline");
      if (personRef.current !== who) return; // switched while loading
      const d = { applications: r.applications ?? [], inbox: r.inbox ?? [] };
      setData(d); setFresh(true);
      store.set(`data.${who}`, d);
    } finally {
      if (personRef.current === who) setLoading(false);
    }
  }, [root]);

  const reloadPeople = useCallback(async () => {
    if (!root) return;
    // Read straight from the data folder: no engine has to start for this.
    const list = await invoke<Person[]>("list_people", { root });
    if (!list.length) {
      // Nobody here, but the data the app used before is still on disk: go back to it
      // instead of asking to start from scratch.
      const prev = await invoke<string | null>("guess_root").catch(() => null);
      if (prev && prev !== root && (await invoke<Person[]>("list_people", { root: prev })).length && (await invoke<boolean>("check_root", { root: prev }))) {
        setEngineRoot(prev); setRootState(prev); store.set("root", prev);
        setHistory([{ name: "home" }]);
        return;
      }
    }
    setPeople(list); store.set("people", list);
    // A data folder with nobody in it yet: finish setup first.
    if (!list.length) setHistory([{ name: "setup" }]);
    if (list.length && !list.some((p) => p.id === personRef.current)) {
      setPerson(list[0].id); store.set("person", list[0].id);
    }
  }, [root]);

  const setRoot = useCallback(async (r: string) => {
    const ok = await invoke<boolean>("check_root", { root: r });
    if (!ok) return false;
    setEngineRoot(r); setRootState(r); store.set("root", r);
    return true;
  }, []);

  // On launch: hand the folder to the engine, then load people and jobs.
  useEffect(() => {
    if (!root) return;
    setEngineRoot(root);
    invoke("check_root", { root }).catch(() => {});
    refresh().catch(() => {});
    reloadPeople().catch(() => {});
  }, [root]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchPerson = useCallback((id: string) => {
    if (id === personRef.current) return;
    personRef.current = id;
    setPerson(id); store.set("person", id);
    setFresh(false);
    setData(store.get(`data.${id}`, { applications: [], inbox: [] }));
    setHistory([{ name: "home" }]);
    refresh().catch(() => {});
  }, [refresh]);

  const personName = people.find((p) => p.id === person)?.name ?? (person || "Me");

  const value = useMemo<Ctx>(() => ({
    root, setRoot, people, person, personName, switchPerson, reloadPeople,
    data, loading, fresh, refresh, page, go, back, canBack: history.length > 1,
  }), [root, setRoot, people, person, personName, switchPerson, reloadPeople, data, loading, fresh, refresh, page, go, back, history.length]);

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
export const dataRootOf = (root: string, person: string) => (person ? `${root.replace(/[\\/]+$/, "")}\\people\\${person}` : root);
/** The tailored-resume file name for a job: Full_Name_Company_Role_Resume. */
export const resumeName = (personName: string, company: string, role: string) => fileSafe(`${personName} ${company} ${role} Resume`).slice(0, 110);
