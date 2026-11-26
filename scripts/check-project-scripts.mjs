import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the Scripts card: package.json scripts from the workspace and its
 * pnpm workspace packages are listed, and running one goes through the same
 * process service the Processes strip reads.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "project-scripts-data");
const workspace = join(root, ".workbench", "project-scripts-workspace");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await rm(workspace, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(join(workspace, "apps", "child"), { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify({ language: "zh-CN" })}\n`,
);
await writeFile(
  join(workspace, "package.json"),
  `${JSON.stringify({
    name: "scripts-demo",
    private: true,
    scripts: {
      hello: "echo hello-from-scripts",
      long: "echo a very long command that should stay single line in the card",
    },
  })}\n`,
);
await writeFile(join(workspace, "pnpm-workspace.yaml"), 'packages:\n  - "apps/*"\n');
await writeFile(
  join(workspace, "apps", "child", "package.json"),
  `${JSON.stringify({ name: "@demo/child", scripts: { start: "echo child-start" } })}\n`,
);
await writeFile(join(workspace, "pnpm-lock.yaml"), "");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1180, 900));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  const discovered = await invoke("scripts:list");
  assert.deepEqual(
    discovered.map((entry) => entry.relativeDir),
    ["", "apps/child"],
    "root package and pnpm workspace package are discovered",
  );
  assert.equal(discovered[0].manager, "pnpm");
  assert.deepEqual(
    discovered[0].scripts.map((entry) => entry.name),
    ["hello", "long"],
  );

  const card = page.locator('[data-pw-ui="scripts"]');
  await card.waitFor({ state: "visible", timeout: 20_000 });
  assert.match(await card.locator(".sc-title").innerText(), /脚本 \(3\)/);
  assert.equal(await card.locator(".sc-summary").innerText(), "2 个包");
  assert.equal(await card.locator(".sc-body").isHidden(), true, "starts collapsed");

  await card.locator('[data-action="toggle"]').click();
  await page.waitForTimeout(300);
  assert.equal(await card.locator(".sc-group").count(), 2);
  assert.equal(await card.locator(".sc-row").count(), 3);
  assert.equal(
    await card.locator('.sc-row[data-script="long"] .sc-cmd').innerText(),
    "pnpm run long",
  );
  await page.screenshot({ path: join(evidence, "271-project-scripts.png") });

  await card.locator('.sc-row[data-script="hello"] [data-run]').click();
  await page.waitForTimeout(1800);
  const processes = await invoke("processes:list");
  const started = processes.find((entry) => entry.name === "hello");
  assert.ok(started, "the script shows up as a background process");
  assert.equal(started.command, "pnpm run hello");
  assert.equal(resolve(started.cwd), resolve(workspace));
  assert.equal(started.success, true, "the script finished successfully");
  const output = await invoke("processes:output", started.id, 50);
  assert.match(output.map((line) => line.text).join("\n"), /hello-from-scripts/);
  assert.equal(
    await page.locator('[data-pw-ui="processes"]').isVisible(),
    true,
    "running a script focuses the processes strip",
  );
  console.log("PROJECT SCRIPTS PASS", discovered.length);
} finally {
  await app.close();
}
