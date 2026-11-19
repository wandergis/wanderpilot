import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Guards the session menu export destination and path copy: the export must
 * land in the folder chosen through the save dialog (here forced by
 * `PI_WORKBENCH_EXPORT_DIR`), and "Copy session path" must put the real
 * transcript path on the clipboard.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "session-export-data");
const exportDir = join(dataDir, "chosen-exports");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(exportDir, { recursive: true });
await mkdir(evidence, { recursive: true });

const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });
const id = randomUUID();
const title = "Export destination check";
const timestamp = new Date().toISOString();
const header = { type: "session", version: 3, id, timestamp, cwd: root };
const prompt = {
  type: "message",
  id: randomUUID().slice(0, 8),
  parentId: null,
  timestamp,
  message: {
    role: "user",
    content: [{ type: "text", text: title }],
    timestamp: Date.now(),
  },
};
await writeFile(
  join(sessionDir, `${timestamp.replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`),
  `${JSON.stringify(header)}\n${JSON.stringify(prompt)}\n`,
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_EXPORT_DIR: exportDir,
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

  await invoke("sessions:select", id);
  const session = (await invoke("sessions:list")).find((entry) => entry.id === id);
  assert(session?.path, "the seeded session exposes its transcript path");

  const row = page
    .locator('[data-pw-ui="sessions"] .s-item')
    .filter({ hasText: title })
    .first();
  await row.waitFor({ timeout: 15_000 });
  await row.hover();
  await row.locator('[data-action="more"]').click();
  await page.waitForSelector('[data-pw-ui="sessions"] .s-menu', { timeout: 5_000 });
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
  const exported = (await readdir(exportDir)).filter((name) => name.endsWith(".md"));
  assert.equal(exported.length, 1, `one Markdown file lands in the chosen folder (${exported})`);
  assert(exported[0].startsWith("export-destination-check"), `file is slugged (${exported[0]})`);
  const markdown = await readFile(join(exportDir, exported[0]), "utf8");
  assert(markdown.includes(title), "the exported Markdown carries the first prompt");

  await row.hover();
  await row.locator('[data-action="more"]').click();
  await page.waitForSelector('[data-pw-ui="sessions"] .s-menu', { timeout: 5_000 });
  await page
    .locator('[data-pw-ui="sessions"] .s-menu-item', { hasText: "Copy session path" })
    .click();
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll(".toast")].some((node) =>
        node.textContent?.includes("Session path copied"),
      ),
    undefined,
    { timeout: 10_000 },
  );
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(copied, session.path, "the clipboard holds the session transcript path");
  await page.screenshot({ path: join(evidence, "232-session-export-path.png") });
  console.log(`export path · ${join(exportDir, exported[0])}`);
  console.log(`copied path · ${copied}`);
} finally {
  await app.close();
}
