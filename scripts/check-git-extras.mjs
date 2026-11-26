import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Git panel extras: create a worktree on a new branch, check out an existing
 * branch in another worktree, remove a dirty worktree through the inline
 * confirmation, and add/initialize a submodule.
 */
const run = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "git-extras");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
const library = join(base, "library");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await mkdir(library, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");

const git = (cwd, ...args) =>
  run("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd });

await writeFile(join(library, "lib.txt"), "library\n", "utf8");
await git(library, "init", "-q");
await git(library, "add", "-A");
await git(library, "commit", "-q", "-m", "lib");

await writeFile(join(workspace, "app.txt"), "app\n", "utf8");
await git(workspace, "init", "-q");
await git(workspace, "add", "-A");
await git(workspace, "commit", "-q", "-m", "init");
await git(workspace, "branch", "review/one");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
    GIT_ALLOW_PROTOCOL: "file",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1240, 820);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="git.panel"]').click();
  await page.waitForSelector('[data-pw-ui="git"] .g-head', { timeout: 20_000 });

  await page.locator('[data-pw-ui="git"] [data-action="add-worktree"]').click();
  await page.waitForSelector('[data-testid="worktree-form"]', { timeout: 10_000 });
  await page.fill('[data-field="wt-name"]', "feat/ui");
  await page.locator('[data-testid="worktree-create"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="worktree-row"]').length === 2,
    undefined,
    { timeout: 30_000 },
  );
  const created = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="worktree-row"]')].map((row) => ({
      path: row.getAttribute("data-path"),
      text: row.textContent ?? "",
    })),
  );
  const feature = created.find((row) => row.text.includes("feat/ui"));
  assert.ok(feature?.path, "the new branch worktree is listed");
  assert.ok((await stat(feature.path)).isDirectory(), "the worktree folder exists");
  assert.ok(
    created.some((row) => row.text.includes("当前") && row.text.includes("主")),
    "the main checkout is marked current",
  );

  await page.locator('[data-pw-ui="git"] [data-action="add-worktree"]').click();
  await page.waitForSelector('[data-testid="worktree-form"]', { timeout: 10_000 });
  await page.locator('[data-testid="worktree-form"] .g-seg button').nth(1).click();
  await page.selectOption('[data-field="wt-branch"]', "review/one");
  await page.locator('[data-testid="worktree-create"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="worktree-row"]').length === 3,
    undefined,
    { timeout: 30_000 },
  );
  assert.ok(
    (await page.locator('[data-testid="worktree-row"]').allTextContents()).some((text) =>
      text.includes("review/one"),
    ),
    "an existing branch can be checked out in a second worktree",
  );
  await page.screenshot({ path: join(root, "docs", "evidence", "287-git-worktrees.png") });

  await writeFile(join(feature.path, "dirty.txt"), "uncommitted\n", "utf8");
  await page.locator('[data-pw-ui="git"] [data-action="refresh"]').click();
  await page.waitForFunction(
    (path) =>
      Boolean(
        document.querySelector(
          `[data-testid="worktree-row"][data-path="${path}"] .g-dot`,
        ),
      ),
    feature.path,
    { timeout: 20_000 },
  );
  const dirtyRow = page.locator(`[data-testid="worktree-row"][data-path="${feature.path}"]`);
  await dirtyRow.hover();
  await dirtyRow.locator('[data-testid="worktree-remove"]').click();
  const confirm = page.locator('[data-testid="worktree-confirm"]');
  await confirm.waitFor({ timeout: 10_000 });
  assert.match(
    await confirm.innerText(),
    /丢失|丢/i,
    "the confirmation warns about uncommitted changes",
  );
  await confirm.locator("button.danger").click();
  await page.waitForFunction(
    (path) =>
      !document.querySelector(`[data-testid="worktree-row"][data-path="${path}"]`),
    feature.path,
    { timeout: 30_000 },
  );
  await assert.rejects(stat(feature.path), "the dirty worktree folder is gone");

  await page.locator('[data-pw-ui="git"] [data-action="add-submodule"]').click();
  await page.waitForSelector('[data-testid="submodule-form"]', { timeout: 10_000 });
  await page.fill('[data-testid="submodule-url"]', library);
  await page.fill('[data-testid="submodule-path"]', "vendor/lib");
  await page.locator('[data-testid="submodule-add-confirm"]').click();
  await page.waitForSelector('[data-testid="submodule-row"]', { timeout: 60_000 });
  const submoduleText = await page.locator('[data-testid="submodule-row"]').first().innerText();
  assert.match(submoduleText, /vendor\/lib/, "the submodule row lists its path");
  assert.match(submoduleText, /library$|library\s/m, "the row shows the configured url");

  await git(workspace, "submodule", "deinit", "-f", "vendor/lib");
  await page.locator('[data-pw-ui="git"] [data-action="refresh"]').click();
  await page.waitForSelector('[data-testid="submodule-init"]', { timeout: 20_000 });
  await page.screenshot({ path: join(root, "docs", "evidence", "288-git-submodules.png") });
  await page.locator('[data-testid="submodule-init"]').click();
  await page.waitForFunction(
    () => !document.querySelector('[data-testid="submodule-init"]'),
    undefined,
    { timeout: 60_000 },
  );
  assert.ok(
    (await stat(join(workspace, "vendor/lib/lib.txt"))).isFile(),
    "initializing checks the submodule out",
  );

  console.log("GIT EXTRAS PASS · 2 worktrees + dirty removal + submodule add/init");
} finally {
  await app.close();
}
