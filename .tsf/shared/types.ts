// Types shared by tsf-server, tsf-client and the CLI.

export type Tier = "S+" | "S" | "A" | "B" | "C" | "D";
export const TIERS: Tier[] = ["S+", "S", "A", "B", "C", "D"];
export type Thinking = "off" | "low" | "medium" | "high" | "max";
export const THINKING: Thinking[] = ["off", "low", "medium", "high", "max"];

export interface TierModel {
  provider: string;
  model: string;
  label: string;
  context: number;
  inPrice: number; // USD per 1M input tokens
  outPrice: number; // USD per 1M output tokens
}

export interface Snippet {
  id: string;
  name: string;
  text: string;
  enabled: boolean;
}

export interface NavbarConfig {
  side: "left" | "right";
  mode: "small" | "full";
  items: string[];
}

export interface Settings {
  agent: { tier: Tier; thinking: Thinking; busyMode: "steer" | "queue"; name: string };
  models: { fullNames: boolean; stack: Record<Tier, TierModel>; image: { provider: string; model: string } };
  context: {
    backgroundAt: number;
    blockingAt: number;
    compaction: boolean;
    compactionTier: Tier;
    keepRecentTokens: number;
  };
  prompt: { snippets: Snippet[]; custom: { id: string; text: string }[] };
  tools: { disabled: string[]; view: "title" | "description" | "params"; paramsFormat: "json" | "typescript" | "python" };
  harness: Record<string, { enabled: boolean }>;
  toolSummary: { enabled: boolean; every: number; lines: number; tier: Tier; thinking: Thinking; prompt: string };
  subagents: {
    defaults: { tier: Tier; thinking: Thinking; budgetUsd: number; minutes: number; maxConcurrent: number };
  };
  classifier: { tier: Tier };
  pulse: { enabled: boolean; minutes: number; prompt: string };
  theme: { active: string };
  animations: { working: boolean; crownPulse: boolean };
  navbars: { global: NavbarConfig; agent: NavbarConfig };
  hotkeys: Record<string, string>;
  ui: { panels: { list: boolean; page: boolean; agent: boolean } };
  list: { domain: { singular: string; plural: string } };
  limits: {
    maxSubagentBudgetUsd: number;
    maxSubagentMinutes: number;
    maxConcurrentSubagents: number;
    maxJobBudgetUsd: number;
    minCronMinutes: number;
    maxDailySpendUsd: number;
  };
}

export type Actor = "engineer" | "agent";

export interface PageNode {
  id: string;
  kind: "page" | "folder";
  title: string;
  tag: string;
  description: string;
  parent: string; // "" = top level
  position: number;
  createdAt: number;
  updatedAt: number;
  children?: PageNode[];
}

export interface InboxItem {
  id: number;
  source: "engineer" | "page" | "cron" | "pulse" | "job" | "subagent" | "cli" | "system";
  label: string;
  text: string;
  mode: "steer" | "queue";
  status: "pending" | "delivered" | "dropped";
  createdAt: number;
}

export interface AgentStatus {
  state: "idle" | "running" | "compacting";
  label: string;
  since: number;
}

export interface Counters {
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  cost: number;
}

export interface ToolInfo {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  returns: string;
  extension: string;
  extensionName: string;
  enabled: boolean;
  subagentOnly: boolean;
}

export interface ExtensionInfo {
  id: string;
  name: string;
  description: string;
  locked: boolean;
  enabled: boolean;
  tools: string[];
}

export interface TranscriptMessage {
  id: number;
  seq: number;
  role: "user" | "assistant" | "toolResult";
  createdAt: number;
  source?: string; // for user messages: engineer, cron, pulse...
  label?: string;
  text?: string;
  thinking?: string;
  toolCalls?: { id: string; name: string; args: unknown }[];
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  durationMs?: number;
  error?: string;
}

export interface SummaryLine {
  id: number;
  text: string;
  callIds: string[];
  toolNames: string[];
  durationMs: number;
  cost: number;
  createdAt: number;
}

export interface Trace {
  id: number;
  sessionId: number;
  kind: string;
  title: string;
  data?: unknown;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  durationMs: number;
  createdAt: number;
}

export interface CronEntry {
  id: number;
  name: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  lastRun: number | null;
  nextRun: number | null;
  createdAt: number;
}

export interface Job {
  id: string;
  name: string;
  kind: "shell" | "agent";
  spec: { command?: string; task?: string; tier?: Tier; budgetUsd?: number; timeLimitSeconds?: number };
  status: "queued" | "running" | "done" | "failed" | "stopped" | "interrupted";
  exitCode: number | null;
  cost: number;
  startedAt: number | null;
  endedAt: number | null;
  restartOnBoot: boolean;
  notify: boolean;
  result?: string;
}

export interface SubagentRun {
  id: string;
  name: string;
  tier: Tier;
  thinking: Thinking;
  specialization: string;
  task: string;
  tools: string[];
  extensions: string[];
  budgetUsd: number;
  timeLimitSeconds: number;
  status: "queued" | "running" | "done" | "failed" | "stopped" | "over_budget" | "timed_out";
  answer: string;
  cost: number;
  tokensIn: number;
  tokensOut: number;
  startedAt: number | null;
  endedAt: number | null;
  createdAt: number;
  origin: "agent" | "engineer" | "job";
  calls: { name: string; args: unknown; result: string; isError: boolean; durationMs: number }[];
}

export interface Preference {
  id: number;
  text: string;
  category: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Theme {
  id: string;
  name: string;
  builtin: boolean;
  vars: Record<string, string>;
}

export interface StreamEvent {
  id: number; // 0 for live-only events (deltas)
  type: string;
  data: any;
  ts: number;
}

export interface FactoryState {
  version: string;
  mock: boolean;
  port: number;
  workspace: string;
  status: AgentStatus;
  queue: InboxItem[];
  session: { id: number; startedAt: number };
  settings: Settings;
  counters: Counters;
  context: { used: number; window: number; compacting: boolean };
  pulse: { nextAt: number | null };
  identity: { name: string };
  ui: { focus: string | null };
  spendToday: number;
}
