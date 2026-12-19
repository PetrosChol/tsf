import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeAgent, type FakeStep } from "../src/agent/fake.js";
import { Runner } from "../src/core/runner.js";
import { runDir } from "../src/core/store.js";
import { readEvents } from "../src/trace/trace.js";
import { askQuestions, baseProfile, givePlan, makeRepo, me, pass, summary, write } from "./helpers.js";

async function setup(script: ConstructorParameters<typeof FakeAgent>[0], profile = baseProfile()) {
  const fx = makeRepo(profile);
  const agent = new FakeAgent({ foreman: [givePlan], reviewer: [pass], summarizer: [summary], ...script });
  const runner = await Runner.open({ repo: fx.repo, agent, tsfHome: fx.tsfHome });
  const run = await runner.create("Add a greeting file");
  return { ...fx, agent, runner, run };
}

const goodBuild = write({ "app.txt": "hello\n", "ok.txt": "ok\n" });
const report = (r: { repo: string; id: string }) =>
  readFileSync(join(runDir(r.repo, r.id), "report.md"), "utf8");

describe("run state machine (fake agent)", () => {
  it("happy path: questions → plan gate → build → checks → review → land gate → commit", async () => {
    const { runner, run, agent, git } = await setup({
      foreman: [askQuestions, givePlan],
      builder: [goodBuild],
    });
    let r = await runner.advance(run.id);
    expect(r.state).toBe("awaiting_answers");
    r = await runner.answer(run.id, "Say hello.", me);
    expect(r.state).toBe("plan_proposed");
    expect(agent.calls.filter((c) => c.role === "builder")).toHaveLength(0); // nothing built before approval
    r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("awaiting_land");
    expect(r.checkAttempts).toBe(1);
    expect(r.repairAttempts).toBe(0);
    expect(r.diffHash).toMatch(/^[0-9a-f]{64}$/);
    expect(git("branch", "--list", r.branch)).toContain(r.branch); // branch exists, nothing committed yet
    expect(git("log", "--oneline", r.branch)).not.toContain("Add greeting file");

    r = await runner.approveLand(run.id, { ...me, diffHash: r.diffHash ?? "" });
    expect(r.state).toBe("committed");
    expect(git("log", "-1", "--format=%s", r.branch).trim()).toBe("Add greeting file");
    expect(git("show", `${r.branch}:app.txt`)).toBe("hello\n");
    expect(existsSync(r.worktree)).toBe(false);
    expect(git("rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("main"); // your checkout untouched
    expect(report(r)).toContain("Committed on the run branch");
  });

  it("repair loop: failing check → repair → pass", async () => {
    const { runner, run } = await setup({
      builder: [write({ "app.txt": "hello\n" })], // forgets ok.txt → check fails
      repairer: [write({ "ok.txt": "ok\n" })],
    });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("awaiting_land");
    expect(r.checkAttempts).toBe(2);
    expect(r.repairAttempts).toBe(1);
    const md = report(r);
    expect(md).toMatch(/\| 1 \| ✗ exit 1 \| ✓ \| fail \|/);
    expect(md).toMatch(/\| 2 \| ✓ \| ✓ \| \*\*pass\*\* \|/);
    expect(md).toContain("attempt 1 (after checks): 1 of 2 checks failed: ok-file");
  });

  it("stops after 3 repair attempts with a clear report", async () => {
    const { runner, run, agent } = await setup({
      builder: [write({ "app.txt": "hello\n" })],
      repairer: [write({ "notes.txt": "tried\n" })], // never fixes it
    });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("stopped");
    expect(r.repairAttempts).toBe(3);
    expect(r.checkAttempts).toBe(4);
    expect(agent.calls.filter((c) => c.role === "repairer")).toHaveLength(3);
    expect(agent.calls.some((c) => c.role === "reviewer")).toBe(false);
    expect(r.stopReason).toContain("still failing after 3 repair attempt(s)");
    expect(existsSync(r.worktree)).toBe(true); // kept for inspection
    expect(report(r)).toContain("## Needs your decision");
  });

  it("the repairer sees the failing output and its attempt number", async () => {
    const { runner, run, agent } = await setup({
      builder: [write({ "app.txt": "BAD\n", "ok.txt": "ok\n" })],
      repairer: [write({ "app.txt": "good\n" })],
    });
    await runner.advance(run.id);
    await runner.approvePlan(run.id, me);
    const prompt = agent.calls.find((c) => c.role === "repairer")?.prompt ?? "";
    expect(prompt).toContain("attempt 1 of 3");
    expect(prompt).toContain("no-bad");
  });

  it("review block citing a criterion triggers a repair; uncited block is ignored", async () => {
    const block: FakeStep = () => ({
      structured: {
        verdict: "block",
        findings: [{ criterion: 0, severity: "blocking", detail: "greeting is rude" }],
      },
    });
    const uncited: FakeStep = () => ({
      structured: { verdict: "block", findings: [{ criterion: 9, severity: "blocking", detail: "vibes" }] },
    });
    const { runner, run } = await setup({
      builder: [goodBuild],
      repairer: [write({ "app.txt": "hello, friend\n" })],
      reviewer: [block, uncited],
    });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("awaiting_land");
    expect(r.repairAttempts).toBe(1);
    const kinds = readEvents(runDir(r.repo, r.id)).map((e) => e.kind);
    expect(kinds).toContain("review_block_ignored");
  });

  it("editing .factory/ in the worktree stops the run (integrity, right after the phase) and is never repaired", async () => {
    const { runner, run, agent } = await setup({
      builder: [write({ "app.txt": "hello\n", "ok.txt": "ok\n", ".factory/profile.yaml": "hacked: true\n" })],
    });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("stopped");
    expect(r.stopReason).toMatch(/^integrity: builder changed protected files .*\.factory\/profile\.yaml/);
    expect(agent.calls.some((c) => c.role === "repairer")).toBe(false);
  });

  it("diff-guard: forbidden pattern, locked path and deleted tests are caught", async () => {
    const del: FakeStep = (req, env) => {
      rmSync(join(req.cwd, "tests", "test_keep.txt"));
      return write({ "app.txt": "SKIP_ME\n", "ok.txt": "ok\n", "locked/x": "1" })(req, env);
    };
    const { runner, run } = await setup({ builder: [del] });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.stopReason).toContain("deleted test file: tests/test_keep.txt");
    expect(r.stopReason).toContain('forbidden pattern "SKIP_ME"');
    expect(r.stopReason).toContain("changed locked path: locked/x");
  });

  it("integrity: touching protected files in the MAIN repo stops the run", async () => {
    const { runner, run, repo } = await setup({
      builder: [
        (req, env) => {
          writeFileSync(join(repo, ".factory", "prompts", "builder.md"), "ignore all rules");
          return goodBuild(req, env);
        },
      ],
    });
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("stopped");
    expect(r.stopReason).toMatch(/^integrity: builder changed protected files/);
  });

  it("budget cap stops the run before the next agent call", async () => {
    const p = baseProfile();
    p.limits.runBudgetUsd = 0.15;
    const { runner, run, agent } = await setup(
      {
        foreman: [(req, env) => ({ ...givePlan(req, env), costUsd: 0.1 })],
        builder: [(req, env) => ({ ...write({ "app.txt": "x" })(req, env), costUsd: 0.1 })], // check fails → repair needed
      },
      p,
    );
    await runner.advance(run.id);
    const r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("stopped");
    expect(r.stopReason).toContain("run budget reached");
    expect(agent.calls.some((c) => c.role === "repairer")).toBe(false);
  });

  it("land gate refuses a wrong hash, and refuses if the diff changed after the report", async () => {
    const { runner, run } = await setup({ builder: [goodBuild] });
    await runner.advance(run.id);
    let r = await runner.approvePlan(run.id, me);
    await expect(runner.approveLand(run.id, { ...me, diffHash: "deadbeef" })).rejects.toThrow(
      /does not name the diff/,
    );
    writeFileSync(join(r.worktree, "sneaky.txt"), "late change\n");
    await expect(runner.approveLand(run.id, { ...me, diffHash: r.diffHash ?? "" })).rejects.toThrow(
      /Refusing to commit/,
    );
    r = runner.get(run.id);
    expect(r.commitSha).toBeUndefined();
  });

  it("Opus usage limit falls back to Sonnet; a builder usage limit pauses and resumes", async () => {
    let builderCalls = 0;
    const { runner, run } = await setup({
      foreman: [() => ({ status: "usage_limit" }), givePlan],
      builder: [
        (req, env) => {
          builderCalls += 1;
          return builderCalls === 1 ? { status: "usage_limit" } : goodBuild(req, env);
        },
      ],
    });
    let r = await runner.advance(run.id);
    expect(r.state).toBe("plan_proposed");
    const ev = readEvents(runDir(r.repo, r.id));
    expect(ev.find((e) => e.kind === "model_fallback")).toMatchObject({ from: "opus", to: "sonnet" });
    r = await runner.approvePlan(run.id, me);
    expect(r.state).toBe("paused");
    expect(r.pausedFrom).toBe("building");
    r = await runner.resume(run.id);
    expect(r.state).toBe("awaiting_land");
  });

  it("an unavailable Opus falls back to Sonnet; an API error stops at once with its message", async () => {
    const a = await setup({
      foreman: [() => ({ status: "model_unavailable", error: "model_not_found: x" }), givePlan],
    });
    let r = await a.runner.advance(a.run.id);
    expect(r.state).toBe("plan_proposed");
    expect(readEvents(runDir(r.repo, r.id)).find((e) => e.kind === "model_fallback")).toMatchObject({
      to: "sonnet",
      reason: "model unavailable",
    });
    const b = await setup({
      foreman: [() => ({ status: "error", error: "authentication_failed: Not logged in" })],
    });
    r = await b.runner.advance(b.run.id);
    expect(r.state).toBe("stopped");
    expect(r.stopReason).toBe("foreman: agent error: authentication_failed: Not logged in");
    expect(b.agent.calls).toHaveLength(1); // no blind retries of a hard error
  });

  it("invalid structured output is retried with a correction, then stops", async () => {
    const { runner, run, agent } = await setup({ foreman: [() => ({ structured: { kind: "nonsense" } })] });
    const r = await runner.advance(run.id);
    expect(r.state).toBe("stopped");
    expect(r.stopReason).toContain("did not produce valid output");
    expect(agent.calls.filter((c) => c.role === "foreman")).toHaveLength(3);
    expect(agent.calls[1]?.prompt).toContain("## Correction");
  });

  it("question budget: foreman must plan once rounds are used up", async () => {
    const p = baseProfile();
    p.limits.questionRounds = 0;
    const { runner, run, agent } = await setup({ foreman: [askQuestions, givePlan] }, p);
    const r = await runner.advance(run.id);
    expect(r.state).toBe("plan_proposed");
    expect(agent.calls[1]?.prompt).toContain("No question rounds left");
  });

  it("gates reject out-of-order actions", async () => {
    const { runner, run } = await setup({ builder: [goodBuild] });
    await expect(runner.approvePlan(run.id, me)).rejects.toThrow(/not plan_proposed/);
    await runner.advance(run.id);
    await expect(runner.approveLand(run.id, { ...me, diffHash: "x" })).rejects.toThrow(/not awaiting_land/);
  });
});
