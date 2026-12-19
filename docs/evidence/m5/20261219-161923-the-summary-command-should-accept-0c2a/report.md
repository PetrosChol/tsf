# tsf run report — Add --month YYYY-MM filter to the summary command

**Outcome:** ✖ Closed by you — you rejected the result: rejected from the console

Run `20261219-161923-the-summary-command-should-accept-0c2a` · profile `python-feature` v1 · base `fcce9128` · branch `tsf/20261219-161923-the-summary-command-should-accept-0c2a`

> Usage figures are the SDK's client-side estimates, not a bill. Plan-limit bars: `/usage` in Claude Code. Times are local (UTC+01:00).

## Task
The summary command should accept --month 2026-11 and only total that month.

## Summary *(written by the summarizer agent)*
The run added an optional `--month YYYY-MM` filter to the summary command, following a plan you approved. The first attempt failed the lint and changelog checks, and a repair pass followed; the second attempt passed tests, lint, and changelog, and the review round passed. The agents' own `uv run` commands failed four times with "uv: command not found," so the factory ran the checks. The run is in the Reporting state, and you need to decide whether to accept the changes to `CHANGELOG.md`, `src/expense/cli.py`, and `tests/test_summary.py`, since the facts don't record a merge step.

## Plan and acceptance criteria
Add an optional `--month` argument to the `summary` subparser in `build_parser()` (`src/expense/cli.py`). It is validated by an argparse `type=` function that accepts only `YYYY-MM` with a month from 01 to 12, matching the regex `^\d{4}-(0[1-9]|1[0-2])$`. Anything else raises `argparse.ArgumentTypeError`, so argparse prints the error to stderr and exits with code 2, as the project's convention requires. Extend `summarize(rows, category=None, month=None)` so it skips any row where `row["date"][:7] != month`, using the ISO `YYYY-MM-DD` dates already in the CSV. `main()` passes `args.month` through. `--month` and `--category` work together. A month with no matching rows prints `0.00` and exits 0. Update the module docstring to show the new flag. Add tests to `tests/test_summary.py` using the existing `expenses` fixture in `tests/conftest.py`.

0. ✓ `main(["summary", FILE, "--month", "2026-11"])` returns 0 and prints `53.00` (8.25 + 40.00 + 4.75 from the fixture)
1. ✓ `main(["summary", FILE, "--month", "2026-10"])` returns 0 and prints `12.50`
2. ✓ `main(["summary", FILE, "--month", "2026-11", "--category", "food"])` returns 0 and prints `13.00`
3. ✓ `main(["summary", FILE, "--month", "2026-12"])` (no matching rows) returns 0 and prints `0.00`
4. ✓ `main(["summary", FILE, "--month", X])` for X in `2026-13`, `2026-1`, `11-2026`, `2026/11` raises SystemExit with code 2 and writes a message containing `--month` to stderr; nothing is printed to stdout
5. ✓ The existing behaviour without `--month` is unchanged: `summary FILE` prints `65.50` and `--category food` prints `25.50`
6. ✓ New tests in `tests/test_summary.py` cover all of the above; `uv run pytest -q` and `uv run ruff check .` both pass

Plan approved by **you** (tsf console) at 16:19:46.

## Checks (run by the factory, not by an agent)

| attempt | tests | lint | changelog | result |
|---|---|---|---|---|
| 1 | ✓ | ✗ exit 1 | ✗ exit 1 | fail |
| 2 | ✓ | ✓ | ✓ | **pass** |

## Repairs
- attempt 1 (after checks): 2 of 3 checks failed: lint, changelog

## Review
- round 1: **pass**
  - [note] criterion 4: argparse formats ArgumentTypeError as 'argument --month: invalid month ...', so stderr contains '--month' and exits 2 before any stdout output. This matches the criterion.
  - [note] criterion 6: The new tests cover criteria 0-4, and the existing tests cover criterion 5. Tests and lint passed in the factory run.

## Guardrails
- diff-guard: passed on 2 check attempt(s)
- integrity (.factory/, .claude/ in repo and worktree): no protected file changed
- agents ran 4 Bash command(s), 4 failed:
  - builder `uv run --frozen pytest -q` → /bin/bash: line 2: uv: command not found
  - builder `uv run --frozen ruff check` → /bin/bash: line 2: uv: command not found
  - repairer `uv run --frozen ruff check` → /bin/bash: line 2: uv: command not found
  - repairer `uv run --frozen pytest` → /bin/bash: line 2: uv: command not found

## Changes — diff `bd9e70c8d3a4`
```
CHANGELOG.md          |  4 ++++
 src/expense/cli.py    | 26 +++++++++++++++++++++++---
 tests/test_summary.py | 33 +++++++++++++++++++++++++++++++++
 3 files changed, 60 insertions(+), 3 deletions(-)
```

## Usage (estimate)

| role | model | calls | turns | input | output | cache read | est. $ |
|---|---|---|---|---|---|---|---|
| foreman | opus | 1 | 6 | 4.4k | 1.6k | 22.2k | $0.06 |
| builder | sonnet | 1 | 12 | 21.2k | 3.0k | 49.1k | $0.11 |
| repairer | sonnet | 1 | 7 | 13.4k | 1.1k | 52.0k | $0.06 |
| reviewer | sonnet | 1 | 2 | 8.4k | 365 | 5.7k | $0.02 |
| summarizer | haiku | 1 | 1 | 6.4k | 1.1k | 3.4k | $0.00 |

**Total:** $0.25 estimated (not a bill).

## Timeline

- 16:19:43 → **plan_proposed**
- 16:19:46 approval (plan)
- 16:19:46 → **building**
- 16:20:08 → **checking**
- 16:20:10 → **repairing**
- 16:20:21 → **checking**
- 16:20:21 → **reviewing**
- 16:20:25 → **reporting**
- 16:20:31 → **awaiting_land**
- 17:41:29 land_rejected
- 17:41:29 → **closed**
