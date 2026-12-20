import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { absoluteProgram, buildOptions, jsonSchema, resultTail, SdkAgent } from "../src/agent/sdk.js";
import { ForemanOutputSchema, ReviewSchema } from "../src/core/schemas.js";
import type { AgentRequest, Role } from "../src/core/types.js";

const profile = {
  diffGuard: { lockedPaths: [], testPaths: [], forbiddenAddedPatterns: [] },
  tools: { bash: { allow: ["ls"], ask: ["uv add"] } },
  sandbox: { allowWrite: ["~/.cache/uv"], allowDomains: ["pypi.org"] },
  checkEnv: {} as Record<string, string>,
};
const req = (role: Role, extra: Partial<AgentRequest> = {}): AgentRequest => ({
  role,
  runId: "r1",
  cwd: "/tmp/wt",
  model: "sonnet",
  instructions: "You are the builder.",
  prompt: "do it",
  maxTurns: 7,
  maxBudgetUsd: 0.5,
  policy: { role, worktree: "/tmp/wt", profile },
  ...extra,
});

const result = (over: Record<string, unknown> = {}) =>
  ({
    type: "result",
    subtype: "success",
    result: "done",
    total_cost_usd: 0.12,
    num_turns: 3,
    duration_ms: 1000,
    modelUsage: {
      "claude-sonnet-5-5": {
        inputTokens: 10,
        outputTokens: 20,
        cacheReadInputTokens: 30,
        cacheCreationInputTokens: 5,
        costUSD: 0.12,
      },
    },
    errors: [],
    session_id: "s-1",
    ...over,
  }) as unknown as SDKMessage;

function stub(messages: SDKMessage[], seen: { options?: Options } = {}) {
  return async function* ({ options }: { prompt: string; options: Options }) {
    seen.options = options;
    for (const m of messages) yield m;
  };
}

describe("buildOptions", () => {
  it("builder: guarded tools, default permission mode, sandbox on, factory settings, scrubbed env", () => {
    process.env.ANTHROPIC_API_KEY = "sk-should-never-pass";
    const o = buildOptions(req("builder"), {}, new AbortController());
    delete process.env.ANTHROPIC_API_KEY;
    expect(o.tools).toEqual(["Read", "Grep", "Glob", "Edit", "Write", "Bash"]);
    expect(o.permissionMode).toBe("default");
    expect(o.systemPrompt).toEqual({ type: "preset", preset: "claude_code", append: "You are the builder." });
    expect(o.allowDangerouslySkipPermissions).toBeUndefined();
    expect(o.settingSources).toEqual(["project"]);
    expect(o.settingsDelivery).toBe("initialize");
    expect(o.maxTurns).toBe(7);
    expect(o.maxBudgetUsd).toBe(0.5);
    expect(o.sandbox).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
    });
    expect(o.sandbox?.filesystem?.allowWrite?.[0]).not.toContain("~");
    expect(o.sandbox?.network?.allowedDomains).toEqual(["pypi.org"]);
    const s = o.settings as { permissions: Record<string, unknown> };
    expect(s.permissions).toMatchObject({
      disableBypassPermissionsMode: "disable",
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
    });
    expect(o.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(o.env?.CLAUDE_AGENT_SDK_CLIENT_APP).toBe("tsf/0.1");
  });

  it("read-only roles get no Bash and no sandbox; schemas become JSON Schema", () => {
    const o = buildOptions(req("foreman", { outputSchema: ForemanOutputSchema }), {}, new AbortController());
    expect(o.tools).toEqual(["Read", "Grep", "Glob"]);
    expect(o.sandbox).toBeUndefined();
    expect(o.outputFormat?.type).toBe("json_schema");
    expect(JSON.stringify(o.outputFormat?.schema)).toContain("acceptanceCriteria");
    expect(o.outputFormat?.schema).not.toHaveProperty("$schema"); // CLI rejects draft 2020-12
    // The API rejects a tool input schema without a top-level object type (M5's second real run).
    expect(o.outputFormat?.schema).toMatchObject({
      type: "object",
      properties: { kind: { type: "string", enum: ["questions", "plan"] } },
      required: ["kind"],
    });
    expect(buildOptions(req("summarizer"), {}, new AbortController()).tools).toEqual([]);
  });

  it("the PreToolUse hook applies the guard and reports it", async () => {
    const events: [string, Record<string, unknown>][] = [];
    const o = buildOptions(
      req("builder", { onEvent: (k, d) => events.push([k, d]) }),
      {},
      new AbortController(),
    );
    const hook = o.hooks?.PreToolUse?.[0]?.hooks[0];
    const out = await hook?.(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: "git push" },
        tool_use_id: "t",
        session_id: "s",
        transcript_path: "",
        cwd: "/tmp/wt",
      } as never,
      "t",
      { signal: new AbortController().signal },
    );
    expect(out).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    expect(events[0]?.[0]).toBe("guard");
  });

  it("asks go to the approver; with no approver they are denied", async () => {
    const asked: string[] = [];
    const withYou = buildOptions(
      req("builder"),
      {
        approver: async (a) => {
          asked.push(a.tool);
          return { allow: true };
        },
      },
      new AbortController(),
    );
    const sig = { signal: new AbortController().signal, toolUseID: "t" } as never;
    expect(await withYou.canUseTool?.("Bash", { command: "uv add x" }, sig)).toMatchObject({
      behavior: "allow",
    });
    expect(asked).toEqual(["Bash"]);
    const nobody = buildOptions(req("builder"), {}, new AbortController());
    expect(await nobody.canUseTool?.("Bash", { command: "uv add x" }, sig)).toMatchObject({
      behavior: "deny",
    });
  });
});

describe("M5 findings: connectors and the agents' PATH", () => {
  it("no claude.ai connectors and no MCP servers of any kind", () => {
    const o = buildOptions(req("builder"), {}, new AbortController());
    expect(o.mcpServers).toEqual({});
    expect(o.strictMcpConfig).toBe(true);
    expect(o.settings).toMatchObject({ disableClaudeAiConnectors: true });
  });
  it("builder and reviewer get no CLAUDE_ENV_FILE", () => {
    for (const role of ["builder", "reviewer"] as const) {
      const o = buildOptions(req(role), {}, new AbortController());
      expect(o.env).not.toHaveProperty("CLAUDE_ENV_FILE");
    }
  });
});

describe("M5 findings: the guard rewrites Bash to the program's absolute path", () => {
  async function withBin(fn: (bin: string, path: string) => unknown): Promise<void> {
    const root = mkdtempSync(join(tmpdir(), "tsf-bin-"));
    const bin = join(root, "bin");
    const empty = join(root, "empty");
    mkdirSync(bin);
    mkdirSync(empty);
    writeFileSync(join(bin, "uv"), "#!/bin/sh\n");
    chmodSync(join(bin, "uv"), 0o755);
    writeFileSync(join(bin, "ruff"), "#!/bin/sh\n");
    chmodSync(join(bin, "ruff"), 0o644);
    try {
      await fn(bin, `${empty}:${bin}`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it("absoluteProgram resolves the first word on PATH and leaves everything else alone", async () => {
    await withBin((bin, path) => {
      expect(absoluteProgram("uv run --frozen pytest -q", path)).toBe(`${bin}/uv run --frozen pytest -q`);
      expect(absoluteProgram("uv  run   x", path)).toBe(`${bin}/uv  run   x`);
      expect(absoluteProgram("ruff check", path)).toBe("ruff check"); // not executable
      expect(absoluteProgram("nothere x", path)).toBe("nothere x");
      expect(absoluteProgram("/usr/bin/env x", path)).toBe("/usr/bin/env x");
      expect(absoluteProgram("./uv x", path)).toBe("./uv x");
      expect(absoluteProgram("uv x", undefined)).toBe("uv x");
    });
  });

  it("absoluteProgram leaves the command alone when the found path needs shell quoting", async () => {
    const root = mkdtempSync(join(tmpdir(), "tsf-bin-"));
    try {
      const dir = join(root, "Program Files");
      mkdirSync(dir);
      writeFileSync(join(dir, "uv"), "#!/bin/sh\n");
      chmodSync(join(dir, "uv"), 0o755);
      expect(absoluteProgram("uv run x", dir)).toBe("uv run x");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("absoluteProgram does not fall through to a later entry when the first match needs quoting", () => {
    const root = mkdtempSync(join(tmpdir(), "tsf-bin-"));
    try {
      const spaced = join(root, "with space");
      const clean = join(root, "clean");
      for (const d of [spaced, clean]) {
        mkdirSync(d);
        writeFileSync(join(d, "uv"), "#!/bin/sh\n");
        chmodSync(join(d, "uv"), 0o755);
      }
      expect(absoluteProgram("uv run x", `${spaced}:${clean}`)).toBe("uv run x");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("absoluteProgram ignores relative PATH entries", () => {
    const root = mkdtempSync(join(tmpdir(), "tsf-bin-"));
    try {
      const rel = join(root, "rel");
      const abs = join(root, "abs");
      mkdirSync(rel);
      mkdirSync(abs);
      for (const d of [rel, abs]) {
        writeFileSync(join(d, "uv"), "#!/bin/sh\n");
        chmodSync(join(d, "uv"), 0o755);
      }
      const relPath = relative(process.cwd(), rel);
      expect(isAbsolute(relPath)).toBe(false);
      expect(absoluteProgram("uv x", `relative-dir-that-does-not-matter:${abs}`)).toBe(`${abs}/uv x`);
      expect(absoluteProgram("uv x", `${relPath}:${abs}`)).toBe(`${abs}/uv x`);
      expect(absoluteProgram("uv x", relPath)).toBe("uv x");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const callHook = (o: Options, tool_name: string, tool_input: Record<string, unknown>) =>
    o.hooks?.PreToolUse?.[0]?.hooks[0]?.(
      {
        hook_event_name: "PreToolUse",
        tool_name,
        tool_input,
        tool_use_id: "t",
        session_id: "s",
        transcript_path: "",
        cwd: "/tmp/wt",
      } as never,
      "t",
      { signal: new AbortController().signal },
    );
  const uvProfile = {
    ...profile,
    tools: { bash: { allow: ["uv run --frozen pytest"], ask: [] as string[] } },
  };

  it("an allowed Bash command is rewritten via updatedInput and traced", async () => {
    const savedPath = process.env.PATH;
    try {
      await withBin(async (bin, path) => {
        process.env.PATH = path;
        const events: [string, Record<string, unknown>][] = [];
        const o = buildOptions(
          req("builder", {
            policy: { role: "builder", worktree: "/tmp/wt", profile: uvProfile },
            onEvent: (k, d) => events.push([k, d]),
          }),
          {},
          new AbortController(),
        );
        const input = { command: "uv run --frozen pytest -q", description: "d" };
        const out = await callHook(o, "Bash", input);
        const want = `${bin}/uv run --frozen pytest -q`;
        expect(out).toMatchObject({
          hookSpecificOutput: {
            permissionDecision: "allow",
            updatedInput: { command: want, description: "d" },
          },
        });
        expect(input).toEqual({ command: "uv run --frozen pytest -q", description: "d" });
        expect(events[0]?.[1]).toMatchObject({ rewritten: want });
      });
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it("an ask-listed Bash command is rewritten and stays ask", async () => {
    const savedPath = process.env.PATH;
    try {
      await withBin(async (bin, path) => {
        process.env.PATH = path;
        const askProfile = { ...uvProfile, tools: { bash: { allow: [], ask: ["uv add"] } } };
        const o = buildOptions(
          req("builder", { policy: { role: "builder", worktree: "/tmp/wt", profile: askProfile } }),
          {},
          new AbortController(),
        );
        const out = await callHook(o, "Bash", { command: "uv add x" });
        expect(out).toMatchObject({
          hookSpecificOutput: { permissionDecision: "ask", updatedInput: { command: `${bin}/uv add x` } },
        });
      });
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it("the hook resolves on the checks' PATH: scrubbed PATH plus the profile's checkEnv", async () => {
    const savedPath = process.env.PATH;
    try {
      await withBin(async (bin) => {
        const elsewhere = mkdtempSync(join(tmpdir(), "tsf-empty-"));
        try {
          process.env.PATH = elsewhere;
          const p = { ...uvProfile, checkEnv: { PATH: bin } };
          const o = buildOptions(
            req("builder", { policy: { role: "builder", worktree: "/tmp/wt", profile: p } }),
            {},
            new AbortController(),
          );
          const out = await callHook(o, "Bash", { command: "uv run --frozen pytest -q" });
          expect(out).toMatchObject({
            hookSpecificOutput: { updatedInput: { command: `${bin}/uv run --frozen pytest -q` } },
          });
        } finally {
          rmSync(elsewhere, { recursive: true, force: true });
        }
      });
    } finally {
      process.env.PATH = savedPath;
    }
  });

  it("a denied Bash command and a non-Bash tool get no updatedInput", async () => {
    const savedPath = process.env.PATH;
    try {
      await withBin(async (_bin, path) => {
        process.env.PATH = path;
        const o = buildOptions(
          req("builder", { policy: { role: "builder", worktree: "/tmp/wt", profile: uvProfile } }),
          {},
          new AbortController(),
        );
        const denied = await callHook(o, "Bash", { command: "curl x" });
        expect(denied).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
        expect(JSON.stringify(denied)).not.toContain("updatedInput");
        const read = await callHook(o, "Read", { file_path: "/tmp/wt/a.py" });
        expect(JSON.stringify(read)).not.toContain("updatedInput");
      });
    } finally {
      process.env.PATH = savedPath;
    }
  });
});

describe("Bash results in the trace (P-008)", () => {
  it("each Bash result is traced with its command, failure flag and tail; other tools are not", async () => {
    const events: { kind: string; data: Record<string, unknown> }[] = [];
    const msgs = [
      {
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", id: "t1", name: "Bash", input: { command: "uv run --frozen pytest -q" } },
            { type: "tool_use", id: "t2", name: "Read", input: { file_path: "a.py" } },
          ],
        },
        session_id: "s",
      },
      {
        type: "user",
        message: {
          content: [
            {
              type: "tool_result",
              tool_use_id: "t1",
              is_error: true,
              content: [{ type: "text", text: "line 1\nbash: uv: command not found\nExit code 127" }],
            },
            { type: "tool_result", tool_use_id: "t2", content: "file text" },
          ],
        },
        session_id: "s",
      },
      result(),
    ] as unknown as SDKMessage[];
    await new SdkAgent({ query: stub(msgs) }).call(
      req("builder", { onEvent: (kind, data) => events.push({ kind, data }) }),
    );
    const results = events.filter((e) => e.kind === "tool_result");
    expect(results).toHaveLength(1);
    expect(results[0]?.data).toMatchObject({
      tool: "Bash",
      command: "uv run --frozen pytest -q",
      failed: true,
      tail: "line 1\nbash: uv: command not found\nExit code 127",
    });
  });
  it("a long result keeps only its last 20 lines", () => {
    const text = Array.from({ length: 50 }, (_, i) => `l${i}`).join("\n");
    expect(resultTail(text).split("\n")).toHaveLength(20);
    expect(resultTail(text).endsWith("l49")).toBe(true);
  });
});

describe("jsonSchema", () => {
  it("every schema a role sends is an object at the top", () => {
    for (const s of [ForemanOutputSchema, ReviewSchema]) expect(jsonSchema(s).type).toBe("object");
  });
  it("refuses a schema that cannot be made an object, before any call", () => {
    expect(() => jsonSchema(z.union([z.string(), z.number()]))).toThrow(/must be an object/);
  });
});

describe("SdkAgent result mapping", () => {
  it("success → ok with usage, structured output and session id", async () => {
    const agent = new SdkAgent({ query: stub([result({ structured_output: { kind: "plan" } })]) });
    const r = await agent.call(req("foreman"));
    expect(r).toMatchObject({ status: "ok", text: "done", structured: { kind: "plan" }, sessionId: "s-1" });
    expect(r.usage).toMatchObject({ costUsd: 0.12, turns: 3, fake: false });
    expect(r.usage.models["claude-sonnet-5-5"]?.cacheReadInputTokens).toBe(30);
  });
  it("max budget → budget; max turns → error", async () => {
    expect(
      (
        await new SdkAgent({ query: stub([result({ subtype: "error_max_budget_usd" })]) }).call(
          req("builder"),
        )
      ).status,
    ).toBe("budget");
    const t = await new SdkAgent({ query: stub([result({ subtype: "error_max_turns" })]) }).call(
      req("builder"),
    );
    expect(t).toMatchObject({ status: "error", error: "max turns (7) reached" });
  });
  it("subscription rate-limit rejection → usage_limit, and utilization is reported", async () => {
    const rl = {
      type: "rate_limit_event",
      rate_limit_info: {
        status: "rejected",
        rateLimitType: "five_hour",
        utilization: 1,
        resetsAt: 1766000000,
      },
      session_id: "s",
    } as unknown as SDKMessage;
    const r = await new SdkAgent({
      query: stub([rl, result({ subtype: "error_during_execution", errors: ["limit"] })]),
    }).call(req("builder"));
    expect(r.status).toBe("usage_limit");
    expect(r.rateLimits?.[0]).toMatchObject({ type: "five_hour", utilization: 1 });
  });
  // M5's first real run: the CLI ended the turn with subtype "success" + is_error, cost $0,
  // no structured output. It must stop with the CLI's own words, not "did not fit the schema".
  const apiErr = (kind: string) =>
    ({
      type: "assistant",
      error: kind,
      message: { content: [{ type: "text", text: "Not logged in · Please run /login" }] },
      session_id: "s",
    }) as unknown as SDKMessage;
  it("success with is_error → error that carries the CLI's message and a hint", async () => {
    const r = await new SdkAgent({
      query: stub([
        apiErr("authentication_failed"),
        result({ is_error: true, result: "Not logged in · Please run /login", total_cost_usd: 0 }),
      ]),
    }).call(req("foreman"));
    expect(r.status).toBe("error");
    expect(r.error).toContain("authentication_failed: Not logged in · Please run /login");
    expect(r.error).toContain("/login with your Pro account");
    expect(r.structured).toBeUndefined();
  });
  it("is_error from a rate limit → usage_limit; from a missing model → model_unavailable", async () => {
    const limit = await new SdkAgent({
      query: stub([apiErr("rate_limit"), result({ is_error: true, result: "limit reached" })]),
    }).call(req("foreman"));
    expect(limit.status).toBe("usage_limit");
    const missing = await new SdkAgent({
      query: stub([apiErr("model_not_found"), result({ is_error: true, result: "no such model" })]),
    }).call(req("foreman"));
    expect(missing).toMatchObject({ status: "model_unavailable" });
    expect(missing.error).toContain("model_not_found: no such model");
  });
  it("a rejected rate-limit event does not undo a turn that succeeded", async () => {
    const rl = {
      type: "rate_limit_event",
      rate_limit_info: { status: "rejected", rateLimitType: "five_hour", utilization: 1 },
      session_id: "s",
    } as unknown as SDKMessage;
    const r = await new SdkAgent({ query: stub([rl, result({ is_error: false })]) }).call(req("foreman"));
    expect(r.status).toBe("ok");
  });
  it("a thrown error is an error, not a crash", async () => {
    const boom = async function* () {
      yield* [];
      throw new Error("spawn failed");
    };
    const r = await new SdkAgent({ query: boom }).call(req("builder"));
    expect(r).toMatchObject({ status: "error", error: "spawn failed" });
  });
});
