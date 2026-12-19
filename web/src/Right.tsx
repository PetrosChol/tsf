import { useEffect, useMemo, useState } from "react";
import { money, parseDiff } from "./feed";
import { useStore } from "./store";
import type { PendingAsk, Run } from "./types";
import { hhmm } from "./ui";

export function RightPanels({ run }: { run?: Run }) {
  return (
    <aside className="right" aria-label="decisions and usage">
      <NeedsYou run={run} />
      {run && <Usage run={run} />}
      {run && <Changes run={run} />}
    </aside>
  );
}

const GATE_TEXT: Partial<Record<Run["state"], string>> = {
  awaiting_answers: "The foreman asked questions. Answer them below the conversation.",
  plan_proposed: "Gate 1: approve the plan, or ask for changes. Nothing is built before you approve.",
  awaiting_land:
    "Gate 2: review the report and the diff, then approve the commit or reject it. Nothing is pushed.",
  paused: "The run is paused. Resume it when you're ready, or stop it.",
};

function NeedsYou({ run }: { run?: Run }) {
  const { state } = useStore();
  const asks = state.snap?.asks ?? [];
  const gate = run ? GATE_TEXT[run.state] : undefined;
  const waiting = (state.snap?.runs ?? []).filter((r) => r.id !== run?.id && GATE_TEXT[r.state]);
  if (!asks.length && !gate && !waiting.length)
    return (
      <section className="glass panel">
        <h2>
          Needs you <small>nothing right now</small>
        </h2>
        <p className="note">Tool approvals, questions and both gates show up here.</p>
      </section>
    );
  return (
    <section className="glass panel needs" data-testid="needs-you">
      <h2>
        Needs you
        <span className="pill needs">{asks.length ? "permission" : "decision"}</span>
      </h2>
      {asks.map((a) => (
        <Ask key={a.id} ask={a} />
      ))}
      {gate && <p>{gate}</p>}
      {waiting.map((r) => (
        <WaitingRun key={r.id} id={r.id} title={r.title ?? r.task} state={r.state} />
      ))}
    </section>
  );
}

function WaitingRun({ id, title, state }: { id: string; title: string; state: Run["state"] }) {
  const { dispatch } = useStore();
  return (
    <p>
      <button type="button" className="linkish" onClick={() => dispatch({ type: "select", id })}>
        {title}
      </button>{" "}
      — {state.replace("_", " ")}
    </p>
  );
}

function Ask({ ask }: { ask: PendingAsk }) {
  const { api, act } = useStore();
  const [why, setWhy] = useState<string | null>(null);
  const cmd = typeof ask.input.command === "string" ? ask.input.command : JSON.stringify(ask.input);
  const answer = (allow: boolean, note?: string) =>
    act(() => api.post(`/api/asks/${ask.id}`, { allow, note }));
  return (
    <div className="ask" data-testid="ask">
      <p>
        {ask.role[0]?.toUpperCase()}
        {ask.role.slice(1)} wants to use <b>{ask.tool}</b> · {hhmm(ask.at)}
      </p>
      <div className="cmd mono">{cmd}</div>
      <p>{ask.reason}. The agent waits until you answer.</p>
      <div className="actions">
        {why !== null && (
          <input
            placeholder="tell it why (it reads this)"
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
        )}
        <button type="button" className="b" onClick={() => answer(false)}>
          Deny
        </button>
        <button
          type="button"
          className="b"
          onClick={() => (why === null ? setWhy("") : answer(false, why || undefined))}
        >
          {why === null ? "Deny + tell why" : "Send denial"}
        </button>
        <button type="button" className="b pri" onClick={() => answer(true)}>
          Allow once
        </button>
      </div>
    </div>
  );
}

function Usage({ run }: { run: Run }) {
  const { state } = useStore();
  const p = state.snap?.profile;
  const cap = p?.ok ? p.limits.runBudgetUsd : undefined;
  const pct = cap ? Math.min(100, (run.usage.totalUsd / cap) * 100) : 0;
  const fake = run.usage.fake || state.snap?.mode === "fake";
  const limits = state.snap?.rateLimits ?? [];
  return (
    <section className="glass panel" data-testid="usage">
      <h2>
        Usage this run <small>{fake ? "simulated" : "estimate"}</small>
      </h2>
      {Object.entries(run.usage.byModel).map(([model, u]) => (
        <div className="kv" key={model}>
          <span>{model}</span>
          <b>{kTok(u.inputTokens + u.outputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens)}</b>
        </div>
      ))}
      {Object.entries(run.usage.byRole).map(([role, usd]) => (
        <div className="kv" key={role}>
          <span className="faint">{role}</span>
          <span>{money(usd ?? 0)}</span>
        </div>
      ))}
      <div className="bar">
        <i className={pct > 80 ? "hot" : ""} style={{ width: `${pct}%` }} />
      </div>
      <div className="kv">
        <span>Estimated cost vs run cap</span>
        <b>
          {money(run.usage.totalUsd)} / {cap !== undefined ? money(cap) : "?"}
        </b>
      </div>
      {limits.length > 0 ? (
        limits.map((l) => (
          <div className="kv" key={String(l.type)}>
            <span>{String(l.type).replace("_", "-")} window</span>
            <b>
              {typeof l.utilization === "number"
                ? `${Math.round(l.utilization * 100)}% used`
                : String(l.status)}
              {typeof l.resetsAt === "number"
                ? ` · resets ${new Date(l.resetsAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : ""}
            </b>
          </div>
        ))
      ) : (
        <p className="note">
          {fake
            ? "Fake agent: no model is called, nothing is spent."
            : "Plan limits are shared with claude.ai. Check /usage for the 5-hour and weekly bars."}
        </p>
      )}
      <p className="note">Client-side estimates from the SDK, never a bill.</p>
    </section>
  );
}

function Changes({ run }: { run: Run }) {
  const { api, state } = useStore();
  const events = state.events[run.id] ?? [];
  const final = [...events].reverse().find((e) => e.kind === "final_diff");
  const [patch, setPatch] = useState("");
  useEffect(() => {
    if (final)
      api
        .text(`/api/runs/${run.id}/diff`)
        .then(setPatch)
        .catch(() => setPatch(""));
  }, [api, run.id, final]);
  const files = useMemo(() => parseDiff(patch), [patch]);
  return (
    <section className="glass panel" data-testid="changes">
      <h2>
        Changes <small>{final ? `diff ${String(final.hash).slice(0, 8)}` : "worktree"}</small>
      </h2>
      {files.length ? (
        files.map((f) => (
          <div className="kv" key={f.path}>
            <span className="mono">{f.path}</span>
            <span>
              <span className="add">+{f.added}</span>{" "}
              <span className="del">{f.removed ? `−${f.removed}` : ""}</span>
            </span>
          </div>
        ))
      ) : run.plan?.filesLikelyTouched.length ? (
        <>
          <p className="note">Planned (the real diff appears once checks and review pass):</p>
          {run.plan.filesLikelyTouched.map((f) => (
            <div className="kv" key={f}>
              <span className="mono faint">{f}</span>
            </div>
          ))}
        </>
      ) : (
        <p className="note">Nothing yet.</p>
      )}
    </section>
  );
}

const kTok = (n: number) => (n < 1000 ? `${n} tok` : `${Math.round(n / 1000)}k tok`);
