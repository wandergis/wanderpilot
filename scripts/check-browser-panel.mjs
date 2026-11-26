import { createServer } from "node:http";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "browser-panel");
const evidence = join(root, "docs", "evidence");
await mkdir(dataDir, { recursive: true });

const server = createServer((request, response) => {
  const beta = (request.url ?? "").includes("beta");
  const title = beta ? "Preview — Beta" : "Docs — Alpha";
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
      "<style>body{font:15px/1.65 -apple-system,sans-serif;margin:42px;color:#1f2328;background:#fff}" +
      "h1{font-size:20px;margin:0 0 8px}p{color:#57606a;margin:6px 0}</style></head><body>" +
      `<h1>${title}</h1><p>Local fixture for the browser panel check.</p>` +
      `<p><code>${request.url}</code></p></body></html>`,
  );
});
await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
const port = server.address().port;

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
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1200);

  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', `http://127.0.0.1:${port}/alpha`);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForFunction(
    () => document.querySelector("[data-pw-ui=\"browser\"] .b-tab.active .b-tab-title")?.textContent?.includes("Alpha"),
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "18-browser-panel.png") });

  await page.click('[data-pw-ui="browser"] [data-action="new-tab"]');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="browser"] [data-testid="browser-tab"]').length === 2,
    undefined,
    { timeout: 15_000 },
  );
  await page.fill('[data-pw-ui="browser"] [data-role="address"]', `http://127.0.0.1:${port}/beta`);
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await page.waitForFunction(
    () => document.querySelector("[data-pw-ui=\"browser\"] .b-tab.active .b-tab-title")?.textContent?.includes("Beta"),
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "61-browser-tabs.png") });

  console.log("BROWSER PANEL PASS");
} finally {
  await app.close();
  server.close();
}
