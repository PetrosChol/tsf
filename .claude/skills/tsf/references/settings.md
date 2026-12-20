# Settings schema (`.tsf/settings.json`)

Stored settings are merged over the defaults at start, so a missing key means "default".
Read or write by dotted path: UI, `node cli/tsf.ts settings get|set <path> [value]`,
`PATCH /api/settings {path, value}`, or the agent's `tsf_settings`. Every write is validated;
changes apply from the agent's next model request.

| Path | Type / allowed values | Default |
|---|---|---|
| `agent.tier` | `S+` `S` `A` `B` `C` `D` | `A` |
| `agent.thinking` | `off` `low` `medium` `high` `max` | `high` |
| `agent.busyMode` | `steer` `queue` | `steer` |
| `agent.name` | string, 1–3 words, ≤ 40 chars, `""` = none | `""` |
| `models.fullNames` | boolean (show model ids instead of tier names) | `false` |
| `models.stack.<tier>` | `{provider, model, label, context, inPrice, outPrice}` | see `cookbooks/models.md` |
| `models.image` | `{provider, model}` | `openrouter` / `openai/gpt-image-2.5-sunburst` |
| `context.backgroundAt` | tokens, ≥ 1000, below `blockingAt` | `200000` |
| `context.blockingAt` | tokens, above `backgroundAt` | `502000` |
| `context.compaction` | boolean | `true` |
| `context.compactionTier` | tier | `B` |
| `context.keepRecentTokens` | tokens kept verbatim after a compaction | `20000` |
| `prompt.snippets[]` | `{id, name, text, enabled}` | three built-ins |
| `prompt.custom[]` | `{id, text}` | `[]` |
| `tools.disabled[]` | tool names switched off | `[]` |
| `tools.view` | `title` `description` `params` | `description` |
| `tools.paramsFormat` | `json` `typescript` `python` | `json` |
| `harness.<extension>.enabled` | boolean; `factory` cannot be `false` | `true` |
| `toolSummary.enabled` | boolean | `true` |
| `toolSummary.every` | `1` `2` `3` `5` `10` (calls per line) | `1` |
| `toolSummary.lines` | `1`–`5` (visible lines per summary) | `2` |
| `toolSummary.tier` | tier | `C` |
| `toolSummary.thinking` | `off` `low` `medium` `high` | `low` |
| `toolSummary.prompt` | string, ≤ 4000 chars | built-in |
| `subagents.defaults.tier` | tier | `A` |
| `subagents.defaults.thinking` | `off` `low` `medium` `high` | `medium` |
| `subagents.defaults.budgetUsd` | > 0, ≤ `limits.maxSubagentBudgetUsd` | `0.25` |
| `subagents.defaults.minutes` | > 0, ≤ `limits.maxSubagentMinutes` | `10` |
| `subagents.defaults.maxConcurrent` | integer ≥ 1, ≤ `limits.maxConcurrentSubagents` | `4` |
| `classifier.tier` | tier (the tool accepts only `C` or `D`) | `D` |
| `pulse.enabled` | boolean | `false` |
| `pulse.minutes` | ≥ 1 | `30` |
| `pulse.prompt` | non-empty string | built-in |
| `theme.active` | id of an existing theme | `default` |
| `animations.working` | boolean | `true` |
| `animations.crownPulse` | boolean | `false` |
| `navbars.global` | `{side: left|right, mode: small|full, items[]}` | `left`, `small`, `["status"]` |
| `navbars.agent` | same shape | `small`, `[]` |
| `hotkeys.<action>` | combo string, unique, not `1`–`9` | see `cookbooks/hotkeys.md` |
| `ui.panels.list|page|agent` | boolean | `true` |
| `list.domain` | `{singular, plural}` | `page` / `Pages` |

Nav bar items: `status model toolCalls tokensIn tokensOut tokensTotal context cost`.

## Limits (engineer only)

The agent's `tsf_settings` refuses any `limits.*` path. Edit them in `settings.json`, through
the CLI, or through the API.

| Path | Meaning | Default |
|---|---|---|
| `limits.maxSubagentBudgetUsd` | highest budget one subagent may get | `2` |
| `limits.maxSubagentMinutes` | longest time limit for a subagent or agent job | `30` |
| `limits.maxConcurrentSubagents` | highest value for `maxConcurrent` | `8` |
| `limits.maxJobBudgetUsd` | highest budget for an agent job | `5` |
| `limits.minCronMinutes` | smallest gap between cron firings | `1` |
| `limits.maxDailySpendUsd` | when today's cost reaches it, cron, pulse, new subagents and images stop | `25` |

## Who may change what

| Actor | Rule |
|---|---|
| Engineer (UI, CLI, API) | anything valid; a value above a limit is rejected with a message to raise the limit first |
| Factory agent (tools) | anything except `limits.*` and disabling `factory`; values above a limit are lowered to it and the result says so; every change writes a `self_change` trace |

## Not in settings.json

Ports and the token (`.tsf/.env`), provider keys (`<project>/.env`), the system prompt
(`SYSTEM_PROMPT.md`), custom themes (`themes/`), cron entries, preferences and pages (database
and `data/`).
