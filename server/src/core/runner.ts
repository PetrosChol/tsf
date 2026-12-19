// The run state machine. Deterministic code owns sequencing, gates and acceptance;
// agents are called for bounded judgement work and their output is validated here.
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { z } from "zod";
import { runChecks } from "../checks/checks.js";
import {
  commitApproved,
  createWorktree,
  diffAgainstBase,
  git,
  headSha,
  isDirty,
  removeWorktree,
  repoRoot,
  sha256,
} from "../git/git.js";
import { checkDiff } from "../guard/diffguard.js";
import { compare, snapshot } from "../guard/integrity.js";
import { renderReport } from "../trace/report.js";
import { type EventListener, readEvents, Trace } from "../trace/trace.js";
import { scrubbedEnv } from "./env.js";
import { loadProfile } from "./profile.js";
import * as P from "./prompts.js";
import { ForemanOutputSchema, type Profile, ProfileSchema, ReviewSchema } from "./schemas.js";
import { runDir, saveRun, loadRun as storeLoad, writeRunFile } from "./store.js";
import {
  type Agent,
  type Approval,
  type CallUsage,
  GATES,
  type Role,
  type Run,
  type RunState,
  TERMINAL,
} from "./types.js";

export interface RunnerOptions {
  repo: string;
  agent: Agent;
  tsfHome?: string;
  onEvent?: EventListener;
  /** Called after every checkpoint of run.json (the API pushes it to the console). */
  onRun?: (run: Run) => void;
}

/** `advance: false` records the action but leaves the next phases to the caller (the API runs them
 *  in the background so the HTTP request returns at once). */
export interface ActOpts {
  advance?: boolean;
}

type ApprovalInput = Omit<Approval, "at">;
interface Ctx {
  run: Run;
  profile: Profile;
  trace: Trace;
}
interface AgentOk<T> {
  text: string;
  data: T;
}

export class Runner {
  private readonly busy = new Set<string>();
  private readonly pauseRequested = new Set<string>();

  private constructor(
    readonly repo: string,
    private readonly agent: Agent,
    private readonly tsfHome: string,
    private readonly onEvent?: EventListener,
    private readonly onRun?: (run: Run) => void,
  ) {}

  static async open(o: RunnerOptions): Promise<Runner> {
    const repo = await repoRoot(o.repo);
    const home = o.tsfHome ?? process.env.TSF_HOME ?? join(homedir(), ".tsf");
    return new Runner(repo, o.agent, home, o.onEvent, o.onRun);
  }

  get(id: string): Run {
    return storeLoad(this.repo, id);
  }

  isBusy(id: string): boolean {
    return this.busy.has(id);
  }

  /** Your "Pause": interrupts the agent call in flight and stops before the next phase.
   *  The run pauses in the state it was about to run, so resume repeats nothing that finished. */
  requestPause(id: string): boolean {
    if (!this.busy.has(id)) return false;
    this.pauseRequested.add(id);
    this.agent.interrupt?.();
    return true;
  }

  /** After a server restart: a run left in an automatic phase was cut off mid-way → paused. */
  recover(id: string): Run | null {
    if (this.busy.has(id)) return null;
    const ctx = this.ctx(id);
    if (isStill(ctx.run.state)) return null;
    this.halt(ctx, "paused", `the tsf server stopped during ${ctx.run.state}; resume to continue`);
    this.save(ctx.run);
    return ctx.run;
  }

  // ---------------------------------------------------------------- lifecycle

  async create(task: string): Promise<Run> {
    const profile = await loadProfile(this.repo);
    const id = makeId(task);
    const baseSha = await headSha(this.repo);
    const branch = `tsf/${id}`;
    const worktree = join(
      this.tsfHome,
      "worktrees",
      `${basename(this.repo)}-${sha256(this.repo).slice(0, 8)}`,
      id,
    );
    const now = new Date().toISOString();
    const run: Run = {
      id,
      task,
      repo: this.repo,
      profile: { name: profile.name, version: profile.version },
      baseSha,
      branch,
      worktree,
      createdAt: now,
      updatedAt: now,
      state: "shaping",
      conversation: [{ from: "you", text: task, at: now }],
      questionRounds: 0,
      checkAttempts: 0,
      repairAttempts: 0,
      sessions: {},
      usage: { totalUsd: 0, byRole: {}, byModel: {}, fake: false },
    };
    mkdirSync(runDir(this.repo, id), { recursive: true });
    writeRunFile(run, "profile.json", `${JSON.stringify(profile, null, 2)}\n`);
    await createWorktree(this.repo, worktree, branch, baseSha);
    this.save(run);
    const trace = this.trace(run);
    trace.event("run_created", { task, profile: run.profile, baseSha, branch, worktree });
    if (await isDirty(this.repo)) {
      trace.event("warning", {
        message: "Main repo has uncommitted changes; the run starts from HEAD and ignores them.",
      });
    }
    try {
      await git(this.repo, ["check-ignore", "-q", ".factory/runs/x"]);
    } catch {
      trace.event("warning", {
        message: ".factory/runs/ is not gitignored in this repo; add it to .gitignore.",
      });
    }
    return run;
  }

  /** Run automatic phases until the run reaches a gate (needs you) or a terminal state. */
  async advance(id: string): Promise<Run> {
    return this.exclusive(id, async () => {
      const ctx = this.ctx(id);
      try {
        while (!isStill(ctx.run.state)) {
          const state = ctx.run.state;
          if (this.pauseRequested.has(id)) {
            this.halt(ctx, "paused", `paused by you before ${state}`);
          } else {
            try {
              await this.step(ctx);
            } catch (err) {
              this.halt(ctx, "stopped", `internal error in ${state}: ${(err as Error).message}`);
            }
          }
          this.save(ctx.run);
        }
      } finally {
        this.pauseRequested.delete(id);
      }
      return ctx.run;
    });
  }

  async answer(id: string, text: string, by: ApprovalInput, o: ActOpts = {}): Promise<Run> {
    const run = this.mutate(id, "awaiting_answers", (ctx) => {
      ctx.run.conversation.push({ from: "you", text, at: new Date().toISOString() });
      ctx.trace.event("answer", { by, text });
      this.transition(ctx, "shaping");
    });
    return this.proceed(id, run, o);
  }

  async approvePlan(id: string, by: ApprovalInput, o: ActOpts = {}): Promise<Run> {
    const run = this.mutate(id, "plan_proposed", (ctx) => {
      ctx.run.planApproval = { ...by, at: new Date().toISOString() };
      ctx.trace.event("approval", { gate: "plan", ...ctx.run.planApproval });
      this.transition(ctx, "building");
    });
    return this.proceed(id, run, o);
  }

  async requestPlanChanges(id: string, feedback: string, by: ApprovalInput, o: ActOpts = {}): Promise<Run> {
    const run = this.mutate(id, "plan_proposed", (ctx) => {
      ctx.run.conversation.push({ from: "you", text: feedback, at: new Date().toISOString() });
      ctx.trace.event("plan_changes_requested", { by, feedback });
      this.transition(ctx, "shaping");
    });
    return this.proceed(id, run, o);
  }

  /** Stop a run that is waiting on you (any gate). Its worktree is kept for inspection. */
  async cancel(id: string, reason: string, by: ApprovalInput): Promise<Run> {
    if (this.busy.has(id)) throw new Error(`Run ${id} is busy`);
    const ctx = this.ctx(id);
    if (!GATES.includes(ctx.run.state)) {
      throw new Error(`Run ${id} is ${ctx.run.state}; only a waiting run can be cancelled`);
    }
    ctx.trace.event("cancelled", { by, reason });
    this.halt(ctx, "stopped", `cancelled by ${by.actor}: ${reason}`);
    this.save(ctx.run);
    return ctx.run;
  }

  /** Gate 2. Commits the run branch only if `diffHash` is the exact diff you looked at. */
  async approveLand(id: string, by: ApprovalInput & { diffHash: string }): Promise<Run> {
    return this.exclusive(id, async () => {
      const ctx = this.ctx(id);
      const { run } = ctx;
      if (run.state !== "awaiting_land") throw new Error(`Run ${id} is ${run.state}, not awaiting_land`);
      if (!run.diffHash || by.diffHash !== run.diffHash) {
        throw new Error("Approval refused: it does not name the diff that was reported");
      }
      run.landApproval = { ...by, at: new Date().toISOString() };
      ctx.trace.event("approval", { gate: "land", ...run.landApproval });
      const msg = `${run.plan?.title ?? run.task}\n\ntsf run ${run.id} (profile ${run.profile.name} v${run.profile.version})\nApproved-by: ${by.actor} via ${by.via}`;
      run.commitSha = await commitApproved(run.worktree, run.baseSha, run.diffHash, msg);
      ctx.trace.event("committed", { sha: run.commitSha, branch: run.branch });
      await removeWorktree(this.repo, run.worktree);
      ctx.trace.event("worktree_removed", { worktree: run.worktree });
      this.transition(ctx, "committed");
      this.writeReport(ctx);
      this.save(run);
      return run;
    });
  }

  async rejectLand(id: string, feedback: string, by: ApprovalInput): Promise<Run> {
    return this.mutate(id, "awaiting_land", (ctx) => {
      ctx.trace.event("land_rejected", { by, feedback });
      ctx.run.stopReason = `you rejected the result: ${feedback}`;
      this.transition(ctx, "closed");
      this.writeReport(ctx);
    });
  }

  async resume(id: string, o: ActOpts = {}): Promise<Run> {
    const run = this.mutate(id, "paused", (ctx) => {
      const to = ctx.run.pausedFrom ?? "shaping";
      ctx.run.pausedFrom = undefined;
      ctx.run.stopReason = undefined;
      this.transition(ctx, to, { resumed: true });
    });
    return this.proceed(id, run, o);
  }

  private proceed(id: string, run: Run, o: ActOpts): Promise<Run> {
    return o.advance === false ? Promise.resolve(run) : this.advance(id);
  }

  // ---------------------------------------------------------------- phases

  private async step(ctx: Ctx): Promise<void> {
    switch (ctx.run.state) {
      case "shaping":
        return this.shaping(ctx);
      case "building":
        return this.building(ctx);
      case "checking":
        return this.checking(ctx);
      case "repairing":
        return this.repairing(ctx);
      case "reviewing":
        return this.reviewing(ctx);
      case "reporting":
        return this.reporting(ctx);
      default:
        throw new Error(`no automatic step for state ${ctx.run.state}`);
    }
  }

  private async shaping(ctx: Ctx) {
    const { run, profile } = ctx;
    const roundsLeft = profile.limits.questionRounds - run.questionRounds;
    const r = await this.callAgent(ctx, "foreman", P.foremanPrompt(run, roundsLeft), ForemanOutputSchema, {
      resume: true,
      reject: (o) =>
        o.kind === "questions" && roundsLeft <= 0 ? "No question rounds left: output a plan." : null,
    });
    if (!r) return;
    const out = r.data;
    const at = new Date().toISOString();
    if (out.kind === "questions") {
      run.questionRounds += 1;
      run.conversation.push({ from: "foreman", text: out.questions.map((q) => `- ${q}`).join("\n"), at });
      ctx.trace.event("questions", { round: run.questionRounds, questions: out.questions });
      this.transition(ctx, "awaiting_answers");
    } else {
      run.plan = out.plan;
      run.conversation.push({ from: "foreman", text: `Plan proposed: ${out.plan.title}`, at });
      writeRunFile(run, "plan.json", `${JSON.stringify(out.plan, null, 2)}\n`);
      ctx.trace.event("plan_proposed", { plan: out.plan });
      this.transition(ctx, "plan_proposed");
    }
  }

  private async building(ctx: Ctx) {
    const { run, profile } = ctx;
    if (!run.setupDone && profile.setup.length) {
      const setup = await runChecks(profile.setup, run.worktree, scrubbedEnv(process.env, profile.checkEnv));
      writeRunFile(run, "setup.json", `${JSON.stringify(setup, null, 2)}\n`);
      ctx.trace.event("setup", {
        passed: setup.passed,
        results: setup.results.map(({ outputTail: _, ...r }) => r),
      });
      if (!setup.passed) {
        const f = setup.results.find((r) => !r.passed);
        return this.halt(ctx, "stopped", `setup failed: ${f?.name} (${f?.cmd}) → exit ${f?.exitCode}`);
      }
    }
    run.setupDone = true;
    const plan = must(ctx.run.plan, "plan");
    const r = await this.callAgent(ctx, "builder", P.builderPrompt(ctx.run, plan, ctx.profile.tools));
    if (!r) return;
    ctx.trace.event("built", { note: r.text.slice(0, 2000) });
    this.transition(ctx, "checking");
  }

  private async checking(ctx: Ctx) {
    const { run, profile } = ctx;
    run.checkAttempts += 1;
    const attempt = run.checkAttempts;
    const diff = await diffAgainstBase(run.worktree, run.baseSha);
    if (diff.files.length === 0) return this.halt(ctx, "stopped", "the change is empty — nothing to check");

    const guard = checkDiff(diff, profile.diffGuard);
    ctx.trace.event("diff_guard", {
      attempt,
      ok: guard.ok,
      violations: guard.violations,
      files: diff.files.length,
    });
    if (!guard.ok) return this.halt(ctx, "stopped", `diff-guard violation: ${guard.violations.join("; ")}`);

    const result = await runChecks(profile.checks, run.worktree, scrubbedEnv(process.env, profile.checkEnv));
    writeRunFile(run, `checks/attempt-${attempt}.json`, `${JSON.stringify(result, null, 2)}\n`);
    ctx.trace.event("checks", {
      attempt,
      passed: result.passed,
      results: result.results.map(({ outputTail: _, ...r }) => r),
    });
    if (result.passed) return this.transition(ctx, "reviewing");

    const failed = result.results.filter((r) => !r.passed);
    run.lastFailure = {
      source: "checks",
      summary: `${failed.length} of ${result.results.length} checks failed: ${failed.map((f) => f.name).join(", ")}`,
      detail: failed
        .map(
          (f) =>
            `### ${f.name} — \`${f.cmd}\` → ${f.timedOut ? "timed out" : `exit ${f.exitCode}`}\n${f.outputTail}`,
        )
        .join("\n\n"),
    };
    this.afterFailure(ctx);
  }

  private async repairing(ctx: Ctx) {
    const { run, profile } = ctx;
    const max = profile.limits.repairAttempts;
    const attempt = run.repairAttempts + 1;
    const failure = must(run.lastFailure, "lastFailure");
    const diff = await diffAgainstBase(run.worktree, run.baseSha);
    const prompt = P.repairerPrompt(
      run,
      must(run.plan, "plan"),
      failure,
      diff.stat,
      attempt,
      max,
      profile.tools,
    );
    const r = await this.callAgent(ctx, "repairer", prompt);
    if (!r) return;
    run.repairAttempts = attempt;
    ctx.trace.event("repair", {
      attempt,
      max,
      cause: failure.source,
      failure: failure.summary,
      note: r.text.slice(0, 2000),
    });
    this.transition(ctx, "checking");
  }

  private async reviewing(ctx: Ctx) {
    const { run } = ctx;
    const plan = must(run.plan, "plan");
    const diff = await diffAgainstBase(run.worktree, run.baseSha);
    const r = await this.callAgent(
      ctx,
      "reviewer",
      P.reviewerPrompt(run, plan, diff.patch, ctx.profile.checks, run.checkAttempts),
      ReviewSchema,
    );
    if (!r) return;
    const review = r.data;
    const blocking = review.findings.filter(
      (f) => f.severity === "blocking" && f.criterion < plan.acceptanceCriteria.length,
    );
    if (review.verdict === "block" && blocking.length === 0) {
      ctx.trace.event("review_block_ignored", {
        reason: "block verdict without a finding that cites a criterion",
      });
    }
    const verdict = review.verdict === "block" && blocking.length > 0 ? "block" : "pass";
    run.review = review;
    writeRunFile(run, `review-${run.checkAttempts}.json`, `${JSON.stringify(review, null, 2)}\n`);
    ctx.trace.event("review", { verdict, findings: review.findings });
    if (verdict === "pass") return this.transition(ctx, "reporting");

    run.lastFailure = {
      source: "review",
      summary: `reviewer blocked on ${blocking.length} acceptance criteria`,
      detail: blocking
        .map((f) => `- criterion ${f.criterion} ("${plan.acceptanceCriteria[f.criterion]}"): ${f.detail}`)
        .join("\n"),
    };
    this.afterFailure(ctx);
  }

  private async reporting(ctx: Ctx) {
    const { run } = ctx;
    const diff = await diffAgainstBase(run.worktree, run.baseSha);
    run.diffHash = diff.hash;
    writeRunFile(run, "final.diff", diff.patch);
    ctx.trace.event("final_diff", { hash: diff.hash, files: diff.files, stat: diff.stat });
    const facts = renderReport(run, readEvents(runDir(run.repo, run.id)), { forSummarizer: true });
    const r = await this.callAgent(ctx, "summarizer", P.summarizerPrompt(run, facts), undefined, {
      soft: true,
    });
    if (isStill(run.state)) return; // integrity violation during the summary
    if (r) run.narrative = r.text.trim();
    this.transition(ctx, "awaiting_land");
    this.writeReport(ctx);
  }

  /** A failure (checks or review) either buys a repair attempt or ends the run. */
  private afterFailure(ctx: Ctx) {
    const { run, profile } = ctx;
    if (run.repairAttempts < profile.limits.repairAttempts) return this.transition(ctx, "repairing");
    this.halt(
      ctx,
      "stopped",
      `still failing after ${run.repairAttempts} repair attempt(s): ${run.lastFailure?.summary ?? "unknown"}`,
    );
  }

  // ---------------------------------------------------------------- agent calls

  private async callAgent<T = string>(
    ctx: Ctx,
    role: Role,
    rp: P.RolePrompt,
    schema?: z.ZodType<T>,
    opts: { resume?: boolean; soft?: boolean; reject?: (o: T) => string | null } = {},
  ): Promise<AgentOk<T> | null> {
    const { run, profile, trace } = ctx;
    const limits = profile.limits.phases[role];
    let model = profile.models[role];
    let note = "";
    for (let tries = 0; tries < 3; tries++) {
      const remaining = profile.limits.runBudgetUsd - run.usage.totalUsd;
      if (remaining <= 0) {
        if (opts.soft) return null;
        this.halt(
          ctx,
          "stopped",
          `run budget reached ($${run.usage.totalUsd.toFixed(2)} of $${profile.limits.runBudgetUsd.toFixed(2)} estimated)`,
        );
        return null;
      }
      const before = snapshot([run.repo, run.worktree]);
      const res = await this.agent.call({
        role,
        runId: run.id,
        cwd: run.worktree,
        model,
        instructions: rp.instructions,
        prompt: note ? `${rp.prompt}\n\n## Correction\n${note}` : rp.prompt,
        maxTurns: limits.maxTurns,
        maxBudgetUsd: Math.min(limits.maxBudgetUsd, remaining),
        outputSchema: schema,
        resumeSession: opts.resume ? run.sessions[role] : undefined,
        policy: { role, worktree: run.worktree, profile },
        onEvent: (kind, data) => trace.event(kind, { role, ...data }),
      });
      this.account(run, role, res.usage);
      if (res.sessionId) run.sessions[role] = res.sessionId;
      trace.event("agent_call", {
        role,
        model,
        status: res.status,
        turns: res.usage.turns,
        costUsd: res.usage.costUsd,
        models: res.usage.models,
        fake: res.usage.fake,
        error: res.error,
      });
      for (const rl of res.rateLimits ?? []) trace.event("rate_limit", { role, ...rl });

      const tampered = compare(before, snapshot([run.repo, run.worktree]));
      if (tampered.length) {
        this.halt(
          ctx,
          "stopped",
          `integrity: ${role} changed protected files (${tampered.slice(0, 5).join("; ")})`,
        );
        return null;
      }
      if (res.status === "usage_limit" || res.status === "model_unavailable") {
        const fb = role === "foreman" ? profile.models.foremanFallback : undefined;
        if (fb && model !== fb) {
          const reason = res.status === "usage_limit" ? "usage limit" : "model unavailable";
          trace.event("model_fallback", { role, from: model, to: fb, reason });
          model = fb;
          continue;
        }
        if (res.status === "model_unavailable") {
          this.halt(ctx, "stopped", `${role}: ${res.error ?? `model ${model} unavailable`}`);
          return null;
        }
        if (opts.soft) return null;
        this.halt(ctx, "paused", `usage limit reached during ${role}; resume when your limits reset`);
        return null;
      }
      if (res.status === "interrupted") {
        this.halt(ctx, "paused", `interrupted during ${role}`);
        return null;
      }
      if (res.status !== "ok") {
        if (opts.soft) return null;
        const why =
          res.status === "budget"
            ? `phase budget ($${limits.maxBudgetUsd}) reached`
            : `agent error: ${res.error ?? "unknown"}`;
        this.halt(ctx, "stopped", `${role}: ${why}`);
        return null;
      }
      if (!schema) return { text: res.text, data: res.text as T };
      const parsed = schema.safeParse(res.structured);
      const rejected = parsed.success ? opts.reject?.(parsed.data) : null;
      if (parsed.success && !rejected) return { text: res.text, data: parsed.data };
      note =
        rejected ??
        `Your output did not match the required schema: ${parsed.error?.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`;
      trace.event("invalid_output", { role, note, got: res.text.slice(0, 500) });
    }
    if (opts.soft) return null;
    this.halt(ctx, "stopped", `${role} did not produce valid output after retries`);
    return null;
  }

  private account(run: Run, role: Role, u: CallUsage) {
    run.usage.totalUsd += u.costUsd;
    run.usage.byRole[role] = (run.usage.byRole[role] ?? 0) + u.costUsd;
    run.usage.fake ||= u.fake;
    for (const [m, mu] of Object.entries(u.models)) {
      const cur = run.usage.byModel[m] ?? {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUsd: 0,
      };
      cur.inputTokens += mu.inputTokens;
      cur.outputTokens += mu.outputTokens;
      cur.cacheReadInputTokens += mu.cacheReadInputTokens;
      cur.cacheCreationInputTokens += mu.cacheCreationInputTokens;
      cur.costUsd += mu.costUsd;
      run.usage.byModel[m] = cur;
    }
  }

  // ---------------------------------------------------------------- plumbing

  private transition(ctx: Ctx, to: RunState, extra: Record<string, unknown> = {}) {
    const from = ctx.run.state;
    ctx.run.state = to;
    ctx.trace.event("state", { from, to, ...extra });
  }

  private halt(ctx: Ctx, to: "stopped" | "paused", reason: string) {
    if (to === "paused") ctx.run.pausedFrom = ctx.run.state;
    ctx.run.stopReason = reason;
    ctx.trace.event(to, { reason });
    this.transition(ctx, to);
    this.writeReport(ctx);
  }

  private save(run: Run) {
    saveRun(run);
    this.onRun?.(run);
  }

  private writeReport(ctx: Ctx) {
    const md = renderReport(ctx.run, readEvents(runDir(ctx.run.repo, ctx.run.id)));
    writeRunFile(ctx.run, "report.md", md);
  }

  private trace(run: Run) {
    return new Trace(run.id, runDir(run.repo, run.id), this.onEvent);
  }

  private ctx(id: string): Ctx {
    const run = storeLoad(this.repo, id);
    const profile = ProfileSchema.parse(
      JSON.parse(readFileSync(join(runDir(this.repo, id), "profile.json"), "utf8")),
    );
    return { run, profile, trace: this.trace(run) };
  }

  private mutate(id: string, expected: RunState, fn: (ctx: Ctx) => void): Run {
    if (this.busy.has(id)) throw new Error(`Run ${id} is busy`);
    const ctx = this.ctx(id);
    if (ctx.run.state !== expected) throw new Error(`Run ${id} is ${ctx.run.state}, not ${expected}`);
    fn(ctx);
    this.save(ctx.run);
    return ctx.run;
  }

  private async exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (this.busy.has(id)) throw new Error(`Run ${id} is busy`);
    this.busy.add(id);
    try {
      return await fn();
    } finally {
      this.busy.delete(id);
    }
  }
}

export function isStill(s: RunState): boolean {
  return GATES.includes(s) || TERMINAL.includes(s);
}

function must<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`missing ${what}`);
  return v;
}

export function makeId(task: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const slug =
    task
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .split("-")
      .slice(0, 5)
      .join("-") || "run";
  return `${stamp}-${slug}-${Math.random().toString(16).slice(2, 6)}`;
}
