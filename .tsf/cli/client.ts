// HTTP transport for the CLI. Like the browser client, it calls routes by id from shared/routes.ts.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "../server/config.ts";
import { buildPath, routeById } from "../shared/routes.ts";

const home = process.env.TSF_HOME ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = loadEnvFile(join(home, ".env"));
export const port = Number(process.env.TSF_PORT ?? env.TSF_PORT ?? 4900);
export const token = process.env.TSF_TOKEN ?? env.TSF_TOKEN ?? "";
export const base = `http://127.0.0.1:${port}`;

export async function api<T = any>(routeId: string, opts: { params?: Record<string, string | number>; body?: unknown; query?: Record<string, string | undefined> } = {}): Promise<T> {
  const route = routeById(routeId);
  const q = Object.entries(opts.query ?? {}).filter(([, v]) => v !== undefined) as [string, string][];
  const url = base + buildPath(route, opts.params) + (q.length ? "?" + new URLSearchParams(q).toString() : "");
  let res: Response;
  try {
    res = await fetch(url, { method: route.method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch {
    throw new Error(`Cannot reach the factory at ${base}. Start it with "npm start" inside .tsf/.`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `${route.method} ${route.path} failed with ${res.status}`);
  return data as T;
}

/** Follow the event stream, calling `onEvent` for each event until the process ends or `stop` returns true. */
export async function follow(onEvent: (type: string, data: any) => boolean | void): Promise<void> {
  const res = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok || !res.body) throw new Error(`Event stream failed with ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const type = /^event: (.+)$/m.exec(frame)?.[1];
      const data = /^data: (.+)$/m.exec(frame)?.[1];
      if (!type || !data) continue;
      if (onEvent(type, JSON.parse(data).data) === true) {
        await reader.cancel();
        return;
      }
    }
  }
}
