# templates

Starting points for the plan that `/tsf configure` reads.

| File | Use |
|---|---|
| `plan-template.md` | Empty outline with the eleven sections a configure plan needs. Copy it into the project's `prompts/` folder and fill it in with the in-loop agent. |

A complete worked example lives in the template repository at
`prompts/product-analytics-plan.md`: it turns the empty factory into a product analytics agent
for the bundled Shades mock app (`examples/shades/`).

## Writing a good plan

- One problem. If the one-liner needs "and", it is two factories.
- Paths and commands over descriptions: `data/events.jsonl`, `node scripts/seed.mjs`.
- Define every term the agent will count or classify.
- Write cron prompts so they stand alone; the agent that receives them has no memory of the plan.
- State the limits you approve in numbers.
- End with checks that can fail.
