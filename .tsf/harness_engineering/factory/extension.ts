import type { ExtensionDef } from "../../server/extensions.ts";

// The base layer. It contributes no tools: its job is the agent's identity, mission and
// workspace, which come from SYSTEM_PROMPT.md plus the enabled snippets (see services/prompt.ts).
const extension: ExtensionDef = {
  id: "factory",
  name: "Factory",
  description: "The agent's identity, mission and workspace, from SYSTEM_PROMPT.md, plus enabled snippets. Always on.",
  locked: true,
};

export default extension;
