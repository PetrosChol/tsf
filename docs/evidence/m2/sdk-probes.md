# M2 SDK startup probes (build container, 2026-12-19)

Goal: check that the bundled Claude Code (SDK 0.3.353 / CLI 2.1.353) accepts tsf's exact
options before any approved real run. Probe code: `SdkAgent.call()` with real `buildOptions()`.

## Probe 1 — empty HOME, auth variables removed (network NOT blocked)

```
=== foreman sandbox=required (282 ms)
status=error cost=0 error=Claude Code process exited with code 1. stderr: Error: --json-schema is not a valid JSON Schema: no schema with key or ref "https://json-schema.org/draft/2020-12/schema"

=== builder sandbox=required (509 ms)
status=error cost=0 error=Sandbox required but unavailable: sandbox is enabled but dependencies are missing: bubblewrap (bwrap) not installed, socat not installed …

=== builder sandbox=off (1497 ms)
status=budget cost=0.0108209 error=Reached maximum budget ($0.01)
   agent_init {"model":"claude-sonnet-5-5","tools":["Bash","Edit","Glob","Grep","Read","Write"],"permissionMode":"default"}
```

- Bug found: zod's draft 2020-12 JSON Schema is rejected → fixed (`jsonSchema()` emits draft-07, no `$schema`).
- `failIfUnavailable` works: no bubblewrap → the builder refuses to start.
- **Incident:** the third probe reached the model (~$0.011 estimated) although no credentials
  were passed: this cloud container's network proxy authenticates Anthropic requests itself.
  The $0.01 `maxBudgetUsd` cap stopped it after one call. Not approved by the user; recorded
  as F-011. All later probes block the network entirely.

## Probe 2 — network blackholed (proxy → 127.0.0.1:9), after the fix

```
=== foreman: status=interrupted cost=0 error=Claude Code process aborted by user
    agent_init {"model":"claude-sonnet-5-5","tools":["Glob","Grep","Read","StructuredOutput"],"permissionMode":"default"}
=== reviewer: status=interrupted cost=0 error=Claude Code process aborted by user
    agent_init {"model":"claude-sonnet-5-5","tools":["Glob","Grep","Read","StructuredOutput"],"permissionMode":"default"}
```

- Schema accepted; read-only roles get exactly Read/Grep/Glob + the harness `StructuredOutput` tool
  (which the guard allows — it would otherwise have blocked every plan and review).
- Interrupt (our 45 s timer → `abort()`) maps to `interrupted` → the runner pauses the run.
