// Browser transport. Every server call goes through the api helper with a route id from
// shared/routes.ts, so the parity test can see every call the client makes.
import { buildPath, routeById } from "../../shared/routes.ts";

declare global {
  interface Window {
    __TSF__?: { token: string };
  }
}

function readToken(): string {
  if (window.__TSF__?.token) return window.__TSF__.token;
  // Vite dev server: token passed once in the URL, then kept for the tab.
  const fromUrl = new URLSearchParams(location.search).get("token");
  if (fromUrl) sessionStorage.setItem("tsf-token", fromUrl);
  return sessionStorage.getItem("tsf-token") ?? "";
}

const token = readToken();
const auth = { Authorization: `Bearer ${token}` };

export class ApiError extends Error {}

export async function api<T = any>(routeId: string, opts: { params?: Record<string, string | number>; body?: unknown; query?: Record<string, string | number | undefined> } = {}): Promise<T> {
  const route = routeById(routeId);
  const q = Object.entries(opts.query ?? {}).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]);
  const url = buildPath(route, opts.params) + (q.length ? "?" + new URLSearchParams(q).toString() : "");
  const res = await fetch(url, { method: route.method, headers: { ...auth, "Content-Type": "application/json" }, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

const imageCache = new Map<string, Promise<string>>();

/** Fetch a generated image with the token and return it as a data URL (pages cannot fetch). */
export function imageDataUrl(id: string): Promise<string> {
  let p = imageCache.get(id);
  if (!p) {
    p = fetch(buildPath(routeById("images.get"), { id }), { headers: auth })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("missing image"))))
      .then((blob) => new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result));
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(blob);
      }))
      .catch(() => "");
    imageCache.set(id, p);
  }
  return p;
}

/**
 * Server-Sent Events over fetch (EventSource cannot send the Authorization header).
 * Reconnects with Last-Event-ID so the server replays whatever was missed.
 */
export function openStream(onEvent: (type: string, data: any, id: number) => void, onState: (connected: boolean) => void): () => void {
  let lastId: number | null = null;
  let closed = false;
  let ctrl: AbortController | null = null;

  async function run(): Promise<void> {
    let delay = 500;
    while (!closed) {
      ctrl = new AbortController();
      try {
        const headers: Record<string, string> = { ...auth };
        if (lastId !== null) headers["Last-Event-ID"] = String(lastId);
        const res = await fetch(buildPath(routeById("events.stream")), { headers, signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
        onState(true);
        delay = 500;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf("\n\n")) !== -1) {
            const frame = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            let id = 0;
            let type = "";
            let data = "";
            for (const line of frame.split("\n")) {
              if (line.startsWith("id: ")) id = Number(line.slice(4));
              else if (line.startsWith("event: ")) type = line.slice(7);
              else if (line.startsWith("data: ")) data = line.slice(6);
            }
            if (!type) continue;
            const parsed = JSON.parse(data).data;
            if (type === "hello") {
              // First connect: start from the server's position. Reconnect: keep ours, so the
              // replayed events that follow are applied.
              if (lastId === null) lastId = parsed.lastEventId;
            } else if (id) {
              if (lastId !== null && id <= lastId) continue; // already applied
              lastId = id;
            }
            onEvent(type, parsed, id);
          }
        }
      } catch {
        /* fall through to reconnect */
      }
      if (closed) return;
      onState(false);
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 5000);
    }
  }
  void run();
  return () => {
    closed = true;
    ctrl?.abort();
  };
}
