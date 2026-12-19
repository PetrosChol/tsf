import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import type { FakeStep } from "../src/agent/fake.js";

export const plan = {
  title: "Add greeting file",
  summary: "Create app.txt and make the ok check pass.",
  acceptanceCriteria: ["app.txt exists with a greeting", "ok.txt exists"],
  filesLikelyTouched: ["app.txt"],
  outOfScope: [],
};

export const me = { actor: "test", via: "vitest" };

export function baseProfile(over: Record<string, unknown> = {}) {
  const phase = { maxTurns: 5, maxBudgetUsd: 1 };
  return {
    name: "fixture",
    version: 1,
    models: {
      foreman: "opus",
      builder: "sonnet",
      repairer: "sonnet",
      reviewer: "sonnet",
      summarizer: "haiku",
      foremanFallback: "sonnet",
    },
    limits: {
      repairAttempts: 3,
      questionRounds: 2,
      runBudgetUsd: 5,
      phases: { foreman: phase, builder: phase, repairer: phase, reviewer: phase, summarizer: phase },
    },
    checks: [
      { name: "ok-file", cmd: "test -f ok.txt", timeoutSec: 10 },
      { name: "no-bad", cmd: "! grep -q BAD app.txt", timeoutSec: 10 },
    ],
    diffGuard: { lockedPaths: ["locked/**"], testPaths: ["tests/**"], forbiddenAddedPatterns: ["SKIP_ME"] },
    ...over,
  };
}

/** A throwaway git repo with a factory profile, plus an isolated TSF_HOME. */
export function makeRepo(profile = baseProfile()) {
  const root = mkdtempSync(join(tmpdir(), "tsf-test-"));
  const repo = join(root, "repo");
  const tsfHome = join(root, "home");
  mkdirSync(join(repo, ".factory", "prompts"), { recursive: true });
  mkdirSync(join(repo, "tests"), { recursive: true });
  writeFileSync(join(repo, ".factory", "profile.yaml"), stringify(profile));
  writeFileSync(join(repo, ".factory", "prompts", "builder.md"), "You are the builder (fixture).");
  writeFileSync(join(repo, ".gitignore"), ".factory/runs/\n");
  writeFileSync(join(repo, "tests", "test_keep.txt"), "keep\n");
  const g = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "pipe" });
  g("init", "-q", "-b", "main");
  g("config", "user.name", "tsf test");
  g("config", "user.email", "test@localhost");
  g("add", "-A");
  g("commit", "-q", "-m", "init");
  return { repo, tsfHome, git: (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf8" }) };
}

export const write =
  (files: Record<string, string>): FakeStep =>
  (req) => {
    for (const [p, c] of Object.entries(files)) {
      const full = join(req.cwd, p);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(full, c);
    }
    return { text: `wrote ${Object.keys(files).join(", ")}` };
  };

export const askQuestions: FakeStep = () => ({
  structured: { kind: "questions", questions: ["Which greeting?"] },
});
export const givePlan: FakeStep = () => ({ structured: { kind: "plan", plan } });
export const pass: FakeStep = () => ({ structured: { verdict: "pass", findings: [] } });
export const summary: FakeStep = () => ({ text: "Fixture summary." });
