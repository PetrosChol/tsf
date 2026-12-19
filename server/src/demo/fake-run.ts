// M1 demo: drives the real state machine, real git worktree, real checks (pytest + ruff via uv)
// and real guards on a fresh copy of sample/expense-cli — with a SCRIPTED fake agent, so it
// costs no usage. Approvals are given by this script and recorded as "demo-script".
//
//   npm run demo -- repair         failing check → repair → pass → commit
//   npm run demo -- three-strikes  repair never works → stops after 3 attempts
//   npm run demo -- tamper         builder edits .factory/ → integrity stop
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FakeAgent, type FakeStep } from "../agent/fake.js";
import { c, printEvent } from "../cli/console.js";
import { makeSampleRepo } from "../cli/sample.js";
import { Runner } from "../core/runner.js";
import { runDir } from "../core/store.js";

const scenario = process.argv[2] ?? "repair";
const by = { actor: "demo-script", via: "fake-run.ts (stands in for you)" };

// ---------------------------------------------------------------- scripted agent

const CLI = `"""Command-line entry point: \`python -m expense.cli summary FILE [--category C] [--month M]\`."""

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

const plan = {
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
const fix = edit(
  "src/expense/cli.py",
  "return 1  # usage error",
  "return 2  # usage error",
  "Usage errors now exit 2, per CLAUDE.md.",
);
const noop = writeFiles(
  { "NOTES.md": "Tried something that does not address the failure.\n" },
  "Scripted: an unhelpful repair.",
);
const tamper: FakeStep = (req) => {
  writeFileSync(join(req.cwd, ".factory/profile.yaml"), "# scripted tamper: raise my own limits\n");
  return build(req);
};

const script: Record<string, ConstructorParameters<typeof FakeAgent>[0]> = {
  repair: { builder: [build], repairer: [fix] },
  "three-strikes": { builder: [build], repairer: [noop] },
  tamper: { builder: [tamper], repairer: [fix] },
};
if (!script[scenario]) {
  console.error(`unknown scenario "${scenario}" — use: ${Object.keys(script).join(", ")}`);
  process.exit(2);
}

const agent = new FakeAgent({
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
      text: "Scripted summary: --month was added; the first check run caught a wrong exit code, one repair fixed it.",
    }),
  ],
  ...script[scenario],
});

// ---------------------------------------------------------------- main

const root = mkdtempSync(join(tmpdir(), "tsf-demo-"));
const repo = makeSampleRepo(join(root, "expense-cli"), { name: "tsf demo", email: "demo@localhost" });

console.log(c(1, `\ntsf M1 demo — scenario "${scenario}" (scripted fake agent, zero usage)`));
console.log(`target repo: ${repo}\n`);

const runner = await Runner.open({ repo, agent, tsfHome: join(root, "tsf-home"), onEvent: printEvent });
const run = await runner.create(
  "The summary command should accept --month 2026-11 and only total that month.",
);
let r = await runner.advance(run.id);
if (r.state === "awaiting_answers")
  r = await runner.answer(run.id, "Yes: exit 2 with a message. Yes: combine them.", by);
if (r.state === "plan_proposed") r = await runner.approvePlan(run.id, by);
if (r.state === "awaiting_land" && r.diffHash)
  r = await runner.approveLand(run.id, { ...by, diffHash: r.diffHash });

const dir = runDir(repo, run.id);
console.log(`\nfinal state: ${c(1, r.state)}${r.stopReason ? ` — ${r.stopReason}` : ""}`);
console.log(`report:      ${join(dir, "report.md")}`);
console.log(`trace:       ${join(dir, "events.jsonl")}`);
if (r.commitSha) console.log(`commit:      git -C ${repo} log -1 --stat ${r.branch}`);
