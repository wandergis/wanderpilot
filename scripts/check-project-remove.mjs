import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Projects can leave the sidebar list without deleting anything: the folder,
 * its files and its session transcripts stay on disk. The row menu also edits
 * the display name (alias) and reveals the folder in Finder; removing the
 * active project hops to the next one instead of leaving a dead row.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "project-remove");
const dataDir = join(base, "data");
const alpha = join(base, "alpha");
const beta = join(base, "beta");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(alpha, { recursive: true });
await mkdir(beta, { recursive: true });
await writeFile(join(alpha, "README.md"), "# alpha\n", "utf8");
await writeFile(join(beta, "README.md"), "# beta\n", "utf8");
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify({ language: "zh-CN", recentWorkspaces: [alpha, beta], lastWorkspace: alpha }, null, 2)}\n`,
  "utf8",
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: alpha,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const row = (path) => page.locator(`[data-testid="project-row"][data-path="${path}"]`);
  await row(beta).waitFor({ timeout: 15_000 });
  await row(alpha).waitFor({ timeout: 15_000 });

  await row(alpha).hover();
  await row(alpha).locator('[data-action="more"]').click();
  const menu = page.locator('[data-pw-ui="sessions"] .s-menu');
  await menu.waitFor({ timeout: 10_000 });
  const labels = await menu.locator(".s-menu-item").allInnerTexts();
  assert.deepEqual(
    labels.map((label) => label.trim()),
    ["编辑项目名称", "在 Finder 中显示", "移除项目"],
    "the project menu is compact and complete",
  );
  assert.equal(
    await menu.locator(".s-menu-item").nth(2).isDisabled(),
    false,
    "the active project can be removed",
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "276-project-menu.png") });

  await menu.locator(".s-menu-item").first().click();
  const alias = row(alpha).locator('[data-role="alias"]');
  await alias.waitFor({ timeout: 10_000 });
  await alias.fill("Alpha 工作区");
  await alias.press("Enter");
  await page.waitForFunction(
    (path) =>
      document
        .querySelector(`[data-testid="project-row"][data-path="${path}"] .w-project-name`)
        ?.textContent?.trim() === "Alpha 工作区",
    alpha,
    { timeout: 10_000 },
  );
  const persisted = await page.evaluate(() =>
    window.workbenchBridge.invoke("workspace:projects"),
  );
  assert.equal(persisted[0].name, "Alpha 工作区", "the alias survives a project refresh");

  await row(beta).hover();
  await row(beta).locator('[data-action="more"]').click();
  const betaMenu = page.locator('[data-pw-ui="sessions"] .s-menu');
  await betaMenu.waitFor({ timeout: 10_000 });
  assert.match(
    await betaMenu.locator(".s-menu-item").nth(1).innerText(),
    /在 Finder 中显示/,
    "other projects expose the reveal action too",
  );
  await page.keyboard.press("Escape");

  await row(alpha).hover();
  await row(alpha).locator('[data-action="more"]').click();
  const remove = page.locator('[data-pw-ui="sessions"] .s-menu .s-menu-item').last();
  page.once("dialog", (dialog) => {
    assert.match(dialog.message(), /Alpha 工作区/);
    void dialog.accept();
  });
  await remove.click();
  await row(alpha).waitFor({ state: "detached", timeout: 20_000 });

  assert.ok(existsSync(alpha), "the removed folder stays on disk");
  assert.ok(existsSync(join(alpha, "README.md")), "its files stay on disk");
  const workspace = await page.evaluate(() => window.workbenchBridge.invoke("workspace:state"));
  assert.equal(workspace.cwd, beta, "removing the active project switches to the next one");
  const projects = await page.evaluate(() => window.workbenchBridge.invoke("workspace:projects"));
  assert.deepEqual(
    projects.map((project) => project.name),
    ["beta"],
    "only the removed project leaves the list",
  );
  await page.waitForTimeout(700);
  assert.equal(
    await page.locator('[data-testid="projects-count"]').innerText(),
    "1",
    "the sidebar project counter follows the list",
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "275-project-remove.png") });
  console.log("PROJECT REMOVE PASS");
} finally {
  await app.close();
}
