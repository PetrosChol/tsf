# parity: the check that keeps "one API for all" true

`npm run parity` (also part of `npm test`) runs `.tsf/tests/unit/parity.test.ts`. It fails when:

| Failure message | Meaning | Fix |
|---|---|---|
| `<route>: no agent tool` | a route (so a UI control) has no tool | add the tool in an extension and name it on the route |
| `names tool "x", which no extension provides` | the route points at a missing or renamed tool | fix the name or restore the tool |
| `routes without a handler` / `handlers without a route` | `shared/routes.ts` and `server/api.ts` disagree | add or remove the other half |
| `api("x") is not in shared/routes.ts` | client or CLI calls an undeclared route | declare the route (with its tool) |
| `calls /api directly` | a `fetch("/api/…")` outside the transport modules | use `api("<route id>")` |
| a tool listed under "agent-only" | a tool with no matching route | add the route and handler so the engineer has the same control |

## Exemptions

A route may carry `exempt` instead of `tool`, with a reason from `EXEMPT_REASONS`:

- `transport`: the event stream.
- `conversation`: send, stop and dropping a queued message. These are the engineer talking to the
  agent, not controls the agent would use on itself.

The test pins the exact list of exempt routes. Adding an exemption therefore needs two edits and
a reason a reviewer will accept. Prefer adding the tool.

## The coding tools

pi's `read`, `write`, `edit` and `bash` are the one deliberate asymmetry: the engineer has an
editor and a terminal already, so there are no routes for them.

## When you add a feature

Write the route entry first, with the tool name you intend. Run the parity check; it fails and
names what is missing. Implement until it passes. That order makes the rule hard to forget.
