import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "runtime-deps-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  const report = await invoke("runtime:inspect");
  const byId = Object.fromEntries(report.tools.map((tool) => [tool.id, tool]));
  assert.equal(report.tools.length, 7, `expected 7 probes, got ${report.tools.length}`);
  assert.equal(byId.rg?.found, true, "rg should resolve");
  assert.equal(byId.fd?.found, true, "fd should resolve");
  console.log(
    "runtime probes:",
    report.tools.map((tool) => `${tool.id}=${tool.source}`).join(" "),
  );

  await invoke("commands:invoke", "settings.open");
  await page.waitForSelector('[data-pw-ui="settings"] [data-section="runtime"]', {
    timeout: 15_000,
  });
  await page.locator('[data-pw-ui="settings"] [data-section="runtime"]').click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-pw-ui="settings"] .set-row').length >= 7 &&
      !document.body.textContent.includes("Probing commands"),
    undefined,
    { timeout: 15_000 },
  );
  const rows = await page.locator('[data-pw-ui="settings"] .set-row').count();
  assert.equal(rows, 7, `expected 7 runtime rows, got ${rows}`);
  const panelText = await page.locator('[data-pw-ui="settings"] .set-content').innerText();
  for (const id of ["rg", "fd", "git", "node", "npx", "duckdb", "bash"]) {
    assert.ok(panelText.includes(id), `panel should list ${id}`);
  }
  await page.screenshot({ path: join(evidence, "71-runtime-deps.png") });
  console.log("RUNTIME DEPS PASS");
} finally {
  await app.close();
}
