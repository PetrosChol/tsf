// report.md is rendered by code from run.json + events.jsonl. Every number in it is a fact
// from the trace; the only agent-written text is the clearly labelled narrative.
import type { Run, TraceEvent } from "../core/types.js";

interface CheckEvt {
  attempt: number;
  passed: boolean;
  results: {
    name: string;
    passed: boolean;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
  }[];
}
interface CallEvt {
  role: string;
  model: string;
  status: string;
  turns: number;
  costUsd: number;
  fake: boolean;
  models: Record<
    string,
    {
      inputTokens: number;
      outputTokens: number;
      cacheReadInputTokens: number;
      cacheCreationInputTokens: number;
    }
  >;
}

const OUTCOME: Record<Run["state"], string> = {
  shaping: "🟣 Shaping",
  awaiting_answers: "🟡 Waiting for your answers",
  plan_proposed: "🟡 Plan waiting for your approval",
  building: "🔵 Building",
  checking: "🔵 Checking",
  repairing: "🟠 Repairing",
  reviewing: "🔵 Reviewing",
  reporting: "🔵 Reporting",
  awaiting_land: "✅ Done — waiting for your approval to commit",
  committed: "✅ Committed on the run branch (not pushed)",
  closed: "✖ Closed by you",
  stopped: "⛔ Stopped",
  paused: "⏸ Paused",
};

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const usd = (n: number) => `$${n.toFixed(2)}`;
// Local time, like the console (the first real report said 14:42 in UTC while the console said 15:42).
const pad = (n: number) => String(n).padStart(2, "0");
const time = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
function zone(): string {
  const m = -new Date().getTimezoneOffset();
  return `UTC${m >= 0 ? "+" : "-"}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;
}

function needsYou(run: Run): string[] {
  switch (run.state) {
    case "awaiting_answers":
      return ["Answer the foreman's questions."];
    case "plan_proposed":
      return ["Approve the plan, or request changes."];
    case "awaiting_land":
      return [
        `Approve or reject committing diff \`${run.diffHash?.slice(0, 12)}\` to branch \`${run.branch}\`.`,
        "After a commit, pushing and merging stay with you.",
      ];
    case "stopped":
      return [
        "Decide: start a new run with a sharper task, adjust the profile (limits, checks, prompts), or drop it.",
        `The worktree is kept for inspection: \`${run.worktree}\`.`,
      ];
    case "paused":
      return ["Resume the run when ready (it continues from where it paused)."];
    default:
      return [];
  }
}

export function renderReport(run: Run, events: TraceEvent[], opts: { forSummarizer?: boolean } = {}): string {
  const of = <T>(kind: string) => events.filter((e) => e.kind === kind) as unknown as (TraceEvent & T)[];
  const checks = of<CheckEvt>("checks");
  const repairs = of<{ attempt: number; cause: string; failure: string }>("repair");
  const reviews = of<{
    verdict: string;
    findings: { criterion: number; severity: string; detail: string }[];
  }>("review");
  const calls = of<CallEvt>("agent_call");
  const guards = of<{ attempt: number; ok: boolean; violations: string[] }>("diff_guard");
  const finalDiff = of<{ hash: string; stat: string; files: { status: string; path: string }[] }>(
    "final_diff",
  ).at(-1);
  const warnings = of<{ message: string }>("warning");
  const fallbacks = of<{ from: string; to: string }>("model_fallback");
  const L: string[] = [];

  L.push(`# tsf run report — ${run.plan?.title ?? run.task}`, "");
  L.push(`**Outcome:** ${OUTCOME[run.state]}${run.stopReason ? ` — ${run.stopReason}` : ""}`);
  if (run.commitSha) L.push(`**Commit:** \`${run.commitSha.slice(0, 12)}\` on \`${run.branch}\``);
  L.push(
    "",
    `Run \`${run.id}\` · profile \`${run.profile.name}\` v${run.profile.version} · base \`${run.baseSha.slice(0, 8)}\` · branch \`${run.branch}\``,
  );
  L.push(
    "",
    run.usage.fake
      ? "> ⚠️ **Scripted fake agent.** Agent output and usage figures are simulated; checks, guards and git are real."
      : `> Usage figures are the SDK's client-side estimates, not a bill. Plan-limit bars: \`/usage\` in Claude Code. Times are local (${zone()}).`,
  );

  const needs = needsYou(run);
  if (needs.length && !opts.forSummarizer)
    L.push("", "## Needs your decision", ...needs.map((n) => `- ${n}`));

  L.push("", "## Task", run.task);
  if (run.narrative && !opts.forSummarizer)
    L.push("", "## Summary *(written by the summarizer agent)*", run.narrative);

  if (run.plan) {
    const lastReview = reviews.at(-1);
    L.push("", "## Plan and acceptance criteria", run.plan.summary, "");
    run.plan.acceptanceCriteria.forEach((c, i) => {
      const blocking = lastReview?.findings.find((f) => f.criterion === i && f.severity === "blocking");
      const mark = !lastReview ? "·" : blocking && lastReview.verdict === "block" ? "✗" : "✓";
      L.push(`${i}. ${mark} ${c}${blocking ? ` — *${blocking.detail}*` : ""}`);
    });
    if (run.planApproval)
      L.push(
        "",
        `Plan approved by **${run.planApproval.actor}** (${run.planApproval.via}) at ${time(run.planApproval.at)}.`,
      );
  }

  if (checks.length) {
    const names = checks[0]?.results.map((r) => r.name) ?? [];
    L.push("", "## Checks (run by the factory, not by an agent)", "");
    L.push(`| attempt | ${names.join(" | ")} | result |`, `|---|${names.map(() => "---").join("|")}|---|`);
    for (const c of checks) {
      const cells = c.results.map((r) =>
        r.passed ? "✓" : r.timedOut ? "⏱ timeout" : `✗ exit ${r.exitCode}`,
      );
      L.push(`| ${c.attempt} | ${cells.join(" | ")} | ${c.passed ? "**pass**" : "fail"} |`);
    }
  }

  if (repairs.length) {
    L.push("", "## Repairs");
    for (const r of repairs) L.push(`- attempt ${r.attempt} (after ${r.cause}): ${r.failure}`);
  }

  if (reviews.length) {
    L.push("", "## Review");
    reviews.forEach((r, i) => {
      L.push(`- round ${i + 1}: **${r.verdict}**${r.findings.length ? "" : " — no findings"}`);
      for (const f of r.findings) L.push(`  - [${f.severity}] criterion ${f.criterion}: ${f.detail}`);
    });
  }

  L.push("", "## Guardrails");
  const bad = guards.filter((g) => !g.ok);
  L.push(
    bad.length
      ? `- diff-guard: **violation** — ${bad.flatMap((g) => g.violations).join("; ")}`
      : `- diff-guard: passed on ${guards.length} check attempt(s)`,
  );
  const integrity = run.stopReason?.startsWith("integrity")
    ? `**violation** — ${run.stopReason}`
    : "no protected file changed";
  L.push(`- integrity (.factory/, .claude/ in repo and worktree): ${integrity}`);
  for (const w of warnings) L.push(`- warning: ${w.message}`);
  for (const f of fallbacks) L.push(`- model fallback: ${f.from} → ${f.to} (${f.reason ?? "usage limit"})`);
  const denied = events.filter((e) => e.kind === "guard" && e.decision === "deny");
  if (denied.length) {
    L.push(`- guard refused ${denied.length} tool call(s):`);
    for (const d of denied.slice(0, 10))
      L.push(`  - ${d.role} ${d.tool} ${d.input ?? ""} — ${d.reason ?? ""}`);
  }
  const ran = events.filter((e) => e.kind === "tool_result");
  if (ran.length) {
    const failed = ran.filter((e) => e.failed);
    L.push(`- agents ran ${ran.length} Bash command(s), ${failed.length} failed${failed.length ? ":" : ""}`);
    for (const f of failed.slice(0, 10)) {
      const last =
        String(f.tail ?? "")
          .split("\n")
          .filter(Boolean)
          .at(-1) ?? "";
      L.push(`  - ${f.role} \`${f.command}\` → ${last.slice(0, 160)}`);
    }
  }
  for (const p of events.filter((e) => e.kind === "permission")) {
    const verdict = p.allowed ? "**allowed**" : "denied";
    const note = p.note ? ` ("${p.note}")` : "";
    L.push(
      `- asked ${p.by === "you" ? "you" : "— no one to ask"}: ${p.role} ${p.tool} ${p.input} → ${verdict}${note}`,
    );
  }

  if (finalDiff) {
    L.push("", `## Changes — diff \`${finalDiff.hash.slice(0, 12)}\``, "```", finalDiff.stat, "```");
  }

  if (calls.length) {
    L.push("", `## Usage (${run.usage.fake ? "simulated" : "estimate"})`, "");
    L.push(
      "| role | model | calls | turns | input | output | cache read | est. $ |",
      "|---|---|---|---|---|---|---|---|",
    );
    const rows = new Map<
      string,
      { calls: number; turns: number; i: number; o: number; c: number; usd: number }
    >();
    for (const c of calls) {
      const key = `${c.role}|${c.model}`;
      const r = rows.get(key) ?? { calls: 0, turns: 0, i: 0, o: 0, c: 0, usd: 0 };
      r.calls += 1;
      r.turns += c.turns;
      r.usd += c.costUsd;
      for (const m of Object.values(c.models)) {
        r.i += m.inputTokens + m.cacheCreationInputTokens;
        r.o += m.outputTokens;
        r.c += m.cacheReadInputTokens;
      }
      rows.set(key, r);
    }
    for (const [key, r] of rows) {
      const [role, model] = key.split("|");
      L.push(
        `| ${role} | ${model} | ${r.calls} | ${r.turns} | ${k(r.i)} | ${k(r.o)} | ${k(r.c)} | ${usd(r.usd)} |`,
      );
    }
    L.push(
      "",
      `**Total:** ${usd(run.usage.totalUsd)} ${run.usage.fake ? "simulated" : "estimated (not a bill)"}.`,
    );
  }

  if (!opts.forSummarizer) {
    L.push("", "## Timeline", "");
    for (const e of events) {
      if (e.kind === "state") L.push(`- ${time(e.ts)} → **${String(e.to)}**`);
      else if (
        [
          "approval",
          "answer",
          "committed",
          "stopped",
          "paused",
          "land_rejected",
          "plan_changes_requested",
        ].includes(e.kind)
      )
        L.push(
          `- ${time(e.ts)} ${e.kind}${e.gate ? ` (${String(e.gate)})` : ""}${e.reason ? `: ${String(e.reason)}` : ""}`,
        );
    }
  }
  return `${L.join("\n")}\n`;
}
