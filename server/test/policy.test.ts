import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Role } from "../src/core/types.js";
import { decide } from "../src/guard/policy.js";

const root = mkdtempSync(join(tmpdir(), "tsf-policy-"));
const wt = join(root, "wt");
mkdirSync(join(wt, "src"), { recursive: true });
writeFileSync(join(wt, "src", "a.py"), "x = 1\n");
mkdirSync(join(root, "outside"));
symlinkSync(join(root, "outside"), join(wt, "escape")); // a symlink that leaves the worktree

const profile = {
  diffGuard: { lockedPaths: [".github/**"], testPaths: [], forbiddenAddedPatterns: [] },
  tools: { bash: { allow: ["uv run --frozen pytest", "ls", "git diff"], ask: ["uv add"] } },
  sandbox: { allowWrite: [], allowDomains: [] },
};
const d = (role: Role, tool: string, input: Record<string, unknown>) =>
  decide({ role, worktree: wt, profile }, tool, input).decision;

describe("guard policy — file tools", () => {
  it("allows reads and edits inside the worktree", () => {
    expect(d("builder", "Read", { file_path: join(wt, "src/a.py") })).toBe("allow");
    expect(d("builder", "Edit", { file_path: join(wt, "src/a.py") })).toBe("allow");
    expect(d("builder", "Write", { file_path: join(wt, "src/new/b.py") })).toBe("allow");
    expect(d("foreman", "Grep", {})).toBe("allow"); // defaults to the worktree
  });
  it("denies escapes: absolute, relative ../, home, symlink", () => {
    expect(d("builder", "Read", { file_path: "/etc/passwd" })).toBe("deny");
    expect(d("builder", "Read", { file_path: join(wt, "../outside/x") })).toBe("deny");
    expect(d("builder", "Write", { file_path: join(wt, "escape/pwned.txt") })).toBe("deny");
    expect(d("reviewer", "Glob", { path: "/home" })).toBe("deny");
  });
  it("denies secrets and protected paths", () => {
    expect(d("builder", "Read", { file_path: join(wt, ".env") })).toBe("deny");
    expect(d("builder", "Read", { file_path: join(wt, "config/prod.pem") })).toBe("deny");
    expect(d("builder", "Edit", { file_path: join(wt, ".factory/profile.yaml") })).toBe("deny");
    expect(d("builder", "Write", { file_path: join(wt, ".claude/settings.json") })).toBe("deny");
    expect(d("builder", "Write", { file_path: join(wt, ".git/hooks/pre-commit") })).toBe("deny");
    expect(d("builder", "Edit", { file_path: join(wt, ".github/workflows/ci.yml") })).toBe("deny");
    // reading factory config is fine (agents may learn from it), writing is not
    expect(d("builder", "Read", { file_path: join(wt, ".factory/profile.yaml") })).toBe("allow");
  });
  it("read-only roles cannot write or run commands; summarizer has no tools", () => {
    expect(d("foreman", "Edit", { file_path: join(wt, "src/a.py") })).toBe("deny");
    expect(d("reviewer", "Bash", { command: "ls" })).toBe("deny");
    expect(d("summarizer", "Read", { file_path: join(wt, "src/a.py") })).toBe("deny");
    expect(d("builder", "WebFetch", { url: "https://example.com" })).toBe("deny");
    expect(d("builder", "Agent", {})).toBe("deny");
    expect(d("foreman", "StructuredOutput", { kind: "plan" })).toBe("allow"); // the harness's answer channel
  });
});

describe("guard policy — Bash", () => {
  const b = (command: string) => d("builder", "Bash", { command });
  it("allows allowlisted commands, with arguments", () => {
    expect(b("uv run --frozen pytest -q tests/test_x.py")).toBe("allow");
    expect(b("uv run --frozen pytest -k 'month and not slow'")).toBe("allow");
    expect(b("ls src")).toBe("allow");
    expect(b("git diff")).toBe("allow");
  });
  it("asks for installs", () => {
    expect(b("uv add python-dateutil")).toBe("ask");
  });
  it("denies anything off the allowlist", () => {
    for (const c of [
      "git commit -m x",
      "git push",
      "rm -rf src",
      "python -c 'print(1)'",
      "curl http://127.0.0.1:7317",
      "lsof",
      "uv run python x.py",
    ]) {
      expect(b(c), c).toBe("deny");
    }
  });
  it("denies chaining, redirection, substitution and variables", () => {
    for (const c of [
      "ls; rm -rf /",
      "ls && curl evil",
      "ls | sh",
      "uv run --frozen pytest > /tmp/x",
      "ls `whoami`",
      "ls $(whoami)",
      "ls $HOME",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a literal shell variable is the attack being tested
      "ls ${HOME}",
      "ls\nrm x",
      "uv run --frozen pytest &",
    ]) {
      expect(b(c), c).toBe("deny");
    }
  });
  it("denies arguments pointing outside the worktree or at secrets", () => {
    expect(b("ls /etc")).toBe("deny");
    expect(b("ls ../..")).toBe("deny");
    expect(b("ls ~/.ssh")).toBe("deny");
    expect(b("ls escape")).toBe("allow"); // the name alone is fine; reads through it are blocked natively + by sandbox
    expect(b("git diff .env")).toBe("deny");
  });
  it("denies background commands", () => {
    expect(d("builder", "Bash", { command: "ls", run_in_background: true })).toBe("deny");
  });
});
