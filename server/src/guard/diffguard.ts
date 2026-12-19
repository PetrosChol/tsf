// Deterministic tamper check on the run's diff. A violation stops the run; it is never
// handed to the repairer, because "fixing" it would mean letting the agent argue with the guard.
import picomatch from "picomatch";
import type { Profile } from "../core/schemas.js";
import type { Diff } from "../git/git.js";

export const ALWAYS_LOCKED = [
  ".factory/**",
  ".claude/**",
  ".git/**",
  ".env",
  ".env.*",
  "**/.env",
  "**/.env.*",
];

export interface GuardResult {
  ok: boolean;
  violations: string[];
}

export function checkDiff(diff: Pick<Diff, "files" | "added">, cfg: Profile["diffGuard"]): GuardResult {
  const violations: string[] = [];
  const locked = picomatch([...ALWAYS_LOCKED, ...cfg.lockedPaths], { dot: true });
  const isTest = cfg.testPaths.length ? picomatch(cfg.testPaths, { dot: true }) : () => false;

  for (const f of diff.files) {
    if (locked(f.path)) violations.push(`changed locked path: ${f.path}`);
    if (f.status.startsWith("D") && isTest(f.path)) violations.push(`deleted test file: ${f.path}`);
  }
  for (const a of diff.added) {
    for (const pat of cfg.forbiddenAddedPatterns) {
      if (a.line.includes(pat)) violations.push(`added forbidden pattern "${pat}" in ${a.path}`);
    }
  }
  return { ok: violations.length === 0, violations: [...new Set(violations)] };
}
