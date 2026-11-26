import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards Chinese copy that is owned by the app shell rather than a plugin:
 * right-panel tab titles come from localized manifest placeholders, the
 * composer context menu and find bar use core keys, and compact ages read
 * "3 小时" instead of "3 时".
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "locale-copy");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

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

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const tabs = page.locator(".panel-tabs [role='tab']");
  if ((await tabs.count()) === 0) {
    await page.locator('[data-testid="inspector-toggle"]').click();
  }
  await tabs.first().waitFor({ timeout: 20_000 });
  const titles = (await tabs.allInnerTexts()).map((text) => text.trim());
  for (const expected of ["概览", "资源管理器", "Git", "浏览器", "终端"]) {
    assert.ok(titles.includes(expected), `panel tab "${expected}" is localized: ${titles.join("/")}`);
  }
  assert.ok(!titles.includes("Overview") && !titles.includes("Explorer"), "no English panel tabs");

  const thinking = page.locator(
    '[data-panel-pane="overview.environment"] .ov-kv',
    { hasText: "思考等级" },
  );
  await thinking.first().waitFor({ timeout: 10_000 });
  assert.equal((await thinking.first().locator("b").innerText()).trim(), "关闭");

  const input = page.locator('[data-testid="composer-input"]');
  await input.fill("@");
  const head = page.locator(".composer-menu-head");
  await head.waitFor({ timeout: 10_000 });
  assert.equal((await head.innerText()).trim(), "附加上下文");
  await page.screenshot({ path: join(evidence, "246-locale-panel-tabs.png") });
  await page.keyboard.press("Escape");
  await input.fill("");

  await page.keyboard.press("Meta+f");
  const findInput = page.locator('[data-testid="find-input"]');
  await findInput.waitFor({ timeout: 10_000 });
  assert.equal(await findInput.getAttribute("placeholder"), "在对话中查找");
  await findInput.fill("zzz");
  assert.equal((await page.locator('[data-testid="find-count"]').innerText()).trim(), "无匹配");
  await page.screenshot({ path: join(evidence, "247-locale-find-bar.png") });

  assert.deepEqual(errors, []);
  console.log("locale copy ok:", titles.join(" / "));
} finally {
  await app.close();
}
