import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Composer thumbnails and sent message images must both open the shared
 * full-screen lightbox, and Escape must close it without removing the chip.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "image-preview-data");
const evidence = join(root, "docs", "evidence");
const sample = join(evidence, "71-runtime-deps.png");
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

  await page.setInputFiles('[data-testid="image-input"]', sample);
  await page.waitForSelector('[data-testid="image-chip"]', { timeout: 10_000 });
  await page.locator(".composer-image-open").click();
  await page.waitForSelector(".image-lightbox img", { timeout: 15_000 });
  const composerWidth = await page.$eval(
    ".image-lightbox img",
    (img) => img.getBoundingClientRect().width,
  );
  assert(composerWidth > 600, `composer lightbox is large (${composerWidth}px wide)`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(evidence, "172-composer-image-lightbox.png") });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".image-lightbox"), undefined, {
    timeout: 5_000,
  });
  assert.equal(
    await page.locator('[data-testid="image-chip"]').count(),
    1,
    "previewing must not remove the attachment",
  );
  console.log(`composer image · opens ${Math.round(composerWidth)}px lightbox · escape closes`);

  await page.fill('[data-testid="composer-input"]', "Describe this screenshot in one line.");
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector('[data-testid="user-image"]', { timeout: 30_000 });
  await page.locator(".user-image-open").last().click();
  await page.waitForSelector(".image-lightbox img", { timeout: 15_000 });
  const messageWidth = await page.$eval(
    ".image-lightbox img",
    (img) => img.getBoundingClientRect().width,
  );
  assert(messageWidth > 600, `message lightbox is large (${messageWidth}px wide)`);
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(evidence, "173-message-image-lightbox.png") });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".image-lightbox"), undefined, {
    timeout: 5_000,
  });
  console.log(`message image · opens ${Math.round(messageWidth)}px lightbox · escape closes`);

  // Long screenshots open at fit-width with vertical scrolling and zoom controls.
  await page.setInputFiles(
    '[data-testid="image-input"]',
    join(evidence, "184-widget-screenshot-full.png"),
  );
  await page.waitForSelector('[data-testid="image-chip"]', { timeout: 10_000 });
  await page.locator(".composer-image-open").last().click();
  await page.waitForSelector(".image-lightbox img", { timeout: 15_000 });
  await page.waitForFunction(
    () => {
      const img = document.querySelector(".image-lightbox img");
      return img instanceof HTMLImageElement && img.style.width !== "";
    },
    undefined,
    { timeout: 10_000 },
  );
  const stageInfo = () =>
    page.evaluate(() => {
      const stage = document.querySelector(".image-lightbox-stage");
      const img = document.querySelector(".image-lightbox img");
      return {
        viewport: stage.clientWidth,
        clientHeight: stage.clientHeight,
        scrollHeight: stage.scrollHeight,
        imgWidth: img.getBoundingClientRect().width,
        zoom: document.querySelector(".image-lightbox-zoom-level")?.textContent,
      };
    });
  const longFit = await stageInfo();
  assert(
    longFit.imgWidth <= longFit.viewport + 1,
    `long image fits the viewer width (${longFit.imgWidth} <= ${longFit.viewport})`,
  );
  assert(longFit.scrollHeight > longFit.clientHeight, "long image is scrollable");
  await page.evaluate(() => {
    document.querySelector(".image-lightbox-stage").scrollTop = 400;
  });
  assert.equal(
    await page.$eval(".image-lightbox-stage", (stage) => stage.scrollTop),
    400,
    "long image stage scrolls",
  );
  await page.locator(".image-lightbox-zoom button").nth(2).click();
  await page.waitForTimeout(200);
  assert((await stageInfo()).imgWidth > longFit.imgWidth, "zoom in enlarges the long image");
  await page.screenshot({ path: join(evidence, "298-long-image-zoom.png") });
  await page.locator(".image-lightbox-zoom button").nth(3).click();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".image-lightbox"), undefined, {
    timeout: 5_000,
  });
  console.log(
    `long image · fit ${longFit.zoom} · scrollable ${longFit.scrollHeight}px · zoom in works`,
  );
  console.log("IMAGE PREVIEW PASS");
} finally {
  await app.close();
}
