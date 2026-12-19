# tsf run report — Add --month filter to expense summary

**Outcome:** ✅ Committed on the run branch (not pushed)
**Commit:** `08686a126b67` on `tsf/20261219-121151-the-summary-command-should-accept-5076`

Run `20261219-121151-the-summary-command-should-accept-5076` · profile `python-feature` v1 · base `6a3b6e92` · branch `tsf/20261219-121151-the-summary-command-should-accept-5076`

> ⚠️ **Scripted fake agent.** Agent output and usage figures are simulated; checks, guards and git are real.

## Task

The summary command should accept --month 2026-11 and only total that month.

## Summary _(written by the summarizer agent)_

Scripted summary: --month was added; the first check run caught a wrong exit code, one repair fixed it.

## Plan and acceptance criteria

summary accepts --month YYYY-MM, combines with --category; invalid months are usage errors.

0. ✓ `summary FILE --month YYYY-MM` totals only that month
1. ✓ `--month` combines with `--category`
2. ✓ an invalid month exits with code 2 and a message on stderr
3. ✓ tests cover all three; pytest and ruff pass

Plan approved by **demo-script** (fake-run.ts (stands in for you)) at 12:11:51.

## Checks (run by the factory, not by an agent)

| attempt | tests    | lint | result   |
| ------- | -------- | ---- | -------- |
| 1       | ✗ exit 1 | ✓    | fail     |
| 2       | ✓        | ✓    | **pass** |

## Repairs

- attempt 1 (after checks): 1 of 2 checks failed: tests

## Review

- round 1: **pass** — no findings

## Guardrails

- diff-guard: passed on 2 check attempt(s)
- integrity (.factory/, .claude/ in repo and worktree): no protected file changed

## Changes — diff `76853e04004e`

```
src/expense/cli.py  | 25 ++++++++++++++++++++++---
 tests/test_month.py | 16 ++++++++++++++++
 2 files changed, 38 insertions(+), 3 deletions(-)
```

## Usage (simulated)

| role       | model  | calls | turns | input | output | cache read | est. $ |
| ---------- | ------ | ----- | ----- | ----- | ------ | ---------- | ------ |
| foreman    | opus   | 2     | 2     | 3.0k  | 600    | 8.4k       | $0.12  |
| builder    | sonnet | 1     | 1     | 3.0k  | 600    | 8.4k       | $0.12  |
| repairer   | sonnet | 1     | 1     | 1.3k  | 250    | 3.5k       | $0.05  |
| reviewer   | sonnet | 1     | 1     | 1.0k  | 200    | 2.8k       | $0.04  |
| summarizer | haiku  | 1     | 1     | 50    | 10     | 140        | $0.00  |

**Total:** $0.33 simulated.

## Timeline

- 12:11:51 → **awaiting_answers**
- 12:11:51 answer
- 12:11:51 → **shaping**
- 12:11:51 → **plan_proposed**
- 12:11:51 approval (plan)
- 12:11:51 → **building**
- 12:11:51 → **checking**
- 12:11:51 → **repairing**
- 12:11:51 → **checking**
- 12:11:52 → **reviewing**
- 12:11:52 → **reporting**
- 12:11:52 → **awaiting_land**
- 12:11:52 approval (land)
- 12:11:52 committed
- 12:11:52 → **committed**
