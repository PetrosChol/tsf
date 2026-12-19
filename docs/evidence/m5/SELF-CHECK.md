# M5 self-check — the 6 success criteria

Real run: [`20261219-154221-the-summary-command-should-accept-3f02`](20261219-154221-the-summary-command-should-accept-3f02/)
on your WSL, 19 Dec 2026, profile `python-feature` v1, cap $3.00, **$0.44 estimated**
(Opus 40k tokens, Sonnet 294k mostly cache reads, Haiku 21k). From plan approval to the land
gate: 51 seconds of agent time. Two earlier runs stopped before any model ran ($0): F-018, F-019.

**verified** = seen in this real run's record · **verified (scripted)** = seen with real checks,
guards and git but a scripted agent (M1–M4 demos and tests) · **inferred** = follows from code and
tests, not observed · **untested** = not built or not exercised yet.

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | One simple command starts a run; its state is clear at a glance | **verified** | `tsf serve` + New run in the console; the header and the step strip showed each phase and "Ready — approve the commit" (your screenshots). |
| 2 | Deterministic checks and review enforce quality; failures loop back a bounded number of times, then stop with a clear report | **verified** (loop) · **verified (scripted)** (stop after 3) | `checks/attempt-1.json`: lint ✗, changelog ✗ → repair 1 of 3 → `attempt-2.json`: all ✓ → review pass. The three-strikes stop has only run with a scripted agent. |
| 3 | You approve the plan before building and the commit before anything lands; dangerous actions need you | **verified** (both gates, guard) · **verified (scripted)** ("needs you" asks) · **inferred** (no push/merge) | Plan approved 15:42:53, building after; land approved 15:49:01; commit carries `Approved-by: you via tsf console`, on `tsf/…` only. The guard refused 6 calls. No `uv add` came up, so the ask card was not exercised for real. tsf has no push or merge code. |
| 4 | An inspectable trace of every run: decisions, phases, checks, outcomes, usage cost | **verified**, with one gap | `events.jsonl` (95 events), `report.md` (timeline, checks, repairs, review, guardrails, usage by role and model), check logs per attempt. **Gap:** Bash results are not traced, only the commands, so the `uv` exit 127 is visible only in the repairer's note (P-008). |
| 5 | Specialization is a guided, approved config/prompt change; feedback becomes proposals you accept or reject | **untested** | M6. Today the profile is versioned and read-only in the console; the findings below are the first hand-written proposals. |
| 6 | Proven end to end on a small real sample, including a deliberately failing check that triggers the repair loop | **verified** | The hidden `changelog` check failed on attempt 1 and the repairer fixed it from the check's output alone; committed `ae4c1d6` after your approval. Lint also failed on attempt 1, an unplanned failure caused by F-020. |

## What the real run found (fixed or proposed)

- **F-018 / D-060** API errors arrived as "success" + `is_error` and looked like bad output. Fixed.
- **F-019 / D-063** The foreman's schema needed a top-level object. Fixed.
- **F-020 / D-064** Agents' Bash could not find `uv` (exit 127) while the checks could, so neither
  agent verified its own work. Fixed by handing the agents the checks' PATH (`CLAUDE_ENV_FILE`).
  Not yet verified on your machine.
- **F-021 / D-065** Your claude.ai connectors loaded into the builder and repairer. The guard refused
  them (none was called), but they cost context and break "no external MCP in v1". Turned off.
  Not yet verified on your machine.
- **F-022** The reviewer called the required CHANGELOG "scope creep": it is not told which checks
  ran. Proposed as P-007.
- **F-023** The builder spent 2 turns and the repairer 4 on refused commands (`uv run pytest` without
  `--frozen`, `ruff check .`, `2>/dev/null`). Proposed as P-006.
- **F-024 / D-066** The report printed UTC times while the console shows local time. Fixed.
