import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards two settings details:
 *
 * - the shortcuts table keeps one fixed column grid, so keys, plugin ids and
 *   row actions line up no matter how long an individual id is;
 * - the settings page no longer advertises a built-in gateway, since every
 *   model source is a provider now.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "settings-alignment");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

const env = { ...process.env };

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

  // Every model source is a provider now. The built-in gateway this script used
  // to exercise no longer registers anything, so the only thing worth asserting
  // here is that its rows are gone rather than lying about a provider that is not
  // there.
  await page.locator('[data-section="models"]').click();
  await page.waitForTimeout(800);
  // `127.0.0.1:3425` is legitimate here — it is the magpie preset's endpoint, and
  // magpie is an ordinary provider. What must be gone is the *gateway* framing:
  // a provider group for `workbench`, or a key form hanging off its meta row.
  const body = await page.locator("body").innerText();
  assert(
    !body.includes("OpenAI Key") && !body.includes("OpenAI key"),
    "no gateway key row is advertised",
  );
  assert.equal(
    await page.locator('.model-group[data-group="workbench"]').count(),
    0,
    "no provider group for the built-in gateway",
  );
  assert.equal(
    await page.locator("[data-gateway-key]").count(),
    0,
    "no gateway credential entry hangs off a provider row",
  );

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log("ok · shortcut columns aligned · no phantom gateway rows");
} finally {
  await app.close();
}
