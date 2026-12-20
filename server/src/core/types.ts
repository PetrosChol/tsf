import type { z } from "zod";
import type { Plan, Review } from "./schemas.js";

export type Role = "foreman" | "builder" | "repairer" | "reviewer" | "summarizer";

export type RunState =
  | "shaping" // foreman is thinking (automatic)
  | "awaiting_answers" // GATE: foreman asked you questions
  | "plan_proposed" // GATE 1: approve plan or request changes
  | "building"
  | "checking"
  | "repairing"
  | "reviewing"
  | "reporting"
  | "awaiting_land" // GATE 2: approve commit of this exact diff
  | "committed" // terminal: committed on the run branch (never pushed)
  | "closed" // terminal: you rejected the result
  | "stopped" // terminal: guard violation, budget, failures exhausted, or error
  | "paused"; // usage limit / interrupt; resume continues from pausedFrom

export const TERMINAL: readonly RunState[] = ["committed", "closed", "stopped"];
export const GATES: readonly RunState[] = ["awaiting_answers", "plan_proposed", "awaiting_land", "paused"];

export interface Approval {
  actor: string; // "you" via the UI; "demo-script" in the fake demo
  via: string;
  at: string;
  note?: string;
  diffHash?: string;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  costUsd: number;
}

export interface CallUsage {
  costUsd: number; // SDK client-side estimate — never a bill
  models: Record<string, ModelUsage>;
  turns: number;
  durationMs: number;
  fake: boolean;
}

export interface Failure {
  source: "checks" | "review";
  summary: string;
  detail: string;
}

export interface Run {
  id: string;
  task: string;
  repo: string;
  profile: { name: string; version: number };
  baseSha: string;
  branch: string;
  worktree: string;
  createdAt: string;
  updatedAt: string;
  state: RunState;
  pausedFrom?: RunState;
  stopReason?: string;
  conversation: { from: "you" | "foreman"; text: string; at: string }[];
  questionRounds: number;
  plan?: Plan;
  planApproval?: Approval;
  checkAttempts: number;
  repairAttempts: number;
  lastFailure?: Failure;
  review?: Review;
  diffHash?: string;
  landApproval?: Approval;
  commitSha?: string;
  setupDone?: boolean;
  narrative?: string; // summarizer prose (agent-written, labelled as such in the report)
  sessions: Partial<Record<Role, string>>;
  usage: {
    totalUsd: number;
    byRole: Partial<Record<Role, number>>;
    byModel: Record<string, ModelUsage>;
    fake: boolean;
  };
}

// ---- The agent boundary: the SDK adapter (M2) and the fake both implement this. ----

export interface AgentRequest {
  role: Role;
  runId: string;
  cwd: string;
  model: string;
  instructions: string; // role template, appended to Claude Code's system prompt
  prompt: string; // run context, sent as the user message
  maxTurns: number;
  maxBudgetUsd: number;
  outputSchema?: z.ZodType;
  resumeSession?: string;
  /** What this role may do — decided by the runner from the profile, enforced by the adapter. */
  policy: RolePolicy;
  /** Live observability: tool calls, guard decisions, rate-limit info. */
  onEvent?: (kind: string, data: Record<string, unknown>) => void;
}

export interface RolePolicy {
  role: Role;
  worktree: string;
  profile: Pick<import("./schemas.js").Profile, "diffGuard" | "tools" | "sandbox" | "checkEnv">;
}

export interface RateLimit {
  type?: string; // five_hour | seven_day | seven_day_opus | …
  status: string; // allowed | allowed_warning | rejected
  utilization?: number; // 0..1 of that window, when the subscription reports it
  resetsAt?: number; // epoch seconds
}

export type AgentStatus = "ok" | "error" | "budget" | "usage_limit" | "model_unavailable" | "interrupted";

export interface AgentResponse {
  status: AgentStatus;
  text: string;
  structured?: unknown;
  usage: CallUsage;
  sessionId?: string;
  error?: string;
  rateLimits?: RateLimit[];
}

export interface Agent {
  call(req: AgentRequest): Promise<AgentResponse>;
  /** Stop the call in flight (it then returns status "interrupted"). */
  interrupt?(): void;
}

export interface TraceEvent {
  ts: string;
  kind: string;
  [key: string]: unknown;
}
