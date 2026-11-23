/**
 * Checks that a plugin which cannot work says so before it is installed.
 *
 * dsh-theme-holo installs cleanly, reports active with no error, and changes
 * nothing on screen — it queries dsh's own markup. Every reason was visible at
 * scan time, so the card should say it.
 *
 * Run with: node scripts/check-dsh-blocker.mjs
 */
import { _electron as electron } from "playwright";
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-dsh-blocker");
const SOURCE = "/tmp/holo/package";

if (!existsSync(SOURCE)) {
  console.error("missing " + SOURCE);
  process.exit(1);
}

await rm(dataDir, { recursive: true, force: true });
const cached = join(dataDir, "dsh-market", "packages", "dsh-theme-holo", "1.0.10");
await mkdir(cached, { recursive: true });
await cp(SOURCE, cached, { recursive: true });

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
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const fetched = await page.evaluate(async () =>
    window.workbenchBridge.invoke("dsh-import:market-fetch", ["dsh-theme-holo"]),
  );
  const item = fetched.items[0];
  console.log("compatibility:", JSON.stringify(item?.compatibility, null, 1));

  // The panel reads from its own state, so drive it the way a user would.
  await page.click('[data-pw-ui="rail"] [data-action="plugins"]');
  await page.waitForSelector('[data-pw-ui="customize"]', { timeout: 15_000 });
  await page.locator('[data-plugin-tab="experimental"]').click();
  await page.waitForTimeout(800);
  // The panel shows the local profile by default; the market list is its own
  // source, so switch and search rather than injecting state.
  const marketTab = page.locator('[data-dsh-source="market"]');
  if ((await marketTab.count()) > 0) {
    await marketTab.first().click();
    await page.waitForTimeout(600);
  }
  const search = page.locator(".cu-dsh-market-search");
  if ((await search.count()) > 0) {
    await search.first().fill("dsh-theme-holo");
    await search.first().press("Enter");
    await page.waitForTimeout(6000);
  }

  // What is actually on screen beats guessing at selectors.
  // Compatibility is only knowable after the tarball is fetched; the card says
  // so itself. Fetch first, then read the card.
  const fetchButton = page.locator(".cu-dsh-market-list [data-dsh-fetch]").first();
  if ((await fetchButton.count()) > 0) {
    await fetchButton.click();
    await page.waitForTimeout(6000);
  }

  const panel = await page.evaluate(() => {
    const host = document.querySelector('[data-pw-ui="customize"]');
    if (!host) return "no-panel";
    return {
      items: [...host.querySelectorAll("[data-dsh-item]")].map((el) => el.getAttribute("data-dsh-item")).slice(0, 10),
      source: host.querySelector("[data-dsh-source].active")?.getAttribute("data-dsh-source"),
      marketRows: host.querySelector(".cu-dsh-market-list")?.children.length ?? -1,
      text: host.innerText.replace(/\s+/g, " ").slice(0, 300),
    };
  });
  console.log("panel:", JSON.stringify(panel).slice(0, 700));

  const row = page.locator(".cu-dsh-market-list > *").first();
  if ((await row.count()) === 0) {
    console.log("row: not listed (the market list may need a fetch in the UI)");
  } else {
    const text = await row.innerText();
    console.log("row text:", JSON.stringify(text.slice(0, 300)));
    const blocker = row.locator(".cu-dsh-blocker");
    console.log("blocker present:", (await blocker.count()) > 0);
    if ((await blocker.count()) > 0) console.log("blocker text:", JSON.stringify(await blocker.innerText()));
  }

  await page.locator(".cu-dsh-market-list").first().screenshot({ path: "/tmp/holo-blocker.png" });
  console.log("shot: /tmp/holo-blocker.png");

  // Measure the line so the layout claim is a number, not an impression.
  const box = await page.evaluate(() => {
    const element = document.querySelector(".cu-dsh-blocker");
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      font: style.fontSize,
      radius: style.borderRadius,
      border: style.borderLeftWidth,
    };
  });
  console.log("blocker box:", JSON.stringify(box));

  console.log("errors:", errors.slice(0, 3));
} finally {
  await app.close();
}