// The console's only door to the server. The per-launch token arrives in the URL fragment
// (#token=…), which browsers never send to any server; it is moved into this tab's
// sessionStorage and wiped from the address bar at once.
import type { HubMessage, Snapshot } from "./types";

const KEY = "tsf-token";

export function takeToken(): string | null {
  const m = /(?:^|[#&])token=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (m?.[1]) {
    sessionStorage.setItem(KEY, m[1]);
    history.replaceState(null, "", location.pathname + location.search);
  }
  return sessionStorage.getItem(KEY);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class Api {
  constructor(private readonly token: string) {}

  private async req(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(path, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json", ...init.headers },
    });
    if (!res.ok) {
      let msg = `${res.status} ${res.statusText}`;
      try {
        msg = ((await res.json()) as { error?: string }).error ?? msg;
      } catch {
        // not JSON
      }
      throw new ApiError(res.status, msg);
    }
    return res;
  }

  get = async <T>(path: string): Promise<T> => (await this.req(path)).json() as Promise<T>;
  text = async (path: string): Promise<string> => (await this.req(path)).text();
  post = async <T>(path: string, body?: unknown): Promise<T> =>
    (
      await this.req(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })
    ).json() as Promise<T>;

  /** One SSE stream over fetch (so the token stays in a header). Reconnects with backoff;
   *  every (re)connect starts from a fresh `hello` snapshot. Returns a stop function. */
  stream(on: {
    hello: (s: Snapshot) => void;
    message: (m: HubMessage) => void;
    status: (s: "live" | "reconnecting" | "unauthorized") => void;
  }): () => void {
    const ctl = new AbortController();
    const run = async () => {
      let delay = 500;
      while (!ctl.signal.aborted) {
        try {
          const res = await fetch("/api/stream", {
            headers: { authorization: `Bearer ${this.token}` },
            signal: ctl.signal,
          });
          if (res.status === 401) {
            on.status("unauthorized");
            return;
          }
          if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            for (let i = buf.indexOf("\n\n"); i >= 0; i = buf.indexOf("\n\n")) {
              const block = buf.slice(0, i);
              buf = buf.slice(i + 2);
              const event = /^event: (.*)$/m.exec(block)?.[1];
              const data = block
                .split("\n")
                .filter((l) => l.startsWith("data: "))
                .map((l) => l.slice(6))
                .join("\n");
              if (!event || event === "ping" || !data) continue;
              if (event === "hello") {
                on.hello(JSON.parse(data) as Snapshot);
                on.status("live");
                delay = 500;
              } else on.message(JSON.parse(data) as HubMessage);
            }
          }
        } catch {
          if (ctl.signal.aborted) return;
        }
        on.status("reconnecting");
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 8000);
      }
    };
    void run();
    return () => ctl.abort();
  }
}
