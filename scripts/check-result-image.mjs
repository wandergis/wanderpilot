import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * A real turn writes an SVG deliverable. The outcome card must show it as a
 * large image tile (not a bare row), and clicking it opens a full lightbox that
 * closes with Escape. Browser captures stay out of the artifact list.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "result-image-data");
const evidence = join(root, "docs", "evidence");
const targets = [1, 2, 3].map((index) => join(root, ".workbench", `result-image-poster-${index}.svg`));
await rm(dataDir, { recursive: true, force: true });
for (const target of targets) await rm(target, { force: true });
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
  await page.fill(
    '[data-testid="composer-input"]',
    "Use the write tool three times to create three 800x500 SVG posters: " +
      ".workbench/result-image-poster-1.svg, -2 and -3. Each has a dark background, a different " +
      "accent color (amber, teal, violet), a thin rule and a large word: ONE, TWO, THREE. " +
      "Do not touch other files. Then reply with exactly: posters ready",
  );
  await page.press('[data-testid="composer-input"]', "Enter");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("posters ready"),
      ),
    undefined,
    { timeout: 240_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 60_000,
  });
  const tiles = page.locator('[data-testid="turn-result-image"]');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="turn-result-image"]').length >= 3,
    undefined,
    { timeout: 30_000 },
  );
  const shots = await page
    .locator('[data-testid="turn-result-artifact"]')
    .evaluateAll((nodes) => nodes.filter((node) => node.textContent?.includes("browser-")).length);
  assert.equal(shots, 0, "browser captures are not listed as artifacts");

  await page.waitForFunction(() => {
    const img = document.querySelector('[data-testid="turn-result-image"] img');
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });
  const grid = await page.$eval(".turn-result-gallery", (node) => {
    const rect = node.getBoundingClientRect();
    const boxes = [...node.querySelectorAll('[data-testid="turn-result-image"]')].map((tile) =>
      tile.getBoundingClientRect(),
    );
    return {
      height: rect.height,
      rows: new Set(boxes.map((box) => Math.round(box.top))).size,
      tiles: boxes.length,
    };
  });
  assert.equal(grid.tiles, 3, "three image deliverables are listed");
  assert.equal(grid.rows, 1, `three images share one row (${grid.rows} rows)`);
  assert(grid.height < 260, `gallery stays compact (${Math.round(grid.height)}px tall)`);
  await page.screenshot({ path: join(evidence, "123-turn-result-image.png") });

  await tiles.last().locator(".turn-result-tile-preview").click();
  await page.waitForSelector(".image-lightbox img", { timeout: 15_000 });
  const size = await page.$eval(".image-lightbox img", (img) => ({
    width: img.getBoundingClientRect().width,
    height: img.getBoundingClientRect().height,
  }));
  assert(size.width > 600, `lightbox renders a large image (${size.width}px wide)`);
  await page.waitForTimeout(320);
  await page.screenshot({ path: join(evidence, "124-image-lightbox.png") });
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => !document.querySelector(".image-lightbox"),
    undefined,
    { timeout: 5_000 },
  );
  console.log(
    `result images · 3 tiles in one ${Math.round(grid.height)}px row · lightbox ${Math.round(size.width)}px · escape closes`,
  );
} finally {
  await app.close();
  for (const target of targets) await rm(target, { force: true });
}
