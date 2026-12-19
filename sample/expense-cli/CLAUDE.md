# expense-cli

Tiny Python CLI that totals expenses from a CSV (`date,category,amount`).
- Code: `src/expense/cli.py` (argparse, `main(argv) -> int` exit code). Tests: `tests/` (pytest, capsys).
- Run: `uv run pytest -q`, `uv run ruff check .`
- Conventions: Decimal for money; usage errors exit with code 2 and a message on stderr.
