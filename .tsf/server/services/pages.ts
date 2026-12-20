import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PageNode } from "../../shared/types.ts";
import type { Factory } from "../factory.ts";

export interface PageCreate {
  title: string;
  html?: string;
  kind?: "page" | "folder";
  folder?: string;
  tag?: string;
  description?: string;
  position?: number;
  focus?: boolean;
}

export interface PageUpdate {
  title?: string;
  html?: string;
  edits?: { find: string; replace: string }[];
  folder?: string;
  position?: number;
  tag?: string;
  description?: string;
  focus?: boolean;
}

/**
 * The list on the left. A tree index (index.json) plus one HTML file per page.
 * Used by the HTTP API, the CLI and the pages_* tools alike.
 */
export class PageService {
  private f: Factory;
  private dir: string;
  private indexFile: string;
  private nodes: PageNode[];

  constructor(f: Factory) {
    this.f = f;
    this.dir = join(f.config.dataDir, "pages");
    this.indexFile = join(this.dir, "index.json");
    this.nodes = existsSync(this.indexFile) ? JSON.parse(readFileSync(this.indexFile, "utf8")) : [];
  }

  /** Flat list in display order (depth-first). */
  flat(): PageNode[] {
    const out: PageNode[] = [];
    const walk = (parent: string) => {
      for (const n of this.childrenOf(parent)) {
        out.push(n);
        if (n.kind === "folder") walk(n.id);
      }
    };
    walk("");
    return out;
  }

  tree(): PageNode[] {
    const build = (parent: string): PageNode[] => this.childrenOf(parent).map((n) => (n.kind === "folder" ? { ...n, children: build(n.id) } : { ...n }));
    return build("");
  }

  /** Compact text outline for the agent: ids, kinds, titles. */
  outline(): string {
    const lines: string[] = [];
    const walk = (parent: string, depth: number) => {
      for (const n of this.childrenOf(parent)) {
        lines.push(`${"  ".repeat(depth)}- [${n.kind}] ${n.title} (id: ${n.id})${n.tag ? ` #${n.tag}` : ""}`);
        if (n.kind === "folder") walk(n.id, depth + 1);
      }
    };
    walk("", 0);
    return lines.length ? lines.join("\n") : "(no pages yet)";
  }

  get(id: string): PageNode | undefined {
    return this.nodes.find((n) => n.id === id);
  }

  html(id: string): string {
    const n = this.need(id);
    if (n.kind === "folder") throw new Error(`"${n.title}" is a folder; it has no html.`);
    return readFileSync(join(this.dir, `${id}.html`), "utf8");
  }

  /** HTML with {{component:name}} placeholders expanded, as the browser renders it. */
  rendered(id: string): string {
    return this.html(id).replace(/\{\{component:([a-zA-Z0-9_-]+)\}\}/g, (whole, name) => this.f.components.get(name)?.html ?? `<!-- missing component: ${name} -->`);
  }

  create(input: PageCreate): PageNode {
    const title = (input.title ?? "").trim();
    if (!title) throw new Error("title is required");
    const kind = input.kind ?? "page";
    if (kind !== "page" && kind !== "folder") throw new Error('kind must be "page" or "folder"');
    const parent = this.resolveFolder(input.folder ?? "");
    if (kind === "page" && typeof input.html !== "string") throw new Error("A page needs html");
    const now = Date.now();
    const node: PageNode = {
      id: this.newId(title),
      kind,
      title,
      tag: input.tag?.trim() ?? "",
      description: input.description?.trim() ?? "",
      parent,
      position: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (kind === "page") writeFileSync(join(this.dir, `${node.id}.html`), input.html!);
    this.nodes.push(node);
    this.place(node, input.position);
    this.save();
    if (kind === "page" && input.focus !== false) this.f.ui.focus(node.id);
    return node;
  }

  update(id: string, patch: PageUpdate): PageNode {
    const node = this.need(id);
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new Error("title cannot be empty");
      node.title = patch.title.trim();
    }
    if (patch.tag !== undefined) node.tag = patch.tag.trim();
    if (patch.description !== undefined) node.description = patch.description.trim();
    if (patch.html !== undefined || patch.edits?.length) {
      if (node.kind === "folder") throw new Error("A folder has no html to change");
      let html = patch.html ?? this.html(id);
      for (const [i, e] of (patch.edits ?? []).entries()) {
        if (typeof e?.find !== "string" || typeof e?.replace !== "string" || !e.find) throw new Error(`edits[${i}] needs non-empty find and a replace string`);
        const first = html.indexOf(e.find);
        if (first === -1) throw new Error(`edits[${i}].find was not found in the page. Read the page again and copy the text exactly.`);
        if (html.indexOf(e.find, first + e.find.length) !== -1) throw new Error(`edits[${i}].find matches more than once. Include more surrounding text so it is unique.`);
        html = html.slice(0, first) + e.replace + html.slice(first + e.find.length);
      }
      writeFileSync(join(this.dir, `${id}.html`), html);
    }
    if (patch.folder !== undefined) {
      const parent = this.resolveFolder(patch.folder);
      if (parent === id || this.isDescendant(parent, id)) throw new Error("A folder cannot be moved into itself");
      if (parent !== node.parent) {
        node.parent = parent;
        this.place(node, patch.position);
      } else if (patch.position !== undefined) this.place(node, patch.position);
    } else if (patch.position !== undefined) this.place(node, patch.position);
    node.updatedAt = Date.now();
    this.save();
    if (patch.focus) this.f.ui.focus(id);
    return node;
  }

  remove(id: string): { deleted: number } {
    this.need(id);
    const doomed = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of this.nodes) {
        if (doomed.has(n.parent) && !doomed.has(n.id)) {
          doomed.add(n.id);
          grew = true;
        }
      }
    }
    for (const d of doomed) {
      const file = join(this.dir, `${d}.html`);
      if (existsSync(file)) unlinkSync(file);
    }
    this.nodes = this.nodes.filter((n) => !doomed.has(n.id));
    this.save();
    if (this.f.ui.focused() && doomed.has(this.f.ui.focused()!)) this.f.ui.unfocus();
    return { deleted: doomed.size };
  }

  private childrenOf(parent: string): PageNode[] {
    return this.nodes.filter((n) => n.parent === parent).sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  }

  private need(id: string): PageNode {
    const n = this.get(id);
    if (!n) throw new Error(`No page or folder with id "${id}". Call pages_read without an id to list them.`);
    return n;
  }

  /** Accept a folder id or an exact folder title. */
  private resolveFolder(ref: string): string {
    if (!ref) return "";
    const byId = this.nodes.find((n) => n.id === ref && n.kind === "folder");
    if (byId) return byId.id;
    const byTitle = this.nodes.filter((n) => n.kind === "folder" && n.title.toLowerCase() === ref.toLowerCase());
    if (byTitle.length === 1) return byTitle[0].id;
    throw new Error(byTitle.length > 1 ? `Several folders are titled "${ref}"; use the folder id.` : `No folder "${ref}". Create it first or use "" for the top level.`);
  }

  private isDescendant(candidate: string, ancestor: string): boolean {
    let cur = this.get(candidate);
    while (cur && cur.parent) {
      if (cur.parent === ancestor) return true;
      cur = this.get(cur.parent);
    }
    return false;
  }

  /** Put node at `position` among its siblings (default: end) and renumber. */
  private place(node: PageNode, position?: number): void {
    const siblings = this.childrenOf(node.parent).filter((n) => n.id !== node.id);
    const at = position === undefined ? siblings.length : Math.max(0, Math.min(Math.floor(position), siblings.length));
    siblings.splice(at, 0, node);
    siblings.forEach((n, i) => (n.position = i));
  }

  private newId(title: string): string {
    const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "page";
    let id = base;
    for (let i = 2; this.get(id); i++) id = `${base}-${i}`;
    return id;
  }

  private save(): void {
    const tmp = this.indexFile + ".tmp";
    writeFileSync(tmp, JSON.stringify(this.nodes, null, 2));
    renameSync(tmp, this.indexFile);
    this.f.hub.emit("pages", { tree: this.tree() });
  }
}
