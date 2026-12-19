# tsf — Architecture proposal (Phase 1, v1)

Status: **proposed — awaiting approval. Nothing is implemented.**
Inputs: `DECISIONS.md` D-001…D-024. Docs verified 2026-12-19 against code.claude.com/docs
(agent-sdk/typescript, hooks, subagents, cost-tracking, sessions, streaming; permissions,
settings, hooks, sandboxing, sandbox-setup, sub-agents, costs). Mockup: `docs/mockup/console.html`.

---

## 0. Working backward from the end goal

> Drop it into a repo → describe a task → answer a few sharp questions → approve a plan →
> later review finished, tested work with a report (what happened, usage, decisions needed).
> It improves from feedback without silently rewriting itself. Tiny and understandable.

That sentence implies exactly these parts, and nothing else:

| Need in the goal | Part that serves it |
|---|---|
| "describe … answer sharp questions … approve a plan" | **Foreman** chat (Opus) → structured plan → **plan gate** |
| "finished, tested work" | **Builder** + deterministic **checks** + bounded **repair loop** + **reviewer** |
| "a clear report … usage … decisions" | **Trace** (append-only event log) → **report** + usage from SDK result messages |
| "drop it into a repo" | App installed once; repo carries only `.factory/` (+ its own `.claude/`) |
| "improves … without silently rewriting itself" | **Feedback** → **improver** proposals → **accept/reject gate** → versioned profile |
| "understand its state at a glance" / "all control in the UI" | **Console** UI (Vite + React) over a small local **backend** |
| "dangerous actions always need me" | **Guard** (code, outside the repo) + approvals routed to the UI |

---

## 1. Big picture

```
 Windows browser ──http://127.0.0.1:7317 (per-launch token)──┐
                                                             ▼
┌──────────────────────── tsf app (installed once in WSL) ────────────────────────┐
│  web/  Vite + React console ◄── SSE events ── server/api   (REST for commands)  │
│                                                  │                               │
│  server/core   RUN STATE MACHINE (deterministic code owns sequencing + gates)    │
│      │            │             │              │               │                 │
│   agent/sdk    checks/run    git/worktree   guard/policy    trace/log            │
│   (only file   (subprocess,  (create, diff, (PreToolUse     (events.jsonl,       │
│   importing    timeouts,     commit-after-  callback, path  run.json, report)    │
│   Agent SDK)   exit codes)   approval)      + bash policy,                       │
│      │                                      integrity, diff-guard)               │
└──────┼───────────────────────────────────────────────────────────────────────────┘
       ▼ spawns bundled Claude Code binary, uses YOUR existing `claude` login
  target repo  ~/code/expense-cli
     ├─ .factory/   profile.yaml, prompts/*.md, lessons.md, runs/ (gitignored)
     ├─ .claude/    the repo's own settings.json (deny secrets), CLAUDE.md
     └─ worktree per run → ~/.tsf/worktrees/<repo>/<run-id>   (branch tsf/<slug>)
```

**Key property:** all *machinery* (state machine, guard, checks runner, git, approvals) lives in
the tsf app install directory, **outside** the repo and outside every agent's writable area.
The *liquid* parts (profile, prompts, lessons) live in the repo's `.factory/` and change only
through an approval action.

---

## 2. Run flow (the state machine)

```
DRAFT ─► SHAPING ◄──────────────┐  Foreman (Opus) asks ≤ N sharp questions, reads code
            │ proposes plan      │ "change plan"
            ▼                    │
      PLAN_PROPOSED ──[YOU]──────┘
            │ approve  (gate 1)
            ▼
        BUILDING      Builder (Sonnet) edits inside the run worktree
            ▼
        CHECKING      backend runs profile checks itself (tests, lint, types, diff-guard)
         │ pass        │ fail
         │             ▼
         │        REPAIRING (Sonnet) gets only: plan + failing output tail + diff
         │             │ attempt n ≤ 3 ──► back to CHECKING
         │             └ n = 3 still failing ──► STOPPED (report: what failed, why, options)
         ▼
        REVIEWING     Reviewer (Sonnet, fresh context, read-only): plan + diff → JSON verdict
         │ pass        │ blocking finding tied to a criterion ──► REPAIRING (same 3-attempt budget)
         ▼
        REPORTING     Summarizer (Haiku) writes the narrative; numbers come from the trace
            ▼
      AWAITING_LAND ──[YOU]── approve (gate 2) ─► COMMITTED (local run branch only)
                         └── reject + feedback ─► CLOSED (or new run seeded from feedback)

Any state ──► PAUSED  (usage limit, crash, your Interrupt) → resume from last checkpoint
Any state ──► STOPPED (guard violation, budget cap hit)    → report says exactly why
```

- **"Done" = all checks pass AND reviewer passes AND diff-guard passes.** No agent can declare done.
- Each phase is a **separate `query()` call** with its own model, tools, prompt, `maxTurns` and
  `maxBudgetUsd`. Fresh context per phase; handoff is a small file (plan.json, failure tail),
  not a transcript. This is the main usage-economy lever.
- `run.json` is rewritten after every transition (checkpoint), so a crash or a usage-limit hit
  loses at most the current phase.
- Push and merge are **not in v1 at all**. The app commits to a local run branch after gate 2;
  you push/merge from your terminal. (Removes the most irreversible action from the app.)

---

## 3. Agent roles and model tiers

| Role | Model | Tools | Can write | Bounds (defaults, tunable in profile) | Output |
|---|---|---|---|---|---|
| Foreman | `opus` → falls back to `sonnet` on Opus limit | Read, Grep, Glob | nothing | ≤3 question rounds, maxTurns 25/turn | plan via `outputFormat: json_schema` |
| Builder | `sonnet` | Read, Grep, Glob, Edit, Write, Bash (policy) | worktree minus locked paths | maxTurns 60 | change + short note |
| Repairer | `sonnet` | same as Builder | same | maxTurns 30/attempt, 3 attempts | change + note |
| Reviewer | `sonnet` | Read, Grep, Glob | nothing | maxTurns 20 | verdict JSON (schema) |
| Summarizer | `haiku` | none | nothing | maxTurns 3 | report prose |
| Improver (on demand) | `sonnet` (opus optional) | Read, Grep, Glob on `.factory/` + traces | nothing (returns patches as JSON) | maxTurns 20 | proposals JSON |

Structured outputs (`outputFormat: { type: 'json_schema', schema }`, verified) make plan, review
and proposals machine-checkable: the backend validates them; malformed → retry once → stop.

---

## 4. Claude Code primitives: what's used, what's deliberately not

| Primitive | v1 use | Why |
|---|---|---|
| Agent SDK `query()` (TS) | **core** | code-driven phases, streaming chat, `interrupt()`, `canUseTool`, hooks as callbacks, `maxBudgetUsd`, structured output, per-call `model` |
| SDK hook callbacks (`PreToolUse`) | **core** | guard logic in app code → agents cannot edit it (file-based hooks in the repo could be) |
| `canUseTool` | **core** | anything the guard marks `ask` becomes a "Needs you" card in the UI |
| `settingSources: ['project']` | yes | loads the repo's `CLAUDE.md` and `.claude/settings.json` deny rules; excludes your personal user settings for reproducible runs |
| Permission deny rules (repo `.claude/settings.json`) | yes | secrets: `Read(.env*)`, `Read(**/*.pem)`, `Read(~/.ssh/**)`, … (second layer behind the guard) |
| Bash sandbox (bubblewrap on WSL2) | yes, required for Builder/Repairer | blocks writes outside the worktree and network for commands *and the test code they run*; docs: "not a security boundary" → used as one layer, not the only one |
| Git worktrees | yes, via plain `git` in code | deterministic, no agent involvement |
| `permissionMode` | `default` only | never `bypassPermissions`; never `--bare` |
| Subagents (`.claude/agents`, `agents` option) | **not in v1** | the backend is the orchestrator; subagents would let an agent own sequencing and hide cost |
| Skills, slash commands | **not in v1** | the UI is the entry point; revisit if a role needs reusable procedures |
| MCP, plugins, scheduled runs | **not in v1** | constraint D-001 / D-007; scheduling is a later, disabled-by-default milestone |

---

## 5. Safety — by mechanism, in layers

Threat model: a well-meaning agent that goes off-track, or one steered by malicious text in the
repo (prompt injection). Goals: no secret leaks, no edits to machinery, no writes outside the
run worktree, no irreversible action without you.

1. **Tool allowlists per role** (`tools`/`allowedTools`): read-only roles physically lack Edit/Bash.
2. **Guard (`PreToolUse` callback, app code)** — deterministic, returns `deny` or `ask`:
   - Edit/Write: path must resolve (symlinks too) inside the worktree and not match
     `.factory/**`, `.claude/**`, `.git/**`, `.env*`, profile `lockedPaths` (e.g. CI, lockfiles).
   - Bash: command must match the role's allowlist in the profile (e.g. `uv run pytest`,
     `uv run ruff check`, `ls`, `git status`, `git diff`); shell chaining/redirection/subshells
     (`; && | > $( \``) → deny. Installs, network tools, git commit/push → `ask` (you decide in UI).
3. **Sandbox** for Bash (`sandbox.enabled`, `failIfUnavailable`, `allowUnsandboxedCommands:false`,
   network allowlist empty): covers the test code the agent writes and then runs.
4. **Scrubbed environment**: the SDK `env` option *replaces* the environment, so the agent
   process gets an explicit minimal env (no tokens, no `TSF_*` secrets).
5. **Approval token**: generated per launch, held only in server memory and the browser tab;
   every state-changing REST call requires it. The agent never sees it, so even a `curl` to
   localhost cannot approve anything.
6. **Deterministic post-phase checks**: integrity hashes of `.factory/` and `.claude/` (main repo
   and worktree) before/after each phase; **diff-guard** fails the run on edits to locked paths,
   deleted tests, or new `skip`/`xfail` markers. Any violation → STOPPED, never repaired.
7. **Gates in code**: the only code path that runs `git commit` requires a stored approval
   event from you for that exact diff hash. No push/merge code exists in v1.

Honest residual risk: the checks run agent-written code on your machine (same as you running
tests). The sandbox narrows this; the diff you approve shows everything that lands.

---

## 6. Memory and context

- **Repo knowledge**: the repo's own `CLAUDE.md` (yours), loaded via the project setting source.
- **Factory knowledge**: `.factory/lessons.md` — short, approved learnings ("this repo's CLI uses
  Typer; tests live in tests/cli"), appended only by accepting a proposal, injected into prompts.
- **Run memory**: per-phase handoff files in `.factory/runs/<id>/`; no phase inherits a transcript.
- **Chat continuity**: the Foreman uses SDK streaming input; its `session_id` is stored so a
  restarted server can `resume` the conversation.

## 7. Parallelism

None in v1: one run at a time, phases strictly sequential. Parallel builders are the fastest way
to burn shared Pro limits for little gain on afternoon-sized tasks. A queue lets you line up runs.

## 8. Observability

- `events.jsonl` (append-only, one line per event: phase change, tool call summary, guard
  decision, check result, approval, usage) is **the single source of truth**. The UI timeline,
  `run.json` and `report.md` are projections of it.
- Usage per phase from the SDK result message: `total_cost_usd`, `modelUsage` (per-model input,
  output, cache tokens, `costUSD`), `num_turns`, `duration_ms`. Labelled **estimate** everywhere
  (docs: "client-side estimates, not authoritative billing data"). Plan-limit bars stay in `/usage`.
- `report.md`: outcome, acceptance criteria ✓/✗, checks per attempt, repairs and why, review
  findings, files changed, usage per model, guard events, decisions waiting for you.

## 9. Specialization and the liquid loop

```
.factory/
  profile.yaml     version, models, limits (maxTurns, maxBudgetUsd per phase + run cap,
                   repair attempts), checks [{name, cmd, timeout}], bash allowlists,
                   lockedPaths, foreman question budget
  prompts/         foreman.md builder.md repairer.md reviewer.md summarizer.md improver.md
  lessons.md       approved learnings
  CHANGELOG.md     profile version history: what changed, why, which runs motivated it
  runs/            per-run traces (gitignored)
```

- **Specialize**: "New profile" in the UI → Foreman interviews you about the problem → proposes
  a complete `.factory/` → you review the diff → accept writes it as v1. Future stacks and
  recurring problems are new profiles, not rebuilds.
- **Feedback**: after each run, rate it and add a comment in the UI (stored in the trace).
- **Improve**: you click "Propose improvements" (never automatic → usage under your control).
  The Improver reads recent traces + feedback and returns ≤3 small patches, each with evidence
  (run ids) and expected effect. Accept → applied by code, version bumped, CHANGELOG entry.
  Reject → recorded with your reason so it isn't proposed again. Guardrails and the app are not
  in `.factory/` and cannot be proposed.
- You can also edit prompts directly in the UI; saving is the same versioned change.

## 10. Usage profile (estimates — to be measured in Phase 3)

| Phase | Model | Rough tokens per run (mostly cache reads) |
|---|---|---|
| Shape + plan | Opus | 30–80k |
| Build | Sonnet | 150–400k |
| Each repair | Sonnet | 50–150k |
| Review | Sonnet | 40–80k |
| Summary | Haiku | < 15k |

Typical run ≈ 300–700k tokens. I cannot convert that into "% of your 5-hour window" from the
docs; we calibrate on the first real runs. Controls: per-phase `maxBudgetUsd` + a run cap
(default to be set from the first measured run), the UI warns before starting a run when the
recent average exceeds your cap, Opus confined to shaping/planning, economy switch "plan with
Sonnet". **Building the factory in this session also spends your usage** — I keep milestones
small and stop at each checkpoint.

## 11. Tech stack

- Node 22 + TypeScript, npm workspaces (`server`, `web`) — no extra package manager.
- Server: `@anthropic-ai/claude-agent-sdk` (pinned), Hono + `@hono/node-server` (REST + SSE),
  `yaml`. Tests: vitest. Lint/format: Biome (one tool).
- Web: Vite + React + TypeScript, **plain CSS with design tokens** from the mockup (no Tailwind,
  no component library); a small markdown renderer; unified diff rendered by our own component.
- Storage: plain files (no database). Everything inspectable with `cat` and `git`.

Repo layout (this repo):

```
server/src/core/      run state machine, phases, persistence
server/src/agent/     sdk.ts (only SDK import), fake.ts (scripted agent for tests)
server/src/guard/     policy.ts (PreToolUse), integrity.ts, diffguard.ts
server/src/checks/    check runner
server/src/git/       worktree, diff, commit-after-approval
server/src/trace/     events, report
server/src/api/       REST + SSE + token
web/                  console UI
template/.factory/    default python-feature profile (copied by `tsf init`)
sample/expense-cli/   proof project
docs/                 ARCHITECTURE.md, mockup/
```

---

## 12. Real choices and my recommendations

| Choice | Options | Recommendation |
|---|---|---|
| Orchestration | **A** code-driven phases, one `query()` per role · B one long agent session with subagents · C spawn `claude -p` processes | **A** — code owns sequencing, per-phase models/budgets, fresh context; B hides cost and control; C loses streaming chat, `canUseTool`, callback hooks |
| UI transport | **SSE + REST** · WebSocket | **SSE + REST** — one-way stream + plain POSTs; simpler, debuggable with curl |
| Storage | **plain files** · SQLite | **files** — success criterion 4 (inspectable trace) for free |
| Bash safety | guard only · **guard + bubblewrap sandbox** | **both** — needs a one-time `sudo apt-get install bubblewrap socat` by you in WSL |
| Where real runs happen | **your WSL machine** · this cloud container | **your WSL** (your login, your limits, the real target); I prepare exact commands, or you attach your computer to this session via Remote Control so I can drive it |

---

## 13. Ruthless self-critique (first draft → revisions applied above)

1. **Not tiny any more.** A backend + React app can become the project. *Revision:* the core
   (state machine, guard, checks, git, trace) has zero UI dependencies and is built and proven
   first with a fake agent; the UI is a thin client limited to 5 screens (run, runs list,
   improvements, profile, guardrails); no auth system, no DB, no component library.
2. **Bash is a hole.** Deny rules on Edit don't stop `python -c` or test code from writing files
   or calling localhost — docs say Bash rules and the sandbox are "not a security boundary".
   *Revision:* layered guard + sandbox + scrubbed env + approval token never on disk +
   integrity hashes + diff-guard + commit bound to an approved diff hash. No single layer is trusted.
3. **Usage burn.** Opus chat can sprawl; repairs can loop; a reviewer re-reading the repo is
   expensive. *Revision:* question-round budget, per-phase `maxTurns` + `maxBudgetUsd`, run cap,
   handoff files not transcripts, reviewer gets plan + diff, repairer gets failure tail, improver
   only on click, no parallelism, Opus fallback to Sonnet.
4. **Agent review is weak evidence.** Same family grading itself tends to rubber-stamp.
   *Revision:* the reviewer is advisory except for blocking findings that must cite an acceptance
   criterion; deterministic checks and diff-guard are the real gate; you see the diff.
5. **Fragile dependencies (SDK churn, policy ambiguity A-005, WSL quirks).** *Revision:* SDK pinned
   and imported in exactly one file; the fake agent implements the same interface, so all
   machinery is testable at zero usage; if subscription use for the SDK ever becomes unacceptable,
   switching to an API key is one config line; the server binds 127.0.0.1 only.

What breaks first (expected): the Bash allowlist being too strict for real tasks (→ frequent
"Needs you" cards; tune per profile), and plan JSON being too rigid (→ schema kept small).
What escaped control in the draft and is now removed: push/merge from the app; automatic
improvement runs; file-based hooks inside the repo.

---

## 14. Milestones (each ends in a demo + checkpoint summary)

| # | Milestone | Demo / evidence | Your usage |
|---|---|---|---|
| M1 | **Core loop, fake agent.** State machine, checks runner, repair loop ≤3, worktree, trace, diff-guard, `sample/expense-cli`, tests | scripted run: failing check → repair → pass; and 3-strike stop with report | ~0 for runs (this session's build work only) |
| M2 | **Real agents + guard.** SDK adapter, role prompts, guard policy, sandbox config, env scrub, budgets, structured outputs | guard test suite (escape attempts blocked) with fake agent; then **one** capped real run on the sample — only with your approval | one small capped run |
| M3 | **Backend API.** REST + SSE, token, approvals, `canUseTool` → pending queue, pause/resume | API tests driving a full fake run through both gates | 0 |
| M4 | **Console UI.** Mockup → real app, 5 screens | Playwright drives a full fake run in the browser; screenshots | 0 |
| M5 | **Proof (Phase 3).** Real end-to-end run on your WSL, deliberate failing check (profile adds a check the builder prompt doesn't mention → first check fails → repairer fixes it) | real report, check logs, usage; self-check vs 6 success criteria | 1–2 real runs |
| M6 | **Liquid loop (Phase 4).** Feedback, improver, accept/reject, versioned profile, `tsf init`, new-profile wizard | specialize to your first real problem | small |
| Later | Scheduled/proactive runs — ships disabled, needs your budget to enable | — | — |
