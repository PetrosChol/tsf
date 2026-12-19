// Pure projections of a run's trace into what the console shows. No React here, so it is
// unit-tested directly (feed.test.ts).
import type { Plan, ProfileSummary, Review, Run, RunState, TraceEvent } from "./types";

export type Tone = "ok" | "warn" | "bad" | "info" | "needs";

export type FeedItem =
  | { kind: "you"; at: string; text: string; label?: string }
  | { kind: "foreman"; at: string; questions: string[] }
  | { kind: "plan"; at: string; plan: Plan; version: number; approved?: { at: string; actor: string } }
  | { kind: "agent"; at: string; role: string; title: string; text: string }
  | {
      kind: "checks";
      at: string;
      attempt: number;
      passed: boolean;
      results: {
        name: string;
        cmd: string;
        passed: boolean;
        exitCode: number | null;
        timedOut: boolean;
        durationMs: number;
      }[];
    }
  | { kind: "review"; at: string; verdict: "pass" | "block"; findings: Review["findings"] }
  | {
      kind: "permission";
      at: string;
      role: string;
      tool: string;
      input: string;
      allowed: boolean;
      note?: string;
      by: string;
    }
  | { kind: "system"; at: string; tone: Tone; title: string; text?: string };

const str = (v: unknown) => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));

export function buildFeed(events: TraceEvent[]): FeedItem[] {
  const out: FeedItem[] = [];
  let planVersion = 0;
  for (const e of events) {
    const at = e.ts;
    switch (e.kind) {
      case "run_created":
        out.push({ kind: "you", at, text: str(e.task) });
        break;
      case "questions":
        out.push({ kind: "foreman", at, questions: (e.questions as string[]) ?? [] });
        break;
      case "answer":
        out.push({ kind: "you", at, text: str(e.text) });
        break;
      case "plan_proposed":
        planVersion += 1;
        out.push({ kind: "plan", at, plan: e.plan as Plan, version: planVersion });
        break;
      case "plan_changes_requested":
        out.push({ kind: "you", at, text: str(e.feedback), label: "changes requested" });
        break;
      case "approval": {
        if (e.gate === "plan") {
          const last = [...out].reverse().find((i) => i.kind === "plan");
          if (last && last.kind === "plan") last.approved = { at, actor: str(e.actor) };
        }
        break;
      }
      case "setup": {
        const passed = Boolean(e.passed);
        const results = (e.results as { name: string; cmd: string }[]) ?? [];
        out.push({
          kind: "system",
          at,
          tone: passed ? "ok" : "bad",
          title: passed ? "Setup done" : "Setup failed",
          text: results.map((r) => r.cmd).join(" · "),
        });
        break;
      }
      case "built":
        out.push({ kind: "agent", at, role: "builder", title: "Builder", text: str(e.note) });
        break;
      case "diff_guard":
        if (!e.ok)
          out.push({
            kind: "system",
            at,
            tone: "bad",
            title: "Diff guard: violation",
            text: ((e.violations as string[]) ?? []).join("; "),
          });
        break;
      case "checks":
        out.push({
          kind: "checks",
          at,
          attempt: Number(e.attempt),
          passed: Boolean(e.passed),
          results: (e.results as Extract<FeedItem, { kind: "checks" }>["results"]) ?? [],
        });
        break;
      case "repair":
        out.push({
          kind: "agent",
          at,
          role: "repairer",
          title: `Repairer · attempt ${e.attempt} of ${e.max}`,
          text: `Fixing: ${str(e.failure)}\n\n${str(e.note)}`.trim(),
        });
        break;
      case "review":
        out.push({
          kind: "review",
          at,
          verdict: e.verdict === "block" ? "block" : "pass",
          findings: (e.findings as Review["findings"]) ?? [],
        });
        break;
      case "review_block_ignored":
        out.push({ kind: "system", at, tone: "warn", title: "Review block ignored", text: str(e.reason) });
        break;
      case "guard":
        if (e.decision === "deny")
          out.push({
            kind: "system",
            at,
            tone: "warn",
            title: `Guard refused ${str(e.role)} ${str(e.tool)}`,
            text: `${str(e.input)} — ${str(e.reason)}`,
          });
        break;
      case "tool_result":
        if (e.failed === true)
          out.push({
            kind: "system",
            at,
            tone: "warn",
            title: `${str(e.role)}'s command failed`,
            text: `\`${str(e.command)}\` — ${str(e.tail).split("\n").filter(Boolean).at(-1) ?? ""}`,
          });
        break;
      case "permission":
        out.push({
          kind: "permission",
          at,
          role: str(e.role),
          tool: str(e.tool),
          input: str(e.input),
          allowed: Boolean(e.allowed),
          note: e.note ? str(e.note) : undefined,
          by: str(e.by),
        });
        break;
      case "invalid_output":
        out.push({
          kind: "system",
          at,
          tone: "warn",
          title: `${str(e.role)} output did not fit the schema — retrying`,
          text: str(e.note),
        });
        break;
      case "model_fallback":
        out.push({
          kind: "system",
          at,
          tone: "warn",
          title: `Model fallback: ${str(e.from)} → ${str(e.to)}`,
          text: str(e.reason),
        });
        break;
      case "warning":
        out.push({ kind: "system", at, tone: "warn", title: "Warning", text: str(e.message) });
        break;
      case "final_diff":
        out.push({
          kind: "system",
          at,
          tone: "info",
          title: `Ready for your review — ${((e.files as unknown[]) ?? []).length} file(s) changed`,
          text: `diff ${str(e.hash).slice(0, 12)}`,
        });
        break;
      case "paused":
        out.push({ kind: "system", at, tone: "warn", title: "Paused", text: str(e.reason) });
        break;
      case "stopped":
        out.push({ kind: "system", at, tone: "bad", title: "Stopped", text: str(e.reason) });
        break;
      case "cancelled":
        out.push({ kind: "you", at, text: str(e.reason), label: "stopped the run" });
        break;
      case "land_rejected":
        out.push({ kind: "you", at, text: str(e.feedback), label: "rejected the result" });
        break;
      case "committed":
        out.push({
          kind: "system",
          at,
          tone: "ok",
          title: `Committed ${str(e.sha).slice(0, 12)} on ${str(e.branch)}`,
          text: "Not pushed. Push or merge is yours.",
        });
        break;
      case "state":
        if (e.resumed) out.push({ kind: "system", at, tone: "info", title: `Resumed → ${str(e.to)}` });
        break;
    }
  }
  return out;
}

// ------------------------------------------------------------------ status + steps

export function statusOf(run: Run, maxRepairs?: number): { label: string; tone: Tone; live: boolean } {
  const m = maxRepairs ?? "?";
  const map: Record<RunState, { label: string; tone: Tone; live: boolean }> = {
    shaping: { label: "Foreman is thinking", tone: "info", live: true },
    awaiting_answers: { label: "Questions for you", tone: "needs", live: false },
    plan_proposed: { label: "Plan waiting for your approval", tone: "needs", live: false },
    building: { label: "Building", tone: "info", live: true },
    checking: { label: `Running checks — attempt ${run.checkAttempts + 1}`, tone: "info", live: true },
    repairing: { label: `Repairing — attempt ${run.repairAttempts + 1} of ${m}`, tone: "warn", live: true },
    reviewing: { label: "Reviewing", tone: "info", live: true },
    reporting: { label: "Writing the report", tone: "info", live: true },
    awaiting_land: { label: "Ready — approve the commit", tone: "needs", live: false },
    committed: { label: "Committed (not pushed)", tone: "ok", live: false },
    closed: { label: "Closed — you rejected it", tone: "warn", live: false },
    stopped: { label: "Stopped", tone: "bad", live: false },
    paused: { label: "Paused", tone: "warn", live: false },
  };
  return map[run.state];
}

/** Short pill for the sidebar. */
export function shortStatus(state: RunState, repairs: number): { label: string; tone: Tone } {
  switch (state) {
    case "repairing":
      return { label: `repair ${repairs + 1}`, tone: "warn" };
    case "awaiting_answers":
      return { label: "questions", tone: "needs" };
    case "plan_proposed":
      return { label: "plan ready", tone: "needs" };
    case "awaiting_land":
      return { label: "awaiting commit", tone: "needs" };
    case "committed":
      return { label: "committed", tone: "ok" };
    case "closed":
      return { label: "closed", tone: "warn" };
    case "stopped":
      return { label: repairs ? `stopped · ${repairs} repairs` : "stopped", tone: "bad" };
    case "paused":
      return { label: "paused", tone: "warn" };
    default:
      return { label: state, tone: "info" };
  }
}

export type StepState = "done" | "now" | "todo" | "bad" | "needs";
export interface Step {
  name: string;
  sub: string;
  state: StepState;
}

const PHASE: Partial<Record<RunState, number>> = {
  shaping: 0,
  awaiting_answers: 0,
  plan_proposed: 1,
  building: 2,
  checking: 3,
  repairing: 4,
  reviewing: 5,
  reporting: 5,
  awaiting_land: 6,
};

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/** Where did a stopped/paused/closed run end? The last phase it entered. */
function lastPhase(run: Run, events: TraceEvent[]): number {
  if (run.state === "paused" && run.pausedFrom) return PHASE[run.pausedFrom] ?? 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e?.kind === "state" && typeof e.from === "string") {
      const p = PHASE[e.from as RunState];
      if (p !== undefined) return p;
    }
  }
  return 0;
}

export function steps(run: Run, events: TraceEvent[], profile?: ProfileSummary): Step[] {
  const models = profile?.ok ? profile.models : undefined;
  const maxRepairs = profile?.ok ? profile.limits.repairAttempts : undefined;
  const lastChecks = [...events].reverse().find((e) => e.kind === "checks");
  const subs = [
    `${models?.foreman ?? "foreman"} · ${run.questionRounds} Q`,
    run.planApproval ? `✓ ${hhmm(run.planApproval.at)}` : run.plan ? "for you" : "—",
    models?.builder ?? "builder",
    lastChecks ? `#${lastChecks.attempt} ${lastChecks.passed ? "passed" : "failed"}` : "deterministic",
    `${run.repairAttempts} / ${maxRepairs ?? "?"}`,
    run.review ? (run.review.verdict === "pass" ? "passed" : "blocked") : (models?.reviewer ?? "reviewer"),
    run.landApproval ? `✓ ${hhmm(run.landApproval.at)}` : "you",
  ];
  const names = ["Shape", "Plan", "Build", "Check", "Repair", "Review", "Approve"];
  const terminal = run.state === "committed";
  const ended = run.state === "stopped" || run.state === "paused" || run.state === "closed";
  const at = terminal ? 7 : ended ? lastPhase(run, events) : (PHASE[run.state] ?? 0);
  const gate =
    run.state === "awaiting_answers" || run.state === "plan_proposed" || run.state === "awaiting_land";
  return names.map((name, i) => {
    let state: StepState = i < at ? "done" : i === at ? "now" : "todo";
    if (i === at && gate) state = "needs";
    if (i === at && run.state === "stopped") state = "bad";
    if (i === at && run.state === "closed") state = "bad";
    // repair is skipped when the first check run passed
    if (name === "Repair" && state === "done" && run.repairAttempts === 0)
      return { name, sub: "not needed", state };
    return { name, sub: subs[i] ?? "", state };
  });
}

// ------------------------------------------------------------------ diff

export interface DiffFile {
  path: string;
  added: number;
  removed: number;
  hunks: { header: string; lines: { t: "+" | "-" | " "; text: string; a?: number; b?: number }[] }[];
}

export function parseDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let f: DiffFile | undefined;
  let hunk: DiffFile["hunks"][number] | undefined;
  let a = 0;
  let b = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const m = / b\/(.*)$/.exec(line);
      f = { path: m?.[1] ?? line, added: 0, removed: 0, hunks: [] };
      files.push(f);
      hunk = undefined;
    } else if (!f) {
    } else if (line.startsWith("@@")) {
      const m = /@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      a = Number(m?.[1] ?? 0);
      b = Number(m?.[2] ?? 0);
      hunk = { header: line, lines: [] };
      f.hunks.push(hunk);
    } else if (hunk && line.startsWith("+")) {
      hunk.lines.push({ t: "+", text: line.slice(1), b: b++ });
      f.added++;
    } else if (hunk && line.startsWith("-")) {
      hunk.lines.push({ t: "-", text: line.slice(1), a: a++ });
      f.removed++;
    } else if (hunk && line.startsWith(" ")) {
      hunk.lines.push({ t: " ", text: line.slice(1), a: a++, b: b++ });
    }
  }
  return files;
}

export function money(usd: number): string {
  return `$${usd < 0.1 && usd > 0 ? usd.toFixed(3) : usd.toFixed(2)}`;
}
