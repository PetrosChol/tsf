// Checks are run by the backend itself, never by an agent, so an agent cannot fake a result.
import { spawn } from "node:child_process";
import type { Profile } from "../core/schemas.js";

export interface CheckResult {
  name: string;
  cmd: string;
  exitCode: number | null;
  timedOut: boolean;
  passed: boolean;
  durationMs: number;
  outputTail: string;
}

export interface CheckRun {
  passed: boolean;
  results: CheckResult[];
}

const TAIL_LINES = 120;
const TAIL_BYTES = 12_000;

export function tail(text: string): string {
  const lines = text.split("\n");
  let out = lines.slice(-TAIL_LINES).join("\n");
  if (out.length > TAIL_BYTES) out = out.slice(-TAIL_BYTES);
  return out;
}

export function runCheck(
  check: Profile["checks"][number],
  cwd: string,
  env: Record<string, string>,
): Promise<CheckResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = "";
    let timedOut = false;
    const child = spawn("bash", ["-c", check.cmd], {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const onData = (b: Buffer) => {
      output += b.toString();
      if (output.length > 4 * TAIL_BYTES) output = output.slice(-2 * TAIL_BYTES);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL"); // whole process group
      } catch {
        /* already gone */
      }
    }, check.timeoutSec * 1000);
    const finish = (exitCode: number | null) => {
      clearTimeout(timer);
      resolve({
        name: check.name,
        cmd: check.cmd,
        exitCode,
        timedOut,
        passed: !timedOut && exitCode === 0,
        durationMs: Date.now() - started,
        outputTail: tail(output + (timedOut ? `\n[tsf] timed out after ${check.timeoutSec}s` : "")),
      });
    };
    child.on("error", (err) => {
      output += `\n[tsf] could not start: ${err.message}`;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

/** Runs every check (not fail-fast) so a repair sees the full picture in one go. */
export async function runChecks(
  checks: Profile["checks"],
  cwd: string,
  env: Record<string, string>,
): Promise<CheckRun> {
  const results: CheckResult[] = [];
  for (const c of checks) results.push(await runCheck(c, cwd, env));
  return { passed: results.every((r) => r.passed), results };
}
