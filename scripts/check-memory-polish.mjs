import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Guards the memory page details: the new-memory cancel button must use the
 * shared secondary style, the instruction footer must keep bottom breathing
 * room, and a missing AGENTS.md must be creatable from the empty state.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "memory-polish");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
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

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.click('[data-pw-ui="memory-rail"] .mrw-btn');
  const memory = page.locator('[data-pw-ui="memory"]');
  await memory.waitFor({ timeout: 15_000 });

  await memory.locator('[data-action="new"]').click();
  const cancel = memory.locator(".mw-editor .mw-ghost");
  await cancel.waitFor({ timeout: 10_000 });
  const cancelStyle = await cancel.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      radius: style.borderRadius,
      border: style.borderTopWidth,
      background: style.backgroundColor,
      weight: style.fontWeight,
    };
  });
  assert.equal(cancelStyle.radius, "7px", "cancel uses the shared radius");
  assert.equal(cancelStyle.border, "1px", "cancel keeps a hairline border");
  assert.equal(cancelStyle.background, "rgba(0, 0, 0, 0)", "cancel stays transparent");
  assert.equal(cancelStyle.weight, "600", "cancel matches the secondary button weight");
  await page.screenshot({ path: join(evidence, "244-memory-new-form.png") });
  await cancel.click();
  await memory.locator(".mw-editor").waitFor({ state: "detached", timeout: 10_000 });

  const instructions = memory.locator('[data-role="instructions"]');
  const spacing = await instructions.evaluate((node) => {
    const style = getComputedStyle(node);
    const side = node.closest(".mw-side");
    const last = node.querySelector(".mw-instr-row:last-of-type");
    return {
      paddingBottom: style.paddingBottom,
      flexShrink: style.flexShrink,
      bottomGap: side && last ? side.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom : 0,
    };
  });
  assert.equal(spacing.paddingBottom, "18px", "the instruction footer keeps bottom padding");
  assert.equal(spacing.flexShrink, "0", "the footer is not squeezed by the list");
  assert.ok(spacing.bottomGap >= 14, `footer bottom gap is ${spacing.bottomGap}px`);

  await instructions.locator('.mw-instr-row[data-scope="global"]').click();
  const create = memory.locator(".mw-detail .mw-empty .mw-btn.primary");
  await create.waitFor({ timeout: 10_000 });
  assert.equal((await create.innerText()).trim(), "Create AGENTS.md");
  await create.click();
  await page.waitForFunction(
    async () => {
      const files = await window.workbenchBridge.invoke("memory:instructions");
      return files.find((file) => file.scope === "global")?.exists === true;
    },
    undefined,
    { timeout: 10_000 },
  );
  const globalFile = join(dataDir, "agent", "AGENTS.md");
  assert.ok(existsSync(globalFile), "the global AGENTS.md was created");
  await memory.locator(".mw-view-text.mono").waitFor({ timeout: 10_000 });
  assert.match(
    await memory.locator(".mw-view-text.mono").innerText(),
    /No rules yet/,
    "the empty AGENTS.md explains the next step",
  );
  await page.screenshot({ path: join(evidence, "245-memory-agents-created.png") });

  assert.deepEqual(errors, [], `no renderer errors: ${errors.join("\n")}`);
  console.log("ok · memory polish · cancel style · footer padding · create AGENTS.md");
} finally {
  await app.close();
}
