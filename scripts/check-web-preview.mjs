import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const workspace = join(root, ".workbench", "web-preview-workspace");
const dataDir = join(root, ".workbench", "web-preview-data");
await rm(workspace, { recursive: true, force: true });
await rm(dataDir, { recursive: true, force: true });
await mkdir(workspace, { recursive: true });
await writeFile(
  join(workspace, "styles.css"),
  "#hero{color:rgb(12,34,56);font-family:Georgia,serif}",
);
await writeFile(
  join(workspace, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><title>Preview One</title><link rel="stylesheet" href="styles.css"></head><body><h1 id="hero">File preview works</h1></body></html>`,
);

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
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[console:error]", message.text());
  });
  const invoke = (method, ...args) =>
    page.evaluate(
      ([name, values]) => window.workbenchBridge.invoke(name, ...values),
      [method, args],
    );
  const capture = async (name) => {
    const image = await app.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      return (await window.capturePage()).toPNG().toString("base64");
    });
    await writeFile(join(root, "docs", "evidence", name), Buffer.from(image, "base64"));
    console.log("screenshot", `docs/evidence/${name}`);
  };
  const row = () => page.locator('file-tree-container [data-item-path="index.html"]');
  const inspectFiles = async () => {
    await page.click('.panel-tab[data-panel="files.inspector"]');
    await page.click('[data-pw-ui="files"] .f-tab[data-tab="files"]');
    await page.waitForSelector('[data-pw-ui="files"] .f-tree', { timeout: 10_000 });
  };
  const openMenu = async () => {
    await row().click({ button: "right" });
    await page.waitForSelector(".f-menu", { timeout: 5_000 });
    return page.locator(".f-menu .f-menu-item").allInnerTexts();
  };

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await inspectFiles();
  await page.waitForTimeout(800);

  const items = await openMenu();
  console.log("web file menu", items);
  assert(items.includes("Open in editor"), "the web file menu offers the editor");
  assert(items.includes("Open in browser"), "the web file menu offers the browser");
  await page.locator(".f-menu .f-menu-item", { hasText: "Open in browser" }).click();
  await page.waitForSelector('[data-panel-pane="browser.panel"]', { timeout: 15_000 });
  await page.waitForTimeout(1600);
  const guest = JSON.parse(
    await invoke(
      "browser:evaluate",
      "JSON.stringify({title:document.title,h1:document.querySelector('#hero')?.textContent,color:getComputedStyle(document.querySelector('#hero')).color,url:location.href})",
    ),
  );
  console.log("guest", guest);
  assert.equal(guest.title, "Preview One", "the local page title reaches the tab");
  assert.equal(guest.h1, "File preview works", "local HTML renders in the webview");
  assert.equal(guest.color, "rgb(12, 34, 56)", "relative stylesheets load next to the page");
  assert(guest.url.startsWith("file://"), "local previews use a file URL");
  await capture("browser-file-preview.png");

  await inspectFiles();
  await page.waitForTimeout(300);
  await openMenu();
  await page.locator(".f-menu .f-menu-item", { hasText: "Open in editor" }).click();
  await page.waitForSelector('[data-pw-ui="files"] .f-preview-name', { timeout: 10_000 });
  assert.equal(
    await page.locator('[data-pw-ui="files"] .f-preview-name').innerText(),
    "index.html",
  );
  await page.waitForSelector('[data-pw-ui="files"] .f-preview [data-action="browser"]', {
    timeout: 5_000,
  });
  console.log("editor header offers the browser");
  await page.click('[data-pw-ui="files"] .f-preview [data-action="close"]');
  await page.click('[data-pw-ui="files"] .f-tab[data-tab="artifacts"]');

  const artifactRow = page
    .locator('[data-pw-ui="files"] .f-output', { hasText: "index.html" })
    .first();
  await artifactRow.waitFor({ timeout: 10_000 });
  await artifactRow.hover();
  await capture("artifact-web-action.png");
  await artifactRow.locator('[title="Open in browser"]').click();
  await page.waitForTimeout(1500);
  assert.equal(
    await invoke("browser:evaluate", "document.querySelector('#hero')?.textContent"),
    "File preview works",
  );
  assert.equal(
    await page.locator('[data-pw-ui="browser"] .b-tab').count(),
    1,
    "reopening the same file reuses its preview tab",
  );
  console.log("artifact row opens the same preview tab");
  await capture("artifact-open-in-browser.png");
} finally {
  await app.close();
}

console.log("WEB PREVIEW PASS");
