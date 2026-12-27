// Job page extras: the job's status history, and removing it from the list.
import { useEffect, useState } from "react";
import { Icon } from "../../icons";
import { useApp, type Application } from "../../state";
import { call, lib } from "../../engine";
import { Dialog, statusLabel } from "../../ui/bits";
import { notify, fail } from "../../ui/notify";
import { forgetUpkeep } from "../../tracker";
import { niceDate } from "../../dates";
import "./tracker.css";

type LogRow = { num: number; date: string; from: string; to: string; source: string; note: string };

const BY: Record<string, string> = {
  "close-stale": "closed for no reply", "reply-watch": "from a reply email", manual: "by hand",
  correction: "corrected", backfill: "filled in later", "dedup-tracker": "merged with a duplicate",
};

export function JobExtras({ a }: { a: Application }) {
  const { person, refresh, go } = useApp();
  const [log, setLog] = useState<LogRow[] | null>(null);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    lib<LogRow[]>(person, "career-ops", "readStatusLog")
      .then((rows) => live && setLog((rows ?? []).filter((r) => String(r.num) === a.n).sort((x, y) => x.date.localeCompare(y.date))))
      .catch(() => live && setLog([]));
    return () => { live = false; };
  }, [person, a.n, a.status]);

  const remove = async () => {
    setBusy(true);
    try {
      await call(person, "tracker/delete", { method: "POST", body: { n: a.n } });
      setAsk(false);
      forgetUpkeep(person);
      go({ name: "jobs" });
      await refresh();
      notify({ type: "ok", title: `Removed ${a.company} from My jobs`, desc: "A backup of your list from just before was kept, in case you need it back.", dur: 8000 });
    } catch (e) { fail("Could not remove it", e); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="card">
        <h2>History</h2>
        <ol className="tk-time">
          <li><span className="tk-dot" /><div><b>Added</b><div className="small">{niceDate(a.date)}</div></div></li>
          {(log ?? []).map((r, i) => (
            <li key={i}><span className="tk-dot" /><div>
              <b>{r.to === "-" ? "Change undone" : statusLabel(r.to)}</b>
              <div className="small">{niceDate(r.date)}{r.from && r.from !== "-" ? ` · was ${statusLabel(r.from).toLowerCase()}` : ""}{BY[r.source] ? ` · ${BY[r.source]}` : ""}{r.note ? ` · ${r.note}` : ""}</div>
            </div></li>
          ))}
        </ol>
        {log && log.length === 0 && <div className="small">Status changes show here as you make them.</div>}
      </div>
      <button className="btn ghost full left tk-danger" onClick={() => setAsk(true)}><Icon name="trash" size="sm" />Remove from my list</button>

      <Dialog open={ask} onClose={() => setAsk(false)} kind="alert" label="Remove from my list">
        <div className="badge b-warn"><Icon name="trash" size="lg" /></div>
        <h3>Remove {a.company} from your list?</h3>
        <p>The row for {a.role} is deleted from your tracker. Its fit report and resume files stay in your files. To keep it but stop seeing it as open, use Not for me or Record what happened instead.</p>
        <div className="actions"><button className="btn" onClick={() => setAsk(false)}>Keep it</button>
          <button className="btn primary tk-danger-btn" disabled={busy} onClick={remove}>{busy ? "Removing…" : "Remove"}</button></div>
      </Dialog>
    </>
  );
}
