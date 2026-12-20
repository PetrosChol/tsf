# extensions: slices of capability

The factory agent's harness is a stack of extensions. Each is one folder in
`.tsf/harness_engineering/<id>/` with an `extension.ts` that default-exports:

```ts
import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "analytics",                       // must equal the folder name
  name: "Product analytics",
  description: "One line shown in Settings → Harness.",
  tools: (f) => [ /* ToolDef[] */ ],     // optional
  prompt: (f) => `## Analytics\n...`,   // optional: added to the system prompt while enabled
};
export default extension;
```

Folders are discovered at server start. A new extension is enabled unless
`harness.<id>.enabled` is `false`. `locked: true` makes it impossible to switch off (only
`factory` is locked).

## Shipped extensions

`factory` (locked: identity and mission), `coding-tools` (pi's read, write, edit, bash), `pages`,
`images`, `tsf` (factory control), `agent-identity`, `user-preferences`, `subagents`, `jobs`,
`classifier`, `tool-summary`.

## Adding one

1. Create the folder and `extension.ts`. Start by copying a small one (`classifier`).
2. Put real logic in a **service** (`.tsf/server/services/<name>.ts`), constructed in
   `server/factory.ts`. Tools stay thin: validate, call the service, return a small result.
3. Write the prompt fragment: when to use the tools, in what order, what not to do. Two to six lines.
4. If the engineer should have the same control, add the route, handler and UI in the same change
   (`cookbooks/tools.md`).
5. Add a unit test under `.tsf/tests/unit/` that calls the tool through
   `f.extensions.call("<tool>", args)`.
6. `npm run typecheck && npm test`, restart, check Settings → Harness and Settings → Tools.

## Rules for extension code

- Only erasable TypeScript (the server runs `.ts` directly): no enums, no parameter properties,
  `import type` for types, `.ts` in import paths.
- Tool names are unique across all extensions; the server refuses to start on a duplicate.
- Anything that changes the factory on the agent's behalf goes through a service method that takes
  an `actor` and passes `"agent"`, so ceilings apply and a `self_change` trace is written.
- Never import the pi packages outside `server/runtime/`. The runtime sits behind `AgentRuntime`.

## Removing or disabling

Switch it off in Settings → Harness or set `harness.<id>.enabled` to `false`; its tools and
prompt disappear from the agent's next request. Delete the folder to remove it for good.
