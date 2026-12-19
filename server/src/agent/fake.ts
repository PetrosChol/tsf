// A scripted stand-in for the Agent SDK. It lets every piece of machinery — gates, checks,
// repair loop, guard, budgets, reports — be exercised at zero usage cost.
import type { Agent, AgentRequest, AgentResponse, AgentStatus, Role } from "../core/types.js";

export interface FakeReply {
  text?: string;
  structured?: unknown;
  status?: AgentStatus;
  costUsd?: number;
}
export type FakeStep = (req: AgentRequest) => FakeReply | Promise<FakeReply>;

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

  constructor(private readonly script: Partial<Record<Role, FakeStep[]>>) {}

  async call(req: AgentRequest): Promise<AgentResponse> {
    this.calls.push(req);
    const steps = this.script[req.role] ?? [];
    const i = this.cursor[req.role] ?? 0;
    this.cursor[req.role] = i + 1;
    const step = steps[Math.min(i, steps.length - 1)];
    const reply: FakeReply = step ? await step(req) : { text: `(fake ${req.role}: no script)` };
    const costUsd = reply.costUsd ?? DEFAULT_COST[req.role];
    const tokens = Math.round(costUsd * 100_000);
    return {
      status: reply.status ?? "ok",
      text: reply.text ?? "",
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
}
