# Plan: turn this factory into a product analytics agent for Shades

One line: turn this initialized Tiny Software Factory into a product analytics agent that watches
the Shades app's event log, keeps a small set of reports current, and tells me when a number
moves in a way I should look at.

Run with: `/tsf configure <absolute path to this file>` from the project that contains `.tsf/`.

## 1. Context

- The codebase next to the factory is **Shades**, a small palette generator (`server.mjs`,
  `palette.mjs`, `public/index.html`). Read its `README.md` first.
- Its only data source is `data/events.jsonl`: one JSON object per line with `ts`, `user`,
  `type` (`visit`, `generate`, `save`, `export`, `signup`), and for some types `mood` and `format`.
- If `data/events.jsonl` is missing, create sample data with `node scripts/seed.mjs`.
- I check in once or twice a day. Between check-ins the agent works alone.

## 2. Mission (write this into SYSTEM_PROMPT.md)

- Identity: a product analyst for Shades. Name it **Gauge**.
- The one problem: I do not look at the event log, so I miss changes in how people use Shades.
  The agent looks every day and tells me what changed, with numbers.
- Good output: short reports with real numbers, each stating the period and the comparison
  period. A chart or table beats a paragraph.
- It must never invent a number. Every figure in a report comes from a query result in the same
  turn. If the data cannot answer a question, the report says so.
- It never edits the Shades source code or the event log. It is read-only on the product.
- It stops and asks me before: changing a schedule to run more than hourly, starting more than
  three subagents at once, or deleting a report.
- Events that arrive from cron or the pulse are work orders, not conversation: do them, answer in
  one line.

## 3. The list becomes "Reports"

- Set the list domain to singular `report`, plural `Reports`.
- Create this starting structure (through the running factory, not by writing files):
  - folder **Daily**: one report per day goes here
  - folder **Weekly**: one report per week
  - folder **Investigations**: one report per question I or the agent raises
  - page **Start Here** at the top: what this factory does, the metrics it tracks with their
    definitions (below), and three buttons that message the agent:
    "Run today's numbers", "What changed this week?", "Check exports".
- Report conventions: title starts with the date (`2026-11-16 Daily numbers`), tag is one of
  `daily`, `weekly`, `investigation`, description is the headline finding in one line.

## 4. Metrics and their definitions

| Metric | Definition |
|---|---|
| Visitors | distinct `user` with a `visit` event in the period |
| Palettes generated | count of `generate` events |
| Save rate | users with a `save` ÷ visitors |
| Export rate | users with an `export` ÷ visitors |
| Signup rate | users with a `signup` ÷ visitors |
| Mood share | share of `generate` events per `mood` |
| Export formats | count of `export` events per `format` |

A day is a calendar day in the server's local time.

## 5. New harness extension: `analytics`

Create `.tsf/harness_engineering/analytics/` with a service behind it
(`.tsf/server/services/analytics.ts`) that reads `data/events.jsonl` from the workspace.
Read-only. No dependencies.

Tools:

- `analytics_query`: parameters `report` (`daily` | `funnel` | `moods` | `formats`), `days`
  (1–90, default 7), optional `end` (ISO date, default yesterday).
  - `daily`: one row per day with visitors, generates, saves, exports, signups.
  - `funnel`: visitors, then users who generated, saved, exported, signed up, with rates, for the
    period and for the period before it.
  - `moods`: generate count and share per mood.
  - `formats`: export count per format.
  Returns rows plus the period it covered and the number of events read.
- `analytics_events`: parameters `type?`, `user?`, `day?` (ISO date), `limit` (default 20,
  max 200). Returns matching raw events, newest first, and the total match count. For spot checks.

Prompt fragment for the extension: when to use each tool; always query before stating a number;
compare against the previous period of the same length; mention the event count read.

Engineer side of the same capability (parity): a route for each tool, and a **Data** tab in
Settings (hotkey `D`) that shows the `daily` table for the last 14 days and the funnel. The tab
calls the same routes. Add the hotkey action so it can be rebound.

## 6. Schedules

Create through the running factory so validation applies:

| Name | Schedule | Prompt (write it to stand alone) |
|---|---|---|
| Daily numbers | `30 8 * * *` | Query `daily` and `funnel` for yesterday against the 7 days before. Create the day's report in **Daily**. If any rate moved more than 30% against the 7-day average, put that first and open an **Investigations** report. Reply with the headline in one line. |
| Weekly review | `0 9 * * 1` | Query `daily` for 14 days, `moods` and `formats` for 7. Write the week's report in **Weekly**: what grew, what fell, one thing worth trying. Reply in one line. |

Pulse: on, every 60 minutes. Pulse prompt: check whether today's daily report exists and whether
any open investigation can be closed with new data; otherwise answer "nothing to do".

## 7. Settings

- `agent.tier`: `A`. `agent.thinking`: `medium`.
- Tool summary: every 2 calls, 2 lines, tier `C`.
- Subagent defaults: tier `C`, thinking `low`, `$0.10`, 5 minutes, 3 at once.
- Limits (I approve these): `maxDailySpendUsd` 5, `maxSubagentBudgetUsd` 0.5.
- Global nav bar, small, left: status, model, tool calls, total tokens, cost.
- Add a snippet "Numbers need a source": every number in a reply or report comes from a tool
  result in this conversation; say which query produced it.
- Leave `coding-tools` enabled (it needs `read` to look at the Shades code) but disable `write`
  and `edit`: this factory analyses, it does not change the product.

## 8. Look

Create a theme named **Swatch**: dark neutral background, soft blue accent, off-white text, easy
on the eyes for long reading. Make it the active theme.

## 9. Verification (do all of it, report results)

1. `npm run typecheck`, `npm test` (includes parity), `npm run build` in `.tsf/`: all green.
2. A unit test for the analytics service: with a small fixture event file, `daily`, `funnel`,
   `moods` and `formats` return the expected numbers; a missing file gives a clear error.
3. Start the server. `node cli/tsf.ts status` answers; `tools` lists `analytics_query` and
   `analytics_events`; `write` and `edit` show as off.
4. The list header reads "Reports"; the three folders and Start Here exist.
5. Both cron entries exist with the schedules above; the pulse is on.
6. Send the agent: "What is your mission, and what will you look at first?" and quote its reply.
7. Trigger "Daily numbers" once by hand and confirm a report appears in **Daily** (with the mock
   model the content will be canned; say so).

## 10. Out of scope

- No changes to Shades itself.
- No external services, no database server, no dashboards outside the factory.
- No alerting outside the factory (email, chat). Reports and the agent's replies are the output.

## 11. Decisions I leave to you

Chart style inside reports, exact wording of prompts, internal structure of the analytics
service, test fixture contents. Record anything else you had to decide.
