import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "user-preferences",
  name: "User preferences",
  description: "A small store of things the engineer wants remembered. Enabled preferences are added to the agent's prompt.",
  tools: (f) => [
    {
      name: "create_user_preference",
      description: "Remember a lasting preference of the engineer (how they like answers, pages, naming, working hours). Save it when they state one or correct you the same way twice. One preference per call, phrased as a rule you can follow.",
      parameters: obj({ text: { type: "string", description: "The preference, 500 characters at most." }, category: { type: "string", description: "e.g. style, pages, workflow. Default general." } }, ["text"]),
      returns: "{ id: number }",
      execute: ({ text, category }) => f.preferences.create(text, category),
    },
    {
      name: "read_user_preferences",
      description: "List every stored preference with its id, or one by id. Enabled ones are already in your prompt; use this to find ids before updating or deleting.",
      parameters: obj({ id: { type: "number" } }),
      returns: "object",
      execute: ({ id }) => {
        if (id === undefined) return f.preferences.list();
        const p = f.preferences.get(id);
        if (!p) throw new Error(`No preference with id ${id}`);
        return p;
      },
    },
    {
      name: "update_user_preference",
      description: "Change a stored preference by id: new text, new category, or switch it on or off with enabled.",
      parameters: obj({ id: { type: "number" }, text: { type: "string" }, category: { type: "string" }, enabled: { type: "boolean" } }, ["id"]),
      returns: "object",
      execute: ({ id, ...patch }) => f.preferences.update(id, patch),
    },
    {
      name: "delete_user_preference",
      description: "Delete a stored preference by id when the engineer withdraws it.",
      parameters: obj({ id: { type: "number" } }, ["id"]),
      returns: "{ deleted: number }",
      execute: ({ id }) => f.preferences.remove(id),
    },
  ],
  prompt: (f) => {
    const on = f.preferences.list().filter((p) => p.enabled);
    if (!on.length) return "";
    return `## The engineer's preferences\nFollow these unless a message says otherwise.\n${on.map((p) => `- [${p.category}] ${p.text}`).join("\n")}`;
  },
};

export default extension;
