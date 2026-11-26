import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Recursive submodules: nested entries keep their depth and the parent shows a
 * nested count. `update --remote` confirms first, then moves the working-tree
 * checkout while leaving the gitlink as an unstaged superproject change.
 */
const exec = promisify(execFile);
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "submodule-remote");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
const library = join(base, "library");
const nested = join(base, "nested");
const env = { ...process.env, GIT_ALLOW_PROTOCOL: "file" };
const git = (cwd, ...args) =>
  exec("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd, env });

await rm(base, { recursive: true, force: true });
for (const dir of [dataDir, workspace, library, nested]) await mkdir(dir, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");

await writeFile(join(nested, "dep.txt"), "dep\n", "utf8");
await git(nested, "init", "-q");
await git(nested, "add", "-A");
await git(nested, "commit", "-q", "-m", "nested init");

await writeFile(join(library, "lib.txt"), "one\n", "utf8");
await git(library, "init", "-q");
await git(library, "add", "-A");
await git(library, "commit", "-q", "-m", "lib init");
await git(library, "submodule", "add", nested, "nested/dep");
await git(library, "commit", "-q", "-m", "add nested");

await writeFile(join(workspace, "app.txt"), "app\n", "utf8");
await git(workspace, "init", "-q");
await git(workspace, "add", "-A");
await git(workspace, "commit", "-q", "-m", "init");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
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

  await page.locator('[data-pw-ui="git"] [data-action="add-submodule"]').click();
  await page.waitForSelector('[data-testid="submodule-form"]', { timeout: 10_000 });
  await page.fill('[data-testid="submodule-url"]', library);
  await page.fill('[data-testid="submodule-path"]', "vendor/lib");
  await page.locator('[data-testid="submodule-add-confirm"]').click();

  const rows = page.locator('[data-testid="submodule-row"]');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="submodule-row"]').length === 2,
    undefined,
    { timeout: 60_000 },
  );
  const parent = page.locator('[data-testid="submodule-row"][data-path="vendor/lib"]');
  const child = page.locator(
    '[data-testid="submodule-row"][data-path="vendor/lib/nested/dep"]',
  );
  assert.equal(await parent.getAttribute("data-depth"), "0", "the top-level entry starts at depth 0");
  assert.equal(await child.getAttribute("data-depth"), "1", "the recursive entry nests one level");
  assert.match(await parent.innerText(), /含 1 个嵌套/, "the parent shows its recursive count");
  assert.match(await child.innerText(), /未初始化/, "the nested entry keeps its own status");
  assert.equal(await rows.count(), 2);
  const columns = await page
    .locator('[data-testid="submodule-row"] .g-sub-col')
    .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
  assert.equal(new Set(columns).size, 1, "recursive rows share one text column");
  await page.screenshot({ path: join(root, "docs", "evidence", "290-submodule-recursive.png") });
  await git(workspace, "add", "-A");
  await git(workspace, "commit", "-q", "-m", "add submodule");

  await writeFile(join(library, "lib.txt"), "two\n", "utf8");
  await git(library, "add", "-A");
  await git(library, "commit", "-q", "-m", "lib second");
  const remoteHead = (await exec("git", ["rev-parse", "HEAD"], { cwd: library })).stdout.trim();

  await parent.locator('[data-testid="submodule-remote"]').click();
  const confirm = page.locator('[data-testid="submodule-remote-confirm"]');
  await confirm.waitFor({ timeout: 5_000 });
  assert.match(await confirm.innerText(), /记录的提交/, "the confirmation explains the pin move");
  assert.match(await confirm.innerText(), /嵌套的 1 个子模块/, "the confirmation covers recursion");
  await page.screenshot({ path: join(root, "docs", "evidence", "291-submodule-remote-confirm.png") });
  await page.locator('[data-testid="submodule-remote-apply"]').click();

  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="submodule-row"]')].some(
        (row) =>
          row.getAttribute("data-path") === "vendor/lib" &&
          /提交不一致/.test(row.textContent ?? ""),
      ),
    undefined,
    { timeout: 60_000 },
  );
  const checkout = await exec("git", ["-C", join(workspace, "vendor/lib"), "rev-parse", "HEAD"]);
  assert.equal(checkout.stdout.trim(), remoteHead, "the working tree moved to the remote tip");
  const staged = await exec("git", ["-C", workspace, "diff", "--cached", "--name-only"]);
  assert.equal(staged.stdout.trim(), "", "--remote leaves the gitlink unstaged");
  const dirty = await exec("git", ["-C", workspace, "status", "--porcelain", "vendor/lib"]);
  assert.equal(dirty.stdout.trim(), "M vendor/lib", "the pin move shows up for review");
  await page.screenshot({ path: join(root, "docs", "evidence", "292-submodule-remote.png") });

  console.log("SUBMODULE REMOTE PASS · recursive depth + confirmed --remote");
} finally {
  await app.close();
}
