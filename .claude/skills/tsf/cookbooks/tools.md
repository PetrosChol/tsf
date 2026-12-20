# tools: adding an agent tool, a UI control, or both

Agentic access parity: everything the engineer can do in the UI, the agent can do with a tool,
through the same server service. So a new capability is always added in this shape:

```
service method  ←  HTTP route + handler  ←  UI control and CLI command
       ↑
   agent tool
```

## A tool

In an extension's `tools(f)` list (`cookbooks/extensions.md`):

```ts
{
  name: "analytics_query",
  description: "What it does, when to use it, what comes back, what it costs. Written for the model.",
  parameters: obj({ metric: { type: "string", enum: ["signups", "exports"] }, days: { type: "number" } }, ["metric"]),
  returns: "{ rows: number; data: object[] }",        // shown in Settings → Tools → Params
  execute: (args, ctx) => f.analytics.query(args.metric, args.days ?? 7),
}
```

- `parameters` is JSON Schema; arguments are validated before `execute` runs.
- Return a string or any JSON value. Keep results small: counts and ids, not whole files.
- Throw an `Error` with a message that tells the model how to fix the call.
- `ctx.signal` aborts on Stop; pass it to anything slow. `ctx.worker` exists inside subagents.

## A route

1. Add it to `.tsf/shared/routes.ts` with the tool that covers it:
   `{ id: "analytics.query", method: "GET", path: "/analytics", tool: "analytics_query" }`
2. Add the handler with the same id in `.tsf/server/api.ts`, calling the same service method.
   Requests through the API act as the engineer.

## A UI control

Client code calls routes only by id: `api("analytics.query", { query: { metric } })`
(`.tsf/client/src/api.ts`). State that the server owns arrives by event; emit one from the service
(`f.hub.emit("analytics", {...})`) and the store bumps a version that tabs can refetch on.

## A setting

Add the default in `.tsf/shared/defaults.ts` and the type in `shared/types.ts`, validate it in
`services/settings.ts` (`validate`), and it is immediately reachable from the UI (`settings.set`),
the CLI and the agent (`tsf_settings`). Mention the path in the `tsf_settings` description so the
agent knows it exists.

## Then

`npm run parity` (see `cookbooks/parity.md`), `npm test`, `npm run build`, restart.
A route with no tool fails the parity test. That is the point.
