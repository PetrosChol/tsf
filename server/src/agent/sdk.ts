// The ONLY file that imports the Claude Agent SDK. It turns one AgentRequest into one
// query() call with that role's tools, guard hook, native permission settings, sandbox,
// scrubbed environment, structured output and budget — and maps the result back.
//
// Auth: nothing here reads, stores or forwards credentials. The bundled Claude Code binary
// uses your own `claude` login (~/.claude). ANTHROPIC_API_KEY is scrubbed on purpose, so a
// key left in your shell can never silently switch a run to API billing.
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import {
  type CanUseTool,
  type HookCallback,
  type Options,
  type PermissionResult,
  type SDKMessage,
  query as sdkQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { scrubbedEnv } from "../core/env.js";
import type { Agent, AgentRequest, AgentResponse, AgentStatus, CallUsage, RateLimit } from "../core/types.js";
import { decide, ROLE_TOOLS, SECRET_PATTERNS } from "../guard/policy.js";

export interface PermissionAsk {
  runId: string;
  role: string;
  tool: string;
  input: Record<string, unknown>;
  reason: string;
}
/** Answers a guard "ask". M2: the terminal. M3: the UI. Absent → every ask is denied. */
export type Approver = (ask: PermissionAsk) => Promise<{ allow: boolean; note?: string }>;

export type QueryFn = (p: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface SdkAgentOptions {
  approver?: Approver;
  /** "required" (default): Bash runs in the sandbox or not at all. "off": explicit opt-out, reported. */
  sandbox?: "required" | "off";
  query?: QueryFn; // injectable for tests
}

const expandHome = (p: string) => (p.startsWith("~/") ? `${homedir()}${p.slice(1)}` : p);

/** Native Claude Code settings the factory always applies (flag layer: the repo cannot weaken them). */
export function factorySettings() {
  return {
    permissions: {
      disableBypassPermissionsMode: "disable" as const,
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: SECRET_PATTERNS.flatMap((p) => [`Read(${p})`, `Edit(${p})`]),
    },
    // Your claude.ai connectors (Docs, Context7, …) loaded into the builder and repairer in the
    // first real run (M5). The guard refused them, but v1 uses no external MCP: keep them out.
    disableClaudeAiConnectors: true,
  };
}

/** The command with its first word replaced by the absolute path found on `pathVar`
 *  (the PATH checks run with: tsf's scrubbed PATH plus the profile's `checkEnv`; relative
 *  entries are ignored, so resolution never depends on tsf's cwd or on files an agent wrote
 *  into the worktree), or the command unchanged when the first word
 *  already contains a "/", or is not found as an executable file on that PATH, or the path
 *  found contains a character outside [A-Za-z0-9_./+@:-] (it would need shell quoting; the
 *  first match is the one the shell would pick, so we do not fall through to a later entry).
 *  M5: the agents' Bash could not find `uv` (exit 127) while tsf's checks could, and setting
 *  CLAUDE_ENV_FILE did not fix it in the verification run. The guard hook rewrites the program
 *  instead (PreToolUse `updatedInput`), so the shell's own PATH no longer matters. */
export function absoluteProgram(command: string, pathVar: string | undefined): string {
  const trimmed = command.trimStart();
  const word = /^\S+/.exec(trimmed)?.[0];
  if (!word || !pathVar || word.includes("/")) return command;
  for (const dir of pathVar.split(":")) {
    if (!dir || !isAbsolute(dir)) continue;
    const p = join(dir, word);
    try {
      accessSync(p, constants.X_OK);
      if (statSync(p).isFile())
        return /^[A-Za-z0-9_./+@:-]+$/.test(p) ? p + trimmed.slice(word.length) : command;
    } catch {
      // not here; keep looking
    }
  }
  return command;
}

export function buildOptions(req: AgentRequest, o: SdkAgentOptions, abort: AbortController): Options {
  const { policy } = req;
  const guard: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const verdict = decide(policy, input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>);
    const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
    let rewritten: string | undefined;
    if (input.tool_name === "Bash" && verdict.decision !== "deny" && typeof toolInput.command === "string") {
      const r = absoluteProgram(toolInput.command, scrubbedEnv(process.env, policy.profile.checkEnv).PATH);
      if (r !== toolInput.command) rewritten = r;
    }
    req.onEvent?.("guard", {
      tool: input.tool_name,
      decision: verdict.decision,
      reason: "reason" in verdict ? verdict.reason : undefined,
      input: summarize(input.tool_input),
      ...(rewritten !== undefined ? { rewritten } : {}),
    });
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: verdict.decision,
        ...("reason" in verdict ? { permissionDecisionReason: verdict.reason } : {}),
        ...(rewritten !== undefined ? { updatedInput: { ...toolInput, command: rewritten } } : {}),
      },
    };
  };
  const canUseTool: CanUseTool = async (tool, input, { decisionReason }): Promise<PermissionResult> => {
    const ask = {
      runId: req.runId,
      role: req.role,
      tool,
      input,
      reason: decisionReason ?? "approval needed",
    };
    if (!o.approver) {
      req.onEvent?.("permission", { ...ask, input: summarize(input), allowed: false, by: "no approver" });
      return {
        behavior: "deny",
        message: "No human is available to approve this right now; continue without it.",
      };
    }
    const answer = await o.approver(ask);
    req.onEvent?.("permission", {
      ...ask,
      input: summarize(input),
      allowed: answer.allow,
      note: answer.note,
      by: "you",
    });
    return answer.allow
      ? { behavior: "allow" }
      : { behavior: "deny", message: answer.note || "Denied by the human." };
  };

  const tools = ROLE_TOOLS[req.role];
  const usesBash = tools.includes("Bash");
  const sandboxOn = usesBash && (o.sandbox ?? "required") === "required";
  return {
    model: req.model,
    cwd: req.cwd,
    systemPrompt: { type: "preset", preset: "claude_code", append: req.instructions },
    maxTurns: req.maxTurns,
    maxBudgetUsd: req.maxBudgetUsd,
    tools,
    permissionMode: "default",
    canUseTool,
    hooks: { PreToolUse: [{ hooks: [guard] }] },
    settingSources: ["project"], // the repo's CLAUDE.md + .claude/settings.json deny rules; not your personal settings
    settings: factorySettings(),
    settingsDelivery: "initialize",
    ...(sandboxOn
      ? {
          sandbox: {
            enabled: true,
            failIfUnavailable: true,
            allowUnsandboxedCommands: false,
            autoAllowBashIfSandboxed: false,
            credentials: { preset: "standard" as const },
            filesystem: { allowWrite: policy.profile.sandbox.allowWrite.map(expandHome) },
            network: { allowedDomains: policy.profile.sandbox.allowDomains, strictAllowlist: true },
          },
        }
      : {}),
    env: scrubbedEnv(process.env, { CLAUDE_AGENT_SDK_CLIENT_APP: "tsf/0.1" }),
    mcpServers: {},
    strictMcpConfig: true, // no .mcp.json, user or plugin servers either
    ...(req.outputSchema
      ? { outputFormat: { type: "json_schema" as const, schema: jsonSchema(req.outputSchema) } }
      : {}),
    ...(req.resumeSession ? { resume: req.resumeSession } : {}),
    abortController: abort,
    persistSession: true,
  };
}

type Json = Record<string, unknown>;

/** The JSON Schema sent with a call. Two API rules, both found by real calls:
 *  - Claude Code rejects zod's default draft 2020-12 dialect (M2 startup probe): emit draft-07
 *    and drop the $schema marker.
 *  - The API needs `type: "object"` at the top of a tool's input schema (M5, first real run:
 *    "tools.4.custom.input_schema.type: Field required"). A union of objects (the foreman's
 *    questions | plan) is merged into one object: shared literal fields become an enum, the rest
 *    optional. The zod schema still validates the reply strictly, so nothing gets looser. */
export function jsonSchema(schema: z.ZodType): Json {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { target: "draft-07" }) as Json;
  const out = rest.type === "object" ? rest : mergeObjectUnion(rest);
  if (out.type !== "object") throw new Error("output schema must be an object or a union of objects");
  return out;
}

function mergeObjectUnion(s: Json): Json {
  const variants = (s.oneOf ?? s.anyOf) as Json[] | undefined;
  if (!variants?.length || variants.some((v) => v.type !== "object")) return s;
  const props: Record<string, Json[]> = {};
  for (const v of variants)
    for (const [k, p] of Object.entries((v.properties ?? {}) as Record<string, Json>)) {
      props[k] ??= [];
      props[k].push(p);
    }
  const properties: Record<string, Json> = {};
  for (const [k, ps] of Object.entries(props)) {
    const consts = ps.map((p) => p.const);
    properties[k] =
      ps.length === variants.length && consts.every((c) => typeof c === "string")
        ? { type: "string", enum: consts } // the discriminator
        : ps.length === 1
          ? (ps[0] as Json)
          : { anyOf: ps };
  }
  const required = Object.keys(properties).filter((k) =>
    variants.every((v) => ((v.required ?? []) as string[]).includes(k)),
  );
  return { type: "object", properties, required, additionalProperties: false };
}

/** The last 20 lines (at most 2,000 characters) of a tool result, text blocks only. */
export function resultTail(content: unknown): string {
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map((b) =>
              b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : "",
            )
            .join("\n")
        : "";
  const tail = text.trimEnd().split("\n").slice(-20).join("\n");
  return tail.length > 2000 ? `…${tail.slice(-2000)}` : tail;
}

function summarize(input: unknown): string {
  const s = JSON.stringify(input ?? {});
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

const HINTS: Record<string, string> = {
  authentication_failed: "tsf's agents are not signed in: run `claude`, then /login with your Pro account",
  oauth_org_not_allowed: "this login's organization does not allow Claude Code",
  billing_error: "the account has a billing problem; check claude.ai settings",
  model_not_found: "this model is not available to your account",
};

/** One line for the run's stop reason: the CLI's error kind, its own words, and what to do. */
export function explainApiError(kind: string | undefined, text: string): string {
  const said = text.trim().replace(/\s+/g, " ").slice(0, 300) || "no message";
  const hint = kind ? HINTS[kind] : undefined;
  return `${kind ?? "api error"}: ${said}${hint ? ` (${hint})` : ""}`;
}

const emptyUsage = (): CallUsage => ({ costUsd: 0, models: {}, turns: 0, durationMs: 0, fake: false });

export class SdkAgent implements Agent {
  private current?: AbortController;

  constructor(private readonly o: SdkAgentOptions = {}) {}

  /** Your "Interrupt": stops the running call; the runner pauses the run. */
  interrupt() {
    this.current?.abort();
  }

  async call(req: AgentRequest): Promise<AgentResponse> {
    const abort = new AbortController();
    this.current = abort;
    const run = this.o.query ?? (sdkQuery as unknown as QueryFn);
    const rateLimits: RateLimit[] = [];
    let limited = false;
    let sessionId: string | undefined;
    let lastText = "";
    let apiError: string | undefined; // the CLI's error kind, e.g. authentication_failed
    const bashCalls = new Map<string, string>(); // tool_use id → command
    try {
      for await (const m of run({ prompt: req.prompt, options: buildOptions(req, this.o, abort) })) {
        if ("session_id" in m && m.session_id) sessionId = m.session_id;
        switch (m.type) {
          case "system":
            if (m.subtype === "init")
              req.onEvent?.("agent_init", {
                model: m.model,
                tools: m.tools,
                permissionMode: m.permissionMode,
              });
            break;
          case "rate_limit_event": {
            const i = m.rate_limit_info;
            rateLimits.push({
              type: i.rateLimitType,
              status: i.status,
              utilization: i.utilization,
              resetsAt: i.resetsAt,
            });
            if (i.status === "rejected") limited = true;
            break;
          }
          case "assistant": {
            if (m.error) apiError = m.error;
            if (m.error === "rate_limit") limited = true;
            for (const block of m.message.content) {
              if (block.type === "text") lastText = block.text;
              else if (block.type === "tool_use") {
                req.onEvent?.("tool", { tool: block.name, input: summarize(block.input) });
                if (block.name === "Bash")
                  bashCalls.set(block.id, String((block.input as { command?: unknown }).command ?? ""));
              }
            }
            break;
          }
          case "user": {
            // P-008: what each Bash command returned, so a failure like M5's `uv` exit 127 is in
            // the trace and not only in the agent's own words.
            const content = m.message.content;
            if (typeof content === "string") break;
            for (const block of content) {
              if (block.type !== "tool_result" || !bashCalls.has(block.tool_use_id)) continue;
              req.onEvent?.("tool_result", {
                tool: "Bash",
                command: bashCalls.get(block.tool_use_id),
                failed: block.is_error === true,
                tail: resultTail(block.content),
              });
              bashCalls.delete(block.tool_use_id);
            }
            break;
          }
          case "result": {
            const usage: CallUsage = {
              costUsd: m.total_cost_usd,
              turns: m.num_turns,
              durationMs: m.duration_ms,
              fake: false,
              models: Object.fromEntries(
                Object.entries(m.modelUsage).map(([k, v]) => [
                  k,
                  {
                    inputTokens: v.inputTokens,
                    outputTokens: v.outputTokens,
                    cacheReadInputTokens: v.cacheReadInputTokens,
                    cacheCreationInputTokens: v.cacheCreationInputTokens,
                    costUsd: v.costUSD,
                  },
                ]),
              ),
            };
            // "success" means the turn ended, not that it worked: with is_error the result
            // text is the API error (not signed in, model unavailable, …). Found in M5's first run.
            if (m.subtype === "success" && !m.is_error) {
              return {
                status: "ok",
                text: m.result,
                structured: m.structured_output,
                usage,
                sessionId,
                rateLimits,
              };
            }
            const status: AgentStatus =
              m.subtype === "error_max_budget_usd"
                ? "budget"
                : limited || apiError === "rate_limit"
                  ? "usage_limit"
                  : apiError === "model_not_found"
                    ? "model_unavailable"
                    : abort.signal.aborted
                      ? "interrupted"
                      : "error";
            const error =
              m.subtype === "success"
                ? explainApiError(apiError, m.result)
                : m.subtype === "error_max_turns"
                  ? `max turns (${req.maxTurns}) reached`
                  : m.errors.join("; ") || m.subtype;
            return { status, text: lastText, usage, sessionId, rateLimits, error };
          }
        }
      }
      return {
        status: limited ? "usage_limit" : "error",
        text: lastText,
        usage: emptyUsage(),
        sessionId,
        rateLimits,
        error: "no result message",
      };
    } catch (err) {
      const status: AgentStatus = abort.signal.aborted ? "interrupted" : limited ? "usage_limit" : "error";
      return {
        status,
        text: lastText,
        usage: emptyUsage(),
        sessionId,
        rateLimits,
        error: (err as Error).message,
      };
    } finally {
      if (this.current === abort) this.current = undefined;
    }
  }
}
