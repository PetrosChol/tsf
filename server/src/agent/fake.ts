// A scripted stand-in for the Agent SDK. It lets every piece of machinery — gates, checks,
// repair loop, guard, budgets, reports — be exercised at zero usage cost.
import type { Agent, AgentRequest, AgentResponse, AgentStatus, Role } from "../core/types.js";
import { decide } from "../guard/policy.js";
import type { Approver } from "./sdk.js";

export interface FakeReply {
  text?: string;
  structured?: unknown;
  status?: AgentStatus;
  error?: string;
  costUsd?: number;
}
export interface FakeEnv {
  /** A tool call as a real agent would make it: the REAL guard decides; an "ask" goes to the approver. */
  tool(name: string, input: Record<string, unknown>): Promise<{ allow: boolean; note?: string }>;
  /** Aborted by interrupt(). */
  signal: AbortSignal;
}
export type FakeStep = (req: AgentRequest, env: FakeEnv) => FakeReply | Promise<FakeReply>;

const DEFAULT_COST: Record<Role, number> = {
  foreman: 0.06,
  builder: 0.12,
  repairer: 0.05,
  reviewer: 0.04,
  summarizer: 0.002,
};

export class FakeAgent implements Agent {
  readonly calls: AgentRequest[] = [];
  private readonly cursor: Partial<Record<Role, number>> = {};

  private current?: AbortController;

  constructor(
    private readonly script: Partial<Record<Role, FakeStep[]>>,
    private readonly opts: { approver?: Approver } = {},
  ) {}

  interrupt() {
    this.current?.abort();
  }

  async call(req: AgentRequest): Promise<AgentResponse> {
    this.calls.push(req);
    const steps = this.script[req.role] ?? [];
    const i = this.cursor[req.role] ?? 0;
    this.cursor[req.role] = i + 1;
    const step = steps[Math.min(i, steps.length - 1)];
    const abort = new AbortController();
    this.current = abort;
    const env: FakeEnv = { signal: abort.signal, tool: (name, input) => this.tool(req, name, input) };
    const aborted = new Promise<"aborted">((res) =>
      abort.signal.addEventListener("abort", () => res("aborted"), { once: true }),
    );
    let reply: FakeReply;
    try {
      const out = await Promise.race([
        Promise.resolve(step ? step(req, env) : { text: `(fake ${req.role}: no script)` }),
        aborted,
      ]);
      reply = out === "aborted" ? { status: "interrupted", text: "", costUsd: 0 } : out;
    } finally {
      if (this.current === abort) this.current = undefined;
    }
    const costUsd = reply.costUsd ?? DEFAULT_COST[req.role];
    const tokens = Math.round(costUsd * 100_000);
    return {
      status: reply.status ?? "ok",
      text: reply.text ?? "",
      ...(reply.status === "interrupted" ? { error: "interrupted by you" } : {}),
      ...(reply.error ? { error: reply.error } : {}),
      structured: reply.structured,
      sessionId: `fake-${req.role}-${req.runId}`,
      usage: {
        costUsd,
        turns: 1,
        durationMs: 5,
        fake: true,
        models: {
          [req.model]: {
            inputTokens: Math.round(tokens * 0.2),
            outputTokens: Math.round(tokens * 0.05),
            cacheReadInputTokens: Math.round(tokens * 0.7),
            cacheCreationInputTokens: Math.round(tokens * 0.05),
            costUsd,
          },
        },
      },
    };
  }

  private async tool(req: AgentRequest, name: string, input: Record<string, unknown>) {
    const v = decide(req.policy, name, input);
    req.onEvent?.("guard", {
      tool: name,
      decision: v.decision,
      reason: "reason" in v ? v.reason : undefined,
      input: JSON.stringify(input),
    });
    if (v.decision !== "ask")
      return { allow: v.decision === "allow", note: "reason" in v ? v.reason : undefined };
    const ask = { runId: req.runId, role: req.role, tool: name, input, reason: v.reason };
    const answer = this.opts.approver ? await this.opts.approver(ask) : { allow: false, note: "no approver" };
    req.onEvent?.("permission", {
      ...ask,
      input: JSON.stringify(input),
      allowed: answer.allow,
      note: answer.note,
      by: this.opts.approver ? "you" : "no approver",
    });
    return answer;
  }
}
