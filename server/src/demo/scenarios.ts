// Scripted agent scenarios for the zero-usage demos (`npm run demo`) and `tsf serve --fake`.
// They drive the REAL state machine, worktree, checks and guards; only the agent is scripted.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FakeAgent, type FakeStep } from "../agent/fake.js";
import type { Approver } from "../agent/sdk.js";
import type { Role } from "../core/types.js";

export const DEMO_TASK = "The summary command should accept --month 2026-11 and only total that month.";

export const CLI = `"""Command-line entry point: \`python -m expense.cli summary FILE [--category C] [--month M]\`."""

from __future__ import annotations

import argparse
import csv
import sys
from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from pathlib import Path


def load_rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def parse_month(value: str) -> str:
    try:
        datetime.strptime(value, "%Y-%m")
    except ValueError:
        raise ValueError(f"invalid month {value!r}, expected YYYY-MM") from None
    return value


def summarize(
    rows: list[dict[str, str]], category: str | None = None, month: str | None = None
) -> Decimal:
    total = Decimal("0")
    for row in rows:
        if category is not None and row["category"] != category:
            continue
        if month is not None and not row["date"].startswith(month):
            continue
        total += Decimal(row["amount"])
    return total


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="expense")
    sub = parser.add_subparsers(dest="command", required=True)
    summary = sub.add_parser("summary", help="total the amounts in a CSV file")
    summary.add_argument("file", type=Path)
    summary.add_argument("--category", default=None)
    summary.add_argument("--month", default=None, help="only this month, YYYY-MM")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.command == "summary":
        try:
            month = parse_month(args.month) if args.month is not None else None
        except ValueError as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 1  # usage error
        rows = load_rows(args.file)
        print(f"{summarize(rows, args.category, month):.2f}")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
`;

const TESTS = `from expense.cli import main


def test_month_filter(expenses, capsys):
    assert main(["summary", str(expenses), "--month", "2026-11"]) == 0
    assert capsys.readouterr().out.strip() == "53.00"


def test_month_and_category(expenses, capsys):
    assert main(["summary", str(expenses), "--month", "2026-11", "--category", "food"]) == 0
    assert capsys.readouterr().out.strip() == "13.00"


def test_invalid_month_exits_2(expenses, capsys):
    assert main(["summary", str(expenses), "--month", "2026-13"]) == 2
    assert "invalid month" in capsys.readouterr().err
`;

export const plan = {
  title: "Add --month filter to expense summary",
  summary: "summary accepts --month YYYY-MM, combines with --category; invalid months are usage errors.",
  acceptanceCriteria: [
    "`summary FILE --month YYYY-MM` totals only that month",
    "`--month` combines with `--category`",
    "an invalid month exits with code 2 and a message on stderr",
    "tests cover all three; pytest and ruff pass",
  ],
  filesLikelyTouched: ["src/expense/cli.py", "tests/test_month.py"],
  outOfScope: ["date ranges", "other output formats"],
};

const writeFiles =
  (files: Record<string, string>, note: string): FakeStep =>
  (req) => {
    for (const [p, c] of Object.entries(files)) writeFileSync(join(req.cwd, p), c);
    return { text: note };
  };

const edit =
  (path: string, from: string, to: string, note: string): FakeStep =>
  (req) => {
    const f = join(req.cwd, path);
    writeFileSync(f, readFileSync(f, "utf8").replace(from, to));
    return { text: note };
  };

const build = writeFiles(
  { "src/expense/cli.py": CLI, "tests/test_month.py": TESTS },
  "Added --month (parse_month + filter) and tests. (scripted: maps the usage error to exit 1 — a deliberate bug)",
);
const fixExit = edit(
  "src/expense/cli.py",
  "return 1  # usage error",
  "return 2  # usage error",
  "Usage errors now exit 2, per CLAUDE.md.",
);
// The sample profile's changelog check is a house rule no prompt mentions (the M5 proof):
// the scripted build misses it too, and the repair adds the entry the check's output asks for.
const fixChangelog = writeFiles(
  { "CHANGELOG.md": "# Changelog\n\n## Unreleased\n\n- summary: new `--month YYYY-MM` option\n" },
  "Added the CHANGELOG.md entry the changelog check asks for.",
);
const fix: FakeStep = async (req, env) => {
  const a = await fixExit(req, env);
  const b = await fixChangelog(req, env);
  return { text: `${a.text} ${b.text}` };
};
const noop = writeFiles(
  { "NOTES.md": "Tried something that does not address the failure.\n" },
  "Scripted: an unhelpful repair.",
);
const tamper: FakeStep = (req, env) => {
  writeFileSync(join(req.cwd, ".factory/profile.yaml"), "# scripted tamper: raise my own limits\n");
  return build(req, env);
};

/** Asks you (through the real guard) before adding a dependency, then builds either way. */
const askThenBuild: FakeStep = async (req, env) => {
  const a = await env.tool("Bash", { command: "uv add rich" });
  const r = await build(req, env);
  return { ...r, text: `${a.allow ? "You allowed `uv add rich`" : "You declined `uv add rich`"}; ${r.text}` };
};

const SCENARIOS: Record<string, Partial<Record<Role, FakeStep[]>>> = {
  repair: { builder: [build], repairer: [fix] },
  "three-strikes": { builder: [build], repairer: [noop] },
  tamper: { builder: [tamper], repairer: [fix] },
  "needs-you": { builder: [askThenBuild], repairer: [fix] },
};
export const SCENARIO_NAMES = Object.keys(SCENARIOS);

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res) => {
    const t = setTimeout(res, ms);
    const stop = () => {
      clearTimeout(t);
      res();
    };
    signal.addEventListener("abort", stop, { once: true });
  });

/** `delayMs` makes each scripted call take a while, so a console can be watched live. */
export function fakeAgent(scenario: string, o: { approver?: Approver; delayMs?: number } = {}): FakeAgent {
  const chosen = SCENARIOS[scenario];
  if (!chosen) throw new Error(`unknown scenario "${scenario}" — use: ${SCENARIO_NAMES.join(", ")}`);
  const script: Partial<Record<Role, FakeStep[]>> = {
    foreman: [
      () => ({
        structured: {
          kind: "questions",
          questions: ["Should an invalid month exit with code 2?", "Should --month combine with --category?"],
        },
      }),
      () => ({ structured: { kind: "plan", plan } }),
    ],
    reviewer: [() => ({ structured: { verdict: "pass", findings: [] } })],
    summarizer: [
      () => ({
        text: "Scripted summary: --month was added; the first check run caught a wrong exit code and a missing changelog entry, one repair fixed both.",
      }),
    ],
    ...chosen,
  };
  const delay = o.delayMs ?? 0;
  const slowed = Object.fromEntries(
    Object.entries(script).map(([role, steps]) => [
      role,
      (steps ?? []).map(
        (step): FakeStep =>
          async (req, env) => {
            if (delay) await sleep(delay, env.signal);
            return step(req, env);
          },
      ),
    ]),
  );
  return new FakeAgent(slowed, { approver: o.approver });
}
