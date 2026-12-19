// The hub sits between the HTTP API and the run state machine. It owns what a browser needs
// that a terminal didn't: a live event bus, the queue of "needs you" tool approvals, phases
// running in the background, and the one-working-run-at-a-time rule (shared usage limits).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Approver, factorySettings, type PermissionAsk } from "../agent/sdk.js";
import { FACTORY_DIR, loadProfile } from "../core/profile.js";
import { lessons, template } from "../core/prompts.js";
import { Runner } from "../core/runner.js";
import type { Profile } from "../core/schemas.js";
import { listRuns, runDir } from "../core/store.js";
import type { Agent, Role, Run, TraceEvent } from "../core/types.js";
import { ALWAYS_LOCKED } from "../guard/diffguard.js";
import { ROLE_TOOLS, SECRET_PATTERNS } from "../guard/policy.js";
import { readEvents } from "../trace/trace.js";

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

export interface PendingAsk extends PermissionAsk {
  id: string;
  at: string;
}

export interface RunSummary {
  id: string;
  task: string;
  title?: string;
  state: Run["state"];
  stopReason?: string;
  createdAt: string;
  updatedAt: string;
  usageUsd: number;
  fake: boolean;
  repairAttempts: number;
  branch: string;
  commitSha?: string;
}

export type ProfileSummary =
  | ({ ok: true } & Pick<Profile, "name" | "version" | "models" | "limits" | "checks">)
  | { ok: false; error: string };

export type Snapshot = Awaited<ReturnType<Hub["snapshot"]>>;

export type HubMessage =
  | { type: "event"; runId: string; event: TraceEvent }
  | { type: "run"; run: Run }
  | { type: "ask"; ask: PendingAsk }
  | { type: "ask_resolved"; id: string; runId: string; allow: boolean }
  | { type: "working"; runId: string | null }
  | { type: "error"; runId: string; message: string };

export interface HubOptions {
  repo: string;
  /** Builds the agent with the hub's approver, so guard "asks" reach the console. */
  makeAgent: (approver: Approver) => Agent;
  mode: "real" | "fake";
  sandbox: "required" | "off";
  tsfHome?: string;
}

const by = { actor: "you", via: "tsf console" };
const RUN_ID = /^[a-z0-9-]{1,120}$/;

export class Hub {
  private readonly listeners = new Set<(m: HubMessage) => void>();
  private readonly asks = new Map<
    string,
    { ask: PendingAsk; resolve: (a: { allow: boolean; note?: string }) => void }
  >();
  private readonly rateLimits = new Map<string, TraceEvent>();
  private working: { id: string; done: Promise<void> } | null = null;
  private askSeq = 0;
  private runner!: Runner;

  private constructor(private readonly o: HubOptions) {}

  static async open(o: HubOptions): Promise<Hub> {
    const hub = new Hub(o);
    const approver: Approver = (ask) => hub.queueAsk(ask);
    hub.runner = await Runner.open({
      repo: o.repo,
      agent: o.makeAgent(approver),
      tsfHome: o.tsfHome,
      onEvent: (runId, event) => hub.onEvent(runId, event),
      onRun: (run) => hub.emit({ type: "run", run }),
    });
    for (const r of listRuns(hub.runner.repo)) hub.runner.recover(r.id);
    return hub;
  }

  get repo(): string {
    return this.runner.repo;
  }

  subscribe(fn: (m: HubMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---------------------------------------------------------------- reads

  async snapshot() {
    let profile: ProfileSummary;
    try {
      const p = await loadProfile(this.repo);
      profile = {
        ok: true as const,
        name: p.name,
        version: p.version,
        models: p.models,
        limits: p.limits,
        checks: p.checks,
      };
    } catch (e) {
      profile = { ok: false as const, error: (e as Error).message };
    }
    return {
      repo: this.repo,
      mode: this.o.mode,
      sandbox: this.o.sandbox,
      profile,
      runs: this.runs(),
      asks: [...this.asks.values()].map((a) => a.ask),
      working: this.working?.id ?? null,
      rateLimits: [...this.rateLimits.values()],
    };
  }

  /** The liquid part, read-only here: changes go through approved proposals (M6). */
  async profileView() {
    const profile = await loadProfile(this.repo).catch((e: Error) => {
      throw new ApiError(400, e.message);
    });
    const roles: Role[] = ["foreman", "builder", "repairer", "reviewer", "summarizer"];
    const prompts = Object.fromEntries(
      roles.map((r) => [
        r,
        {
          source: existsSync(join(this.repo, FACTORY_DIR, "prompts", `${r}.md`))
            ? "repo"
            : "built-in default",
          text: template(this.repo, r),
        },
      ]),
    );
    return { profile, prompts, lessons: lessons(this.repo) };
  }

  /** The protected machinery, as enforced — for you to see, never to edit from the console. */
  async guardrails() {
    const p = await loadProfile(this.repo).catch((e: Error) => {
      throw new ApiError(400, e.message);
    });
    return {
      alwaysLocked: ALWAYS_LOCKED,
      secretPatterns: SECRET_PATTERNS,
      roleTools: ROLE_TOOLS,
      profile: { diffGuard: p.diffGuard, bash: p.tools.bash, sandbox: p.sandbox },
      sandboxMode: this.o.sandbox,
      nativeSettings: factorySettings(),
      gates: [
        "the plan is approved by you before anything is built",
        "the commit names the exact diff hash you were shown; nothing is ever pushed or merged",
        "tool calls outside a role's allowlist are refused; installs and other `ask` commands wait for you",
        "edits to .factory/ or .claude/ by any agent stop the run (integrity hashes)",
      ],
    };
  }

  runs(): RunSummary[] {
    return listRuns(this.repo).map(summary);
  }

  run(id: string): Run {
    this.must(id);
    return this.runner.get(id);
  }

  events(id: string): TraceEvent[] {
    return readEvents(this.must(id));
  }

  file(id: string, name: "report.md" | "final.diff" | "plan.json" | `checks/attempt-${number}.json`): string {
    const f = join(this.must(id), name);
    if (!existsSync(f)) throw new ApiError(404, `${name} does not exist for run ${id} (yet)`);
    return readFileSync(f, "utf8");
  }

  // ---------------------------------------------------------------- actions

  async create(task: string, ackBudgetUsd: number): Promise<Run> {
    const p = await loadProfile(this.repo).catch((e: Error) => {
      throw new ApiError(400, e.message);
    });
    if (ackBudgetUsd !== p.limits.runBudgetUsd) {
      throw new ApiError(
        400,
        `confirm the run's budget cap first: ackBudgetUsd must be ${p.limits.runBudgetUsd} (estimated USD)`,
      );
    }
    this.assertFree();
    const run = await this.runner.create(task);
    this.start(run.id);
    return run;
  }

  answer(id: string, text: string) {
    return this.act(id, () => this.runner.answer(id, text, by, { advance: false }));
  }

  approvePlan(id: string) {
    return this.act(id, () => this.runner.approvePlan(id, by, { advance: false }));
  }

  requestPlanChanges(id: string, feedback: string) {
    return this.act(id, () => this.runner.requestPlanChanges(id, feedback, by, { advance: false }));
  }

  resume(id: string) {
    return this.act(id, () => this.runner.resume(id, { advance: false }));
  }

  async approveLand(id: string, diffHash: string): Promise<Run> {
    this.must(id);
    return this.guarded(() => this.runner.approveLand(id, { ...by, diffHash }));
  }

  async rejectLand(id: string, feedback: string): Promise<Run> {
    this.must(id);
    return this.guarded(() => this.runner.rejectLand(id, feedback, by));
  }

  /** Pause a working run: denies its open asks, interrupts the agent, stops before the next phase. */
  pause(id: string): boolean {
    this.must(id);
    if (this.working?.id !== id) throw new ApiError(409, `run ${id} is not working right now`);
    this.denyAsks(id, "the run was paused");
    return this.runner.requestPause(id);
  }

  /** Stop a run for good. A working run is paused first, then stopped; its worktree is kept. */
  async cancel(id: string, reason: string): Promise<Run> {
    this.must(id);
    if (this.working?.id === id) {
      const { done } = this.working;
      this.pause(id);
      await done;
    }
    return this.guarded(() => this.runner.cancel(id, reason, by));
  }

  resolveAsk(askId: string, allow: boolean, note?: string): PendingAsk {
    const entry = this.asks.get(askId);
    if (!entry) throw new ApiError(404, `no open approval ${askId} (already answered or the run moved on)`);
    this.asks.delete(askId);
    entry.resolve({ allow, note });
    this.emit({ type: "ask_resolved", id: askId, runId: entry.ask.runId, allow });
    return entry.ask;
  }

  /** Resolves when no run is working (tests and shutdown). */
  async idle(): Promise<void> {
    while (this.working) await this.working.done;
  }

  // ---------------------------------------------------------------- internals

  private async act(id: string, record: () => Promise<Run>): Promise<Run> {
    this.must(id);
    this.assertFree(id);
    const run = await this.guarded(record);
    this.start(id);
    return run;
  }

  private start(id: string) {
    const done = this.runner
      .advance(id)
      .then(() => undefined)
      .catch((e: Error) => this.emit({ type: "error", runId: id, message: e.message }))
      .finally(() => {
        if (this.working?.id === id) this.working = null;
        this.emit({ type: "working", runId: null });
      });
    this.working = { id, done };
    this.emit({ type: "working", runId: id });
  }

  private assertFree(id?: string) {
    if (this.working && this.working.id !== id) {
      throw new ApiError(409, `run ${this.working.id} is working; one run at a time (shared usage limits)`);
    }
    if (id && this.working?.id === id) throw new ApiError(409, `run ${id} is already working`);
  }

  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(409, (e as Error).message);
    }
  }

  private must(id: string): string {
    if (!RUN_ID.test(id)) throw new ApiError(400, "malformed run id");
    const dir = runDir(this.repo, id);
    if (!existsSync(join(dir, "run.json"))) throw new ApiError(404, `no run ${id}`);
    return dir;
  }

  private queueAsk(ask: PermissionAsk): Promise<{ allow: boolean; note?: string }> {
    const pending: PendingAsk = { ...ask, id: `ask-${++this.askSeq}`, at: new Date().toISOString() };
    return new Promise((resolve) => {
      this.asks.set(pending.id, { ask: pending, resolve });
      this.emit({ type: "ask", ask: pending });
    });
  }

  private denyAsks(runId: string, note: string) {
    for (const [id, a] of this.asks) if (a.ask.runId === runId) this.resolveAsk(id, false, note);
  }

  private onEvent(runId: string, event: TraceEvent) {
    if (event.kind === "rate_limit") this.rateLimits.set(String(event.type ?? "unknown"), event);
    this.emit({ type: "event", runId, event });
  }

  private emit(m: HubMessage) {
    for (const fn of this.listeners) {
      try {
        fn(m);
      } catch {
        // a broken listener (closed stream) must never break a run
      }
    }
  }
}

export function summary(r: Run): RunSummary {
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
