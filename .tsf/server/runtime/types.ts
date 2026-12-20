// The seam between the factory and whatever agent loop runs underneath (pi today).
// Nothing outside server/runtime/ imports the pi packages directly.
import type { Thinking, Tier } from "../../shared/types.ts";

/** A transcript message in the runtime's own JSON shape. The factory stores it as-is. */
export type StoredMessage = {
  role: "user" | "assistant" | "toolResult";
  [key: string]: any;
};

export interface ToolResult {
  text: string;
  isError?: boolean;
}

export interface RuntimeTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>; // JSON Schema object
  execute(args: any, signal: AbortSignal | undefined, callId: string): Promise<ToolResult>;
  /** A tool object native to the runtime (pi's own read/write/edit/bash). Used instead of execute. */
  native?: unknown;
}

export interface Usage {
  tokensIn: number; // input + cache read + cache write
  tokensOut: number;
  cost: number; // tokens x tier price
  contextTokens: number; // size of the context the request carried plus its reply
}

/** What the next model request should use. Asked for before every request, so changes apply "from the next request". */
export interface RequestConfig {
  systemPrompt: string;
  tier: Tier;
  thinking: Thinking;
  tools: RuntimeTool[];
  /** Replace the conversation the model sees (after compaction). Omit to keep the running transcript. */
  replaceMessages?: StoredMessage[];
}

export type RuntimeEvent =
  | { type: "request_start"; tier: Tier }
  | { type: "delta"; kind: "text" | "thinking"; text: string }
  | { type: "message"; message: StoredMessage; usage?: Usage; tier?: Tier; durationMs?: number }
  | { type: "tool_start"; callId: string; name: string; args: unknown }
  | { type: "tool_end"; callId: string; name: string; args: unknown; result: string; isError: boolean; durationMs: number };

export interface RunRequest {
  purpose: "agent" | "subagent" | "job";
  /** Stable id for provider-side prompt caching. */
  sessionKey: string;
  /** Conversation so far. */
  messages: StoredMessage[];
  /** New user input that starts this run. */
  input: string;
  configure(): Promise<RequestConfig> | RequestConfig;
  onEvent(event: RuntimeEvent): void | Promise<void>;
}

export interface RunResult {
  stopReason: "done" | "aborted" | "error";
  error?: string;
  /** Final assistant text of the run. */
  text: string;
}

export interface RunHandle {
  /** Inject a user message after the current tool batch. */
  steer(text: string): void;
  /** Abort the run. `done` still resolves. */
  stop(): void;
  /** Names of the tools the run currently exposes to the model. */
  tools(): string[];
  done: Promise<RunResult>;
}

export interface CompletionRequest {
  purpose: "summary" | "compaction" | "classifier";
  tier: Tier;
  thinking: Thinking;
  system: string;
  prompt: string;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  usage: Usage;
}

export interface ImageRequest {
  prompt: string;
  /** Source image for an edit. */
  image?: { data: Buffer; mime: string };
  signal?: AbortSignal;
}

export interface ImageResult {
  data: Buffer;
  mime: string;
  cost: number;
}

export interface AgentRuntime {
  readonly name: string;
  readonly mock: boolean;
  /** Start one run (a user input and every model/tool turn that follows from it). */
  startRun(req: RunRequest): RunHandle;
  /** One-shot completion without tools (tool summaries, classifier). */
  complete(req: CompletionRequest): Promise<CompletionResult>;
  /** Summarise older messages into one text block. */
  compact(messages: StoredMessage[], opts: { tier: Tier; signal?: AbortSignal }): Promise<CompletionResult>;
  generateImage(req: ImageRequest): Promise<ImageResult>;
  /** Rough token count for stored messages, for when the provider gave no usage. */
  estimateTokens(messages: StoredMessage[]): number;
  /** Plain text of a stored message. */
  textOf(message: StoredMessage): { text: string; thinking: string; toolCalls: { id: string; name: string; args: unknown }[] };
}
