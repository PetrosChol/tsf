# expense-cli

Tiny Python CLI that totals expenses from a CSV (`date,category,amount`).
- Code: `src/expense/cli.py` (argparse, `main(argv) -> int` exit code). Tests: `tests/` (pytest, capsys).
- Run: `uv run --frozen pytest -q`, `uv run --frozen ruff check .`
- Conventions: Decimal for money; usage errors exit with code 2 and a message on stderr.
