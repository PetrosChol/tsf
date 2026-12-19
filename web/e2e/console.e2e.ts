// M4 end-to-end: a real browser drives a whole run through the console against
// `tsf serve --fake needs-you` (zero usage): new run → answer → approve plan → deny a tool
// request → failing check → repair → approve commit. Saves screenshots as evidence.
//
//   npm run build && npm run e2e            (SHOTS=0 skips screenshots)
//
// Needs a Chromium for Playwright: preinstalled in CI images, else `npx playwright install chromium`.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright";
import { makeSampleRepo } from "../../server/src/cli/sample.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = process.env.SHOTS_DIR ?? join(ROOT, "docs/evidence/m4");
const SHOTS = process.env.SHOTS !== "0";
const PORT = 7400 + Math.floor(Math.random() * 400);

function check(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`✗ ${what}`);
  console.log(`✓ ${what}`);
}

async function startServer(repo: string, home: string): Promise<{ proc: ChildProcess; url: string }> {
  const proc = spawn(
    join(ROOT, "node_modules/.bin/tsx"),
    [join(ROOT, "server/src/cli.ts"), "serve", "--repo", repo, "--fake", "needs-you", "--port", String(PORT)],
    { env: { ...process.env, TSF_HOME: home, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let out = "";
  const url = await new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 30_000);
    const onData = (d: Buffer) => {
      out += d.toString();
      const m = /(http:\/\/127\.0\.0\.1:\d+\/#token=[A-Za-z0-9_-]+)/.exec(out);
      if (m?.[1]) {
        clearTimeout(t);
        resolve(m[1]);
      }
    };
    proc.stdout?.on("data", onData);
    proc.stderr?.on("data", onData);
    proc.on("exit", (c) => reject(new Error(`server exited ${c}:\n${out}`)));
  });
  return { proc, url };
}

let lastPage: Page | undefined;
let debugErrors: string[] = [];
const status = (page: Page) => page.getByTestId("run-status");

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(250); // let transitions settle
  await page.screenshot({ path: join(OUT, `${name}.jpg`), type: "jpeg", quality: 88 });
  console.log(`  📸 ${name}.jpg`);
}

async function page_debug(page?: Page) {
  if (!page) return;
  await page.screenshot({ path: join(tmpdir(), "tsf-e2e-failure.png") });
  console.error(`failure screenshot: ${join(tmpdir(), "tsf-e2e-failure.png")}`);
  console.error((await page.locator("body").innerText()).slice(0, 1500));
  console.error(`browser errors:\n${debugErrors.join("\n")}`);
}

async function main() {
  if (!existsSync(join(ROOT, "web/dist/index.html")))
    throw new Error("build the console first: npm run build");
  mkdirSync(OUT, { recursive: true });
  const root = mkdtempSync(join(tmpdir(), "tsf-e2e-"));
  const repo = makeSampleRepo(join(root, "expense-cli"), { name: "tsf e2e", email: "e2e@localhost" });
  const { proc, url } = await startServer(repo, join(root, "home"));
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: SHOTS ? 2 : 1,
    });
    const page = await ctx.newPage();
    lastPage = page;
    const errors: string[] = [];
    debugErrors = errors;
    page.on("pageerror", (e) => errors.push(`${e.message}\n${e.stack ?? ""}`));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    const res = await page.goto(url);
    check(res?.headers()["x-frame-options"] === "DENY", "console cannot be framed by another site");
    check(
      res?.headers()["content-security-policy"]?.includes("default-src 'self'"),
      "strict content security policy",
    );
    await page.getByTestId("conn").getByText("live").waitFor();
    check(!page.url().includes("token"), "token removed from the address bar");
    check(await page.getByText("fake agent · zero usage").isVisible(), "fake mode is clearly labelled");
    const anon = await page.evaluate(async () => (await fetch("/api/state")).status);
    check(anon === 401, "the API refuses a request without the token, even from the console's origin");
    errors.length = 0; // that refusal logs a 401 in the browser console on purpose

    // ---- new run, with the budget confirmation
    await page.getByRole("button", { name: "＋ New run" }).click();
    await page
      .getByLabel("task")
      .fill("The summary command should accept --month 2026-11 and only total that month.");
    const startBtn = page.getByRole("button", { name: "Start run" });
    check(await startBtn.isDisabled(), "a run cannot start before you confirm the budget cap");
    await shot(page, "1-new-run");
    await page.getByLabel(/I understand the cap/).check();
    await startBtn.click();

    // ---- questions
    await status(page).getByText("Questions for you").waitFor();
    check(
      await page.getByText("Should an invalid month exit with code 2?").isVisible(),
      "foreman's questions appear",
    );
    await shot(page, "2-questions");
    await page.getByLabel("message").fill("Yes: exit 2 with a message on stderr. Yes: combine them.");
    await page.getByRole("button", { name: "Send answer" }).click();

    // ---- gate 1
    await status(page).getByText("Plan waiting for your approval").waitFor();
    check(
      await page.getByTestId("plan-card").getByText("waiting for you").isVisible(),
      "plan card waits for you",
    );
    await shot(page, "3-plan-gate");
    await page.getByRole("button", { name: "Approve plan" }).click();

    // ---- needs-you: a tool request through the real guard
    const ask = page.getByTestId("ask");
    await ask.waitFor();
    check(
      await ask.getByText("uv add rich", { exact: true }).isVisible(),
      "the builder's `uv add rich` waits for you",
    );
    check(
      (await status(page).textContent())?.includes("Building"),
      "the run is still building while it waits",
    );
    await shot(page, "4-needs-you");
    await ask.getByRole("button", { name: "Deny + tell why" }).click();
    await ask.getByPlaceholder("tell it why").fill("no new dependencies for this");
    await ask.getByRole("button", { name: "Send denial" }).click();
    await ask.waitFor({ state: "detached" });

    // ---- failing check → repair (the deliberate bug in the scripted builder)
    await page.getByTestId("checks-card").first().waitFor();
    await page.getByText("Repairer · attempt 1 of 3").waitFor({ timeout: 30_000 });
    check(
      await page.getByText("test_invalid_month_exits_2").first().isVisible(),
      "failing check output is shown",
    );

    // ---- gate 2
    await status(page).getByText("Ready — approve the commit").waitFor({ timeout: 60_000 });
    check((await page.getByTestId("steps").textContent())?.includes("1 / 3"), "steps show 1 repair of 3");
    await page.getByTestId("changes").getByText("src/expense/cli.py").waitFor();
    await shot(page, "5-land-gate");
    await page.getByRole("tab", { name: "Diff" }).click();
    await page.getByTestId("diff").getByText("parse_month").first().waitFor();
    await shot(page, "6-diff");
    await page.getByRole("tab", { name: "Report" }).click();
    await page.getByTestId("report").getByText("Scripted fake agent").waitFor();
    check(
      await page
        .getByTestId("report")
        .getByText(/asked you: builder Bash/)
        .isVisible(),
      "report lists your tool decision",
    );
    await shot(page, "7-report");
    await page.getByRole("tab", { name: "Conversation" }).click();
    await page.getByRole("button", { name: /Approve commit/ }).click();
    await status(page).getByText("Committed (not pushed)").waitFor();
    await shot(page, "8-committed");

    const branch = execFileSync("git", ["-C", repo, "branch", "--list", "tsf/*"], {
      encoding: "utf8",
    }).trim();
    const log = execFileSync(
      "git",
      ["-C", repo, "log", "-1", "--format=%s%n%b", branch.replace(/^[*+ ]+/, "")],
      {
        encoding: "utf8",
      },
    );
    check(
      log.includes("Approved-by: you via tsf console"),
      "the commit records your approval from the console",
    );
    const main = execFileSync("git", ["-C", repo, "log", "--oneline", "main"], { encoding: "utf8" });
    check(!main.includes("--month"), "main is untouched: nothing merged, nothing pushed");

    // ---- the other screens
    await page.getByRole("button", { name: /Guardrails/ }).click();
    await page.getByText("Never writable by any agent").waitFor();
    await shot(page, "9-guardrails");
    await page.getByRole("button", { name: /Profile & prompts/ }).click();
    await page.getByText("Models per role").waitFor();
    await shot(page, "10-profile");
    await page.getByRole("button", { name: /Run history/ }).click();
    await page.getByTestId("history").getByText("Add --month filter to expense summary").waitFor();
    await page.getByRole("button", { name: /Improvements/ }).click();
    await page.getByText("Nothing proposed yet").waitFor();

    check(
      errors.length === 0,
      `no errors in the browser console${errors.length ? `: ${errors.join(" | ")}` : ""}`,
    );
    console.log("\nE2E PASSED");
  } catch (e) {
    await page_debug(lastPage);
    throw e;
  } finally {
    await browser.close();
    proc.kill("SIGTERM");
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  if (lastPage) void lastPage.screenshot({ path: join(tmpdir(), "tsf-e2e-failure.png") });
  process.exit(1);
});
