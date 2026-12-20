// Shades: a tiny colour-palette generator. It exists as a stand-in "product" for a Tiny Software
// Factory to analyse. No dependencies: `node server.mjs`, then open http://127.0.0.1:4700
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { palette } from "./palette.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = join(root, "data");
const eventsFile = join(dataDir, "events.jsonl");
const port = Number(process.env.SHADES_PORT ?? 4700);
const TYPES = new Set(["visit", "generate", "save", "export", "signup"]);

mkdirSync(dataDir, { recursive: true });

/** Product events, one JSON object per line: {ts, user, type, mood?, format?}. */
function track(event) {
  appendFileSync(eventsFile, JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n");
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(readFileSync(join(root, "public", "index.html")));
  }
  if (req.method === "GET" && url.pathname === "/api/palette") {
    const mood = url.searchParams.get("mood") ?? "calm";
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ mood, colors: palette(mood, url.searchParams.get("seed") ?? String(Date.now())) }));
  }
  if (req.method === "POST" && url.pathname === "/api/event") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const e = JSON.parse(body);
      if (!TYPES.has(e.type) || typeof e.user !== "string") throw new Error("bad event");
      track({ user: e.user.slice(0, 40), type: e.type, ...(e.mood ? { mood: String(e.mood).slice(0, 20) } : {}), ...(e.format ? { format: String(e.format).slice(0, 10) } : {}) });
      res.writeHead(204);
      return res.end();
    } catch {
      res.writeHead(400);
      return res.end();
    }
  }
  res.writeHead(404);
  res.end();
});

server.listen(port, "127.0.0.1", () => console.log(`Shades  http://127.0.0.1:${port}`));
