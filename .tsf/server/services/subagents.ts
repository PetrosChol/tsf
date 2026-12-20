import { TIERS } from "../../shared/types.ts";
import type { SubagentRun, Thinking, Tier } from "../../shared/types.ts";
import type { WorkerBudget } from "../extensions.ts";
import type { Factory } from "../factory.ts";
import type { RunHandle } from "../runtime/types.ts";

export interface SubagentInput {
  name?: string;
  task?: string;
  specialization?: string;
  tier?: Tier;
  thinking?: Thinking;
  tools?: string[];
  budget_usd?: number;
  time_limit_seconds?: number;
}

const DEFAULT_SPECIALIZATION = "You are a focused worker. Do exactly the task you are given, using only what you can verify, and report plainly.";

const RULES = (budget: number, seconds: number) => `

## Limits (enforced by code, not by you)
- Spend limit: $${budget}. Time limit: ${seconds} seconds. The run is cut off the moment either is crossed.
- check_spend and check_time tell you how much is left. Check before starting anything large.
- You work alone: no questions back, no further subagents. Your final message is the whole answer.`;

/**
 * One-off agents for one task each, with their own tier, prompt, tools and budget.
 * Spend and time limits are enforced here: cost is tokens x tier price after every model
 * response, and a timer aborts the run at the time limit. A semaphore caps concurrency.
 */
export class SubagentService {
  private f: Factory;
  private live = new Map<string, { handle: RunHandle | null; timer: NodeJS.Timeout | null }>();
  private waiters = new Map<string, ((r: SubagentRun) => void)[]>();
  private queue: string[] = [];
  private stopRequested = new Set<string>();
  private running = 0;

  constructor(f: Factory) {
    this.f = f;
  }

  start(): void {
    // Runs do not survive a restart; say so instead of leaving them "running" forever.
    for (const r of this.list()) {
      if (r.status === "running" || r.status === "queued") {
        r.status = "failed";
        r.answer = r.answer || "Interrupted: the factory server restarted.";
        r.endedAt = Date.now();
        this.save(r);
      }
    }
  }

  async close(): Promise<void> {
    for (const id of [...this.live.keys()]) this.stop(id);
    this.queue = [];
  }

  runningCount(): number {
    return this.running;
  }

  list(): SubagentRun[] {
    return this.f.db.all<{ json: string }>("SELECT json FROM subagents ORDER BY created_at DESC, rowid DESC LIMIT 200").map((r) => JSON.parse(r.json));
  }

  get(id: string): SubagentRun | undefined {
    const r = this.f.db.get<{ json: string }>("SELECT json FROM subagents WHERE id = ?", id);
    return r ? JSON.parse(r.json) : undefined;
  }

  run(input: SubagentInput, origin: SubagentRun["origin"]): SubagentRun & { notes?: string[] } {
    const s = this.f.settings.all();
    const d = s.subagents.defaults;
    const L = s.limits;
    const name = (input.name ?? "").trim() || "Subagent";
    const task = (input.task ?? "").trim();
    if (!task) throw new Error("task is required: say what the subagent should do and what a finished answer looks like");
    const tier = input.tier ?? d.tier;
    if (!TIERS.includes(tier)) throw new Error(`tier must be one of ${TIERS.join(", ")}`);
    const thinking = input.thinking ?? d.thinking;
    const notes: string[] = [];
    let budget = input.budget_usd ?? d.budgetUsd;
    if (!(budget > 0)) throw new Error("budget_usd must be above 0");
    const cap = origin === "job" ? L.maxJobBudgetUsd : L.maxSubagentBudgetUsd;
    if (budget > cap) {
      notes.push(`budget lowered from $${budget} to the hard max $${cap}`);
      budget = cap;
    }
    let seconds = input.time_limit_seconds ?? d.minutes * 60;
    if (!(seconds > 0)) throw new Error("time_limit_seconds must be above 0");
    if (seconds > L.maxSubagentMinutes * 60) {
      notes.push(`time limit lowered to the hard max of ${L.maxSubagentMinutes} minutes`);
      seconds = L.maxSubagentMinutes * 60;
    }
    if (this.f.traces.overDailyCap()) throw new Error(`Daily spend cap reached ($${L.maxDailySpendUsd}). No new subagents until tomorrow or until the engineer raises limits.maxDailySpendUsd.`);

    const available = this.f.extensions.tools().filter((t) => t.enabled && !t.subagentOnly && !t.name.startsWith("subagent_"));
    const wanted = input.tools ?? available.filter((t) => t.extension === "coding-tools" && (t.name === "read" || t.name === "bash")).map((t) => t.name);
    const missing = wanted.filter((n) => !available.some((t) => t.name === n));
    if (missing.length) notes.push(`not available to subagents right now: ${missing.join(", ")}`);
    const tools = wanted.filter((n) => available.some((t) => t.name === n));
    const extensions = ["subagent", ...new Set(tools.map((n) => this.f.extensions.extensionOf(n)!))];

    const n = this.f.db.kvGet("subagents.counter", 0) + 1;
    this.f.db.kvSet("subagents.counter", n);
    const run: SubagentRun = {
      id: `sa-${n}`, name, tier, thinking, specialization: (input.specialization ?? "").trim() || DEFAULT_SPECIALIZATION, task,
      tools: ["check_spend", "check_time", ...tools], extensions, budgetUsd: budget, timeLimitSeconds: seconds,
      status: "queued", answer: "", cost: 0, tokensIn: 0, tokensOut: 0, startedAt: null, endedAt: null, createdAt: Date.now(), origin, calls: [],
    };
    this.f.db.run("INSERT INTO subagents(id, name, json, status, created_at) VALUES(?,?,?,?,?)", run.id, run.name, JSON.stringify(run), run.status, run.createdAt);
    this.live.set(run.id, { handle: null, timer: null });
    this.queue.push(run.id);
    this.emit(run);
    this.pump();
    return notes.length ? { ...run, notes } : run;
  }

  /** Resolve when the run has finished (immediately if it already has). */
  wait(id: string, signal?: AbortSignal): Promise<SubagentRun> {
    const cur = this.get(id);
    if (!cur) return Promise.reject(new Error(`No subagent with id "${id}"`));
    if (!this.live.has(id)) return Promise.resolve(cur);
    return new Promise((resolve, reject) => {
      const list = this.waiters.get(id) ?? [];
      list.push(resolve);
      this.waiters.set(id, list);
      signal?.addEventListener("abort", () => reject(new Error("Stopped waiting: the run was aborted")), { once: true });
    });
  }

  stop(id: string): SubagentRun {
    const run = this.get(id);
    if (!run) throw new Error(`No subagent with id "${id}"`);
    const live = this.live.get(id);
    if (!live) return run;
    if (run.status === "queued") {
      this.queue = this.queue.filter((q) => q !== id);
      this.finish(run, "stopped", "Stopped before it started.");
      return this.get(id)!;
    }
    this.stopRequested.add(id);
    live.handle?.stop();
    return run;
  }

  private pump(): void {
    const max = Math.min(this.f.settings.all().subagents.defaults.maxConcurrent, this.f.settings.all().limits.maxConcurrentSubagents);
    while (this.running < max && this.queue.length) {
      const id = this.queue.shift()!;
      const run = this.get(id);
      if (!run || run.status !== "queued") continue;
      this.running++;
      void this.execute(run).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async execute(run: SubagentRun): Promise<void> {
    const live = this.live.get(run.id)!;
    run.status = "running";
    run.startedAt = Date.now();
    this.save(run);
    this.emit(run);

    const budget: WorkerBudget = {
      id: run.id,
      spent: () => run.cost,
      budgetUsd: run.budgetUsd,
      elapsedMs: () => Date.now() - run.startedAt!,
      timeLimitMs: run.timeLimitSeconds * 1000,
    };
    let breach: "over_budget" | "timed_out" | null = null;
    const only = run.tools.filter((t) => t !== "check_spend" && t !== "check_time");

    const handle = this.f.runtime.startRun({
      purpose: "subagent",
      sessionKey: `tsf-${run.id}`,
      messages: [],
      input: run.task,
      configure: () => ({
        systemPrompt: run.specialization + RULES(run.budgetUsd, run.timeLimitSeconds),
        tier: run.tier,
        thinking: run.thinking,
        tools: this.f.extensions.runtimeTools({ only, worker: budget }),
      }),
      onEvent: (e) => {
        if (e.type === "message" && e.message.role === "assistant" && e.usage) {
          run.cost += e.usage.cost;
          run.tokensIn += e.usage.tokensIn;
          run.tokensOut += e.usage.tokensOut;
          const text = this.f.runtime.textOf(e.message).text;
          if (text) run.answer = text;
          // The enforcement point: checked after every model response.
          if (run.cost >= run.budgetUsd && !breach) {
            breach = "over_budget";
            handle.stop();
          }
          this.save(run);
          this.emit(run);
        } else if (e.type === "tool_end") {
          run.calls.push({ name: e.name, args: e.args, result: e.result.slice(0, 2000), isError: e.isError, durationMs: e.durationMs });
          this.save(run);
        }
      },
    });
    live.handle = handle;
    live.timer = setTimeout(() => {
      if (!breach) breach = "timed_out";
      handle.stop();
    }, run.timeLimitSeconds * 1000);
    if (this.stopRequested.has(run.id)) handle.stop();

    const result = await handle.done;
    const stoppedByUser = this.stopRequested.delete(run.id);
    if (breach === "over_budget") this.finish(run, "over_budget", `${run.answer}\n\n[Cut off: spend limit of $${run.budgetUsd} reached.]`.trim());
    else if (breach === "timed_out") this.finish(run, "timed_out", `${run.answer}\n\n[Cut off: time limit of ${run.timeLimitSeconds}s reached.]`.trim());
    else if (stoppedByUser) this.finish(run, "stopped", run.answer || "Stopped.");
    else if (result.stopReason === "error") this.finish(run, "failed", `${run.answer}\n\n[Failed: ${result.error ?? "unknown error"}]`.trim());
    else this.finish(run, "done", result.text || run.answer);
  }

  private finish(run: SubagentRun, status: SubagentRun["status"], answer: string): void {
    const live = this.live.get(run.id);
    if (live?.timer) clearTimeout(live.timer);
    this.live.delete(run.id);
    run.status = status;
    run.answer = answer;
    run.endedAt = Date.now();
    this.save(run);
    this.f.traces.add({
      kind: "subagent",
      title: `${run.name} (${run.id}) ${status}`,
      data: { id: run.id, tier: run.tier, task: run.task, answer: run.answer, calls: run.calls.map((c) => c.name), budgetUsd: run.budgetUsd, timeLimitSeconds: run.timeLimitSeconds, origin: run.origin },
      tokensIn: run.tokensIn, tokensOut: run.tokensOut, cost: run.cost, durationMs: run.startedAt ? run.endedAt - run.startedAt : 0,
    });
    this.emit(run);
    for (const w of this.waiters.get(run.id) ?? []) w(run);
    this.waiters.delete(run.id);
  }

  private save(run: SubagentRun): void {
    this.f.db.run("UPDATE subagents SET json = ?, status = ? WHERE id = ?", JSON.stringify(run), run.status, run.id);
  }

  private emit(run: SubagentRun): void {
    const { calls: _calls, ...light } = run;
    this.f.hub.emit("subagent", { run: light, running: this.running });
  }
}
