/**
 * A capture that the agent reads back must render once: the read card owns the
 * image, the browser_screenshot row disappears.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "browser-shot-dedupe");
await rm(dataDir, { recursive: true, force: true });
const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });

const id = randomUUID();
const startedAt = new Date();
const at = startedAt.getTime();
const shotName = "browser-2026-11-17T08-07-59-242Z.png";
const shotPath = join(root, ".workbench", "browser-shots", shotName);
const pixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const sessionFile = join(
  sessionDir,
  `${startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`,
);
const lines = [{ type: "session", version: 3, id, timestamp: startedAt.toISOString(), cwd: root }];
let parentId = null;
const push = (index, role, content, extra = {}) => {
  const entry = {
    type: "message",
    id: randomUUID().slice(0, 8),
    parentId,
    timestamp: new Date(at + index * 1000).toISOString(),
    message: { role, content, timestamp: at + index * 1000, ...extra },
  };
  parentId = entry.id;
  lines.push(entry);
};

push(1, "user", [{ type: "text", text: "Take a screenshot and inspect it." }]);
push(2, "assistant", [
  { type: "toolCall", id: "call-shot", name: "browser_screenshot", arguments: {} },
]);
push(3, "toolResult", [{ type: "text", text: `Saved screenshot to ${shotPath}` }], {
  toolCallId: "call-shot",
  toolName: "browser_screenshot",
  isError: false,
  details: { workbenchShot: { path: shotPath, bytes: 900 } },
});
push(4, "assistant", [
  { type: "toolCall", id: "call-read", name: "read", arguments: { path: shotPath } },
]);
push(5, "toolResult", [
  { type: "text", text: "Read image file [image/png]" },
  { type: "image", data: pixel },
], {
  toolCallId: "call-read",
  toolName: "read",
  isError: false,
});
push(6, "assistant", [{ type: "text", text: "The capture looks correct." }], { stopReason: "stop" });
await writeFile(sessionFile, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: root,
    PI_WORKBENCH_NATIVE: "off",
    OPENAI_BASE_URL: "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: "magpie",
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [method, args]);
  await invoke("sessions:select", id);
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) => node.textContent?.includes("looks correct")),
    undefined,
    { timeout: 30_000 },
  );
  const runHead = page.locator('[data-testid="tool-run-head"]').first();
  if (await runHead.count()) await runHead.click();
  await page.waitForTimeout(400);
  const counts = await page.evaluate(
    ({ name }) => ({
      captureCards: document.querySelectorAll('[data-testid="browser-shot"]').length,
      imageViewers: document.querySelectorAll('[data-testid="tool-images"] img').length,
      rowsWithName: [...document.querySelectorAll(".tool-head, .run-step")].filter((node) => node.textContent?.includes(name)).length,
      readRows: [...document.querySelectorAll(".tool-head")].filter((node) => node.textContent?.includes("read")).length,
    }),
    { name: shotName },
  );
  await page.locator(".tool-head", { hasText: shotName }).first().click();
  await page.waitForTimeout(300);
  const imageViewers = await page.locator('[data-testid="tool-images"] img').count();
  await page.screenshot({ path: join(root, "docs", "evidence", "183-browser-shot-dedupe.png") });
  console.log(JSON.stringify({ counts: { ...counts, imageViewers } }));
  const ok = counts.captureCards === 0 && counts.rowsWithName === 1 && counts.readRows === 1 && imageViewers === 1;
  if (!ok) {
    console.error("the capture is still rendered twice");
    process.exitCode = 1;
  }
} finally {
  await app.close();
}
