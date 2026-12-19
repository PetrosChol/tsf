# tsf — tiny software factory

A small, local factory on top of Claude Code: you give direction and approvals, it does the
middle work — shape → plan (you approve) → build → deterministic checks → bounded repair →
review → report → commit (you approve). Design: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
Every decision: [`DECISIONS.md`](DECISIONS.md).

## Status

| Milestone | State |
|---|---|
| M1 core loop with a scripted fake agent | **done** — see [`docs/evidence/m1/`](docs/evidence/m1/) |
| M2 real agents (Agent SDK) + guard | **built**, verified without a model — see [`docs/evidence/m2/`](docs/evidence/m2/); first real run moved to M5 |
| M3 backend API (REST + SSE, token, approvals queue) | **done** — [`docs/API.md`](docs/API.md), [`docs/evidence/m3/`](docs/evidence/m3/) |
| M4 console UI · M5 proof · M6 liquid loop | planned |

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

## A real run (M2, terminal; your WSL machine)

Uses your Claude subscription via your existing `claude` login — never an API key.

```bash
sudo apt-get install bubblewrap socat          # once: the Bash sandbox
npm install
npm run tsf -- init-sample ~/code/expense-cli  # a fresh git repo from sample/
npm run tsf -- preflight --repo ~/code/expense-cli
npm run tsf -- run --repo ~/code/expense-cli "The summary command should accept --month 2026-11 and only total that month."
```

You answer the foreman's questions, approve the plan, approve any "needs you" command, and
approve the commit — all in the terminal (the UI replaces this in M3/M4). Ctrl-C pauses;
`npm run tsf -- resume --repo DIR RUN_ID` continues. Nothing is ever pushed.

## The API (M3), zero usage

```bash
npm run tsf -- init-sample /tmp/expense-cli
npm run tsf -- serve --repo /tmp/expense-cli --fake needs-you
```

It prints `http://127.0.0.1:7317/#token=…` plus a ready `curl` line. The console UI (M4) will
open at that URL; until then, [`docs/evidence/m3/drive.sh`](docs/evidence/m3/drive.sh) drives a
whole run with curl. Without `--fake`, the same server runs real agents on your subscription.

## Layout

```
server/src/core/     run state machine (runner.ts), schemas, profile, prompts, store, env
server/src/agent/    sdk.ts (the only Agent SDK import), fake.ts (scripted agent)
server/src/api/      hub.ts (live bus, approvals queue, background phases), app.ts (REST + SSE)
server/src/cli.ts    terminal driver (preflight, init-sample, run, resume, status, serve)
server/src/demo/     scripted fake-agent scenarios + the M1 demo
server/src/guard/    policy.ts (per-tool guard hook), diffguard.ts, integrity.ts
server/src/checks/   check runner (backend runs checks, never an agent)
server/src/git/      worktree, diff, commit-only-the-approved-diff (no push/merge code)
server/src/trace/    events.jsonl + deterministic report.md
template/.factory/   default python-feature profile + role prompts
sample/expense-cli/  the proof project, with its .factory/
docs/                architecture, UI mockup, evidence
```

## A target repo carries only

```
.factory/profile.yaml   models, limits, checks, diff-guard rules  (the liquid part)
.factory/prompts/*.md   role prompt templates
.factory/lessons.md     approved learnings (optional)
.factory/runs/          per-run trace — add to .gitignore
```
