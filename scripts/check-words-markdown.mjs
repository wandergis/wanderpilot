import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "words-markdown");
await rm(dataDir, { recursive: true, force: true });

const prompt = [
  "只输出下面这段 Markdown 原文，不要解释、不要额外包一层代码围栏：",
  "",
  "## 渲染检查",
  "",
  "第一行",
  "第二行",
  "",
  "- 列表 **重点**，中文标点也要**加粗**。",
  "- 第二项",
  "",
  "行内公式 $E=mc^2$，价格 $100 到 $200。",
  "",
  "```ts",
  "const answer: number = 42;",
  "console.log(`answer=${answer}`);",
  "```",
  "",
  "| 列 A | 列 B |",
  "| --- | --- |",
  "| 1 | 2 |",
].join("\n");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.fill('[data-testid="composer-input"]', prompt);
  await page.press('[data-testid="composer-input"]', "Enter");

  const codeBlock = page.locator('.markdown [data-markdown="code-block"]').last();
  await codeBlock.waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });

  const block = page.locator(".markdown").last();
  assert.equal(await block.locator('[data-markdown="code-header"] .code-copy').count(), 1);
  const copyLabel = await block.locator(".code-copy span").last().innerText();
  assert.ok(["复制", "Copy"].includes(copyLabel.trim()), `copy label is localized: ${copyLabel}`);
  assert.equal(await block.locator("table").count(), 1);
  const breaks = await block.locator("br").count();
  console.log("hard breaks", breaks);
  assert.equal(await block.locator('[data-markdown="math"]').count() > 0, true, "math renders");
  assert.equal((await block.innerText()).includes("$100"), true, "dollar amounts stay text");

  const colors = await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.markdown [data-markdown="code"] span[style*="--wb-hl-"]')];
    return spans.map((span) => getComputedStyle(span).color);
  });
  assert.equal(colors.length > 0, true, "tokens expose the shared palette");
  assert.equal(new Set(colors).size > 1, true, "palette produces more than one color");

  await page.screenshot({
    path: join(root, "docs", "evidence", "280-words-markdown.png"),
  });
  console.log("colors", [...new Set(colors)].join(" | "));

  await page.evaluate(() => {
    const style = document.documentElement.style;
    style.setProperty("--color-text", "#e6edf3");
    style.setProperty("--color-text-dim", "#8b949e");
    style.setProperty("--color-text-muted", "#7d8590");
    style.setProperty("--color-code-bg", "#0d1117");
    style.setProperty("--color-panel", "#161b22");
    style.setProperty("--color-border", "#30363d");
    style.setProperty("--color-accent", "#58a6ff");
    style.setProperty("--color-success", "#3fb950");
    style.setProperty("--color-warning", "#d29922");
    style.setProperty("--color-danger", "#f85149");
    document.documentElement.dataset.appearance = "dark";
  });
  await page.waitForTimeout(300);
  const dark = await page.evaluate(() => {
    const lastBlock = [...document.querySelectorAll('.markdown [data-markdown="code-block"]')].at(-1);
    const token = lastBlock?.querySelector('span[style*="--wb-hl-keyword"]');
    return {
      background: lastBlock ? getComputedStyle(lastBlock).backgroundColor : "",
      keyword: token ? getComputedStyle(token).color : "",
    };
  });
  assert.equal(dark.background, "rgb(13, 17, 23)", "code block follows the dark palette");
  assert.equal(dark.keyword, "rgb(88, 166, 255)", "tokens follow the dark palette");
  await codeBlock.screenshot({
    path: join(root, "docs", "evidence", "281-words-markdown-dark.png"),
  });
  console.log("dark", dark.background, dark.keyword);
  console.log("words markdown ok");
} finally {
  await app.close();
}
