# tsf run report — Add --month filter to expense summary

**Outcome:** ⛔ Stopped — still failing after 3 repair attempt(s): 1 of 2 checks failed: tests

Run `20261219-121153-the-summary-command-should-accept-9621` · profile `python-feature` v1 · base `625dfbd7` · branch `tsf/20261219-121153-the-summary-command-should-accept-9621`

> ⚠️ **Scripted fake agent.** Agent output and usage figures are simulated; checks, guards and git are real.

## Needs your decision

- Decide: start a new run with a sharper task, adjust the profile (limits, checks, prompts), or drop it.
- The worktree is kept for inspection: `<tmp>/tsf-home/worktrees/expense-cli-6c118bd5/20261219-121153-the-summary-command-should-accept-9621`.

## Task

The summary command should accept --month 2026-11 and only total that month.

## Plan and acceptance criteria

summary accepts --month YYYY-MM, combines with --category; invalid months are usage errors.

0. · `summary FILE --month YYYY-MM` totals only that month
1. · `--month` combines with `--category`
2. · an invalid month exits with code 2 and a message on stderr
3. · tests cover all three; pytest and ruff pass

Plan approved by **demo-script** (fake-run.ts (stands in for you)) at 12:11:53.

## Checks (run by the factory, not by an agent)

| attempt | tests    | lint | result |
| ------- | -------- | ---- | ------ |
| 1       | ✗ exit 1 | ✓    | fail   |
| 2       | ✗ exit 1 | ✓    | fail   |
| 3       | ✗ exit 1 | ✓    | fail   |
| 4       | ✗ exit 1 | ✓    | fail   |

## Repairs

- attempt 1 (after checks): 1 of 2 checks failed: tests
- attempt 2 (after checks): 1 of 2 checks failed: tests
- attempt 3 (after checks): 1 of 2 checks failed: tests

## Guardrails

- diff-guard: passed on 4 check attempt(s)
- integrity (.factory/, .claude/ in repo and worktree): no protected file changed

## Usage (simulated)

| role     | model  | calls | turns | input | output | cache read | est. $ |
| -------- | ------ | ----- | ----- | ----- | ------ | ---------- | ------ |
| foreman  | opus   | 2     | 2     | 3.0k  | 600    | 8.4k       | $0.12  |
| builder  | sonnet | 1     | 1     | 3.0k  | 600    | 8.4k       | $0.12  |
| repairer | sonnet | 3     | 3     | 3.8k  | 750    | 10.5k      | $0.15  |

**Total:** $0.39 simulated.

## Timeline

- 12:11:53 → **awaiting_answers**
- 12:11:53 answer
- 12:11:53 → **shaping**
- 12:11:53 → **plan_proposed**
- 12:11:53 approval (plan)
- 12:11:53 → **building**
- 12:11:53 → **checking**
- 12:11:53 → **repairing**
- 12:11:53 → **checking**
- 12:11:54 → **repairing**
- 12:11:54 → **checking**
- 12:11:54 → **repairing**
- 12:11:54 → **checking**
- 12:11:55 stopped: still failing after 3 repair attempt(s): 1 of 2 checks failed: tests
- 12:11:55 → **stopped**
