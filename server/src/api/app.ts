// The HTTP surface of tsf: REST for commands, one SSE stream for everything live.
//
// Security (ARCHITECTURE §5.5): the server binds 127.0.0.1 only; every /api call except
// /api/health needs the per-launch token in `Authorization: Bearer …`. The token lives only in
// server memory and your browser tab, never on disk or in an agent's environment, so an agent
// that curls localhost can neither approve nor read anything. Requests whose Host is not
// localhost are refused (DNS-rebinding defence). No CORS headers are ever sent.
import { timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { ApiError, type Hub, type HubMessage } from "./hub.js";

export interface AppOptions {
  hub: Hub;
  token: string;
  /** The built console (web/dist). Absent → a page that says how to build it. */
  webDir?: string;
  keepAliveMs?: number;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

const Task = z.object({ task: z.string().trim().min(1).max(4000), ackBudgetUsd: z.number() });
const Text = z.object({ text: z.string().trim().min(1).max(8000) });
const Feedback = z.object({ feedback: z.string().trim().min(1).max(8000) });
const Reason = z.object({ reason: z.string().trim().max(2000).default("stopped from the console") });
const Land = z.object({ diffHash: z.string().regex(/^[0-9a-f]{64}$/) });
const AskAnswer = z.object({ allow: z.boolean(), note: z.string().max(2000).optional() });

async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let raw: unknown = {};
  const text = await c.req.text();
  if (text) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ApiError(400, "body must be JSON");
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
    );
  }
  return parsed.data;
}

function sameToken(given: string, token: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createApp({ hub, token, webDir, keepAliveMs = 15_000 }: AppOptions): Hono {
  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: err.message }, err.status);
    return c.json({ error: `internal error: ${err.message}` }, 500);
  });

  app.use("*", async (c, next) => {
    if (!LOCAL_HOSTS.has(new URL(c.req.url).hostname))
      throw new ApiError(403, "tsf only answers on localhost");
    await next();
  });

  app.use("*", async (c, next) => {
    await next();
    // The console approves commits: never let another site frame it or load it with our origin.
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    );
  });

  app.get("/api/health", (c) => c.json({ ok: true }));

  app.use("/api/*", async (c, next) => {
    const h = c.req.header("authorization") ?? "";
    if (!h.startsWith("Bearer ") || !sameToken(h.slice(7), token)) {
      throw new ApiError(401, "missing or wrong token — open the URL the tsf server printed");
    }
    await next();
  });

  // ------------------------------------------------------------ reads
  app.get("/api/state", async (c) => c.json(await hub.snapshot()));
  app.get("/api/runs", (c) => c.json(hub.runs()));
  app.get("/api/profile", async (c) => c.json(await hub.profileView()));
  app.get("/api/guardrails", async (c) => c.json(await hub.guardrails()));
  app.get("/api/runs/:id", (c) => c.json(hub.run(c.req.param("id"))));
  app.get("/api/runs/:id/events", (c) => c.json(hub.events(c.req.param("id"))));
  app.get("/api/runs/:id/report", (c) => c.text(hub.file(c.req.param("id"), "report.md")));
  app.get("/api/runs/:id/diff", (c) => c.text(hub.file(c.req.param("id"), "final.diff")));
  app.get("/api/runs/:id/checks/:n", (c) => {
    const n = Number(c.req.param("n"));
    if (!Number.isInteger(n) || n < 1) throw new ApiError(400, "attempt must be a positive integer");
    return c.json(JSON.parse(hub.file(c.req.param("id"), `checks/attempt-${n}.json`)));
  });

  // ------------------------------------------------------------ commands
  app.post("/api/runs", async (c) => {
    const { task, ackBudgetUsd } = await body(c, Task);
    return c.json(await hub.create(task, ackBudgetUsd), 202);
  });
  app.post("/api/runs/:id/answer", async (c) => {
    const { text } = await body(c, Text);
    return c.json(await hub.answer(c.req.param("id"), text), 202);
  });
  app.post("/api/runs/:id/plan/approve", async (c) => c.json(await hub.approvePlan(c.req.param("id")), 202));
  app.post("/api/runs/:id/plan/changes", async (c) => {
    const { feedback } = await body(c, Feedback);
    return c.json(await hub.requestPlanChanges(c.req.param("id"), feedback), 202);
  });
  app.post("/api/runs/:id/land/approve", async (c) => {
    const { diffHash } = await body(c, Land);
    return c.json(await hub.approveLand(c.req.param("id"), diffHash));
  });
  app.post("/api/runs/:id/land/reject", async (c) => {
    const { feedback } = await body(c, Feedback);
    return c.json(await hub.rejectLand(c.req.param("id"), feedback));
  });
  app.post("/api/runs/:id/resume", async (c) => c.json(await hub.resume(c.req.param("id")), 202));
  app.post("/api/runs/:id/pause", (c) => c.json({ pausing: hub.pause(c.req.param("id")) }, 202));
  app.post("/api/runs/:id/cancel", async (c) => {
    const { reason } = await body(c, Reason);
    return c.json(await hub.cancel(c.req.param("id"), reason));
  });
  app.post("/api/asks/:id", async (c) => {
    const { allow, note } = await body(c, AskAnswer);
    return c.json(hub.resolveAsk(c.req.param("id"), allow, note));
  });

  // ------------------------------------------------------------ live stream
  // One stream for the whole console. `hello` carries a full snapshot, so a reconnecting client
  // simply starts over from it; after that every message is a HubMessage.
  app.get("/api/stream", (c) =>
    streamSSE(c, async (stream) => {
      let seq = 0;
      const send = (event: string, data: unknown) =>
        stream.writeSSE({ event, data: JSON.stringify(data), id: String(++seq) }).catch(() => undefined);
      // Writes are chained so messages keep their order; hello always goes first.
      let chain: Promise<unknown> = hub.snapshot().then((snap) => send("hello", snap));
      const push = (event: string, data: unknown) => {
        chain = chain.then(() => send(event, data));
      };
      const unsubscribe = hub.subscribe((m: HubMessage) => push(m.type, m));
      const ping = setInterval(() => push("ping", {}), keepAliveMs);
      try {
        await new Promise<void>((resolve) => stream.onAbort(resolve));
      } finally {
        clearInterval(ping);
        unsubscribe();
      }
    }),
  );

  // ------------------------------------------------------------ console
  if (webDir && existsSync(webDir)) app.use("/*", serveStatic({ root: webDir }));
  else
    app.get("/", (c) =>
      c.html(
        "<!doctype html><title>tsf</title><p>tsf API is running, but the console is not built. Run <code>npm run build -w web</code> and reload.</p>",
      ),
    );

  return app;
}
