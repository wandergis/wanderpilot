import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "app-pages-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const errors = [];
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

const assertPage = async (page, name) => {
  const panel = page.locator('[data-testid="app-page"]');
  await panel.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(250);
  const [box, workspace, style] = await Promise.all([
    panel.boundingBox(),
    page.locator(".workspace").boundingBox(),
    page.evaluate(() => {
      const panel = document.querySelector('[data-testid="app-page"]');
      const panelStyle = panel ? getComputedStyle(panel) : undefined;
      return {
        radius: panelStyle?.borderTopLeftRadius,
        border: panelStyle?.borderTopWidth,
        shadow: panelStyle?.boxShadow,
      };
    }),
  ]);
  assert(box, `${name}: page has a box`);
  assert(workspace, `${name}: workspace has a box`);
  assert(Math.abs(box.x - (workspace.x + 54)) < 2, `${name}: page starts after the activity rail`);
  assert(Math.abs(box.y - workspace.y) < 2, `${name}: page aligns with the workspace top`);
  assert(Math.abs(box.width - (workspace.width - 54)) < 2, `${name}: page fills the content width`);
  assert(
    Math.abs(box.height - workspace.height) < 2,
    `${name}: page fills the workspace height (${box.height} vs ${workspace.height})`,
  );
  assert.equal(style.radius, "0px", `${name}: square page corners`);
  assert.equal(style.border, "0px", `${name}: no dialog border`);
  assert.equal(style.shadow, "none", `${name}: no dialog shadow`);
  const railVisible = await page.locator(".rail").isVisible();
  assert(railVisible, `${name}: the activity rail stays visible`);
  const rails = await page.evaluate(() => {
    const read = (selector) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).display : "missing";
    };
    return {
      sidebar: read(".sidebar-resizer"),
      inspector: read(".inspector-resizer"),
    };
  });
  for (const [side, display] of Object.entries(rails)) {
    assert(
      display === "none" || display === "missing",
      `${name}: the ${side} resize rail is hidden behind the page (${display})`,
    );
  }
};

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForSelector('[data-pw-ui="settings-entry"] .se-btn', { timeout: 15_000 });

  await page.click('[data-pw-ui="settings-entry"] .se-btn');
  await assertPage(page, "settings");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, "137-settings-page.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });
  const restoredRail = await page.evaluate(
    () => getComputedStyle(document.querySelector(".sidebar-resizer")).display,
  );
  assert.notEqual(restoredRail, "none", "closing the page brings the sidebar resize rail back");

  await page.click('[data-pw-ui="rail"] [data-action="plugins"]');
  await assertPage(page, "customize");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, "138-customize-page.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });

  await page.click('[data-pw-ui="memory-rail"] .mrw-btn');
  await assertPage(page, "memory");
  const railState = () =>
    page.$eval('[data-pw-ui="memory-rail"] .mrw-btn', (button) => ({
      active: button.classList.contains("active"),
      pressed: button.getAttribute("aria-pressed"),
      background: getComputedStyle(button).backgroundColor,
      bar: getComputedStyle(button, "::before").backgroundColor,
    }));
  const lit = await railState();
  assert(lit.active && lit.pressed === "true", "memory rail button is selected while the page is open");
  assert(lit.background !== "rgba(0, 0, 0, 0)", "the selected rail button gets a raised surface");
  assert(lit.bar !== "rgba(0, 0, 0, 0)", "the selected rail button shows the accent bar");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, "139-memory-page.png"), fullPage: true });

  await page.locator('.mw-instr-row[data-scope="project"]').click();
  await page.waitForFunction(
    () => document.querySelector(".mw-view-text.mono")?.textContent?.includes("WanderPilot"),
    undefined,
    { timeout: 15_000 },
  );
  assert(
    (await page.locator('[data-testid="app-page"]').count()) === 1,
    "AGENTS.md stays inside the memory page",
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(evidence, "140-agents-in-app.png"), fullPage: true });

  await page.locator('[data-role="detail"] .mw-view-actions button').first().click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });
  const cleared = await railState();
  assert(!cleared.active && cleared.pressed === "false", "closing the page clears the rail selection");
  await page.waitForSelector('.f-ftab-name:text-is("AGENTS.md")', { timeout: 15_000 });
  const inspectorVisible = await page
    .locator('aside.inspector, [data-testid="inspector"]')
    .first()
    .isVisible()
    .catch(() => false);
  assert(inspectorVisible, "the explicit open action reveals the in-app file panel");

  assert.deepEqual(errors, [], `renderer errors: ${errors.join("\n")}`);
  console.log("APP PAGES E2E PASS");
} finally {
  await app.close();
}
