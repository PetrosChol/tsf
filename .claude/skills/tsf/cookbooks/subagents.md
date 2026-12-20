# subagents: one-off agents inside a budget

A subagent is a separate agent started for a single task. It gets its own model tier, thinking
level, system prompt ("specialization"), tools and budget, runs in the background, and returns
one answer. Use them to split independent work and to push cheap reading onto cheap models.

## Defaults and overrides

Defaults live in `subagents.defaults` (Settings → Subagents, `G`): tier A, thinking medium,
$0.25, 10 minutes, 4 at once. Each `subagent_run` call may override `tier`, `thinking`,
`specialization`, `tools`, `budget_usd` and `time_limit_seconds`.

## What code enforces

- **Spend.** After every model response the run's cost is recomputed as tokens × the tier's price
  in `models.stack`. At or over budget, the run is aborted (`over_budget`).
- **Time.** A timer aborts the run at its limit (`timed_out`).
- **Concurrency.** A semaphore runs at most `maxConcurrent`; the rest wait as `queued`.
- **Ceilings.** Requests above `limits.maxSubagentBudgetUsd`, `limits.maxSubagentMinutes` or
  `limits.maxConcurrentSubagents` are lowered to the limit, and the tool result says so.
- **Daily cap.** No new subagents once today's spend reaches `limits.maxDailySpendUsd`.
- **No recursion.** A subagent cannot start subagents.

Inside the run, `check_spend` and `check_time` report what is left. They inform the subagent;
they are not the enforcement.

## Flow for the factory agent

1. `subagent_run` for each part, in one turn. Each returns an id at once.
2. `subagent_read {id, wait: true}` for each to collect the answers.
3. Compare answers, then write the result (usually a page).

## Writing the task

The subagent sees only its specialization and task. A good task has three parts:

```
## Purpose
What to find out or produce, and for whom.
## Workflow
1. Concrete steps, with paths and commands.
## Definition Of Done
The exact shape of the answer: length, format, what to leave out.
```

## Look at what happened

Settings → Subagents lists runs with tier, spend bar, cost and age; opening one shows spend and
time used, specialization, task, answer and every tool call. CLI: `node cli/tsf.ts subagents`,
`subagents read <id>`. Each finished run is a `subagent` trace.
