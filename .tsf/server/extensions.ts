import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { EXTENSION_IDS } from "../shared/defaults.ts";
import type { ExtensionInfo, ToolInfo } from "../shared/types.ts";
import type { Factory } from "./factory.ts";
import type { RuntimeTool, ToolResult } from "./runtime/types.ts";

/** Budget view handed to tools that run inside a subagent. */
export interface WorkerBudget {
  id: string;
  spent(): number;
  budgetUsd: number;
  elapsedMs(): number;
  timeLimitMs: number;
}

export interface ToolContext {
  factory: Factory;
  signal?: AbortSignal;
  /** Present when the caller is a subagent. */
  worker?: WorkerBudget;
}

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema of the arguments (type: "object"). */
  parameters: Record<string, unknown>;
  /** What the tool returns, as a short type-like string for the Tools tab. */
  returns?: string;
  /** Only offered inside subagents (check_spend, check_time). */
  subagentOnly?: boolean;
  /** Return a string or any JSON-serialisable value. Throw to report an error to the model. */
  execute?(args: any, ctx: ToolContext): unknown | Promise<unknown>;
  /** A tool object native to the runtime, used as-is (pi's read/write/edit/bash). */
  native?: unknown;
}

export interface ExtensionDef {
  id: string;
  name: string;
  description: string;
  /** Locked extensions cannot be switched off. */
  locked?: boolean;
  tools?(f: Factory): ToolDef[];
  /** Prompt fragment added to the system prompt while the extension is enabled. */
  prompt?(f: Factory): string;
}

interface Loaded {
  def: ExtensionDef;
  tools: ToolDef[];
}

export function obj(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

function toResult(value: unknown): ToolResult {
  if (typeof value === "string") return { text: value };
  return { text: JSON.stringify(value ?? null, null, 2) };
}

/** Loads harness_engineering/<name>/extension.ts and answers "which tools exist and which are on". */
export class ExtensionRegistry {
  private f: Factory;
  private loaded: Loaded[] = [];

  constructor(f: Factory) {
    this.f = f;
  }

  async load(): Promise<void> {
    const dir = join(this.f.config.codeDir, "harness_engineering");
    const found = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "extension.ts"))).map((d) => d.name) : [];
    const known = EXTENSION_IDS as readonly string[];
    found.sort((a, b) => (known.indexOf(a) === -1 ? 999 : known.indexOf(a)) - (known.indexOf(b) === -1 ? 999 : known.indexOf(b)) || a.localeCompare(b));
    const names = new Set<string>();
    for (const folder of found) {
      const mod = await import(pathToFileURL(join(dir, folder, "extension.ts")).href);
      const def: ExtensionDef = mod.default;
      if (!def || def.id !== folder) throw new Error(`harness_engineering/${folder}/extension.ts must default-export an extension with id "${folder}"`);
      const tools = def.tools?.(this.f) ?? [];
      for (const t of tools) {
        if (names.has(t.name)) throw new Error(`Tool name "${t.name}" is defined twice (second time in ${folder})`);
        names.add(t.name);
      }
      this.loaded.push({ def, tools });
    }
    if (!this.loaded.some((l) => l.def.id === "factory")) throw new Error("The factory extension is missing from harness_engineering/");
  }

  private extEnabled(id: string): boolean {
    const l = this.loaded.find((x) => x.def.id === id);
    if (l?.def.locked) return true;
    return this.f.settings.all().harness[id]?.enabled !== false;
  }

  list(): ExtensionInfo[] {
    return this.loaded.map(({ def, tools }) => ({ id: def.id, name: def.name, description: def.description, locked: !!def.locked, enabled: this.extEnabled(def.id), tools: tools.filter((t) => !t.subagentOnly).map((t) => t.name) }));
  }

  tools(): ToolInfo[] {
    const disabled = new Set(this.f.settings.all().tools.disabled);
    return this.loaded.flatMap(({ def, tools }) =>
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.parameters,
        returns: t.returns ?? "string",
        extension: def.id,
        extensionName: def.name,
        enabled: this.extEnabled(def.id) && !disabled.has(t.name),
        subagentOnly: !!t.subagentOnly,
      })),
    );
  }

  toolNames(): string[] {
    return this.loaded.flatMap((l) => l.tools.map((t) => t.name));
  }

  extensionOf(tool: string): string | undefined {
    return this.loaded.find((l) => l.tools.some((t) => t.name === tool))?.def.id;
  }

  /** Enabled tools for the factory agent, or a named subset (plus budget tools) for a subagent. */
  runtimeTools(opts: { only?: string[]; worker?: WorkerBudget } = {}): RuntimeTool[] {
    const disabled = new Set(this.f.settings.all().tools.disabled);
    const out: RuntimeTool[] = [];
    for (const { def, tools } of this.loaded) {
      for (const t of tools) {
        if (opts.worker) {
          const wanted = t.subagentOnly || (opts.only ?? []).includes(t.name);
          if (!wanted) continue;
          if (!t.subagentOnly && (!this.extEnabled(def.id) || disabled.has(t.name))) continue;
        } else {
          if (t.subagentOnly || !this.extEnabled(def.id) || disabled.has(t.name)) continue;
          if (opts.only && !opts.only.includes(t.name)) continue;
        }
        out.push(this.wrap(t, opts.worker));
      }
    }
    return out;
  }

  /** Call a tool by name outside a model loop (used by tests and the parity check). */
  async call(name: string, args: unknown): Promise<ToolResult> {
    const t = this.loaded.flatMap((l) => l.tools).find((x) => x.name === name);
    if (!t) throw new Error(`No tool named "${name}"`);
    return this.wrap(t).execute(args, undefined, "direct");
  }

  promptFragments(): { id: string; name: string; text: string }[] {
    const out: { id: string; name: string; text: string }[] = [];
    for (const { def } of this.loaded) {
      if (!def.prompt || !this.extEnabled(def.id)) continue;
      const text = def.prompt(this.f)?.trim();
      if (text) out.push({ id: def.id, name: def.name, text });
    }
    return out;
  }

  private wrap(t: ToolDef, worker?: WorkerBudget): RuntimeTool {
    const f = this.f;
    return {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
      native: t.native,
      async execute(args, signal) {
        try {
          return toResult(await t.execute!(args ?? {}, { factory: f, signal, worker }));
        } catch (err) {
          return { text: `Error: ${(err as Error).message}`, isError: true };
        }
      },
    };
  }
}

// ---------- schema rendering for the Tools tab (Minimal JSON / TypeScript / Python) ----------

function typeLabel(s: any, lang: "json" | "ts" | "py"): string {
  if (!s || typeof s !== "object") return lang === "py" ? "Any" : "any";
  if (Array.isArray(s.enum)) return lang === "json" ? `one of: ${s.enum.join(", ")}` : lang === "ts" ? s.enum.map((e: unknown) => JSON.stringify(e)).join(" | ") : `Literal[${s.enum.map((e: unknown) => JSON.stringify(e)).join(", ")}]`;
  if (Array.isArray(s.anyOf ?? s.oneOf)) return (s.anyOf ?? s.oneOf).map((x: any) => typeLabel(x, lang)).join(" | ");
  const t = Array.isArray(s.type) ? s.type[0] : s.type;
  switch (t) {
    case "string":
      return lang === "py" ? "str" : "string";
    case "number":
      return lang === "py" ? "float" : "number";
    case "integer":
      return lang === "py" ? "int" : "number";
    case "boolean":
      return lang === "py" ? "bool" : "boolean";
    case "array": {
      const inner = typeLabel(s.items, lang);
      return lang === "json" ? `list of ${inner}` : lang === "ts" ? `${/[ |]/.test(inner) ? `(${inner})` : inner}[]` : `list[${inner}]`;
    }
    case "object": {
      const props = s.properties ?? {};
      const req: string[] = s.required ?? [];
      const keys = Object.keys(props);
      if (!keys.length) return lang === "py" ? "dict" : lang === "ts" ? "Record<string, unknown>" : "object";
      if (lang === "json") return `{${keys.map((k) => `${k}${req.includes(k) ? "" : "?"}: ${typeLabel(props[k], lang)}`).join(", ")}}`;
      if (lang === "ts") return `{ ${keys.map((k) => `${k}${req.includes(k) ? "" : "?"}: ${typeLabel(props[k], lang)}`).join("; ")} }`;
      return "dict";
    }
    default:
      return lang === "py" ? "Any" : "any";
  }
}

export function renderParams(tool: { name: string; description: string; parameters: any; returns: string }, format: "json" | "typescript" | "python"): string {
  const props: Record<string, any> = tool.parameters?.properties ?? {};
  const req: string[] = tool.parameters?.required ?? [];
  const keys = Object.keys(props);
  if (format === "json") {
    const params = Object.fromEntries(keys.map((k) => [req.includes(k) ? k : `${k}?`, typeLabel(props[k], "json")]));
    return JSON.stringify({ name: tool.name, params, returns: tool.returns }, null, 2);
  }
  if (format === "typescript") {
    const fields = keys.map((k) => `${props[k].description ? `  /** ${props[k].description} */\n` : ""}  ${k}${req.includes(k) ? "" : "?"}: ${typeLabel(props[k], "ts")};`).join("\n");
    return `function ${tool.name}(params: {\n${fields}\n}): ${tool.returns === "string" ? "string" : tool.returns};`;
  }
  const args = [...keys.filter((k) => req.includes(k)).map((k) => `${k}: ${typeLabel(props[k], "py")}`), ...keys.filter((k) => !req.includes(k)).map((k) => `${k}: ${typeLabel(props[k], "py")} | None = None`)];
  const docs = keys.filter((k) => props[k].description).map((k) => `        ${k}: ${props[k].description}`);
  return `def ${tool.name}(${args.length ? "\n    " + args.join(",\n    ") + ",\n" : ""}) -> ${tool.returns === "string" ? "str" : "dict"}:\n    """${tool.description.split(". ")[0]}.${docs.length ? "\n\n    Args:\n" + docs.join("\n") + "\n    " : ""}"""`;
}
