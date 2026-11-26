import assert from "node:assert/strict";
import { appendFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const evidence = join(root, "docs", "evidence");
await mkdir(evidence, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "terminal-menu")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

const screen = (page) =>
  page.evaluate(() => {
    const host = document.querySelector(".t-term:not([hidden]) .xterm-rows");
    return host?.textContent ?? "";
  });

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log("[console]", message.text());
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1240, 820);
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="terminal.panel"]').click();
  await page.waitForSelector('[data-panel-pane="terminal.panel"] .xterm', { timeout: 20_000 });
  await page.waitForTimeout(1200);

  const termBox = await page.locator(".t-term:not([hidden]) .xterm").boundingBox();
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 40);
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60, { button: "right" });
  const menu = page.locator(".wb-term-menu");
  await menu.waitFor({ timeout: 5_000 });
  const labels = await menu.locator('[role="menuitem"]').evaluateAll((nodes) =>
    nodes.map((node) => node.innerText.replace(/\s+/g, " ").trim()),
  );
  for (const expected of ["Copy", "Paste", "Select all", "Clear scrollback", "Restart shell", "Read-only", "New terminal", "Close terminal"]) {
    assert(
      labels.some((label) => label.startsWith(expected)),
      `menu offers ${expected}: ${labels.join(" | ")}`,
    );
  }
  await page.screenshot({ path: join(evidence, "160-terminal-menu.png") });

  await menu.locator('[role="menuitem"]', { hasText: "Select all" }).click();
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60, { button: "right" });
  await menu.waitFor({ timeout: 5_000 });
  const copyItem = menu.locator('[role="menuitem"]').first();
  assert(!(await copyItem.isDisabled()), "Copy enables once the buffer has a selection");
  await copyItem.click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert(copied.trim().length > 0, "Copy puts the selection on the clipboard");

  await page.evaluate(() => navigator.clipboard.writeText("echo pasted-ok\n"));
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60, { button: "right" });
  await menu.waitFor({ timeout: 5_000 });
  await menu.locator('[role="menuitem"]', { hasText: "Paste" }).click();
  await page.waitForTimeout(1200);
  assert((await screen(page)).includes("pasted-ok"), "Paste writes the clipboard into the shell");

  const before = await screen(page);
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60, { button: "right" });
  await menu.waitFor({ timeout: 5_000 });
  await menu.locator('[role="menuitem"]', { hasText: "Read-only" }).click();
  await page.waitForTimeout(300);
  const chip = await page.locator(".t-tab.active .t-tab-ro").innerText();
  assert.equal(chip.trim().toLowerCase(), "read-only", "the active tab shows the read-only chip");
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60);
  await page.keyboard.type("echo blocked-typing");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(900);
  const blocked = await screen(page);
  assert(!blocked.includes("blocked-typing"), "read-only swallows keystrokes");

  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60, { button: "right" });
  await menu.waitFor({ timeout: 5_000 });
  await menu.locator('[role="menuitem"]', { hasText: "Read-only" }).click();
  await page.waitForTimeout(300);
  await page.mouse.click(termBox.x + termBox.width / 2, termBox.y + 60);
  await page.keyboard.type("echo typing-back");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1200);
  const restored = await screen(page);
  assert(restored.includes("typing-back"), "typing works once read-only is off");
  assert(restored.length >= before.length, "the scrollback survives the toggle");

  await page.evaluate(() => navigator.clipboard.writeText("echo meta-paste\n"));
  await page.keyboard.press("Meta+V");
  await page.waitForTimeout(1200);
  assert((await screen(page)).includes("meta-paste"), "⌘V pastes into the shell");

  await appendFile(
    join(evidence, "checks.txt"),
    `\n[terminal-menu] ${new Date().toISOString()} items=${labels.length} paste=ok meta-v=ok read-only=ok\n`,
  );
  console.log(
    `TERMINAL MENU PASS · ${labels.length} items · copy, paste, ⌘V, read-only toggle and typing verified`,
  );
} finally {
  await app.close();
}
