import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "memory-check-data");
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
    WANDERPILOT_MEMORY_DELAY_MS: "1200",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});
app.process().stdout?.on("data", (chunk) => process.stdout.write(`[main] ${chunk}`));
app.process().stderr?.on("data", (chunk) => process.stderr.write(`[main:err] ${chunk}`));

const send = async (page, text) => {
  const before = await page.locator('[data-testid="assistant-message"]').count();
  await page.fill('[data-testid="composer-input"]', text);
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="assistant-message"]').length > count,
    before,
    { timeout: 120_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
};

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  const waitForMemory = async (predicate, timeout = 120_000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const current = await invoke("memory:list");
      if (predicate(current)) return current;
      await page.waitForTimeout(1000);
    }
    return invoke("memory:list");
  };

  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForSelector('[data-pw-ui="memory-rail"] .mrw-btn', { timeout: 15_000 });

  const phrase = "BLUE-LANTERN-742";
  await invoke("memory:add", {
    scope: "global",
    title: "Verification phrase",
    text: `The verification phrase is ${phrase}.`,
  });
  const snapshot = await invoke("memory:list");
  assert.equal(snapshot.global.length, 1, "global memory was written");
  assert.equal(snapshot.autoCapture, true, "automatic capture defaults to on");

  await page.click('[data-pw-ui="memory-rail"] .mrw-btn');
  await page.waitForSelector('[data-pw-ui="memory"] .mw-item', { timeout: 15_000 });
  assert.equal(await page.locator(".mw-group[data-scope='global'] .mw-item").count(), 1);
  await page.locator(".mw-group[data-scope='global'] .mw-item").first().click();
  await page.locator('[data-role="detail"] button[aria-label="Edit"]').click();
  await page.locator('[data-role="detail"] .mw-input').fill("Verification phrase · edited");
  await page.locator('[data-role="detail"] button[type="submit"]').click();
  await page.waitForTimeout(600);
  const edited = await invoke("memory:list");
  assert.equal(edited.global[0]?.title, "Verification phrase · edited", "the detail pane renames an entry");
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "133-memory-wiki.png"), fullPage: true });
  await page.click('[data-pw-ui="memory"] [data-action="close"]');
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });

  await send(
    page,
    "Without using tools, reply with the exact verification phrase stored in your global memory. " +
      "If no phrase is visible, reply exactly NO-MEMORY.",
  );
  await page.waitForFunction(
    (value) =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        (node.textContent ?? "").includes(value),
      ),
    phrase,
    { timeout: 180_000 },
  );
  await page.screenshot({ path: join(evidence, "134-memory-injected.png"), fullPage: true });

  const bootstrap = await invoke("bootstrap");
  const lastUser = (bootstrap.transcript ?? []).filter((item) => item.kind === "user").at(-1);
  assert(lastUser, "the turn was recorded");
  assert(
    !String(lastUser.text ?? "").includes("workbench-memory"),
    "the memory envelope is stripped from the visible transcript",
  );

  await send(
    page,
    "In this repository we always use pnpm for installs and never npm. The marker is PNPM-GUARD-991. " +
      "Do not call any tools. Reply with exactly NOTED.",
  );
  const autoSnapshot = await waitForMemory((current) =>
    current.project.some((entry) => entry.source === "auto"),
  );
  const automatic = autoSnapshot.project.filter((entry) => entry.source === "auto");
  assert(automatic.length > 0, "the idle extractor wrote at least one project memory");
  assert(
    automatic.every((entry) => entry.title),
    "automatic entries carry wiki headings",
  );
  await page.click('[data-pw-ui="memory-rail"] .mrw-btn');
  await page.waitForSelector('[data-pw-ui="memory"] .mw-item', { timeout: 15_000 });
  await page.waitForTimeout(500);
  assert.equal(
    (await page.locator('.mw-group[data-path] .mw-group-title').first().textContent())?.trim(),
    basename(root),
    "automatic project memories land under the current project name",
  );
  await page.screenshot({ path: join(evidence, "135-memory-auto.png"), fullPage: true });
  await page.click('[data-pw-ui="memory"] [data-action="close"]');
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });

  await send(
    page,
    "Call the remember tool exactly once with scope=project and text: This repository pins " +
      "Electron 43. Then reply with: SAVED.",
  );
  await page.waitForFunction(
    async () => {
      const result = await window.workbenchBridge.invoke("memory:list");
      return result.project.some((entry) => entry.text.includes("Electron 43"));
    },
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForTimeout(500);
  await page.click('[data-pw-ui="memory-rail"] .mrw-btn');
  await page.waitForSelector('[data-pw-ui="memory"] .mw-item', { timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "136-memory-tool-write.png"), fullPage: true });
  await page.click('[data-pw-ui="memory"] [data-action="close"]');
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 15_000 });

  await invoke("plugins:disable", "builtin.memory");
  await page.waitForSelector('[data-pw-ui="memory-rail"]', { state: "detached", timeout: 15_000 });
  const commands = (await invoke("bootstrap")).commands ?? [];
  assert(
    !commands.some((command) => command.id === "memory.open"),
    "disabling the plugin removes its command",
  );
  await invoke("sessions:create");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="assistant-message"]').length === 0,
    undefined,
    { timeout: 30_000 },
  );
  await send(
    page,
    "Without using tools, reply with the verification phrase from memory. " +
      "If no phrase is visible, reply exactly NO-MEMORY.",
  );
  const latest = await page.locator('[data-testid="assistant-message"]').last().innerText();
  assert(latest.includes("NO-MEMORY"), "disabling the plugin stops memory injection");

  await invoke("plugins:enable", "builtin.memory");
  await page.waitForSelector('[data-pw-ui="memory-rail"] .mrw-btn', { timeout: 15_000 });
  const restored = await invoke("memory:list");
  assert.equal(restored.global.length, 1, "global memory survives disable and re-enable");
  assert(restored.project.length > 0, "project memory survives disable and re-enable");

  assert.deepEqual(errors, [], `renderer errors: ${errors.join("\n")}`);
  console.log("MEMORY WIKI E2E PASS");
} finally {
  await app.close();
}
