// Builds the document that agent-written page html runs in.
// The iframe is sandboxed without same-origin, and this CSP removes network access, so a page
// can run its own inline script but cannot reach the factory API, the token or the internet.
// The only way out is postMessage, which the app accepts as "send this text to the agent".
import { imageDataUrl } from "./api.ts";

const BASE_CSS = `
*{box-sizing:border-box}
html{color-scheme:dark}
body{margin:0;padding:28px 32px 48px;background:var(--bg);color:var(--text);font:14px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
h1{font-size:26px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}
h2{font-size:18px;font-weight:600;margin:28px 0 10px}
h3{font-size:14px;font-weight:600;margin:0 0 10px}
p{margin:0 0 12px}
a{color:var(--accent)}
.muted{color:var(--muted)}
.card{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:18px 20px;margin:14px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:14px 0}
.stat{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:16px 18px}
.stat-label{font-size:12px;color:var(--muted)}
.stat-value{font-size:28px;font-weight:600;line-height:1.25}
.stat-note{font-size:12px;color:var(--muted)}
.tag{display:inline-block;font:11px ui-monospace,Menlo,Consolas,monospace;padding:2px 7px;border-radius:999px;background:var(--accentSoft);color:var(--accent)}
.btn,button{font:inherit;color:var(--text);background:var(--panel2);border:1px solid var(--border);border-radius:6px;padding:6px 12px;cursor:pointer}
.btn:hover,button:hover{border-color:var(--accent)}
.btn.primary{background:var(--accent);color:var(--accentText);border-color:var(--accent)}
pre{background:var(--code);border:1px solid var(--border);border-radius:6px;padding:12px 14px;overflow:auto;font:12.5px/1.5 ui-monospace,Menlo,Consolas,monospace}
code{font:12.5px ui-monospace,Menlo,Consolas,monospace;background:var(--code);border-radius:4px;padding:1px 4px}
pre code{background:none;padding:0}
table{border-collapse:collapse;width:100%;margin:12px 0}
th,td{text-align:left;padding:7px 10px;border-bottom:1px solid var(--border)}
th{font-size:12px;color:var(--muted);font-weight:500}
img{max-width:100%;border-radius:6px}
hr{border:0;border-top:1px solid var(--border);margin:20px 0}
`;

const BRIDGE = `window.tsf={send:function(t){parent.postMessage({__tsf:"send",text:String(t)},"*")}};
document.addEventListener("click",function(e){var el=e.target&&e.target.closest?e.target.closest("[data-send]"):null;if(el){e.preventDefault();window.tsf.send(el.getAttribute("data-send"))}});`;

export async function buildFrameDoc(html: string, vars: Record<string, string>): Promise<string> {
  const ids = [...new Set([...html.matchAll(/tsf-image:\/\/([a-zA-Z0-9_-]+)/g)].map((m) => m[1]))];
  const urls = await Promise.all(ids.map((id) => imageDataUrl(id)));
  let body = html;
  ids.forEach((id, i) => {
    body = body.replaceAll(`tsf-image://${id}`, urls[i]);
  });
  const css = `:root{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<style>${css}${BASE_CSS}</style><script>${BRIDGE}</script></head><body>${body}</body></html>`;
}
