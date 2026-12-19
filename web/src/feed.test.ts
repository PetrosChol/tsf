// The feed is built from a REAL trace: recorded from `tsf serve --fake needs-you` driven by
// docs/evidence/m3/drive.sh (questions → plan → ask denied → failing check → repair → commit).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFeed, parseDiff, shortStatus, statusOf, steps } from "./feed";
import { initial, mergeEvents, reducer } from "./store";
import type { Run, Snapshot, TraceEvent } from "./types";

const events = readFileSync(new URL("./fixtures/needs-you.events.jsonl", import.meta.url), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l) as TraceEvent);
const run = JSON.parse(
  readFileSync(new URL("./fixtures/needs-you.run.json", import.meta.url), "utf8"),
) as Run;
const profile = {
  ok: true as const,
  name: "python-feature",
  version: 1,
  models: { foreman: "opus", builder: "sonnet", repairer: "sonnet", reviewer: "sonnet", summarizer: "haiku" },
  limits: { repairAttempts: 3, questionRounds: 3, runBudgetUsd: 3 },
  checks: [],
} as unknown as Extract<Snapshot["profile"], { ok: true }>;

describe("feed from a real trace", () => {
  const feed = buildFeed(events);

  it("tells the story in order", () => {
    expect(feed.map((i) => i.kind)).toEqual([
      "you", // task
      "foreman", // questions
      "you", // answer
      "plan",
      "system", // setup
      "permission", // uv add rich → denied by you
      "agent", // builder
      "checks", // attempt 1 fails
      "agent", // repairer
      "checks", // attempt 2 passes
      "review",
      "system", // ready for review
      "system", // committed
    ]);
  });

  it("marks the plan approved and shows the denied ask with your note", () => {
    const plan = feed.find((i) => i.kind === "plan");
    expect(plan?.kind === "plan" && plan.approved?.actor).toBe("you");
    const p = feed.find((i) => i.kind === "permission");
    expect(p).toMatchObject({
      tool: "Bash",
      allowed: false,
      note: "no new dependencies for this",
      by: "you",
    });
  });

  it("shows the failing check, then the repair attempt and the passing re-check", () => {
    const checks = feed.filter((i) => i.kind === "checks");
    expect(checks.map((c) => c.kind === "checks" && c.passed)).toEqual([false, true]);
    const repair = feed.find((i) => i.kind === "agent" && i.role === "repairer");
    expect(repair?.kind === "agent" && repair.title).toBe("Repairer · attempt 1 of 3");
  });

  it("steps: everything done for a committed run; repair shows 1 / 3", () => {
    const s = steps(run, events, profile);
    expect(s.map((x) => x.state)).toEqual(Array(7).fill("done"));
    expect(s.find((x) => x.name === "Repair")?.sub).toBe("1 / 3");
    expect(s.find((x) => x.name === "Check")?.sub).toBe("#2 passed");
  });

  it("steps: a gate is 'needs', a stopped run is red where it stopped", () => {
    const atPlan = steps(
      { ...run, state: "plan_proposed", planApproval: undefined },
      events.slice(0, 9),
      profile,
    );
    expect(atPlan[1]?.state).toBe("needs");
    expect(atPlan[2]?.state).toBe("todo");
    const stoppedEvents = [
      ...events.slice(0, 20),
      { ts: "z", kind: "state", from: "repairing", to: "stopped" },
    ];
    const stopped = steps({ ...run, state: "stopped" }, stoppedEvents, profile);
    expect(stopped[4]?.state).toBe("bad");
    expect(stopped[3]?.state).toBe("done");
  });

  it("status labels", () => {
    expect(statusOf({ ...run, state: "repairing", repairAttempts: 0 }, 3).label).toBe(
      "Repairing — attempt 1 of 3",
    );
    expect(statusOf(run).tone).toBe("ok");
    expect(shortStatus("awaiting_land", 0)).toEqual({ label: "awaiting commit", tone: "needs" });
  });
});

describe("store", () => {
  it("merges fetched history with live events without duplicates", () => {
    const a = events.slice(0, 5);
    const live = events.slice(3, 8);
    expect(mergeEvents(a, live)).toHaveLength(8);
  });

  it("a run message updates both the full run and the sidebar summary", () => {
    const snap = { runs: [], asks: [], rateLimits: [], working: null } as unknown as Snapshot;
    let s = reducer(initial("live"), { type: "hello", snap });
    s = reducer(s, { type: "msg", m: { type: "run", run } });
    expect(s.snap?.runs[0]?.title).toBe("Add --month filter to expense summary");
    s = reducer(s, {
      type: "msg",
      m: {
        type: "ask",
        ask: { id: "ask-1", runId: run.id, role: "builder", tool: "Bash", input: {}, reason: "", at: "" },
      },
    });
    expect(s.snap?.asks).toHaveLength(1);
    s = reducer(s, { type: "msg", m: { type: "ask_resolved", id: "ask-1", runId: run.id, allow: true } });
    expect(s.snap?.asks).toHaveLength(0);
  });
});

describe("diff parser", () => {
  it("counts lines per file and numbers both sides", () => {
    const patch = [
      "diff --git a/x.py b/x.py",
      "--- a/x.py",
      "+++ b/x.py",
      "@@ -1,2 +1,3 @@",
      " keep",
      "-old",
      "+new",
      "+more",
    ].join("\n");
    const [f] = parseDiff(patch);
    expect(f).toMatchObject({ path: "x.py", added: 2, removed: 1 });
    expect(f?.hunks[0]?.lines.map((l) => `${l.t}${l.a ?? ""}/${l.b ?? ""}`)).toEqual([
      " 1/1",
      "-2/",
      "+/2",
      "+/3",
    ]);
  });
});

describe("agent command results (P-008)", () => {
  it("a failed Bash result becomes a warning; a passing one stays in the trace only", () => {
    const at = "2026-12-19T14:43:20.000Z";
    const items = buildFeed([
      {
        ts: at,
        kind: "tool_result",
        role: "repairer",
        command: "uv run --frozen pytest -q",
        failed: true,
        tail: "x\nExit code 127",
      },
      { ts: at, kind: "tool_result", role: "builder", command: "ls", failed: false, tail: "src" },
    ] as unknown as TraceEvent[]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "system", tone: "warn", title: "repairer's command failed" });
    expect(JSON.stringify(items[0])).toContain("Exit code 127");
  });
});
