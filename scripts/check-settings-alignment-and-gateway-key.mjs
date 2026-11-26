import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards two settings details:
 *
 * - the shortcuts table keeps one fixed column grid, so keys, plugin ids and
 *   row actions line up no matter how long an individual id is;
 * - the gateway row offers an entry for its credential instead of only
 *   reporting "missing", and the saved key never reaches the renderer.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "settings-alignment");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

const env = { ...process.env };
delete env.OPENAI_API_KEY;
delete env.WANDERPILOT_GATEWAY_KEY;
// A remote endpoint without a key is the exact state that shows "凭据 缺失".
env.WANDERPILOT_GATEWAY_URL = "https://gateway.example.com/v1";

const errors = [];
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-section="shortcuts"]').click();
  await page.waitForSelector('[data-pw-ui="settings"] .shortcut-row', { timeout: 20_000 });

  const columns = await page.$$eval('[data-pw-ui="settings"] .shortcut-row', (rows) =>
    rows.map((row) => {
      const edge = (selector) => {
        const node = row.querySelector(selector);
        return node ? Math.round(node.getBoundingClientRect().right * 10) / 10 : null;
      };
      return {
        title: row.querySelector(".shortcut-title")?.textContent ?? "",
        key: edge(".shortcut-key"),
        plugin: edge(".shortcut-plugin"),
        actions: edge(".shortcut-actions"),
      };
    }),
  );
  assert(columns.length > 10, "the shortcut table lists the plugin commands");
  for (const column of ["key", "plugin", "actions"]) {
    const values = new Set(columns.map((row) => row[column]));
    assert.equal(
      values.size,
      1,
      `${column} column shares one right edge, got ${[...values].join(", ")}`,
    );
  }
  assert(
    columns.some((row) => row.title === "压缩对话"),
    "rows still render their command title",
  );
  const unbound = await page.locator('[data-pw-ui="settings"] .shortcut-key.empty').first().innerText();
  assert.equal(unbound.trim(), "未绑定", "unbound commands say so instead of showing a dash");
  await page.screenshot({ path: join(evidence, "228-settings-shortcuts-alignment.png") });

  await page.locator('[data-section="models"]').click();
  const gateway = page.locator('.model-group[data-group="workbench"]');
  await gateway.waitFor({ timeout: 20_000 });
  if (!(await gateway.evaluate((node) => node.open))) await gateway.locator("summary").click();
  await page.waitForFunction(
    () => document.querySelector('.model-group[data-group="workbench"]')?.open === true,
    undefined,
    { timeout: 5_000 },
  );
  const meta = gateway.locator(".model-group-meta");
  await meta.waitFor();
  let text = await meta.innerText();
  assert(text.includes("凭据 缺失"), `remote gateway reports missing credentials: ${text}`);
  const add = gateway.locator("[data-gateway-key]");
  assert.equal((await add.innerText()).trim(), "补充凭据", "missing credentials offer an entry");
  await page.screenshot({ path: join(evidence, "229-gateway-credentials-entry.png") });

  await add.click();
  const input = gateway.locator("[data-gateway-input]");
  await input.waitFor();
  const secret = "sk-local-test-123";
  await input.fill(secret);
  await gateway.locator('[data-gateway-form] [type="submit"]').click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('.model-group[data-group="workbench"] .model-group-meta')
        ?.textContent?.includes("已配置") ?? false,
    undefined,
    { timeout: 20_000 },
  );
  text = await gateway.locator(".model-group-meta").innerText();
  assert(!text.includes("缺失"), `saved credentials clear the warning: ${text}`);
  assert.equal(
    (await gateway.locator("[data-gateway-key]").innerText()).trim(),
    "更换",
    "a saved key can be replaced",
  );
  assert(
    !(await page.locator("body").innerText()).includes(secret),
    "the saved key never renders in the UI",
  );

  const stored = JSON.parse(await readFile(join(dataDir, "secrets.json"), "utf8"));
  assert(
    stored.entries?.["builtin.models"]?.apiKey,
    "the key lands in the plugin secret store",
  );
  await page.screenshot({ path: join(evidence, "230-gateway-credentials-saved.png") });

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log("ok · shortcut columns aligned · gateway credential entry and save");
} finally {
  await app.close();
}
