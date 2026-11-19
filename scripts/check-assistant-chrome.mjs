import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Intermediate assistant replies between tool calls are progress narration, not
 * answers: they get no copy button and no footer row (which used to leave a tall
 * blank band). Only the last written reply of a turn carries the chrome.
 *
 * The transcript is seeded so the text+toolCall shape is deterministic instead
 * of depending on how a model phrases its narration.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "assistant-chrome-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(evidence, { recursive: true });
const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });

const id = randomUUID();
const startedAt = new Date();
const at = startedAt.getTime();
const sessionFile = join(
  sessionDir,
  `${startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`,
);
const lines = [
  { type: "session", version: 3, id, timestamp: startedAt.toISOString(), cwd: root },
];
let parentId = null;
const push = (index, role, content, extra = {}) => {
  const entry = {
    type: "message",
    id: randomUUID().slice(0, 8),
    parentId,
    timestamp: new Date(at + index * 1000).toISOString(),
    message: { role, content, timestamp: at + index * 1000, ...extra },
  };
  lines.push(entry);
  parentId = entry.id;
};
push(0, "user", [{ type: "text", text: "Redraw the scene in two passes." }]);
push(
    1,
    "assistant",
    [
      { type: "text", text: "First pass is drawn, but the texture feels too digital." },
      { type: "toolCall", id: "call-1", name: "bash", arguments: { command: "echo step-1" } },
    ],
    { stopReason: "toolUse" },
);
push(2, "toolResult", [{ type: "text", text: "step-1\n" }], {
  toolCallId: "call-1",
  toolName: "bash",
  isError: false,
});
push(
    3,
    "assistant",
    [
      { type: "text", text: "Now redrawing the foreground as a backlit silhouette." },
      { type: "toolCall", id: "call-2", name: "bash", arguments: { command: "echo step-2" } },
    ],
    { stopReason: "toolUse" },
);
push(4, "toolResult", [{ type: "text", text: "step-2\n" }], {
  toolCallId: "call-2",
  toolName: "bash",
  isError: false,
});
push(5, "assistant", [{ type: "text", text: "STEP TWO" }], { stopReason: "stop" });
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
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [
      method,
      args,
    ]);
  await invoke("sessions:select", id);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="assistant-message"]')].some((node) =>
        node.textContent?.includes("STEP TWO"),
      ),
    undefined,
    { timeout: 30_000 },
  );

  const rows = await page.$$eval('[data-testid="assistant-message"]', (nodes) =>
    nodes.map((node) => ({
      text: node.querySelector(".markdown-body, .assistant-text")?.textContent ?? node.textContent,
      footer: node.querySelectorAll(".assistant-footer").length,
      copy: node.querySelectorAll(".assistant-actions").length,
    })),
  );
  assert(rows.length >= 2, `expected an intermediate reply, saw ${rows.length} assistant rows`);
  assert(rows.at(-1).text.includes("STEP TWO"), "the final reply closes the turn");
  for (const row of rows.slice(0, -1)) {
    assert.equal(row.footer, 0, "intermediate replies render no footer row");
    assert.equal(row.copy, 0, "intermediate replies render no copy button");
  }
  assert.equal(rows.at(-1).footer, 1, "the final reply keeps its footer");
  assert.equal(rows.at(-1).copy, 1, "the final reply keeps the copy action");
  await page.screenshot({ path: join(evidence, "122-assistant-intermediate.png") });
  console.log(`assistant chrome · ${rows.length} replies · only the final one carries actions`);
} finally {
  await app.close();
}
