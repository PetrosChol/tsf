import { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { Api, takeToken } from "./api";
import { money, shortStatus } from "./feed";
import { GuardrailsPage, History, Improvements, ProfilePage } from "./Pages";
import { RightPanels } from "./Right";
import { Banner, RunView } from "./RunView";
import { type Ctx, initial, reducer, type Screen, StoreContext, useStore } from "./store";
import type { Run, TraceEvent } from "./types";
import { ago, Pill } from "./ui";

const token = takeToken();
const api = new Api(token ?? "");

export function App() {
  const [state, dispatch] = useReducer(reducer, initial(token ? "connecting" : "no-token"));
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    if (!token) return;
    return api.stream({
      hello: (snap) => {
        dispatch({ type: "hello", snap });
        setEpoch((n) => n + 1);
      },
      message: (m) => dispatch({ type: "msg", m }),
      status: (conn) => dispatch({ type: "conn", conn }),
    });
  }, []);

  // Load the selected run in full (and again after every reconnect).
  const sel = state.selected;
  useEffect(() => {
    if (!sel || epoch === 0) return;
    dispatch({ type: "events", runId: sel, events: [] }); // start capturing live events now
    api.get<Run>(`/api/runs/${sel}`).then(
      (run) => dispatch({ type: "run", run }),
      () => undefined,
    );
    api.get<TraceEvent[]>(`/api/runs/${sel}/events`).then(
      (events) => dispatch({ type: "events", runId: sel, events }),
      () => undefined,
    );
  }, [sel, epoch]);

  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      dispatch({ type: "error", error: null });
      return true;
    } catch (e) {
      dispatch({ type: "error", error: (e as Error).message });
      return false;
    }
  }, []);

  const ctx: Ctx = useMemo(() => ({ state, dispatch, api, act }), [state, act]);

  if (state.conn === "no-token" || state.conn === "unauthorized")
    return (
      <div className="empty" style={{ marginTop: "20vh" }}>
        <h2>
          {state.conn === "no-token"
            ? "Open the console from the link tsf printed"
            : "This link is from an earlier launch"}
        </h2>
        <p>
          Run <span className="mono">npm run tsf -- serve --repo DIR</span> and open the
          <span className="mono"> http://127.0.0.1:7317/#token=…</span> URL it prints. The token is new each
          launch.
        </p>
      </div>
    );

  const run = sel ? state.runs[sel] : undefined;
  const showRight = state.screen === "run";
  return (
    <StoreContext.Provider value={ctx}>
      <div className="shell">
        <Topbar />
        <div className={`app${showRight ? "" : " wide"}`}>
          <Sidebar />
          {state.screen === "run" &&
            (run ? (
              <RunView run={run} />
            ) : (
              <main className="glass main">
                {state.error && <Banner />}
                <div className="empty">
                  <h2>{state.snap ? "No run selected" : "Connecting…"}</h2>
                  <p>
                    Start a run with “New run”: describe the task, answer the foreman's questions, approve the
                    plan, then review the result.
                  </p>
                </div>
              </main>
            ))}
          {state.screen === "history" && <History />}
          {state.screen === "profile" && <ProfilePage />}
          {state.screen === "improvements" && <Improvements />}
          {state.screen === "guardrails" && <GuardrailsPage />}
          {showRight && <RightPanels run={run} />}
        </div>
      </div>
      {state.newRun && <NewRun />}
    </StoreContext.Provider>
  );
}

function Topbar() {
  const { state } = useStore();
  const s = state.snap;
  return (
    <header className="top">
      <div className="brand">
        <div className="logo">ts</div>
        <b>Tiny Software Factory</b>
      </div>
      {s && (
        <div className="repo">
          <span className="mono" title={s.repo}>
            {shortPath(s.repo)}
          </span>
          <small>
            profile · <b style={{ color: "var(--text)" }}>{s.profile.ok ? `${s.profile.name}` : "invalid"}</b>
            {s.profile.ok ? ` v${s.profile.version}` : ""}
          </small>
          {s.mode === "fake" && (
            <div className="mode">
              <Pill tone="needs">fake agent · zero usage</Pill>
            </div>
          )}
          {s.sandbox === "off" && (
            <div className="mode">
              <Pill tone="bad">Bash sandbox OFF</Pill>
            </div>
          )}
        </div>
      )}
      <span className="conn" title={`stream: ${state.conn}`} data-testid="conn">
        <Pill tone={state.conn === "live" ? "ok" : "warn"} live={state.conn !== "live"}>
          {state.conn === "live" ? "live" : "…"}
        </Pill>
      </span>
    </header>
  );
}

function Sidebar() {
  const { state, dispatch } = useStore();
  const s = state.snap;
  const waiting =
    (s?.runs ?? []).filter((r) =>
      ["awaiting_answers", "plan_proposed", "awaiting_land", "paused"].includes(r.state),
    ).length + (s?.asks.length ?? 0);
  const nav: [Screen, string, string | number | null][] = [
    ["history", "Run history & traces", null],
    ["profile", "Profile & prompts", "read-only"],
    ["improvements", "Improvements", "M6"],
    ["guardrails", "Guardrails", "🔒 protected"],
  ];
  return (
    <aside className="glass side" aria-label="runs">
      <div className="pane-head">
        <span>
          Runs{" "}
          {waiting > 0 && (
            <span className="badge" title="waiting on you">
              {waiting}
            </span>
          )}
        </span>
        <button
          type="button"
          className="btn-new"
          onClick={() => dispatch({ type: "newRun", open: true })}
          disabled={!s?.profile.ok}
        >
          ＋ New run
        </button>
      </div>
      <div className="runs">
        {(s?.runs ?? []).map((r) => {
          const st = shortStatus(r.state, r.repairAttempts);
          const live = s?.working === r.id;
          return (
            <button
              type="button"
              key={r.id}
              className={`run-item${state.selected === r.id && state.screen === "run" ? " active" : ""}`}
              onClick={() => dispatch({ type: "select", id: r.id })}
            >
              <span className="t">{r.title ?? r.task}</span>
              <span className="m">
                <Pill tone={st.tone} live={live}>
                  {st.label}
                </Pill>
                <span>
                  {money(r.usageUsd)} · {ago(r.createdAt)}
                </span>
              </span>
            </button>
          );
        })}
        {s && !s.runs.length && <p className="note">No runs yet.</p>}
      </div>
      <h3 className="sec">Factory</h3>
      <nav className="nav">
        {nav.map(([screen, label, tag]) => (
          <button
            type="button"
            key={screen}
            className={state.screen === screen ? "on" : ""}
            onClick={() => dispatch({ type: "screen", screen })}
          >
            {label} {tag !== null && <span className="lock">{tag}</span>}
          </button>
        ))}
      </nav>
    </aside>
  );
}

function NewRun() {
  const { state, dispatch, api, act } = useStore();
  const [task, setTask] = useState("");
  const [ok, setOk] = useState(false);
  const s = state.snap;
  const p = s?.profile.ok ? s.profile : undefined;
  const fake = s?.mode === "fake";
  const busy = s?.working;
  const start = () =>
    act(async () => {
      const run = await api.post<Run>("/api/runs", { task, ackBudgetUsd: p?.limits.runBudgetUsd });
      dispatch({ type: "run", run });
      dispatch({ type: "select", id: run.id });
    });
  return (
    <div className="scrim">
      <div
        className="glass modal"
        role="dialog"
        aria-modal="true"
        aria-label="new run"
        onKeyDown={(e) => e.key === "Escape" && dispatch({ type: "newRun", open: false })}
      >
        <h2>New run</h2>
        <p className="muted">
          Describe the outcome you want. The foreman may ask a few sharp questions before it proposes a plan.
        </p>
        <textarea
          aria-label="task"
          placeholder="e.g. The summary command should accept --month 2026-11 and only total that month."
          value={task}
          onChange={(e) => setTask(e.target.value)}
        />
        {p && (
          <div className="warnbox">
            {fake ? (
              <>Fake agent: no model is called and nothing is spent. The cap still applies.</>
            ) : (
              <>
                This run uses your Claude subscription, whose limits are shared with claude.ai and Desktop.
                Models: foreman <b>{p.models.foreman}</b>, builder/repairer/reviewer <b>{p.models.builder}</b>
                , summaries <b>{p.models.summarizer}</b>.
              </>
            )}{" "}
            It stops at an estimated <b>{money(p.limits.runBudgetUsd)}</b>, after at most{" "}
            {p.limits.repairAttempts} repairs.
          </div>
        )}
        <label>
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand the cap
          of {p ? money(p.limits.runBudgetUsd) : "?"} (estimated)
        </label>
        {busy && <p className="note">Run {busy} is working. One run at a time; wait or pause it.</p>}
        {state.error && (
          <p className="note" style={{ color: "var(--bad)" }}>
            {state.error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="b" onClick={() => dispatch({ type: "newRun", open: false })}>
            Cancel
          </button>
          <button
            type="button"
            className="b pri"
            disabled={!task.trim() || !ok || !p || !!busy}
            onClick={start}
          >
            Start run
          </button>
        </div>
      </div>
    </div>
  );
}

const shortPath = (p: string) => {
  const parts = p.split("/").filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : p;
};
