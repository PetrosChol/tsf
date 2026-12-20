import type { ExtensionDef } from "../../server/extensions.ts";

// No tools. While enabled, services/summaries.ts watches the agent's tool calls and has a
// lightweight model write one line per batch for the agent panel. Its settings are under
// `toolSummary` (every, lines, tier, thinking, prompt) and the agent changes them with tsf_settings.
const extension: ExtensionDef = {
  id: "tool-summary",
  name: "Tool summary",
  description: "A fast model sums up the agent's tool calls in one line in the agent panel. Settings: toolSummary.*",
};

export default extension;
