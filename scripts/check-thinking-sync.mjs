/**
 * Verifies that the reasoning level changed from the composer chip is mirrored
 * by the context popover (and vice versa), which used to keep a stale snapshot.
 */
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: join(root, ".workbench", `thinking-sync-${Date.now()}`),
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_API_KEY: "magpie",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const chipLevel = async () =>
    (await page.getAttribute('[data-testid="thinking-chip"]', "data-level"))?.trim();
  const openPopover = async () => {
    await page.click('[data-pw-ui="models-context"] .cx-pill');
    await page.waitForSelector(".cx-pop");
  };
  const popoverActive = async () => {
    await openPopover();
    const active = await page.$$eval(".cx-level.active", (nodes) =>
      nodes.map((node) => node.dataset.level),
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    return active;
  };

  const initial = { chip: await chipLevel(), popover: await popoverActive() };

  // Composer -> popover: change the level from the footer chip.
  await page.click('[data-testid="thinking-chip"]');
  await page.waitForSelector(".thinking-menu");
  await page.click('.thinking-menu .thinking-option[data-level="minimal"]');
  await page.waitForTimeout(800);
  const afterComposer = { chip: await chipLevel(), popover: await popoverActive() };

  // Popover -> composer: change the level from the context popover.
  await openPopover();
  await page.click('.cx-pop .cx-level[data-level="high"]');
  await page.waitForTimeout(800);
  const afterPopover = { chip: await chipLevel() };
  const popoverHigh = await page.$$eval(".cx-level.active", (nodes) =>
    nodes.map((node) => node.dataset.level),
  );
  const overviewThinking = await page.$$eval(".ov-kv", (rows) =>
    rows
      .filter((row) => row.querySelector("span")?.textContent === "Thinking")
      .map((row) => row.querySelector("b")?.textContent?.trim()),
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "181-thinking-sync.png") });

  const synced =
    afterComposer.chip === afterComposer.popover[0] &&
    afterPopover.chip === "high" &&
    popoverHigh[0] === "high" &&
    overviewThinking[0] === "high";
  console.log(
    JSON.stringify({ initial, afterComposer, afterPopover: popoverHigh[0], overviewThinking, synced }),
  );
  if (!synced) {
    console.error("reasoning level did not stay in sync across surfaces");
    process.exitCode = 1;
  }
} finally {
  await app.close();
}
