# models: tiers, providers, keys, thinking

The factory talks about **tiers**, not model names, so a model can be swapped without touching
prompts, settings screens or budgets.

| Tier | Meant for |
|---|---|
| S+ / S (SOTA) | hard reasoning, planning, final review |
| A / B (Workhorse) | everyday agent work; A is the default |
| C / D (Lightweight) | summaries, classification, quick reading by subagents |

## Where tiers map to models

`.tsf/settings.json` → `models.stack`. One entry per tier:

```json
"A": { "provider": "openrouter", "model": "minimax/minimax-m3.1-flash", "label": "Workhorse A",
       "context": 1000000, "inPrice": 0.15, "outPrice": 0.6 }
```

- `provider`: any provider id the pi runtime knows (`openrouter`, `anthropic`, `openai`, `google`, …).
- `model`: that provider's model id.
- `context`: window in tokens. Drives the context bar and compaction thresholds.
- `inPrice` / `outPrice`: USD per million tokens. **All cost figures and budget enforcement use
  these numbers**, so keep them true.

Before changing an entry, check the model exists and read its current price and window (the
provider's model page, or pi's catalog in `node_modules/@earendil-works/pi-ai`). Do not guess ids.

## Keys

In `<project>/.env`: `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`.
The key must match the `provider` of the tiers you use. No key at all → the mocked runtime, with
canned replies. `TSF_MOCK=1` forces the mock (tests do this).

## Who uses which tier

| Use | Setting | Default |
|---|---|---|
| The factory agent | `agent.tier`, `agent.thinking` | A, high |
| Subagents | `subagents.defaults.tier` / per call | A |
| Tool summaries | `toolSummary.tier`, `.thinking` | C, low |
| Classifier | `classifier.tier` (C or D only) | D |
| Compaction summaries | `context.compactionTier` | B |
| Images | `models.image` | `openai/gpt-image-2.5-sunburst` via OpenRouter |

Thinking levels: off, low, medium, high, max. `max` falls back to the highest level a model supports.

## Changing the tier

UI: Settings → Model (`M`) or the model picker in the nav bar. Agent: `tsf_settings set agent.tier`.
CLI: `node cli/tsf.ts settings set agent.tier S`. It applies from the next model request, even in
the middle of a run.

## Smaller windows

Compaction thresholds are clamped to the active tier's window (blocking at most 90% of it), so
switching to a 131k model does not overflow. See `references/architecture.md`, "Compaction".
