# DECISIONS

Running log of decisions and assumptions for the tiny software factory (`tsf`).
Status: **Phase 2 — M5 proven; verification run done ($0.25): P-007 confirmed, agents' `uv` PATH still broken (F-026). Console restyled (D-071). D-072 replaces D-064. Waiting for your next verification run on WSL.**

Format: `D-NNN` decided · `A-NNN` assumption (to confirm/verify) · `Q-NNN` open question.

## Observed facts (from the repo/environment, not asked)

- F-001 Repo `PetrosChol/tsf` was empty except a Python `.gitignore`.
- F-002 The factory is designed/built in an ephemeral cloud container (Claude Code 2.1.353,
  Python 3.13, git 2.43, uv, ruff, pytest). Real runs happen on the user's machine (WSL).
- F-003 Development branch for this build: `claude/ecstatic-bohr-31f62j`.
- F-004 Docs check 2026-12-19 (code.claude.com/docs model-config, costs; support article 11145838):
  - Pro is not documented as excluded from Opus in Claude Code. A separate "Opus limit" message
    exists (costs page) without saying which plans it applies to → see A-004.
  - Aliases: `opus`, `sonnet`, `haiku`, `opusplan` (Opus in plan mode, Sonnet for execution),
    `default`. Subagent definitions accept a `model:` field.
  - `/usage` shows current-session token usage; for subscribers the dollar figure is an
    estimate, not a bill; plan limits are account-wide (shared with claude.ai/Desktop).
  - Not yet verified verbatim: `claude -p --model …` (implied, not stated) → verify in Phase 1.

## Given constraints (from the brief — Decided 2026-12-19)

- D-001 Claude Pro subscription only: no API keys, paid services, or external MCP in v1.
- D-002 Economy first: right model per role, bounded turns, no wasteful parallelism,
  warn before usage-heavy steps.
- D-003 Native Claude Code primitives only, syntax verified against code.claude.com/docs;
  no experimental features as core; never `bypassPermissions`; never `--bare`.
- D-004 Safety by mechanism: secrets denied, protected machinery not agent-editable,
  per-role write boundaries, no commit/push/merge/out-of-repo installs without approval.
- D-005 Tiny and understandable; deterministic code for known steps, agents for judgement.
- D-006 Human gates: plan approval before build; commit/merge approval before landing.
- D-007 Scheduled/proactive operation, if built, ships disabled until enabled with a budget.

## Round-one answers (Decided 2026-12-19)

- D-008 Platform: Windows + **WSL** (Linux userland), bash, Python 3.11+, git, GitHub.
  Hooks/runner are bash/Python and run inside WSL.
- D-009 First problems: small, well-defined Python feature/bugfix tasks (~one human afternoon).
  Sample project for the proof: tiny Python CLI with pytest + ruff, under `sample/`.
  Future growth (other stacks, recurring problems) must be addable as new problem
  profiles, not rebuilds (user asked for room to grow).
- D-010 Autonomy: interactive plan shaping + approval; then unattended build → check → repair;
  stops with a report. No scheduled runs in v1 (later milestone, disabled by default).
- D-011 Model tiers: **Opus for planning**, **Sonnet for build, repair, review**, **Haiku for
  mechanical summaries**. ≤3 repair attempts per run. Warn before usage-heavy steps.
- D-012 Done/review: plan acceptance criteria met + all deterministic checks pass
  (tests, lint, type checks where present) + one fresh-context read-only reviewer
  against the plan; user reads a one-page report + diff.
- D-013 Git: one branch + git worktree per run; agents never commit; only the deterministic
  runner commits to the run branch after approval; push/merge by user or with explicit OK.
- D-014 Standing approval (build phase only): Claude may commit and push factory-building work
  (planning docs and factory code) to `claude/ecstatic-bohr-31f62j`. Does not extend to
  other branches, merges, or to the factory's own runs.
- D-015 Mounting & liquid policy: copyable `.claude/` + `factory/`; prompts/roles/config
  changes proposed by user or agent, applied only after approval; hooks, permission settings
  and runner are protected (human-only edits); feedback → proposed edits to accept/reject.
- D-016 **UI is in scope**: modern, beautiful, glassmorphism, modern colours. Scope and
  delivery are open → Q-008..Q-011.

- D-017 (2026-12-19, supersedes the "folder of scripts" shape of D-015) Orchestration uses the
  **Claude Agent SDK** (formerly Claude Code SDK) with the user's **own subscription login**,
  not an API key. The SDK runs the Claude Code binary and loads project `.claude/` settings,
  so CLAUDE.md, skills, subagents, hooks and permission rules remain the liquid assets.
- D-018 (2026-12-19, supersedes Q-008, Q-009, Q-011 defaults) **The UI is the control surface**:
  chat, sidebars, run state, approvals (plan, permission prompts, commit), improvement
  proposals — all in the UI. Architecture: local backend + modern frontend (Vite).
- F-005 Docs check 2026-12-19 (agent-sdk overview/python/permissions, authentication,
  legal-and-compliance):
  - "Unless previously approved, Anthropic does not allow third party developers to offer
    claude.ai login or rate limits for their products, including agents built on the
    Claude Agent SDK."
  - "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage
    of Claude Code and the Agent SDK." / "developers may not collect, store, or intermediate
    Claude.ai credentials or session tokens."
  - SDK: `can_use_tool` callback (route approvals to UI), hooks as callbacks, permission
    rules from `.claude/settings.json`, `ResultMessage.total_cost_usd` + `model_usage`
    (estimates), `max_budget_usd` (client-side stop on estimated cost).
  - "The TypeScript SDK supports additional hook events not yet available in Python."

## Assumptions

- A-001 User runs repos inside the WSL filesystem (e.g. `~/code/...`), not `/mnt/c/...`
  (performance and file-watching are much worse across the boundary).
- A-002 Per-run "usage cost" is reported as tokens + the estimated-cost figure Claude Code
  emits, labelled as an estimate; exact % of plan limit per run is not available.
- A-003 Opus planning is used for the plan step only (short, high-leverage); the factory has an
  economy switch to plan with Sonnet when limits are tight.
- A-004 Opus may hit a separate/faster limit on Pro; if so, planning falls back to Sonnet
  automatically and the report says so. To be observed in Phase 3.

- A-005 Personal, single-user use of the Agent SDK on the user's own machine with their own
  Claude Code login is "ordinary, individual usage" and permitted. The docs do not say so
  word for word. Guardrails that keep us inside it: the app never reads, stores or
  forwards credentials (the bundled CLI uses its own login); localhost only; never hosted
  for or shared with other users as a service; anyone else who uses the template signs in
  with their own account.
- A-006 Building happens in a cloud container; tests there use a scripted fake agent.
  Real agent runs spend the user's usage and need approval (see Q-015).

## Superseded open questions (round two — UI); Q-010 still stands — proposed defaults in brackets

- Q-008 UI purpose. [Read-only "factory console": runs, current phase, checks, repairs,
  usage, items awaiting your decision, per-run report. Approvals stay in Claude Code.]
- Q-009 UI delivery. [Zero-dependency static HTML rendered by the runner from run JSON;
  served by `python -m http.server` on localhost for live refresh; opened in the Windows
  browser. No npm build, no framework.]
- Q-010 Visual direction. [Dark-first glassmorphism over a deep indigo→violet gradient,
  teal/cyan accents, green/amber/rose status colours, WCAG AA text contrast,
  respects reduced-motion; mockup shown for approval in Phase 1.]
- Q-011 Improvement proposals in the UI. [Shown read-only (diff + rationale) in v1;
  accept/reject via a Claude Code skill.]

## Open questions (round three — SDK + full UI)

- Q-012 Language. [TypeScript end-to-end: Node backend + TS Agent SDK + Vite/React frontend]
- Q-013 Shape. [An app installed once in WSL, pointed at any repo; each repo carries only
  `.factory/` (profile, prompts, run records) + `.claude/` assets]
- Q-014 Exposure. [Single user, 127.0.0.1 only, per-launch token; never hosted for others]
- Q-015 Real agent runs during the build. [Fake agent for tests; real runs only with
  approval, each capped by `max_budget_usd` and announced beforehand]
- Q-016 Chat scope. [One conversation per run with a "foreman" (Opus) that shapes the
  problem and plan; later phases stream into the same run timeline; you can interrupt]

## Round-three answers (2026-12-19)

User replied "All ready". Read as: GitHub access fixed (push then succeeded) and the defaults
for Q-012..Q-016 accepted. Recorded as decided; to be confirmed at the Phase 0 gate.

- D-019 Language: TypeScript end-to-end — Node backend, TS Agent SDK, Vite + React frontend.
- D-020 Shape: app installed once in WSL, pointed at a target repo; each repo carries
  `.factory/` (profile, prompts, plain-file run records) + `.claude/` assets.
- D-021 Exposure: single user, 127.0.0.1 only, per-launch token; never hosted for others.
- D-022 Build-time agent runs: scripted fake agent for tests; real runs only after approval,
  each announced with a `max_budget_usd` cap.
- D-023 Chat: one conversation per run with an Opus "foreman" that shapes the problem and
  plan; build/check/repair stream into the same run timeline; user can interrupt.
- D-024 Visual direction (Q-010 default): dark glassmorphism, indigo→violet gradient, cyan
  accents, green/amber/rose status, WCAG AA contrast, reduced-motion respected; mockup
  approved in Phase 1 before building UI.

## Phase 1 findings (docs check 2026-12-19)

- F-006 TS SDK `query()` options verified: model, fallbackModel, cwd, permissionMode,
  allowedTools/disallowedTools, tools, canUseTool, hooks (callbacks), settingSources, maxTurns,
  maxBudgetUsd, resume, abortController, env (replaces process.env), sandbox,
  outputFormat {type:'json_schema'}. `interrupt()` only in streaming-input mode.
- F-007 canUseTool only fires when the permission flow falls through to a prompt; PreToolUse
  hooks run first and can return allow/deny/ask/defer.
- F-008 Docs: Bash permission rules and Bash sandboxing are "not a security boundary".
  Sandbox runs on WSL2 and needs `bubblewrap` + `socat`.
- F-009 Result messages carry total_cost_usd + modelUsage (costUSD, tokens), labelled
  "client-side estimates, not authoritative billing data".

## Phase 1 proposals (pending approval) — see docs/ARCHITECTURE.md §12
- P-001 Code-driven phases, one `query()` per role (no subagents/skills in v1).
- P-002 SSE + REST; plain-file storage; Hono server; Vite + React + plain CSS tokens.
- P-003 Layered Bash safety: guard callback + bubblewrap sandbox + env scrub + token +
  integrity hashes + diff-guard.
- P-004 No push/merge code in v1; commit to a local run branch only after gate 2.
- P-005 Real runs on the user's WSL machine.

## Phase 1 approval (2026-12-19)

- D-025 User approved the architecture (docs/ARCHITECTURE.md) and the console mockup;
  P-001..P-005 are now decided. Started M1.

## M1 — built and learned (2026-12-19)

- D-026 Stack as built: npm workspaces; TypeScript 7.1; zod 4 (schemas → JSON Schema for
  SDK structured output in M2); yaml; picomatch; vitest; Biome 2.6 (code only; markdown
  excluded because its markdown formatter mangled list indentation in these docs).
- D-027 Each run snapshots its profile into `.factory/runs/<id>/profile.json`; a profile
  change mid-run never affects a running run.
- D-028 Found by the demo: Python reused stale bytecode after a same-size, same-second edit,
  so a correct repair still failed. Fix: profiles get `checkEnv` (secret-looking names are
  refused); the Python profile sets `PYTHONDONTWRITEBYTECODE=1`.
- D-029 Integrity (protected-dir fingerprints before/after each agent call) catches a
  `.factory/` edit before the diff-guard does; both layers stay, the diff-guard also covers
  locked paths, deleted tests and skip markers.
- D-030 Review "block" counts only when a blocking finding cites a valid acceptance-criterion
  index; otherwise it is recorded as ignored (review_block_ignored) and the run continues.
- D-031 Failures from checks and from review share one repair budget (default 3).
- D-032 An empty change stops the run ("nothing to check") instead of burning repairs.
- F-010 Incident: an `npx biome` call fetched and ran an unrelated npm package named
  `biome` (0.3.3) once in the build container before the real `@biomejs/biome` was
  installed. Removed from the npx cache; only project-local binaries are used since.

## M2 — real agents + guard (2026-12-19)

- D-033 Agent SDK pinned to exactly 0.3.353 (bundles Claude Code 2.1.353, ~350 MB per platform).
  `server/src/agent/sdk.ts` is the only file that imports it.
- D-034 Each role call = one `query()` with: `tools` per role (read-only roles: Read/Grep/Glob;
  builder/repairer add Edit/Write/Bash; summarizer none), `permissionMode: "default"`,
  PreToolUse hook = tsf guard (allow/deny/ask), `canUseTool` → your approver (terminal now,
  UI in M3; no approver → deny), `settingSources: ["project"]`, factory `settings` in the flag
  layer (`disableBypassPermissionsMode`, `blockReads/WritesOutsideWorkingDirectories`, secret
  deny rules), `settingsDelivery: "initialize"`, `systemPrompt` = claude_code preset + role
  template, scrubbed `env`, `maxTurns`, `maxBudgetUsd`, `outputFormat` json_schema.
- D-035 Bash sandbox is set by the app, not the profile: on, `failIfUnavailable`,
  `allowUnsandboxedCommands: false`, credential stores hidden (`preset: standard`). Profiles may
  only add `allowWrite` / `allowDomains`. `--sandbox off` is an explicit, logged opt-out.
- D-036 Guard rules: paths resolved through symlinks must stay in the worktree; secrets never
  readable; `.factory/ .claude/ .git/ .env*` + profile lockedPaths never writable; Bash = one
  plain allowlisted command (no `; & | < > \` $( ${ $VAR` or newlines), no args outside the
  worktree; profile `ask` prefixes go to you; everything else denied with the allowlist shown.
- D-037 Profile additions: `setup` (backend-run, e.g. `uv sync --frozen`), `tools.bash.allow/ask`,
  `sandbox.allowWrite/allowDomains`. Sample: `uv add/remove` are `ask`; sandbox network limited
  to pypi.org + files.pythonhosted.org so an approved add can work; `uv.lock` no longer locked.
- D-038 Role prompts are versioned files in `.factory/prompts/` (template/ + sample/); lessons.md
  HTML comments are stripped before injection.
- D-039 Terminal driver `npm run tsf -- preflight | init-sample | run | resume | status`;
  asks before spending, shows the cap, Ctrl-C interrupts → pause.
- F-011 **Incident (usage without approval):** a startup probe I described as credential-free
  made one model call (~$0.011 est.) because the build container's proxy injects auth. The
  $0.01 cap stopped it. Rule since then: probes in this container run with the network blocked.
- F-012 Found by probes/tests: (a) Claude Code rejects zod's draft 2020-12 JSON Schema → emit
  draft-07 without `$schema`; (b) structured output arrives through a harness tool named
  `StructuredOutput`, which a default-deny guard would block → explicitly allowed; (c) the
  guard normalised whitespace before checking for shell metacharacters, letting a newline
  through → now checks the raw command.
- F-013 The SDK emits `rate_limit_event` for subscription users (`rateLimitType` five_hour /
  seven_day / seven_day_opus, `utilization`, `resetsAt`). Partly supersedes A-002: tsf records
  these and shows plan utilization when the subscription reports it.
- A-007 The build container is not a valid place for real runs (hosted auth via proxy, no
  bubblewrap). Real runs happen on the user's WSL with their own `claude` login (P-005).

## M3 — backend API (2026-12-19)

- D-040 You chose to skip M2's capped real run; the first real run is M5's proof run on your WSL.
  Everything since is verified with the fake agent only.
- D-041 Hono 5.0.3 + @hono/node-server 2.1.13, pinned exactly. `server/src/api/` = `hub.ts` (the
  service between HTTP and the runner) + `app.ts` (routes). Reference: `docs/API.md`.
- D-042 Commands that start agent work return 202 and run in the background; the console follows
  one SSE stream (`hello` snapshot, then trace events, run checkpoints, asks). A reconnecting
  client starts over from `hello`: no replay protocol to get wrong.
- D-043 One working run at a time, enforced in the hub (409 otherwise). Runs waiting on you don't count.
- D-044 Starting a run requires `ackBudgetUsd` equal to the profile's run cap: the API itself
  refuses a run whose cap you weren't shown ("warn me before usage-heavy steps", by mechanism).
- D-045 Guard "asks" become a queue in the hub; the agent call waits until you answer. Pause or
  cancel denies a run's open asks so nothing hangs.
- D-046 Pause = interrupt the agent call in flight + stop before the next phase; the run pauses in
  the state it was about to run. Cancel of a working run = pause, wait, stop. A server restart
  turns runs cut off mid-phase into `paused` (recover on start).
- D-047 Token: 24 random bytes per launch, `Authorization: Bearer` only (never in a URL the server
  logs, never on disk; a test greps the repo and TSF_HOME for it). Host must be localhost
  (DNS-rebinding defence); no CORS headers.
- D-048 The fake agent now makes guarded tool calls through the REAL `decide()` and the approver,
  and can be interrupted, so the queue, guard and pause paths are tested at zero usage.
  New scenario `needs-you`; scenarios live in `server/src/demo/scenarios.ts`.
- D-049 The report now lists guard refusals and every tool approval you answered.
- F-014 A Runner method named `then` made the class "thenable" and broke every `await` of it
  (TS1320); renamed. Noted because it fails silently in plain JS.

## M4 — console UI (2026-12-19)

- D-050 `web/`: Vite 8.4.4 + React 19.3.1, plain CSS with the mockup's tokens, no UI library,
  no router (screens are state; the URL fragment carries only the token). ~2,200 lines of
  TS/TSX + ~1,000 of CSS (formatted one property per line). Larger than hoped; most is markup.
  Served by `tsf serve` from `web/dist` (`npm run build`); `npm run -w web dev` proxies /api.
- D-051 Screens: run (conversation · trace · report · diff tabs), run history, profile & prompts
  (read-only), guardrails (as enforced), improvements (empty until M6). Right column: Needs you
  (tool approvals + gate hints), usage vs cap (+ plan-window utilization when reported), changes.
- D-052 Token handling in the browser: read from `#token=…`, kept in this tab's sessionStorage,
  wiped from the address bar on load; the SSE stream uses fetch so the token stays in a header.
- D-053 Server adds `X-Frame-Options: DENY`, a strict CSP, `no-referrer`, `nosniff`: a page that
  approves commits must not be framable (clickjacking) or load foreign code.
- D-054 Starting a run in the console needs the cap checkbox; the server also requires the cap
  (D-044), so the UI cannot skip it.
- D-055 The feed, phase strip, status labels and diff parsing are pure functions over the trace,
  unit-tested against a real recorded trace (`web/src/fixtures/`). Agent text is rendered as
  React text (inline code only), never as HTML.
- D-056 E2E: `npm run build && npm run e2e` drives a full `--fake needs-you` run in Chromium via
  Playwright 1.63.0 (pinned to the browser in this image): budget confirm → answer → approve plan
  → deny a `uv add` with a reason → failing check → repair → approve commit; checks headers,
  token handling, the commit trailer, that main is untouched, and no browser errors.
- F-015 `@hono/node-server` resolved a second Hono (4.x, from the MCP SDK) while we pinned 5.0.3:
  two copies, type clash. Now Hono 4.13.27 everywhere (one copy). Supersedes D-041's version.
- F-016 This Chromium returns a Promise from `scrollIntoView()`; an expression-bodied
  `useEffect(() => el.scrollIntoView())` handed it to React as a "cleanup" and crashed the page.
  Effects now always use block bodies. Found only by the browser e2e — unit tests could not.

## M5 — proof run (2026-12-19)

- D-057 The deliberate failing check is `changelog` in the sample's profile: the change must touch
  `CHANGELOG.md` and leave a `- ` line under `## Unreleased`. The sample has no changelog, and no
  prompt, plan template or `CLAUDE.md` says so, so a first build should fail it and the repairer
  must act on the check's output alone. It is a generic house rule (not tied to the task) and is
  not in `template/`. Agents can still read `.factory/profile.yaml`; if the foreman finds the rule
  and plans for it, the first check run passes and the repair loop is not exercised. A second
  run is then needed, which is why M5 budgets 1–2 runs.
- D-058 The scripted `fix` now repairs both failures (exit code + changelog), so the fake demo,
  API tests and e2e mirror the real proof: check run #1 `✗ tests ✓ lint ✗ changelog`, then one repair.
- D-059 `docs/evidence/m5/collect.sh REPO [RUN_ID]` copies a run's record (report, trace, check
  logs, diff, plan, review) and the commit stat into `docs/evidence/m5/`, with `$HOME`
  replaced by `~`.
- F-017 No computer is attached to this cloud session (Remote Control lists no folder), so the real
  run is yours to start in your WSL terminal; this container must not make real calls (F-011).
- F-018 First real run (your WSL, 15:32): the foreman "did not fit the schema" three times in one
  minute at $0.00 and the run stopped. Cause in tsf: Claude Code ends a failed turn with
  `subtype: "success"` plus `is_error: true`, the error text in `result` and the kind
  (`authentication_failed`, `rate_limit`, `model_not_found`, …) on the assistant message. The
  adapter read only `subtype`, so the API error became "no structured output" and was retried
  blind. The M2 probes could not show this: here the network proxy authenticates every call (F-011).
- D-060 The adapter now maps `is_error`: rate limit → `usage_limit` (Opus → Sonnet fallback, else
  pause), `model_not_found` → new `model_unavailable` (same fallback, else stop), anything else →
  stop at once with the CLI's own words and a hint (e.g. "run `claude`, then /login"). The trace
  keeps the first 500 characters of any output that fails its schema.
- D-061 `CLAUDE_CONFIG_DIR` and the XDG base-dir variables now pass the env allowlist: the
  preflight looked for your login there, but agents never saw it. `CLAUDE_CODE_OAUTH_TOKEN` still
  does not pass (it is a secret): sign in with `claude` → /login, not a token variable.
- D-062 Considered and dropped: a zero-usage login probe via the SDK's `accountInfo()`. With an
  empty home and no network it still answered "Claude subscription", so it cannot prove a login.
- F-019 Second real run (15:40), now with the real reason shown thanks to D-060: `API Error: 400
  tools.4.custom.input_schema.type: Field required`. Claude Code sends the output schema as the
  input schema of its hidden StructuredOutput tool, and the API needs `type: "object"` at the top.
  The foreman's `questions | plan` union became a bare `oneOf`. Rejected before any model ran: $0.
- D-063 `jsonSchema()` merges a union of objects into one object for the wire (discriminator →
  enum, other fields optional; the zod union still validates the reply), and throws on any schema
  it cannot make an object, so a bad schema fails the tests, not a run.
- F-020 Third real run (`…154221…`) committed after one repair, $0.44 estimated. But the agents'
  Bash could not find `uv` (exit 127, per the repairer) while the backend's checks, given the same
  PATH, could. Likely cause: Claude Code's Bash builds its own PATH from your shell setup, and
  uv's installer adds `~/.local/bin` in `~/.bashrc`. Not reproducible here (no bwrap, no real calls).
- D-064 Bash roles get `CLAUDE_ENV_FILE` (documented: run before each Bash command) pointing to a
  per-call preamble `export PATH='<the checks' PATH>'`, removed after the call. Agents and checks
  now see the same tools. To verify in the next real run.
- F-021 The builder and repairer started with your claude.ai connectors (Claude Docs, Context7,
  Excalidraw). The guard's per-role tool list refused them and none was called, but they cost
  context and v1 uses no external MCP.
- D-065 Factory settings add `disableClaudeAiConnectors: true`; every call passes `mcpServers: {}`
  and `strictMcpConfig: true`. To verify in the next real run (agent_init lists the tools).
- F-022 The reviewer noted the new CHANGELOG.md as scope creep: it does not know which checks ran.
- F-023 Six tool calls were refused: the builder spent 2 turns and the repairer 4 guessing commands
  (`uv run pytest` without `--frozen`, `ruff check .`, `ls; cat … 2>/dev/null`, `~/.local/bin/uv`).
- F-024 / D-066 The report printed UTC times while the console shows local time; the report now
  uses local time and names the zone.
- F-025 `commit.txt` in the evidence carries your git author email (the collector shortens only
  `$HOME`). Your repo, your push; noted so it is a choice, not an accident.

## Proposals from the first real run (accepted by you 2026-12-19: "Apply all and re-run")

- P-006 Builder and repairer prompts list the exact Bash commands they may run (from the
  profile's `tools.bash`), so no turns are spent guessing. Does not reveal the checks.
- P-007 The reviewer prompt lists the checks the factory ran and their results, and says a change
  made to satisfy a check is in scope. The builder still is not told the checks, so the hidden
  `changelog` proof stays hidden.
- P-008 The trace records a short result for each Bash call (exit code and last 20 lines), so
  failures like F-020 show up in the trace, not only in an agent's own words.- D-067 P-006 applied: builder and repairer prompts get "Commands you can run" (the profile's
  allow and ask lists, and the one-plain-command rule). The checks stay out of their prompts; a
  test asserts the builder's prompt never mentions the changelog check.
- D-068 P-007 applied: the reviewer prompt gets "Checks already passed" (names, commands, check
  run number) and is told that a change needed only to satisfy a check is in scope.
- D-069 P-008 applied: each Bash result is traced as `tool_result` (command, failed, last 20
  lines). The report's Guardrails says "agents ran N Bash command(s), M failed" and lists the
  failures; the console feed shows a failed command as a warning.
- D-070 What the verification run must show: builder and repairer `agent_init` without any
  `mcp__` tool (D-065); `uv run --frozen …` results not failed (D-064); few or no guard refusals
  (D-067); no "scope creep" note on CHANGELOG.md (D-068); `tool_result` events (D-069); and the
  hidden changelog check still failing once, then repaired (the proof stays valid).
- D-071 Console restyled at your request after the M5 runs (your reference: a flat dark app):
  near-black flush panes split by 1px rules, a slim top bar (brand, repo, profile, mode, live),
  one crimson accent reserved for "needs you" and primary actions, muted status colors, no glass,
  blur or gradients. Supersedes the glassmorphism of D-050 and the M4 mockup; class names and
  markup mostly kept (top bar and runs pane header are new). Screenshots: `docs/evidence/m5/design/`.
  Long check commands are shown on one line, full text on hover. `SHOTS_DIR` redirects e2e shots.
- F-026 Verification run (`…161923…`, $0.25 est.): P-007 worked (no "scope creep" on CHANGELOG.md);
  the hidden check failed once and was repaired again. D-064 did NOT fix the agents' PATH: the
  repairer again got `uv: command not found` (exit 127). Cause still unknown; P-008's trace of the
  Bash results is the data to find it.

## After the verification run (2026-12-20)

- F-027 Follows F-026: all 4 agent Bash calls in that run failed the same way. The Agent SDK docs
  describe CLAUDE_ENV_FILE only next to SessionStart hooks, not as a variable a caller sets.
- D-072 (supersedes D-064; ADR-001 option A) When the guard allows or asks for a Bash command, it
  rewrites the first word to the absolute path found on tsf's own PATH (the checks' PATH) through
  PreToolUse `updatedInput`, documented in the Agent SDK hooks guide. The path never comes from the
  agent's input; the guard decides on the original command; the sandbox is unchanged. If the found
  path would need shell quoting (a space or other special character, e.g. under `/mnt/c/Program
  Files`), the command is left unchanged. The CLAUDE_ENV_FILE preamble is removed. The sample's
  CLAUDE.md now names the `--frozen` commands the allowlist accepts. The PATH is the checks' own:
  tsf's scrubbed PATH plus the profile's `checkEnv`; relative PATH entries are ignored. The guard
  event records the rewritten command (`rewritten`); `tool` and `tool_result` events keep the
  agent's original text. To watch: a repo's own `.claude/settings.json` Bash rules may not match
  the absolute path. To verify in the next real run:
  builder and repairer `tool_result` events for `uv run --frozen …` not failed, guard events carry
  `rewritten`. If uv still cannot run inside bubblewrap, ADR-001 falls back to option C.
- Considered and set aside: a backend `run_check` tool for agents (ADR-001 option B). Checks run
  unsandboxed (`checks.ts`), so it would give an agent an unsandboxed edit-and-run loop. Only with a
  sandboxed handler.
