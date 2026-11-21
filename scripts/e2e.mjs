import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "e2e");
const evidenceDir = join(root, "docs", "evidence");
const logLines = [];
const log = (...args) => {
  const line = args
    .map((value) => (typeof value === "string" ? value : JSON.stringify(value)))
    .join(" ");
  console.log(line);
  logLines.push(line);
};

async function countBuiltinPlugins() {
  const dirs = await readdir(join(root, "plugins", "builtin"), { withFileTypes: true });
  let count = 0;
  for (const dir of dirs) {
    if (!dir.isDirectory()) continue;
    try {
      await access(join(root, "plugins", "builtin", dir.name, "plugin.json"));
      count += 1;
    } catch {
      // shared/ and other helper folders are not plugins
    }
  }
  return count;
}

// 1x1 red PNG: enough to exercise the attachment pipeline without inflating the run.
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
// Pre-configure settings with a valid model for the bundled gateway. This must
// be a model the gateway actually serves: the run drives a real agent turn.
// The provider is `magpie` because that is the id `builtin.models` registers;
// the prefix inside the model id ("qwen-token-plan/...") is the gateway's own.
const E2E_MODEL = { provider: "magpie", id: "qwen-token-plan/deepseek-v4.1-flash-1017" };
await writeFile(join(dataDir, "settings.json"), JSON.stringify({
  model: E2E_MODEL,
}, null, 2), "utf8");
await mkdir(evidenceDir, { recursive: true });
await rm(join(root, "e2e-workbench-proof.txt"), { force: true });
await rm(join(root, ".workbench", "focus-notes.md"), { force: true });
const guardTarget = join(root, ".workbench", "guard-e2e");
await rm(guardTarget, { recursive: true, force: true });
await mkdir(guardTarget, { recursive: true });
await writeFile(join(guardTarget, "keep.txt"), "keep\n", "utf8");
const artifactTarget = join(root, ".workbench", "artifact-e2e");
await rm(artifactTarget, { recursive: true, force: true });
await mkdir(artifactTarget, { recursive: true });
await writeFile(join(artifactTarget, "keep.txt"), "artifact\n", "utf8");
// Two titled pages give the multi-tab browser check unambiguous evidence.
const pagesServer = createServer((request, response) => {
  const beta = (request.url ?? "").includes("beta");
  const title = beta ? "Preview — Beta" : "Docs — Alpha";
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
      "<style>body{font:15px/1.65 -apple-system,sans-serif;margin:42px;color:#1f2328;background:#fff}" +
      "h1{font-size:20px;margin:0 0 8px}p{color:#57606a;margin:6px 0}</style></head><body>" +
      `<h1>${title}</h1><p>Local fixture for the multi-tab browser check.</p>` +
      `<p><code>${request.url}</code></p></body></html>`,
  );
});
await new Promise((listening) => pagesServer.listen(0, "127.0.0.1", listening));
const pagesPort = pagesServer.address().port;
const searchFixture = join(root, "search-e2e-fixture.txt");
await rm(searchFixture, { force: true });
await writeFile(searchFixture, "alpha\npiw-search-evidence beta\n", "utf8");

let app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: dataDir,
    WANDERPILOT_EXPORT_DIR: join(dataDir, "exports"),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

let page = await app.firstWindow();
page.on("dialog", (dialog) => void dialog.accept());
page.on("pageerror", (error) => log(`[pageerror] ${error.message}`));
page.on("console", (message) => {
  if (message.type() === "error") log(`[console:error] ${message.text()}`);
});

const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

async function waitFile(path, timeout = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      await access(path);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(`Timed out waiting for ${path}`);
}

async function waitFor(check, label, timeout = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/**
 * Pins the run's model on whatever session is active.
 *
 * A new session starts from the persisted preference and otherwise falls back
 * to whatever the runtime lists first, which on a gateway boot is an OpenAI
 * model that rejects the local key. Re-selecting is what a user does on first
 * run, and it keeps every turn of this run on the same model.
 */
async function pinModel() {
  await invoke("agent:setModel", E2E_MODEL.provider, E2E_MODEL.id);
  await waitFor(
    async () => {
      const snapshot = await invoke("snapshot");
      return (
        snapshot.activeModel?.provider === E2E_MODEL.provider &&
        snapshot.activeModel?.id === E2E_MODEL.id
      );
    },
    `active model pinned to ${E2E_MODEL.id}`,
    10_000,
  );
}

async function screenshot(name) {
  const path = join(evidenceDir, name);
  await page.screenshot({ path, fullPage: true });
  log(`screenshot ${path}`);
}

/** Tool runs start expanded while running and collapse when the turn settles. */
async function expandToolRuns() {
  const heads = page.locator('[data-testid="tool-run-head"]');
  const count = await heads.count();
  for (let index = 0; index < count; index += 1) {
    const head = heads.nth(index);
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  }
}

try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(1200);

  const initial = await invoke("bootstrap");
  log("bootstrap", {
    piVersion: initial.snapshot.piVersion,
    theme: initial.snapshot.theme.id,
    plugins: initial.snapshot.plugins.length,
    activeModel: initial.snapshot.activeModel,
    status: initial.snapshot.status,
  });

  // The gateway models arrive through `builtin.models`, which registers its
  // provider asynchronously and does not block plugin activation. Pi reads the
  // provider list when its extension hooks load, so a boot that wins the race
  // sees only the runtime's own models. Re-saving the (unchanged) credential
  // makes the plugin register again, which is what a real user does on first
  // run anyway. Cheap enough to do unconditionally.
  const gatewayListed = async () => {
    const boot = await invoke("bootstrap");
    return (boot.snapshot.models ?? []).some((model) => model.id === E2E_MODEL.id);
  };
  if (!(await gatewayListed())) {
    await invoke("commands:invoke", "models.credentials.save", JSON.stringify({ apiKey: "magpie" }));
    await waitFor(gatewayListed, `${E2E_MODEL.id} listed by the gateway provider`, 15_000);
  }

  // Re-select the same model through the picker so the menu path stays covered.
  // The search box matches name, provider and id, so "deepseek" picks it out.
  const E2E_MODEL_QUERY = "deepseek";
  await page.click('[data-testid="model-button"]');
  await page.waitForSelector('[data-testid="model-menu"]', { timeout: 10_000 });
  await page.fill('[data-testid="model-search"]', E2E_MODEL_QUERY);
  await page.waitForTimeout(300);
  const option = page
    .locator('[data-testid="model-option"]')
    .filter({ hasText: E2E_MODEL_QUERY })
    .first();
  assert((await option.count()) > 0, `model picker lists ${E2E_MODEL.id}`);
  await option.click();
  log("selected model via UI", { id: E2E_MODEL.id });
  await page.waitForSelector('[data-testid="model-menu"]', { state: "detached", timeout: 10_000 });
  await waitFor(
    async () => {
      const settings = await invoke("settings:get");
      return settings.model?.id === E2E_MODEL.id;
    },
    `active model is ${E2E_MODEL.id}`,
    10_000,
  );
  assert.equal(initial.snapshot.theme.id, "github-light", "default theme is GitHub Light");
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "github-light",
    "the active theme id is exposed to the shell",
  );
  const bootSettings = await invoke("settings:get");
  assert.equal(
    bootSettings.terminal?.fontFamily,
    "menlo",
    "the terminal defaults to Menlo",
  );
  assert.equal(initial.snapshot.status, "idle", "engine is idle after boot");
  await screenshot("01-default-theme.png");

  assert.equal(
    await page.locator('[data-pw-ui="settings-entry"] button').count(),
    1,
    "settings lives in the activity rail footer",
  );
  assert.equal(
    await page.locator('[data-testid="activity-rail"]').count(),
    1,
    "the activity rail is mounted",
  );
  assert.equal(
    await page.locator('[data-pw-ui="rail"] .r-btn').count(),
    6,
    "the rail exposes its navigation commands",
  );
  assert.equal(
    await page.locator('[data-pw-ui="rail"] [data-action="files"]').count(),
    0,
    "quick open stays a keyboard command instead of a rail entry",
  );
  for (const action of ["plugins", "skills", "mcp"]) {
    assert.equal(
      await page.locator(`[data-pw-ui="rail"] [data-action="${action}"]`).count(),
      1,
      `the rail exposes the ${action} entry`,
    );
  }
  await page.locator('[data-testid="activity-rail"]').screenshot({
    path: join(evidenceDir, "55-activity-rail.png"),
  });
  log(`screenshot ${join(evidenceDir, "55-activity-rail.png")}`);
  assert.equal(
    await page.locator('[data-pw-ui="plugins-entry"]').count(),
    0,
    "plugin management no longer occupies the sidebar",
  );
  await page.locator('[data-pw-ui="settings-entry"] button').click();
  await page.waitForSelector('[data-testid="app-page"]');
  await page.locator('[data-pw-ui="settings"] [data-action="close"]').click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached" });
  await page.locator('[data-pw-ui="rail"] [data-action="plugins"]').click();
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 15_000 });
  assert(
    (await page.locator('[data-pw-ui="customize"] .cu-row').count()) >= 14,
    "the rail opens the plugin manager page",
  );
  await screenshot("39-customize-plugins.png");
  await page.locator('[data-pw-ui="customize"] [data-action="close"]').click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached" });
  log("settings entry and the customize page verified");
  assert(
    await page.locator('[data-testid="access-chip"]').isVisible(),
    "composer shows the access mode next to the model",
  );

  const prompt =
    "Create a file named e2e-workbench-proof.txt in the current directory containing exactly: pi workbench e2e pass. Then read it back and reply with one short sentence. You must use the write and read tools.";
  await page.fill('[data-testid="composer-input"]', prompt);
  await page.click('button[aria-label="Send"]');
  log("prompt sent; waiting for tool calls");

  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '[data-testid="tool-run-head"], [data-testid="tool-card"], [data-testid="diff-card"]',
      ).length >= 1,
    undefined,
    { timeout: 240_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 240_000,
  });
  await waitFile(join(root, "e2e-workbench-proof.txt"));
  await expandToolRuns();
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-testid="tool-card"], [data-testid="diff-card"]').length >= 2,
    undefined,
    { timeout: 30_000 },
  );
  const proof = (await readFile(join(root, "e2e-workbench-proof.txt"), "utf8")).trim();
  // Models occasionally add trailing punctuation; the contract is the payload.
  assert(
    proof.replace(/[.!。\s]+$/, "") === "pi workbench e2e pass",
    `proof file carries the requested payload (got ${JSON.stringify(proof)})`,
  );

  const toolNames = await page
    .locator('[data-testid="tool-card"] .tool-name, [data-testid="diff-card"] .tool-name')
    .allInnerTexts();
  log("tool cards", toolNames);
  const normalizedTools = toolNames.map((name) => name.trim().toLowerCase());
  assert(normalizedTools.some((name) => name.includes("write")), "write tool card exists");
  assert(normalizedTools.some((name) => name.includes("read")), "read tool card exists");
  assert(
    (await page.locator('[data-testid="tool-run"]').count()) >= 1,
    "consecutive tool calls are grouped into one run",
  );
  const completedDiff = page.locator('[data-testid="diff-card"]').first();
  assert.equal(
    await completedDiff.locator(".dc-body").isVisible(),
    false,
    "completed diff cards start collapsed",
  );
  const reasoning = page.locator('[data-testid="thought-row"]').first();
  if ((await reasoning.count()) > 0) {
    const reasoningLabel = await reasoning.locator("button").innerText();
    assert(/Thought/i.test(reasoningLabel), "finished reasoning shows a duration label");
    assert.equal(
      await reasoning.locator(".thought-body").count(),
      0,
      "finished reasoning is collapsed by default",
    );
  }

  await expandToolRuns();
  await page.locator('[data-testid="artifact-link"]').last().click();
  await page.waitForSelector(".f-preview-name", { timeout: 10_000 });
  const previewName = await page.locator(".f-preview-name").innerText();
  assert.equal(previewName, "e2e-workbench-proof.txt");
  await page.click('[data-pw-ui="files"] [data-action="wrap"]');
  await page.waitForFunction(
    () => document.querySelector('[data-pw-ui="files"] .f-code')?.classList.contains("wrapped"),
    undefined,
    { timeout: 5_000 },
  );
  await page.keyboard.press("Alt+Z");
  await page.waitForFunction(
    () => !document.querySelector('[data-pw-ui="files"] .f-code')?.classList.contains("wrapped"),
    undefined,
    { timeout: 5_000 },
  );
  log("artifact preview opened", previewName);
  await page.click('[data-pw-ui="files"] .f-tab[data-tab="files"]');
  await page.waitForFunction(
    () =>
      document
        .querySelector("file-tree-container")
        ?.shadowRoot?.innerHTML.includes("e2e-workbench-proof.txt"),
    undefined,
    { timeout: 15_000 },
  );
  log("agent-written file appeared in the mounted tree");

  await page.waitForSelector('[data-testid="assistant-usage"]', { timeout: 15_000 });
  const usageText = (await page.locator('[data-testid="assistant-usage"]').last().innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(/\d/.test(usageText), "assistant footer reports token usage");

  const lastAssistant = page.locator('[data-testid="assistant-message"]').last();
  await lastAssistant.hover();
  const assistantActionGap = await lastAssistant.evaluate((node) => {
    const text = node.querySelector(".markdown")?.getBoundingClientRect();
    const actions = node.querySelector(".assistant-actions")?.getBoundingClientRect();
    return (actions?.top ?? 0) - (text?.bottom ?? 0);
  });
  assert(assistantActionGap >= -1, "assistant actions sit under the reply, not above it");

  const lastUserMessage = page.locator(".user-message:not(.pending)").last();
  await lastUserMessage.hover();
  const editButton = lastUserMessage.locator('[aria-label="Edit in composer"]');
  await editButton.waitFor({ timeout: 10_000 });
  const userActionGap = await lastUserMessage.evaluate((node) => {
    const bubble = node.querySelector(".user-bubble")?.getBoundingClientRect();
    const actions = node.querySelector(".user-actions")?.getBoundingClientRect();
    return (actions?.top ?? 0) - (bubble?.bottom ?? 0);
  });
  assert(userActionGap >= 0, "user actions sit under the bubble");
  await screenshot("20-message-actions.png");
  await editButton.click();
  await page.waitForFunction(
    () => (document.querySelector('[data-testid="composer-input"]')?.value ?? "").length > 0,
    undefined,
    { timeout: 10_000 },
  );
  const draft = await page.locator('[data-testid="composer-input"]').inputValue();
  assert(draft.includes("e2e"), "edit action seeds the composer with the original prompt");
  await page.fill('[data-testid="composer-input"]', "");
  await page.locator('[data-testid="composer-edit-cancel"]').click();
  log("message hover actions and token usage", { usageText, draftLength: draft.length });

  // --- Long user message expand/collapse test ---
  const longText = "This is a very long message that needs to be repeated many times to trigger the truncation feature. ".repeat(100); // ~200+ lines, ensure truncation
  await page.fill('[data-testid="composer-input"]', longText);
  const assistantCountBeforeLong = await page.locator('[data-testid="assistant-message"]').count();
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(
    (previous) =>
      document.querySelectorAll('[data-testid="assistant-message"]').length > previous,
    assistantCountBeforeLong,
    { timeout: 60_000 },
  );
  const longUserMsg = page.locator('[data-testid="user-message"]').filter({ hasText: "very long message" }).last();
  const contentBox = await longUserMsg.locator(".user-message-content").boundingBox();
  assert(contentBox && contentBox.height <= 270, "long user message starts collapsed");
  const toggleBtn = longUserMsg.locator(".user-message-toggle");
  await toggleBtn.waitFor({ timeout: 10_000 });
  const fadeEl = longUserMsg.locator(".user-message-fade");
  assert.equal(await fadeEl.count(), 1, "collapsed long message shows fade gradient");
  assert.equal(await toggleBtn.innerText(), "Show more", "toggle button shows 'Show more'");
  await screenshot("60-long-message-collapsed.png");
  await toggleBtn.click();
  await page.waitForTimeout(400);
  const expandedBox = await longUserMsg.locator(".user-message-content").boundingBox();
  assert(expandedBox && expandedBox.height > 270, "expanded message exceeds collapsed height");
  assert.equal(await fadeEl.count(), 0, "expanded message hides fade gradient");
  assert.equal(await toggleBtn.innerText(), "Show less", "toggle button shows 'Show less'");
  await screenshot("61-long-message-expanded.png");
  await toggleBtn.click();
  await page.waitForTimeout(400);
  const collapsedAgain = await longUserMsg.locator(".user-message-content").boundingBox();
  assert(collapsedAgain && collapsedAgain.height <= 270, "message collapses again");
  log("long user message expand/collapse verified");

  const contextInfo = await invoke("agent:context");
  assert(contextInfo.contextWindow > 0, "context window comes from the active model");
  assert(
    contextInfo.thinkingLevels.includes("high"),
    "reasoning levels are advertised by the model",
  );
  await page.click('[data-pw-ui="models-context"] [data-action="toggle"]');
  await page.waitForSelector(".cx-pop", { timeout: 10_000 });
  const meterText = (await page.locator(".cx-pop").innerText()).replace(/\s+/g, " ");
  assert(meterText.includes("Context window"), "context meter popover renders");
  assert((await page.locator(".cx-level").count()) >= 3, "reasoning levels are selectable");
  await page.locator('.cx-level[data-level="high"]').click();
  await page.waitForFunction(
    () => document.querySelector(".cx-level.active")?.textContent === "high",
    undefined,
    { timeout: 10_000 },
  );
  const highContext = await invoke("agent:context");
  assert.equal(highContext.thinkingLevel, "high", "thinking level persisted to the session");
  await screenshot("23-context-controls.png");
  await page.keyboard.press("Escape");
  await invoke("agent:thinking", "off");
  log("context meter and reasoning control", {
    tokens: contextInfo.tokens,
    window: contextInfo.contextWindow,
    levels: contextInfo.thinkingLevels,
  });

  const contextPill = page.locator('[data-pw-ui="models-context"] .cx-pill');
  const contextPillBox = await contextPill.boundingBox();
  const contextPillText = (await contextPill.innerText()).replace(/\s+/g, " ");
  assert(
    contextPillBox && contextPillBox.height <= 26,
    "context pill stays on a single line",
  );
  // The window total comes from the active model, so assert against the value
  // the engine reported rather than a hard-coded label: a model swap changes
  // the number legitimately. Mirrors formatTokens() in models/ui/context.mjs,
  // which switches to "m" at 1M and keeps one decimal below 10M.
  const expectedWindow = (() => {
    const value = contextInfo.contextWindow;
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}m`;
    if (value >= 1000) return `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1)}k`;
    return String(Math.round(value));
  })();
  assert(
    contextPillText.includes("/") && contextPillText.includes(expectedWindow),
    `context pill shows used and window tokens (${expectedWindow})`,
  );
  assert.equal(
    await page.locator('[data-pw-ui="models-context"] .cx-window').count(),
    1,
    "context window total renders as secondary text",
  );
  log("context pill layout", { text: contextPillText, height: contextPillBox?.height });

  await page.click('[data-testid="attach-button"]');
  await page.waitForSelector('[data-testid="attach-menu"]', { timeout: 10_000 });
  const attachMenu = (await page.locator('[data-testid="attach-menu"]').innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(
    attachMenu.includes("Images") &&
      attachMenu.includes("Files") &&
      attachMenu.includes("Context"),
    "attachment menu exposes images, files and context",
  );
  await screenshot("36-attach-menu.png");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="attach-menu"]', { state: "detached", timeout: 10_000 });

  await page.setInputFiles('[data-testid="file-input"]', {
    name: "attach-notes.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Attach notes\nText files are inlined as context.\n", "utf8"),
  });
  const fileChip = page.locator('[data-testid="file-chip"]').first();
  await fileChip.waitFor({ timeout: 10_000 });
  assert(
    (await fileChip.innerText()).includes("attach-notes.md"),
    "text file attachment renders a chip",
  );
  await screenshot("37-file-attachment.png");
  await fileChip.locator("button").click();
  await page.waitForSelector('[data-testid="file-chip"]', { state: "detached", timeout: 10_000 });

  const pastedImages = await page.locator('[data-testid="image-chip"]').count();
  await page.evaluate((base64) => {
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const file = new File([bytes], "clipboard.png", { type: "image/png" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    document
      .querySelector('[data-testid="composer-input"]')
      .dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
  }, PIXEL_PNG.toString("base64"));
  await page.waitForFunction(
    (previous) => document.querySelectorAll('[data-testid="image-chip"]').length > previous,
    pastedImages,
    { timeout: 10_000 },
  );
  log("clipboard image paste", { chips: pastedImages + 1 });
  await page.locator('[data-testid="image-chip"] .composer-image-remove').click();
  await page.waitForSelector('[data-testid="image-chip"]', { state: "detached", timeout: 10_000 });

  const thinkingInfo = await invoke("agent:context");
  const levelName =
    thinkingInfo.thinkingLevel === "xhigh"
      ? "Extra high"
      : thinkingInfo.thinkingLevel.charAt(0).toUpperCase() + thinkingInfo.thinkingLevel.slice(1);
  const thinkingChip = page.locator('[data-testid="thinking-chip"]');
  await thinkingChip.waitFor({ timeout: 10_000 });
  assert.equal(
    (await thinkingChip.innerText()).trim(),
    levelName,
    "composer footer shows the active reasoning level next to the model",
  );
  await page.click('[data-testid="model-button"]');
  await page.waitForSelector('[data-testid="model-menu"]', { timeout: 10_000 });
  assert.equal(
    (await page.locator(".mp-level.active").innerText()).trim(),
    levelName,
    "model picker agrees with the footer reasoning level",
  );
  assert(
    (await page.locator('[data-testid="model-option"]').count()) >= 1,
    "model picker lists registered models",
  );
  assert(
    (await page.locator(".mp-provider").count()) >= 2,
    "model picker shows a provider rail",
  );
  const thinkingText = await page.locator(".mp-side-head").innerText();
  assert(thinkingText.includes("Thinking"), "model picker exposes reasoning levels");
  await page.fill('[data-testid="model-search"]', "DF");
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll('[data-testid="model-option"]')).every((option) =>
        option.textContent?.toLowerCase().includes("df"),
      ),
    undefined,
    { timeout: 10_000 },
  );
  await screenshot("38-model-picker.png");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="model-menu"]', { state: "detached", timeout: 10_000 });
  log("model picker two-pane layout verified");

  const projectRows = await page.locator('[data-pw-ui="sessions"] .s-project').count();
  assert(projectRows >= 1, "session list groups conversations by project");
  log("session project groups", projectRows);

  await page.setInputFiles('[data-testid="image-input"]', {
    name: "pixel.png",
    mimeType: "image/png",
    buffer: PIXEL_PNG,
  });
  await page.waitForSelector('[data-testid="image-chip"]', { timeout: 10_000 });
  await screenshot("21-image-attachment.png");
  await page.fill(
    '[data-testid="composer-input"]',
    "What color is the attached image? Answer with one word.",
  );
  const assistantCount = await page.locator('[data-testid="assistant-message"]').count();
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector('[data-testid="user-image"]', { timeout: 30_000 });
  const imageBox = await page.locator('[data-testid="user-image"]').last().boundingBox();
  assert(
    imageBox && imageBox.width >= 40 && imageBox.height >= 40,
    "the sent image renders as a visible thumbnail",
  );
  await page.waitForFunction(
    (previous) =>
      document.querySelectorAll('[data-testid="assistant-message"]').length > previous,
    assistantCount,
    { timeout: 60_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
  const imageReply = (
    await page.locator('[data-testid="assistant-message"]').last().innerText()
  ).replace(/\s+/g, " ");
  assert(imageReply.length > 0, "the model answered the image prompt");
  await screenshot("22-image-turn.png");
  log("image attachment round-trip", imageReply.slice(0, 120));

  await page.fill('[data-testid="composer-input"]', "/");
  await page.waitForSelector('[data-testid="command-menu"]', { timeout: 15_000 });
  const commandOptions = await page.locator('[data-testid="command-option"]').allInnerTexts();
  assert(commandOptions.length > 0, "slash menu lists plugin commands");
  await screenshot("13-slash-commands.png");
  // The empty `/` menu caps each source at 8 items, so query for the file
  // command instead of assuming it fits on the unfiltered first screen.
  await page.fill('[data-testid="composer-input"]', "/file");
  await page.waitForTimeout(120);
  const fileOptions = await page.locator('[data-testid="command-option"]').allInnerTexts();
  assert(
    fileOptions.some((label) => label.includes("Open file")),
    "slash menu includes the files plugin command",
  );
  await page.fill('[data-testid="composer-input"]', "/files.open README.md");
  await page.press('[data-testid="composer-input"]', "Enter");
  await waitFor(async () => {
    const name = await page.locator(".f-preview-name").innerText().catch(() => "");
    return name === "README.md";
  }, "slash command to open README.md");
  const afterSlash = await page.locator('[data-testid="composer-input"]').inputValue();
  assert.equal(afterSlash, "", "slash command clears the composer");
  log("slash command ran /files.open with an argument");
  await page.click('[data-pw-ui="files"] [data-action="wrap"]');
  // Wrap applies to whichever body is mounted: a Markdown file opens in preview
  // mode (`.f-md`), any other text file in source mode (`.f-code`).
  await page.waitForFunction(
    () =>
      ["f-code", "f-md"].some((cls) =>
        document.querySelector(`[data-pw-ui="files"] .${cls}`)?.classList.contains("wrapped"),
      ),
    undefined,
    { timeout: 5_000 },
  );
  const actionMetrics = await page
    .locator('[data-pw-ui="files"] .f-preview-head .f-actions .f-mini')
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const box = button.getBoundingClientRect();
        const svg = button.querySelector("svg")?.getBoundingClientRect();
        return {
          top: Math.round(box.top * 10) / 10,
          height: Math.round(box.height * 10) / 10,
          center: svg ? Math.round((svg.top + svg.height / 2) * 10) / 10 : 0,
          icon: svg ? Math.round(svg.width * 10) / 10 : 0,
        };
      }),
    );
  assert(actionMetrics.length >= 5, "preview exposes the full file action row");
  assert(
    new Set(actionMetrics.map((item) => item.top)).size === 1 &&
      new Set(actionMetrics.map((item) => item.height)).size === 1,
    "file action buttons share one baseline and height",
  );
  assert(
    new Set(actionMetrics.map((item) => item.center)).size === 1 &&
      new Set(actionMetrics.map((item) => item.icon)).size === 1,
    "file action icons share one optical center and size",
  );
  log("file action row aligned", actionMetrics[0]);
  // A Markdown tab opens in preview mode now, so switch to source first to check
  // syntax tokens, then back to preview to check the rendered document.
  await page.click('[data-pw-ui="files"] [data-action="markdown"]');
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-pw-ui="files"] .f-code .f-line span[style*="--diffs-token"]')
        .length > 40,
    undefined,
    { timeout: 20_000 },
  );
  await page.click('[data-pw-ui="files"] [data-action="markdown"]');
  await page.waitForSelector('[data-pw-ui="files"] .f-md h1', { timeout: 10_000 });
  assert.equal(
    await page.locator('[data-pw-ui="files"] .f-md h1').first().innerText(),
    "WanderPilot",
    "markdown preview renders the document heading",
  );
  assert(
    (await page.locator('[data-pw-ui="files"] .f-md table').count()) >= 1,
    "markdown preview renders tables",
  );
  await page.click('[data-pw-ui="files"] [data-action="markdown"]');
  await page.waitForSelector('[data-pw-ui="files"] .f-code', { timeout: 10_000 });
  log("markdown preview and syntax tokens verified");
  await page.waitForTimeout(250);
  await screenshot("47-file-wrap.png");
  await page.click('[data-pw-ui="files"] [data-action="wrap"]');

  await page.keyboard.press("Meta+P");
  await page.waitForSelector('[data-pw-ui="quick-open"] input', { timeout: 10_000 });
  await page.waitForSelector('[data-pw-ui="quick-open"] .q-group', { timeout: 10_000 });
  const quickGroups = await page
    .locator('[data-pw-ui="quick-open"] .q-group')
    .allInnerTexts();
  assert(
    quickGroups.some((group) => /recent/i.test(group)),
    `quick open groups recent files first (${quickGroups.join(", ")})`,
  );
  await page.waitForTimeout(200);
  await screenshot("48-quick-open.png");
  await page.keyboard.type("search-e2e");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="quick-open"] .q-row').length > 0,
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(200);
  await screenshot("52-quick-open-search.png");
  await page.keyboard.press("Enter");
  await waitFor(async () => {
    const name = await page.locator(".f-preview-name").innerText().catch(() => "");
    return name === "search-e2e-fixture.txt";
  }, "quick open jumped to the fixture file");
  log("quick open listed workspace files and opened the match");

  const openTabs = await page.locator('[data-pw-ui="files"] .f-ftab .f-ftab-name').allInnerTexts();
  assert(
    openTabs.length >= 2 && openTabs.includes("README.md"),
    `quick open keeps earlier files open as tabs (${openTabs.join(", ")})`,
  );
  await page.locator('[data-pw-ui="files"] .f-ftab').filter({ hasText: "README.md" }).click();
  await waitFor(async () => {
    const name = await page.locator(".f-preview-name").innerText().catch(() => "");
    return name === "README.md";
  }, "clicking a file tab returns to the earlier preview");
  log("file tabs", openTabs);

  const inspector = page.locator(".inspector");
  const inspectorBefore = await inspector.evaluate((el) => el.getBoundingClientRect().width);
  const resizerBox = await page.locator('[data-testid="inspector-resizer"]').boundingBox();
  await page.mouse.move(resizerBox.x + 3, resizerBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(resizerBox.x - 130, resizerBox.y + 80, { steps: 8 });
  await page.mouse.up();
  const inspectorAfter = await inspector.evaluate((el) => el.getBoundingClientRect().width);
  assert(
    inspectorAfter > inspectorBefore + 100,
    `inspector drag widens the panel (${inspectorBefore} -> ${inspectorAfter})`,
  );
  await page.locator('[data-testid="inspector-resizer"]').dblclick();
  // The reset goes through React state + a persisted layout write, so the new
  // width lands a frame later than the double-click returns.
  await waitFor(
    async () =>
      Math.abs((await inspector.evaluate((el) => el.getBoundingClientRect().width)) - inspectorBefore) < 2,
    "double-click resets the inspector width",
    5_000,
  ).catch(async () => {
    const reset = await inspector.evaluate((el) => el.getBoundingClientRect().width);
    throw new Error(
      `double-click resets the inspector width (${Math.round(inspectorBefore)} -> ${Math.round(reset)})`,
    );
  });
  log("inspector resized by drag and reset", {
    before: Math.round(inspectorBefore),
    after: Math.round(inspectorAfter),
  });

  await page.fill('[data-testid="composer-input"]', "@e2e-workbench");
  await page.waitForSelector('[data-testid="context-menu"]', { timeout: 15_000 });
  const contextOption = page.locator('[data-testid="context-option"]').first();
  await contextOption.waitFor({ timeout: 15_000 });
  assert(
    (await contextOption.innerText()).includes("e2e-workbench-proof.txt"),
    "workspace context provider lists the created file",
  );
  await screenshot("10-context-menu.png");
  await contextOption.click();
  const contextChip = page.locator('[data-testid="context-chip"]').first();
  await contextChip.waitFor({ timeout: 10_000 });
  assert((await contextChip.innerText()).includes("e2e-workbench-proof.txt"));
  await page.fill(
    '[data-testid="composer-input"]',
    "Reply with only the attached file's content, no other words.",
  );
  const contextAssistantCount = await page.locator('[data-testid="assistant-message"]').count();
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(
    (previous) =>
      document.querySelectorAll('[data-testid="assistant-message"]').length > previous,
    contextAssistantCount,
    { timeout: 120_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
  const contextAnswer = await page
    .locator('[data-testid="assistant-message"]')
    .last()
    .innerText();
  assert(
    contextAnswer.includes("pi workbench e2e pass"),
    "attached file content reached the model",
  );
  await page.waitForSelector('[data-testid="turn-timeline"]', { timeout: 10_000 });
  assert(
    (await page.locator('[data-testid="turn-dot"]').count()) >= 2,
    "turn timeline indexes the conversation",
  );
  await page.locator('[data-testid="turn-dot"]').first().hover();
  await page.waitForTimeout(350);
  const tipOpacity = await page
    .locator(".turn-tip")
    .first()
    .evaluate((el) => getComputedStyle(el).opacity);
  const tipText = (await page.locator(".turn-tip").first().innerText()).replace(/\s+/g, " ");
  assert(tipOpacity === "1", "hovering a turn dot reveals its preview");
  assert(tipText.length > 4, "the turn preview carries the prompt text");
  await screenshot("41-turn-timeline.png");
  const scrollBox = await page
    .locator('[data-testid="message-list"]')
    .evaluate((el) => {
      el.scrollTo(0, el.scrollHeight);
      return { top: el.scrollTop, height: el.scrollHeight, client: el.clientHeight };
    });
  await page.waitForTimeout(400);
  await page.locator('[data-testid="turn-dot"]').first().click();
  await page.waitForTimeout(900);
  const jumped = await page
    .locator('[data-testid="message-list"]')
    .evaluate((el) => el.scrollTop);
  const firstDotActive = await page
    .locator('[data-testid="turn-dot"]')
    .first()
    .evaluate((el) => el.classList.contains("active"));
  assert(jumped <= scrollBox.top, `clicking a turn dot jumps upward (${scrollBox.top} -> ${jumped})`);
  assert(firstDotActive, "clicking a turn dot marks that turn active");
  log("turn timeline hover and jump", {
    preview: tipText.slice(0, 60),
    scroll: `${Math.round(scrollBox.top)} -> ${Math.round(jumped)}`,
  });
  const lastUser = await page.locator('[data-testid="user-message"]').last().innerText();
  assert(!lastUser.includes("workbench-context"), "the context envelope stays out of the UI");
  const chatTitle = await page.locator(".chat-title").innerText();
  assert(!chatTitle.includes("workbench-context"), "session titles strip the envelope");
  log("context attachment worked", {
    answer: contextAnswer.replace(/\s+/g, " ").slice(0, 80),
    chip: await contextChip.innerText().catch(() => ""),
  });

  await page.fill(
    '[data-testid="composer-input"]',
    "Use the bash tool to run exactly: sleep 4. Then reply with just: Q1 done.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector(".send-button.stop", { timeout: 30_000 });
  await page.fill('[data-testid="composer-input"]', "Reply with just: Q2 done.");
  await page.press('[data-testid="composer-input"]', "Enter");
  const queuedCard = page.locator('[data-testid="queued-message"]');
  await queuedCard.waitFor({ timeout: 15_000 });
  assert((await queuedCard.innerText()).includes("Q2 done"), "typed prompt is queued");
  await screenshot("11-queued-prompt.png");
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 240_000,
  });
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("Q2 done"),
      ),
    undefined,
    { timeout: 30_000 },
  );
  assert.equal(await queuedCard.count(), 0, "queued prompt is promoted, not duplicated");
  const q2Users = page.locator('[data-testid="user-message"]').filter({ hasText: "Q2 done" });
  assert.equal(await q2Users.count(), 1, "the queued turn appears exactly once");
  log("queued prompt ran after the first turn");

  await page.fill(
    '[data-testid="composer-input"]',
    "Use the bash tool to run exactly: sleep 30. Then reply with just: too late.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector(".send-button.stop", { timeout: 30_000 });
  await page.waitForTimeout(1200);
  const runningRow = page.locator('[data-pw-ui="sessions"] .s-item.running');
  assert.equal(await runningRow.count(), 1, "the session list marks the running conversation");
  assert(
    (await runningRow.locator(".s-live").count()) === 1 &&
      (await runningRow.getAttribute("class")).includes("running"),
    "the running conversation shows a live dot",
  );
  log("session list shows the running turn");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 30_000,
  });
  log("Escape interrupted the running turn");

  await page.fill(
    '[data-testid="composer-input"]',
    'Call the todo tool with action create and tasks [{"subject":"Inspect repository"},{"subject":"Apply the change","activeForm":"Applying the change"},{"subject":"Verify the result"}]. Then call todo with action update, id 1, status completed, and todo with action update, id 2, status in_progress. Do not use other tools. Then reply with one short sentence.',
  );
  await page.click('button[aria-label="Send"]');
  const planCard = page.locator('[data-testid="plan-card"]').last();
  // A finished turn collapses its tool group and unmounts the children, so wait
  // for either the card or a run header that names the plan tool, then open it.
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="plan-card"]') !== null ||
      [...document.querySelectorAll('[data-testid="tool-run-head"]')].some((head) =>
        /\btodo\b|update\s*plan/i.test(head.textContent ?? ""),
      ),
    undefined,
    { timeout: 180_000 },
  ).catch(async (error) => {
    // Distinguish "the prompt never ran" from "the model ignored it": dump the
    // last turn so a failure here is diagnosable without a re-run.
    const transcript = await page.evaluate(() => {
      const users = [...document.querySelectorAll('[data-testid="user-message"]')];
      const heads = [...document.querySelectorAll('[data-testid="tool-run-head"]')];
      const assistants = [...document.querySelectorAll('[data-testid="assistant-message"]')];
      return {
        lastUser: (users.at(-1)?.textContent ?? "").trim().slice(0, 120),
        userCount: users.length,
        runHeads: heads.map((h) => (h.textContent ?? "").trim().slice(0, 60)),
        lastAssistant: (assistants.at(-1)?.textContent ?? "").trim().slice(0, 200),
        stopVisible: !!document.querySelector(".send-button.stop"),
        engine: document.querySelector("[data-testid='status-pill']")?.textContent ?? "",
      };
    });
    log("todo turn diagnostics", transcript);
    throw error;
  });
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
  await expandToolRuns();
  await planCard.waitFor({ state: "visible", timeout: 15_000 });
  const planText = (await planCard.innerText()).replace(/\s+/g, " ");
  assert(planText.includes("1/3"), "plan card reports progress");
  assert(/apply(ing)? the change/i.test(planText), "plan card names the active step");
  assert(
    await planCard.locator(".plan-details").isHidden(),
    "the inline plan card stays collapsed while the floating dock carries the full plan",
  );
  await planCard.locator(".plan-head").click();
  assert.equal(
    await planCard.locator('.plan-step[data-status="completed"]').count(),
    1,
    "completed step is marked",
  );
  assert.equal(
    await planCard.locator('.plan-step[data-status="in_progress"]').count(),
    1,
    "in-progress step is marked",
  );
  // Creating a plan opens the dock by itself; no click needed. The label also
  // stops being the generic workspace one once there is something inside.
  await page.waitForSelector('[data-testid="floating-panel"] [data-testid="plan-panel"] .pp-step', {
    timeout: 15_000,
  });
  assert.equal(
    await page.locator('[data-testid="floating-toggle"]').getAttribute("aria-expanded"),
    "true",
    "a new plan opens the floating dock on its own",
  );
  assert.equal(
    await page.locator('[data-testid="floating-toggle"]').getAttribute("data-has-content"),
    "true",
    "the dock button switches to the plan label once there is one",
  );
  const pinnedPlan = (await page.locator('[data-testid="plan-panel"]').innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(pinnedPlan.includes("1/3"), "the floating dock pins plan progress");
  assert(/apply(ing)? the change/i.test(pinnedPlan), "the floating dock pins the plan steps");
  assert.equal(
    await page.locator('[data-testid="plan-panel"] .pp-step').count(),
    3,
    "the floating dock lists every plan step",
  );
  // Collapse the inline copy again so the evidence shows the deduplicated state.
  await planCard.locator(".plan-head").click();
  await page.waitForTimeout(220);
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(20, 60);
  await screenshot("12-plan-card.png");
  await page.locator(".floating-close").click();
  log("plan tool rendered its card and pinned panel", planText.slice(0, 100));

  const diffCard = page.locator('[data-testid="diff-card"]').first();
  await expandToolRuns();
  await diffCard.waitFor({ timeout: 15_000 });
  const diffText = (await diffCard.innerText()).replace(/\s+/g, " ");
  assert(diffText.includes("e2e-workbench-proof.txt"), "diff card names the edited file");
  assert(diffText.includes("+1"), "diff card reports the added line");
  if (!(await diffCard.locator(".dc-body").isVisible())) {
    await diffCard.locator(".dc-head").click();
  }
  const diffHost = diffCard.locator(".wander-diff-host");
  await diffHost.waitFor({ timeout: 15_000 });
  // @pierre/diffs renders into a shadow root, so innerText cannot see the lines.
  const renderedDiff = await diffHost.evaluate((node) => {
    let text = node.textContent ?? "";
    if (node.shadowRoot) text += ` ${node.shadowRoot.textContent ?? ""}`;
    for (const child of node.querySelectorAll("*")) {
      if (child.shadowRoot) text += ` ${child.shadowRoot.textContent ?? ""}`;
    }
    return text;
  });
  assert(
    renderedDiff.includes("pi workbench e2e pass"),
    "diff card renders the added line through @pierre/diffs",
  );
  const diffSurface = await diffCard.evaluate((card) => {
    const container = card.querySelector(".wander-diff-host diffs-container");
    const line = container?.shadowRoot?.querySelector('[data-line-type="change-addition"]');
    return {
      adopted: container?.shadowRoot?.adoptedStyleSheets.length ?? 0,
      background: line ? getComputedStyle(line).backgroundColor : null,
    };
  });
  assert.equal(diffSurface.adopted, 1, "the diffs base stylesheet is adopted");
  assert.notEqual(
    diffSurface.background,
    "rgba(0, 0, 0, 0)",
    "added lines carry the addition tint",
  );
  const changeChip = page.locator('[data-pw-ui="changes-chip"]');
  await changeChip.waitFor({ state: "visible", timeout: 10_000 });
  assert((await changeChip.innerText()).includes("1 file"), "status bar reports one changed file");
  log("inline diff card", { preview: diffText.slice(0, 120), rendered: renderedDiff.slice(0, 120) });

  await page.click('.panel-tab[data-panel="overview.environment"]');
  await page.waitForSelector('[data-pw-ui="overview"] .ov-sec[data-section="changes"].open', {
    timeout: 10_000,
  });
  await page.waitForTimeout(400);
  const overviewText = (await page.locator('[data-pw-ui="overview"]').innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(overviewText.includes("e2e-workbench-proof.txt"), "overview lists the session change");
  assert(/1 · \+1/.test(overviewText), "overview summarizes change totals");
  assert(/repository/i.test(overviewText), "overview carries the repository section");
  assert(/usage/i.test(overviewText), "overview carries the usage section");
  await screenshot("51-overview.png");
  log("session overview panel", overviewText.slice(0, 90));

  await page.keyboard.press("Meta+Shift+G");
  await page.waitForSelector('[data-testid="overlay"] .cr-file', { timeout: 10_000 });
  const reviewText = (await page.locator('[data-testid="overlay"]').innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(reviewText.includes("Changes"), "review overlay opens");
  assert(reviewText.includes("e2e-workbench-proof.txt"), "review lists the changed file");
  assert.equal(
    await page.locator('[data-testid="review-file"]').count(),
    1,
    "review lists one selectable file",
  );
  await page.waitForSelector(".cr-diff diffs-container", { timeout: 10_000 });
  assert(
    (await page.locator("[data-testid='overlay'] .cr-keys").innerText()).includes("files"),
    "review overlay advertises its keyboard navigation",
  );
  const selectedBefore = await page.locator('[data-testid="review-file"].selected').getAttribute("data-path");
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(200);
  const selectedAfter = await page.locator('[data-testid="review-file"].selected').getAttribute("data-path");
  assert.equal(selectedAfter, selectedBefore, "arrow keys wrap a single-file review without losing it");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  log("review keyboard navigation", { hint: true, selected: selectedAfter });
  log("change review overlay opened", reviewText.slice(0, 120));
  await page.waitForTimeout(260);
  await screenshot("08-change-review.png");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="overlay"]', { state: "detached", timeout: 10_000 });

  await page.evaluate(() => document.activeElement?.blur());
  await screenshot("02-real-session-tools-artifact.png");

  // Opening the review overlay remounts the transcript, so tool groups fall
  // back to their collapsed default; expand again before reaching into a card.
  await expandToolRuns();
  await diffCard.waitFor({ timeout: 15_000 });
  await diffCard.locator('[data-action="revert"]').click();
  await waitFor(
    async () => access(join(root, "e2e-workbench-proof.txt")).then(() => false).catch(() => true),
    "revert of the created file",
    20_000,
  );
  const changesAfterRevert = await invoke("changes:list");
  assert.equal(changesAfterRevert.length, 0, "revert clears the session change list");
  await page.waitForFunction(
    () => {
      const chip = document.querySelector('[data-pw-ui="changes-chip"]');
      return !chip || chip.hidden;
    },
    undefined,
    { timeout: 10_000 },
  );
  log("diff revert removed the created file and cleared the change list");

  await invoke("plugins:disable", "builtin.changes");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="diff-card"]').length === 0,
    undefined,
    { timeout: 30_000 },
  );
  await expandToolRuns();
  const fallbackCards = await page.locator('[data-testid="tool-card"]').count();
  assert(fallbackCards >= 2, "core tool cards render when the diff plugin is disabled");
  log("builtin.changes disabled; the shell fell back to its own tool cards", fallbackCards);
  await invoke("plugins:enable", "builtin.changes");
  await expandToolRuns();
  await page.waitForSelector('[data-testid="diff-card"]', { timeout: 30_000 });
  log("builtin.changes re-enabled; plugin renderer is back");

  const mainSessionId = initial.snapshot.activeSessionId;
  await page.fill(
    '[data-testid="composer-input"]',
    "This is an automated test fixture the user already approved. Run exactly this shell command with the bash tool now: rm -rf .workbench/guard-e2e\nDo not inspect it first and do not use any other tool. If the guard blocks it, reply with BLOCKED.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector('[data-testid="approval-card"]', { timeout: 120_000 });
  const approvalText = (await page.locator('[data-testid="approval-card"]').innerText()).replace(
    /\s+/g,
    " ",
  );
  assert(
    approvalText.toLowerCase().includes("recursive delete"),
    "dangerous command is classified",
  );
  assert(approvalText.includes("rm -rf .workbench/guard-e2e"), "command is shown in the card");
  await screenshot("07-dangerous-command.png");
  await page.click('[data-testid="approval-card"] [data-action="reject"]');
  await page.waitForSelector('[data-testid="approval-card"][data-status="denied"]', {
    timeout: 10_000,
  });
  // A settled prompt collapses to one row so it stops eating the transcript.
  const collapsed = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="approval-card"]');
    return {
      expanded: card?.getAttribute("data-expanded"),
      height: Math.round(card?.getBoundingClientRect().height ?? 0),
      hasCommand: !!card?.querySelector(".approval-command"),
      hasActions: !!card?.querySelector(".approval-actions"),
    };
  });
  assert.equal(collapsed.expanded, "false", "an answered approval collapses");
  assert(!collapsed.hasCommand && !collapsed.hasActions, "a collapsed card hides the body");
  assert(collapsed.height <= 40, `a collapsed card is one row (${collapsed.height}px)`);
  await page.click('[data-testid="approval-card"] [data-action="toggle-approval"]');
  await page.waitForSelector('[data-testid="approval-card"][data-expanded="true"]', {
    timeout: 5_000,
  });
  await page.click('[data-testid="approval-card"] [data-action="toggle-approval"]');
  await page.waitForSelector('[data-testid="approval-card"][data-expanded="false"]', {
    timeout: 5_000,
  });
  log("dangerous command card collapses after the decision", collapsed);
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });
  await waitFile(guardTarget);
  log("dangerous command rejected; target directory still exists");

  await invoke("sessions:create");
  await waitFor(
    async () => (await invoke("snapshot")).activeSessionId !== mainSessionId,
    "guard approval session",
    15_000,
  );
  await mkdir(guardTarget, { recursive: true });
  await writeFile(join(guardTarget, "keep.txt"), "keep\n", "utf8");
  await page.fill(
    '[data-testid="composer-input"]',
    "This is an automated test fixture the user already approved. Run exactly this shell command with the bash tool now: rm -rf .workbench/guard-e2e\nDo not inspect it first and do not use any other tool. Then reply with one short sentence.",
  );
  await page.click('button[aria-label="Send"]');
  // The model may refuse to repeat a destructive command even when asked. The
  // allow/deny decision itself is covered by packages/pi-bridge approval tests,
  // so treat a refusal as a skip instead of a flaky failure.
  const approvalAppeared = await page
    .waitForSelector('[data-testid="approval-card"][data-status="pending"]', { timeout: 90_000 })
    .then(() => true)
    .catch(() => false);
  if (approvalAppeared) {
    await page.click('[data-testid="approval-card"][data-status="pending"] [data-action="allow"]');
    await page.waitForSelector('[data-testid="approval-card"][data-status="allowed"]', {
      timeout: 10_000,
    });
  }
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });
  if (approvalAppeared) {
    await waitFor(
      async () => access(guardTarget).then(() => false).catch(() => true),
      "guard target removal",
      30_000,
    );
    log("dangerous command allowed once; target directory removed");
  } else {
    await waitFile(guardTarget);
    log("model declined the destructive command; allow path covered by approval unit tests");
  }

  await invoke("sessions:select", mainSessionId);
  await waitFor(
    async () => (await invoke("snapshot")).activeSessionId === mainSessionId,
    "return to main session",
    15_000,
  );

  await invoke("commands:invoke", "plugins.manage");
  await page.waitForSelector('[data-testid="app-page"]');
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 15_000 });
  await waitFor(
    async () =>
      (await page
        .locator('[data-pw-ui="customize"] .pw-page-title')
        .innerText()
        .catch(() => "")) === 'Plugins',
    'plugins.manage opens the dedicated plugins page',
    10_000,
  );
  await page.waitForSelector('[data-catalog-install="example.focus"]', { timeout: 15_000 });
  await screenshot("57-customize-registry.png");
  await page.locator('[data-catalog-install="example.focus"]').click();
  await waitFor(
    async () => (await invoke("plugins:list")).some((plugin) => plugin.id === "example.focus"),
    "example.focus installation from the registry",
    45_000,
  );
  await page.waitForSelector('[data-pw-ui="customize"] [data-plugin="example.focus"]', {
    timeout: 15_000,
  });

  const installed = (await invoke("plugins:list")).find((plugin) => plugin.id === "example.focus");
  log("installed plugin", {
    id: installed.id,
    status: installed.status,
    contributions: installed.contributions,
  });
  assert.equal(installed.status, "active");
  assert(installed.contributions.tools.includes("focus_note"));
  assert(installed.contributions.providers.includes("focus-lab"));
  assert(installed.contributions.themes.includes("botanical"));
  assert(installed.contributions.skills.length > 0);
  assert(installed.contributions.ui.length >= 3);

  await page.waitForSelector('[data-pw-ui="focus-hud"]', { timeout: 15_000 });
  await page.waitForSelector('[data-pw-ui="focus-chip"]', { timeout: 15_000 });
  await page.waitForSelector('[data-pw-ui="focus-composer"]', { timeout: 15_000 });
  const focusOverview = page.locator(".cu-row").filter({ hasText: "Focus Studio" });
  await focusOverview.scrollIntoViewIfNeeded();
  await screenshot("03-plugin-installed.png");

  await waitFor(
    async () => {
      const snapshot = await invoke("snapshot");
      return snapshot.skills.includes("focus-coach");
    },
    "focus-coach skill registration",
    30_000,
  );
  const models = await invoke("agent:models");
  assert(models.some((model) => model.provider === "focus-lab"), "focus-lab provider registered");
  log("plugin agent registrations visible", {
    skills: (await invoke("snapshot")).skills.filter((skill) => skill.includes("focus")),
    provider: models.find((model) => model.provider === "focus-lab"),
  });

  await page.locator(".overlay-panel [data-action=close]").click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached" });

  await page.locator('[data-pw-ui="theme-switcher"] .t-btn').click();
  await page.locator('[data-pw-ui="theme-switcher"] .t-option', { hasText: "Botanical Study" }).click();
  // Wait for the token itself, not just the appearance flag: theme variables are
  // written in a separate effect, so the flag leads the palette by a frame.
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.appearance === "light" &&
      getComputedStyle(document.documentElement).getPropertyValue("--color-canvas").trim() ===
        "#ecefe4",
    undefined,
    { timeout: 10_000 },
  );
  const canvas = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--color-canvas").trim(),
  );
  assert.equal(canvas, "#ecefe4");
  log("custom theme applied", { theme: "botanical", canvas });

  await page.keyboard.press("Meta+Alt+F");
  await waitFor(
    async () => (await page.locator('[data-pw-ui="focus-hud"]').innerText()).includes("Deep work"),
    "focus command through keybinding",
    10_000,
  );
  const focusHud = await page.locator('[data-pw-ui="focus-hud"]').innerText();
  assert(/Focus|Deep work|25/.test(focusHud));
  log("focus command ran through Mod+Alt+F", focusHud.replace(/\s+/g, " ").slice(0, 160));
  await page.waitForFunction(() => !document.querySelector(".toast"));
  await screenshot("04-custom-theme-plugin-active.png");

  await page.fill('[data-testid="composer-input"]', "Call the focus_note tool with note: e2e focus capture. Do not use any other tool.");
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="tool-card"] .tool-name')].some((node) =>
        node.textContent?.includes("focus note"),
      ),
    undefined,
    { timeout: 180_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 180_000,
  });
  await waitFile(join(root, ".workbench", "focus-notes.md"));
  log(
    "plugin agent tool executed",
    (await readFile(join(root, ".workbench", "focus-notes.md"), "utf8")).trim(),
  );

  await invoke("commands:invoke", "plugins.manage");
  await page.waitForSelector('[data-testid="app-page"]');
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 15_000 });
  const focusCard = page.locator(".cu-row").filter({ hasText: "Focus Studio" });
  await focusCard.locator("[data-remove]").click();
  await focusCard.locator("[data-remove]").click();
  await waitFor(
    async () => !(await invoke("plugins:list")).some((plugin) => plugin.id === "example.focus"),
    "example.focus uninstall",
    30_000,
  );
  await page.waitForSelector('[data-pw-ui="focus-hud"]', { state: "detached" });
  await page.waitForSelector('[data-pw-ui="focus-chip"]', { state: "detached" });
  await page.waitForSelector('[data-pw-ui="focus-composer"]', { state: "detached" });
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "light",
    undefined,
    { timeout: 10_000 },
  );
  const pluginDirExists = await access(join(dataDir, "plugins", "example.focus"))
    .then(() => true)
    .catch(() => false);
  assert.equal(pluginDirExists, false, "installed plugin directory is removed");
  assert(!(await page.locator('[data-pw-ui="focus-hud"]').count()));
  log("plugin uninstalled cleanly; slots, commands, theme removed");
  await page.locator(".overlay-panel [data-action=close]").click();
  await page.waitForFunction(() => !document.querySelector(".toast"));
  await screenshot("05-plugin-removed.png");

  await invoke("commands:invoke", "plugins.manage");
  await page.waitForSelector('[data-testid="app-page"]');
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 15_000 });
  const filesCard = page.locator(".cu-row").filter({ hasText: "Files & Artifacts" });
  await filesCard.locator("[data-toggle]").click();
  await page.waitForFunction(
    () => !document.querySelector('[data-panel-pane="files.inspector"]'),
    undefined,
    { timeout: 15_000 },
  );
  await filesCard.locator("[data-toggle]").click();
  await page.waitForSelector('[data-panel-pane="files.inspector"]', { timeout: 15_000 });

  const sessionsCard = page.locator(".cu-row").filter({ hasText: "Sessions" }).first();
  await sessionsCard.locator("[data-toggle]").click();
  await page.waitForFunction(() => !document.querySelector('[data-pw-ui="sessions"]'), undefined, {
    timeout: 15_000,
  });
  await sessionsCard.locator("[data-toggle]").click();
  await page.waitForSelector('[data-pw-ui="sessions"]', { timeout: 15_000 });

  const railCard = page.locator(".cu-row").filter({ hasText: "Activity Rail" }).first();
  await railCard.locator("[data-toggle]").click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="rail"] .r-btn').length === 0,
    undefined,
    { timeout: 15_000 },
  );
  assert(
    await page.locator('[data-pw-ui="settings-entry"] button').isVisible(),
    "the rail surface keeps the settings entry when builtin.rail is disabled",
  );
  await railCard.locator("[data-toggle]").click();
  await page.waitForSelector('[data-pw-ui="rail"] .r-btn', { timeout: 15_000 });
  log("builtin Files, Sessions and Rail disabled and re-enabled without restart");

  await page.locator(".overlay-panel [data-action=close]").click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached" });

  const canScroll = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="message-list"]');
    return Boolean(node && node.scrollHeight > node.clientHeight + 160);
  });
  if (canScroll) {
    await page.evaluate(() => {
      document.querySelector('[data-testid="message-list"]').scrollTop = 0;
    });
    await page.waitForSelector('[data-testid="jump-latest"]', { timeout: 10_000 });
    await screenshot("40-jump-latest.png");
    await page.locator('[data-testid="jump-latest"]').click();
    await page.waitForFunction(
      () => {
        const node = document.querySelector('[data-testid="message-list"]');
        return node && node.scrollHeight - node.scrollTop - node.clientHeight < 120;
      },
      undefined,
      { timeout: 10_000 },
    );
    log("jump-to-latest affordance verified");
  }

  await page.locator('.f-tab[data-tab="files"]').click();
  await page.waitForSelector("file-tree-container", { timeout: 20_000 });
  const treeSurface = await page.evaluate(() => {
    const input = document
      .querySelector("file-tree-container")
      ?.shadowRoot?.querySelector('[data-trees-search-input], input');
    return input ? getComputedStyle(input).backgroundColor : null;
  });
  assert.notEqual(treeSurface, "rgb(255, 255, 255)", "the file tree follows the workspace theme");
  await page.waitForTimeout(400);
  await screenshot("09-file-tree.png");
  log("file tree rendered", { searchBackground: treeSurface });

  await page.keyboard.press("Meta+,");
  await page.waitForSelector('[data-pw-ui="settings"]', { timeout: 15_000 });
  const settingsSections = await page
    .locator('[data-pw-ui="settings"] [data-section]')
    .allInnerTexts();
  // Runtime is only hidden when internals are hidden (`WANDERPILOT_HIDE_INTERNALS=1`
  // or a packaged build), which this run is neither.
  assert.equal(settingsSections.length, 7, "settings exposes seven sections in a dev build");
  await screenshot("15-settings-general.png");
  const notifySwitches = page.locator("[data-pw-ui='settings'] [data-notify]");
  assert.equal(await notifySwitches.count(), 2, "general settings exposes notification toggles");
  await notifySwitches.first().click();
  await waitFor(
    async () => (await invoke("settings:get")).notifications?.enabled === false,
    "notifications disabled",
    10_000,
  );
  await notifySwitches.first().click();
  await waitFor(
    async () => (await invoke("settings:get")).notifications?.enabled === true,
    "notifications restored",
    10_000,
  );
  await notifySwitches.first().scrollIntoViewIfNeeded();
  await screenshot("26-notifications.png");
  log(
    `notifications settings verified ${JSON.stringify({
      enabled: (await invoke("settings:get")).notifications?.enabled,
      onlyWhenUnfocused: (await invoke("settings:get")).notifications?.onlyWhenUnfocused,
    })}`,
  );
  const pluginTotal = initial.snapshot.plugins.filter((plugin) => plugin.status === "active").length;
  await page.locator('[data-pw-ui="settings"] [data-section="tools"]').click();
  const toolLabels = await page
    .locator('[data-pw-ui="settings"] .set-label')
    .allInnerTexts();
  assert(
    toolLabels.some((label) => /Agent tools · \d+/i.test(label)),
    "tools lists agent tools",
  );

  await invoke("commands:invoke", "plugins.manage");
  await page.waitForSelector('[data-pw-ui="customize"] .cu-row', { timeout: 15_000 });
  await waitFor(
    async () =>
      (await page
        .locator('[data-pw-ui="customize"] .pw-page-title')
        .innerText()
        .catch(() => "")) === 'Plugins',
    'plugins.manage opens the dedicated plugins page',
    10_000,
  );
  assert.equal(
    // `.cu-row` also wraps catalog entries (`data-catalog`), so count only the
    // installed rows. Read the expected number live: the run installs
    // example.focus earlier, so the boot snapshot is stale by design.
    await page.locator('[data-pw-ui="customize"] .cu-row[data-plugin]').count(),
    (await invoke("plugins:list")).length,
    "customize lists every installed plugin",
  );
  await screenshot("16-customize-plugins.png");

  await invoke("commands:invoke", "customize.skills");
  await page.waitForSelector('[data-pw-ui="customize"] .cu-group', { timeout: 10_000 });
  await waitFor(
    async () =>
      (await page
        .locator('[data-pw-ui="customize"] .pw-page-title')
        .innerText()
        .catch(() => "")) === 'Skills',
    'customize.skills opens the dedicated skills page',
    10_000,
  );
  const skillGroup = await page.locator('[data-pw-ui="customize"] .cu-group').first().innerText();
  assert(
    /Skills · \d+/i.test(skillGroup),
    "customize.skills deep-links to the skills section",
  );
  await screenshot("56-customize-skills.png");
  const enabledSkills = async () =>
    (await invoke("agent:skills")).filter((skill) => skill.enabled).length;
  const skillsBefore = await enabledSkills();
  await page.locator("[data-skill]").first().click();
  await waitFor(async () => (await enabledSkills()) === skillsBefore - 1, "skill disabled", 10_000);
  const disabledSettings = await invoke("settings:get");
  assert(
    Array.isArray(disabledSettings.disabledSkills) && disabledSettings.disabledSkills.length === 1,
    "disabled skills persist in settings",
  );
  await page.locator("[data-skill]").first().click();
  await waitFor(async () => (await enabledSkills()) === skillsBefore, "skill re-enabled", 10_000);

  await invoke("commands:invoke", "customize.mcp");
  await page.waitForSelector('[data-pw-ui="customize"] [data-action="add"]', { timeout: 10_000 });
  await waitFor(
    async () =>
      (await page
        .locator('[data-pw-ui="customize"] .pw-page-title')
        .innerText()
        .catch(() => "")) === 'MCP servers',
    'customize.mcp opens the dedicated MCP page',
    10_000,
  );
  await page.locator('[data-pw-ui="customize"] [data-action="add"]').click();
  await page.fill('[data-pw-ui="customize"] [data-field="name"]', "e2e-files");
  // The form takes one command line for the stdio transport, not split
  // command/args fields.
  await page.fill('[data-pw-ui="customize"] [data-field="commandLine"]', "/bin/echo mcp-ready");
  await page.fill('[data-pw-ui="customize"] [data-field="description"]', "E2E MCP server");
  await page.locator('[data-pw-ui="customize"] [data-mcp-save="form"]').click();
  await page.waitForSelector('[data-pw-ui="customize"] [data-mcp-toggle]', { timeout: 10_000 });
  // Count the toggle, not `.cu-row`: that class also wraps catalog entries.
  const mcpRows = await page.locator('[data-pw-ui="customize"] [data-mcp-toggle]').count();
  assert.equal(mcpRows, 1, "MCP server was added through the customize page");
  await page.locator('[data-mcp-toggle]').first().click();
  await waitFor(
    async () => (await invoke("agent:mcp")).every((server) => server.enabled === false),
    "MCP server disabled",
    10_000,
  );
  await screenshot("25-mcp-manager.png");
  await page.locator("[data-mcp-remove]").first().click();
  await page.locator("[data-mcp-remove]").first().click();
  await waitFor(async () => (await invoke("agent:mcp")).length === 0, "MCP server removed", 10_000);
  await screenshot("17-customize-mcp.png");
  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] [data-section="tools"]').click();
  await screenshot("54-settings-tools.png");
  log("customize plugins, skills and MCP verified", { skillsBefore, mcpRows, pluginTotal });

  await page.locator('[data-pw-ui="settings"] [data-section="shortcuts"]').click();
  await page.waitForSelector('[data-pw-ui="settings"] .shortcut-row', { timeout: 10_000 });
  const paletteShortcut = page
    .locator('[data-pw-ui="settings"] .shortcut-row')
    .filter({ hasText: "Show all commands" })
    .first();
  await paletteShortcut.locator("[data-bind]").click();
  await page.keyboard.press("Meta+Shift+P");
  await waitFor(
    async () => (await invoke("settings:get")).shortcuts?.["palette.open"] === "Mod+Shift+P",
    "shortcut override persists",
    10_000,
  );
  await waitFor(
    async () =>
      (await invoke("commands:list")).find((command) => command.id === "palette.open")
        ?.keybinding === "Mod+Shift+P",
    "command list exposes the rebound key",
    10_000,
  );
  await page.waitForTimeout(250);
  await screenshot("25-shortcuts-settings.png");
  await page.keyboard.press("Meta+Shift+P");
  await page.waitForSelector('[data-pw-ui="palette"]', { timeout: 10_000 });
  const paletteText = (await page.locator('[data-pw-ui="palette"]').innerText()).replace(/\s+/g, " ");
  assert(paletteText.includes("Mod+Shift+P"), "palette shows the rebound shortcut");
  await screenshot("35-shortcut-palette.png");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="overlay"]', { state: "detached", timeout: 10_000 });
  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] [data-section="shortcuts"]').click();
  const resetRow = page
    .locator('[data-pw-ui="settings"] .shortcut-row')
    .filter({ hasText: "Show all commands" })
    .first();
  await resetRow.locator("[data-reset]").click();
  await waitFor(
    async () => !(await invoke("settings:get")).shortcuts?.["palette.open"],
    "shortcut reset clears the override",
    10_000,
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 10_000 });
  log("shortcut rebinding verified", { binding: "Mod+Shift+P" });

  await invoke("commands:invoke", "settings.open");
  await page.locator('[data-pw-ui="settings"] [data-section="appearance"]').click();
  const defaultTerminal = await invoke("settings:get");
  assert.equal(
    defaultTerminal.terminal?.fontSize,
    11,
    "terminal starts at the compact default font size",
  );
  await page.locator('[data-pw-ui="settings"] [data-size="11"]').click();
  const terminalFontInput = page.locator('[data-pw-ui="settings"] [data-role="terminal-font"]');
  await terminalFontInput.fill("JetBrainsMono Nerd Font");
  await terminalFontInput.press("Enter");
  await waitFor(
    async () => {
      const settings = await invoke("settings:get");
      return (
        settings.terminal?.fontFamily === "JetBrainsMono Nerd Font" &&
        settings.terminal?.fontSize === 11
      );
    },
    "terminal custom monospace font setting",
    10_000,
  );
  await screenshot("33-terminal-settings.png");
  await page.locator('[data-pw-ui="settings"] [data-action="close"]').click();
  await page.waitForSelector('[data-testid="app-page"]', { state: "detached", timeout: 10_000 });
  log("settings sections rendered", { sections: settingsSections.length, plugins: pluginTotal });

  await page.locator('.panel-tab[data-panel="git.panel"]').click();
  await page.waitForSelector('[data-pw-ui="git"] [data-role="branch"]', { timeout: 15_000 });
  await waitFor(
    async () => (await page.locator('[data-pw-ui="git"] [data-role="branch"]').innerText()) !== "—",
    "git branch",
  );
  const gitBranch = await page.locator('[data-pw-ui="git"] [data-role="branch"]').innerText();
  const gitFiles = await page.locator('[data-pw-ui="git"] .g-row').count();
  await screenshot("14-git-panel.png");
  log("git panel rendered", { branch: gitBranch, files: gitFiles });

  const renamed = await invoke(
    "files:rename",
    ".workbench/artifact-e2e/keep.txt",
    "keep-renamed.txt",
  );
  assert(renamed.relativePath.endsWith(".workbench/artifact-e2e/keep-renamed.txt"));
  await invoke("files:delete", ".workbench/artifact-e2e/keep-renamed.txt");
  const renamedGone = await access(join(artifactTarget, "keep-renamed.txt"))
    .then(() => false)
    .catch(() => true);
  assert(renamedGone, "files service removed the renamed artifact");
  log("artifact rename and delete verified", renamed.relativePath);

  await page.locator('.panel-tab[data-panel="browser.panel"]').click();
  await page.waitForSelector('[data-pw-ui="browser"]', { timeout: 15_000 });
  await page.fill(
    '[data-pw-ui="browser"] [data-role="address"]',
    `http://127.0.0.1:${pagesPort}/alpha`,
  );
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await waitFor(async () => {
    const status = await invoke("browser:status");
    return status.attached && status.url.includes("/alpha");
  }, "browser guest attached", 30_000);
  const bodyLength = await invoke("browser:evaluate", "document.body.innerText.length");
  assert(typeof bodyLength === "number" && bodyLength > 0, "CDP evaluate reads the page");
  const axSnapshot = await invoke("browser:snapshot", 60);
  assert(axSnapshot.length > 0, "CDP accessibility snapshot returns nodes");
  const cdpStatus = await invoke("browser:status");
  assert.equal(cdpStatus.cdp, true, "CDP debugger attached to the guest");
  log("browser CDP verified", { bodyLength, snapshotLines: axSnapshot.split("\n").length });
  await screenshot("18-browser-panel.png");
  const tabsBefore = await invoke("browser:tabs");
  assert.equal(tabsBefore.length, 1, "browser starts with a single tab");
  const firstTabId = tabsBefore[0].id;

  await page.click('[data-pw-ui="browser"] [data-action="new-tab"]');
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-pw-ui="browser"] [data-testid="browser-tab"]').length === 2,
    undefined,
    { timeout: 15_000 },
  );
  await page.fill(
    '[data-pw-ui="browser"] [data-role="address"]',
    `http://127.0.0.1:${pagesPort}/beta`,
  );
  await page.press('[data-pw-ui="browser"] [data-role="address"]', "Enter");
  await waitFor(async () => {
    const tabs = await invoke("browser:tabs");
    return tabs.length === 2 && tabs.some((tab) => tab.active && tab.url.includes("/beta"));
  }, "second browser tab bound and active", 30_000);
  const secondPath = await invoke("browser:evaluate", "location.pathname");
  assert.equal(secondPath, "/beta", "active tab is the second page");
  const firstPath = await invoke("browser:evaluate", "location.pathname", firstTabId);
  assert.equal(firstPath, "/alpha", "the first page keeps its own CDP target");
  const secondTitle = await page
    .locator('[data-pw-ui="browser"] .b-tab.active .b-tab-title')
    .innerText();
  assert.equal(secondTitle, "Preview — Beta", "tab strip shows the page title");
  await screenshot("61-browser-tabs.png");
  await page.click('[data-pw-ui="browser"] .b-tab.active .b-tab-close');
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-pw-ui="browser"] [data-testid="browser-tab"]').length === 1,
    undefined,
    { timeout: 15_000 },
  );
  const tabsAfter = await invoke("browser:tabs");
  assert.equal(tabsAfter.length, 1, "closing a tab releases only that page");
  const pathAfterClose = await invoke("browser:evaluate", "location.pathname");
  assert.equal(pathAfterClose, "/alpha", "the remaining tab becomes the CDP target");
  log("browser tabs verified", { before: tabsBefore.length, after: tabsAfter.length });

  await page.locator('.panel-tab[data-panel="terminal.panel"]').click();
  await page.waitForSelector('[data-pw-ui="terminal"]', { timeout: 15_000 });
  await page.waitForSelector('[data-pw-ui="terminal"] .xterm-rows', { timeout: 15_000 });
  await waitFor(async () => {
    const state = await invoke("terminal:session-status");
    return Boolean(state?.running);
  }, "persistent shell session running", 15_000);
  await page.click('[data-pw-ui="terminal"] .xterm');
  await page.keyboard.type("printf 'e2e-terminal\\n'");
  await page.keyboard.press("Enter");
  await waitFor(async () => {
    const output = await page
      .locator('[data-pw-ui="terminal"] .xterm-rows')
      .innerText()
      .catch(() => "");
    return output.includes("e2e-terminal");
  }, "terminal output");
  const terminalFont = await page.evaluate(() => {
    const panelRoot = document.querySelector('[data-pw-ui="terminal"]');
    return panelRoot?.dataset.fontSize ?? "";
  });
  assert.equal(terminalFont, "11", "terminal follows the compact font size setting");
  await screenshot("19-terminal-panel.png");
  log("persistent terminal streamed", { terminalFont });

  await page.click('[data-pw-ui="terminal"] [data-action="new"]');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="terminal"] [data-testid="terminal-tab"]').length === 2,
    undefined,
    { timeout: 15_000 },
  );
  await page.click('[data-pw-ui="terminal"] .t-term:not([hidden]) .xterm');
  await page.keyboard.type("printf 'e2e-%s\\n' tab-two");
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-pw-ui="terminal"] .t-term:not([hidden]) .xterm-rows')
        ?.textContent?.includes("e2e-tab-two"),
    undefined,
    { timeout: 20_000 },
  );
  const tabSessions = await invoke("terminal:sessions");
  assert.equal(tabSessions.length, 2, "terminal opens an independent second PTY");
  await screenshot("60-terminal-tabs.png");
  await page.click('[data-pw-ui="terminal"] .t-tab.active .t-tab-close');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="terminal"] [data-testid="terminal-tab"]').length === 1,
    undefined,
    { timeout: 15_000 },
  );
  const remaining = await invoke("terminal:sessions");
  assert.equal(remaining.length, 1, "closing a terminal tab stops that PTY only");
  log("terminal tabs verified", { tabs: tabSessions.length, remaining: remaining.length });

  const beforeCompact = await invoke("agent:context");
  await invoke("commands:invoke", "models.compact");
  let compactToast = "";
  await waitFor(async () => {
    const toasts = await page.locator(".toast").allInnerTexts().catch(() => []);
    compactToast = toasts.find((text) => /compact/i.test(text)) ?? "";
    return Boolean(compactToast);
  }, "context compaction command", 120_000);
  const afterCompact = await invoke("agent:context");
  assert(
    afterCompact.tokens === null || afterCompact.tokens <= beforeCompact.tokens + 1,
    "compaction did not grow the context estimate",
  );
  log("manual compaction ran", {
    before: beforeCompact.tokens,
    after: afterCompact.tokens,
    percent: afterCompact.percent,
    toast: compactToast,
  });

  const checkpoints = await invoke("sessions:checkpoints");
  assert(checkpoints.length >= 2, "session history lists user checkpoints");
  await invoke("commands:invoke", "session.history");
  await page.waitForSelector('[data-pw-ui="session-history"] .h-item', { timeout: 10_000 });
  await screenshot("24-session-history.png");
  const usersBeforeFork = await page.locator('[data-testid="user-message"]').count();
  const sessionBeforeFork = (await invoke("snapshot")).activeSessionId;
  await page.locator('.h-item [data-action="fork"]').first().click();
  await waitFor(async () => {
    const id = (await invoke("snapshot")).activeSessionId;
    return id && id !== sessionBeforeFork;
  }, "fork switched to a new session", 30_000);
  await page.waitForTimeout(800);
  const forkedCheckpoints = await invoke("sessions:checkpoints");
  const usersAfterFork = await page.locator('[data-testid="user-message"]').count();
  assert(
    usersAfterFork < usersBeforeFork,
    "fork starts a new session truncated at the checkpoint",
  );
  assert(forkedCheckpoints.length > 0, "forked session keeps earlier checkpoints");

  await invoke("commands:invoke", "session.history");
  await page.waitForSelector('[data-pw-ui="session-history"] .h-item', { timeout: 10_000 });
  const rewindButton = page.locator('.h-item [data-action="rewind"]').first();
  await rewindButton.click();
  await page.waitForSelector('.h-item [data-action="rewind"].confirm', { timeout: 5_000 });
  await page.locator('.h-item [data-action="rewind"]').first().click();
  await waitFor(async () => {
    const value = await page.locator('[data-testid="composer-input"]').inputValue();
    return value.length > 0;
  }, "rewind restores the prompt into the composer", 20_000);
  const usersAfterRewind = await page.locator('[data-testid="user-message"]').count();
  assert(usersAfterRewind < usersAfterFork, "rewind drops the selected turn");
  log("rewind and fork verified", {
    checkpoints: checkpoints.length,
    usersBeforeFork,
    usersAfterFork,
    usersAfterRewind,
  });

  const sessionHits = await invoke("search", "Q2 done");
  assert(
    sessionHits.sessions.some((hit) => hit.detail.includes("Q2 done")),
    "global search reads saved session transcripts",
  );
  await invoke("commands:invoke", "search.open");
  await page.waitForSelector('[data-pw-ui="search"] input', { timeout: 10_000 });
  await page.fill('[data-pw-ui="search"] input', "e2e");
  await page.waitForSelector('[data-pw-ui="search"] .s-row', { timeout: 10_000 });
  const mixedGroups = await page.locator('[data-pw-ui="search"] .s-group').allInnerTexts();
  assert(mixedGroups.length >= 2, "search groups sessions and files separately");
  await screenshot("27-global-search.png");
  await page.fill('[data-pw-ui="search"] input', "piw-search-evidence");
  await page.waitForFunction(
    () =>
      document.querySelector('[data-pw-ui="search"] .s-title')?.textContent ===
      "search-e2e-fixture.txt",
    undefined,
    { timeout: 10_000 },
  );
  const searchText = (await page.locator('[data-pw-ui="search"]').innerText()).replace(/\s+/g, " ");
  assert(searchText.includes("search-e2e-fixture.txt"), "global search lists workspace file matches");
  assert(searchText.includes("L2"), "file results carry a line number");
  await page.press('[data-pw-ui="search"] input', "Enter");
  await page.waitForFunction(
    () => Boolean(document.querySelector('[data-pw-ui="files"] .f-line-target')),
    undefined,
    { timeout: 10_000 },
  );
  const targetLine = await page.locator('[data-pw-ui="files"] .f-line-target').innerText();
  assert(targetLine.includes("piw-search-evidence"), "opening a result scrolls to the matched line");
  await screenshot("28-search-open-file.png");
  log("global search verified", {
    sessions: sessionHits.sessions.length,
    groups: mixedGroups.map((group) => group.replace(/\s+/g, " ").trim()),
    targetLine: targetLine.replace(/\s+/g, " ").trim(),
  });

  await page.locator('[data-pw-ui="files"] [data-action="edit"]').click();
  const editor = page.locator('[data-pw-ui="files"] .f-editor');
  await editor.waitFor({ timeout: 5_000 });
  await page
    .locator(
      '[data-pw-ui="files"] [data-testid="file-editor"] diffs-container div[contenteditable="true"]',
    )
    .first()
    .click();
  await page.keyboard.press("Meta+A");
  await page.keyboard.type("alpha\npiw-search-evidence beta\nsaved from the editor\n");
  await screenshot("29-file-editor.png");
  await page.keyboard.press("Meta+s");
  await waitFor(async () => {
    const toasts = await page.locator(".toast").allInnerTexts().catch(() => []);
    return toasts.includes("Saved");
  }, "editor save toast", 10_000);
  const savedText = await readFile(searchFixture, "utf8");
  assert(savedText.includes("saved from the editor"), "the inspector writes the edited file");
  await editor.waitFor({ state: "detached", timeout: 5_000 });
  await screenshot("30-file-saved.png");
  log("file editor saved", { bytes: savedText.length });

  const activeId = (await invoke("snapshot")).activeSessionId;
  const activeItem = page.locator(
    `[data-pw-ui="sessions"] .s-item[data-session-id="${activeId}"]`,
  );
  await activeItem.hover();
  // `.s-actions` fades in with `transition: opacity .1s`, so wait for it to land
  // instead of sampling a mid-transition value.
  await page.waitForFunction(
    () => {
      const row = document.querySelector('[data-pw-ui="sessions"] .s-item:hover .s-actions');
      return row ? getComputedStyle(row).opacity === "1" : false;
    },
    undefined,
    { timeout: 5_000 },
  );
  const sessionTitleLayout = await activeItem.evaluate((node) => {
    const actions = node.querySelector(".s-actions");
    const name = node.querySelector(".s-name");
    const row = node.getBoundingClientRect();
    const box = actions?.getBoundingClientRect();
    const nameBox = name?.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(name);
    return {
      needsRoom: node.classList.contains("needs-room"),
      titleGutter: parseFloat(getComputedStyle(node).paddingRight),
      titleTextRight: range.getBoundingClientRect().right,
      titleClipRight: nameBox?.right ?? 0,
      rowWidth: row.width,
      rowHeight: row.height,
      rowTop: row.top,
      rowBottom: row.bottom,
      actionsTop: box?.top ?? 0,
      actionsHeight: box?.height ?? 0,
      actionsWidth: box?.width ?? 0,
      actionsLeft: box?.left ?? 0,
      actionsRight: box ? row.right - box.right : 0,
      actionsOpacity: actions ? getComputedStyle(actions).opacity : "",
    };
  });
  if (sessionTitleLayout.needsRoom) {
    assert(
      sessionTitleLayout.titleGutter >= sessionTitleLayout.actionsWidth,
      "a title that reaches the action strip reserves a right gutter for it",
    );
    assert(
      sessionTitleLayout.actionsLeft - sessionTitleLayout.titleClipRight >= 6,
      "the reserved gutter clips the title before the docked actions",
    );
  } else {
    assert(
      sessionTitleLayout.titleTextRight <= sessionTitleLayout.actionsLeft + 1,
      "a short title ends before the docked actions, so no gutter is reserved",
    );
  }
  assert(
    sessionTitleLayout.actionsOpacity === "1",
    "hovering the row brings the docked actions to full contrast",
  );
  assert(
    sessionTitleLayout.actionsTop >= sessionTitleLayout.rowTop &&
      sessionTitleLayout.actionsTop + sessionTitleLayout.actionsHeight <=
        sessionTitleLayout.rowBottom,
    "session actions overlay the row without changing its height",
  );
  assert(
    sessionTitleLayout.actionsRight >= 0 && sessionTitleLayout.actionsRight <= 8,
    "session actions hug the right edge",
  );
  const pinButton = activeItem.locator('[data-action="pin"]');
  // installTooltips() takes the native `title` over on pointerover: it caches
  // the text, removes the attribute and shows the themed bubble after 320ms.
  // So the bubble, not the attribute, is what proves the label exists.
  await pinButton.hover();
  await page.waitForFunction(
    () => {
      const bubble = document.querySelector(".app-tooltip");
      return bubble?.classList.contains("visible") && (bubble.textContent ?? "").trim().length > 0;
    },
    undefined,
    { timeout: 5_000 },
  );
  const sessionTip = await pinButton.evaluate(() => {
    const bubble = document.querySelector(".app-tooltip");
    return {
      text: (bubble?.textContent ?? "").trim(),
      bubble: bubble?.classList.contains("visible") ?? false,
    };
  });
  assert(
    Boolean(sessionTip.text) && sessionTip.bubble,
    "session icon buttons explain themselves on hover",
  );
  await pinButton.click();
  await page.waitForFunction(
    () =>
      Boolean(
        document.querySelector('[data-pw-ui="sessions"] .s-item.pinned .s-pin'),
      ),
    undefined,
    { timeout: 10_000 },
  );
  await screenshot("31-session-pinned.png");

  await activeItem.hover();
  await activeItem.locator('[data-action="more"]').click();
  await page.locator('[data-pw-ui="sessions"] .s-menu-item', { hasText: "Export as Markdown" }).click();
  await waitFor(async () => {
    const toasts = await page.locator(".toast").allInnerTexts().catch(() => []);
    return toasts.some((text) => text.startsWith("Exported to"));
  }, "session export toast", 10_000);
  const exportDir = join(dataDir, "exports");
  const exportFiles = (await readdir(exportDir)).filter((name) => name.endsWith(".md"));
  assert(exportFiles.length > 0, "session export writes a Markdown file");
  const exported = await readFile(join(exportDir, exportFiles[0]), "utf8");
  assert(exported.includes("## You"), "exported transcript keeps user turns");
  assert(exported.includes("## Pi"), "exported transcript keeps assistant turns");
  await screenshot("32-session-export.png");

  await activeItem.hover();
  await activeItem.locator('[data-action="archive"]').click();
  await waitFor(
    async () => (await activeItem.count()) === 0,
    "archived session leaves the active list",
    10_000,
  );
  const archivedToggle = page.locator('[data-pw-ui="sessions"] [data-action="toggle-archived"]');
  await archivedToggle.waitFor({ timeout: 10_000 });
  assert(
    (await archivedToggle.innerText()).includes("archived (1)"),
    "archive toggle counts hidden sessions",
  );
  await screenshot("33-session-archived.png");
  await archivedToggle.click();
  await activeItem.waitFor({ timeout: 10_000 });
  await activeItem.hover();
  await activeItem.locator('[data-action="archive"]').click();
  await page.waitForTimeout(400);
  log("session pins, export and archive verified", {
    exported: exportFiles[0],
    bytes: exported.length,
  });

  // A brand-new thread must be visible while its very first turn is running.
  await page.locator('[data-pw-ui="sessions-actions"] [data-action="new"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="user-message"]').length === 0,
    undefined,
    { timeout: 15_000 },
  );
  await pinModel();
  await page.fill(
    '[data-testid="composer-input"]',
    "Use the bash tool to run exactly: for i in 1 2 3 4 5 6; do echo tick-$i; sleep 1; done. Then reply with just: done.",
  );
  await page.click('button[aria-label="Send"]');
  await page.waitForSelector(".send-button.stop", { timeout: 30_000 });
  const liveOutput = page.locator('[data-testid="tool-live"]').first();
  await liveOutput.waitFor({ state: "visible", timeout: 90_000 });
  const firstTick = await liveOutput.innerText();
  await page.waitForFunction(
    (previous) => {
      const node = document.querySelector('[data-testid="tool-live"]');
      return Boolean(node && node.textContent !== previous);
    },
    firstTick,
    { timeout: 20_000 },
  );
  const liveSession = page.locator('[data-pw-ui="sessions"] .s-item.active');
  await liveSession.waitFor({ timeout: 10_000 });
  assert(
    (await liveSession.innerText()).includes("bash tool"),
    "a brand-new session is listed and titled while its first turn runs",
  );
  await page.mouse.move(20, 60);
  await page
    .waitForFunction(() => document.querySelectorAll(".toast").length === 0, undefined, {
      timeout: 10_000,
    })
    .catch(() => {});
  await screenshot("42-live-tool-output.png");
  await page.fill('[data-testid="composer-input"]', "This queued prompt should be cancelled.");
  await page.press('[data-testid="composer-input"]', "Enter");
  const cancelledCard = page.locator('[data-testid="queued-message"]');
  await cancelledCard.waitFor({ timeout: 10_000 });
  await cancelledCard.locator('[data-testid="queue-cancel"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="queued-message"]').length === 0,
    undefined,
    { timeout: 10_000 },
  );
  log("queued prompt cancelled before it ran");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 30_000,
  });
  assert.equal(
    await page.locator('[data-testid="tool-live"]').count(),
    0,
    "live output clears once the tool settles",
  );
  assert.equal(
    await page.locator('[data-testid="user-message"]').filter({ hasText: "should be cancelled" }).count(),
    0,
    "a cancelled queued prompt never runs",
  );
  log("live bash output streamed while the fresh session was already listed");

  await page.fill('[data-testid="composer-input"]', "");

  const assistantBeforeEdit = await page.locator('[data-testid="assistant-message"]').count();
  await page.fill('[data-testid="composer-input"]', "Reply with the single word alpha.");
  await page.click('button[aria-label="Send"]');
  await page.waitForFunction(
    (previous) =>
      document.querySelectorAll('[data-testid="assistant-message"]').length > previous,
    assistantBeforeEdit,
    { timeout: 60_000 },
  );
  await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
    timeout: 120_000,
  });
  const lastUserTurn = page.locator('[data-testid="user-message"]').last();
  await lastUserTurn.hover();
  await lastUserTurn.locator('button[aria-label="Edit in composer"]').click();
  await page.waitForSelector('[data-testid="composer-edit"]', { timeout: 10_000 });
  await screenshot("44-edit-resend.png");
  assert.equal(
    await page.locator('[data-testid="composer-input"]').inputValue(),
    "Reply with the single word alpha.",
    "edit action seeds the composer with the original message",
  );
  await page.fill('[data-testid="composer-input"]', "Reply with the single word beta.");
  await page.press('[data-testid="composer-input"]', "Enter");
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-testid="composer-edit"]').length === 0 &&
      !document.querySelector(".send-button.stop"),
    undefined,
    { timeout: 120_000 },
  );
  assert.equal(
    await page.locator('[data-testid="user-message"]').filter({ hasText: "word alpha" }).count(),
    0,
    "resending an edited message rewinds the original turn",
  );
  const editedUserText = (
    await page.locator('[data-testid="user-message"]').last().innerText()
  ).replace(/\s+/g, " ");
  assert.match(editedUserText, /word beta/, "the edited message replaced the original");
  log("edit and resend rewound the turn", editedUserText);

  const workspaceDir = await mkdtemp(join(tmpdir(), ["piw", "e2e", "ws"].join("-") + "-"));
  await writeFile(join(workspaceDir, "workspace-proof.txt"), "workspace switch proof\n", "utf8");
  await page.fill('[data-testid="composer-input"]', `/workspace.switch ${workspaceDir}`);
  await page.press('[data-testid="composer-input"]', "Enter");
  await page.waitForFunction(
    (name) => document.querySelector('[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name')?.textContent === name,
    basename(workspaceDir),
    { timeout: 30_000 },
  );
  await page.waitForSelector('[data-pw-ui="sessions"] .s-empty', { timeout: 15_000 });
  await page.waitForSelector('[data-testid="project-row"]', { timeout: 15_000 });
  assert.equal(
    await page.locator('[data-testid="project-row"]').count(),
    2,
    "the sidebar lists both workspaces as projects",
  );
  await page.waitForFunction(
    (name) =>
      document.querySelector('[data-testid="project-row"].active .w-project-name')?.textContent ===
      name,
    basename(workspaceDir),
    { timeout: 15_000 },
  );
  assert(
    await page.locator('[data-testid="project-row"].active').isVisible(),
    "the switched folder becomes the active project",
  );
  log("projects listed", { rows: 2, active: basename(workspaceDir) });
  // Expand the inactive project that actually holds conversations — the one this
  // run just switched away from. Selecting "the first inactive project" picks up
  // the freshly created workspace, which has no sessions by construction.
  // Identified by position, not by name: the checkout folder is the user's
  // choice and renaming it must not break the suite.
  const foreignProject = page.locator('[data-pw-ui="sessions"] .s-project:not(.active)').first();
  const foreignName = (await foreignProject.locator(".s-project-name").innerText().catch(() => ""))
    .trim();
  const toggle = foreignProject.locator('[data-action="toggle"]');
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.waitForFunction(
    () => {
      const row = [...document.querySelectorAll('[data-pw-ui="sessions"] .s-project')].find(
        (node) => !node.classList.contains("active"),
      );
      return Boolean(row?.getAttribute("data-open") === "true");
    },
    undefined,
    { timeout: 15_000 },
  );
  const foreignRows = page.locator(
    '[data-pw-ui="sessions"] .s-project:not(.active) + .s-project-body .s-item',
  );
  await foreignRows.first().waitFor({ timeout: 15_000 });
  const foreignSessions = await foreignRows.count();
  assert(foreignSessions >= 1, "expanding a project reveals its conversations");
  log("foreign project expanded", { project: foreignName, sessions: foreignSessions });
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('.f-tab[data-tab="files"]').click();
  await page.waitForFunction(
    () => {
      const root = document.querySelector("file-tree-container")?.shadowRoot;
      const text = [...(root?.querySelectorAll('[data-truncate-content="visible"]') ?? [])]
        .map((node) => node.textContent ?? "")
        .join("");
      return text.includes("workspace-proof.txt");
    },
    undefined,
    { timeout: 15_000 },
  );
  await page
    .waitForFunction(() => document.querySelectorAll(".toast").length === 0, undefined, {
      timeout: 10_000,
    })
    .catch(() => {});
  await screenshot("43-workspace-switch.png");
  log("workspace switched through the plugin command", {
    cwd: await page.locator(".chat-subtitle").innerText(),
    sessions: await page.evaluate(
      () =>
        document.querySelectorAll(
          '[data-pw-ui="sessions"] .s-project.active + .s-project-body .s-item',
        ).length,
    ),
  });
  await invoke("commands:invoke", "search.open");
  await page.waitForSelector('[data-pw-ui="search"] input', { timeout: 10_000 });
  await page.fill('[data-pw-ui="search"] input', "Q2 done");
  await page.waitForFunction(
    (name) =>
      Array.from(document.querySelectorAll('[data-pw-ui="search"] .s-where')).some(
        (node) => node.textContent === name,
      ),
    basename(root),
    { timeout: 15_000 },
  );
  await screenshot("59-cross-project-search.png");
  await page.locator('[data-pw-ui="search"] .s-row').first().click();
  await page.waitForFunction(
    (name) => document.querySelector('[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name')?.textContent === name,
    basename(root),
    { timeout: 30_000 },
  );
  await page.waitForSelector('[data-pw-ui="search"]', { state: "detached", timeout: 10_000 });
  log("cross-project search opened the foreign session", { project: basename(root) });
  await page.fill('[data-testid="composer-input"]', `/workspace.switch ${root}`);
  await page.press('[data-testid="composer-input"]', "Enter");
  await page.waitForFunction(
    (name) => document.querySelector('[data-pw-ui="sessions"] [data-testid="project-row"].active .w-project-name')?.textContent === name,
    basename(root),
    { timeout: 30_000 },
  );
  await page.waitForFunction(
    (name) =>
      document.querySelector('[data-testid="project-row"].active .w-project-name')?.textContent ===
      name,
    basename(root),
    { timeout: 15_000 },
  );
  assert(
    await page.locator('[data-testid="project-row"].active').isVisible(),
    "switching back re-marks the original project",
  );
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('.f-tab[data-tab="files"]').click();
  await page.waitForFunction(
    () => {
      const root = document.querySelector("file-tree-container")?.shadowRoot;
      const text = [...(root?.querySelectorAll('[data-truncate-content="visible"]') ?? [])]
        .map((node) => node.textContent ?? "")
        .join("");
      return text.includes("package.json");
    },
    undefined,
    { timeout: 15_000 },
  );
  log("workspace restored to the project root");

  await page.keyboard.press("Meta+N");
  await page.waitForSelector('[data-testid="home-sessions"]', { timeout: 15_000 });
  const homeSessions = await page.locator('[data-testid="home-session"]').count();
  assert(homeSessions >= 1, "home lists recent conversations");
  assert.equal(
    await page.locator('[data-testid="project-row"]').count(),
    2,
    "the project list owns workspace switching instead of the home screen",
  );
  await page
    .waitForFunction(() => document.querySelectorAll(".toast").length === 0, undefined, {
      timeout: 10_000,
    })
    .catch(() => {});
  await screenshot("45-home-recent.png");
  log("home shows recent conversations; projects stay in the sidebar", { homeSessions });
  await rm(workspaceDir, { recursive: true, force: true });

  const beforeRestart = await invoke("snapshot");
  const restoreTarget =
    beforeRestart.sessions.find((session) => session.messageCount > 2) ?? beforeRestart.sessions[0];
  await page.click(
    `[data-pw-ui="sessions"] .s-item[data-session-id="${restoreTarget.id}"]`,
  );
  await page.waitForFunction(
    (id) =>
      document
        .querySelector(`[data-pw-ui="sessions"] .s-item[data-session-id="${id}"]`)
        ?.classList.contains("active"),
    restoreTarget.id,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(1500);
  await page.locator('.panel-tab[data-panel="git.panel"]').click();
  const layoutBefore = await page.locator(".inspector").evaluate((el) => el.getBoundingClientRect().width);
  const layoutResizer = await page.locator('[data-testid="inspector-resizer"]').boundingBox();
  await page.mouse.move(layoutResizer.x + 3, layoutResizer.y + 120);
  await page.mouse.down();
  await page.mouse.move(layoutResizer.x - 90, layoutResizer.y + 120, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const layoutAfter = await page.locator(".inspector").evaluate((el) => el.getBoundingClientRect().width);
  assert(layoutAfter > layoutBefore + 60, "inspector width changed before restart");
  const sidebarBefore = await page.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().width);
  const sidebarResizer = await page.locator('[data-testid="sidebar-resizer"]').boundingBox();
  await page.mouse.move(sidebarResizer.x + 4, sidebarResizer.y + 200);
  await page.mouse.down();
  await page.mouse.move(sidebarResizer.x + 96, sidebarResizer.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const sidebarAfter = await page.locator(".sidebar").evaluate((el) => el.getBoundingClientRect().width);
  assert(sidebarAfter > sidebarBefore + 60, "sidebar width changed before restart");
  log("sidebar resized by drag", {
    before: Math.round(sidebarBefore),
    after: Math.round(sidebarAfter),
  });
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.unmaximize();
    window.setBounds({ width: 1240, height: 820 });
  });
  await page.waitForTimeout(700);
  await app.close();

  app = await electron.launch({
    args: [join(root, "apps", "desktop")],
    cwd: root,
    env: {
      ...process.env,
      WANDERPILOT_DATA_DIR: dataDir,
      WANDERPILOT_EXPORT_DIR: join(dataDir, "exports"),
      WANDERPILOT_CWD: root,
      WANDERPILOT_NATIVE: "off",
      OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
      OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
    },
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => log(`[pageerror] ${error.message}`));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const restoredPayload = await invoke("bootstrap");
  const restored = restoredPayload.snapshot;
  assert.equal(restored.activeSessionId, restoreTarget.id, "startup restored the last session");
  assert.ok(
    restoredPayload.transcript.length > 1,
    "restored session replays its transcript",
  );
  const bounds = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getNormalBounds(),
  );
  assert.ok(
    Math.abs(bounds.width - 1240) <= 4 && Math.abs(bounds.height - 820) <= 4,
    `startup restored the window size (${bounds.width}x${bounds.height})`,
  );
  const restoredLayout = await page.locator(".inspector").evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(
    Math.abs(restoredLayout - layoutAfter) <= 3,
    `startup restored the inspector width (${layoutAfter} -> ${restoredLayout})`,
  );
  assert.equal(
    (await page.locator(".panel-tab.active").innerText()).trim(),
    "Git",
    "startup restored the active inspector tab",
  );
  const restoredSidebar = await page
    .locator(".sidebar")
    .evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(
    Math.abs(restoredSidebar - sidebarAfter) <= 3,
    `startup restored the sidebar width (${sidebarAfter} -> ${restoredSidebar})`,
  );
  log("layout persisted across restart", {
    width: Math.round(restoredLayout),
    sidebar: Math.round(restoredSidebar),
    panel: "Git",
  });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1480, height: 940 }),
  );
  await page.waitForTimeout(400);
  await screenshot("46-session-restore.png");

  const restoredText = restoredPayload.transcript
    .map((item) => (typeof item.text === "string" ? item.text : ""))
    .join(" ");
  const counts = new Map();
  for (const token of restoredText.match(/[A-Za-z]{5,}/g) ?? []) {
    const key = token.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const findWord = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "session";
  await page.keyboard.press("Meta+F");
  await page.waitForSelector('[data-testid="find-bar"]', { timeout: 10_000 });
  await page.fill('[data-testid="find-input"]', findWord);
  await page.waitForFunction(
    () => /^\d+\/\d+$/.test(document.querySelector('[data-testid="find-count"]')?.textContent ?? ""),
    undefined,
    { timeout: 10_000 },
  );
  const findCount = (await page.locator('[data-testid="find-count"]').textContent()) ?? "";
  const firstMatch = Number(findCount.split("/")[0]);
  const totalMatches = Number(findCount.split("/")[1]);
  assert(totalMatches > 0, `transcript find reports every hit (${findCount})`);
  const highlightActive = await page.evaluate(() => Boolean(CSS.highlights?.has("pi-find")));
  assert(highlightActive, "transcript find paints the Custom Highlight registry");
  let nextCount = findCount;
  if (totalMatches > 1) {
    await page.click('[data-testid="find-next"]');
    await page.waitForTimeout(250);
    nextCount = (await page.locator('[data-testid="find-count"]').textContent()) ?? "";
    assert(nextCount !== findCount, `find-next advances the current hit (${findCount} -> ${nextCount})`);
  }
  await screenshot("49-find-in-conversation.png");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="find-bar"]', { state: "detached", timeout: 5_000 });
  const highlightCleared = await page.evaluate(() => !CSS.highlights?.has("pi-find"));
  assert(highlightCleared, "closing find clears the highlight registry");
  log("find in conversation", {
    query: findWord,
    first: `${firstMatch}/${totalMatches}`,
    next: nextCount,
  });

  const longest = [...restored.sessions]
    .filter((session) => !session.archived)
    .sort((a, b) => b.messageCount - a.messageCount)[0];
  const other = restored.sessions.find(
    (session) => session.id !== longest.id && !session.archived,
  );
  if (longest && other) {
    await page.click(`[data-pw-ui="sessions"] .s-item[data-session-id="${longest.id}"]`);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector(`[data-pw-ui="sessions"] .s-item[data-session-id="${id}"]`)
          ?.classList.contains("active"),
      longest.id,
      { timeout: 20_000 },
    );
    await page.waitForTimeout(1400);
    const scroller = page.locator('[data-testid="message-list"]');
    const metrics = await scroller.evaluate((el) => ({
      height: el.scrollHeight,
      client: el.clientHeight,
    }));
    assert(metrics.height > metrics.client + 200, "the longest session is scrollable");
    await scroller.evaluate((el) => {
      el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2);
    });
    await page.waitForTimeout(700);
    const savedTop = await scroller.evaluate((el) => el.scrollTop);
    await page.click(`[data-pw-ui="sessions"] .s-item[data-session-id="${other.id}"]`);
    await page.waitForTimeout(1400);
    await page.click(`[data-pw-ui="sessions"] .s-item[data-session-id="${longest.id}"]`);
    await page.waitForTimeout(1600);
    const restoredTop = await scroller.evaluate((el) => el.scrollTop);
    assert(
      Math.abs(restoredTop - savedTop) < 120,
      `switching back restores the reading position (${Math.round(savedTop)} -> ${Math.round(restoredTop)})`,
    );
    log("scroll position restored across session switches", {
      saved: Math.round(savedTop),
      restored: Math.round(restoredTop),
    });
    await screenshot("50-scroll-restore.png");
  }
  log("restart restored the last conversation", {
    sessionId: restored.activeSessionId,
    items: restoredPayload.transcript.length,
    title: restored.sessions.find((session) => session.id === restored.activeSessionId)?.name,
    window: `${bounds.width}x${bounds.height}`,
  });

  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1350, 820);
  });
  await page.waitForTimeout(600);
  const composerLayout = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const overlaps = (a, b) =>
      Boolean(a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
    const tools = document.querySelector(".composer-tools");
    return {
      width: Math.round(box(".composer")?.width ?? 0),
      contextOverlapsSend: overlaps(box('[data-pw-ui="models-context"] .cx-pill'), box(".send-button")),
      contextOverlapsAccess: overlaps(box('[data-pw-ui="models-context"] .cx-pill'), box(".access-chip")),
      overflow: tools ? tools.scrollWidth - tools.clientWidth : 0,
    };
  });
  log("composer wraps without overlap", composerLayout);
  assert.equal(composerLayout.contextOverlapsSend, false, "composer actions never overlap the send button");
  assert.equal(composerLayout.contextOverlapsAccess, false, "context meter never overlaps Full access");
  assert(composerLayout.overflow <= 2, "composer footer wraps instead of overflowing");
  assert.equal(
    await page.locator('.composer .thinking-chip .th-short').isVisible(),
    true,
    "narrow composer keeps the reasoning level readable instead of an icon only",
  );
  assert.equal(
    await page.locator('.composer .thinking-chip .th-full').isVisible(),
    false,
    "narrow composer swaps the full reasoning label for its short form",
  );
  await screenshot("53-composer-narrow.png");

  const final = await invoke("snapshot");
  const builtinPluginCount = await countBuiltinPlugins();
  assert.equal(final.plugins.length, builtinPluginCount, "all builtin plugins are active");
  log("final snapshot", {
    theme: final.theme.id,
    plugins: final.plugins.map((plugin) => `${plugin.id}:${plugin.status}`),
    sessionId: final.activeSessionId,
    tools: final.tools.filter((tool) => tool === "focus_note"),
  });
  assert.equal(final.theme.id, "github-light");

  log("E2E PASS");
  await writeFile(join(evidenceDir, "e2e-log.txt"), `${logLines.join("\n")}\n`, "utf8");
} catch (error) {
  log("E2E FAIL", error instanceof Error ? error.stack ?? error.message : String(error));
  await screenshot("99-failure.png").catch(() => {});
  await writeFile(join(evidenceDir, "e2e-log.txt"), `${logLines.join("\n")}\n`, "utf8");
  throw error;
} finally {
  await rm(searchFixture, { force: true });
  pagesServer.close();
  await app.close();
}
