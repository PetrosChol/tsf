// End-to-end smoke test: drives the real UI against the real server with the mocked model,
// through the demos shown in the lessons. Run with `npm run test:e2e` (build the client first).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

const shots = join(dirname(fileURLToPath(import.meta.url)), "results", "shots");
const shot = (page: Page, name: string) => page.screenshot({ path: join(shots, `${name}.png`) });

async function send(page: Page, text: string): Promise<void> {
  const box = page.locator(".composer textarea");
  await box.fill(text);
  await box.press("Enter");
  await expect(page.getByTestId("status-chip")).toContainText("Idle", { timeout: 30_000 });
}

test.describe.configure({ mode: "serial" });

let page: Page;
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.goto("/");
  await expect(page.locator(".topbar")).toContainText("Tiny Software Factory");
});
test.afterAll(async () => page.close());

test("empty factory: three panes, agent answers ping", async () => {
  await expect(page.locator(".list-pane .pane-title")).toHaveText("Pages");
  await expect(page.locator(".focus-pane")).toContainText("Nothing selected");
  await expect(page.locator(".composer textarea")).toHaveAttribute("placeholder", "Message the agent");
  await send(page, "ping");
  await expect(page.locator(".msg.assistant").last()).toHaveText("pong");
  await shot(page, "01-empty-factory");
});

test("agent builds nested language pages; the center shows the focused page", async () => {
  await send(page, "explain the basics of python, typescript and rust. nested folders in our pages");
  for (const title of ["Language Basics", "Python", "TypeScript", "Rust", "Start Here", "Rust Basics"]) {
    await expect(page.locator(".list-title", { hasText: new RegExp(`^${title}$`) })).toBeVisible();
  }
  await expect(page.locator(".focus-pane .pane-title")).toHaveText("Start Here");
  await expect(page.frameLocator(".page-frame").locator("h1")).toHaveText("Start Here");
  // Tool summary lines are in the transcript and expand to raw calls.
  const line = page.locator(".summary-line").first();
  await expect(line).toContainText("pages_create");
  await line.click();
  await expect(page.locator(".raw-call").first()).toContainText("Language Basics");
  await line.click();
  // Hotkey 3 opens the third page in the list; ` closes it.
  await page.locator(".pane-title").first().click();
  await page.keyboard.press("3");
  await expect(page.locator(".focus-pane .pane-title")).toHaveText("Rust Basics");
  await shot(page, "02-pages");
  await page.keyboard.press("`");
  await expect(page.locator(".focus-pane")).toContainText("Nothing selected");
});

test("a page can message the agent, but cannot reach the API", async () => {
  await send(page, 'tool:pages_create {"title":"Bridge","html":"<button id=\\"b\\" data-send=\\"ping\\">Ask</button><p id=\\"out\\">waiting</p><script>fetch(\\"/api/state\\").then(function(r){document.getElementById(\\"out\\").textContent=\\"reached \\"+r.status}).catch(function(){document.getElementById(\\"out\\").textContent=\\"blocked\\"})</script>"}\nsay:made');
  const frame = page.frameLocator(".page-frame");
  await expect(frame.locator("#out")).toHaveText("blocked");
  const before = await page.locator(".msg.user").count();
  await frame.locator("#b").click();
  await expect(page.locator(".msg.user")).toHaveCount(before + 1);
  await expect(page.locator(".msg.user").last()).toContainText("from page");
  await expect(page.getByTestId("status-chip")).toContainText("Idle");
  await expect(page.locator(".msg.assistant").last()).toHaveText("pong");
});

test("self-modification: disable all coding tools, thinking to max", async () => {
  await send(page, "disable all coding tools. update thinking level to max");
  await page.locator(".pane-title").first().click();
  await page.keyboard.press("t");
  await expect(page.locator(".modal h2")).toHaveText("Tools");
  for (const name of ["read", "write", "edit", "bash"]) {
    await expect(page.locator(`[data-tool="${name}"] .toggle`)).toHaveAttribute("aria-checked", "false");
  }
  await expect(page.locator('[data-tool="pages_read"] .toggle')).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Params" }).click();
  await expect(page.locator('[data-tool="agent_identity"] pre')).toContainText('"action": "one of: read, set"');
  await page.getByRole("radio", { name: "TypeScript" }).click();
  await expect(page.locator('[data-tool="agent_identity"] pre')).toContainText("function agent_identity");
  await shot(page, "03-tools-params");
  await page.getByRole("radio", { name: "Title Only" }).click();
  await page.keyboard.press("s");
  await expect(page.locator(".modal h2")).toHaveText("Agent settings");
  await expect(page.getByRole("radio", { name: "max" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".tier-row.selected")).toContainText("WORKHORSE A");
  await shot(page, "04-agent-settings");
  await page.keyboard.press("e");
  await expect(page.locator('[data-extension="coding-tools"] .toggle')).toHaveAttribute("aria-checked", "false");
  await expect(page.locator('[data-extension="factory"] .toggle')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
});

test("look and controls: theme, navbar items, identity, hotkeys", async () => {
  await send(page, "create a new orange on black theme but go easy on the eyes. set the theme. add agent status, model picker, tool calls, input, output, total tokens to the global navbar in small mode on the left side");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim())).toBe("#d9823b");
  await expect(page.locator(".topbar .nav-stat", { hasText: "tool calls" })).toBeVisible();
  await expect(page.locator(".topbar .nav-stat", { hasText: "tokens" })).toBeVisible();
  await expect(page.locator(".topbar .picker")).toContainText("WORKHORSE A");

  await send(page, "give yourself your own unique name");
  await expect(page.getByTestId("agent-name")).toHaveText("Tally");
  await expect(page.getByTestId("topbar-agent")).toHaveText("Tally");
  await expect(page.locator(".composer textarea")).toHaveAttribute("placeholder", "Message Tally");
  await shot(page, "05-theme-navbar-identity");

  // Single keys do nothing while typing; "/" focuses the box and Esc leaves it.
  await page.locator(".pane-title").first().click();
  await page.keyboard.press("/");
  await expect(page.locator(".composer textarea")).toBeFocused();
  await page.keyboard.type("c");
  await expect(page.locator(".modal")).toHaveCount(0);
  await expect(page.locator(".composer textarea")).toHaveValue("c");
  await page.locator(".composer textarea").fill("");
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await expect(page.locator(".modal h2")).toHaveText("Context");
  await shot(page, "06-context");

  // Rebind "Settings" from , to ; in the Hotkeys tab and use the new key.
  await page.keyboard.press("?");
  await expect(page.locator(".modal h2")).toHaveText("Hotkeys");
  await page.locator('[data-hotkey="settings-open"] button').click();
  await page.keyboard.press(";");
  await expect(page.locator('[data-hotkey="settings-open"] .keys')).toHaveText(";");
  await shot(page, "07-hotkeys");
  await page.keyboard.press(";");
  await expect(page.locator(".modal")).toHaveCount(0);
  await page.keyboard.press(";");
  await expect(page.locator(".modal")).toBeVisible();
  await page.keyboard.press("Escape");
  // Panels toggle with [ and ].
  await page.keyboard.press("[");
  await expect(page.locator(".list-pane")).toHaveCount(0);
  await page.keyboard.press("[");
  await expect(page.locator(".list-pane")).toBeVisible();
});

test("cron keeps running with the browser closed", async ({ browser, request }) => {
  await send(page, "add cron every minute, add a new file to each of our programming languages. break down one new concept each");
  await expect(page.locator(".msg.assistant").last()).toContainText("1440 times a day");
  await send(page, "confirm");
  await expect(page.locator(".msg.assistant").last()).toContainText("Cron added");
  await page.locator(".pane-title").first().click();
  await page.keyboard.press("r");
  await expect(page.locator(".modal .card", { hasText: "Language concepts" })).toContainText("every 1m");
  await shot(page, "08-cron");
  await page.keyboard.press("Escape");

  // Close the only browser page, fire the cron through the API, and check the work happened.
  await page.close();
  const headers = { Authorization: "Bearer e2e-token" };
  const cron = await (await request.get("/api/cron", { headers })).json();
  await request.post(`/api/cron/${cron[0].id}/run`, { headers });
  await expect.poll(async () => JSON.stringify(await (await request.get("/api/pages", { headers })).json()), { timeout: 20_000 }).toContain("Python: Context managers");
  await request.patch(`/api/cron/${cron[0].id}`, { headers, data: { enabled: false } });

  page = await browser.newPage();
  await page.goto("/");
  await expect(page.locator(".list-title", { hasText: "Rust: Lifetimes" })).toBeVisible();
  await expect(page.locator(".msg-source", { hasText: "cron" }).last()).toBeVisible();
});

test("three lightweight subagents ($0.15, 1 min) and a summary page", async () => {
  await send(page, "start three subagents to summarize the tsf server, client and skill respectively. use a lightweight model, limit to 1 minute execution time with 0.15 budget. create a page with their results.");
  await expect(page.locator(".focus-pane .pane-title")).toHaveText("TSF Architecture");
  await expect(page.frameLocator(".page-frame").locator("h1")).toHaveText("TSF architecture");
  await page.locator(".pane-title").first().click();
  await page.keyboard.press("g");
  await expect(page.locator(".modal h2")).toHaveText("Subagents");
  await expect(page.locator(".run-line")).toHaveCount(3);
  await expect(page.locator(".run-line").first()).toContainText("LIGHTWEIGHT C");
  await page.locator(".run-line", { hasText: "Skill summarizer" }).click();
  const detail = page.locator(".run-open");
  await expect(detail).toContainText("of $0.15 spent");
  await expect(detail).toContainText("of 1m 0s used");
  await expect(detail).toContainText("tools check_spend, check_time");
  await expect(detail).toContainText("Definition Of Done");
  await shot(page, "09-subagents");
  await page.keyboard.press("u");
  await expect(page.locator(".modal h2")).toHaveText("Tool Summary");
  await expect(page.locator(".recent-line").first()).toBeVisible();
  await expect(page.locator(".modal")).toContainText("of 4000");
  await shot(page, "10-tool-summary");
  await page.keyboard.press("o");
  await expect(page.locator(".trace-row").first()).toBeVisible();
  await shot(page, "11-traces");
  await page.keyboard.press("Escape");
  await shot(page, "12-running");
});

test("the session survives a reload", async () => {
  const count = await page.locator(".msg").count();
  await page.reload();
  await expect(page.locator(".msg")).toHaveCount(count);
  await expect(page.getByTestId("agent-name")).toHaveText("Tally");
});
