import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const port = Number(process.env.TSF_E2E_PORT ?? 4987);
// A throwaway home, so the smoke test never touches the real factory's data or settings.
const home = process.env.TSF_E2E_HOME ?? mkdtempSync(join(tmpdir(), "tsf-e2e-"));
process.env.TSF_E2E_HOME = home;

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: join(root, "tests", "e2e", "results"),
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // Uses the browser already on the machine instead of downloading one.
    channel: process.env.TSF_E2E_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome"),
    viewport: { width: 1440, height: 900 },
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node server/main.ts",
    cwd: root,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { TSF_HOME: home, TSF_WORKSPACE: home, TSF_PORT: String(port), TSF_TOKEN: "e2e-token", TSF_MOCK: "1" },
  },
});
