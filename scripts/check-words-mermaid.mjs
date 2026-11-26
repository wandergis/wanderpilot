import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "words-mermaid");
await rm(dataDir, { recursive: true, force: true });

const prompt = [
  "只输出下面这段 Markdown 原文，不要解释、不要额外包一层代码围栏：",
  "",
  "## 归因链",
  "",
  "```mermaid",
  "flowchart LR",
  '  A["财报超预期"] --> B{"电话会叙事"}',
  '  B -->|"强"| C["估值抬升"]',
  '  B -->|"弱"| D["回吐涨幅"]',
  "```",
  "",
  "## 象限",
  "",
  "```mermaid",
  "quadrantChart",
  "  title 今日涨跌 vs 融资依赖",
  '  x-axis "低依赖" --> "高依赖"',
  '  y-axis "弱" --> "强"',
  '  quadrant-1 "强 + 贵"',
  '  quadrant-2 "强 + 便宜"',
  '  quadrant-3 "弱 + 便宜"',
  '  quadrant-4 "弱 + 贵"',
  '  "NVDA": [0.35, 0.82]',
  '  "BABA": [0.2, 0.3]',
  "```",
  "",
  "```mermaid",
  "flowchart TD",
  "  A[第一步] --> B[第二步]",
  "  B --> C[第三步]",
  "  C --> D[第四步]",
  "  D --> E[第五步]",
  "  E --> F[第六步]",
  "  F --> G[第七步]",
  "```",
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

  const diagrams = page.locator('.markdown [data-markdown="mermaid"]');
  await diagrams.first().waitFor({ timeout: 120_000 });
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });

  const count = await diagrams.count();
  assert.equal(count, 3, "all mermaid fences render as diagrams");
  const svgs = await page.evaluate(() =>
    [...document.querySelectorAll('.markdown [data-markdown="mermaid"] svg')].map((svg) => ({
      type: svg.getAttribute("class") ?? "",
      width: svg.getBoundingClientRect().width,
      color: getComputedStyle(svg).color,
    })),
  );
  assert.equal(svgs.length, 3);
  assert.equal(svgs.some((svg) => svg.type.includes("flowchart")), true);
  assert.equal(svgs.some((svg) => svg.type.includes("quadrant")), true);
  assert.equal(svgs.every((svg) => svg.width > 0), true, "diagrams have a real width");
  assert.equal(svgs.every((svg) => svg.color !== ""), true, "diagrams resolve theme colors");

  const tall = await diagrams.nth(2).evaluate((node) => ({
    clientHeight: node.clientHeight,
    scrollHeight: node.scrollHeight,
  }));
  assert.equal(tall.clientHeight <= 420, true, "tall diagrams are height-capped");
  assert.equal(tall.scrollHeight > tall.clientHeight, true, "tall diagrams scroll internally");

  await page.screenshot({
    path: join(root, "docs", "evidence", "282-words-mermaid.png"),
  });
  await diagrams.nth(0).screenshot({
    path: join(root, "docs", "evidence", "283-words-mermaid-flowchart.png"),
  });
  await diagrams.nth(1).screenshot({
    path: join(root, "docs", "evidence", "284-words-mermaid-quadrant.png"),
  });
  console.log("diagrams", JSON.stringify(svgs));
  console.log("words mermaid ok");
} finally {
  await app.close();
}
