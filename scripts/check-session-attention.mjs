import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Guards the background-turn attention marker: a finished conversation gets a
 * row dot (and a project count while collapsed), and opening it clears both.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "session-attention-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });
const seeded = [];
for (const [index, name] of ["Watching this one", "Finished elsewhere"].entries()) {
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
  await invoke("sessions:select", seeded[0].id);
  const row = page.locator(`[data-pw-ui="sessions"] .s-item[data-session-id="${seeded[1].id}"]`);
  await row.waitFor({ timeout: 15_000 });

  const attention = (kind) =>
    page.evaluate(
      ({ sessionId, kind }) =>
        window.dispatchEvent(
          new CustomEvent("workbench:attention", {
            detail: { sessionId, kind },
          }),
        ),
      { sessionId: seeded[1].id, kind },
    );

  await attention("done");
  await row.locator(".s-attention.done").waitFor({ timeout: 5_000 });
  const projectBadge = page.locator('[data-pw-ui="sessions"] .s-project-attention.done');
  await projectBadge.waitFor({ timeout: 5_000 });
  assert.equal((await projectBadge.innerText()).trim(), "1", "the project counts the finished row");
  const tooltip = await row.locator(".s-attention").getAttribute("title");
  assert.match(tooltip ?? "", /后台完成/, "the dot explains why it is there");
  await page.screenshot({ path: join(evidence, "234-session-attention.png") });

  await attention("error");
  await row.locator(".s-attention.error").waitFor({ timeout: 5_000 });
  assert.equal(
    await page.locator('[data-pw-ui="sessions"] .s-project-attention.error').count(),
    1,
    "an errored background turn tints the project count",
  );

  await row.click();
  await page.waitForSelector(`[data-pw-ui="sessions"] .s-item.active[data-session-id="${seeded[1].id}"]`, {
    timeout: 15_000,
  });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="sessions"] .s-attention').length === 0,
    undefined,
    { timeout: 10_000 },
  );
  assert.equal(
    await page.locator('[data-pw-ui="sessions"] .s-project-attention').count(),
    0,
    "opening the conversation clears the project marker",
  );
  console.log("attention · done/error row dots and project count cleared on open");
} finally {
  await app.close();
}
