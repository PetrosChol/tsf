import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { ROUTES } from "../shared/routes.ts";
import type { RouteDef } from "../shared/routes.ts";
import { HANDLERS, HttpError } from "./api.ts";
import type { Factory } from "./factory.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2", ".map": "application/json",
};

const compiled = ROUTES.map((route) => ({
  route,
  regex: new RegExp("^/api" + route.path.replace(/:[a-zA-Z]+/g, "([^/]+)") + "$"),
  keys: [...route.path.matchAll(/:([a-zA-Z]+)/g)].map((m) => m[1]),
}));

function match(method: string, pathname: string): { route: RouteDef; params: Record<string, string> } | null {
  for (const c of compiled) {
    if (c.route.method !== method) continue;
    const m = c.regex.exec(pathname);
    if (m) return { route: c.route, params: Object.fromEntries(c.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body ?? null);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(data);
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new HttpError(413, "Request body too large (8MB max)");
    chunks.push(chunk);
  }
  if (!chunks.length) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body must be JSON");
  }
}

function tokenOk(header: string | undefined, token: string): boolean {
  const given = Buffer.from((header ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** HTTP API + SSE + static client. Loopback only, bearer token on every /api route. */
export function startHttp(f: Factory): Promise<Server> {
  const distDir = join(f.config.codeDir, "client", "dist");

  const server = createServer(async (req, res) => {
    try {
      // The Host header must be loopback. This stops DNS-rebinding pages from reaching the API.
      const host = (req.headers.host ?? "").replace(/:\d+$/, "");
      if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]") return json(res, 403, { error: "Forbidden host" });
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      const method = req.method ?? "GET";

      if (url.pathname.startsWith("/api/")) {
        if (!tokenOk(req.headers.authorization, f.config.token)) return json(res, 401, { error: "Missing or wrong bearer token" });
        const hit = match(method, url.pathname);
        if (!hit) return json(res, 404, { error: `No route ${method} ${url.pathname}` });
        if (hit.route.id === "events.stream") {
          const last = req.headers["last-event-id"] ?? url.searchParams.get("lastEventId");
          const lastId = last !== undefined && last !== null && last !== "" ? Number(last) : null;
          f.hub.attach(res, Number.isFinite(lastId as number) ? lastId : null, { lastEventId: f.hub.lastId(), state: f.state() });
          return;
        }
        if (hit.route.id === "images.get") {
          const img = f.images.file(hit.params.id);
          res.writeHead(200, { "Content-Type": img.mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
          return void res.end(img.data);
        }
        const handler = HANDLERS[hit.route.id];
        if (!handler) return json(res, 501, { error: `Route ${hit.route.id} has no handler` });
        const body = method === "GET" || method === "DELETE" ? undefined : await readBody(req);
        return json(res, 200, await handler({ f, params: hit.params, query: url.searchParams, body }));
      }

      if (method !== "GET" && method !== "HEAD") return json(res, 405, { error: "Method not allowed" });
      serveStatic(res, distDir, url.pathname, f);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : /^No .* (with id|named)|not found/i.test((err as Error).message) ? 404 : 400;
      if (!res.headersSent) json(res, status, { error: (err as Error).message });
      else res.end();
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(f.config.port, f.config.host, () => {
      const addr = server.address();
      if (addr && typeof addr === "object") f.config.port = addr.port;
      resolve(server);
    });
  });
}

function serveStatic(res: ServerResponse, distDir: string, pathname: string, f: Factory): void {
  const security = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" };
  if (!existsSync(join(distDir, "index.html"))) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...security });
    return void res.end("<!doctype html><title>Tiny Software Factory</title><body style='font:16px system-ui;padding:40px;background:#0b0b0d;color:#ececf1'><h1>Client not built</h1><p>The server is running. Build the client once with <code>npm run build</code> inside <code>.tsf/</code>, then reload.</p>");
  }
  const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  const file = join(distDir, rel);
  if (rel && file.startsWith(distDir + sep) && existsSync(file) && statSync(file).isFile()) {
    res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream", "Cache-Control": rel.startsWith("assets") ? "public, max-age=31536000, immutable" : "no-cache", ...security });
    return void res.end(readFileSync(file));
  }
  // The app shell. The token is handed to the page here: other origins cannot read this response.
  const boot = `<script>window.__TSF__=${JSON.stringify({ token: f.config.token }).replace(/</g, "\\u003c")}</script>`;
  const html = readFileSync(join(distDir, "index.html"), "utf8").replace("<!--TSF_BOOT-->", boot);
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...security });
  res.end(html);
}
