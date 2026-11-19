import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * The right inspector follows the active conversation: artifacts, preview tabs
 * and browser tabs belong to a Pi session instead of leaking across switches.
 * Git and terminal PTYs stay workspace-scoped on purpose.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "session-inspector");
await rm(dataDir, { recursive: true, force: true });
const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });

const seedSession = async (id, prompt, at) => {
  const startedAt = new Date(at);
  const lines = [
    { type: "session", version: 3, id, timestamp: startedAt.toISOString(), cwd: root },
    {
      type: "message",
      id: randomUUID().slice(0, 8),
      parentId: null,
      timestamp: new Date(at + 1000).toISOString(),
      message: {
        role: "user",
        content: [{ type: "text", text: prompt }],
        timestamp: at + 1000,
      },
    },
    {
      type: "message",
      id: randomUUID().slice(0, 8),
      parentId: null,
      timestamp: new Date(at + 2000).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Ready." }],
        stopReason: "stop",
        timestamp: at + 2000,
        usage: {},
      },
    },
  ];
  const file = `${startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`;
  await writeFile(
    join(sessionDir, file),
    `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
  );
};

const at = Date.now();
const firstId = randomUUID();
const secondId = randomUUID();
await seedSession(firstId, "Session A workspace", at - 60_000);
await seedSession(secondId, "Session B workspace", at - 30_000);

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
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);

  await invoke("sessions:select", firstId);
  const first = { id: firstId };

  await invoke("commands:invoke", "files.open", join(root, "README.md"));
  await page.waitForFunction(
    () => document.querySelector(".f-preview-name")?.textContent?.includes("README.md"),
    undefined,
    { timeout: 30_000 },
  );
  const readmeArtifacts = Number(
    await page.locator('[data-count="artifacts"]').textContent(),
  );
  assert.ok(readmeArtifacts > 0, "opened file lands in this session's artifacts");

  await invoke("commands:invoke", "browser.open", "https://example.com");
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.com/",
    undefined,
    { timeout: 30_000 },
  );

  await invoke("sessions:select", secondId);
  const second = { id: secondId };

  await page.waitForFunction(
    () =>
      document.querySelector(".f-preview-name") === null &&
      document.querySelector('[data-count="artifacts"]')?.textContent === "0",
    undefined,
    { timeout: 30_000 },
  );
  assert.equal(
    await page.locator('[data-role="address"]').inputValue(),
    "",
    "browser starts blank in the new session",
  );

  await invoke("commands:invoke", "files.open", join(root, "docs", "architecture.md"));
  await page.waitForFunction(
    () => document.querySelector(".f-preview-name")?.textContent?.includes("architecture.md"),
    undefined,
    { timeout: 30_000 },
  );
  await invoke("commands:invoke", "browser.open", "https://example.org");
  await page.waitForFunction(
    () => document.querySelector('[data-role="address"]')?.value === "https://example.org/",
    undefined,
    { timeout: 30_000 },
  );

  await invoke("sessions:select", first.id);
  await page.waitForFunction(
    () => document.querySelector(".f-preview-name")?.textContent?.includes("README.md"),
    undefined,
    { timeout: 30_000 },
  );
  assert.equal(
    await page.locator('[data-role="address"]').inputValue(),
    "https://example.com/",
    "first session's browser tab comes back",
  );

  await invoke("sessions:select", second.id);
  await page.waitForFunction(
    () =>
      document.querySelector(".f-preview-name")?.textContent?.includes("architecture.md"),
    undefined,
    { timeout: 30_000 },
  );
  assert.equal(
    await page.locator('[data-role="address"]').inputValue(),
    "https://example.org/",
    "second session keeps its own browser tab",
  );

  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("workbench:panel-focus", { detail: { panel: "files.inspector" } }),
    ),
  );
  await page.waitForTimeout(300);
  await page.screenshot({
    path: join(root, "docs", "evidence", "128-session-inspector.png"),
    animations: "disabled",
  });
  console.log("session inspector · artifacts and previews follow the active session");
  console.log("session inspector · browser tabs restore per session");
  console.log("[shot] docs/evidence/128-session-inspector.png");
} finally {
  await app.close();
}
