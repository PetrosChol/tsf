import { formatCost } from "../../shared/defaults.ts";
import { TIERS } from "../../shared/types.ts";
import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

function brief(r: { id: string; name: string; status: string; tier: string; cost: number; budgetUsd: number; answer: string }) {
  return { id: r.id, name: r.name, status: r.status, tier: r.tier, spent: formatCost(r.cost), budget: formatCost(r.budgetUsd), answer: r.answer };
}

const extension: ExtensionDef = {
  id: "subagents",
  name: "Specialized subagents",
  description: "subagent_run, subagent_read and subagent_stop: one-off agents for one task each, with their own tier, prompt, tools and a budget that code enforces.",
  tools: (f) => [
    {
      name: "subagent_run",
      description: "Start a one-off agent for a single task. It gets its own model tier, thinking level, system prompt (specialization), tools and budget; fields you leave out use the defaults in settings. It starts in the background and this returns its id at once, so start several in one turn to run them in parallel, then collect answers with subagent_read. The subagent sees only its task text: include paths, the steps and what a finished answer looks like.",
      parameters: obj(
        {
          name: { type: "string", description: "Short label, e.g. Server summarizer." },
          task: { type: "string", description: "The full brief: purpose, workflow, definition of done." },
          specialization: { type: "string", description: "System prompt: who this agent is and how it works." },
          tier: { type: "string", enum: TIERS, description: "Use C or D for quick reading and sorting; A or above for real reasoning." },
          thinking: { type: "string", enum: ["off", "low", "medium", "high"] },
          tools: { type: "array", items: { type: "string" }, description: "Tool names it may use. Default: read and bash." },
          budget_usd: { type: "number", description: "Spend limit in dollars. The run is cut off when reached." },
          time_limit_seconds: { type: "number", description: "Time limit. The run is cut off when reached." },
          wait: { type: "boolean", description: "Wait for the answer instead of returning the id at once." },
        },
        ["name", "task"],
      ),
      returns: "{ id: string; status: string }",
      execute: async ({ wait, ...input }, ctx) => {
        const run = f.subagents.run(input, "agent");
        if (wait) return brief(await f.subagents.wait(run.id, ctx.signal));
        return { id: run.id, status: run.status, tier: run.tier, budget: formatCost(run.budgetUsd), time_limit_seconds: run.timeLimitSeconds, tools: run.tools, ...("notes" in run ? { notes: run.notes } : {}) };
      },
    },
    {
      name: "subagent_read",
      description: "With an id: that run's status, spend and answer. Add wait: true to block until it finishes. With no id: the recent runs.",
      parameters: obj({ id: { type: "string" }, wait: { type: "boolean" } }),
      returns: "object",
      execute: async ({ id, wait }, ctx) => {
        if (!id) return f.subagents.list().slice(0, 20).map((r) => ({ ...brief(r), answer: r.answer.slice(0, 200) }));
        const run = wait ? await f.subagents.wait(id, ctx.signal) : f.subagents.get(id);
        if (!run) throw new Error(`No subagent with id "${id}"`);
        return brief(run);
      },
    },
    {
      name: "subagent_stop",
      description: "Stop a running or queued subagent by id. Whatever it produced so far is kept.",
      parameters: obj({ id: { type: "string" } }, ["id"]),
      returns: "object",
      execute: ({ id }) => brief(f.subagents.stop(id)),
    },
    {
      name: "check_spend",
      description: "How much of your spend limit is used and how much is left.",
      parameters: obj({}),
      returns: "{ spent: number; budget: number; remaining: number }",
      subagentOnly: true,
      execute: (_args, ctx) => {
        if (!ctx.worker) throw new Error("check_spend only works inside a subagent");
        const spent = ctx.worker.spent();
        return { spent_usd: +spent.toFixed(6), budget_usd: ctx.worker.budgetUsd, remaining_usd: +Math.max(0, ctx.worker.budgetUsd - spent).toFixed(6), percent_used: Math.round((spent / ctx.worker.budgetUsd) * 100) };
      },
    },
    {
      name: "check_time",
      description: "How much of your time limit is used and how much is left.",
      parameters: obj({}),
      returns: "{ elapsed: number; limit: number; remaining: number }",
      subagentOnly: true,
      execute: (_args, ctx) => {
        if (!ctx.worker) throw new Error("check_time only works inside a subagent");
        const elapsed = ctx.worker.elapsedMs() / 1000;
        const limit = ctx.worker.timeLimitMs / 1000;
        return { elapsed_seconds: +elapsed.toFixed(1), limit_seconds: limit, remaining_seconds: +Math.max(0, limit - elapsed).toFixed(1) };
      },
    },
  ],
  prompt: (f) => {
    const d = f.settings.all().subagents.defaults;
    return `## Subagents
For work that splits into independent parts, or reading that does not need your full attention, start subagents instead of doing it all yourself. Defaults: tier ${d.tier}, thinking ${d.thinking}, $${d.budgetUsd} and ${d.minutes} minutes each, ${d.maxConcurrent} at once. Pick the cheapest tier that can do the part. Their answers are raw material: check them against each other before presenting a result.`;
  },
};

export default extension;
