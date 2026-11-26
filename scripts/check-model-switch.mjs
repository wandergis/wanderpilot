import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Settings -> Providers is the default-model surface. This check covers three
 * regressions that made switching feel broken:
 *  1. the catalog was cached for 15s, so the DEFAULT badge stayed on the old row;
 *  2. provider rows dropped the vision/reasoning marks shown by the editor chips;
 *  3. the stored 128k fallback could shadow a model's own context window.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "model-switch");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });
await mkdir(dataDir, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  const before = await invoke("snapshot");
  assert.equal(before.activeModel?.id, "qoder/dfmodel", "starts on the configured default");

  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-section="models"]').click();
  await page.waitForSelector(".model-row", { timeout: 15_000 });

  const defRow = page.locator('.model-row[data-model="qoder/dfmodel"]');
  await defRow.waitFor();
  assert.equal((await defRow.locator(".pe-mark").count()) >= 2, true, "model row shows vision + reasoning marks");
  assert.equal(await defRow.locator(".model-ctx").innerText(), "204.8k", "model row shows its own context window");
  assert.equal(
    (await page.locator(".model-current .pui-tag").innerText()).toLowerCase(),
    "default",
    "current card is labelled Default",
  );
  assert.equal(
    (await page.locator(".model-current .model-name .pe-mark").count()) >= 2,
    true,
    "current model card carries the capability marks too",
  );

  const target = page.locator('.model-row[data-model="qoder/qmodel_38max"]');
  await target.click();
  await page.waitForFunction(
    () =>
      document.querySelector(".model-row.active")?.getAttribute("data-model") ===
      "qoder/qmodel_38max",
    undefined,
    { timeout: 5_000 },
  );
  assert.equal(
    (await page.locator(".model-current .model-name").innerText()).includes("Qwen3.8 Max"),
    true,
    "the default card follows the switch immediately",
  );

  const after = await invoke("snapshot");
  assert.equal(after.activeModel?.id, "qoder/qmodel_38max", "engine switched to the new model");
  const activeRow = after.models.find((model) => model.active);
  assert.equal(activeRow?.id, "qoder/qmodel_38max", "catalog flags the new model without waiting for cache expiry");
  assert.equal(activeRow?.contextWindow, 204800, "model keeps its declared context window");

  await page.screenshot({ path: join(evidence, "170-model-switch.png"), animations: "disabled" });

  await page.locator('[data-action="close"]').click();
  await page.waitForSelector('[data-testid="composer-input"]', { timeout: 10_000 });
  await page.evaluate(() =>
    window.workbenchBridge.invoke("agent:prompt", {
      text: "只回复两个字：收到",
      context: [],
      images: [],
    }),
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".assistant-footer") &&
      !document.querySelector('[data-testid="turn-status"]'),
    undefined,
    { timeout: 120_000 },
  );
  const done = await invoke("snapshot");
  assert.equal(done.activeModel?.id, "qoder/qmodel_38max", "the following turn runs on the switched model");
  const reply = await page.locator('[data-testid="assistant-message"]').last().innerText();
  assert.ok(reply.trim().length > 0, "the switched model answered");

  console.log(`model switch passed · ${done.activeModel.provider}/${done.activeModel.id} · rows=${after.models.length}`);
} finally {
  await app.close();
}
