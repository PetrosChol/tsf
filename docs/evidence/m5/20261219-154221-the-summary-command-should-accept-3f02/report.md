# tsf run report — Add --month YYYY-MM filter to the summary command

**Outcome:** ✅ Committed on the run branch (not pushed)
**Commit:** `ae4c1d6bd5c4` on `tsf/20261219-154221-the-summary-command-should-accept-3f02`

Run `20261219-154221-the-summary-command-should-accept-3f02` · profile `python-feature` v1 · base `fcce9128` · branch `tsf/20261219-154221-the-summary-command-should-accept-3f02`

> Usage figures are the SDK's client-side estimates, not a bill. Plan-limit bars: `/usage` in Claude Code.

## Task
The summary command should accept --month 2026-11 and only total that month.

## Summary *(written by the summarizer agent)*
The run added an optional `--month YYYY-MM` filter to the `summary` command, validated with argparse and combined with `--category` using AND, plus tests. The first attempt failed the lint and changelog checks, and the second attempt passed all checks. Six tool calls were refused by the run's guard, which allows only a fixed list of commands for each role. The reviewer flagged the new `CHANGELOG.md` as scope creep that the plan did not ask for, so you need to decide whether to keep it or drop it.

## Plan and acceptance criteria
Add an optional `--month YYYY-MM` argument to the `summary` subparser in `src/expense/cli.py` (`build_parser`). Validate it with an argparse `type=` function that requires exactly the form `YYYY-MM` (4-digit year, month 01–12, e.g. via `datetime.strptime(value, "%Y-%m")` plus a regex `^\d{4}-\d{2}$` so `2026-1` is rejected) and raises `argparse.ArgumentTypeError` otherwise. argparse then exits with code 2 and prints the message on stderr, which matches the project's convention for usage errors. Extend `summarize(rows, category=None, month=None)` so that when `month` is set it skips rows whose `row["date"][:7] != month`. The filter combines with `--category` using AND. Pass `args.month` through in `main`. Update the module docstring's usage line. Add tests in `tests/test_summary.py` that use the existing `expenses` fixture from `tests/conftest.py`. Its November rows are 8.25, 40.00 and 4.75, and its October row is 12.50.

0. ✓ `main(["summary", FILE, "--month", "2026-11"])` with the conftest fixture returns 0 and prints `53.00`
1. ✓ `main(["summary", FILE, "--month", "2026-10"])` returns 0 and prints `12.50`
2. ✓ `main(["summary", FILE, "--month", "2026-11", "--category", "food"])` returns 0 and prints `13.00`
3. ✓ `main(["summary", FILE, "--month", "2025-01"])` (no matching rows) returns 0 and prints `0.00`
4. ✓ Without `--month`, existing behaviour doesn't change: `summary FILE` prints `65.50` and `--category food` prints `25.50`
5. ✓ `--month 2026-13`, `--month 2026-1`, `--month nov` and `--month 2026/11` each raise SystemExit with code 2, print nothing to stdout, and print a stderr message containing `--month` and `YYYY-MM`
6. ✓ `summarize(rows, month="2026-11")` can be called directly and returns `Decimal("53.00")`
7. ✓ New pytest tests cover every case above, and `uv run pytest -q` and `uv run ruff check .` both pass

Plan approved by **you** (tsf console) at 14:42:53.

## Checks (run by the factory, not by an agent)

| attempt | tests | lint | changelog | result |
|---|---|---|---|---|
| 1 | ✓ | ✗ exit 1 | ✗ exit 1 | fail |
| 2 | ✓ | ✓ | ✓ | **pass** |

## Repairs
- attempt 1 (after checks): 2 of 3 checks failed: lint, changelog

## Review
- round 1: **pass**
  - [note] criterion 7: CHANGELOG.md is a new file the plan didn't ask for. It's harmless, but it's scope creep. Consider dropping it or confirming it's wanted.
  - [note] criterion 5: month_arg's regex and strptime check reject 2026-13, 2026-1, nov and 2026/11. argparse exits 2 with 'argument --month: invalid month ..., expected YYYY-MM' on stderr, so the message contains both '--month' and 'YYYY-MM'. Nothing goes to stdout.

## Guardrails
- diff-guard: passed on 2 check attempt(s)
- integrity (.factory/, .claude/ in repo and worktree): no protected file changed
- guard refused 6 tool call(s):
  - builder Bash {"command":"uv run pytest -q"} — command not on this role's allowlist. Allowed: uv run --frozen pytest | uv run --frozen ruff check | uv run --frozen ruff format | ls | git status | git diff
  - builder Bash {"command":"uv run ruff check ."} — command not on this role's allowlist. Allowed: uv run --frozen pytest | uv run --frozen ruff check | uv run --frozen ruff format | ls | git status | git diff
  - repairer Bash {"command":"ls; cat CHANGELOG.md 2>/dev/null"} — shell chaining, redirection, substitution and variables are not allowed; run one plain command
  - repairer Bash {"command":"ruff check ."} — command not on this role's allowlist. Allowed: uv run --frozen pytest | uv run --frozen ruff check | uv run --frozen ruff format | ls | git status | git diff
  - repairer Bash {"command":"python -m pytest -q"} — command not on this role's allowlist. Allowed: uv run --frozen pytest | uv run --frozen ruff check | uv run --frozen ruff format | ls | git status | git diff
  - repairer Bash {"command":"~/.local/bin/uv run --frozen ruff check ."} — argument points outside the run worktree: ~/.local/bin/uv

## Changes — diff `f378b6d65a12`
```
CHANGELOG.md          |  5 +++++
 src/expense/cli.py    | 30 +++++++++++++++++++++++++++---
 tests/test_summary.py | 43 ++++++++++++++++++++++++++++++++++++++++++-
 3 files changed, 74 insertions(+), 4 deletions(-)
```

## Usage (estimate)

| role | model | calls | turns | input | output | cache read | est. $ |
|---|---|---|---|---|---|---|---|
| foreman | opus | 1 | 6 | 17.2k | 1.6k | 22.9k | $0.16 |
| builder | sonnet | 1 | 13 | 27.5k | 3.2k | 93.0k | $0.14 |
| repairer | sonnet | 1 | 11 | 16.3k | 1.6k | 146.5k | $0.08 |
| reviewer | sonnet | 1 | 2 | 13.9k | 458 | 0 | $0.05 |
| summarizer | haiku | 1 | 1 | 10.0k | 506 | 658 | $0.00 |

**Total:** $0.44 estimated (not a bill).

## Timeline

- 14:42:39 → **plan_proposed**
- 14:42:53 approval (plan)
- 14:42:53 → **building**
- 14:43:16 → **checking**
- 14:43:18 → **repairing**
- 14:43:34 → **checking**
- 14:43:34 → **reviewing**
- 14:43:39 → **reporting**
- 14:43:44 → **awaiting_land**
- 14:49:01 approval (land)
- 14:49:01 committed
- 14:49:02 → **committed**
