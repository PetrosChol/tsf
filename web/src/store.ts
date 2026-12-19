// All console state in one reducer. The server is the source of truth: the stream's `hello`
// snapshot resets everything, and live messages patch it.
import { createContext, useContext } from "react";
import type { Api } from "./api";
import type { HubMessage, Run, RunSummary, Snapshot, TraceEvent } from "./types";

export type Screen = "run" | "history" | "profile" | "improvements" | "guardrails";
export type Conn = "connecting" | "live" | "reconnecting" | "unauthorized" | "no-token";

export interface State {
  conn: Conn;
  snap: Snapshot | null;
  runs: Record<string, Run>;
  events: Record<string, TraceEvent[]>;
  selected: string | null;
  screen: Screen;
  newRun: boolean;
  error: string | null;
}

export type Action =
  | { type: "conn"; conn: Conn }
  | { type: "hello"; snap: Snapshot }
  | { type: "msg"; m: HubMessage }
  | { type: "run"; run: Run }
  | { type: "events"; runId: string; events: TraceEvent[] }
  | { type: "select"; id: string | null }
  | { type: "screen"; screen: Screen }
  | { type: "newRun"; open: boolean }
  | { type: "error"; error: string | null };

export const initial = (conn: Conn): State => ({
  conn,
  snap: null,
  runs: {},
  events: {},
  selected: null,
  screen: "run",
  newRun: false,
  error: null,
});

export function summarize(r: Run): RunSummary {
  return {
    id: r.id,
    task: r.task,
    title: r.plan?.title,
    state: r.state,
    stopReason: r.stopReason,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    usageUsd: r.usage.totalUsd,
    fake: r.usage.fake,
    repairAttempts: r.repairAttempts,
    branch: r.branch,
    commitSha: r.commitSha,
  };
}

const key = (e: TraceEvent) => JSON.stringify(e);

/** Fetched history ∪ live events that arrived while it was loading, in time order, no duplicates. */
export function mergeEvents(fetched: TraceEvent[], live: TraceEvent[] = []): TraceEvent[] {
  const seen = new Set(fetched.map(key));
  const extra = live.filter((e) => !seen.has(key(e)));
  return [...fetched, ...extra].sort((a, b) => a.ts.localeCompare(b.ts));
}

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "conn":
      return { ...s, conn: a.conn };
    case "hello": {
      const selected =
        s.selected && a.snap.runs.some((r) => r.id === s.selected)
          ? s.selected
          : (a.snap.runs[0]?.id ?? null);
      return { ...s, snap: a.snap, selected };
    }
    case "run":
      return withRun(s, a.run);
    case "events":
      return { ...s, events: { ...s.events, [a.runId]: mergeEvents(a.events, s.events[a.runId]) } };
    case "select":
      return { ...s, selected: a.id, screen: "run", newRun: false };
    case "screen":
      return { ...s, screen: a.screen };
    case "newRun":
      return { ...s, newRun: a.open };
    case "error":
      return { ...s, error: a.error };
    case "msg":
      return onMessage(s, a.m);
  }
}

function withRun(s: State, run: Run): State {
  if (!s.snap) return { ...s, runs: { ...s.runs, [run.id]: run } };
  const sum = summarize(run);
  const exists = s.snap.runs.some((r) => r.id === run.id);
  const runs = exists ? s.snap.runs.map((r) => (r.id === run.id ? sum : r)) : [sum, ...s.snap.runs];
  return { ...s, runs: { ...s.runs, [run.id]: run }, snap: { ...s.snap, runs } };
}

function onMessage(s: State, m: HubMessage): State {
  if (!s.snap) return s;
  switch (m.type) {
    case "event": {
      let next = s;
      if (s.events[m.runId])
        next = { ...s, events: { ...s.events, [m.runId]: [...(s.events[m.runId] ?? []), m.event] } };
      if (m.event.kind === "rate_limit" && next.snap) {
        const others = next.snap.rateLimits.filter((r) => r.type !== m.event.type);
        next = { ...next, snap: { ...next.snap, rateLimits: [...others, m.event] } };
      }
      return next;
    }
    case "run":
      return withRun(s, m.run);
    case "ask":
      return { ...s, snap: { ...s.snap, asks: [...s.snap.asks.filter((a) => a.id !== m.ask.id), m.ask] } };
    case "ask_resolved":
      return { ...s, snap: { ...s.snap, asks: s.snap.asks.filter((a) => a.id !== m.id) } };
    case "working":
      return { ...s, snap: { ...s.snap, working: m.runId } };
    case "error":
      return { ...s, error: `run ${m.runId}: ${m.message}` };
  }
}

export interface Ctx {
  state: State;
  dispatch: (a: Action) => void;
  api: Api;
  /** Runs a command; a refusal from the server becomes the banner, never a silent failure. */
  act: (fn: () => Promise<unknown>) => Promise<boolean>;
}

export const StoreContext = createContext<Ctx | null>(null);

export function useStore(): Ctx {
  const c = useContext(StoreContext);
  if (!c) throw new Error("useStore outside provider");
  return c;
}
