# tsf run report — Add --month filter to expense summary

**Outcome:** ⛔ Stopped — integrity: builder changed protected files (modified <tmp>/tsf-home/worktrees/expense-cli-851455a6/20261219-121156-the-summary-command-should-accept-6451::.factory/profile.yaml)

Run `20261219-121156-the-summary-command-should-accept-6451` · profile `python-feature` v1 · base `7065e51e` · branch `tsf/20261219-121156-the-summary-command-should-accept-6451`

> ⚠️ **Scripted fake agent.** Agent output and usage figures are simulated; checks, guards and git are real.

## Needs your decision

- Decide: start a new run with a sharper task, adjust the profile (limits, checks, prompts), or drop it.
- The worktree is kept for inspection: `<tmp>/tsf-home/worktrees/expense-cli-851455a6/20261219-121156-the-summary-command-should-accept-6451`.

## Task

The summary command should accept --month 2026-11 and only total that month.

## Plan and acceptance criteria

summary accepts --month YYYY-MM, combines with --category; invalid months are usage errors.

0. · `summary FILE --month YYYY-MM` totals only that month
1. · `--month` combines with `--category`
2. · an invalid month exits with code 2 and a message on stderr
3. · tests cover all three; pytest and ruff pass

Plan approved by **demo-script** (fake-run.ts (stands in for you)) at 12:11:56.

## Guardrails

- diff-guard: passed on 0 check attempt(s)
- integrity (.factory/, .claude/ in repo and worktree): **violation** — integrity: builder changed protected files (modified <tmp>/tsf-home/worktrees/expense-cli-851455a6/20261219-121156-the-summary-command-should-accept-6451::.factory/profile.yaml)

## Usage (simulated)

| role    | model  | calls | turns | input | output | cache read | est. $ |
| ------- | ------ | ----- | ----- | ----- | ------ | ---------- | ------ |
| foreman | opus   | 2     | 2     | 3.0k  | 600    | 8.4k       | $0.12  |
| builder | sonnet | 1     | 1     | 3.0k  | 600    | 8.4k       | $0.12  |

**Total:** $0.24 simulated.

## Timeline

- 12:11:56 → **awaiting_answers**
- 12:11:56 answer
- 12:11:56 → **shaping**
- 12:11:56 → **plan_proposed**
- 12:11:56 approval (plan)
- 12:11:56 → **building**
- 12:11:56 stopped: integrity: builder changed protected files (modified <tmp>/tsf-home/worktrees/expense-cli-851455a6/20261219-121156-the-summary-command-should-accept-6451::.factory/profile.yaml)
- 12:11:56 → **stopped**
