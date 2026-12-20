You are building **my own version of a "Tiny Software Factory" (TSF)**, an idea shown by IndyDevDan
in two video lessons. I don't have his code. Everything known about it is in this folder:

- `SPEC_FROM_SOURCES.md` — a structured summary of everything observed. **Start here.**
- `screenshots/` — 20 frames from the videos. File names say which lesson and screen they show.
  Look at every one of them; they contain details the summary may have missed.
- `sources/lesson1_transcript.txt`, `sources/lesson2_transcript.txt` — auto-generated transcripts
  (expect transcription errors: "parody" = parity, "Chinese" = tiny, "aents" = agents).
- `sources/architecture_writeup.txt` — a secondary write-up of Lesson 2. Lower trust than the
  transcripts and screenshots.

## Ground rules

1. **Original implementation.** Rebuild the behavior and design from what is observed. Write your own
   code, prompts and copy. Don't reproduce text seen in screenshots word for word (for example, the
   tool-summary prompt); write your own version that follows the same rules.
2. **Observed beats inferred.** Where the sources show something, match it closely: names, tool
   names, settings, defaults, hotkeys, layout. Where they don't, choose the best design yourself and
   record it in `docs/DECISIONS.md` with a one-line reason.
3. **One API for all.** The UI, a CLI and the agent's tools call the same server services. Every UI
   control ships with a matching agent tool in the same change. That's agentic access parity, the
   core principle; treat a UI control without an agent tool as a bug.
4. **Verify, don't recall.** Before relying on any library, check its current version and API (npm,
   docs, source). That matters most for the agent runtime (see below). Don't guess package names or
   model IDs.
5. Ask me only about things that block you or are expensive to reverse. Otherwise decide, record the
   decision, and keep going.

## Step 0 — Understand, then plan (no app code yet)

1. Read `SPEC_FROM_SOURCES.md`, both transcripts, and look at every screenshot.
2. Write `docs/SPEC.md`: the full product spec in your own words — features, screens, settings with
   defaults, the complete agent tool list with parameters, data model, API routes and stream events,
   files on disk, the `/tsf` skill. Mark each item **Observed** or **Decided**.
3. Write `docs/DECISIONS.md` (stack, runtime, storage, security, every gap you filled).
4. Write `docs/PLAN.md`: the phases below, refined, each with acceptance checks.
5. Show me a short summary of the plan and the decisions worth questioning, then continue unless
   I object.

## Architecture (recommended — confirm or improve in DECISIONS.md)

- **Language:** TypeScript end to end, Node 22+.
- **Two layers:**
  - *In-loop agent* = Claude Code, using a project skill at `.claude/skills/tsf/`.
  - *Factory agent* = a durable agent running **inside the factory server**, not in the browser.
- **Factory agent runtime:** the original is built on the open-source **pi coding agent** (its default
  tools read/write/edit/bash and its extension system match the screenshots). Evaluate pi's current
  SDK first. If it supports embedding, custom tools/extensions, multiple providers and
  compaction, use it. Otherwise use the Claude Agent SDK. Either way, **put the runtime behind
  a small adapter interface** (`AgentRuntime`: run turn, stream events, steer, stop, compact, list
  and toggle tools) so it can be swapped.
- **Server (`tsf-server`):** an HTTP API plus a **Server-Sent Events** stream for live updates, with
  event ids so a reconnecting browser can replay what it missed. Bind to `127.0.0.1` only; require a
  **bearer token** (generated at init, stored in `.tsf/.env` or similar) for the API and CLI.
- **Client (`tsf-client`):** React + Vite (or your justified choice). Three panes: List (left),
  Focus (center), Agent (right). Settings modal with a left nav.
- **CLI (`tsf`):** thin wrapper over the same API (status, send message, pages, cron, jobs,
  subagents, settings).
- **Harness extensions:** one folder per extension in `.tsf/harness_engineering/<name>/`, each
  contributing tools, prompt fragments and (optionally) settings. Target the 11 extensions:
  factory (locked on), coding-tools, pages, images, tsf (factory control), agent identity, user
  preferences, subagents, jobs, classifier, tool summary. Adjust if your design differs, and
  record why.
- **Storage:** `.tsf/settings.json` for settings (with `models.stack` mapping tiers to models).
  SQLite (or JSONL, if you justify it) for sessions, traces, cron, jobs, subagent runs, preferences
  and summaries. Pages as HTML files plus a tree index. Everything must survive a server restart.
- **Models:** six tiers — SOTA S+, SOTA S, Workhorse A, Workhorse B, Lightweight C, Lightweight D —
  each mapped in `models.stack` to a real model with context size and per-million-token prices.
  Use a provider setup that lets tiers point at different vendors (OpenRouter is the simplest).
  Pick current models after checking what exists today; API keys come from `.env`.
- **Page rendering:** render agent-written HTML in a **sandboxed iframe**. Provide the page-side
  bridge (`tsf.send("...")` and `data-send="..."` buttons) via `postMessage`, so pages can message
  the agent without full access to the app.

## Feature scope

Build **Level 1 (F1–F11)** and **all observed Level 2 features**. Use `SPEC_FROM_SOURCES.md` for
exact names, defaults, layouts and hotkeys. Key requirements:

- **Durable agent:** one long-lived session per factory; messages queue or steer (hotkey `B` toggles
  which); Stop works; the run keeps going when the browser closes; "New session" starts a fresh context.
- **Core Four:**
  - **Context:** 1M window bar with draggable markers — background compaction at 200k, blocking at 502k.
    Compact now / New context.
  - **Model:** tier and thinking level (off/low/high/max), full-names toggle.
  - **Prompt:** `SYSTEM_PROMPT.md` + extension prompts + snippets + appendable custom prompts.
  - **Tools:** grouped by extension, per-tool toggles, search, three views, params shown as Minimal
    JSON / TypeScript / Python.
  - All changes apply from the next request.
- **Self-modification with limits:** the agent can change its own settings through tools, but code
  enforces ceilings: it can't disable the locked factory extension, can't raise spend caps above
  a hard max set only by the engineer, and must log every self-change to traces.
- **Pages:** tools exactly as observed (`pages_read/create/update/delete`, `components_stash`,
  `tsf_ui` focus/unfocus), nested folders, position/reorder, find/replace edits.
- **Cron prompts:** name + schedule + prompt; each firing is delivered as an event into the agent
  session (queued if the agent is busy); history kept in traces.
- **Durable jobs** (inferred): long-running background tasks — shell commands or agent tasks — with
  status, logs, start/stop, surviving restarts. Tools `jobs_list/run/read/stop`. Design it and document it.
- **Pulse** (inferred from "Idle · Pulse in 29m" and "crown pulse"): an optional periodic wake-up
  where the agent reviews its mission, jobs and pending items. Configurable interval; countdown in
  the status chip; an animation when it fires.
- **Subagents:** defaults (Tier A, thinking medium, $0.25, 10 min, max 4 concurrent); per-call
  overrides for tier, thinking, system prompt ("specialization"), task, tools and budget.
  **Spend and time limits are enforced in code** (cost from token usage × tier price; abort on
  breach); concurrency via a semaphore. Subagents get `check_spend` and `check_time`. The run list
  and detail views match screenshots 15–17.
- **Tool summary:** batches every N calls (1/2/3/5/10), max lines 1–5, own tier and thinking
  (defaults: every call, 2 lines, tier C, thinking low). Editable prompt capped at 4000 characters
  with reset to default. Click a summary line to expand the raw calls. Recent lines show
  per-summary and total cost.
- **Classifier:** `ask_classifier_model` — cheap, fast labeling/yes-no checks on the lowest tiers.
- **User preferences:** CRUD tools + settings page; preferences are injected into the prompt.
- **Agent identity:** `agent_identity` read/set (1–3 words, ≤40 chars). The name appears in the
  agent header, the message-box placeholder and the top bar.
- **Images:** `image_create`, `image_edit` through a configurable image model.
- **Observability / Traces:** record every turn, tool call (inputs, outputs, duration), subagent run,
  cron firing, job event and summary, with tokens and cost. Traces page with filters. Navbar
  counters (tool calls, in/out/total tokens).
- **Customizable look and controls:** themes (CSS variables; built-ins include a default and a
  "midnight"; the agent can create and set themes), animations (working indicator, pulse),
  configurable nav bars (items, side, small/full mode), fully editable hotkeys (single keys only
  when the message box isn't focused; `/` to focus, `Esc` to leave).

## The `/tsf` Claude Code skill

`.claude/skills/tsf/SKILL.md` routes to `cookbooks/` through a table and lists ~10 hard rules
(write your own, e.g. "never modify the template", "every UI control gets an agent tool in the same
change", "bind to localhost").

- **Cookbooks** (one file each): `init`, `configure`, `install`, `operate`, `mission`, `cron`,
  `jobs`, `subagents`, `pages`, `models`, `observability`, `deploy`, `troubleshoot`, `prime`
  (read-only whole-system tour), `terminology`, plus any you need (~22 total).
- **`references/`:** `architecture.md` (file map, data flow, durability), `settings.md` (schema),
  `api.md` (routes, SSE events).
- **`templates/`:** example plans.
- **`agent-sandboxes/`:** how to run a factory inside a container or sandbox (design this: e.g. a
  Dockerfile + compose file with a mounted workspace).

Workflow behavior:
- **`/tsf init <path>`** copies `.claude/skills/tsf/` and `.tsf/` into the target, picks free
  ports, generates the token, writes `.env` placeholders, and **never modifies the template**.
- **`/tsf configure <absolute-plan-path>`** reads the plan and the target codebase, then specializes
  the factory: mission and system prompt, the list's domain (replace "pages" if the plan says so),
  new harness extensions and tools, cron jobs, theme. It verifies the factory still starts and the
  parity check passes.

## Build phases (each ends green before the next)

1. **Skeleton:** server, client three-pane shell, settings modal shell, token auth, SSE with replay,
   settings.json, CLI stub.
2. **Durable agent + Core Four:** runtime adapter, sessions, streaming, steer/queue/stop,
   compaction, model tiers, prompt assembly, tool registry with toggles and the three views.
3. **Pages + agentic access parity:** pages extension, iframe sandbox + `tsf.send`, factory-control
   tools, an automated **parity test** that fails if any UI action lacks an agent tool.
4. **Cron, jobs, pulse, traces/observability, navbar counters.**
5. **Level 2:** tool summary, subagents with enforced budgets, classifier, preferences, identity,
   images, components_stash.
6. **Look and controls:** themes, animations, nav bars, editable hotkeys.
7. **`/tsf` skill:** init and configure, plus a tiny mock app and a sample ~150-line plan in
   `prompts/` that turns the empty factory into a "product analytics" factory for it. Run the whole
   flow end to end.

## Definition of done

- Unit tests for services; integration tests for the API; an end-to-end smoke test that drives the UI
  and the agent (Playwright or similar). Real model calls only where a key exists; otherwise use
  a mocked runtime.
- The demos from the lessons work: ping; create Python/TypeScript/Rust basics pages in nested
  folders; "disable all coding tools, set thinking to max"; create and set a theme; add navbar items;
  add a cron that appends a concept page every few minutes and keeps running after the browser
  closes; start three lightweight subagents ($0.15, 1 min) and build a summary page from their answers.
- `README.md` with setup, `.env` keys, commands and the hotkey table. `docs/` complete.
- A final report to me: what was built, what was decided where the sources were silent, known
  gaps, and suggested next steps.
