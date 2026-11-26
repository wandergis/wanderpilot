import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * A fresh profile must start with the bundled Exa MCP server in the app
 * profile, keep it out of the way after the user deletes it, and never seed
 * into a focused test profile unless asked.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "default-mcp");
const evidence = join(root, "docs", "evidence");
const mcpFile = join(dataDir, "agent", "mcp.json");
const env = {
  ...process.env,
  WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
  WANDERPILOT_CWD: root,
  WANDERPILOT_NATIVE: "off",
  // This script uses a throwaway profile, so opt in explicitly.
  WANDERPILOT_MCP_DEFAULTS: "force",
};

await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), "{}\n");

async function launch() {
  const app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  return { app, page, errors, servers: () => page.evaluate(() => window.workbenchBridge.invoke("agent:mcp")) };
}

const first = await launch();
try {
  const servers = await first.servers();
  assert.equal(servers.length, 1, "a fresh profile exposes exactly one default server");
  const exa = servers.find((server) => server.name === "exa");
  assert(exa, "the default server is exa");
  assert.equal(exa.transport, "http");
  assert.equal(exa.enabled, true);
  assert.equal(exa.url, "https://mcp.exa.ai/mcp");
  assert.deepEqual(JSON.parse(await readFile(mcpFile, "utf8")), {
    mcpServers: { exa: { url: "https://mcp.exa.ai/mcp" } },
  });
  const settings = JSON.parse(await readFile(join(dataDir, "settings.json"), "utf8"));
  assert.deepEqual(settings.seededMcpServers, ["exa"]);

  await first.page.evaluate(() =>
    window.workbenchBridge.invoke("commands:invoke", "customize.mcp"),
  );
  const row = first.page.locator('[data-pw-ui="customize"] .cu-row').first();
  await row.waitFor({ timeout: 15_000 });
  const rowText = await row.innerText();
  assert(/exa/.test(rowText), `MCP row names exa: ${rowText}`);
  assert(/http/.test(rowText), `MCP row shows the HTTP transport: ${rowText}`);
  assert(/mcp\.exa\.ai/.test(rowText), `MCP row shows the URL: ${rowText}`);
  await first.page.waitForTimeout(700);
  await first.page.screenshot({ path: join(evidence, "257-default-exa-mcp.png"), fullPage: true });
  assert.deepEqual(first.errors, []);
} finally {
  await first.app.close();
}

const second = await launch();
try {
  const servers = await second.servers();
  assert.equal(servers.length, 1, "a second launch keeps the single default server");
  assert.equal(servers[0].name, "exa");
} finally {
  await second.app.close();
}

// The user removes exa in the MCP manager; the next launch must respect that.
await writeFile(mcpFile, '{"mcpServers":{}}\n');
const third = await launch();
try {
  assert.deepEqual(await third.servers(), [], "a removed default server stays removed");
  assert.deepEqual(JSON.parse(await readFile(mcpFile, "utf8")), { mcpServers: {} });
} finally {
  await third.app.close();
}

console.log("default MCP ok: exa seeded, idempotent, removal is final");
