import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Dragging the side panels wide must not crush the conversation. The chat
 * column keeps a readable floor and the inspector yields first.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "chat-min-width");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify(
    {
      language: "en",
      layout: {
        sidebarWidth: 420,
        inspectorWidth: 680,
        sidebarCollapsed: false,
        inspectorVisible: true,
      },
    },
    null,
    2,
  )}\n`,
);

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

const boxes = (page) =>
  page.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { x: box.x, width: box.width, right: box.right };
    };
    return {
      viewport: window.innerWidth,
      sidebar: rect(".workspace > .sidebar"),
      chat: rect(".workspace > .chat"),
      inspector: rect(".workspace > .inspector"),
      scrollWidth: document.documentElement.scrollWidth,
    };
  });

try {
  const page = await app.firstWindow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  const resizeWindow = (width, height = 900) =>
    app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h),
      [width, height],
    );

  const measure = async (width, sidebarFolded, inspectorHidden) => {
    await resizeWindow(width, width === 900 ? 680 : 900);
    await page.waitForFunction(
      ([expectedWidth, folded, hidden]) => {
        if (window.innerWidth !== expectedWidth) return false;
        const workspace = document.querySelector(".workspace");
        return (
          workspace?.classList.contains("sidebar-collapsed") === folded &&
          workspace?.classList.contains("no-inspector") === hidden
        );
      },
      [width, sidebarFolded, inspectorHidden],
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () =>
        (document.querySelector(".workspace > .chat")?.getBoundingClientRect().width ?? 0) >=
          379.5 && document.documentElement.scrollWidth <= window.innerWidth,
      undefined,
      { timeout: 10_000 },
    );
    const layout = await boxes(page);
    const label = `${width}px${sidebarFolded ? " sidebar-folded" : ""}${
      inspectorHidden ? " inspector-folded" : ""
    }`;
    assert.ok(layout.chat, `${label}: the conversation column is visible`);
    assert.ok(layout.chat.width >= 379.5, `${label}: chat ${layout.chat.width}px >= 380`);
    assert.ok(
      layout.scrollWidth <= layout.viewport,
      `${label}: no horizontal overflow (${layout.scrollWidth} > ${layout.viewport})`,
    );
    if (!sidebarFolded) {
      assert.ok(layout.sidebar.width >= 200, `${label}: sidebar ${layout.sidebar.width}px >= 200`);
    }
    if (!inspectorHidden) {
      assert.ok(
        layout.inspector.width >= 280,
        `${label}: inspector ${layout.inspector.width}px >= 280`,
      );
      assert.ok(
        layout.chat.right <= layout.inspector.x + 1,
        `${label}: the conversation never sits under the inspector`,
      );
    }
    return { label, ...layout };
  };

  const matrix = [];
  for (const [width, folded, hidden] of [
    [1440, false, false],
    [1200, false, false],
    [1121, false, false],
    [1120, true, false],
    [1100, true, false],
    [1041, true, false],
    [1040, true, true],
    [900, true, true],
    [1040, true, true],
    [1100, true, false],
    [1120, true, false],
    [1200, false, false],
    [1440, false, false],
  ]) {
    matrix.push(await measure(width, folded, hidden));
  }

  // The reported layout: 1128 px with both panels dragged wide.
  const wide = await measure(1128, false, false);
  await page.screenshot({
    path: join(evidence, "190-chat-min-width.png"),
    animations: "disabled",
  });

  const drag = async (selector, deltaX) => {
    const box = await page.locator(selector).boundingBox();
    const startX = box.x + box.width / 2;
    const target = Math.min(
      wide.viewport - 70,
      Math.max(70, startX + deltaX),
    );
    await page.mouse.move(startX, box.y + 220);
    await page.mouse.down();
    await page.mouse.move(target, box.y + 220, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    return boxes(page);
  };

  // Shrink the inspector to its floor, then let the sidebar take the room.
  const inspectorShrunk = await drag('[data-testid="inspector-resizer"]', 700);
  assert.ok(
    inspectorShrunk.inspector.width <= 281,
    `inspector stops at 280 px (${inspectorShrunk.inspector.width}px)`,
  );
  assert.ok(
    inspectorShrunk.chat.width >= 379.5,
    `shrunk inspector keeps the chat floor (${inspectorShrunk.chat.width}px)`,
  );
  const sidebarGrown = await drag('[data-testid="sidebar-resizer"]', 700);
  assert.ok(
    sidebarGrown.sidebar.width >= inspectorShrunk.sidebar.width &&
      sidebarGrown.sidebar.width <= 385,
    `sidebar stays at its own viewport ceiling (${sidebarGrown.sidebar.width}px)`,
  );
  assert.ok(
    sidebarGrown.chat.width >= 379.5,
    `grown sidebar keeps the chat floor (${sidebarGrown.chat.width}px)`,
  );
  assert.ok(
    sidebarGrown.scrollWidth <= sidebarGrown.viewport,
    "sidebar drag does not overflow the shell",
  );

  // Now shrink the sidebar and let the inspector take the room back.
  const sidebarShrunk = await drag('[data-testid="sidebar-resizer"]', -700);
  assert.ok(
    sidebarShrunk.sidebar.width <= 201,
    `sidebar stops at 200 px (${sidebarShrunk.sidebar.width}px)`,
  );
  const inspectorGrown = await drag('[data-testid="inspector-resizer"]', -700);
  assert.ok(
    inspectorGrown.inspector.width > sidebarShrunk.inspector.width + 20,
    `inspector grows after the sidebar yields (${sidebarShrunk.inspector.width} → ${inspectorGrown.inspector.width})`,
  );
  assert.ok(
    inspectorGrown.chat.width >= 379.5,
    `grown inspector keeps the chat floor (${inspectorGrown.chat.width}px)`,
  );
  assert.ok(
    inspectorGrown.scrollWidth <= inspectorGrown.viewport,
    "inspector drag does not overflow the shell",
  );

  // Hiding the inspector gives the conversation the freed width; restoring it
  // returns to the fitted layout instead of overflowing.
  const chatBeforeHide = inspectorGrown.chat.width;
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(150);
  const hidden = await boxes(page);
  assert.ok(
    hidden.chat.width > chatBeforeHide,
    `hiding the inspector widens the chat (${chatBeforeHide} → ${hidden.chat.width})`,
  );
  assert.ok(
    hidden.scrollWidth <= hidden.viewport,
    "the hidden layout does not overflow the shell",
  );
  await page.locator('[data-testid="inspector-toggle"]').click();
  await page.waitForFunction(
    () => !document.querySelector(".workspace")?.classList.contains("no-inspector"),
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(150);
  const restored = await boxes(page);
  assert.ok(
    restored.chat.width >= 379.5,
    `restoring the inspector keeps the chat floor (${restored.chat.width}px)`,
  );
  assert.ok(
    restored.scrollWidth <= restored.viewport,
    "the restored layout does not overflow the shell",
  );

  // Island mode adds padding and grid gaps; they count against the same floor.
  await invoke("settings:set", { layout: { islands: true } });
  await page.waitForFunction(
    () => document.querySelector(".workspace")?.classList.contains("islands"),
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () =>
      (document.querySelector(".workspace > .chat")?.getBoundingClientRect().width ?? 0) >=
        379.5 && document.documentElement.scrollWidth <= window.innerWidth,
    undefined,
    { timeout: 10_000 },
  );
  const islandsLayout = await boxes(page);
  assert.ok(
    islandsLayout.chat.width >= 379.5,
    `island mode keeps the chat floor (${islandsLayout.chat.width}px)`,
  );
  assert.ok(
    islandsLayout.scrollWidth <= islandsLayout.viewport,
    `island mode does not overflow (${islandsLayout.scrollWidth} > ${islandsLayout.viewport})`,
  );
  await page.screenshot({
    path: join(evidence, "191-chat-min-width-islands.png"),
    animations: "disabled",
  });

  console.log("CHAT MIN WIDTH PASS", {
    matrix: matrix.map((entry) => ({
      label: entry.label,
      sidebar: entry.sidebar.width,
      chat: entry.chat.width,
      inspector: entry.inspector.width,
    })),
    wide,
    inspectorShrunk,
    sidebarGrown,
    sidebarShrunk,
    inspectorGrown,
    hidden,
    restored,
    islandsLayout,
  });
  console.log("[shot] docs/evidence/190-chat-min-width.png");
  console.log("[shot] docs/evidence/191-chat-min-width-islands.png");
} finally {
  await app.close();
}
