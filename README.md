# tsf — tiny software factory

A small, local factory on top of Claude Code: you give direction and approvals, it does the
middle work — shape → plan (you approve) → build → deterministic checks → bounded repair →
review → report → commit (you approve). Design: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
Every decision: [`DECISIONS.md`](DECISIONS.md).

## Status

| Milestone | State |
|---|---|
| M1 core loop with a scripted fake agent | **done** — see [`docs/evidence/m1/`](docs/evidence/m1/) |
| M2 real agents (Agent SDK) + guard | next |
| M3 backend API · M4 console UI · M5 proof · M6 liquid loop | planned |

## Try M1 (zero usage — no model is called)

Needs Node ≥ 22, git, and [uv](https://docs.astral.sh/uv/) (for the Python sample's checks).

```bash
npm install
npm run check                       # lint + typecheck + tests
npm run demo -- repair              # failing check → repair → pass → commit on a run branch
npm run demo -- three-strikes       # repair never works → stops after 3 attempts with a report
npm run demo -- tamper              # agent edits .factory/ → integrity stop
```

Each demo copies `sample/expense-cli` into a temp git repo and runs the real state machine,
real worktree, real `pytest`/`ruff` checks and real guards; only the agent is scripted.
It prints the path of `report.md` and `events.jsonl`.

## Layout

```
server/src/core/     run state machine (runner.ts), schemas, profile, prompts, store, env
server/src/agent/    fake.ts (scripted agent); sdk.ts arrives in M2
server/src/guard/    diffguard.ts (tamper check on the diff), integrity.ts (protected dirs)
server/src/checks/   check runner (backend runs checks, never an agent)
server/src/git/      worktree, diff, commit-only-the-approved-diff (no push/merge code)
server/src/trace/    events.jsonl + deterministic report.md
sample/expense-cli/  the proof project, with its .factory/profile.yaml
docs/                architecture, UI mockup, evidence
```

## A target repo carries only

```
.factory/profile.yaml   models, limits, checks, diff-guard rules  (the liquid part)
.factory/prompts/*.md   role prompt templates (optional in M1)
.factory/lessons.md     approved learnings (optional)
.factory/runs/          per-run trace — add to .gitignore
```
