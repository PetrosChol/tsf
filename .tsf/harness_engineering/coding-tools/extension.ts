import type { ExtensionDef } from "../../server/extensions.ts";
import { piCodingTools } from "../../server/runtime/coding-tools.ts";

const extension: ExtensionDef = {
  id: "coding-tools",
  name: "Coding tools",
  description: "pi's default tools: read, write, edit and bash, in the agent's workspace.",
  tools: (f) => piCodingTools(f.config.workspace),
  prompt: (f) => `## Workspace
Your coding tools (read, write, edit, bash) work in ${f.config.workspace}. The factory itself lives in the .tsf/ folder there; the rest is the codebase you were mounted next to. Read before you edit, and keep changes small enough to explain in one line.`,
};

export default extension;
