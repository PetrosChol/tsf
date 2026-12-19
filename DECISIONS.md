# DECISIONS

Running log of decisions and assumptions for the tiny software factory (`tsf`).
Status: **Phase 0 — round one answered; round two (UI) asked; awaiting answers.**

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

## Assumptions

- A-001 User runs repos inside the WSL filesystem (e.g. `~/code/...`), not `/mnt/c/...`
  (performance and file-watching are much worse across the boundary).
- A-002 Per-run "usage cost" is reported as tokens + the estimated-cost figure Claude Code
  emits, labelled as an estimate; exact % of plan limit per run is not available.
- A-003 Opus planning is used for the plan step only (short, high-leverage); the factory has an
  economy switch to plan with Sonnet when limits are tight.
- A-004 Opus may hit a separate/faster limit on Pro; if so, planning falls back to Sonnet
  automatically and the report says so. To be observed in Phase 3.

## Open questions (round two — UI) — proposed defaults in brackets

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
