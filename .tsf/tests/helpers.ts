import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPath, routeById } from "../shared/routes.ts";
import { Factory } from "../server/factory.ts";
import type { FactoryOptions } from "../server/factory.ts";
import { startHttp } from "../server/http.ts";

export interface TestFactory {
  f: Factory;
  home: string;
  /** Send a message as the engineer and wait until the agent is idle again. */
  say(text: string): Promise<string>;
  lastReply(): string;
  close(): Promise<void>;
  reopen(): Promise<TestFactory>;
}

/** A factory in a throwaway home directory, with the mocked model and no timers. */
export async function makeFactory(options: FactoryOptions = {}, home?: string): Promise<TestFactory> {
  const dir = home ?? mkdtempSync(join(tmpdir(), "tsf-test-"));
  const f = await Factory.create({ homeDir: dir, workspace: dir, token: "test-token", mock: true, noTimers: true, port: 0, ...options });
  const t: TestFactory = {
    f,
    home: dir,
    async say(text) {
      f.agent.enqueue({ source: "engineer", text });
      await f.agent.whenIdle();
      return t.lastReply();
    },
    lastReply() {
      const msgs = f.agent.transcript().messages.filter((m) => m.role === "assistant" && m.text);
      return msgs[msgs.length - 1]?.text ?? "";
    },
    async close() {
      await f.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    },
    async reopen() {
      await f.close();
      return makeFactory(options, dir);
    },
  };
  return t;
}

export interface TestServer extends TestFactory {
  server: Server;
  base: string;
  api<T = any>(routeId: string, opts?: { params?: Record<string, string | number>; body?: unknown; query?: Record<string, string>; token?: string | null; host?: string }): Promise<{ status: number; body: T }>;
}

export async function makeServer(options: FactoryOptions = {}): Promise<TestServer> {
  const t = await makeFactory(options);
  const server = await startHttp(t.f);
  const base = `http://127.0.0.1:${t.f.config.port}`;
  return {
    ...t,
    server,
    base,
    async api(routeId, opts = {}) {
      const route = routeById(routeId);
      const qs = opts.query ? "?" + new URLSearchParams(opts.query).toString() : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (opts.token !== null) headers.Authorization = `Bearer ${opts.token ?? "test-token"}`;
      if (opts.host) headers.Host = opts.host;
      const res = await fetch(base + buildPath(route, opts.params) + qs, { method: route.method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
      const text = await res.text();
      let body: any = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* non-JSON body */
      }
      return { status: res.status, body };
    },
    async close() {
      await new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r(null));
      });
      await t.close();
    },
  };
}

export function waitFor(check: () => boolean, ms = 5000): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (check()) return resolve();
      if (Date.now() - started > ms) return reject(new Error("waitFor timed out"));
      setTimeout(tick, 10);
    };
    tick();
  });
}
