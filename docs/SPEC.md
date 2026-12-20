# Tiny Software Factory — Product Spec

My own implementation of the "Tiny Software Factory" idea. Each item is marked
**[O]** observed in the sources/screenshots or **[D]** decided by me (reason in `DECISIONS.md`).

## 1. What it is

- **[O]** A small web app built to solve one problem, where a durable, proactive agent works around
  the clock and the engineer stays *near* the loop (reviews, decides) rather than *in* it.
- **[O]** *Empty factory* = generic template with no purpose. *Running factory* = the template
  mounted next to a codebase and specialized. Lifecycle: **Init → Configure → Specialize**.
- **[O]** Two agent layers: the *in-loop agent* (Claude Code with the `/tsf` skill) installs and
  reshapes the factory; the *factory agent* lives inside the factory server and keeps working when
  the browser is closed.
- **[O]** Core principle, **agentic access parity / "one API for all"**: UI, CLI and agent tools call
  the same server services; every UI control has an agent tool.

## 2. Repository layout

```
<repo>/
  .claude/skills/tsf/        [O] SKILL.md, cookbooks/, references/, templates/, agent-sandboxes/
    scripts/                 [D] init.mjs (deterministic copy + ports + token)
  .tsf/                      [O] the factory app
    server/                  [D] tsf-server (HTTP API, SSE, services, runtime adapter)
    client/                  [D] tsf-client (React + Vite)
    cli/                     [D] tsf CLI
    shared/                  [D] types, defaults, hotkeys, route table shared by all three
    harness_engineering/     [O] one folder per extension
    settings.json            [O] settings incl. models.stack
    SYSTEM_PROMPT.md         [O] factory identity, mission, workspace
    themes/                  [D] one JSON file per theme
    data/                    [D] tsf.db (SQLite), pages/, images/, jobs/ logs  (git-ignored)
    .env                     [D] TSF_TOKEN, TSF_PORT, TSF_CLIENT_PORT        (git-ignored)
  prompts/                   [O] plans (the ~150-line configure plan)
  examples/shades/           [D] tiny mock app used by the configure demo
  docs/                      SPEC, DECISIONS, PLAN
  .env                       [O] provider API keys (git-ignored)
  README.md
```

## 3. Screens

### 3.1 Shell [O]
- Served on `127.0.0.1:<port>` (default 4900).
- **Top bar:** logo + "Tiny Software Factory" (+ agent name when set), global navbar items
  (configurable), on the right: toggles for list / page / agent panels and the settings gear.
- **Left — List:** header "Pages", actions "Unselect" and "New folder". Rows: icon, title, tag,
  relative time, one-line description. Nested folders, collapsible. **[D]** row menu: rename,
  move, delete; drag is not needed (position via menu up/down).
- **Center — Focus:** title + "made <relative time>", then the page HTML in a sandboxed iframe.
  A focused folder shows its children as cards **[D]**.
- **Right — Agent:** header = agent name (or "Agent") + "New session". Transcript: user bubbles,
  assistant markdown, collapsible "Thinking" blocks, tool-summary lines (icon, summary, tool name,
  duration, chevron → raw calls), live running-tool row (`subagent_run  Server summarizer`).
  Input placeholder "Message <name|the agent>"; while busy "Steer the current run" or
  "Queue for after this run" **[D wording]**. Footer: Settings, Stop, Send. A "Latest" jump button
  appears when scrolled up. Optional agent navbar under the header.
- **Status chip:** "Idle", "Answering you", "Working (cron: <name>)", "Compacting",
  "Idle · Pulse in 29m".

### 3.2 Settings modal [O]
Left nav with sections and single-key hotkeys; 17 tabs:

| Section | Tab | Key | Source |
|---|---|---|---|
| Essentials | Agent settings | S | O |
| Core Four | Context | C | O |
| Core Four | Model | M | O |
| Core Four | Prompt | P | O |
| Core Four | Tools | T | O |
| Advanced | Cron | R | O |
| Advanced | Jobs | J | O |
| Advanced | Subagents | G | O |
| Advanced | Preferences | L | O |
| Advanced | Tool Summary | U | O |
| Advanced | Pulse | W | D (the unknown 17th tab) |
| Advanced | Traces | O | O |
| Advanced | Harness | E | O |
| Advanced | Theme | H | O |
| Advanced | Animations | A | O |
| Advanced | Nav Bars | N | O |
| Advanced | Hotkeys | ? | O |

- **Agent settings [O]:** context bar + "Compaction" link, model tier list, thinking, full-names toggle.
  "Changes apply from its next request."
- **Context [O]:** bar over the model window with two draggable markers (arrow keys when focused):
  accent **200k** = background summary starts; white **502k** = next request waits for it. Usage
  "22.3k / 1M 2%". Compaction toggle, **Compact now**, **New context**.
- **Model [O]:** six tiers with context and $/1M in/out; selected row highlighted; thinking
  off/low/high/max; "Full Model Names" toggle; note that tiers map to `models.stack`.
  **[D]** image model field.
- **Prompt [O]:** system prompt (SYSTEM_PROMPT.md, editable), extension prompts (read-only, from
  enabled extensions), snippets (toggle), custom prompts (append/edit/delete). **[D]** "Preview
  assembled prompt" with character count.
- **Tools [O]:** grouped by extension, search box, views Title Only / Description / Params, params
  format Minimal JSON / TypeScript / Python, one toggle per tool.
- **Cron [O]:** rows of name + schedule + prompt; add/edit/delete, enable toggle, "Run now" **[D]**,
  last/next run **[D]**.
- **Jobs [D]:** list with status, kind, started, duration; detail with log tail; Run / Stop.
- **Subagents [O]:** description with "N running", "Start a subagent" button, Defaults card
  (Tier, Thinking, Budget `$ 0.25`, `10 minutes`, `up to 4 at once`), empty state hint, run list
  (name, tier badge, "Agent", spend bar, cost, relative time), detail (name, id `sa-3`, status,
  "$X of $Y spent (n%), Ns of Ns used (n%). Extensions …, tools …", Specialization, Task, Answer,
  tool calls).
- **Preferences [D]:** list of preferences with category, enable toggle, add/edit/delete.
- **Tool Summary [O]:** on/off; Every 1/2/3/5/10 calls; Lines 1–5; Tier S+…D; Thinking
  off/low/medium/high; prompt editor with "n of 4000" counter, "Default prompt" reset, Save;
  Recent lines with per-line cost and "All summaries $…".
- **Pulse [D]:** on/off, interval minutes, pulse prompt, next pulse time, "Pulse now".
- **Traces [O/D]:** filter by kind and text, rows with time, kind, title, duration, tokens, cost;
  click for full JSON; totals header.
- **Harness [O]:** one card per extension: name, folder id, description, tool chips, toggle;
  `factory` shows a lock.
- **Theme [O]:** built-in "Default TSF" and "Midnight", custom themes, click to set; **[D]** variable editor.
- **Animations [O]:** working indicator on/off, crown pulse on/off; **[D]** reduced-motion respect.
- **Nav Bars [O]:** global navbar and agent navbar: items, side (left/right), mode (small/full).
  Items: agent status, model picker, tool calls, input tokens, output tokens, total tokens,
  context bar; **[D]** also cost and pulse countdown.
- **Hotkeys [O]:** grouped list with "Edit" per row; keys without modifier work only when the
  message box is unfocused.

### 3.3 Hotkeys (defaults)
| Group | Action | Key | |
|---|---|---|---|
| Panels | Open or close the list | `[` | O |
| Panels | Open or close the page | `\` | O |
| Panels | Unfocus: close the open page | `` ` `` | O |
| Panels | Open or close the agent | `]` | O |
| Panels | Open page 1–9 in the list | `1`–`9` | O |
| Agent | Message the agent | `/` | O |
| Agent | Stop the agent | `Mod+.` | O |
| Agent | When busy: queue or steer | `B` | O |
| Agent | Earlier and later prompts (in the message box) | `↑` `↓` | O |
| Agent | Leave the message box | `Esc` | O |
| Settings | Settings | `,` | O |
| Settings | one per tab | letters in the table above | O/D |

## 4. Settings (`.tsf/settings.json`) with defaults

| Path | Default | |
|---|---|---|
| `agent.tier` | `"A"` | O |
| `agent.thinking` | `"high"` (off/low/medium/high/max; UI shows off/low/high/max) | O |
| `agent.busyMode` | `"steer"` (steer/queue) | O (toggle), D (default) |
| `agent.name` | `""` | O |
| `models.fullNames` | `false` | O |
| `models.stack` | six tiers, see §5 | O |
| `models.image` | `openrouter` / `openai/gpt-image-2.5-sunburst` | O |
| `context.backgroundAt` | `200000` | O |
| `context.blockingAt` | `502000` | O |
| `context.compaction` | `true` | O |
| `context.compactionTier` | `"B"` | D |
| `context.keepRecentTokens` | `20000` | D |
| `prompt.snippets[]` | `{id,name,text,enabled}` — a few built-ins | O |
| `prompt.custom[]` | `{id,text}` — empty | O |
| `tools.disabled[]` | `[]` | O |
| `tools.view` / `tools.paramsFormat` | `"description"` / `"json"` | O |
| `harness.<ext>.enabled` | `true` for all 11; `factory` locked | O |
| `toolSummary` | `{enabled:true, every:1, lines:2, tier:"C", thinking:"low", prompt:<default>}` | O |
| `subagents.defaults` | `{tier:"A", thinking:"medium", budgetUsd:0.25, minutes:10, maxConcurrent:4}` | O |
| `classifier.tier` | `"D"` | D |
| `pulse` | `{enabled:false, minutes:30, prompt:<default>}` | D |
| `theme.active` | `"default"` | O |
| `animations` | `{working:true, crownPulse:false}` | O |
| `navbars.global` | `{side:"left", mode:"small", items:["status"]}` | O/D |
| `navbars.agent` | `{mode:"small", items:[]}` | O/D |
| `hotkeys` | map action → combo (table above) | O |
| `ui.panels` | `{list:true, page:true, agent:true}` | D |
| `list.domain` | `{singular:"page", plural:"Pages"}` (configure may rename) | O ("designed to be replaced") |
| `limits` *(engineer-only)* | `{maxSubagentBudgetUsd:2, maxSubagentMinutes:30, maxConcurrentSubagents:8, maxJobBudgetUsd:5, minCronMinutes:1, maxDailySpendUsd:25}` | D |

Rules: all changes apply from the agent's next model request **[O]**. The agent may change anything
except `limits.*`, cannot disable `harness.factory`, and its values are clamped to `limits` **[D]**.
Every agent-made change is written to traces as `self_change` **[D]**.

## 5. Model tiers [O prices observed; D concrete models, checked against pi's Nov-2026 catalog]

| Tier | Label | Model (OpenRouter id) | Context | $/1M in | $/1M out |
|---|---|---|---|---|---|
| S+ | SOTA S+ | `anthropic/claude-opus-5.5` | 1M | 4 | 20 |
| S | SOTA S | `anthropic/claude-sonnet-5.5` | 1M | 2 | 10 |
| A | Workhorse A | `minimax/minimax-m3.1-flash` | 1M | 0.15 | 0.60 |
| B | Workhorse B | `deepseek/deepseek-v4-flash` | 1M | 0.091 | 0.182 |
| C | Lightweight C | `qwen/qwen3.5-35b-a3b` | 262k | 0.14 | 1 |
| D | Lightweight D | `mistralai/mistral-nemo` | 131k | 0.029 | 0.03 |

Each stack entry: `{provider, model, label, context, inPrice, outPrice}`. Any pi-ai provider id is
allowed, so tiers can point at different vendors. Keys come from `.env`
(`OPENROUTER_API_KEY`, optionally `ANTHROPIC_API_KEY`, …). No key → the mocked runtime is used.

## 6. Harness extensions (`.tsf/harness_engineering/<name>/`) [O: 11]

Each folder has `extension.ts` exporting `{ id, name, description, locked?, tools[], prompt?(ctx),
defaults? }` and optionally `PROMPT.md`.

| Folder | Name | Tools |
|---|---|---|
| `factory` (locked) | Factory | — (identity, mission, workspace from SYSTEM_PROMPT.md + snippets) |
| `coding-tools` | Coding tools | `read`, `write`, `edit`, `bash` (pi's own tools) |
| `pages` | Pages | `pages_read`, `pages_create`, `pages_update`, `pages_delete`, `components_stash` |
| `images` | Images | `image_create`, `image_edit` |
| `tsf` | Factory control | `tsf_cron`, `tsf_settings`, `tsf_snippets`, `tsf_themes`, `tsf_context`, `tsf_ui`, `tsf_traces` |
| `agent-identity` | Agent identity | `agent_identity` |
| `user-preferences` | User preferences | `create_user_preference`, `read_user_preferences`, `update_user_preference`, `delete_user_preference` |
| `subagents` | Specialized subagents | `subagent_run`, `subagent_read`, `subagent_stop` (+ `check_spend`, `check_time` inside subagents) |
| `jobs` | Durable jobs | `jobs_list`, `jobs_run`, `jobs_read`, `jobs_stop` |
| `classifier` | Classifier model | `ask_classifier_model` |
| `tool-summary` | Tool summary | — (observes tool calls, writes summary lines) |

## 7. Agent tools (31 + 2 subagent-only)

`?` = optional. Tool names are **[O]**; parameters are **[O]** where the screenshots show them
(agent_identity, pages_*, pi tools) and **[D]** elsewhere.

| Tool | Parameters |
|---|---|
| `agent_identity` | `action: read\|set`, `name?` (1–3 words, ≤40 chars, empty clears) |
| `read` | `path`, `offset?`, `limit?` (2000 lines / 50KB cap) |
| `write` | `path`, `content` |
| `edit` | `path`, `edits[]: {oldText, newText}` |
| `bash` | `command`, `timeout?` |
| `pages_read` | `id?` — none: whole tree with ids; id: that page's HTML |
| `pages_create` | `title`, `html?`, `kind?: page\|folder`, `folder?`, `tag?`, `description?`, `position?`, `focus?` (default true for pages) |
| `pages_update` | `id`, `title?`, `html?`, `edits?[]: {find, replace}`, `folder?` (`""` = top), `position?`, `tag?`, `description?`, `focus?` |
| `pages_delete` | `id` (a folder deletes its contents) |
| `components_stash` | `action: list\|read\|save\|delete`, `name?`, `html?`, `description?` — reusable HTML fragments, included in pages with `{{component:name}}` |
| `image_create` | `prompt`, `name?` → `tsf-image://<id>` usable in page HTML |
| `image_edit` | `image` (id), `prompt`, `name?` |
| `create_user_preference` | `text`, `category?` |
| `read_user_preferences` | `id?` |
| `update_user_preference` | `id`, `text?`, `category?`, `enabled?` |
| `delete_user_preference` | `id` |
| `subagent_run` | `name`, `task`, `specialization?`, `tier?`, `thinking?`, `tools?[]`, `budget_usd?`, `time_limit_seconds?`, `wait?` |
| `subagent_read` | `id?` (none: list), `wait?` (block until finished) |
| `subagent_stop` | `id` |
| `jobs_list` | `status?` |
| `jobs_run` | `name`, `kind: shell\|agent`, `command?`, `task?`, `tier?`, `budget_usd?`, `time_limit_seconds?`, `restart_on_boot?`, `notify?` |
| `jobs_read` | `id`, `tail?` |
| `jobs_stop` | `id` |
| `ask_classifier_model` | `question`, `input`, `labels?[]` (default yes/no), `tier?: C\|D` |
| `tsf_cron` | `action: list\|create\|update\|delete\|enable\|disable\|run`, `id?`, `name?`, `schedule?`, `prompt?`, `confirm?` |
| `tsf_settings` | `action: get\|set\|reset`, `path?`, `value?` |
| `tsf_snippets` | `action: list\|create\|update\|delete\|enable\|disable\|read_system\|write_system\|preview`, `kind?: snippet\|custom`, `id?`, `name?`, `text?` |
| `tsf_themes` | `action: list\|read\|create\|update\|delete\|set`, `id?`, `name?`, `vars?` |
| `tsf_context` | `action: status\|compact\|new_session\|set`, `background_at?`, `blocking_at?`, `compaction?` |
| `tsf_ui` | `action: focus\|unfocus\|open_settings\|close_settings\|panel\|tools_view`, `id?`, `tab?`, `panel?`, `open?`, `view?`, `params_format?` |
| `tsf_traces` | `action: list\|read\|stats`, `kind?`, `query?`, `limit?`, `id?` |
| `check_spend` (subagent) | — → spent, budget, remaining |
| `check_time` (subagent) | — → elapsed, limit, remaining |

## 8. Behaviour

- **Durable agent [O]:** one long-lived session per factory, owned by the server. Messages from
  the engineer, pages, cron, pulse, jobs and subagents enter a persisted **inbox**. Idle → the next
  inbox item starts a run. Busy → `steer` items are injected after the current tool batch; `queue`
  items wait for the run to end. Stop aborts the run. "New session" archives the transcript and
  starts a fresh context. After a restart the session, inbox, cron, jobs and settings are reloaded
  and pending inbox items are delivered.
- **Compaction [O]:** at `backgroundAt` a summary of older messages is produced in the background
  while the agent keeps working; at `blockingAt` the next request waits for it. Thresholds are
  clamped to the active model's window **[D]**.
- **Prompt assembly [O]:** `SYSTEM_PROMPT.md` + enabled snippets + prompt fragment of each enabled
  extension (incl. preferences, identity) + custom prompts.
- **Pages [O]:** HTML files plus a tree index; rendered in a sandboxed iframe; `tsf.send("…")` and
  `data-send="…"` post a message to the agent through `postMessage`. Page data is baked into the HTML.
- **Cron [O]:** name + schedule + prompt; firing puts an event into the inbox (queued when busy);
  schedules below 5 minutes need `confirm: true` from the agent after the engineer agrees **[O
  behaviour, D mechanism]**. Schedule syntax: 5-field cron or `every <n>m|h` **[D]**.
- **Jobs [D]:** `shell` (child process, log file) or `agent` (budgeted background agent task).
  States queued/running/done/failed/stopped/interrupted. On boot, running jobs become `interrupted`
  and are restarted when `restart_on_boot` is set. `notify` posts the result to the inbox.
- **Pulse [D]:** optional periodic inbox event with a review prompt, only when idle; countdown in
  the status chip; "crown pulse" animation when it fires.
- **Subagents [O]:** per-call tier, thinking, specialization, task, tools, budget; defaults from
  settings; **cost = tokens × tier price, checked after every model response; abort on budget or
  time breach**; semaphore for concurrency; ids `sa-<n>`.
- **Tool summary [O]:** after every N tool calls a tier-C model writes ≤`lines` lines; shown in
  the transcript; click to expand raw calls; cost tracked per line.
- **Classifier [O/D]:** one cheap completion returning a label and confidence.
- **Traces [O]:** rows for turns, tool calls, summaries, subagent runs, cron firings, job events,
  pulses, compactions, self-changes, with tokens, cost and duration. Navbar counters come from the
  current session's totals.

## 9. Data model (SQLite `.tsf/data/tsf.db`)

`sessions(id, started_at, ended_at, active, compaction_json)` ·
`messages(id, session_id, seq, role, json, created_at)` ·
`inbox(id, source, label, text, mode, status, created_at, delivered_at)` ·
`events(id, type, json, created_at)` (SSE replay log, trimmed) ·
`traces(id, session_id, kind, title, json, tokens_in, tokens_out, cost, duration_ms, created_at)` ·
`summaries(id, session_id, text, call_ids_json, cost, created_at)` ·
`cron(id, name, schedule, prompt, enabled, last_run, next_run, created_at)` ·
`jobs(id, name, kind, spec_json, status, exit_code, cost, started_at, ended_at, restart_on_boot, notify)` ·
`subagents(id, name, spec_json, status, answer, cost, tokens_in, tokens_out, started_at, ended_at, calls_json)` ·
`preferences(id, text, category, enabled, created_at, updated_at)` ·
`components(name, description, html, updated_at)` ·
`images(id, name, prompt, file, created_at)` · `kv(key, value)`.

Files: `data/pages/index.json` (tree: id, kind, title, tag, description, parent, position, times),
`data/pages/<id>.html`, `data/images/<id>.png`, `data/jobs/<id>.log`.

## 10. API (all under `/api`, bearer token, JSON)

Every route is declared once in `shared/routes.ts` with the agent tool that covers it.

| Route | Purpose | Agent tool |
|---|---|---|
| `GET /state` | snapshot: status, session, settings, counters, identity, pulse | `tsf_context` |
| `GET /events` | SSE stream (`Last-Event-ID` replay) | exempt: transport |
| `POST /agent/message` `{text, mode?}` | send / steer / queue | exempt: conversation channel |
| `POST /agent/stop` | stop the run | exempt: conversation channel |
| `GET /agent/transcript` | messages + summaries of the session | `tsf_traces` |
| `POST /agent/session` | new session | `tsf_context` |
| `POST /agent/compact` | compact now | `tsf_context` |
| `GET/PATCH /settings`, `POST /settings/reset` | read / set by path | `tsf_settings` |
| `GET /tools` | registry with schemas and enabled flags | `tsf_settings` |
| `GET /harness` | extensions | `tsf_settings` |
| `GET/PUT /prompt/system`, `GET /prompt/preview`, `GET/POST/PATCH/DELETE /prompt/snippets` | prompt | `tsf_snippets` |
| `GET/POST /pages`, `GET/PATCH/DELETE /pages/:id` | pages | `pages_*` |
| `POST /ui` | focus, unfocus, open settings, panels (broadcast to browsers) | `tsf_ui` |
| `GET/POST /components`, `DELETE /components/:name` | stash | `components_stash` |
| `GET/POST /cron`, `PATCH/DELETE /cron/:id`, `POST /cron/:id/run` | cron | `tsf_cron` |
| `GET/POST /jobs`, `GET /jobs/:id`, `POST /jobs/:id/stop` | jobs | `jobs_*` |
| `GET/POST /subagents`, `GET /subagents/:id`, `POST /subagents/:id/stop` | subagents | `subagent_*` |
| `GET/POST /preferences`, `PATCH/DELETE /preferences/:id` | preferences | `*_user_preference(s)` |
| `GET/PUT /identity` | agent name | `agent_identity` |
| `GET/POST /themes`, `PATCH/DELETE /themes/:id`, `POST /themes/:id/set` | themes | `tsf_themes` |
| `GET /traces`, `GET /traces/:id`, `GET /traces/stats` | observability | `tsf_traces` |
| `GET /summaries` | recent summary lines + total | `tsf_traces` |
| `GET /images/:id`, `POST /images` | image file / create | `image_create` |
| `POST /classify` | classifier | `ask_classifier_model` |
| `POST /pulse/fire` | pulse now | `tsf_settings` |

**SSE events:** `hello` (snapshot ids + streaming partial), `status`, `queue`, `message`
(completed user/assistant message), `delta` (text/thinking chunk; not persisted), `tool_start`,
`tool_end`, `summary`, `session`, `settings`, `pages`, `ui`, `cron`, `job`, `subagent`, `pulse`,
`compaction`, `counters`, `identity`, `themes`, `preferences`, `trace`.

## 11. CLI (`node .tsf/cli/tsf.ts …` or `npm run tsf -- …`)

`status` · `send "<text>" [--queue|--steer]` · `stop` · `session new` · `pages [ls|show|rm]` ·
`cron [ls|add|rm|run]` · `jobs [ls|run|read|stop]` · `subagents [ls|read|stop]` ·
`settings [get|set]` · `traces` · `tail` (follow SSE) · `parity` (run the parity check).

## 12. The `/tsf` skill [O structure]

`SKILL.md` (routing table + 10 hard rules), 22 cookbooks (`init`, `configure`, `install`,
`operate`, `mission`, `cron`, `jobs`, `subagents`, `pages`, `models`, `observability`, `deploy`,
`troubleshoot`, `prime`, `terminology`, plus `extensions`, `tools`, `themes`, `hotkeys`,
`parity`, `sandbox`, `upgrade`), `references/` (`architecture.md`, `settings.md`, `api.md`),
`templates/` (plan templates), `agent-sandboxes/` (Dockerfile + compose).

- `/tsf init <path>`: copy skill + `.tsf/` to the target, pick free ports, generate token, write
  `.env` placeholders; never modify the template.
- `/tsf configure <absolute-plan-path>`: read plan + target codebase; write mission/system prompt,
  rename the list domain, add extensions/tools, cron, theme; verify boot + parity check.

## 13. As built: differences from the plan above

- Hotkey settings are `hotkeys.<group>-<action>` with dashes (`hotkeys.settings-open`), see DECISIONS 46.
- Routes added while building: `DELETE /agent/queue/:id` (drop a queued message, conversation
  channel), `GET /models`, `GET /images`, `POST /images/:id/edit`. The live table is
  `.tsf/shared/routes.ts`; `.claude/skills/tsf/references/api.md` mirrors it.
- Extra SSE events: `notice` (info and error lines for the transcript), `images`, `components`, `prompt`.
- `tsf_settings` gained the actions `tools`, `harness` and `pulse_now`.
- The data model stores subagent runs as one JSON document per run and has no `label`-less inbox rows.

## 14. Out of scope
Lesson 3 agent teams; hidden features F12–F15 and unnamed Level 2 features that were never shown.

Agent teams, checkpoints (undo for self-change) and the change gate are specified, not yet
built, in `docs/SPEC-NEXT.md`.
