import { useEffect, useMemo, useRef, useState } from "react";
import { buildFeed, type FeedItem, parseDiff, statusOf, steps } from "./feed";
import { inline, Markdown } from "./md";
import { useStore } from "./store";
import type { CheckRun, Run, TraceEvent } from "./types";
import { hhmm, Msg, Pill } from "./ui";

type Tab = "conversation" | "trace" | "report" | "diff";

export function RunView({ run }: { run: Run }) {
  const { state } = useStore();
  const [tab, setTab] = useState<Tab>("conversation");
  const events = state.events[run.id] ?? [];
  const profile = state.snap?.profile;
  const maxRepairs = profile?.ok ? profile.limits.repairAttempts : undefined;
  const asking = state.snap?.asks.some((a) => a.runId === run.id);
  const base = statusOf(run, maxRepairs);
  const st = asking ? { label: `${base.label} — waiting for you`, tone: "needs" as const, live: true } : base;
  const hasDiff = events.some((e) => e.kind === "final_diff");
  // biome-ignore lint/correctness/useExhaustiveDependencies: deliberate trigger — reset the tab when another run is opened
  useEffect(() => {
    setTab("conversation");
  }, [run.id]);

  return (
    <main className="glass main" aria-label="run">
      <div className="head">
        <div className="row">
          <div style={{ minWidth: 0 }}>
            <h1>{run.plan?.title ?? run.task}</h1>
            <div className="sub">
              run <span className="mono">{run.id}</span> · branch <span className="mono">{run.branch}</span> ·
              worktree isolated
            </div>
          </div>
          <span data-testid="run-status">
            <Pill tone={st.tone} live={st.live}>
              {st.label}
            </Pill>
          </span>
        </div>
        <div className="steps" data-testid="steps">
          {steps(run, events, profile).map((s) => (
            <div key={s.name} className={`step ${s.state}`} title={`${s.name}: ${s.sub}`}>
              <b>{s.name}</b>
              {s.sub}
            </div>
          ))}
        </div>
        <div className="tabs" role="tablist">
          {(["conversation", "trace", "report", "diff"] as Tab[]).map((t) => (
            <button
              type="button"
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "on" : ""}
              disabled={t === "diff" && !hasDiff}
              onClick={() => setTab(t)}
            >
              {t === "conversation"
                ? "Conversation"
                : t === "trace"
                  ? `Trace (${events.length})`
                  : t === "report"
                    ? "Report"
                    : "Diff"}
            </button>
          ))}
        </div>
      </div>
      {state.error && <Banner />}
      {tab === "conversation" && <Conversation run={run} events={events} />}
      {tab === "trace" && <Trace events={events} />}
      {tab === "report" && <Report run={run} />}
      {tab === "diff" && <DiffTab run={run} />}
      {tab === "conversation" && <Composer run={run} />}
    </main>
  );
}

export function Banner() {
  const { state, dispatch } = useStore();
  return (
    <div className="banner" role="alert">
      <span>{state.error}</span>
      <button type="button" className="b sm" onClick={() => dispatch({ type: "error", error: null })}>
        Dismiss
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ conversation

function Conversation({ run, events }: { run: Run; events: TraceEvent[] }) {
  const { state } = useStore();
  const feed = useMemo(() => buildFeed(events), [events]);
  const end = useRef<HTMLDivElement>(null);
  const working = state.snap?.working === run.id;
  const lastTool = working
    ? [...events].reverse().find((e) => e.kind === "tool" || e.kind === "agent_init")
    : undefined;
  // Block body on purpose: newer browsers return a Promise from scrollIntoView, and an effect must
  // return nothing or a cleanup function.
  // biome-ignore lint/correctness/useExhaustiveDependencies: deliberate trigger — follow the feed as it grows
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [feed.length, working]);
  return (
    <div className="scroll">
      <div className="feed" data-testid="feed">
        {feed.map((item, i) => (
          <Item key={`${item.at}-${i}`} item={item} run={run} />
        ))}
        {working && (
          <div className="activity typing" data-testid="activity">
            {state.runs[run.id] ? phaseWord(run.state) : "working"}
            {lastTool?.kind === "tool"
              ? ` · ${String(lastTool.role ?? "")} ${String(lastTool.tool)} ${String(lastTool.input ?? "").slice(0, 80)}`
              : ""}
          </div>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}

const phaseWord = (s: Run["state"]) =>
  ({
    shaping: "foreman is reading the code",
    building: "builder is working",
    checking: "running checks",
    repairing: "repairer is working",
    reviewing: "reviewer is reading the diff",
    reporting: "writing the report",
  })[s as "shaping"] ?? s;

const ROLE_TITLE: Record<string, string> = { builder: "Builder", repairer: "Repairer", reviewer: "Reviewer" };

function Item({ item, run }: { item: FeedItem; run: Run }) {
  switch (item.kind) {
    case "you":
      return (
        <Msg who="you" title={item.label ? `You — ${item.label}` : "You"} at={item.at}>
          <div className="bubble you">{item.text}</div>
        </Msg>
      );
    case "foreman":
      return (
        <Msg who="foreman" title="Foreman · questions" at={item.at}>
          <div className="bubble">
            <ul>
              {item.questions.map((q) => (
                <li key={q}>{inline(q)}</li>
              ))}
            </ul>
          </div>
        </Msg>
      );
    case "plan":
      return (
        <Msg who="foreman" title={`Foreman · plan v${item.version}`} at={item.at}>
          <div className="card" data-testid="plan-card">
            <h4>
              <span>Plan — {inline(item.plan.title)}</span>
              {item.approved ? (
                <Pill tone="ok">
                  approved by {item.approved.actor} {hhmm(item.approved.at)}
                </Pill>
              ) : run.state === "plan_proposed" ? (
                <Pill tone="needs">waiting for you</Pill>
              ) : (
                <Pill tone="info">superseded</Pill>
              )}
            </h4>
            <p className="muted" style={{ marginBottom: 10 }}>
              {inline(item.plan.summary)}
            </p>
            <ul className="ticks">
              {item.plan.acceptanceCriteria.map((c, i) => {
                const blocked = run.review?.findings.some(
                  (f) => f.criterion === i && f.severity === "blocking",
                );
                const met = run.review && !blocked;
                return (
                  <li key={c}>
                    <span className={met ? "chk-ok" : blocked ? "chk-bad" : "faint"}>
                      {met ? "✓" : blocked ? "✕" : `${i}.`}
                    </span>
                    <span>{inline(c)}</span>
                  </li>
                );
              })}
            </ul>
            {(item.plan.filesLikelyTouched.length > 0 || item.plan.outOfScope.length > 0) && (
              <p className="note">
                {item.plan.filesLikelyTouched.length > 0 && (
                  <>files likely touched: {item.plan.filesLikelyTouched.join(", ")}. </>
                )}
                {item.plan.outOfScope.length > 0 && <>out of scope: {item.plan.outOfScope.join(", ")}.</>}
              </p>
            )}
          </div>
        </Msg>
      );
    case "agent":
      return (
        <Msg who={item.role} title={item.title ?? ROLE_TITLE[item.role]} at={item.at}>
          <div className="bubble">
            {item.text ? inline(item.text) : <span className="faint">(no note)</span>}
          </div>
        </Msg>
      );
    case "checks":
      return <ChecksCard item={item} run={run} />;
    case "review":
      return (
        <Msg who="reviewer" title="Reviewer · advisory, blocks only on a criterion" at={item.at}>
          <div className={`card ${item.verdict === "pass" ? "tone-ok" : "tone-bad"}`}>
            <h4>
              <span>Review</span>
              <Pill tone={item.verdict === "pass" ? "ok" : "bad"}>
                {item.verdict === "pass" ? "passed" : "blocked"}
              </Pill>
            </h4>
            {item.findings.length === 0 ? (
              <span className="muted">No findings.</span>
            ) : (
              <ul className="ticks">
                {item.findings.map((f) => (
                  <li key={`${f.criterion}-${f.detail}`}>
                    <span className={f.severity === "blocking" ? "chk-bad" : "faint"}>
                      {f.severity === "blocking" ? "✕" : "•"}
                    </span>
                    <span>
                      criterion {f.criterion}: {f.detail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Msg>
      );
    case "permission":
      return (
        <Msg who="system" title={`Needs-you · ${item.role} asked`} at={item.at}>
          <div className={`card ${item.allowed ? "tone-ok" : "tone-warn"}`}>
            <h4>
              <span className="mono">
                {item.tool} {item.input}
              </span>
              <Pill tone={item.allowed ? "ok" : "warn"}>{item.allowed ? "allowed" : "denied"}</Pill>
            </h4>
            <span className="muted">
              {item.by === "you" ? "answered by you" : "no one was there to ask — denied"}
              {item.note ? ` — “${item.note}”` : ""}
            </span>
          </div>
        </Msg>
      );
    case "system":
      return (
        <Msg who="system" title={item.title} at={item.at}>
          {item.text ? <div className={`card tone-${item.tone}`}>{item.text}</div> : null}
        </Msg>
      );
  }
}

function ChecksCard({ item, run }: { item: Extract<FeedItem, { kind: "checks" }>; run: Run }) {
  const { api } = useStore();
  const [detail, setDetail] = useState<CheckRun | null>(null);
  const failed = item.results.filter((r) => !r.passed);
  useEffect(() => {
    if (failed.length)
      api
        .get<CheckRun>(`/api/runs/${run.id}/checks/${item.attempt}`)
        .then(setDetail)
        .catch(() => undefined);
  }, [api, run.id, item.attempt, failed.length]);
  return (
    <Msg who="system" title="Checks · deterministic" at={item.at}>
      <div className={`card ${item.passed ? "tone-ok" : "tone-bad"}`} data-testid="checks-card">
        <h4>
          <span>Check run #{item.attempt}</span>
          <Pill tone={item.passed ? "ok" : "bad"}>
            {item.passed ? "all passed" : `${failed.length} failed`}
          </Pill>
        </h4>
        <ul className="ticks">
          {item.results.map((r) => (
            <li key={r.name}>
              <span className={r.passed ? "chk-ok" : "chk-bad"}>{r.passed ? "✓" : "✕"}</span>
              <span className="chk-row">
                <span className="chk-name">{r.name}</span>
                <span className="mono faint chk-cmd" title={r.cmd}>
                  {r.cmd}
                </span>
                <span className="faint chk-exit">
                  {r.timedOut ? "timed out" : `exit ${r.exitCode}`} · {(r.durationMs / 1000).toFixed(1)}s
                </span>
              </span>
            </li>
          ))}
        </ul>
        {detail?.results
          .filter((r) => !r.passed)
          .map((r) => (
            <pre key={r.name} className="out err">
              {r.outputTail.split("\n").slice(-14).join("\n")}
            </pre>
          ))}
      </div>
    </Msg>
  );
}

// ------------------------------------------------------------------ composer (the gates)

function Composer({ run }: { run: Run }) {
  const { api, act, state } = useStore();
  const [text, setText] = useState("");
  const working = state.snap?.working === run.id;
  const busyElsewhere = !!state.snap?.working && !working;
  const go = async (fn: () => Promise<unknown>) => {
    if (await act(fn)) setText("");
  };
  const box = (placeholder: string) => (
    <textarea
      aria-label="message"
      rows={1}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
  const stop = (
    <button
      type="button"
      className="b sm danger"
      onClick={() =>
        go(() =>
          api.post(`/api/runs/${run.id}/cancel`, { reason: text.trim() || "stopped from the console" }),
        )
      }
    >
      Stop run
    </button>
  );
  const elsewhere = busyElsewhere ? (
    <span className="note">another run is working — one at a time</span>
  ) : null;

  switch (run.state) {
    case "awaiting_answers":
      return (
        <div className="composer">
          {box("Answer the foreman's questions…")}
          {stop}
          <button
            type="button"
            className="b pri"
            disabled={!text.trim() || busyElsewhere}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/answer`, { text }))}
          >
            Send answer
          </button>
        </div>
      );
    case "plan_proposed":
      return (
        <div className="composer">
          {box("Ask for changes to the plan…")}
          {elsewhere}
          {stop}
          <button
            type="button"
            className="b"
            disabled={!text.trim() || busyElsewhere}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/plan/changes`, { feedback: text }))}
          >
            Request changes
          </button>
          <button
            type="button"
            className="b pri"
            disabled={busyElsewhere}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/plan/approve`))}
          >
            Approve plan
          </button>
        </div>
      );
    case "awaiting_land":
      return (
        <div className="composer">
          {box("Why reject? (optional)")}
          <button
            type="button"
            className="b danger"
            onClick={() =>
              go(() =>
                api.post(`/api/runs/${run.id}/land/reject`, {
                  feedback: text.trim() || "rejected from the console",
                }),
              )
            }
          >
            Reject
          </button>
          <button
            type="button"
            className="b pri"
            title={`commits diff ${run.diffHash}`}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/land/approve`, { diffHash: run.diffHash }))}
          >
            Approve commit · {run.diffHash?.slice(0, 8)}
          </button>
        </div>
      );
    case "paused":
      return (
        <div className="composer">
          <span className="hint">Paused: {run.stopReason}</span>
          {elsewhere}
          {stop}
          <button
            type="button"
            className="b pri"
            disabled={busyElsewhere}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/resume`))}
          >
            Resume
          </button>
        </div>
      );
    case "committed":
    case "closed":
    case "stopped":
      return (
        <div className="composer">
          <span className="hint">
            {run.state === "committed"
              ? `Committed ${run.commitSha?.slice(0, 12)} on ${run.branch}. Push or merge is yours.`
              : run.stopReason}
          </span>
        </div>
      );
    default:
      return (
        <div className="composer">
          <span className="hint">
            {working ? "The factory is working. It stops and asks you when it needs you." : "Waiting…"}
          </span>
          <button
            type="button"
            className="b danger"
            disabled={!working}
            onClick={() => go(() => api.post(`/api/runs/${run.id}/pause`))}
          >
            ■ Pause
          </button>
        </div>
      );
  }
}

// ------------------------------------------------------------------ trace / report / diff

function Trace({ events }: { events: TraceEvent[] }) {
  const [q, setQ] = useState("");
  const rows = events.filter((e) => !q || JSON.stringify(e).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="scroll">
      <input
        className="filter"
        placeholder="filter (kind, role, text)…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <span className="note">
        {" "}
        events.jsonl is the single source of truth; everything else is a view of it.
      </span>
      <table className="grid trace">
        <thead>
          <tr>
            <th>time</th>
            <th>kind</th>
            <th>data</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e, i) => {
            const { ts, kind, ...rest } = e;
            return (
              <tr key={`${ts}-${i}`}>
                <td className="mono faint">{new Date(ts).toLocaleTimeString()}</td>
                <td className="mono">{kind}</td>
                <td className="j">{JSON.stringify(rest).slice(0, 400)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Report({ run }: { run: Run }) {
  const { api } = useStore();
  const [md, setMd] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: deliberate trigger — refetch when the run checkpoints
  useEffect(() => {
    api
      .text(`/api/runs/${run.id}/report`)
      .then(setMd)
      .catch(() => setMd(""));
  }, [api, run.id, run.updatedAt]);
  return (
    <div className="scroll" data-testid="report">
      {md === null ? (
        <span className="muted">loading…</span>
      ) : md ? (
        <Markdown source={md} />
      ) : (
        <div className="empty">The report is written when the run reaches a decision or stops.</div>
      )}
    </div>
  );
}

export function DiffTab({ run }: { run: Run }) {
  const { api } = useStore();
  const [patch, setPatch] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: deliberate trigger — refetch when the reported diff changes
  useEffect(() => {
    api
      .text(`/api/runs/${run.id}/diff`)
      .then(setPatch)
      .catch(() => setPatch(""));
  }, [api, run.id, run.diffHash]);
  const files = useMemo(() => parseDiff(patch ?? ""), [patch]);
  return (
    <div className="scroll" data-testid="diff">
      <p className="note" style={{ marginBottom: 12 }}>
        This is exactly what “Approve commit” commits: diff <span className="mono">{run.diffHash}</span>
      </p>
      {files.map((f) => (
        <div className="diff" key={f.path}>
          <div className="fh">
            <span>{f.path}</span>
            <span>
              <span className="add">+{f.added}</span> <span className="del">−{f.removed}</span>
            </span>
          </div>
          {f.hunks.map((h) => (
            <div key={h.header}>
              <div className="hh">{h.header}</div>
              <table>
                <tbody>
                  {h.lines.map((l, i) => (
                    <tr key={i} className={l.t === "+" ? "p" : l.t === "-" ? "m" : ""}>
                      <td className="n">{l.a ?? ""}</td>
                      <td className="n">{l.b ?? ""}</td>
                      <td>
                        {l.t === " " ? " " : l.t}
                        {l.text}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
