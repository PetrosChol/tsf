import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runCheck } from "../src/checks/checks.js";
import { scrubbedEnv } from "../src/core/env.js";
import type { Run, TraceEvent } from "../src/core/types.js";
import { checkDiff } from "../src/guard/diffguard.js";
import { renderReport } from "../src/trace/report.js";

describe("scrubbedEnv", () => {
  it("keeps the basics and drops secrets and tsf internals", () => {
    const env = scrubbedEnv({
      PATH: "/bin",
      HOME: "/h",
      GITHUB_TOKEN: "x",
      ANTHROPIC_API_KEY: "x",
      AWS_SECRET_ACCESS_KEY: "x",
      TSF_TOKEN: "x",
      UV_CACHE_DIR: "/c",
      UV_INDEX_PASSWORD: "x",
      RANDOM: "x",
      CLAUDE_CONFIG_DIR: "/h/.config/claude",
      CLAUDE_CODE_OAUTH_TOKEN: "x",
    });
    expect(env).toEqual({
      PATH: "/bin",
      HOME: "/h",
      UV_CACHE_DIR: "/c",
      CLAUDE_CONFIG_DIR: "/h/.config/claude",
    });
  });
});

describe("checkDiff", () => {
  const cfg = {
    lockedPaths: ["uv.lock"],
    testPaths: ["tests/**"],
    forbiddenAddedPatterns: ["pytest.mark.skip"],
  };
  it("passes a normal change", () => {
    const r = checkDiff(
      { files: [{ status: "M", path: "src/a.py" }], added: [{ path: "src/a.py", line: "x = 1" }] },
      cfg,
    );
    expect(r.ok).toBe(true);
  });
  it("always locks .claude and .env, plus profile paths", () => {
    const r = checkDiff(
      {
        files: [
          { status: "M", path: ".claude/settings.json" },
          { status: "A", path: "config/.env.local" },
          { status: "M", path: "uv.lock" },
          { status: "M", path: ".factory/prompts/builder.md" },
        ],
        added: [],
      },
      cfg,
    );
    expect(r.violations).toHaveLength(4);
  });
  it("catches skipped tests and deleted test files", () => {
    const r = checkDiff(
      {
        files: [{ status: "D", path: "tests/test_a.py" }],
        added: [{ path: "tests/test_b.py", line: "@pytest.mark.skip" }],
      },
      cfg,
    );
    expect(r.violations).toEqual([
      "deleted test file: tests/test_a.py",
      'added forbidden pattern "pytest.mark.skip" in tests/test_b.py',
    ]);
  });
});

describe("runCheck", () => {
  it("captures output and exit code", async () => {
    const r = await runCheck(
      { name: "x", cmd: "echo hi; exit 3", timeoutSec: 5 },
      process.cwd(),
      scrubbedEnv(),
    );
    expect(r).toMatchObject({ exitCode: 3, passed: false, timedOut: false });
    expect(r.outputTail).toContain("hi");
  });
  it("kills the whole process group on timeout", async () => {
    const r = await runCheck(
      { name: "slow", cmd: "sleep 30 & sleep 30", timeoutSec: 1 },
      process.cwd(),
      scrubbedEnv(),
    );
    expect(r.timedOut).toBe(true);
    expect(r.passed).toBe(false);
    expect(r.durationMs).toBeLessThan(5000);
  });
});

describe("profile checkEnv", () => {
  it("refuses secret-looking names", async () => {
    const { ProfileSchema } = await import("../src/core/schemas.js");
    const { baseProfile } = await import("./helpers.js");
    expect(
      ProfileSchema.safeParse({ ...baseProfile(), checkEnv: { PYTHONDONTWRITEBYTECODE: "1" } }).success,
    ).toBe(true);
    expect(ProfileSchema.safeParse({ ...baseProfile(), checkEnv: { GITHUB_TOKEN: "x" } }).success).toBe(
      false,
    );
  });
});

describe("report from the real M5 record", () => {
  it("renders the committed real run, plus failed agent commands when the trace has them (P-008)", () => {
    const dir = new URL(
      "../../docs/evidence/m5/20261219-154221-the-summary-command-should-accept-3f02/",
      import.meta.url,
    );
    const run = JSON.parse(readFileSync(new URL("run.json", dir), "utf8")) as Run;
    const events = readFileSync(new URL("events.jsonl", dir), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as TraceEvent);
    const before = renderReport(run, events);
    expect(before).toContain("Committed on the run branch");
    expect(before).toContain("| 1 | ✓ | ✗ exit 1 | ✗ exit 1 | fail |");
    expect(before).not.toContain("agents ran");
    const ts = "2026-12-19T14:43:30.000Z";
    const md = renderReport(run, [
      ...events,
      {
        ts,
        kind: "tool_result",
        role: "repairer",
        command: "uv run --frozen ruff check .",
        failed: true,
        tail: "bash: uv: command not found",
      },
      { ts, kind: "tool_result", role: "repairer", command: "ls", failed: false, tail: "src" },
    ] as TraceEvent[]);
    expect(md).toContain("- agents ran 2 Bash command(s), 1 failed:");
    expect(md).toContain("  - repairer `uv run --frozen ruff check .` → bash: uv: command not found");
  });
});
