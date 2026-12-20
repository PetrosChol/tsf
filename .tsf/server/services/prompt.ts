import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Actor, Snippet } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";
import { slugify } from "./themes.ts";

/** The Prompt part of the Core Four: SYSTEM_PROMPT.md + snippets + extension prompts + custom prompts. */
export class PromptService {
  private f: Factory;
  private file: string;
  constructor(f: Factory) {
    this.f = f;
    this.file = join(f.config.homeDir, "SYSTEM_PROMPT.md");
  }

  readSystem(): string {
    return readFileSync(this.file, "utf8");
  }

  writeSystem(text: string, actor: Actor): { chars: number } {
    if (typeof text !== "string" || !text.trim()) throw new Error("The system prompt cannot be empty");
    if (text.length > 40_000) throw new Error("The system prompt is limited to 40000 characters");
    const before = this.readSystem();
    writeFileSync(this.file, text);
    if (actor === "agent") this.f.traces.add({ kind: "self_change", title: "rewrote SYSTEM_PROMPT.md", data: { before, after: text } });
    this.f.hub.emit("prompt", { changed: "system" });
    return { chars: text.length };
  }

  parts(): { system: string; snippets: Snippet[]; extensions: { id: string; name: string; text: string }[]; custom: { id: string; text: string }[] } {
    const s = this.f.settings.all();
    return { system: this.readSystem(), snippets: s.prompt.snippets, extensions: this.f.extensions.promptFragments(), custom: s.prompt.custom };
  }

  /** The exact system prompt the next request will carry. */
  assemble(): string {
    const p = this.parts();
    const s = this.f.settings.all();
    const out: string[] = [
      p.system
        .replaceAll("{{agent_name}}", s.agent.name || "the factory agent")
        .replaceAll("{{workspace}}", this.f.config.workspace)
        .replaceAll("{{list_plural}}", s.list.domain.plural)
        .replaceAll("{{list_singular}}", s.list.domain.singular)
        .trim(),
    ];
    const on = p.snippets.filter((x) => x.enabled);
    if (on.length) out.push("## Working rules\n" + on.map((x) => `- ${x.text}`).join("\n"));
    for (const e of p.extensions) if (e.id !== "factory") out.push(e.text);
    if (p.custom.length) out.push("## Additional instructions from the engineer\n" + p.custom.map((c) => c.text.trim()).join("\n\n"));
    return out.join("\n\n");
  }

  createSnippet(input: { kind?: "snippet" | "custom"; name?: string; text?: string }, actor: Actor): unknown {
    const text = (input.text ?? "").trim();
    if (!text) throw new Error("text is required");
    if (text.length > 4000) throw new Error("A prompt piece is limited to 4000 characters");
    const s = this.f.settings.all();
    if ((input.kind ?? "snippet") === "custom") {
      const item = { id: `c${Date.now().toString(36)}`, text };
      this.f.settings.set("prompt.custom", [...s.prompt.custom, item], actor);
      return item;
    }
    const name = (input.name ?? "").trim() || text.slice(0, 30);
    let id = slugify(name) || "snippet";
    for (let i = 2; s.prompt.snippets.some((x) => x.id === id); i++) id = `${slugify(name)}-${i}`;
    const item: Snippet = { id, name, text, enabled: true };
    this.f.settings.set("prompt.snippets", [...s.prompt.snippets, item], actor);
    return item;
  }

  updateSnippet(id: string, patch: { name?: string; text?: string; enabled?: boolean }, actor: Actor): unknown {
    const s = this.f.settings.all();
    if (patch.text !== undefined && !patch.text.trim()) throw new Error("text cannot be empty");
    if (patch.text && patch.text.length > 4000) throw new Error("A prompt piece is limited to 4000 characters");
    const sn = s.prompt.snippets.find((x) => x.id === id);
    if (sn) {
      const next = { ...sn, name: patch.name?.trim() || sn.name, text: patch.text?.trim() ?? sn.text, enabled: patch.enabled ?? sn.enabled };
      this.f.settings.set("prompt.snippets", s.prompt.snippets.map((x) => (x.id === id ? next : x)), actor);
      return next;
    }
    const cu = s.prompt.custom.find((x) => x.id === id);
    if (cu) {
      const next = { ...cu, text: patch.text?.trim() ?? cu.text };
      this.f.settings.set("prompt.custom", s.prompt.custom.map((x) => (x.id === id ? next : x)), actor);
      return next;
    }
    throw new Error(`No snippet or custom prompt with id "${id}"`);
  }

  deleteSnippet(id: string, actor: Actor): { deleted: string } {
    const s = this.f.settings.all();
    if (s.prompt.snippets.some((x) => x.id === id)) this.f.settings.set("prompt.snippets", s.prompt.snippets.filter((x) => x.id !== id), actor);
    else if (s.prompt.custom.some((x) => x.id === id)) this.f.settings.set("prompt.custom", s.prompt.custom.filter((x) => x.id !== id), actor);
    else throw new Error(`No snippet or custom prompt with id "${id}"`);
    return { deleted: id };
  }
}
