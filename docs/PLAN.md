# Build plan

Each phase ends green (`npm test` in `.tsf/`) before the next starts.

## Phase 1 — Skeleton
Server (`node:http`, router, loopback + Host check, bearer auth), SQLite store, settings service
with defaults, SSE hub with persisted ids and replay, route table, client three-pane shell and
settings modal shell, CLI stub (`status`, `tail`).
- [x] `GET /api/state` → 401 without token, 200 with it; non-loopback Host → 403.
- [x] SSE: reconnect with `Last-Event-ID` replays exactly the missed events.
- [x] `settings.json` is created from defaults and survives restart; PATCH by path works.
- [x] Client builds; shell shows three panes; settings modal opens with 17 tabs.

## Phase 2 — Durable agent + Core Four
`AgentRuntime` adapter, pi runtime, mock brain, sessions + messages, inbox with steer/queue/stop,
compaction with two thresholds, tiers + thinking, prompt assembly, extension loader, tool registry
with toggles and schema rendering (JSON / TypeScript / Python).
- [x] "ping" gets a reply through the mocked runtime; transcript persists across restart.
- [x] A message sent while busy is steered or queued according to `agent.busyMode`; Stop aborts.
- [x] Disabling a tool or changing tier/thinking takes effect on the next model request.
- [x] Compaction: background at threshold 1, blocking at threshold 2 (unit test with small numbers).
- [x] Tools tab shows all tools grouped, three views, three param formats.

## Phase 3 — Pages + parity
Pages service + tools, sandboxed iframe + bridge, `tsf_*` factory-control tools, parity test.
- [x] Nested folders, move, reorder, find/replace edits, folder delete cascades.
- [x] `tsf.send()` / `data-send` in a page reach the agent; the iframe cannot call the API.
- [x] `npm run parity` fails if a route lacks a tool or the client calls an undeclared route.

## Phase 4 — Cron, jobs, pulse, traces, counters
- [x] Cron fires into the inbox with the browser closed; queued when busy; history in traces.
- [x] Shell job: logs, stop, exit code; running jobs are marked interrupted on boot and restarted if flagged.
- [x] Pulse countdown in the status chip; fires only when idle.
- [x] Every turn/tool call/cron/job/pulse has a trace with tokens, cost, duration; navbar counters update live.

## Phase 5 — Level 2
Tool summary, subagents with enforced budgets, classifier, preferences, identity, images, components stash.
- [x] Summary batching every N calls, max lines, prompt cap 4000 + reset, per-line and total cost.
- [x] Subagent aborts on spend breach and on time breach (unit tests); semaphore caps concurrency.
- [x] Preferences appear in the assembled prompt; identity shows in header, placeholder, top bar.

## Phase 6 — Look and controls
Themes (default, midnight, agent-created), animations, nav bars, editable hotkeys.
- [x] Agent creates and sets a theme; navbar items/side/mode change live; hotkeys rebind and persist.
- [x] Single keys are ignored while the message box has focus; `/` focuses, `Esc` leaves.

## Phase 7 — `/tsf` skill and end-to-end
SKILL.md, 22 cookbooks, references, templates, sandbox files, `init.mjs`, mock app, sample plan.
- [x] `init` into a temp directory: files copied, new ports, new token, template unchanged (hash check).
- [x] The initialized factory boots and passes the parity check.
- [x] Configure flow run against the mock app with the sample plan.

## How the checks were verified

- `npm test` in `.tsf/`: 44 unit and integration tests (agent, features, parity, API, init).
- `npm run test:e2e`: 8 browser tests driving the UI and the mocked agent through the lesson demos.
- Configure flow: `init` into a scratch copy of `examples/shades`, the sample plan carried out by
  hand following `cookbooks/configure.md` (new `analytics` extension with two tools, two routes,
  a Data settings tab, mission, "Reports" domain, theme, two cron entries, pulse). That copy
  passed its own 47 tests, started, answered the CLI, and wrote a report when its cron was fired.
- All of the above ran on the mocked model. Nothing was verified against a real provider.

## Definition of done
Unit + integration tests green; Playwright smoke test drives the UI and the (mocked) agent through
the lesson demos; README with setup, `.env` keys, commands, hotkeys; final report.
