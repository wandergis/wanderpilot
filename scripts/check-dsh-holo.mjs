/**
 * Tries dsh-theme-holo end to end.
 *
 * This package is not a theme in the dsh manifest sense — there is no
 * `dsh.themes` field. It is a client plugin that paints its own visual layer by
 * touching documentElement and appending a <style> tag. So "does the theme
 * apply" means "did the page change", not "did a theme id show up in settings".
 *
 * Run with: node scripts/check-dsh-holo.mjs
 */
import { _electron as electron } from "playwright";
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-dsh-holo");
const SOURCE = "/tmp/holo/package";

if (!existsSync(SOURCE)) {
  console.error("missing " + SOURCE);
  process.exit(1);
}

await rm(dataDir, { recursive: true, force: true });
const cached = join(dataDir, "dsh-market", "packages", "dsh-theme-holo", "1.0.10");
await mkdir(cached, { recursive: true });
await cp(SOURCE, cached, { recursive: true });

const logs = [];
const errors = [];
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: dataDir,
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    DSH_HOME: join(dataDir, "dsh-home"),
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push((error.stack ?? String(error)).slice(0, 300)));
  page.on("console", (message) => {
    const text = message.text();
    logs.push(text.slice(0, 240));
    if (message.type() === "error") errors.push(text.slice(0, 300));
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const before = await page.evaluate(() => ({
    styleTags: document.querySelectorAll("style").length,
    rootClass: document.documentElement.className,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  }));
  console.log("before:", JSON.stringify(before));

  const fetched = await page.evaluate(async () =>
    window.workbenchBridge.invoke("dsh-import:market-fetch", ["dsh-theme-holo"]),
  );
  console.log(
    "market:",
    fetched.items.map((item) => ({ id: item.id, kind: item.kind, hostable: item.hostable })),
  );

  const item = fetched.items[0];
  if (!item) throw new Error("market returned no item");

  const result = await page.evaluate(
    async (id) => window.workbenchBridge.invoke("dsh-import:import", { ids: [id], overwrite: true }),
    item.id,
  );
  console.log("imported:", result.imported, "pluginIds:", result.pluginIds);
  console.log("skipped:", JSON.stringify(result.skipped).slice(0, 400));

  await page.waitForTimeout(4000);

  const list = await page.evaluate(async () => window.workbenchBridge.invoke("plugins:list"));
  const plugin = list.find((entry) => entry.id?.includes("holo"));
  console.log("plugin:", plugin && { id: plugin.id, status: plugin.status, error: plugin.error });

  const after = await page.evaluate(() => ({
    styleTags: document.querySelectorAll("style").length,
    rootClass: document.documentElement.className,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    // Anything the plugin appended to the document root.
    extraNodes: [...document.body.children]
      .map((element) => element.getAttribute("data-testid") || element.className?.toString().slice(0, 40) || element.tagName)
      .slice(0, 14),
    canvases: document.querySelectorAll("canvas").length,
    videos: [...document.querySelectorAll("video")].map((video) => (video.src || "").slice(-40)),
  }));
  console.log("after:", JSON.stringify(after).slice(0, 600));

  const slotText = await page
    .locator('[data-testid="persistent-overlay"]')
    .innerText()
    .catch(() => "");
  console.log("overlay text:", JSON.stringify(slotText.slice(0, 200)));

  console.log("chunk logs:", logs.filter((line) => line.includes("dsh-chunk")).slice(0, 5));
  console.log("errors:", errors.slice(0, 3));
} finally {
  await app.close();
}