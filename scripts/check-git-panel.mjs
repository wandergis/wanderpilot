import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "git-panel");
const evidence = join(root, "docs", "evidence");
await mkdir(dataDir, { recursive: true });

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
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[console]", message.text());
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1240, 820);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1200);

  await page.locator('.panel-tab[data-panel="git.panel"]').click();
  await page.waitForSelector('[data-pw-ui="git"] .g-files', { timeout: 20_000 });
  await page.waitForSelector('[data-pw-ui="git"] .g-log-row', { timeout: 20_000 });

  const layout = await page.evaluate(() => {
    const files = document.querySelector('[data-pw-ui="git"] .g-files');
    const log = document.querySelector('[data-pw-ui="git"] .g-commit-log');
    const list = files?.getBoundingClientRect();
    const logRect = log?.getBoundingClientRect();
    return {
      maxHeight: getComputedStyle(files).maxHeight,
      overflow: getComputedStyle(files).overflowY,
      scrollHeight: files?.scrollHeight ?? 0,
      clientHeight: files?.clientHeight ?? 0,
      listBottom: list ? list.bottom : 0,
      logTop: logRect ? logRect.top : 0,
      logBottom: logRect ? logRect.bottom : 0,
      viewport: window.innerHeight,
    };
  });
  assert.equal(layout.maxHeight, "260px", "the changes list keeps a fixed cap");
  assert.equal(layout.overflow, "auto", "the capped changes list scrolls on its own");
  assert(layout.logBottom < layout.viewport, "recent commits stay inside the viewport");

  const row = page.locator('[data-pw-ui="git"] .g-log-row').first();
  await row.click();
  await page.waitForSelector('[data-pw-ui="git"] .g-log-detail:not([hidden]) .g-log-meta', {
    timeout: 20_000,
  });
  const detail = await page.evaluate(() => {
    const host = document.querySelector('[data-pw-ui="git"] .g-log-detail:not([hidden])');
    const meta = host?.querySelector(".g-log-meta")?.textContent ?? "";
    const files = [...(host?.querySelectorAll(".g-log-file") ?? [])].map((el) => el.textContent ?? "");
    const lines = host?.querySelectorAll(".g-line").length ?? 0;
    return { meta, files, lines, text: host?.textContent ?? "" };
  });
  assert.match(detail.meta, /·/i, "commit detail shows author, date and hash");
  assert(detail.files.length > 0, "commit detail lists changed files");
  assert(detail.lines > 0, "commit detail renders patch lines");
  assert.match(detail.text, /commit|body|files|more lines/i);
  await page.screenshot({ path: join(evidence, "155-git-panel.png") });

  await page.locator('[data-pw-ui="git"] .g-log-detail:not([hidden])').scrollIntoViewIfNeeded();
  await page.locator('[data-pw-ui="git"] .g-log-detail:not([hidden])').screenshot({
    path: join(evidence, "156-git-commit-detail.png"),
  });

  await row.click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="git"] .g-log-detail:not([hidden])').length === 0,
    undefined,
    { timeout: 10_000 },
  );

  console.log("git panel layout", layout);
  console.log("commit detail", { meta: detail.meta, files: detail.files.length, lines: detail.lines });
  console.log("GIT PANEL PASS");
} finally {
  await app.close();
}
