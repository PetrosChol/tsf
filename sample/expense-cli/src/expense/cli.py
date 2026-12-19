"""Command-line entry point: `python -m expense.cli summary FILE [--category CAT]`."""

from __future__ import annotations

import argparse
import csv
import sys
from collections.abc import Sequence
from decimal import Decimal
from pathlib import Path


def load_rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def summarize(rows: list[dict[str, str]], category: str | None = None) -> Decimal:
    total = Decimal("0")
    for row in rows:
        if category is not None and row["category"] != category:
            continue
        total += Decimal(row["amount"])
    return total


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="expense")
    sub = parser.add_subparsers(dest="command", required=True)
    summary = sub.add_parser("summary", help="total the amounts in a CSV file")
    summary.add_argument("file", type=Path)
    summary.add_argument("--category", default=None)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.command == "summary":
        rows = load_rows(args.file)
        print(f"{summarize(rows, args.category):.2f}")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
