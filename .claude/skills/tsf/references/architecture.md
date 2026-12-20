# Architecture

## File map

```
<project>/
  .env                         provider keys (OPENROUTER_API_KEY, …)
  .claude/skills/tsf/          this skill
  .tsf/
    package.json               scripts: start, dev, build, tsf, typecheck, test, test:e2e, parity
    settings.json              all settings (models.stack, limits, hotkeys, …)
    SYSTEM_PROMPT.md           the agent's identity, mission, workspace
    .env                       TSF_PORT, TSF_CLIENT_PORT, TSF_TOKEN
    themes/<id>.json           custom themes
    shared/
      types.ts                 types used by server, client and CLI
      defaults.ts              default settings, tabs, hotkeys, nav items, themes, formatters
      routes.ts                THE route table: id, method, path, covering tool
    server/                    tsf-server
      main.ts                  entry point
      config.ts                paths, .env loading, token, port
      factory.ts               the container: constructs every service
      http.ts                  HTTP server: Host check, bearer auth, SSE, static client
      api.ts                   one handler per route id → service call
      hub.ts                   event hub: persisted ids, SSE fan-out, replay
      db.ts                    SQLite schema (node:sqlite)
      extensions.ts            extension loader, tool registry, params rendering
      runtime/
        types.ts               AgentRuntime: the seam to the agent loop
        pi-runtime.ts          implementation on pi (pi-agent-core + pi-ai)
        mock-brain.ts          rule-based model stand-in (no key, tests)
        coding-tools.ts        pi's read/write/edit/bash
      services/
        agent.ts               durable session, inbox, steer/queue/stop, compaction
        settings.ts            read/write by path, validation, ceilings
        prompt.ts              prompt assembly, snippets, custom prompts
        pages.ts               page tree + HTML files
        cron.ts                schedule parser, cron entries, firing
        jobs.ts                shell and agent jobs
        subagents.ts           budgeted one-off agents
        summaries.ts           tool summary lines
        traces.ts              observability rows, daily spend
        themes.ts              themes
        small.ts               UI state, components stash, preferences, identity
        extras.ts              images, classifier, pulse
    harness_engineering/<id>/extension.ts    one folder per extension (11 shipped)
    client/                    tsf-client (React + Vite); built to client/dist
      src/api.ts               api("<route id>"), SSE over fetch, image data URLs
      src/store.ts             app state, event handling
      src/App.tsx              top bar, hotkeys, layout
      src/panels.tsx           List, Focus (sandboxed iframe), Agent
      src/frame.ts             the document pages render in (CSP, theme, bridge)
      src/navbar.tsx           status chip, model picker, counters
      src/settings/            the 17 settings tabs
    cli/tsf.ts                 CLI over the same API
    tests/unit, integration, e2e
    data/                      runtime state (never in git)
      tsf.db                   SQLite: sessions, messages, inbox, events, traces, summaries,
                               cron, jobs, subagents, preferences, components, images, kv
      pages/index.json, pages/<id>.html
      images/<id>.png
      jobs/<id>.log
```

## One API for all

```
 browser UI ─┐
 CLI ────────┼─ HTTP /api (bearer token) ─ api.ts handler ─┐
 pages ──────┘   (postMessage → UI → /api)                 ├─ service method ─ SQLite / files
 factory agent ─ tool (harness extension) ─────────────────┘        │
                                                                    └─ hub.emit(event) ─ SSE ─ every browser
```

A handler passes actor `engineer`; a tool passes actor `agent`. The service applies the same
validation to both and, for the agent, the engineer's ceilings plus a `self_change` trace.

## Life of a message

1. Something calls `agent.enqueue({source, text, mode})`: the UI or CLI (`engineer`/`cli`), a page
   (`page`), cron, pulse or a finished job. The item is written to the `inbox` table.
2. Idle agent: the oldest pending item starts a **run**. Busy agent: a `steer` item is injected
   into the current run after its tool batch; a `queue` item waits.
3. Before **every** model request the runtime asks the factory for the current system prompt,
   tier, thinking level, enabled tools and context. That is why any settings change applies from
   the next request, even mid-run.
4. The runtime streams events: text and thinking deltas (live only), completed messages, tool
   start/end. The agent service persists messages, updates counters, writes traces and emits SSE.
5. Tool calls feed the summary service, which writes one line per batch with a cheap model.
6. When the run ends the next pending inbox item starts.

Non-engineer input reaches the model wrapped as `<event source="cron" name="…">…</event>`.

## Durability

| Thing | Where it lives | After a restart |
|---|---|---|
| Conversation | `messages` | reloaded; dangling tool calls get an "interrupted" result |
| Queued input | `inbox` (status pending) | delivered |
| Cron | `cron` | re-planned; each entry fires at most once for the downtime |
| Jobs | `jobs` + log files | running → `interrupted`; restarted if `restart_on_boot` |
| Subagent runs | `subagents` | running → `failed` ("interrupted") |
| Pulse | `kv` (next time) | countdown continues |
| Settings, prompt, themes | files | unchanged |
| Event stream | `events` (last 5000) | browsers reconnect with `Last-Event-ID` and get what they missed |

A run in flight is not resumed. The transcript keeps everything that completed.

## Compaction

Context use is taken from the last model response (input + output tokens).

- At `context.backgroundAt` (200k) a summary of everything before a cut point is written **in the
  background** on `context.compactionTier`, while the agent keeps working. The newest
  `context.keepRecentTokens` stay verbatim.
- At `context.blockingAt` (502k) the next request **waits** for that summary.
- Both are clamped to the active model's window (blocking ≤ 90% of it).
- The summary replaces the older messages in what the model sees; the full transcript stays in
  the database. "Compact now" does it on demand; "New context" starts a fresh session.

## Security model

- Listens on `127.0.0.1`; requests whose `Host` is not loopback get 403 (blocks DNS rebinding).
- Every `/api` route needs `Authorization: Bearer <TSF_TOKEN>`. The app shell receives the token
  inline; no other origin can read that response.
- Pages run in `<iframe sandbox="allow-scripts">` with a CSP of `default-src 'none'` plus inline
  script/style and `data:` images. They cannot call the API or the network; `postMessage` is
  accepted only from the page frame and only as text for the agent.
- The factory agent has `bash` in the workspace with the server's rights. Run it in a sandbox
  (`cookbooks/sandbox.md`) when the codebase or its inputs are not fully trusted.
- `limits.*` cannot be changed by the agent; agent requests above a limit are lowered to it.

## Swapping the runtime

Everything pi-specific is in `server/runtime/`. A different agent SDK implements `AgentRuntime`
(`startRun` with per-request `configure()`, `steer`, `stop`, `tools`; `complete`; `compact`;
`generateImage`; `estimateTokens`; `textOf`) and is passed to `Factory.create({ runtime })`.
Stored messages are in the runtime's own JSON shape, so start a new session when switching.
