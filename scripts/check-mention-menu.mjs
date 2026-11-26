import assert from "node:assert/strict";
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * `@` must browse real workspace files, never the `.workbench` scratch tree
 * (Playwright scripts, screenshots and session jsonl) that used to swallow the
 * whole tree budget.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "mention-menu");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), "{}\n");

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

const rows = (page) =>
  page.locator('[data-testid="context-option"]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      label: node.querySelector(".composer-menu-label")?.textContent ?? "",
      // Root files render label only; the menu drops a detail line that would
      // repeat the label, so fall back to it for assertions.
      detail:
        node.querySelector(".composer-menu-detail")?.textContent ??
        node.querySelector(".composer-menu-label")?.textContent ??
        "",
    })),
  );

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1400, 900));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(600);

  const input = page.locator('[data-testid="composer-input"]');
  await input.click();
  await input.type("@", { delay: 20 });
  await page.waitForSelector('[data-testid="context-option"]', { timeout: 20_000 });
  await page.waitForTimeout(400);
  const browsing = await rows(page);
  console.log("empty @:", JSON.stringify(browsing));
  assert(browsing.length > 0, "an empty @ lists workspace files");
  assert(
    browsing.every((row) => !row.detail.startsWith(".workbench")),
    `the scratch tree stays out: ${JSON.stringify(browsing)}`,
  );
  assert(
    browsing.some((row) => row.detail === "README.md" || row.detail === "package.json"),
    "root project files come first",
  );
  await page.screenshot({ path: join(evidence, "265-mention-browse.png") });

  await input.type("ss", { delay: 20 });
  await page.waitForTimeout(500);
  const filtered = await rows(page);
  console.log("@ss:", JSON.stringify(filtered));
  assert(filtered.length > 0 && filtered.length <= 8, "filters the same list");
  assert(
    filtered.every((row) => row.detail.toLowerCase().includes("ss")),
    `every row matches the query: ${JSON.stringify(filtered)}`,
  );
  assert(
    filtered.every((row) => !row.detail.startsWith(".workbench")),
    "no scratch files match either",
  );
  await page.screenshot({ path: join(evidence, "266-mention-filter.png") });

  await appendFile(
    join(evidence, "checks.txt"),
    `\n[mention-menu] ${new Date().toISOString()} empty=${JSON.stringify(browsing.map((row) => row.detail))} ss=${JSON.stringify(filtered.map((row) => row.detail))}\n`,
  );
  console.log("MENTION MENU PASS");
} finally {
  await app.close();
}
