// tsf-server entry point: `node server/main.ts`
import { Factory } from "./factory.ts";
import { startHttp } from "./http.ts";

const factory = await Factory.create();
const server = await startHttp(factory);

console.log(`Tiny Software Factory  http://127.0.0.1:${factory.config.port}`);
console.log(`  workspace  ${factory.config.workspace}`);
console.log(`  runtime    ${factory.runtime.name}${factory.runtime.mock ? "  (no provider key found: replies are canned; set OPENROUTER_API_KEY in .env)" : ""}`);
console.log(`  extensions ${factory.extensions.list().map((e) => e.id).join(", ")}`);

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  console.log("\nShutting down…");
  server.close();
  await factory.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("unhandledRejection", (err) => console.error("[unhandled]", err));
