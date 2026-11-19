import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "sessions-sidebar-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });

const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });
const seeded = [];
for (const [index, name] of [
  "Sidebar row density",
  "Hover action layout",
  "Running status rail",
  "Quarterly infrastructure migration checklist for the data platform",
  "Notes",
].entries()) {
  const id = randomUUID();
  const timestamp = new Date(Date.now() - index * 60_000).toISOString();
  const header = { type: "session", version: 3, id, timestamp, cwd: root };
  const prompt = {
    type: "message",
    id: randomUUID().slice(0, 8),
    parentId: null,
    timestamp,
    message: {
      role: "user",
      content: [{ type: "text", text: name }],
      timestamp: Date.now() - index * 60_000,
    },
  };
  await writeFile(
    join(sessionDir, `${timestamp.replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`),
    `${JSON.stringify(header)}\n${JSON.stringify(prompt)}\n`,
  );
  seeded.push({ id, name });
}

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_EXPORT_DIR: join(dataDir, "exports"),
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await invoke("sessions:pin", seeded[0].id, true);
  await invoke("sessions:select", seeded[0].id);

  const rows = page.locator('[data-pw-ui="sessions"] .s-item');
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="sessions"] .s-item').length >= 3,
    undefined,
    { timeout: 15_000 },
  );
  // Icon buttons must not inherit the UA button padding: a grid/flex cell that
  // overflows its content box aligns to the start edge, which reads as an
  // off-centre glyph.
  const iconOffsets = await page.evaluate(() =>
    [
      ['[data-pw-ui="sessions-actions"] .a-history', "history"],
    ].map(([selector, name]) => {
      const node = document.querySelector(selector);
      const icon = node?.querySelector("svg");
      if (!node || !icon) return { name, offset: Number.NaN, padding: "" };
      const box = node.getBoundingClientRect();
      const glyph = icon.getBoundingClientRect();
      return {
        name,
        offset: Math.max(
          Math.abs(glyph.x + glyph.width / 2 - (box.x + box.width / 2)),
          Math.abs(glyph.y + glyph.height / 2 - (box.y + box.height / 2)),
        ),
        padding: getComputedStyle(node).padding,
      };
    }),
  );
  for (const { name, offset, padding } of iconOffsets) {
    assert(
      Number.isFinite(offset) && offset <= 0.5,
      `${name} icon is centred in its button (offset ${offset}px, padding ${padding})`,
    );
  }
  console.log(`icon buttons · centred (max offset ${Math.max(...iconOffsets.map((i) => i.offset)).toFixed(2)}px)`);

  const row = page
    .locator('[data-pw-ui="sessions"] .s-item')
    .filter({ hasText: "Sidebar row density" })
    .first();
  await row.hover();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-pw-ui="sessions"] .s-item')].some(
        (node) =>
          node.textContent?.includes("Sidebar row density") &&
          getComputedStyle(node.querySelector(".s-actions")).opacity === "1",
      ),
    undefined,
    { timeout: 5_000 },
  ).catch(async (error) => {
    const state = await row.evaluate((node) => ({
      hovered: node.matches(":hover"),
      opacity: getComputedStyle(node.querySelector(".s-actions")).opacity,
      visibility: getComputedStyle(node.querySelector(".s-actions")).visibility,
      text: node.textContent?.slice(0, 40),
    }));
    console.log("hover debug", state);
    throw error;
  });

  assert.equal(
    await page.locator('[data-pw-ui="sessions"] .s-preview').count(),
    0,
    "session rows no longer render a preview line",
  );
  const box = await row.evaluate((node) => {
    const actions = node.querySelector(".s-actions");
    const name = node.querySelector(".s-name");
    const rect = node.getBoundingClientRect();
    const actionRect = actions?.getBoundingClientRect();
    const nameRect = name?.getBoundingClientRect();
    // The row reserves a fixed right column for the action strip; the title
    // clips at the name box edge, so no hover-time layout shift is involved.
    const gutter = parseFloat(getComputedStyle(node).paddingRight);
    return {
      height: rect.height,
      right: actionRect ? rect.right - actionRect.right : Number.NaN,
      top: actionRect?.top ?? 0,
      bottom: actionRect?.bottom ?? 0,
      rowBottom: rect.bottom,
      opacity: actions ? getComputedStyle(actions).opacity : "",
      actionsWidth: actionRect?.width ?? 0,
      titleGutter: gutter,
      titleClipRight: nameRect?.right ?? 0,
      actionsLeft: actionRect?.left ?? 0,
      nameWidth: nameRect?.width ?? 0,
    };
  });
  assert(box.height >= 36 && box.height <= 52, `row height ${box.height}`);
  assert(box.opacity === "1", "hover reveals the action strip");
  assert(
    box.titleGutter >= box.actionsWidth,
    `title gutter ${box.titleGutter}px covers the ${box.actionsWidth}px action strip`,
  );
  assert(
    box.actionsLeft - box.titleClipRight >= 8,
    `title clips ${box.actionsLeft - box.titleClipRight}px before the actions`,
  );
  assert(box.right >= 0 && box.right <= 8, `actions right gap ${box.right}`);
  assert(box.top >= 0 && box.bottom <= box.rowBottom, "actions stay inside the row");
  // The gutter is hover-only: at rest no empty column is reserved for icons.
  await page.mouse.move(2, 2);
  await page.waitForTimeout(160);
  const restGutter = await row.evaluate((node) => parseFloat(getComputedStyle(node).paddingRight));
  assert(
    restGutter <= 12,
    `at rest the row reserves no action gutter (${restGutter}px)`,
  );
  // The selected row must stay visible at rest; github-light used to paint it
  // with the same value as the sidebar, so it read as "nothing selected".
  const rowTints = await page.evaluate(() => {
    const items = [...document.querySelectorAll('[data-pw-ui="sessions"] .s-item:not(.foreign)')];
    const active = items.find((node) => node.classList.contains("active"));
    const idle = items.find((node) => !node.classList.contains("active"));
    return {
      active: active ? getComputedStyle(active).backgroundColor : "",
      idle: idle ? getComputedStyle(idle).backgroundColor : "",
    };
  });
  assert(rowTints.active && rowTints.idle, "the list paints both an active and an idle row");
  assert.notEqual(
    rowTints.active,
    rowTints.idle,
    `the selected row is tinted apart from idle rows (${rowTints.active} vs ${rowTints.idle})`,
  );
  await page.screenshot({ path: join(evidence, "68-session-rows.png") });
  await row.hover();
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(evidence, "68b-session-icon-hover.png") });

  // Truncated titles scroll on hover so the tail stays reachable without a tooltip.
  const longRow = page
    .locator('[data-pw-ui="sessions"] .s-item')
    .filter({ hasText: "Quarterly infrastructure migration" })
    .first();
  await longRow.hover();
  await page.waitForTimeout(420);
  const marquee = await longRow.locator(".s-name").evaluate((node) => ({
    state: node.dataset.marquee ?? "",
    shift: node.style.getPropertyValue("--s-marquee-shift"),
    duration: getComputedStyle(node).animationDuration,
    ellipsis: getComputedStyle(node).textOverflow,
    hovered: node.closest(".s-item")?.matches(":hover") ?? false,
    animation: getComputedStyle(node).animationName,
  }));
  assert.equal(marquee.state, "true", "truncated titles opt into the marquee");
  assert.match(marquee.shift, /^-\d/, `hovered label scrolls (${marquee.shift})`);
  assert.equal(
    marquee.ellipsis,
    "clip",
    `hovered label drops the ellipsis while scrolling (${JSON.stringify(marquee)})`,
  );
  const indent = () =>
    longRow.locator(".s-name").evaluate((node) => parseFloat(getComputedStyle(node).textIndent) || 0);
  const firstIndent = await indent();
  await page.waitForTimeout(300);
  assert.notEqual(await indent(), firstIndent, "label offsets while hovered");
  // Constant speed regardless of distance: derive it from the computed
  // distance and duration instead of sampling mid-animation (alternate
  // direction makes a timed sample flaky near the turnaround).
  const shiftPx = Math.abs(parseFloat(marquee.shift));
  const durationS = parseFloat(marquee.duration);
  const speed = shiftPx / durationS;
  assert(
    speed >= 32 && speed <= 52,
    `marquee keeps a steady ~42px/s (measured ${speed.toFixed(0)}px/s)`,
  );
  await page.screenshot({ path: join(evidence, "68c-session-marquee.png") });
  const shortRow = page
    .locator('[data-pw-ui="sessions"] .s-item')
    .filter({ hasText: "Notes" })
    .first();
  await shortRow.hover();
  await page.waitForTimeout(200);
  assert.equal(
    await shortRow.locator(".s-name").evaluate((node) => node.dataset.marquee ?? ""),
    "",
    "short titles never start a marquee",
  );
  const shortBox = await shortRow.evaluate((node) => ({
    needsRoom: node.classList.contains("needs-room"),
    gutter: parseFloat(getComputedStyle(node).paddingRight),
    name: node.querySelector(".s-name")?.textContent,
    scrollWidth: node.querySelector(".s-name")?.scrollWidth,
    clientWidth: node.querySelector(".s-name")?.clientWidth,
  }));
  assert.equal(
    shortBox.needsRoom,
    false,
    `short titles keep the full row (${JSON.stringify(shortBox)})`,
  );
  assert(
    shortBox.gutter <= 12,
    `short titles never give up a hover gutter (${shortBox.gutter}px)`,
  );

  console.log(
    `rows · ${await rows.count()} sessions · row ${box.height}px · title gutter ${box.titleGutter}px vs actions ${box.actionsWidth}px`,
  );

  await row.hover();
  await row.locator('[data-action="more"]').click();
  await page.waitForSelector('[data-pw-ui="sessions"] .s-menu', { timeout: 5_000 });
  const labels = await page
    .locator('[data-pw-ui="sessions"] .s-menu-item span')
    .allInnerTexts();
  assert.deepEqual(labels, [
    "Rename session",
    "Export as Markdown",
    "Copy session path",
    "Delete session",
  ]);
  await page.screenshot({ path: join(evidence, "69-session-more-menu.png") });
  console.log(`more menu · ${labels.join(" / ")}`);
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => !document.querySelector('[data-pw-ui="sessions"] .s-menu'),
    undefined,
    { timeout: 5_000 },
  );

  await row.hover();
  await row.locator('[data-action="more"]').click();
  await page
    .locator('[data-pw-ui="sessions"] .s-menu-item', { hasText: "Rename session" })
    .click();
  const input = row.locator(".s-rename");
  await input.fill("Renamed from menu");
  await input.press("Enter");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-pw-ui="sessions"] .s-name')].some(
        (node) => node.textContent === "Renamed from menu",
      ),
    undefined,
    { timeout: 10_000 },
  );

  const renamed = page
    .locator('[data-pw-ui="sessions"] .s-item')
    .filter({ hasText: "Renamed from menu" })
    .first();
  await renamed.hover();
  await renamed.locator('[data-action="more"]').click();
  await page
    .locator('[data-pw-ui="sessions"] .s-menu-item', { hasText: "Export as Markdown" })
    .click();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".toast")].some((node) =>
        node.textContent?.startsWith("Exported to"),
      ),
    undefined,
    { timeout: 10_000 },
  );
  const exports = (await readdir(join(dataDir, "exports"))).filter((name) => name.endsWith(".md"));
  assert(exports.length > 0, "export through the menu writes a Markdown file");

  await renamed.hover();
  await renamed.locator('[data-action="archive"]').click();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('[data-pw-ui="sessions"] .s-name')].some(
        (node) => node.textContent === "Renamed from menu",
      ),
    undefined,
    { timeout: 10_000 },
  );
  assert(
    await page.locator('[data-pw-ui="sessions"] [data-action="toggle-archived"]').count(),
    "archived session is hidden behind the count toggle",
  );
  console.log("rename / export / archive through the menu passed");
} finally {
  await app.close();
}
