// Choosing the AI assistant: what each one needs, then install it, sign in and test it, in
// that order. Used in Setup and Help.
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { latexNow } from "../engine";
import { store } from "../state";
import { Icon } from "../icons";
import { AGENTS, ByHand, openSetup, type AgentId, type Tools } from "./Installs";
import { plainError } from "./notify";
import { aiProblem } from "./ai-errors";

type Test = { state: "" | "busy" | "ok" | "bad"; said?: string };

export function AiChoice({ person, tools, onReady }: { person: string; tools: Tools | null; onReady?: (ok: boolean) => void }) {
  const [id, setId] = useState<AgentId | null>(() => { const c = store.get<string>("cli", ""); return AGENTS.some((a) => a.id === c) ? (c as AgentId) : null; });
  const [test, setTest] = useState<Test>({ state: "" });
  // One that is installed already is the likely choice.
  useEffect(() => { if (!id && tools) { const have = AGENTS.find((a) => tools[a.id]); if (have) choose(have.id); } }, [tools]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (x: AgentId) => { setId(x); store.set("cli", x); setTest({ state: "" }); onReady?.(false); };
  const agent = AGENTS.find((a) => a.id === id);
  const installed = !!agent && !!tools?.[agent.id];

  const run = async () => {
    if (!agent) return;
    setTest({ state: "busy" });
    try {
      const r = await latexNow<{ ok: boolean; said: string }>(person, { action: "ai-check", cli: agent.id });
      setTest({ state: r.ok ? "ok" : "bad", said: r.said });
      onReady?.(r.ok);
    } catch (e) { setTest({ state: "bad", said: plainError(e) }); onReady?.(false); }
  };

  return (
    <div className="ai-choice">
      <div className="ai-cards" role="radiogroup" aria-label="AI assistant">
        {AGENTS.map((a) => (
          <label key={a.id} className={`choice${a.id === id ? " on" : ""}`}>
            <input type="radio" name="ai" className="sr-only" checked={a.id === id} onChange={() => choose(a.id)} />
            <span className="radio" />
            <span className="ai-what"><b>{a.name}</b><span className="ai-tag">{a.needs}</span><span className="small">{a.about}</span>{tools?.[a.id] && <span className="small" style={{ color: "var(--ok)" }}>Installed</span>}</span>
          </label>
        ))}
      </div>
      {agent && (
        <ol className="ai-steps">
          <li className={installed ? "done" : ""}>
            <div><b>Install {agent.name}</b><span className="small">{!tools ? "Checking…" : installed ? "Done." : "A window opens and installs it. This page notices when it is finished."}</span>{tools && !installed && <ByHand kind={`install-${agent.id}`} />}</div>
            {tools && !installed && <button type="button" className="btn primary" onClick={() => openSetup(`install-${agent.id}`)}>Install</button>}
          </li>
          <li className={test.state === "ok" ? "done" : ""}>
            <div><b>Sign in</b><span className="small">{agent.signIn}</span>{installed && <ByHand kind={`login-${agent.id}`} />}</div>
            <button type="button" className={`btn${installed && test.state !== "ok" ? " primary" : ""}`} disabled={!installed} onClick={() => openSetup(`login-${agent.id}`)}>Sign in</button>
          </li>
          <li className={test.state === "ok" ? "done" : ""}>
            <div><b>Test it</b>
              <span className="small" role="status">{test.state === "busy" ? "Asking it a one-word question. This can take a minute…" : test.state === "ok" ? `${agent.name} answered. You're ready.` : test.state === "bad" ? aiProblem(test.said) ? test.said : `It didn't answer as expected. Sign in again, then test once more.${test.said ? ` It said: ${test.said}` : ""}` : "Checks that Job Desk can use it."}</span></div>
            <button type="button" className="btn" disabled={!installed || test.state === "busy"} onClick={run}>{test.state === "busy" ? <><Icon name="loader" size="sm" className="spin" />Testing</> : "Test it"}</button>
          </li>
        </ol>
      )}
      <p className="small">Job Desk also works with Kimi, OpenCode, GitHub Copilot CLI, Qwen, Grok and others. Install one yourself and it appears in <b>Settings</b>, under AI assistant. <button type="button" className="link-btn" onClick={() => openUrl("https://github.com/akashsaladi/JobDesk#choose-an-ai-assistant")}>See the list</button></p>
    </div>
  );
}
