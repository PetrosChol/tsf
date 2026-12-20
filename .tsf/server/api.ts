import { renderParams } from "./extensions.ts";
import type { Factory } from "./factory.ts";

export interface ApiRequest {
  f: Factory;
  params: Record<string, string>;
  query: URLSearchParams;
  body: any;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const num = (v: string, what = "id"): number => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(400, `${what} must be a number`);
  return n;
};

const found = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new HttpError(404, `${what} not found`);
  return v;
};

/**
 * One handler per route id in shared/routes.ts. Handlers only translate HTTP to service calls;
 * the same service methods back the agent's tools. Requests through the API act as the engineer.
 */
export const HANDLERS: Record<string, (r: ApiRequest) => unknown | Promise<unknown>> = {
  "state.get": ({ f }) => f.state(),

  "agent.message": ({ f, body }) => f.agent.enqueue({ source: body?.source === "page" ? "page" : body?.source === "cli" ? "cli" : "engineer", label: body?.label, text: body?.text, mode: body?.mode }),
  "agent.stop": ({ f }) => f.agent.stop(),
  "agent.queue.drop": ({ f, params }) => f.agent.drop(num(params.id)),
  "agent.transcript": ({ f }) => f.agent.transcript(),
  "agent.session.new": ({ f }) => f.agent.newSession("engineer"),
  "agent.compact": ({ f }) => f.agent.compactNow("engineer"),

  "settings.get": ({ f, query }) => (query.get("path") ? { path: query.get("path"), value: f.settings.get(query.get("path")!) } : f.settings.all()),
  "settings.set": ({ f, body }) => {
    const changes: { path: string; value: unknown }[] = Array.isArray(body?.changes) ? body.changes : [{ path: body?.path, value: body?.value }];
    const results = changes.map((c) => ({ path: c.path, result: f.settings.set(c.path, c.value, "engineer") }));
    return { results, settings: f.settings.all() };
  },
  "settings.reset": ({ f, body }) => ({ value: f.settings.reset(body?.path, "engineer"), settings: f.settings.all() }),
  "tools.list": ({ f }) =>
    f.extensions.tools().map((t) => ({
      ...t,
      rendered: { json: renderParams(t, "json"), typescript: renderParams(t, "typescript"), python: renderParams(t, "python") },
    })),
  "harness.list": ({ f }) => f.extensions.list(),
  "models.list": ({ f }) => ({ stack: f.settings.all().models.stack, image: f.settings.all().models.image, runtime: f.runtime.name, mock: f.runtime.mock }),
  "pulse.fire": ({ f }) => f.pulse.fire(),

  "prompt.system.get": ({ f }) => f.prompt.parts(),
  "prompt.system.put": ({ f, body }) => f.prompt.writeSystem(body?.text, "engineer"),
  "prompt.preview": ({ f }) => {
    const text = f.prompt.assemble();
    return { text, chars: text.length };
  },
  "prompt.snippets.create": ({ f, body }) => f.prompt.createSnippet(body ?? {}, "engineer"),
  "prompt.snippets.update": ({ f, params, body }) => f.prompt.updateSnippet(params.id, body ?? {}, "engineer"),
  "prompt.snippets.delete": ({ f, params }) => f.prompt.deleteSnippet(params.id, "engineer"),

  "pages.list": ({ f }) => ({ tree: f.pages.tree(), focus: f.ui.focused() }),
  "pages.get": ({ f, params }) => {
    const node = found(f.pages.get(params.id), "Page");
    return node.kind === "folder" ? { node } : { node, html: f.pages.html(params.id), rendered: f.pages.rendered(params.id) };
  },
  "pages.create": ({ f, body }) => f.pages.create(body ?? {}),
  "pages.update": ({ f, params, body }) => f.pages.update(params.id, body ?? {}),
  "pages.delete": ({ f, params }) => f.pages.remove(params.id),
  "ui.act": ({ f, body }) => f.ui.act(body ?? {}, "engineer"),

  "components.list": ({ f, query }) => (query.get("name") ? found(f.components.get(query.get("name")!), "Component") : f.components.list()),
  "components.save": ({ f, body }) => f.components.save(body?.name, body?.html, body?.description),
  "components.delete": ({ f, params }) => f.components.remove(params.name),

  "cron.list": ({ f }) => f.cron.list(),
  "cron.create": ({ f, body }) => f.cron.create(body ?? {}, "engineer"),
  "cron.update": ({ f, params, body }) => f.cron.update(num(params.id), body ?? {}, "engineer"),
  "cron.delete": ({ f, params }) => f.cron.remove(num(params.id), "engineer"),
  "cron.run": ({ f, params }) => f.cron.run(num(params.id)),

  "jobs.list": ({ f, query }) => f.jobs.list(query.get("status") ?? undefined),
  "jobs.run": ({ f, body }) => f.jobs.run(body ?? {}, "engineer"),
  "jobs.get": ({ f, params, query }) => f.jobs.read(params.id, Number(query.get("tail") ?? 200)),
  "jobs.stop": ({ f, params }) => f.jobs.stop(params.id),

  "subagents.list": ({ f }) => ({ runs: f.subagents.list().map(({ calls: _c, ...r }) => r), running: f.subagents.runningCount() }),
  "subagents.run": ({ f, body }) => f.subagents.run(body ?? {}, "engineer"),
  "subagents.get": ({ f, params }) => found(f.subagents.get(params.id), "Subagent"),
  "subagents.stop": ({ f, params }) => f.subagents.stop(params.id),

  "preferences.list": ({ f }) => f.preferences.list(),
  "preferences.create": ({ f, body }) => f.preferences.create(body?.text, body?.category),
  "preferences.update": ({ f, params, body }) => f.preferences.update(num(params.id), body ?? {}),
  "preferences.delete": ({ f, params }) => f.preferences.remove(num(params.id)),

  "identity.get": ({ f }) => ({ name: f.identity.read() }),
  "identity.set": ({ f, body }) => ({ name: f.identity.set(body?.name ?? "", "engineer") }),

  "themes.list": ({ f }) => ({ themes: f.themes.list(), active: f.settings.all().theme.active }),
  "themes.create": ({ f, body }) => f.themes.create(body?.name, body?.vars ?? {}, "engineer"),
  "themes.update": ({ f, params, body }) => f.themes.update(params.id, body ?? {}, "engineer"),
  "themes.delete": ({ f, params }) => {
    f.themes.remove(params.id, "engineer");
    return { deleted: params.id };
  },
  "themes.set": ({ f, params }) => f.themes.setActive(params.id, "engineer"),

  "traces.list": ({ f, query }) => f.traces.list({ kind: query.get("kind") ?? undefined, query: query.get("q") ?? undefined, limit: Number(query.get("limit") ?? 100) }),
  "traces.stats": ({ f }) => f.traces.stats(),
  "traces.get": ({ f, params }) => found(f.traces.read(num(params.id)), "Trace"),
  "summaries.list": ({ f, query }) => f.summaries.recent(Number(query.get("limit") ?? 20)),

  "images.list": ({ f }) => f.images.list(),
  "images.create": ({ f, body }) => f.images.create(body?.prompt, body?.name),
  "images.edit": ({ f, params, body }) => f.images.edit(params.id, body?.prompt, body?.name),
  // images.get and events.stream are served as binary / SSE by http.ts

  "classify.ask": ({ f, body }) => f.classifier.ask(body ?? {}),
};
