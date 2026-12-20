import { HOTKEY_ACTIONS, NAVBAR_ITEMS, SETTINGS_TABS, THEME_VARS } from "../../shared/defaults.ts";
import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

// Factory control: every settings screen and UI control has its agent-side equivalent here.
// Each tool calls the same service method as the matching HTTP route, with actor "agent",
// so the engineer's ceilings (limits.*, the locked factory extension) apply.
const extension: ExtensionDef = {
  id: "tsf",
  name: "Factory control",
  description: "tsf_cron, tsf_settings, tsf_snippets, tsf_themes, tsf_context, tsf_ui and tsf_traces: the agent can do anything you can do in this interface.",
  tools: (f) => [
    {
      name: "tsf_cron",
      description: "Scheduled prompts. Each cron has a name, a schedule and a prompt; when due, the prompt arrives in your session as an event, even with the browser closed. Schedules: \"every 5m\", \"every 2h\", \"daily\", or five cron fields. Anything more frequent than every 5 minutes needs the engineer's go-ahead, then confirm: true.",
      parameters: obj(
        {
          action: { type: "string", enum: ["list", "create", "update", "delete", "enable", "disable", "run"] },
          id: { type: "number" },
          name: { type: "string" },
          schedule: { type: "string" },
          prompt: { type: "string", description: "What you should do each time it fires. Write it for a future you with no memory of this chat." },
          confirm: { type: "boolean", description: "Set only after the engineer approved a schedule under 5 minutes." },
        },
        ["action"],
      ),
      returns: "object",
      execute: ({ action, id, ...rest }) => {
        switch (action) {
          case "list":
            return f.cron.list();
          case "create":
            return f.cron.create(rest, "agent");
          case "update":
            return f.cron.update(id, rest, "agent");
          case "enable":
            return f.cron.update(id, { enabled: true }, "agent");
          case "disable":
            return f.cron.update(id, { enabled: false }, "agent");
          case "delete":
            return f.cron.remove(id, "agent");
          case "run":
            return f.cron.run(id);
          default:
            throw new Error("action must be list, create, update, delete, enable, disable or run");
        }
      },
    },
    {
      name: "tsf_settings",
      description: `Read or change factory settings by dotted path; changes apply from your next request. get with no path returns everything. Common paths: agent.tier (S+, S, A, B, C, D), agent.thinking (off, low, medium, high, max), agent.busyMode, tools.disabled (list of tool names), harness.<extension>.enabled, toolSummary.every|lines|tier|thinking|enabled|prompt, subagents.defaults.tier|thinking|budgetUsd|minutes|maxConcurrent, pulse.enabled|minutes|prompt, animations.working|crownPulse, navbars.global and navbars.agent ({side, mode: small|full, items}; items: ${NAVBAR_ITEMS.map((n) => n.id).join(", ")}), hotkeys.<action> (actions: ${HOTKEY_ACTIONS.filter((a) => !a.fixed).map((a) => a.id).join(", ")}), ui.panels.list|page|agent, context.backgroundAt|blockingAt|compaction, models.stack.<tier>, models.fullNames, list.domain. limits.* belongs to the engineer and cannot be changed here; values above a limit are lowered to it.`,
      parameters: obj(
        {
          action: { type: "string", enum: ["get", "set", "reset", "tools", "harness", "pulse_now"] },
          path: { type: "string", description: "Dotted settings path, e.g. agent.thinking" },
          value: { description: "New value for set. Any JSON value." },
        },
        ["action"],
      ),
      returns: "object",
      execute: ({ action, path, value }) => {
        switch (action) {
          case "get":
            return f.settings.get(path ?? "") ?? null;
          case "set":
            if (value === undefined) throw new Error("set needs a value");
            return { path, stored: f.settings.set(path, value, "agent") };
          case "reset":
            return { path, stored: f.settings.reset(path, "agent") };
          case "tools":
            return f.extensions.tools().filter((t) => !t.subagentOnly).map((t) => ({ name: t.name, extension: t.extension, enabled: t.enabled }));
          case "harness":
            return f.extensions.list();
          case "pulse_now":
            return f.pulse.fire();
          default:
            throw new Error("action must be get, set, reset, tools, harness or pulse_now");
        }
      },
    },
    {
      name: "tsf_snippets",
      description: "Your own prompt. list shows its parts: the system prompt file, snippets (short rules that can be switched on and off) and custom prompts (free text appended at the end). create/update/delete/enable/disable manage snippets and custom prompts; read_system and write_system work on SYSTEM_PROMPT.md; preview returns the full assembled prompt.",
      parameters: obj(
        {
          action: { type: "string", enum: ["list", "create", "update", "delete", "enable", "disable", "read_system", "write_system", "preview"] },
          kind: { type: "string", enum: ["snippet", "custom"], description: "For create. Default snippet." },
          id: { type: "string" },
          name: { type: "string" },
          text: { type: "string" },
        },
        ["action"],
      ),
      returns: "object",
      execute: ({ action, kind, id, name, text }) => {
        switch (action) {
          case "list": {
            const p = f.prompt.parts();
            return { systemChars: p.system.length, snippets: p.snippets, extensionPrompts: p.extensions.map((e) => ({ id: e.id, chars: e.text.length })), custom: p.custom };
          }
          case "create":
            return f.prompt.createSnippet({ kind, name, text }, "agent");
          case "update":
            return f.prompt.updateSnippet(id, { name, text }, "agent");
          case "enable":
            return f.prompt.updateSnippet(id, { enabled: true }, "agent");
          case "disable":
            return f.prompt.updateSnippet(id, { enabled: false }, "agent");
          case "delete":
            return f.prompt.deleteSnippet(id, "agent");
          case "read_system":
            return f.prompt.readSystem();
          case "write_system":
            return f.prompt.writeSystem(text, "agent");
          case "preview":
            return f.prompt.assemble();
          default:
            throw new Error("Unknown action");
        }
      },
    },
    {
      name: "tsf_themes",
      description: `The look of the app. list shows themes and which is active; set switches to one by id or name; create makes a new theme from colour variables (any you leave out come from the default theme); update changes a custom theme; delete removes one. Variables: ${THEME_VARS.join(", ")}. Colours as hex. Keep text readable against bg and panel.`,
      parameters: obj(
        {
          action: { type: "string", enum: ["list", "read", "create", "update", "delete", "set"] },
          id: { type: "string", description: "Theme id or name." },
          name: { type: "string" },
          vars: { type: "object", description: "Map of variable name to colour.", additionalProperties: { type: "string" } },
        },
        ["action"],
      ),
      returns: "object",
      execute: ({ action, id, name, vars }) => {
        switch (action) {
          case "list":
            return { active: f.settings.all().theme.active, themes: f.themes.list().map((t) => ({ id: t.id, name: t.name, builtin: t.builtin })) };
          case "read": {
            const t = f.themes.resolve(id ?? name ?? "");
            if (!t) throw new Error(`No theme "${id ?? name}"`);
            return t;
          }
          case "create":
            return f.themes.create(name, vars ?? {}, "agent");
          case "update": {
            const t = f.themes.resolve(id ?? "");
            if (!t) throw new Error(`No theme "${id}"`);
            return f.themes.update(t.id, { name, vars }, "agent");
          }
          case "delete": {
            const t = f.themes.resolve(id ?? "");
            if (!t) throw new Error(`No theme "${id}"`);
            f.themes.remove(t.id, "agent");
            return { deleted: t.id };
          }
          case "set": {
            const t = f.themes.setActive(id ?? name ?? "", "agent");
            return { active: t.id, name: t.name };
          }
          default:
            throw new Error("Unknown action");
        }
      },
    },
    {
      name: "tsf_context",
      description: "Your context window. status reports tokens used, the window size, the two compaction thresholds, queue and session. compact summarises older conversation now. new_session starts a fresh context after this run (the transcript is archived, your pages and settings stay). set changes the thresholds or switches automatic compaction on or off.",
      parameters: obj(
        {
          action: { type: "string", enum: ["status", "compact", "new_session", "set"] },
          background_at: { type: "number", description: "Tokens at which a background summary starts." },
          blocking_at: { type: "number", description: "Tokens at which the next request waits for the summary." },
          compaction: { type: "boolean" },
        },
        ["action"],
      ),
      returns: "object",
      execute: async ({ action, background_at, blocking_at, compaction }) => {
        switch (action) {
          case "status": {
            const s = f.state();
            return { context: s.context, thresholds: f.agent.thresholds(), compaction: s.settings.context.compaction, session: s.session, status: s.status, queued: s.queue.length, counters: s.counters, spendToday: s.spendToday, dailyCap: s.settings.limits.maxDailySpendUsd, pulse: s.pulse };
          }
          case "compact":
            return f.agent.compactNow("agent");
          case "new_session":
            return f.agent.newSession("agent");
          case "set": {
            // Order matters: the pair must stay valid after each write.
            const cur = f.settings.all().context;
            if (blocking_at !== undefined && blocking_at > cur.backgroundAt) f.settings.set("context.blockingAt", blocking_at, "agent");
            if (background_at !== undefined) f.settings.set("context.backgroundAt", background_at, "agent");
            if (blocking_at !== undefined && blocking_at !== f.settings.all().context.blockingAt) f.settings.set("context.blockingAt", blocking_at, "agent");
            if (compaction !== undefined) f.settings.set("context.compaction", compaction, "agent");
            return f.settings.all().context;
          }
          default:
            throw new Error("action must be status, compact, new_session or set");
        }
      },
    },
    {
      name: "tsf_ui",
      description: `Drive the engineer's screen. focus opens a page or folder by id in the center; unfocus closes it. open_settings shows the settings window on a tab (${SETTINGS_TABS.map((t) => t.id).join(", ")}); close_settings hides it. panel opens or closes the list, page or agent panel. tools_view sets the Tools tab view (title, description, params) and params format (json, typescript, python).`,
      parameters: obj(
        {
          action: { type: "string", enum: ["focus", "unfocus", "open_settings", "close_settings", "panel", "tools_view"] },
          id: { type: "string", description: "Page or folder id for focus." },
          tab: { type: "string" },
          panel: { type: "string", enum: ["list", "page", "agent"] },
          open: { type: "boolean", description: "For panel. Leave out to toggle." },
          view: { type: "string", enum: ["title", "description", "params"] },
          params_format: { type: "string", enum: ["json", "typescript", "python"] },
        },
        ["action"],
      ),
      returns: "object",
      execute: (args) => f.ui.act(args, "agent"),
    },
    {
      name: "tsf_traces",
      description: "The factory's measurements. list returns recent traces, optionally by kind (turn, tool, summary, subagent, cron, job, pulse, compaction, self_change, image, classifier, error) or text query. read returns one trace in full. stats totals count, tokens, cost and time per kind, plus today's spend. Use it to answer what ran, what it cost and what failed.",
      parameters: obj(
        {
          action: { type: "string", enum: ["list", "read", "stats"] },
          kind: { type: "string" },
          query: { type: "string" },
          limit: { type: "number", description: "Default 30, at most 200." },
          id: { type: "number" },
        },
        ["action"],
      ),
      returns: "object",
      execute: ({ action, kind, query, limit, id }) => {
        switch (action) {
          case "list":
            return f.traces.list({ kind, query, limit: Math.min(limit ?? 30, 200) });
          case "read": {
            const t = f.traces.read(id);
            if (!t) throw new Error(`No trace with id ${id}`);
            return t;
          }
          case "stats":
            return f.traces.stats();
          default:
            throw new Error("action must be list, read or stats");
        }
      },
    },
  ],
  prompt: () => `## Factory control
You have the same controls as the engineer: every button and setting in this app has a tsf_* tool. When asked to change how the factory looks or behaves (theme, nav bars, hotkeys, tools, model tier, thinking, schedules), do it with these tools rather than describing how. After a change, state what changed in one line. You cannot raise the engineer's limits; if a limit blocks a request, say which one.`,
};

export default extension;
