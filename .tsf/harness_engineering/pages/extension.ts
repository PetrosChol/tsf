import { obj } from "../../server/extensions.ts";
import type { ExtensionDef } from "../../server/extensions.ts";

const extension: ExtensionDef = {
  id: "pages",
  name: "Pages",
  description: "pages_read, pages_create, pages_update and pages_delete: the agent keeps the list of folders and pages on the left current.",
  tools: (f) => [
    {
      name: "pages_read",
      description: "With no id: the full tree of folders and pages, with their ids. With a page id: that page's html. Read a page before changing or deleting one you have not seen in this conversation.",
      parameters: obj({ id: { type: "string", description: "Page id. Leave out to list everything." } }),
      returns: "string",
      execute: ({ id }) => (id ? f.pages.html(id) : f.pages.outline()),
    },
    {
      name: "pages_create",
      description: "Make a page (title and html; it shows in the center panel) or a folder (kind \"folder\" and title; it shows in the list). `folder` places it inside a folder, by id or exact title. A new page opens on the engineer's screen unless focus is false.",
      parameters: obj(
        {
          title: { type: "string" },
          html: { type: "string", description: "Body html for a page. Self-contained: inline style and script only." },
          kind: { type: "string", enum: ["page", "folder"] },
          folder: { type: "string", description: "Parent folder id or title. Empty for top level." },
          tag: { type: "string", description: "One short label shown in the list, e.g. summary." },
          description: { type: "string", description: "One line shown under the title in the list." },
          position: { type: "number", description: "Index among siblings, 0 first. Default: last." },
          focus: { type: "boolean", description: "Open it on the engineer's screen. Default true for pages." },
        },
        ["title"],
      ),
      returns: "{ id: string; kind: string; title: string }",
      execute: (args) => {
        const n = f.pages.create(args);
        return { id: n.id, kind: n.kind, title: n.title, folder: n.parent || "(top level)" };
      },
    },
    {
      name: "pages_update",
      description: "Change a page or folder by id. Set a new title, replace the whole html, or apply `edits`: exact {find, replace} pairs, each find matching once. Move it with `folder` (\"\" is the top level), reorder with `position`, and open it with focus.",
      parameters: obj(
        {
          id: { type: "string" },
          title: { type: "string" },
          html: { type: "string", description: "Full replacement html." },
          edits: { type: "array", items: obj({ find: { type: "string" }, replace: { type: "string" } }, ["find", "replace"]), description: "Exact text replacements, applied in order." },
          folder: { type: "string" },
          position: { type: "number" },
          tag: { type: "string" },
          description: { type: "string" },
          focus: { type: "boolean" },
        },
        ["id"],
      ),
      returns: "{ id: string; title: string }",
      execute: ({ id, ...patch }) => {
        const n = f.pages.update(id, patch);
        return { id: n.id, title: n.title, folder: n.parent || "(top level)", position: n.position };
      },
    },
    {
      name: "pages_delete",
      description: "Delete a page or folder by id. Deleting a folder deletes everything inside it. This cannot be undone.",
      parameters: obj({ id: { type: "string" } }, ["id"]),
      returns: "{ deleted: number }",
      execute: ({ id }) => f.pages.remove(id),
    },
    {
      name: "components_stash",
      description: "A stash of reusable html fragments (a stat card, a table style, a header). save stores one under a name, read returns it, list shows names, delete removes it. Put {{component:name}} in page html and the fragment is inserted when the page renders.",
      parameters: obj(
        {
          action: { type: "string", enum: ["list", "read", "save", "delete"] },
          name: { type: "string", description: "Letters, digits, - and _." },
          html: { type: "string" },
          description: { type: "string" },
        },
        ["action"],
      ),
      returns: "string",
      execute: ({ action, name, html, description }) => {
        switch (action) {
          case "list":
            return f.components.list();
          case "read": {
            const c = f.components.get(name);
            if (!c) throw new Error(`No component "${name}"`);
            return c.html;
          }
          case "save":
            f.components.save(name, html, description);
            return { saved: name, use: `{{component:${name}}}` };
          case "delete":
            return f.components.remove(name);
          default:
            throw new Error("action must be list, read, save or delete");
        }
      },
    },
  ],
  prompt: (f) => {
    const d = f.settings.all().list.domain;
    return `## ${d.plural}
The list on the engineer's left holds ${d.plural.toLowerCase()} in nested folders; the selected one fills the center. You keep it current with the pages_* tools.
- A page is an html fragment shown in a sandboxed frame. It has no network access and cannot load outside files, so inline all style and script and bake the data into the html.
- The frame provides the theme as CSS variables (--bg, --panel, --panel2, --border, --text, --muted, --accent, --accentSoft, --good, --warn, --bad, --code) and a few classes: .card, .muted, .grid, .stat (with .stat-label, .stat-value, .stat-note), .tag, .btn, plus styled h1-h3, table, pre and code. Use them so pages match the app.
- A page can talk to you: a button with data-send="text" or a script calling tsf.send("text") sends that text to you as a message.
- Images you generate are referenced as tsf-image://<id> in an img src.
- Prefer exact find/replace edits over rewriting a whole page.`;
  },
};

export default extension;
