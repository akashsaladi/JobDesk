// Home: deadlines coming up, and old applications that could be closed.
import { useState } from "react";
import { Icon } from "../../icons";
import { useApp } from "../../state";
import { useUpkeep, STALE_DAYS } from "../../tracker";
import { Deadlines, StaleDialog } from "./Upkeep";
import "./tracker.css";

export function HomeUpkeep() {
  const { person, data, fresh, go } = useApp();
  const u = useUpkeep(person, data.applications, fresh);
  const [ask, setAsk] = useState(false);
  const stale = u.stale?.candidates.length ?? 0;
  return (
    <>
      <Deadlines closing={u.closing} max={3} more={() => go({ name: "jobs" })} onOpen={(n) => go({ name: "job", n })} />
      {stale > 0 && (
        <div className="card tk-stale fade-in">
          <div className="row between" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 12 }}>
              <div className="badge b-warn" style={{ margin: 0, width: 40, height: 40 }}><Icon name="history" /></div>
              <div><b>{stale} {stale === 1 ? "application has" : "applications have"} had no reply for {STALE_DAYS}+ days</b>
                <div className="small">Close them to keep your list and follow-ups focused on what's still moving.</div></div>
            </div>
            <button className="btn" onClick={() => setAsk(true)}>Review</button>
          </div>
        </div>
      )}
      <StaleDialog open={ask} onClose={() => setAsk(false)} />
    </>
  );
}
