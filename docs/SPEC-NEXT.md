# Tiny Software Factory — Spec for the next three features

1. **Checkpoints**: undo for anything an agent changes about the factory.
2. **Change gate**: agent edits to factory code are checked before they go live, and rolled back if the factory does not come up.
3. **Small agent teams** (Lesson 3): several specialised durable agents in one factory, a lead agent that manages them, chat rooms they talk in, and questions queued for the engineer.

Status: proposed, nothing built. Written against the code as of 2026-11-16.

**Where this comes from.** Parts 1 and 2 are my own proposals; the sources do not mention them.
Part 3 follows `tsf-build-kit/sources/lesson3_transcript.txt`. As in `SPEC.md`, **[O]** marks
what the lesson shows or says and **[D]** marks what I decided because the lesson is silent.
There are no Lesson 3 screenshots, so every layout detail is [D] unless the narration describes
it. The transcript ends before the "running factory" half of the lesson, and it names 13
Level 3 features but shows five; section 3.12 lists what is therefore missing.

An earlier draft of Part 3 described short-lived teams with a task board. The transcript shows a
different model (standing agents and chat rooms), so that draft is replaced.

**Order.** 1 → 2 → 3. The gate needs checkpoints to roll back. Teams multiply the number of
agents that can change the factory, so they come after both.

**Rules carried over from the first build.** One API for all: every new control gets a route, a
tool and a CLI command, and the parity test must pass. Ceilings live in `limits.*` and are
enforced in services. The agent runtime stays behind `AgentRuntime`. Server code uses erasable
TypeScript only. The lesson's own wording for prompts is not copied.

---

## Part 1 — Checkpoints

### 1.1 Problem

An agent can change settings, the system prompt, snippets, themes, cron entries, preferences and
components through its tools, and any file under `.tsf/` through `write`, `edit` and `bash`.
Service changes are recorded as `self_change` traces, some with before and after values, but
nothing can be put back. File edits made with the coding tools are not recorded as self-changes
at all. With a team (Part 3) the lead also changes other agents' settings, and agents
reconfigure themselves after a discussion, so there is more to undo.

### 1.2 What a checkpoint is

A checkpoint is a snapshot of **the factory itself**: its configuration and its code. It is not a
snapshot of the factory's work.

| In a checkpoint | Not in a checkpoint |
|---|---|
| `settings.json`, `SYSTEM_PROMPT.md`, `themes/` of every agent; `team.json` | transcripts, inboxes, traces, events, conversations, asks |
| `harness_engineering/`, `server/`, `shared/`, `cli/`, `client/src/`, `tests/`, `package.json`, `tsconfig.json` | pages, images, job logs (work product) |
| cron entries, preferences, components of every agent (exported from SQLite, see 1.4) | `.env`, `node_modules/`, `client/dist/`, `data/` |

`.env` is never captured, under any setting.

### 1.3 Storage

A private git repository at `.tsf/data/checkpoints.git`, used with `--git-dir` and `--work-tree`
pointing at `.tsf/`. There is no `.git` folder inside `.tsf/`, so the project's own repository is
not affected and does not see a nested repo. Exclusions are written to the private repo's
`info/exclude`. Files over 1 MB are skipped and listed in the checkpoint record.

A table indexes the commits:
`checkpoints(id, commit, parent_id, actor, agent_id, origin, label, trace_ids_json, files_json, created_at)`
with ids `cp-<n>`. `actor` is `agent`, `engineer` or `system`; `agent_id` says which agent.
`origin` says what produced it: `turn`, `subagent`, `job`, `cron`, `manual`, `boot`, `restore`,
`gate`.

If git is not on the PATH the feature switches itself off, says so once in the transcript, and
`GET /checkpoints` reports `available: false`. Nothing else depends on it except Part 2.

When `TSF_HOME` points somewhere other than the code folder, only the state files in the home
folder are tracked and code is reported as untracked.

### 1.4 State that lives in the database

Cron entries, preferences and components are rows in SQLite, so they cannot be diffed as files.
Before every checkpoint the service writes them to `state/cron.json`, `preferences.json` and
`components.json` in each agent's home (sorted, stable formatting). On restore, those files are
read back and each table is replaced inside one transaction. Cron `last_run` and `next_run` are
not exported; next run times are recomputed.

### 1.5 When checkpoints are taken

| Moment | Actor | What happens |
|---|---|---|
| A run starts (turn, subagent, agent job) and the tree differs from the last checkpoint | `engineer` | The difference is committed first, so hand edits and UI changes are never attributed to an agent |
| A run ends and the tree differs | `agent` | One checkpoint for the whole run, linked to that run's `self_change` trace ids and listing changed files |
| Server boot with a dirty tree | `engineer`, origin `boot` | Captures edits made while the server was down |
| `create` | whoever asked | Manual checkpoint with a label |
| `restore` | whoever asked | The restored state is itself a new checkpoint, so a restore can be undone |

One checkpoint per run, not per change: "undo what the agent did in that turn" is the unit people
think in, and it also catches edits made through `bash`, which no tool-level hook would see.
A mutex serialises checkpoint work; overlapping runs each get their own checkpoint in end order,
and a file changed by two overlapping runs is attributed to whichever ended first.

### 1.6 Restore

`restore(id, scope?)` puts the tracked tree back to how it was **at** checkpoint `id`.
`undo()` is shorthand for restoring the parent of the most recent `agent` checkpoint.

`scope` narrows what is put back: `all` (default), `settings`, `prompt`, `themes`, `state`
(cron, preferences, components), `code`, `agent:<id>` (one agent's configuration), or a list of
paths.

After the files are written:

- settings are reloaded from disk, validated, and a `settings` event is emitted;
- the three state tables are re-imported; cron is rescheduled;
- themes are reloaded; the prompt needs nothing (it is read per request);
- if code changed, the result says `restart_required: true`. With Part 2 built, the restore goes
  through the gate and the supervisor restarts the server.

Rules:

- **Limits are never restored by an agent.** When the actor is `agent`, the current `limits.*`
  and `gate.*` values are kept over whatever the checkpoint holds. Otherwise an agent could
  raise its own ceilings by restoring an old checkpoint.
- **An agent cannot undo the engineer.** An agent restore is refused if any `engineer`
  checkpoint lies between the target and now. The error tells it to ask the engineer.
- **A member can restore only its own configuration** (`agent:<its id>`). The lead can restore
  any agent's configuration. Code scope follows Part 2.
- History is append-only. Nothing is rewritten or deleted.
- A restore writes a `self_change` trace (when an agent did it) and a `checkpoint` trace.

### 1.7 Surface

| Route | Purpose | Tool |
|---|---|---|
| `GET /checkpoints` | list, newest first, with actor, agent, origin, label, file count | `tsf_checkpoints` list |
| `GET /checkpoints/:id` | changed files and the diff against the parent | `tsf_checkpoints` read |
| `POST /checkpoints` `{label}` | manual checkpoint | `tsf_checkpoints` create |
| `POST /checkpoints/:id/restore` `{scope?}` | restore | `tsf_checkpoints` restore |
| `POST /checkpoints/undo` | undo the agent's last change | `tsf_checkpoints` undo |

- Tool: `tsf_checkpoints` in the `tsf` extension: `action: list|read|create|restore|undo`, `id?`, `label?`, `scope?`, `limit?`.
- CLI: `checkpoints [ls|show <id>|create <label>|restore <id> [--scope s]|undo]`.
- SSE event: `checkpoint`.
- UI: a new settings tab **Changes** (key `k`), the 18th. A timeline of checkpoints with actor
  and agent badges, changed-file list, expandable diff, and Restore and Undo buttons. Each
  `self_change` row in Traces links to its checkpoint.
- Settings: `checkpoints.enabled` (default `true`).

### 1.8 Done when

- [ ] A turn in which the agent changes thinking level, a theme and a cron entry produces one `agent` checkpoint listing all three; `undo` puts all three back and the UI updates live.
- [ ] An engineer change made in the UI between two agent turns is committed as `engineer`, and an agent restore across it is refused.
- [ ] An agent restore of a checkpoint with higher limits leaves the current limits in place.
- [ ] A file written through `bash` under `harness_engineering/` appears in the run's checkpoint.
- [ ] `.env` content appears in no commit (test greps the object store for the token).
- [ ] Restoring a restore returns to the state before the first restore.
- [ ] With git missing from the PATH the server starts and the feature reports itself unavailable.

---

## Part 2 — Change gate

### 2.1 Problem

Extensions are imported once at start. An edit to factory code has no effect until a restart, and
a bad edit (type error, duplicate tool name, wrong export) makes the server refuse to start.
Nothing restarts the server today and nothing brings it back. An agent working unattended can
leave the factory dead. With a team, every agent runs on the same code, so one bad edit stops
all of them.

### 2.2 Pieces

**Supervisor.** `server/supervisor.ts` becomes what `npm start` runs. It starts `server/main.ts`
as a child process, restarts it when asked (the child exits with code 75), and watches health
after a restart. It imports no factory code and has no dependencies, so a broken factory cannot
break it. `npm run start:direct` keeps today's behaviour.

**Good mark.** A git tag `good` in the checkpoint repository names the last code state that
started and answered a health check. "Pending change" means tracked code differs from `good`.

**Gate.** A sequence of checks run in child processes, never in the server process:

| # | Step | Fails when |
|---|---|---|
| 1 | Protected paths | the change touches a protected file (2.4) without engineer approval |
| 2 | Typecheck | `tsc --noEmit` reports an error (this also rejects non-erasable syntax) |
| 3 | Tests | `npm test` fails; this includes the parity test |
| 4 | Boot probe | a copy of the server, started on a spare port with a temporary home and the mocked model, does not answer `GET /api/state` and list its extensions within 30 s |
| 5 | Client build | `client/src/` changed and `vite build` into a temporary folder fails |

A gate run is recorded as a durable job of a new kind `gate`, so it has a log, a status and a
stop button. Each run writes a `gate` trace with per-step results and durations. Default timeout
for the whole run: 300 s.

### 2.3 Flow

1. An agent edits files in place. The running server is unaffected because its modules are
   already loaded.
2. `check` runs the gate and returns the result. Nothing changes.
3. `apply` runs the gate. If it passes: a checkpoint is taken (origin `gate`), a marker file
   `data/restart.json` is written with the checkpoint id, and a restart is scheduled for when
   **every agent is idle**. Runs in progress finish normally; none is cut off.
4. The supervisor restarts the child. If `GET /api/state` answers within 30 s, the supervisor
   moves `good` to the new checkpoint, deletes the marker, and the server puts a message in the
   applying agent's inbox: "Restarted on cp-N. Gate passed. Check that the change does what you
   intended."
5. If the child does not become healthy, or exits three times within 60 s, **and a marker
   exists**, the supervisor checks the code paths out from `good` using plain git commands,
   starts the child again, and the server puts the failure and the last 40 lines of stderr in
   that inbox. The failed code stays in history as a checkpoint.
6. `discard` puts code back to `good` without restarting.

With no marker (the engineer restarted by hand after their own edits) the supervisor never rolls
anything back. After three failed starts it stops and prints what failed. The engineer's work is
not touched.

### 2.4 Protected paths

Agents cannot change these through the gate:

`server/supervisor.ts`, `server/gate.ts`, `server/services/checkpoints.ts`,
`tests/unit/parity.test.ts`, `tests/unit/limits.test.ts` (new: the ceiling tests moved into
their own file), and `.env`.

A change that touches one fails step 1 with "needs engineer approval". The engineer approves a
specific pending change from the UI or CLI; the approval is tied to the tree hash and expires
when the tree changes. An agent calling `approve` gets an error. With Part 3 built, a failed
step 1 also files an ask (3.8) so the engineer sees it without watching.

**This is a guard against mistakes, not a security boundary.** An agent with `bash` could write
around the gate. Containment is the sandbox's job. The gate's job is that an honest agent cannot
break the factory by accident, and the supervisor's job is that the factory comes back.

### 2.5 Surface

| Route | Purpose | Tool |
|---|---|---|
| `GET /code/status` | pending files, last gate result, `good` checkpoint, restart scheduled | `tsf_code` status |
| `POST /code/check` | run the gate | `tsf_code` check |
| `POST /code/apply` | gate, checkpoint, schedule restart | `tsf_code` apply |
| `POST /code/discard` | code back to `good` | `tsf_code` discard |
| `POST /code/approve` | approve protected-path changes | `tsf_code` approve (refused for agents) |
| `POST /server/restart` | restart without code change | `tsf_code` restart |

- Tool: `tsf_code` in the `tsf` extension: `action: status|check|apply|discard|approve|restart`, `wait?`.
- CLI: `code [status|check|apply|discard|approve|restart]`.
- SSE event: `code`.
- UI: the top of the Changes tab shows a "Pending change" card: files, gate steps with pass/fail
  and log link, and Check, Apply, Discard, Approve buttons. The status chip shows
  "Restarting" and the client reconnects through the existing `Last-Event-ID` replay.
- Settings, all engineer-only like `limits.*`: `gate.enabled` (`true`), `gate.steps.tests`
  (`true`), `gate.steps.bootProbe` (`true`), `gate.steps.clientBuild` (`true`),
  `gate.timeoutSeconds` (300), `gate.autoRestart` (`true`; when `false`, `apply` stops after the
  checkpoint and waits for the engineer). Typecheck and protected paths cannot be switched off.
- `SettingsService.set` gets a list of engineer-only roots (`limits`, `gate`) in place of the
  single `limits` check.
- The `extensions` and `tools` cookbooks and hard rule list in `SKILL.md` change from "restart"
  to "`tsf_code apply`".

### 2.6 What it does not do

No hot reload: a restart is the only way code goes live. No gating of settings, prompt or theme
changes; those apply at once and Part 1 undoes them. No resuming of a run that was in flight
(DECISIONS 21 stands); `apply` avoids the problem by waiting for idle.

### 2.7 Done when

- [ ] A new extension with a valid tool: `apply` passes, the server restarts, the tool is listed, `good` moves.
- [ ] An extension with a type error: `check` fails at step 2 and names the file and line; nothing restarts.
- [ ] An extension that passes typecheck but throws on load: fails at step 4.
- [ ] A change that passes the gate but crashes the real start (test injects it): the supervisor restores `good`, the server comes up, the inbox holds the failure.
- [ ] A new route without a tool fails at step 3 (parity).
- [ ] An agent edit to `tests/unit/parity.test.ts` fails at step 1; after engineer approval it passes; after one more edit the approval is void.
- [ ] A hand edit that breaks start, with no marker: three attempts, then the supervisor stops; the edit is still on disk.
- [ ] `apply` called mid-run restarts only after the run ends, and the follow-up message arrives after boot.
- [ ] An agent cannot set `gate.enabled`.

---

## Part 3 — Small agent teams (Lesson 3)

### 3.1 What the lesson shows

The lesson places teams between subagent delegation (limited return) and large swarms (high
coordination cost): "a small team of specialists, each owning one kind of work, led by an
orchestrator agent" **[O]**. Five features are shown:

| Feature | What it is | Source |
|---|---|---|
| Small agent teams | several specialised **durable** agents in one factory, each with its own Core Four, list and lane | [O] |
| Team lead | one orchestrator agent; the engineer talks to it and the team does the work | [O] |
| Agent chat rooms | conversations in which members answer only when mentioned, under an editable conversation prompt | [O] |
| Lead control | the lead tunes member settings, interrupts, steers; it never does the work itself | [O] |
| Human near the loop | agents queue decisions for the engineer as a questionnaire; answers flow back | [O] |

This is not the subagent feature made bigger. Subagents are one-off and report to one caller.
Team agents are standing: each has its own transcript, settings and pages, and keeps them.

### 3.2 Agents

- A factory holds one **lead** and a small number of **members**. The empty factory ships with
  the lead and three blank members, "Member 1" to "Member 3", with no lane, name or mission
  **[O]**. Hard limit `limits.maxTeamAgents`, default 6 including the lead **[D]**.
- Every agent has its **own** settings (context, model, prompt, tools, harness, theme, navbars,
  hotkeys), system prompt, session and transcript, inbox, pages list, cron, jobs, preferences
  and traces **[O: "their own set of settings, their own unique Core Four", own list, own
  chat]**.
- Each agent ships with its own theme variant, so the screen shows which agent is selected **[O]**.
- Defaults: members on tier A with thinking high **[O]**; lead on tier S+ **[O, from the trace
  view]**. The lesson recommends a strong orchestrator over cheaper workers, at medium or low
  thinking; lead thinking defaults to medium **[D]**.
- A member names and shapes itself with the existing tools (`agent_identity`, `tsf_settings`,
  `tsf_themes`); in the lesson members became "API Keeper", "Pipeline Forge" and "Client QA"
  and chose their own tier, thinking, context threshold and navbar **[O]**.
- Each agent has a stable id (`lead`, `member-1`, …) and a **handle** used for mentions. The
  handle follows the agent's name (`@pipeline-forge`); the id always works too **[D]**.
- The lead's lane is managing the team. Its list holds conversations **[O]**; it can still
  write pages, as it does for the decisions summary **[O]**. The lesson says the lead should
  not have coding tools or subagents, while its template had them switched on **[O]**. Here the
  lead template ships with `coding-tools` and `subagents` off and `classifier` off; preferences,
  jobs, factory control and team control on **[D, following the stated intent]**.
- The lead template has a cron entry "Team catch-up" that reviews conversations, member status
  and open asks. The lesson runs it every minute **[O]**; it ships at every 5 minutes and
  disabled, because an always-on S+ run every minute is a spending decision for the engineer **[D]**.

**Thinking level `xhigh`.** The lesson shows agents setting "X high" **[O]**. Thinking levels
become off, low, medium, high, xhigh, max. A model without `xhigh` falls back to high.

### 3.3 How it is built [D]

Each agent is one `Factory` container with its own home folder. `config.ts` already separates
code from home, so the services need no change to become per-agent.

```
.tsf/
├── settings.json, SYSTEM_PROMPT.md, themes/, data/   the lead's home (unchanged, no migration)
├── team.json                                          roster, engineer identity, team settings
├── data/team.db                                       conversations, messages, read marks, asks
└── agents/member-1/ …                                 one home per member, same layout as the lead's
```

- A new `Team` object owns the containers and the things that must be shared: the HTTP server,
  the event hub, `limits.*`, the daily spend total, the model-run semaphore, the workspace, and
  the team store.
- `limits.*` and `gate.*` exist once, in the lead's home, and apply to every agent.
- Every existing route accepts `?agent=<id>` and defaults to `lead`, so the single-agent API,
  CLI and tests keep working. Every SSE event carries `agent`.
- Agents run in parallel **[O: "all the agents are currently working"]**, capped by
  `limits.maxConcurrentAgents` (default 4).
- An existing factory upgraded with `init --force` has only the lead until members are added.

### 3.4 Conversations (chat rooms)

**[O]** unless marked.

- A conversation has a title, participants (agents plus the engineer), messages, and a status
  of open or archived. Archived conversations stay readable in settings.
- The lead creates conversations: one room for the whole team ("ping the team in one room"), or
  a room with a subset ("create a chat with member two"). The engineer can post in any room
  directly, and can create one from the UI **[D]**.
- The engineer has a display name and an id, set in settings; this is how the team addresses them.
- **Every participant reads every message. A participant answers only when mentioned.** A
  message that mentions an agent asks it to contribute from its lane. A message that mentions
  only others is read and not answered. In the lesson a member's own transcript shows it noting
  "this is addressed to lead, so I'm staying quiet".
- Mentions are `@handle`; `@team` mentions every agent in the room **[D]**.
- A message can carry a **reference** to an item in the sender's list. It shows as a tag on the
  message; clicking it switches to that agent and opens the page.
- The lead can run a discussion in rounds (the lesson shows three), collect the outcome, and
  then either apply changes itself or have each agent apply its own.
- The lead can open a conversation in the engineer's UI and keep it open, and can archive one
  on request.

**Delivery [D].** A new message becomes an inbox item (source `team`) for every other agent in
the room. Messages that arrive while an agent is busy or queued are batched into one item, so an
agent takes one turn per burst, not one per message. The item contains the unread messages and
says whether the agent was mentioned. An agent that was not mentioned and decides to stay quiet
ends its turn without posting; that costs one short model call, which is the price of everyone
knowing what is going on.

**The conversation prompt [O].** One editable prompt sets how the team communicates. It is added
to every agent's system prompt by the team extension, after the system prompt and identity
fragments. Placeholders: `{{team_name}}`, `{{handle}}`, `{{engineer_name}}`, `{{members}}`. The
shipped text is my own and covers: you are a member of this team; keep messages short; answer
when mentioned, from your lane; read and stay quiet when only others are mentioned; reference
your page when you have produced one; never answer on another member's behalf.

### 3.5 Lead control

The lead can **[O]**: read any member's status and settings; change a member's settings; steer
or interrupt a member; start a member on work by messaging it. "Anything you can do, your lead
agent can do on your behalf."

- A change the lead makes to a member goes through that member's `SettingsService` with actor
  `agent`, so it is clamped by `limits.*`, traced as a `self_change` naming the lead, and
  checkpointed **[D]**.
- Members change only their own settings. They cannot change the lead's or each other's **[D]**.
- Only the lead can add or remove members, up to `limits.maxTeamAgents`; removing a member
  archives its home folder, it is not deleted **[D]**.

### 3.6 Tools

Names are **[D]**; the lesson shows only "team tools" in the prompt, a "Team control" entry in
the lead's harness, and a tool call displayed as "Team ask" **[O]**.

Extension `team` (every agent):

| Tool | Parameters |
|---|---|
| `team_read` | `what: roster\|conversations\|conversation\|asks`, `id?`, `since?`, `limit?` |
| `team_post` | `conversation`, `text`, `ref?` (id of an item in the caller's own list) |

Extension `team-control` (lead only; cannot be enabled on a member):

| Tool | Parameters |
|---|---|
| `team_conversation` | `action: create\|rename\|archive\|unarchive\|open\|close`, `id?`, `title?`, `participants?[]`, `keep_open?` |
| `team_members` | `action: status\|settings_get\|settings_set\|steer\|stop\|add\|remove\|rename`, `agent?`, `path?`, `value?`, `text?`, `name?` |
| `team_ask` | `questions[]: {question, options?[], allow_text?, recommended?}`, `title?`, `context?`, `ref?` |

Extensions become 13. Agent tools go from 31 to 38 with `tsf_checkpoints` and `tsf_code`.

### 3.7 Screens

- **Team selector [O]:** `~` opens a selector listing the agents; choosing one switches all
  three panes (that agent's list, its focused item, its chat) and the settings modal to that
  agent. The selector shows each agent's name, lane, status and open-ask count, and digits pick
  an agent **[D]**. The top bar shows the selected agent **[D]**.
- **Lead view [O]:** the lead's list shows conversations. A focused conversation fills the
  centre pane as a chat room: messages with sender, mentions highlighted, reference tags, and a
  box for the engineer to post. The one-to-one chat with the lead stays on the right.
- **Member view [O]:** unchanged from today: list, page, chat, with that member's own settings.
  Conversations a member belongs to appear under a "Conversations" group in its list **[D]**.
- **Settings [O]:** a new section "Team" with a **Collaboration** tab (key `b` **[D]**), the
  19th: engineer name and id, open and archived conversations, and the conversation prompt.
- **Asks [O]:** see 3.8.
- Hotkey `team-select`, default `` ` `` (the tilde key), editable like the others.

### 3.8 Human near the loop (asks)

**[O]** unless marked. An agent that needs a decision files an **ask**: a short questionnaire.
Asks queue up; the engineer walks through them, picks an option or types an answer, or dismisses
one with X. Answers go back to the asking agent as a message in plain language and it carries
on. A dismissed ask can be presented again on request. The agent does not wait blocked: filing
an ask ends nothing, and the answer arrives through its inbox **[D]**.

- An ask has a title, context, one or more questions with options, an optional reference to a
  page that explains the decision, the asking agent, and a status of open, answered or dismissed.
- Open asks show as cards above the message box in the lead's chat, as a count on the top bar
  and in the selector, and in a list on the Collaboration tab **[D for placement]**.
- Only the lead files asks; members raise decisions with the lead in a conversation, which keeps
  one queue for the engineer. `team.asks.membersMayAsk` (default `false`) changes that **[D]**.
- The lesson imagines being told by text or Slack that the team needs you. That is not built
  here; asks are visible in the UI and through `tsf asks` **[D]**.
- Answering and dismissing are the engineer's voice, so those two routes are parity exemptions
  of the "conversation channel" kind, like Send and Stop.

### 3.9 Ceilings [D]

The lesson shows none. A room where every message wakes every agent needs them.

| Limit | Default | What happens at the limit |
|---|---|---|
| `limits.maxTeamAgents` | 6 | adding a member is refused |
| `limits.maxConcurrentAgents` | 4 | further agents wait their turn |
| `limits.maxConversationChain` | 30 | after this many agent messages in a room with none from the engineer, the room is paused and an ask is filed: continue or stop |
| `limits.maxAgentTurnsPerHour` | 60 per agent | team-delivered turns are held until the hour rolls over; engineer messages still go through |
| `limits.maxDailySpendUsd` | 25 (existing) | now one total across all agents; cron, pulse, team delivery, subagents and images stop |

Subagents started by any agent share one semaphore (`limits.maxConcurrentSubagents`). Spend per
agent is shown in the selector and in Traces, so a runaway agent is visible.

Members with coding tools share one working folder. Nothing isolates them in this version; the
conversation prompt tells agents to say in the room what they are about to change. Per-agent git
worktrees would be the real fix and are left for later.

### 3.10 Surface

Every existing route gains `?agent=<id>`. New routes:

| Route | Purpose | Tool |
|---|---|---|
| `GET /team` | roster with status, lane, tier, spend, open asks; engineer identity; team settings | `team_read` |
| `PATCH /team` | engineer name and id, team name, conversation prompt | `team_members` rename / `tsf_settings` |
| `POST /team/members`, `PATCH/DELETE /team/members/:id` | add, rename, remove a member | `team_members` |
| `GET/POST /team/conversations` | list, create | `team_read`, `team_conversation` |
| `GET/PATCH /team/conversations/:id` | messages; rename, archive, participants | `team_read`, `team_conversation` |
| `POST /team/conversations/:id/messages` | post (as the engineer from the UI) | `team_post` |
| `GET/POST /team/asks` | list, file | `team_read`, `team_ask` |
| `POST /team/asks/:id/answer`, `POST /team/asks/:id/dismiss` | engineer's reply | exempt: conversation channel |

The lead's `steer` and `stop` use the existing `/agent/message` and `/agent/stop` with
`?agent=`; cross-agent settings use `PATCH /settings?agent=`.

- CLI: a global `--agent <id>` flag; `team [ls|add|rm]`, `convo [ls|show|post|archive]`, `asks [ls|answer|dismiss]`.
- SSE events: `team`, `conversation`, `ask`; `tsf_ui` gains `agent` (switch the selected agent) and conversation focus.
- Data in `team.db`: `conversations(id, title, participants_json, status, created_by, created_at)`,
  `conversation_messages(id, conversation_id, sender, text, mentions_json, ref_json, created_at)`,
  `conversation_reads(conversation_id, agent_id, last_read_id)`,
  `asks(id, agent_id, title, json, status, answer_json, created_at, answered_at)`.
- Traces gain an `agent` field and the kinds `conversation` and `ask`.
- Mock model: an agent mentioned in a team message posts a short reply; an agent not mentioned
  writes a "staying quiet" line and posts nothing; the lead answers "ping the team" by creating
  a room and mentioning `@team`, and "present decisions" by filing an ask.
- Skill: new `teams` cookbook; `terminology`, `models`, `operate`, `references/api.md` and
  `references/settings.md` updated; `init` creates the three blank members.

### 3.11 Lesson demos

All **[O]**; these are the acceptance script.

1. Press `~`, pick the second agent: list, page and chat all change; its Tools tab shows its own tools.
2. Ask a blank member "what's your focus?": it says it has none yet.
3. To the lead: "Ping the team in one room." A room appears and all three members answer in it.
4. "Ask them what their tools, model and theme are." Three answers in the room; the lead summarises in its own chat.
5. "Ask each to create a minimal client, server and database architecture for an image generation platform as a page. Open the conversation and keep it open." Each member writes a page in its own list; each reply carries a tag that jumps to that page.
6. Set the engineer name in Collaboration. "Archive our first conversation": it moves to archived.
7. In the room: "@lead who has the best minimal design so far?" Only the lead answers; each member's transcript shows it read the message and stayed quiet.
8. "Create a chat with member two and ask them to add detail": a two-party room; the member updates its page.
9. "Lead, drive a three-round discussion about the settings each agent wants, then have them apply it." Three rounds in the room; afterwards each member's name, tier, thinking and context settings have changed.
10. "Gather recommendations from member 2 and present the decisions we need to make." Asks appear; answer some, dismiss one with X; "present them again" brings it back.
11. In the lead's Harness tab, switch off coding tools and subagents.

### 3.12 Not specified, because the transcript does not reach it

- The "running factory": a team with a real mission working on an application. The transcript
  ends as it begins.
- Eight of the 13 Level 3 features. Only the five in 3.1 are shown.
- "Timers and triggers", mentioned once next to cron with no detail.
- Notification of asks outside the app.

If the rest of the lesson becomes available, this part should be revised before it is built.

### 3.13 Done when

- [ ] Demos 1 to 11 pass on the mocked model in the smoke test.
- [ ] Two agents hold different tiers, prompts, disabled tools and themes at the same time, and a change to one does not touch the other.
- [ ] A message that mentions one member produces exactly one reply; the others record a quiet turn and post nothing.
- [ ] Five messages posted while a member is busy reach it as one turn.
- [ ] A reference tag opens the right page under the right agent.
- [ ] A lead change to a member's setting is clamped by limits, traced, and undone by `undo`.
- [ ] A member cannot change another agent's settings, add members, or enable `team-control`.
- [ ] Two agents that keep mentioning each other are paused at `maxConversationChain` and an ask is filed.
- [ ] An answered ask reaches the asking agent's inbox; a dismissed one can be presented again.
- [ ] Conversations, read marks and asks survive a restart; unread messages are delivered after boot.
- [ ] The daily cap counts all agents together.
- [ ] Every existing test passes with no `agent` parameter (lead by default), and parity passes with the new routes and tools.

### 3.14 Build order

1. **Many agents:** `Team` container, per-agent homes, `?agent=` on routes, agent field on events, selector, shared limits and spend, `xhigh`. Existing tests stay green.
2. **Conversations:** store, delivery and batching, mentions, conversation prompt, chat-room view, Collaboration tab.
3. **Lead control:** `team-control` extension, cross-agent settings, steer and stop, add and remove.
4. **Asks:** store, tool, questionnaire UI, answer path.
5. **Ceilings, mock rules, smoke test, skill and docs.**

---

## What changes in existing code

| File | Change |
|---|---|
| `shared/routes.ts`, `shared/types.ts`, `shared/defaults.ts` | new routes, `agent` parameter, 2 tabs, `team-select` hotkey, thinking level `xhigh`, new settings sections and limits, inbox source `team` |
| `server/factory.ts`, new `server/team.ts` | `Team` owns one `Factory` per agent plus the shared hub, limits, spend and semaphore |
| `server/http.ts`, `server/api.ts`, `server/hub.ts` | resolve `?agent=`; tag events with the agent |
| `server/services/` | new `checkpoints.ts`, `conversations.ts`, `asks.ts`; `settings.ts` gets `reload()`, engineer-only roots and shared limits; `cron.ts`, `small.ts` get export and import of their rows; `jobs.ts` gets kind `gate`; `traces.ts` gets the agent field and a shared daily total |
| `server/` | new `supervisor.ts`, `gate.ts`; `main.ts` exits with 75 on a restart request and reads the restart marker on boot |
| `server/services/agent.ts`, `subagents.ts` | checkpoints at run start and end; team inbox items and batching; shared semaphore |
| `harness_engineering/` | `tsf` gains `tsf_checkpoints`, `tsf_code`; new `team` and `team-control` extensions |
| `server/runtime/` | `xhigh` mapping; mock rules for team messages and asks |
| `client/src/` | store keyed by agent, selector, chat-room view, ask cards, Changes and Collaboration tabs |
| `cli/tsf.ts` | `--agent`, `checkpoints`, `code`, `team`, `convo`, `asks` |
| `tests/` | new `checkpoints.test.ts`, `gate.test.ts`, `limits.test.ts`, `team.test.ts`; smoke test gains undo and the eleven demos |
| `.claude/skills/tsf/` | `teams`, `checkpoints` cookbooks; `extensions`, `tools`, `upgrade`, `troubleshoot`, `init` and `SKILL.md` updated; `init.mjs` creates member homes |
| `package.json` | `start` runs the supervisor; `start:direct` added |

Part 3 is the largest of the three: it turns a one-agent server into a many-agent one. Step 1 of
3.14 is a refactor that touches most services' wiring and should land on its own, with the
existing tests unchanged, before any team feature is added.

## Decisions I would like confirmed before building

These are the choices that would be awkward to change later. Each has a default I will use if
you say nothing.

1. **Checkpoints depend on git being installed.** Default: yes, with the feature switching
   itself off when git is missing. The alternative is my own snapshot store, with more code and
   no diff tooling.
2. **Pages are not in checkpoints.** Default: excluded, because restoring factory configuration
   should not delete work written since.
3. **`npm start` runs the supervisor.** Default: yes. It changes what the main command does.
4. **Each agent is a full factory home under `.tsf/agents/`, in one server process.** Default:
   yes. The alternative, one server per agent, is simpler to write and much heavier to run and
   to operate.
5. **Every agent in a room takes a short turn on every burst of messages, even to stay quiet.**
   Default: yes, because the lesson shows exactly that. A cheaper variant would wake only
   mentioned agents and let the others catch up when next mentioned.
6. **The lead's catch-up cron ships disabled at 5 minutes**, where the lesson runs it every
   minute. Default: disabled; you switch it on.
7. **The lead ships without coding tools or subagents.** Default: off, as the lesson recommends,
   though its own template had them on.
8. **Only the lead files asks.** Default: yes, one queue for you.
9. **Tab keys** `k` for Changes and `b` for Collaboration. Both can be rebound in Hotkeys.
