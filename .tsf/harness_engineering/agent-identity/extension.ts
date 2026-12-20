import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "agent-identity",
  name: "Agent identity",
  description: "agent_identity: the agent can read and set its own name, shown in the agent panel, the message box and the top bar.",
  tools: (f) => [
    {
      name: "agent_identity",
      description: "Your name. read returns it. set changes it: one to three words, 40 characters at most; an empty name clears it. Set it when the engineer names you or asks you to choose a name.",
      parameters: obj({ action: { type: "string", enum: ["read", "set"] }, name: { type: "string" } }, ["action"]),
      returns: "string",
      execute: ({ action, name }) => {
        if (action === "read") return f.identity.read() || "(no name set)";
        if (action !== "set") throw new Error("action must be read or set");
        const stored = f.identity.set(name ?? "", "agent");
        return stored ? `Name set to ${stored}. It now shows in the agent panel, message box and top bar.` : "Name cleared.";
      },
    },
  ],
  prompt: (f) => {
    const name = f.identity.read();
    return name ? `## Identity\nYour name is ${name}. The engineer sees it in the app.` : "";
  },
};

export default extension;
