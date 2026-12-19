// Live, one-line-per-event rendering of the trace for terminals (CLI and demo).
import type { TraceEvent } from "../core/types.js";

const tty = process.stdout.isTTY;
export const c = (n: number, s: string) => (tty ? `\x1b[${n}m${s}\x1b[0m` : s);

type CheckRow = { name: string; passed: boolean; exitCode: number | null; timedOut: boolean };

export function printEvent(_runId: string, e: TraceEvent): void {
  const s = formatEvent(e);
  if (s) console.log(`${c(90, e.ts.slice(11, 19))} ${s}`);
}

export function formatEvent(e: TraceEvent): string | undefined {
  const role = e.role ? c(35, String(e.role)) : "";
  const line = (s: string) => s;
  switch (e.kind) {
    case "state":
      return line(`${c(36, "→")} ${c(1, String(e.to))}`);
    case "agent_init":
      return line(
        `  ${role} started · model ${String(e.model)} · tools ${(e.tools as string[] | undefined)?.join(",") ?? "?"}`,
      );
    case "tool":
      return line(`  ${role} ${c(34, String(e.tool))} ${String(e.input).slice(0, 110)}`);
    case "guard":
      if (e.decision !== "allow")
        line(`  ${role} ${c(33, `guard ${String(e.decision)}`)}: ${String(e.reason ?? "")}`);
      return;
    case "permission":
      return line(
        `  ${role} ${e.allowed ? c(32, "permission granted") : c(31, "permission denied")} (${String(e.by)}): ${String(e.tool)} ${String(e.input).slice(0, 80)}`,
      );
    case "agent_call":
      return line(
        `  ${role} (${String(e.model)}${e.fake ? ", fake" : ""}) ${String(e.status)} · ${String(e.turns)} turns · $${Number(e.costUsd).toFixed(3)} ${e.fake ? "simulated" : "est."}${e.error ? ` · ${String(e.error)}` : ""}`,
      );
    case "rate_limit": {
      const u = typeof e.utilization === "number" ? `${Math.round(e.utilization * 100)}%` : "?";
      const at =
        typeof e.resetsAt === "number" ? ` · resets ${new Date(e.resetsAt * 1000).toLocaleTimeString()}` : "";
      return line(`  plan usage ${String(e.type ?? "")}: ${u} (${String(e.status)})${at}`);
    }
    case "setup":
    case "checks": {
      const rs = e.results as CheckRow[];
      const label = e.kind === "setup" ? "setup" : `checks #${String(e.attempt)}`;
      const cells = rs.map((r) =>
        r.passed
          ? c(32, `✓ ${r.name}`)
          : c(31, `✗ ${r.name} (${r.timedOut ? "timeout" : `exit ${r.exitCode}`})`),
      );
      return line(`  ${label}: ${cells.join("  ")}`);
    }
    case "questions":
      return line(`  foreman asks: ${(e.questions as string[]).join(" | ")}`);
    case "diff_guard":
      return line(`  diff-guard: ${e.ok ? c(32, "ok") : c(31, (e.violations as string[]).join("; "))}`);
    case "review":
      return line(
        `  review: ${e.verdict === "pass" ? c(32, "pass") : c(31, "block")} (${(e.findings as unknown[]).length} findings)`,
      );
    case "model_fallback":
      return line(`  ${c(33, `model fallback ${String(e.from)} → ${String(e.to)}`)} (${String(e.reason)})`);
    case "approval":
      return line(`  ${c(33, `APPROVED (${String(e.gate)})`)} by ${String(e.actor)}`);
    case "committed":
      return line(`  ${c(32, `committed ${String(e.sha).slice(0, 10)}`)} on ${String(e.branch)}`);
    case "stopped":
    case "paused":
      return line(`  ${c(31, `${e.kind.toUpperCase()}: ${String(e.reason)}`)}`);
    case "warning":
      return line(`  ${c(33, "warning")}: ${String(e.message)}`);
    case "invalid_output":
      return line(`  ${role} ${c(33, "invalid output, retrying")}: ${String(e.note).slice(0, 120)}`);
    default:
      return undefined;
  }
}
