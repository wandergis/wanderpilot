import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the memory list at scale: compact one-snippet rows, sticky group
 * headers, and a visible injection budget that marks facts the model never
 * receives once the scope outgrows its character budget.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "memory-density-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1440, 900));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  for (let index = 0; index < 12; index += 1) {
    await invoke("memory:add", {
      scope: "global",
      title: `Fact ${index + 1}`,
      text: `Durable fact ${index + 1}. ${"Detail sentence that costs budget. ".repeat(12)}`,
    });
  }
  await invoke("commands:invoke", "memory.open");
  await page.waitForSelector('[data-pw-ui="memory"] .mw-item', { timeout: 20_000 });
  await page.waitForTimeout(400);

  const omitted = await page.locator(".mw-item.beyond").count();
  assert.ok(omitted > 0, "a global scope over 4k characters drops entries");
  assert.equal(
    await page.locator('.mw-group[data-scope="global"] .mw-item').count(),
    12,
    "every stored fact stays listed",
  );
  assert.match(
    await page.locator(".mw-group-budget").innerText(),
    /beyond budget|超预算/,
    "the group header reports how many facts never reach the prompt",
  );
  assert.equal(
    await page
      .locator('.mw-group[data-scope="global"] .mw-item-snippet')
      .first()
      .evaluate((node) => getComputedStyle(node).webkitLineClamp),
    "1",
    "the snippet is a single line so rows stay compact",
  );
  assert.equal(
    await page
      .locator(".mw-group-head")
      .first()
      .evaluate((node) => getComputedStyle(node).position),
    "sticky",
    "group headers stick while the list scrolls",
  );
  await page.screenshot({ path: join(evidence, "268-memory-budget.png") });

  await page.locator(".mw-item.beyond").first().click();
  await page.waitForSelector(".mw-budget-note", { timeout: 10_000 });
  assert.match(
    await page.locator(".mw-budget-note").innerText(),
    /outside the injection budget|超出注入预算/,
    "the detail pane explains why the fact is not injected",
  );
  await page.screenshot({ path: join(evidence, "269-memory-budget-detail.png") });
  console.log("MEMORY DENSITY PASS", { omitted });
} finally {
  await app.close();
}
