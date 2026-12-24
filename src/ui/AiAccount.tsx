// Which account the chosen AI assistant is signed in with. Shown on this computer only:
// it isn't saved, and a paired phone never gets it.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { fail } from "./notify";

type Account = { signedIn: boolean; email?: string; plan?: string; note?: string };

export function AiAccount({ cli, name }: { cli: string; name: string }) {
  // undefined: still looking. null: this assistant doesn't say.
  const [acc, setAcc] = useState<Account | null | undefined>(undefined);
  const look = useCallback(() => {
    let live = true;
    invoke<Account | null>("ai_account", { cli }).then((a) => { if (live) setAcc(a); }, () => { if (live) setAcc(null); });
    return () => { live = false; };
  }, [cli]);
  useEffect(() => { setAcc(undefined); return look(); }, [look]);
  // Signing in happens in another window, so look again on the way back from it. Only then:
  // asking starts the assistant's program, which takes a moment.
  const out = acc?.signedIn === false;
  useEffect(() => {
    if (!out) return;
    let stop = () => {};
    const f = () => { stop(); stop = look(); };
    window.addEventListener("focus", f);
    return () => { stop(); window.removeEventListener("focus", f); };
  }, [look, out]);

  const plan = acc?.plan ? `${acc.plan[0].toUpperCase()}${acc.plan.slice(1)} plan` : "";
  return (
    <div className="setting">
      <div><b>Signed in as</b>
        <span className="small" role="status" style={{ overflowWrap: "anywhere" }}>
          {acc === undefined ? "Checking…" : acc === null ? (cli === "antigravity" ? "Antigravity doesn't say which account it uses until it has run once. To see it now, open Antigravity and look at the top of its window." : `${name} doesn't say which account it uses.`)
            : out ? `Not signed in. ${name} needs an account before it can check jobs.`
            : [acc.email ?? (acc.note ? "" : "Signed in, but it doesn't say with which email."), acc.note, plan].filter(Boolean).join(" · ")}
        </span></div>
      {out && cli === "claude" && <button className="btn" onClick={() => invoke("open_setup_terminal", { kind: "login-claude" }).catch((e) => fail("Could not open the sign-in window", e))}>Sign in</button>}
    </div>
  );
}
