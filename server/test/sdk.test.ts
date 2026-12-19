import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildOptions, envPreamble, jsonSchema, resultTail, SdkAgent } from "../src/agent/sdk.js";
import { scrubbedEnv } from "../src/core/env.js";
import { ForemanOutputSchema, ReviewSchema } from "../src/core/schemas.js";
import type { AgentRequest, Role } from "../src/core/types.js";

const profile = {
  diffGuard: { lockedPaths: [], testPaths: [], forbiddenAddedPatterns: [] },
  tools: { bash: { allow: ["ls"], ask: ["uv add"] } },
  sandbox: { allowWrite: ["~/.cache/uv"], allowDomains: ["pypi.org"] },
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
  it("the preamble sets the checks' PATH exactly, even with odd characters", () => {
    const path = "/home/u/.local/bin:/opt/it's here:/usr/bin";
    const out = execFileSync("bash", ["-c", `${envPreamble({ PATH: path })}printf %s "$PATH"`], {
      encoding: "utf8",
    });
    expect(out).toBe(path);
  });
  it("Bash roles get CLAUDE_ENV_FILE for the call only; read-only roles get none", async () => {
    let seen: { file?: string; body?: string } = {};
    const query = async function* ({ options }: { prompt: string; options: Options }) {
      const file = options.env?.CLAUDE_ENV_FILE;
      seen = { file, body: file ? readFileSync(file, "utf8") : undefined };
      yield result();
    };
    await new SdkAgent({ query }).call(req("builder"));
    expect(seen.body).toBe(envPreamble(scrubbedEnv(process.env)));
    expect(seen.body).toContain("export PATH=");
    expect(existsSync(seen.file ?? "")).toBe(false); // removed after the call
    await new SdkAgent({ query }).call(req("reviewer"));
    expect(seen.file).toBeUndefined();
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
