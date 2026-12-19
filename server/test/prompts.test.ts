// What the agents are told (P-006, P-007), checked against the real sample profile.
import { describe, expect, it } from "vitest";
import { SAMPLE } from "../src/cli/sample.js";
import { loadProfile } from "../src/core/profile.js";
import { builderPrompt, repairerPrompt, reviewerPrompt } from "../src/core/prompts.js";
import type { Run } from "../src/core/types.js";
import { plan } from "./helpers.js";

const run = { repo: SAMPLE, task: "t", conversation: [] } as unknown as Run;

describe("role prompts", async () => {
  const profile = await loadProfile(SAMPLE);

  it("builder and repairer are told the exact commands they may run (P-006)", () => {
    const failure = { source: "checks" as const, summary: "1 of 3 checks failed: lint", detail: "E501" };
    for (const p of [
      builderPrompt(run, plan, profile.tools).prompt,
      repairerPrompt(run, plan, failure, " 1 file changed", 1, 3, profile.tools).prompt,
    ]) {
      expect(p).toContain("## Commands you can run");
      expect(p).toContain("- `uv run --frozen pytest`");
      expect(p).toContain("- `uv add`"); // the ask list, marked as coming to the human
      expect(p).toContain("no `;`, `&&`, `|`");
    }
  });

  it("the builder still does not learn the checks, so the hidden changelog proof stays hidden", () => {
    const p = builderPrompt(run, plan, profile.tools).prompt;
    expect(p.toLowerCase()).not.toContain("changelog");
    expect(p).not.toContain("ruff check .");
  });

  it("the reviewer is told which checks passed and that satisfying them is in scope (P-007)", () => {
    const p = reviewerPrompt(run, plan, "diff --git a/x b/x", profile.checks, 2).prompt;
    expect(p).toContain("## Checks already passed");
    expect(p).toContain("check run #2");
    for (const c of profile.checks) expect(p).toContain(`- ${c.name}:`);
    expect(p).toContain("is in scope: do not flag it");
  });
});
