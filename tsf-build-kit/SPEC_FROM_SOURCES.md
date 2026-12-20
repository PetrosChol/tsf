# Tiny Software Factory — Observed Spec (from transcripts + screenshots)

Everything here was **observed** in `sources/` or `screenshots/` unless marked **[INFERRED]**.
Screenshot numbers refer to files in `screenshots/`. L1 = Lesson 1 (empty factory, port 4900),
L2 = Lesson 2 (factory mounted next to the "Hues" mock app, port 4960).

---

## 1. Concept

- A **tiny software factory** = software built to solve **one specific problem**, where a
  **proactive agent** works **around the clock** in a **durable environment**, with the engineer
  **near the loop** (responds to decision points) instead of **in the loop** (prompting back and forth).
- "Durable agent + trigger inside a sandbox" = proactive agent. It works first, then waits for review.
- Engineer feedback creates a data flywheel: the factory improves with each signal.
- **Liquid software**: designed from day one to be reshaped by the engineer and the agent as the
  problem becomes clearer.
- **Empty factory** = fully built generic template with no purpose. **Running factory** = an empty
  factory mounted next to a codebase and specialized for one problem.
- Lifecycle: **Init → Configure → Specialize**.
- The author openly calls it a fast, compressed approach that trades long-term scalability for speed.

## 2. Two agent layers

1. **In-loop agent** (Claude Code) — runs the `/tsf` Claude Code skill to install and configure the factory.
2. **Factory agent** — a durable agent that lives inside the factory server (`.tsf/`). Built on the
   **pi** coding agent (Harness page: "pi's default tools: read, write, edit and bash"). The subagent
   answer in #17 calls it "one durable pi-durable agent living in `.tsf/` beside the code, with pages,
   cron, jobs and a bearer-token API".

## 3. Repository layout (#08, #17)

```
tsf-2/
  .claude/skills/tsf/
    SKILL.md            # routes to cookbooks via a table; lists 10 "hard rules"
    cookbooks/          # 22 files: init, configure, install (template copy → running factory),
                        # operate, mission, cron, jobs, subagents, pages, models, observability,
                        # deploy, troubleshoot, prime (read-only whole-system tour), terminology, ...
    references/         # architecture.md (file map, data flow, durability), settings.md (schema),
                        # api (routes, SSE frames) — partly cut off in screenshot
    templates/
    agent-sandboxes/    # [INFERRED] configs to run the factory inside a sandbox/container
  .tsf/                 # the factory app (server + client + harness_engineering/ + settings.json)
  prompts/              # plans, e.g. the 150-line configure plan
  .env
  .gitignore
  README.md
```

- Running-factory page (#20): **Server = `tsf-server`**, **Client = `tsf-client`**,
  **11 server extensions, one folder each in `harness_engineering/`**, **17 client settings tabs**,
  **22 skill cookbooks**, **10 skill hard rules listed in SKILL.md**.
- Design core (#20): **"One API for all"** — the UI, the CLI and the agent's tools all call the same
  server services. Every UI control ships with an agent tool in the same change.
- "Page data is baked into the page HTML." (#19)

## 4. Init / Configure (L2 transcript)

- `/tsf init <path>`: copies `.claude/skills/` and `.tsf/` into the target project (can be a
  sibling directory), **selects new free ports**, leaves the template untouched. Fast.
- `cd` into the target, then `/tsf configure <absolute path to plan>`. Plan ≈150 lines, written by
  the engineer with the in-loop agent; one-liner example: "turn this initialized software factory
  into a product analytics agent". Configure is a long "big build".

## 5. UI layout

- Browser app on `127.0.0.1:<port>`.
- **Top bar** (#03, #18, #20): logo + "Tiny Software Factory", agent status chip ("Idle",
  "Answering you", "Idle · Pulse in 29m"), optional navbar items (model tier picker "SOTA S",
  "31 tool calls", "797k in", "10.4k out", "808k tokens"), right side: toggles for list / page /
  agent panels, settings gear.
- **Left: List** (#20): header "Pages", actions "Unselect", "New folder". Items show icon, title,
  tag (e.g. "summary"), relative time, one-line description. Nested folders.
- **Center: Focus** (#03, #20): selected page title + "made just now". Pages are agent-written HTML
  (cards, code blocks, stats).
- **Right: Agent** (#03, #18, #19): header shows agent name + "New session". Messages, visible
  "Thinking" blocks, tool-summary lines (icon, one-line summary, tool name, duration "3ms", chevron
  to expand the raw calls). Input placeholder "Message <AgentName>"; while busy it becomes
  "Steer the current run". Footer: Settings, Stop, Send.

## 6. Settings (modal with left nav + hotkeys)

L1 (#04): Essentials: **Agent settings (S)**. Core Four: **Context (C), Model (M), Prompt (P),
Tools (T)**. Advanced: **Cron (R), Traces (O), Harness (E), Theme (H), Animations (A),
Nav Bars (N), Hotkeys (?)**.
L2 adds (#09): **Jobs (J), Subagents (G), Preferences (L), Tool Summary (U)**.
(16 visible; #20 says 17 client settings tabs — one unknown.)

### Agent settings / Model (#04)
- "What the agent runs on now. Changes apply from its next request."
- Context bar (see below) + compaction link.
- **Model tier** list, each with context size and price per 1M in/out:
  - SOTA S+ (1M, $4 in / $20 out), SOTA S (1M, $2 / $10),
  - Workhorse A (1M, $0.15 / $0.60) [selected], Workhorse B (1M, $0.14 / $0.28),
  - Lightweight C (262k, $0.15 / $1), Lightweight D (131k, $0.02 / $0.09).
- "Full Model Names" toggle. Thinking: off / low / high / max.
- "Grades map to models in `.tsf/settings.json` under `models.stack`."

### Context (#05)
- "What the agent holds in mind: its 1M token window, and when it summarizes to make room."
- Bar with two draggable markers: **200k** (accent: background summary starts while agent keeps
  working) and **502k** (white: next request waits for the summary). Arrow keys adjust a focused marker.
- Usage "22.3k / 1M 2%".
- Compaction toggle ("Automatic compaction is on"), buttons **Compact now**, **New context**.

### Prompt (L1 transcript)
- System prompt (prompt-engineered), **extension prompts** (from harness extensions), **custom
  prompts** that can be appended at any time. Factory identity from `SYSTEM_PROMPT.md` + enabled
  **snippets** (#07).

### Tools (#06, #10, #11, #12)
- "Every tool the agent can call, grouped by the extension it comes from. Turn any tool off with one
  click; it applies from the agent's next request."
- Search box; views **Title Only / Description / Params**; params format **Minimal JSON /
  TypeScript / Python**.
- Full tool list (#12):
  - AGENT IDENTITY: `agent_identity` — action read|set, name? (1–3 words, ≤40 chars; empty clears).
    Name shows in agent panel, message box and top bar.
  - CODING TOOLS: `read`, `write`, `edit`, `bash` (pi defaults; read/bash truncate at 2000 lines or
    50KB; edit uses exact `edits[].oldText` replacement).
  - PAGES: `pages_read`, `pages_create`, `pages_update`, `pages_delete`, `components_stash`.
  - IMAGES: `image_create`, `image_edit` (OpenRouter; default model "GPT Image 2.5 Sunburst").
  - USER PREFERENCES: `create_user_preference`, `read_user_preference(s)`, `update_user_preference`,
    `delete_user_preference` (names truncated in UI).
  - SPECIALIZED SUBAGENTS: `subagent_run`, `subagent_read`, `subagent_stop`.
  - DURABLE JOBS: `jobs_list`, `jobs_run`, `jobs_read`, `jobs_stop`.
  - CLASSIFIER MODEL: `ask_classifier_model` (agent: "hand routine checks to cheap fast tools (the classifier)").
  - FACTORY CONTROL: `tsf_cron`, `tsf_settings`, `tsf_snippets`, `tsf_themes`, `tsf_context`,
    `tsf_ui`, `tsf_traces`.
- Pages tool semantics (#03):
  - `pages_read` — no id → whole tree with ids; id → that page's HTML.
  - `pages_create` — page (`title` + `html`) or folder (`kind: "folder"` + `title`), optional
    `folder`; new page normally opens (`focus: true`).
  - `pages_update` — by `id`: new `title`, whole new `html`, or `edits` of exact `{find, replace}`
    pairs; move with `folder` (`""` = top level); reorder with `position`; `focus` opens it.
  - `pages_delete` — by id; deleting a folder deletes its contents.
  - `tsf_ui` focus/unfocus switches the engineer's screen to a page or folder.
  - **Page-side API**: buttons with `data-send="..."` and `tsf.send("...")` in page scripts send a
    message back to the agent.

### Harness (#07)
- "The extensions that create your harness live in `harness_engineering/`."
- Factory (`factory`) — identity, mission and workspace from SYSTEM_PROMPT.md + enabled snippets. **Always on (locked).**
- Coding tools (`coding-tools`) — pi defaults (toggleable; disabled in demo).
- Pages (`pages`), Images (`images`), Factory control (`tsf`: "the agent can do anything you can do in this interface").
- L2 adds more extensions (subagent, identity, preferences, jobs, classifier, ...) → 11 total.

### Cron (L1 transcript; hotkey R)
- Each cron = **name, schedule, prompt**. Created by the agent via `tsf_cron`.
- Agent sanity-checks schedules (pushed back on "every minute"; proceeded after confirmation).
- Fires as an **event into the agent session**; survives browser refresh/close (server-side).

### Jobs (L2; hotkey J) — **[INFERRED details]**
- "Durable jobs" with list/run/read/stop. The agent describes itself as keeping "scheduled work
  running (cron and jobs)". No screenshot of the page.

### Subagents (#15, #16, #17, #18; hotkey G)
- "One-off agents for one task each, with their own tier, prompt and tools, inside a budget code
  enforces. N running." Button "Start a subagent".
- **Defaults (when a call leaves a field out)**: Tier A, Thinking medium, Budget $0.25,
  10 minutes, up to 4 at once.
- Empty state hint: ask the agent e.g. "start three Lightweight subagents to compare these libraries
  in parallel, 10 cents each".
- Run list rows: name ("Server summarizer"), tier badge ("LIGHTWEIGHT C"), "Agent", spend bar, cost
  ($0.0013), relative time.
- Run detail: name, id (`sa-3`), status (`done`); "$0.0016 of $0.15 spent (1%), 4.5s of 1m 0s used
  (8%). Extensions subagent, coding-tools, tools check_spend, check_time, read, bash."
  Sections: **Specialization** (its system prompt), **Task** (markdown with Purpose / Workflow /
  Definition Of Done), **Answer**. Full tool calls are visible too (L2 transcript).
- Subagents get `check_spend` and `check_time` tools to watch their own budget.

### Preferences (hotkey L) — **[INFERRED]** page for the user-preference store.

### Tool Summary (#13, #14; hotkey U)
- "A fast model sums up the agent's tool calls in one line in the agent panel. Click a line to see the
  calls under it." On/off toggle.
- Every: 1 / 2 / 3 / 5 / 10 calls. Lines: 1–5. Tier: S+ S A B C D (C selected). Thinking: off / low /
  medium / high (low selected).
- Editable prompt (char counter "760 of 4000"), "Default prompt" reset, Save.
  Rules visible: one line, ≤16 words, past tense, what the calls did and found/changed; name files,
  pages, commands, counts; numbers must match results; describe tables by what was asked and row
  counts; never guess intent; no calendar dates (relative only); no preamble or quotes.
- **Recent lines** with per-summary cost ($0.000060) and total ("All summaries $0.0006").

### Traces (hotkey O) — observability (Feature F11). Every run, tool call, subagent and summary is
  measured ("If you don't measure you can't improve").

### Theme / Animations / Nav Bars / Hotkeys
- Themes: built-ins ("default TSF", "midnight"); agent can create themes (e.g. "Ember Black":
  near-black warm background, muted burnt-orange accent, soft cream text).
- Animations: show when the agent is working; "crown pulse" indicator.
- Nav bars: agent navbar and global navbar; items (agent status, model picker, tool calls, input /
  output / total tokens, context bar); left/right side; small/full-width mode.
- Hotkeys (#09, #20): "Keys without Cmd work when the message box does not have focus. Press / to
  jump into it and Esc to leave. Edit changes a combo."
  - Panels: `[` list, `\` page, `` ` `` unfocus/close page, `]` agent, `1`–`9` open page N.
  - Agent: `/` message the agent, `Cmd+.` stop, `B` when busy: queue or steer, `↑↓` prompt history.
  - Settings: `,` settings, `S` agent settings, `C` context, `M` model, `P` prompt, `T` tools,
    `R` cron, `J` jobs, ... (rest follows the settings nav letters).

### Pulse — **[INFERRED]**
- Top bar shows "Idle · Pulse in 29m": a periodic proactive wake-up of the agent (the "trigger"
  that makes it proactive). Likely tied to "crown pulse".

## 7. Feature map

Level 1 (15 features; value × effort, 1–5) (#01):

| ID | Feature | Value | Effort |
|---|---|---|---|
| F1 | Empty Factory | 2 | 2 |
| F2 | Agent on your right | 3 | 2 |
| F3 | List on your left | 2 | 1 |
| F4 | Focus in the center | 3 | 1 |
| F5 | Agentic access parity | 5 | 3 |
| F6 | Core Four control | 4 | 4 |
| F7 | Extensible Harness | 4 | 3 |
| F8 | Customizable DX/UX | 1 | 1 |
| F9 | Durable agent | 4 | 2 |
| F10 | Cron prompts | 5 | 3 |
| F11 | Observability | 4 | 3 |
| F12–F15 | **hidden** | 5 | one at 1, one at 3, two at 4 |

Level 2 (14 features, names unknown). Known from L2: tool summary, enhanced subagent delegation,
(agentic access parity continued). Visible in UI: Jobs, Subagents, Preferences, Tool Summary,
Agent identity, Classifier model, components_stash.

## 8. Lesson 3 preview
Small agent teams that communicate with each other. Out of scope for now.
