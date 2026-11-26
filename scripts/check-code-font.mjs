import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * File preview and the editor reuse the terminal font family: one setting,
 * one stack. The size stays per surface. This run boots on the SF Mono preset,
 * checks preview + Markdown code + editor shadow DOM, then switches to the
 * JetBrains preset and asserts the live editor follows.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "code-font-data");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
const evidence = join(root, "docs", "evidence");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
await mkdir(evidence, { recursive: true });

const codePath = join(workspace, "sample.ts");
const markdownPath = join(workspace, "notes.md");
await writeFile(
  codePath,
  [
    "export function greet(name: string): string {",
    "  return `hello ${name}`;",
    "}",
    "",
  ].join("\n"),
  "utf8",
);
await writeFile(
  markdownPath,
  [
    "# Notes",
    "",
    "Body copy at the reading size, with `inline code` and **bold**.",
    "",
    "| a | b |",
    "|---|---|",
    "| 1 | 2 |",
    "",
    "```ts",
    "const answer = 42;",
    "```",
    "",
  ].join("\n"),
  "utf8",
);
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify({ language: "en", terminal: { fontFamily: "sf", fontSize: 12 } })}\n`,
  "utf8",
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.waitForSelector('[data-pw-ui="files"]', { timeout: 15_000 });

  const fontOf = (selector) =>
    page.evaluate(
      (target) => getComputedStyle(document.querySelector(target)).fontFamily,
      selector,
    );

  await invoke("commands:invoke", "files.open", codePath);
  await page.waitForSelector('[data-pw-ui="files"] .f-code', { timeout: 15_000 });
  assert.match(
    await fontOf('[data-pw-ui="files"] .f-code'),
    /SFMono-Regular/,
    "code preview follows the terminal family",
  );
  assert.match(
    await page.evaluate(() =>
      document.querySelector('[data-pw-ui="files"]').style.getPropertyValue("--font-terminal"),
    ),
    /SFMono-Regular/,
    "the file panel exposes the resolved terminal stack",
  );

  await invoke("commands:invoke", "files.open", markdownPath);
  await page.waitForSelector('[data-pw-ui="files"] [data-action="markdown"]', {
    timeout: 15_000,
  });
  await page.locator('[data-pw-ui="files"] [data-action="markdown"]').click();
  await page.waitForSelector('[data-pw-ui="files"] .f-md pre code', { timeout: 15_000 });
  assert.match(
    await fontOf('[data-pw-ui="files"] .f-md pre code'),
    /SFMono-Regular/,
    "Markdown code blocks follow the same family",
  );

  // The preview must read exactly like a chat message: same family, size and
  // leading. Probe a `.markdown` node so the assertion tracks the chat sheet.
  const reader = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.className = "markdown";
    probe.style.cssText = "position:absolute;visibility:hidden";
    document.body.append(probe);
    const chat = getComputedStyle(probe);
    const preview = getComputedStyle(document.querySelector('[data-pw-ui="files"] .f-md'));
    const code = getComputedStyle(
      document.querySelector('[data-pw-ui="files"] .f-md pre code'),
    );
    const result = {
      chat: { family: chat.fontFamily, size: chat.fontSize, line: chat.lineHeight },
      preview: { family: preview.fontFamily, size: preview.fontSize, line: preview.lineHeight },
      code: { size: code.fontSize, line: code.lineHeight },
    };
    probe.remove();
    return result;
  });
  assert.equal(
    reader.preview.size,
    reader.chat.size,
    `preview body size ${reader.preview.size} matches chat ${reader.chat.size}`,
  );
  assert.equal(
    reader.preview.line,
    reader.chat.line,
    `preview leading ${reader.preview.line} matches chat ${reader.chat.line}`,
  );
  assert.equal(
    reader.preview.family,
    reader.chat.family,
    "preview body family matches chat",
  );
  assert.equal(reader.code.size, "13px", "preview code blocks use the panel code size");
  await page.mouse.move(12, 12);
  await page.waitForFunction(() => !document.querySelector(".toast"), undefined, {
    timeout: 10_000,
  });
  await page.screenshot({ path: join(evidence, "305-file-preview-typography.png") });

  await invoke("commands:invoke", "files.open", codePath);
  await page.waitForSelector('[data-pw-ui="files"] [data-action="edit"]');
  assert.equal(
    await page.evaluate(() =>
      getComputedStyle(document.querySelector('[data-pw-ui="files"] .f-code')).fontSize,
    ),
    "13px",
    "the source view uses the same code size as the preview and editor",
  );
  await page.locator('[data-pw-ui="files"] [data-action="edit"]').click();
  await page.waitForSelector('[data-pw-ui="files"] .f-editor diffs-container');
  await page.waitForTimeout(600);
  const editorFont = () =>
    page.evaluate(() => {
      const host = document.querySelector('[data-pw-ui="files"] .f-editor diffs-container');
      const content = host.shadowRoot.querySelector("[data-content]");
      return getComputedStyle(content).fontFamily;
    });
  assert.match(await editorFont(), /SFMono-Regular/, "the editor uses the terminal family");
  assert.equal(
    await page.evaluate(() => {
      const host = document.querySelector('[data-pw-ui="files"] .f-editor diffs-container');
      return getComputedStyle(host.shadowRoot.querySelector("[data-content]")).fontSize;
    }),
    "13px",
    "the editor uses the same code size as the panel",
  );
  await page.mouse.move(12, 12);
  // Opening three tabs queues success toasts over the panel; let them clear so
  // the screenshot only shows the editor surface.
  await page.waitForFunction(() => !document.querySelector(".toast"), undefined, {
    timeout: 10_000,
  });
  await page.screenshot({ path: join(evidence, "303-code-font.png") });

  await invoke("settings:set", {
    terminal: { fontFamily: "jetbrains", fontSize: 12 },
  });
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-pw-ui="files"] .f-editor diffs-container');
      const content = host?.shadowRoot?.querySelector("[data-content]");
      return !!content && /JetBrains Mono/.test(getComputedStyle(content).fontFamily);
    },
    undefined,
    { timeout: 10_000 },
  );
  assert.match(
    await page.evaluate(() =>
      document.querySelector('[data-pw-ui="files"]').style.getPropertyValue("--font-terminal"),
    ),
    /JetBrains Mono/,
    "a terminal font change updates the file panel live",
  );

  await invoke("commands:invoke", "settings.theme");
  await page.waitForSelector('[data-pw-ui="settings"] [data-role="terminal-font"]', {
    timeout: 10_000,
  });
  // The page repaints after the font event; let the panel settle before boxing it.
  await page.waitForTimeout(400);
  const terminalBlock = page.locator('[data-pw-ui="settings"] .set-block', {
    hasText: "Terminal & code",
  });
  await terminalBlock.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await terminalBlock.screenshot({ path: join(evidence, "304-terminal-font-note.png") });
  console.log("CODE FONT PASS");
} finally {
  await app.close();
}
