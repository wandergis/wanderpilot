import assert from "node:assert/strict";
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * The MCP page must show how many tools a connected server offers, not just its
 * command line. Pi connects in the background, so the page polls briefly and
 * fills the count in without a reload.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "mcp-tools");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(join(dataDir, "agent"), { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), "{}\n");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    WANDERPILOT_MCP_DEFAULTS: "force",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1240, 860));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  await page.evaluate(() => window.workbenchBridge.invoke("commands:invoke", "customize.mcp"));
  await page.waitForSelector('[data-pw-ui="customize"]', { timeout: 20_000 });

  const badge = page.locator('[data-pw-ui="customize"] .cu-mcp-tools').first();
  await badge.waitFor({ timeout: 45_000 });
  const summary = (await badge.locator("summary").innerText()).trim();
  console.log("badge:", JSON.stringify(summary));
  assert.match(summary, /\d+ (个工具|tools?)/, "the badge counts the connected tools");

  await badge.locator("summary").click();
  await page.waitForTimeout(300);
  const names = await badge.locator("li b").allInnerTexts();
  console.log("tools:", JSON.stringify(names));
  assert(names.includes("web_search_exa"), "tool names come from the server");
  const description = (await badge.locator("li span").first().innerText()).trim();
  assert(description.length > 10, "each tool keeps its one-line description");

  const detail = (
    await page.evaluate(() => window.workbenchBridge.invoke("agent:mcp"))
  ).find((server) => server.name === "exa");
  assert.equal(detail.tools.length, names.length, "agent:mcp lists the same tools");
  assert.equal(detail.tools[0].name, names[0], "the list keeps server order (sorted by name)");

  await page.screenshot({ path: join(evidence, "261-mcp-tool-count.png") });
  await appendFile(
    join(evidence, "checks.txt"),
    `\n[mcp-tools] ${new Date().toISOString()} badge="${summary}" tools=${JSON.stringify(names)} · ${description}\n`,
  );
  console.log("MCP TOOLS PASS");
} finally {
  await app.close();
}
