import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Actor, Job, Tier } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export interface JobInput {
  name?: string;
  kind?: "shell" | "agent";
  command?: string;
  task?: string;
  tier?: Tier;
  budget_usd?: number;
  time_limit_seconds?: number;
  restart_on_boot?: boolean;
  notify?: boolean;
}

function findBash(): string | null {
  if (process.platform !== "win32") return "/bin/bash";
  for (const base of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]) {
    if (base && existsSync(join(base, "Git", "bin", "bash.exe"))) return join(base, "Git", "bin", "bash.exe");
  }
  return null;
}

/**
 * Durable jobs: long-running background work that outlives a chat turn.
 *  - shell: a command in the workspace, output captured to data/jobs/<id>.log
 *  - agent: a budgeted background agent task (runs through the subagent service)
 * State is in SQLite. On boot, jobs that were running are marked interrupted and restarted
 * when they were started with restart_on_boot.
 */
export class JobService {
  private f: Factory;
  private procs = new Map<string, ChildProcess>();
  private agentRuns = new Map<string, string>(); // job id -> subagent id
  private timers = new Map<string, NodeJS.Timeout>();
  private stopping = new Set<string>();

  constructor(f: Factory) {
    this.f = f;
  }

  start(): void {
    for (const job of this.list()) {
      if (job.status !== "running" && job.status !== "queued") continue;
      this.log(job.id, `\n[factory] server restarted while this job was ${job.status}\n`);
      this.update(job.id, { status: "interrupted", endedAt: Date.now() });
      this.f.traces.add({ kind: "job", title: `${job.name} (${job.id}) interrupted by restart`, data: { id: job.id } });
      if (job.restartOnBoot) this.launch(this.get(job.id)!);
    }
  }

  async close(): Promise<void> {
    for (const id of [...this.procs.keys(), ...this.agentRuns.keys()]) {
      try {
        this.stop(id, true);
      } catch {
        /* already gone */
      }
    }
  }

  list(status?: string): Job[] {
    const rows = status ? this.f.db.all("SELECT * FROM jobs WHERE status = ? ORDER BY created_at DESC, rowid DESC LIMIT 200", status) : this.f.db.all("SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT 200");
    return rows.map(toJob);
  }

  get(id: string): Job | undefined {
    const r = this.f.db.get("SELECT * FROM jobs WHERE id = ?", id);
    return r ? toJob(r) : undefined;
  }

  read(id: string, tail = 80): Job & { log: string } {
    const job = this.get(id);
    if (!job) throw new Error(`No job with id "${id}"`);
    const file = this.logFile(id);
    const lines = existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/) : [];
    const n = Math.min(Math.max(Math.floor(tail) || 80, 1), 2000);
    return { ...job, log: lines.slice(-n).join("\n") };
  }

  run(input: JobInput, actor: Actor): Job {
    const name = (input.name ?? "").trim();
    if (!name) throw new Error("name is required");
    const kind = input.kind ?? (input.command ? "shell" : "agent");
    if (kind !== "shell" && kind !== "agent") throw new Error('kind must be "shell" or "agent"');
    if (kind === "shell" && !input.command?.trim()) throw new Error("A shell job needs a command");
    if (kind === "agent" && !input.task?.trim()) throw new Error("An agent job needs a task");
    if (input.time_limit_seconds !== undefined && !(input.time_limit_seconds > 0)) throw new Error("time_limit_seconds must be above 0");
    const n = this.f.db.kvGet("jobs.counter", 0) + 1;
    this.f.db.kvSet("jobs.counter", n);
    const id = `job-${n}`;
    const spec: Job["spec"] = { command: input.command?.trim(), task: input.task?.trim(), tier: input.tier, budgetUsd: input.budget_usd, timeLimitSeconds: input.time_limit_seconds };
    this.f.db.run(
      "INSERT INTO jobs(id, name, kind, spec_json, status, restart_on_boot, notify, created_at) VALUES(?,?,?,?, 'queued', ?, ?, ?)",
      id, name, kind, JSON.stringify(spec), input.restart_on_boot ? 1 : 0, input.notify ? 1 : 0, Date.now(),
    );
    writeFileSync(this.logFile(id), "");
    if (actor === "agent") this.f.traces.add({ kind: "job", title: `${name} (${id}) started by the agent`, data: { id, kind, spec } });
    this.launch(this.get(id)!);
    return this.get(id)!;
  }

  stop(id: string, quiet = false): Job {
    const job = this.get(id);
    if (!job) throw new Error(`No job with id "${id}"`);
    if (job.status !== "running" && job.status !== "queued") {
      if (quiet) return job;
      throw new Error(`Job ${id} is not running (status: ${job.status})`);
    }
    this.stopping.add(id);
    const proc = this.procs.get(id);
    if (proc?.pid) {
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
      else proc.kill("SIGTERM");
    }
    const sa = this.agentRuns.get(id);
    if (sa) this.f.subagents.stop(sa);
    if (!proc && !sa) this.settle(id, "stopped", null);
    return this.get(id)!;
  }

  private launch(job: Job): void {
    this.update(job.id, { status: "running", startedAt: Date.now(), endedAt: null, exitCode: null });
    this.emit();
    if (job.kind === "shell") this.launchShell(job);
    else this.launchAgent(job);
  }

  private launchShell(job: Job): void {
    const bash = findBash();
    const command = job.spec.command!;
    this.log(job.id, `[factory] $ ${command}\n`);
    let proc: ChildProcess;
    try {
      proc = bash ? spawn(bash, ["-c", command], { cwd: this.f.config.workspace, windowsHide: true }) : spawn(command, { cwd: this.f.config.workspace, shell: true, windowsHide: true });
    } catch (err) {
      this.log(job.id, `[factory] could not start: ${(err as Error).message}\n`);
      this.settle(job.id, "failed", null);
      return;
    }
    this.procs.set(job.id, proc);
    proc.stdout?.on("data", (d) => this.log(job.id, d.toString()));
    proc.stderr?.on("data", (d) => this.log(job.id, d.toString()));
    proc.on("error", (err) => {
      this.log(job.id, `[factory] ${err.message}\n`);
      this.procs.delete(job.id);
      this.settle(job.id, "failed", null);
    });
    proc.on("close", (code) => {
      if (!this.procs.delete(job.id)) return;
      this.settle(job.id, this.stopping.has(job.id) ? "stopped" : code === 0 ? "done" : "failed", code);
    });
    if (job.spec.timeLimitSeconds) {
      this.timers.set(job.id, setTimeout(() => {
        this.log(job.id, `\n[factory] time limit of ${job.spec.timeLimitSeconds}s reached\n`);
        this.stop(job.id, true);
      }, job.spec.timeLimitSeconds * 1000));
    }
  }

  private launchAgent(job: Job): void {
    try {
      const run = this.f.subagents.run({ name: job.name, task: job.spec.task, tier: job.spec.tier, budget_usd: job.spec.budgetUsd, time_limit_seconds: job.spec.timeLimitSeconds, specialization: "You carry out a background job for a software factory. Work through the task fully, then report what you did and what you found." }, "job");
      this.agentRuns.set(job.id, run.id);
      this.log(job.id, `[factory] agent job running as ${run.id} (tier ${run.tier}, budget $${run.budgetUsd}, ${run.timeLimitSeconds}s)\n`);
      void this.f.subagents.wait(run.id).then((done) => {
        this.agentRuns.delete(job.id);
        this.log(job.id, `${done.answer}\n[factory] ${done.status}, cost $${done.cost.toFixed(6)}\n`);
        this.f.db.run("UPDATE jobs SET cost = ?, result = ? WHERE id = ?", done.cost, done.answer, job.id);
        this.settle(job.id, done.status === "done" ? "done" : done.status === "stopped" ? "stopped" : "failed", null);
      });
    } catch (err) {
      this.log(job.id, `[factory] could not start: ${(err as Error).message}\n`);
      this.settle(job.id, "failed", null);
    }
  }

  private settle(id: string, status: Job["status"], exitCode: number | null): void {
    const timer = this.timers.get(id);
    if (timer) clearTimeout(timer);
    this.timers.delete(id);
    this.stopping.delete(id);
    this.update(id, { status, exitCode, endedAt: Date.now() });
    const job = this.get(id)!;
    this.log(id, `[factory] ${status}${exitCode !== null ? ` (exit ${exitCode})` : ""}\n`);
    this.f.traces.add({ kind: "job", title: `${job.name} (${id}) ${status}`, data: { id, kind: job.kind, exitCode }, cost: job.cost, durationMs: job.startedAt ? job.endedAt! - job.startedAt : 0 });
    this.emit();
    if (job.notify && !this.f.closing) {
      const tail = this.read(id, 20).log;
      this.f.agent.enqueue({ source: "job", label: job.name, mode: "queue", text: `Job ${id} "${job.name}" finished with status ${status}${exitCode !== null ? ` (exit ${exitCode})` : ""}.\nLast output:\n${tail.slice(-1500)}` });
    }
  }

  private update(id: string, patch: Partial<Pick<Job, "status" | "exitCode" | "startedAt" | "endedAt">>): void {
    const cur = this.get(id)!;
    const next = { ...cur, ...patch };
    this.f.db.run("UPDATE jobs SET status = ?, exit_code = ?, started_at = ?, ended_at = ? WHERE id = ?", next.status, next.exitCode, next.startedAt, next.endedAt, id);
  }

  private logFile(id: string): string {
    return join(this.f.config.dataDir, "jobs", `${id}.log`);
  }

  private log(id: string, text: string): void {
    try {
      appendFileSync(this.logFile(id), text);
    } catch {
      /* data dir removed during shutdown */
    }
  }

  private emit(): void {
    this.f.hub.emit("job", { jobs: this.list() });
  }
}

function toJob(r: any): Job {
  return {
    id: r.id, name: r.name, kind: r.kind, spec: JSON.parse(r.spec_json), status: r.status, exitCode: r.exit_code, cost: r.cost,
    startedAt: r.started_at, endedAt: r.ended_at, restartOnBoot: !!r.restart_on_boot, notify: !!r.notify, result: r.result ?? undefined,
  };
}
