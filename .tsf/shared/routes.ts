// The single route table. The server builds its router from it, the client and CLI call routes
// by id, and the parity test checks that every route names the agent tool that covers it.
// A route without a tool must carry an `exempt` reason from EXEMPT_REASONS.

export const EXEMPT_REASONS = {
  transport: "Event stream transport; the agent lives on the server and needs no stream.",
  conversation: "The engineer talking to the agent (send, stop); not a control the agent uses on itself.",
} as const;

export interface RouteDef {
  id: string;
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string; // under /api, ":name" marks a parameter
  tool?: string;
  exempt?: keyof typeof EXEMPT_REASONS;
}

export const ROUTES: RouteDef[] = [
  { id: "state.get", method: "GET", path: "/state", tool: "tsf_context" },
  { id: "events.stream", method: "GET", path: "/events", exempt: "transport" },

  { id: "agent.message", method: "POST", path: "/agent/message", exempt: "conversation" },
  { id: "agent.stop", method: "POST", path: "/agent/stop", exempt: "conversation" },
  { id: "agent.queue.drop", method: "DELETE", path: "/agent/queue/:id", exempt: "conversation" },
  { id: "agent.transcript", method: "GET", path: "/agent/transcript", tool: "tsf_traces" },
  { id: "agent.session.new", method: "POST", path: "/agent/session", tool: "tsf_context" },
  { id: "agent.compact", method: "POST", path: "/agent/compact", tool: "tsf_context" },

  { id: "settings.get", method: "GET", path: "/settings", tool: "tsf_settings" },
  { id: "settings.set", method: "PATCH", path: "/settings", tool: "tsf_settings" },
  { id: "settings.reset", method: "POST", path: "/settings/reset", tool: "tsf_settings" },
  { id: "tools.list", method: "GET", path: "/tools", tool: "tsf_settings" },
  { id: "harness.list", method: "GET", path: "/harness", tool: "tsf_settings" },
  { id: "models.list", method: "GET", path: "/models", tool: "tsf_settings" },
  { id: "pulse.fire", method: "POST", path: "/pulse/fire", tool: "tsf_settings" },

  { id: "prompt.system.get", method: "GET", path: "/prompt/system", tool: "tsf_snippets" },
  { id: "prompt.system.put", method: "PUT", path: "/prompt/system", tool: "tsf_snippets" },
  { id: "prompt.preview", method: "GET", path: "/prompt/preview", tool: "tsf_snippets" },
  { id: "prompt.snippets.create", method: "POST", path: "/prompt/snippets", tool: "tsf_snippets" },
  { id: "prompt.snippets.update", method: "PATCH", path: "/prompt/snippets/:id", tool: "tsf_snippets" },
  { id: "prompt.snippets.delete", method: "DELETE", path: "/prompt/snippets/:id", tool: "tsf_snippets" },

  { id: "pages.list", method: "GET", path: "/pages", tool: "pages_read" },
  { id: "pages.get", method: "GET", path: "/pages/:id", tool: "pages_read" },
  { id: "pages.create", method: "POST", path: "/pages", tool: "pages_create" },
  { id: "pages.update", method: "PATCH", path: "/pages/:id", tool: "pages_update" },
  { id: "pages.delete", method: "DELETE", path: "/pages/:id", tool: "pages_delete" },
  { id: "ui.act", method: "POST", path: "/ui", tool: "tsf_ui" },

  { id: "components.list", method: "GET", path: "/components", tool: "components_stash" },
  { id: "components.save", method: "POST", path: "/components", tool: "components_stash" },
  { id: "components.delete", method: "DELETE", path: "/components/:name", tool: "components_stash" },

  { id: "cron.list", method: "GET", path: "/cron", tool: "tsf_cron" },
  { id: "cron.create", method: "POST", path: "/cron", tool: "tsf_cron" },
  { id: "cron.update", method: "PATCH", path: "/cron/:id", tool: "tsf_cron" },
  { id: "cron.delete", method: "DELETE", path: "/cron/:id", tool: "tsf_cron" },
  { id: "cron.run", method: "POST", path: "/cron/:id/run", tool: "tsf_cron" },

  { id: "jobs.list", method: "GET", path: "/jobs", tool: "jobs_list" },
  { id: "jobs.run", method: "POST", path: "/jobs", tool: "jobs_run" },
  { id: "jobs.get", method: "GET", path: "/jobs/:id", tool: "jobs_read" },
  { id: "jobs.stop", method: "POST", path: "/jobs/:id/stop", tool: "jobs_stop" },

  { id: "subagents.list", method: "GET", path: "/subagents", tool: "subagent_read" },
  { id: "subagents.run", method: "POST", path: "/subagents", tool: "subagent_run" },
  { id: "subagents.get", method: "GET", path: "/subagents/:id", tool: "subagent_read" },
  { id: "subagents.stop", method: "POST", path: "/subagents/:id/stop", tool: "subagent_stop" },

  { id: "preferences.list", method: "GET", path: "/preferences", tool: "read_user_preferences" },
  { id: "preferences.create", method: "POST", path: "/preferences", tool: "create_user_preference" },
  { id: "preferences.update", method: "PATCH", path: "/preferences/:id", tool: "update_user_preference" },
  { id: "preferences.delete", method: "DELETE", path: "/preferences/:id", tool: "delete_user_preference" },

  { id: "identity.get", method: "GET", path: "/identity", tool: "agent_identity" },
  { id: "identity.set", method: "PUT", path: "/identity", tool: "agent_identity" },

  { id: "themes.list", method: "GET", path: "/themes", tool: "tsf_themes" },
  { id: "themes.create", method: "POST", path: "/themes", tool: "tsf_themes" },
  { id: "themes.update", method: "PATCH", path: "/themes/:id", tool: "tsf_themes" },
  { id: "themes.delete", method: "DELETE", path: "/themes/:id", tool: "tsf_themes" },
  { id: "themes.set", method: "POST", path: "/themes/:id/set", tool: "tsf_themes" },

  { id: "traces.list", method: "GET", path: "/traces", tool: "tsf_traces" },
  { id: "traces.stats", method: "GET", path: "/traces/stats", tool: "tsf_traces" },
  { id: "traces.get", method: "GET", path: "/traces/:id", tool: "tsf_traces" },
  { id: "summaries.list", method: "GET", path: "/summaries", tool: "tsf_traces" },

  { id: "images.list", method: "GET", path: "/images", tool: "image_create" },
  { id: "images.create", method: "POST", path: "/images", tool: "image_create" },
  { id: "images.edit", method: "POST", path: "/images/:id/edit", tool: "image_edit" },
  { id: "images.get", method: "GET", path: "/images/:id", tool: "image_create" },

  { id: "classify.ask", method: "POST", path: "/classify", tool: "ask_classifier_model" },
];

export type RouteId = string;

export function routeById(id: string): RouteDef {
  const r = ROUTES.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown route id: ${id}`);
  return r;
}

/** Fill ":param" segments of a route path. */
export function buildPath(route: RouteDef, params: Record<string, string | number> = {}): string {
  return "/api" + route.path.replace(/:([a-zA-Z]+)/g, (_, k) => encodeURIComponent(String(params[k] ?? "")));
}
