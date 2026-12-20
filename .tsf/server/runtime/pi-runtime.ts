// AgentRuntime on top of pi (@earendil-works/pi-agent-core + pi-ai).
// With `mock: true` the same pi loop runs against pi-ai's faux provider, answered by mock-brain.ts.
import { deflateSync, crc32 } from "node:zlib";
import { Agent } from "@earendil-works/pi-agent-core";
import { createModels, fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, getSupportedThinkingLevels, toToolDeclaration } from "@earendil-works/pi-ai";
import type { Settings, Thinking, Tier } from "../../shared/types.ts";
import { mockAgentStep, mockComplete, mockWorkerStep } from "./mock-brain.ts";
import type { SimpleMessage } from "./mock-brain.ts";
import type {
  AgentRuntime, CompletionRequest, CompletionResult, ImageRequest, ImageResult, RunHandle, RunRequest, RunResult, RuntimeTool, StoredMessage, Usage,
} from "./types.ts";

export interface PiRuntimeOptions {
  mock: boolean;
  stack: () => Settings["models"]["stack"];
  imageModel: () => Settings["models"]["image"];
  /** Milliseconds each mocked model request takes (lets tests exercise steer/stop/time limits). */
  mockDelayMs?: number;
}

const COMPACTION_SYSTEM = `You compress an agent's working conversation so it can continue with less context.
Write a factual brief with these headings: Goal, Decisions and constraints, Work done (files, pages, ids, settings changed), Open items, Next step.
Keep every identifier, path, number and name that later work may need. Leave out pleasantries and anything already superseded.`;

let runCounter = 0;

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("");
}

export class PiRuntime implements AgentRuntime {
  readonly name: string;
  readonly mock: boolean;
  private opts: PiRuntimeOptions;
  private realModels: Promise<any> | null = null;

  constructor(opts: PiRuntimeOptions) {
    this.opts = opts;
    this.mock = opts.mock;
    this.name = opts.mock ? "pi (mocked model)" : "pi";
  }

  // ---------- models ----------

  private models(): Promise<any> {
    if (!this.realModels) {
      this.realModels = import("@earendil-works/pi-ai/providers/all").then((m) => m.builtinModels());
    }
    return this.realModels;
  }

  private async resolveModel(tier: Tier): Promise<any> {
    const tm = this.opts.stack()[tier];
    if (!tm) throw new Error(`No model configured for tier ${tier} in models.stack`);
    const models = await this.models();
    let model = models.getModel(tm.provider, tm.model);
    if (!model) {
      // Not in pi's bundled catalog: reuse the provider's wire settings with the requested id.
      const template = models.getModels(tm.provider)[0];
      if (!template) throw new Error(`Unknown provider "${tm.provider}" for tier ${tier}. Check models.stack in settings.json.`);
      model = { ...template, id: tm.model, name: tm.model, reasoning: true };
    }
    return { ...model, contextWindow: tm.context, cost: { ...model.cost, input: tm.inPrice, output: tm.outPrice } };
  }

  private piThinking(model: any, level: Thinking): string {
    if (level === "off" || !model?.reasoning) return "off";
    let supported: string[] = ["low", "medium", "high"];
    try {
      supported = getSupportedThinkingLevels(model) as string[];
    } catch {
      /* faux or custom model: keep the standard levels */
    }
    if (level === "max") return supported.includes("max") ? "max" : supported.includes("xhigh") ? "xhigh" : "high";
    return supported.includes(level) ? level : "medium";
  }

  private usage(tier: Tier, u: any): Usage {
    const tm = this.opts.stack()[tier];
    const tokensIn = (u?.input ?? 0) + (u?.cacheRead ?? 0) + (u?.cacheWrite ?? 0);
    const tokensOut = u?.output ?? 0;
    return { tokensIn, tokensOut, cost: (tokensIn * tm.inPrice + tokensOut * tm.outPrice) / 1_000_000, contextTokens: tokensIn + tokensOut };
  }

  // ---------- runs ----------

  startRun(req: RunRequest): RunHandle {
    let agent: Agent | null = null;
    let stopped = false;
    let activeTools: string[] = [];
    const earlySteers: string[] = [];

    const done = (async (): Promise<RunResult> => {
      const first = await req.configure();
      let currentTier = first.tier;
      const runId = ++runCounter;

      // Model + stream function. In mock mode each run owns a faux provider.
      let streamFn: any;
      let faux: any = null;
      let model: any;
      if (this.mock) {
        const tm = this.opts.stack()[first.tier];
        faux = fauxProvider({ provider: `mock-${runId}`, models: [{ id: "mock-model", reasoning: true, contextWindow: tm.context }] });
        const models = createModels();
        models.setProvider(faux.provider);
        streamFn = models.streamSimple.bind(models);
        model = faux.getModel();
      } else {
        const models = await this.models();
        streamFn = models.streamSimple.bind(models);
        model = await this.resolveModel(first.tier);
      }

      const toPiTools = (tools: RuntimeTool[]): any[] =>
        tools.map((t) =>
          t.native
            ? t.native
            : {
                name: t.name,
                label: t.name,
                description: t.description,
                parameters: t.parameters,
                execute: async (callId: string, params: any, signal?: AbortSignal) => {
                  const r = await t.execute(params ?? {}, signal, callId);
                  return { content: [{ type: "text", text: r.text }], details: undefined, isError: r.isError === true };
                },
              },
        );

      let piTools = toPiTools(first.tools);
      activeTools = first.tools.map((t) => t.name);
      let requestStartedAt = Date.now();

      agent = new Agent({
        initialState: {
          systemPrompt: first.systemPrompt,
          model,
          thinkingLevel: this.piThinking(model, first.thinking) as any,
          tools: piTools,
          messages: (first.replaceMessages ?? req.messages) as any,
        },
        streamFn,
        sessionId: req.sessionKey,
        toolExecution: "parallel",
        identity: { attribution: { name: "tiny-software-factory" } } as any,
      });

      // Before every model request: ask the factory what to use now, and rebuild the transcript
      // head so the declared prompt and tools always match. This is what makes settings changes
      // "apply from the next request".
      agent.prepareRequest = async ({ context }) => {
        const cfg = await req.configure();
        if (cfg.tier !== currentTier && !this.mock) model = await this.resolveModel(cfg.tier);
        currentTier = cfg.tier;
        piTools = toPiTools(cfg.tools);
        activeTools = cfg.tools.map((t) => t.name);
        const body = (cfg.replaceMessages ?? context.messages.filter((m: any) => m.role !== "system")) as any[];
        const head = { role: "system", content: cfg.systemPrompt, toolsAdded: piTools.map((t) => toToolDeclaration(t)), timestamp: 0 };
        if (faux) {
          const purpose = req.purpose;
          const names = activeTools;
          faux.appendResponses([
            async (ctx: any) => {
              if (this.opts.mockDelayMs) await new Promise((r) => setTimeout(r, this.opts.mockDelayMs));
              const history: SimpleMessage[] = ctx.messages
                .filter((m: any) => m.role !== "system")
                .map((m: any) => ({ role: m.role, text: contentText(m.content), toolName: m.toolName, isError: m.isError }));
              const step = purpose === "agent" ? mockAgentStep(history) : mockWorkerStep(history, names);
              if ("calls" in step) {
                const usable = step.calls.filter((c) => names.includes(c.name));
                if (usable.length) return fauxAssistantMessage(usable.map((c) => fauxToolCall(c.name, c.args as any)), { stopReason: "toolUse" });
                return fauxAssistantMessage([fauxText(`I cannot do that right now: ${step.calls.map((c) => c.name).join(", ")} ${step.calls.length > 1 ? "are" : "is"} not enabled.`)]);
              }
              return fauxAssistantMessage([fauxText(step.text)]);
            },
          ]);
        }
        requestStartedAt = Date.now();
        await req.onEvent({ type: "request_start", tier: currentTier });
        return { context: { messages: [head, ...body], tools: piTools } as any, model, thinkingLevel: this.piThinking(model, cfg.thinking) as any };
      };

      let lastText = "";
      let lastStop: RunResult["stopReason"] = "done";
      let lastError: string | undefined;
      const argsByCall = new Map<string, unknown>();

      agent.subscribe(async (event: any) => {
        switch (event.type) {
          case "message_update": {
            const e = event.assistantMessageEvent;
            if (e?.type === "text_delta") await req.onEvent({ type: "delta", kind: "text", text: e.delta });
            else if (e?.type === "thinking_delta") await req.onEvent({ type: "delta", kind: "thinking", text: e.delta });
            break;
          }
          case "message_end": {
            const m = event.message;
            if (m.role === "assistant") {
              lastText = contentText(m.content) || lastText;
              if (m.stopReason === "aborted") lastStop = "aborted";
              else if (m.stopReason === "error") {
                lastStop = "error";
                lastError = m.errorMessage ?? "The model request failed";
              } else lastStop = "done";
              await req.onEvent({ type: "message", message: m, usage: this.usage(currentTier, m.usage), tier: currentTier, durationMs: Date.now() - requestStartedAt });
            } else if (m.role === "user" || m.role === "toolResult") {
              await req.onEvent({ type: "message", message: m });
            }
            break;
          }
          case "tool_execution_start":
            argsByCall.set(event.toolCallId, event.args);
            await req.onEvent({ type: "tool_start", callId: event.toolCallId, name: event.toolName, args: event.args });
            break;
          case "tool_execution_end":
            await req.onEvent({
              type: "tool_end",
              callId: event.toolCallId,
              name: event.toolName,
              args: argsByCall.get(event.toolCallId),
              result: contentText(event.result?.content),
              isError: !!event.isError,
              durationMs: Math.round(event.durationMs ?? 0),
            });
            break;
        }
      });

      for (const s of earlySteers) agent.steer({ role: "user", content: [{ type: "text", text: s }], timestamp: Date.now() } as any);
      if (stopped) return { stopReason: "aborted", text: "" };
      try {
        await agent.prompt(req.input);
      } catch (err) {
        return { stopReason: "error", error: (err as Error).message, text: lastText };
      }
      if (stopped && (lastStop as string) !== "error") lastStop = "aborted";
      return { stopReason: lastStop, error: lastError, text: lastText };
    })().catch((err): RunResult => ({ stopReason: "error", error: (err as Error).message, text: "" }));

    return {
      steer: (text: string) => {
        if (agent) agent.steer({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() } as any);
        else earlySteers.push(text);
      },
      stop: () => {
        stopped = true;
        agent?.abort();
      },
      tools: () => activeTools.slice(),
      done,
    };
  }

  // ---------- one-shot calls ----------

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    if (this.mock) {
      const text = mockComplete(req.purpose, req.system, req.prompt);
      const u = { input: Math.ceil((req.system.length + req.prompt.length) / 4), output: Math.ceil(text.length / 4) };
      return { text, usage: this.usage(req.tier, u) };
    }
    const models = await this.models();
    const model = await this.resolveModel(req.tier);
    const thinking = this.piThinking(model, req.thinking);
    const msg = await models.completeSimple(
      model,
      { systemPrompt: req.system, messages: [{ role: "user", content: req.prompt, timestamp: Date.now() }] },
      { reasoning: thinking === "off" ? undefined : thinking, maxTokens: req.maxTokens, signal: req.signal },
    );
    if (msg.stopReason === "error" || msg.stopReason === "aborted") throw new Error(msg.errorMessage ?? `Model request ${msg.stopReason}`);
    return { text: contentText(msg.content).trim(), usage: this.usage(req.tier, msg.usage) };
  }

  async compact(messages: StoredMessage[], opts: { tier: Tier; signal?: AbortSignal }): Promise<CompletionResult> {
    const window = this.opts.stack()[opts.tier].context;
    const budgetChars = Math.max(8000, Math.floor(window * 0.6) * 4);
    const lines: string[] = [];
    for (const m of messages) {
      const { text, toolCalls } = this.textOf(m);
      if (m.role === "user") lines.push(`USER: ${text}`);
      else if (m.role === "assistant") lines.push(`AGENT: ${text}${toolCalls.length ? `\n  called: ${toolCalls.map((c) => `${c.name}(${JSON.stringify(c.args).slice(0, 300)})`).join(", ")}` : ""}`);
      else lines.push(`RESULT ${m.toolName}${m.isError ? " (error)" : ""}: ${text.slice(0, 1500)}`);
    }
    let body = lines.join("\n\n");
    if (body.length > budgetChars) body = body.slice(0, Math.floor(budgetChars * 0.3)) + "\n\n[... middle omitted ...]\n\n" + body.slice(-Math.floor(budgetChars * 0.7));
    return this.complete({ purpose: "compaction", tier: opts.tier, thinking: "low", system: COMPACTION_SYSTEM, prompt: `Conversation to compress:\n\n${body}`, signal: opts.signal });
  }

  async generateImage(req: ImageRequest): Promise<ImageResult> {
    if (this.mock) return { data: mockPng(req.prompt), mime: "image/png", cost: 0 };
    const cfg = this.opts.imageModel();
    const models = await this.models();
    const model = models.getModelOfType("image", cfg.provider, cfg.model);
    if (!model) throw new Error(`Image model ${cfg.provider}/${cfg.model} is not available. Check models.image in settings.json.`);
    const input: any[] = [{ type: "text", text: req.prompt }];
    if (req.image) input.push({ type: "image", data: req.image.data.toString("base64"), mimeType: req.image.mime });
    const out = await models.generateImages(model, { input }, { signal: req.signal });
    if (out.stopReason !== "stop") throw new Error(out.errorMessage ?? `Image generation ${out.stopReason}`);
    const img = out.output.find((b: any) => b.type === "image");
    if (!img) throw new Error("The image model returned no image");
    return { data: Buffer.from(img.data, "base64"), mime: img.mimeType ?? "image/png", cost: out.usage?.cost?.total ?? 0 };
  }

  estimateTokens(messages: StoredMessage[]): number {
    let chars = 0;
    for (const m of messages) chars += JSON.stringify(m.content ?? "").length;
    return Math.ceil(chars / 4);
  }

  textOf(m: StoredMessage): { text: string; thinking: string; toolCalls: { id: string; name: string; args: unknown }[] } {
    const blocks = Array.isArray(m.content) ? m.content : [];
    return {
      text: contentText(m.content),
      thinking: blocks.filter((b: any) => b.type === "thinking").map((b: any) => b.thinking ?? "").join(""),
      toolCalls: blocks.filter((b: any) => b.type === "toolCall").map((b: any) => ({ id: b.id, name: b.name, args: b.arguments })),
    };
  }
}

/** A small solid-colour PNG whose colour depends on the prompt. Stands in for a generated image. */
function mockPng(seed: string): Buffer {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [r, g, b] = [h & 255, (h >> 8) & 255, (h >> 16) & 255];
  const size = 64;
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
