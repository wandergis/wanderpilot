import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

/**
 * Guards the packaged plugin catalog: builtin manifests use `%key%`
 * placeholders, so the DMG must ship plugin.nls.json and the plugin list must
 * show Chinese names and descriptions when the language is zh-CN.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "plugin-i18n");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await writeFile(join(dataDir, "settings.json"), `${JSON.stringify({ language: "zh-CN" }, null, 2)}\n`);

const executable = join(
  root,
  "release",
  "mac-arm64",
  "Pi Workbench.app",
  "Contents",
  "MacOS",
  "Pi Workbench",
);
const port = await new Promise((done) => {
  const server = createServer();
  server.listen(0, "127.0.0.1", () => {
    const { port: free } = server.address();
    server.close(() => done(free));
  });
});
const child = spawn(
  executable,
  [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(root, ".workbench", "plugin-i18n-chromium")}`,
  ],
  {
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      PI_WORKBENCH_DATA_DIR: dataDir,
      PI_WORKBENCH_CWD: root,
      PI_WORKBENCH_NATIVE: "off",
      PI_WORKBENCH_SHOW_INTERNALS: "1",
    },
  },
);
child.unref();
const stopApp = () => {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
};
process.on("exit", stopApp);

let browser;
for (let attempt = 0; attempt < 120 && !browser; attempt += 1) {
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  } catch {
    await new Promise((done) => setTimeout(done, 500));
  }
}
assert.ok(browser, "packaged app did not expose a CDP endpoint");

let page;
for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
  page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((candidate) => candidate.url().includes("renderer/index.html"));
  if (!page) await new Promise((done) => setTimeout(done, 500));
}
assert.ok(page, "packaged app did not open a window");
page.on("pageerror", (error) => console.error("[pageerror]", error.message));

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const plugins = await page.evaluate(() => window.workbenchBridge.invoke("plugins:list"));
  const placeholders = plugins.filter(
    (plugin) => plugin.name.includes("%") || (plugin.description ?? "").includes("%"),
  );
  assert.deepEqual(placeholders, [], "plugin list still shows %key% placeholders");

  const pluginDev = plugins.find((plugin) => plugin.id === "builtin.plugin-dev");
  assert.equal(pluginDev?.name, "插件开发");
  assert.match(pluginDev?.description ?? "", /内置技能/);
  assert.equal(plugins.find((plugin) => plugin.id === "builtin.rail")?.name, "活动栏");
  assert.equal(plugins.find((plugin) => plugin.id === "builtin.terminal")?.name, "终端");

  await page.click('[data-pw-ui="rail"] [data-action="plugins"]');
  await page.waitForSelector(".cu-row", { timeout: 30_000 });
  await page.screenshot({
    path: join(root, "docs", "evidence", "225-plugin-catalog-zh.png"),
    fullPage: true,
  });
  console.log(`plugin catalog zh-CN ok · ${plugins.length} plugins · docs/evidence/225-plugin-catalog-zh.png`);
} finally {
  await browser.close();
  stopApp();
}
