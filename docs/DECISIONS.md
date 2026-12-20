# Decisions

Where the sources were silent or a recommendation needed confirming. One line of reason each.
Versions were checked on npm / in installed packages on 2026-11-16.

## Stack

| # | Decision | Reason |
|---|---|---|
| 1 | TypeScript end to end on Node ≥ 22.19 (dev machine: 24.16) | Recommended; pi 1.5.2 requires ≥ 22.19. |
| 2 | Server runs `.ts` directly with Node's built-in type stripping, no build step | Liquid software: the agent edits a file and restarts; nothing to compile. Only erasable TS syntax is used. |
| 3 | HTTP server on plain `node:http` with a small router | The API is small; SSE needs manual control anyway; no framework to keep current. |
| 4 | Client: React + Vite, built to `client/dist` and served by the server | Recommended; one port in normal use. |
| 5 | No client state/markdown libraries; small store + own safe markdown renderer | Fewer dependencies for an app the agent rewrites; renderer emits React nodes, never raw HTML. |
| 6 | Storage: SQLite through built-in `node:sqlite`; pages as HTML files + `index.json` | No native build on Windows; everything survives restart; pages stay diffable files. |
| 7 | Tests: `node:test` for unit and integration, Playwright (system Edge/Chrome channel) for the UI smoke test | No test-runner dependency; no browser download. |
| 8 | Own cron parser (5 fields + `every Nm/Nh`) | ~80 lines, tested; avoids a dependency for one feature. |

## Agent runtime

| # | Decision | Reason |
|---|---|---|
| 9 | Runtime = **pi** (`@earendil-works/pi-agent-core` + `pi-ai` 1.5.2; the old `@mariozechner/*` scope is deprecated) | Evaluated first as asked: supports embedding, custom tools, many providers, steering/follow-up queues, abort, per-request hooks. Matches the original ("pi-durable"). |
| 10 | Use the low-level `Agent` class, not `createAgentSession` from pi-coding-agent | The factory owns sessions, storage, extensions and the two-threshold compaction; `AgentSession` brings its own versions of all four. |
| 11 | Coding tools come from pi-coding-agent's `createReadTool/Write/Edit/Bash` | The screenshots show pi's own tools; no reason to re-implement them. |
| 12 | Compaction is implemented by the factory (summary call + kept tail), not pi's | The observed behaviour (background at 200k, blocking at 502k) is specific; pi's is single-threshold. |
| 13 | Everything behind `AgentRuntime` (`server/runtime/types.ts`): run turn, stream events, steer, stop, compact, list/toggle tools | Requested; lets the Claude Agent SDK or a mock be swapped in. |
| 14 | Mocked runtime = same pi loop with pi-ai's faux provider driven by a rule-based "mock brain" | Tests exercise the real tool loop, queue and persistence without a key. Used automatically when no provider key exists. |
| 15 | Models through OpenRouter by default; any pi-ai provider id allowed per tier | Simplest way to mix vendors; keys from `.env`. |
| 16 | Tier models: Opus 5.5, Sonnet 5.5, MiniMax M3.1 Flash, DeepSeek V4 Flash, Qwen3.5 35B, Mistral Nemo | Picked from pi's current OpenRouter catalog to match the observed context sizes and prices; S+/S/A match exactly. |
| 17 | Cost is always computed as tokens × `models.stack` prices | Asked for subagents; using one formula everywhere keeps budgets and traces consistent. |
| 18 | Thinking levels stored as off/low/medium/high/max; `max` falls back to the highest level the model supports | UI shows off/low/high/max for the agent and off/low/medium/high elsewhere, as observed. |

## Durability and queueing

| # | Decision | Reason |
|---|---|---|
| 19 | All inputs (engineer, page, cron, pulse, job, subagent) go through one persisted inbox | One path to make durable and to trace. |
| 20 | `queue` items are held by the factory and started after the run; `steer` items use pi's steering queue | Queued work survives a restart; steering is inherently in-flight. |
| 21 | A run interrupted by a restart is not resumed; the transcript keeps what finished and the agent is told on its next turn | Replaying half-finished tool calls is riskier than a note. |
| 22 | SSE log persisted in SQLite (trimmed to 5000); text deltas are live-only, the `hello` event carries the current partial | Reconnect replay stays exact without storing every token. |
| 23 | SSE read with `fetch` streaming, not `EventSource` | Needs the `Authorization` header; still sends `Last-Event-ID`. |
| 24 | Default busy mode is **steer** | Screenshot 18 shows "Steer the current run" as the busy placeholder. |

## Security

| # | Decision | Reason |
|---|---|---|
| 25 | Bind `127.0.0.1` only; reject requests whose `Host` is not loopback | Asked; the Host check blocks DNS rebinding. |
| 26 | Bearer token generated at init in `.tsf/.env`; injected into the served `index.html` | Other sites cannot read that HTML (no CORS), so the token stays local while the UI needs no login step. |
| 27 | Pages render in `<iframe sandbox="allow-scripts">` (no same-origin) with a CSP that blocks network access | Agent-written HTML can run scripts but cannot reach the API, the token or the internet. |
| 28 | Page → agent bridge via `postMessage`, accepted only from the page iframe's window; messages are labelled `page` | Pages can talk to the agent without any app access. |
| 29 | Images referenced as `tsf-image://<id>` and inlined as data URLs by the client at render time | Keeps "page data baked into the HTML" without giving the sandbox API access. |
| 30 | `limits.*` settings are engineer-only; agent writes are clamped to them; `factory` extension cannot be disabled; every agent change is traced as `self_change` | Requested ceilings, enforced in the settings service that both UI and tools use. |
| 31 | Daily spend cap (`limits.maxDailySpendUsd`, default $25): cron, pulse and subagents stop starting new work when exceeded | A proactive agent needs a ceiling that does not depend on someone watching. |

## Product gaps filled

| # | Decision | Reason |
|---|---|---|
| 32 | 17th settings tab = **Pulse** (key `W`) | The count says 17, 16 are visible, pulse needs a home. |
| 33 | Pulse: off by default, 30 min, fires only when idle, skipped when inbox is non-empty | Matches "Idle · Pulse in 29m"; avoids waking a busy agent. |
| 34 | Jobs: `shell` and `agent` kinds; interrupted on restart, optionally restarted; optional notify | "Durable jobs" with list/run/read/stop was all that was shown. |
| 35 | `components_stash`: named reusable HTML fragments, included with `{{component:name}}` | Name suggests a stash of page components; inclusion keeps pages short. |
| 36 | Subagent results: `subagent_run` returns at once; `subagent_read {wait:true}` blocks until done | Matches the observed parallel start then collect. |
| 37 | Cron schedules under 5 minutes need `confirm:true` | Reproduces the observed push-back on "every minute". |
| 38 | `ask_classifier_model` uses chat tiers C/D, not pi's dedicated classifier models | The prompt asks for "lowest tiers"; keeps one pricing model. |
| 39 | Send / Stop have no agent tool (parity exemption "conversation channel") | They are the engineer talking to the agent, not a control the agent could use on itself. |
| 40 | Parity is enforced by a route table (`shared/routes.ts`): each route names its tool; test fails on a missing tool or a client call to an undeclared route | Makes "UI control without a tool is a bug" a failing test. |
| 41 | Provider keys in root `.env`; token and ports in `.tsf/.env` | Root `.env` is in the observed tree; the factory's own secrets travel with `.tsf/`. |
| 42 | Init is a script (`scripts/init.mjs`) the skill calls | Copying, port picking and token generation should be deterministic, not improvised. |
| 43 | Mock app is my own "Shades" (colour-palette generator with an event log), not a copy of "Hues" | Original implementation rule. |
| 44 | The untracked `pyproject.toml` / `.python-version` in the repo are left untouched | Not mine to remove; unrelated to the TypeScript build. |

## Decided during the build

| # | Decision | Reason |
|---|---|---|
| 45 | Before every model request the runtime rebuilds the transcript head (system prompt + declared tools) and reloads the conversation from the database | pi diffs tools only at the start of a turn; rebuilding the head is what makes prompt, tool, tier and thinking changes apply mid-run. |
| 46 | Hotkey action ids use dashes (`settings-open`, `panel-list`) | Settings are addressed by dotted path, so an id with a dot could not be set. |
| 47 | The page iframe is remounted for every new document | Chromium did not reload a sandboxed frame when only `srcdoc` changed after an empty first render (found by the smoke test). |
| 48 | Tool summary "lines" is a display clamp (1–5 visible lines), the model is still asked for one line | Matches "set visible lines to two" in lesson 2. |
| 49 | Disabling a harness extension switches off all its tools; `tools.disabled` handles single tools | "Disable all coding tools" in lesson 1 showed the whole extension off in Harness. |
| 50 | Values in `.tsf/.env` win over same-named shell variables | A token or port leaking in from another factory's shell must not redirect this one. |
| 51 | `TSF_BIND` is honoured only with `TSF_SANDBOX=1` | A container must listen on its own interface; a normal install must not be openable by one stray variable. |
| 52 | A cron firing is skipped while the previous firing of the same cron is still queued | Keeps a slow agent from being buried by its own schedule. |
| 53 | The reverse parity direction is tested too: every non-coding tool must have a route | Otherwise the agent could gain powers the engineer cannot see or use. |
| 54 | Cost display: 2–4 decimals from one cent up, 4 below, 6 below a hundredth of a cent | Matches the observed "$0.15", "$0.0016", "$0.000060". |
| 55 | The mock model is rule-based on the transcript and understands the lesson prompts plus a `tool:<name> {json}` script form | Lets tests and the smoke test drive the real tool loop without a key. |
| 56 | `init --force` keeps settings, system prompt, custom themes, data and `.env`, and overwrites shipped code | The upgrade path needs to refresh code without losing a factory's state. |
| 57 | Init leaves out `client/dist`; install builds it | A build belongs to the machine that runs it. |

## Known gaps

- Never run against a real model provider (no key was available): real streaming, provider
  thinking levels, image generation and OpenRouter-reported costs are untested.
- The sandbox image was not built; only `docker compose config` was run against the compose file.
- Cost counts cached input tokens at the full input price, so it can overstate real spend.
- A run interrupted by a restart is not resumed (decision 21).
- Shell jobs do not survive a server restart as processes; they are marked interrupted and can restart.
- The mock model's replies to free-form questions are canned.
- Hidden lesson features (F12–F15, unnamed Level 2 items) and Lesson 3 agent teams are not built.
