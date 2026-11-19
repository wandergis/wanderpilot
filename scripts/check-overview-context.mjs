import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Guards the Overview usage card: the prompt split, remaining headroom and
 * prompt-cache hit must come from the restored session, not a static bar.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "overview-context-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });
const id = randomUUID();
const timestamp = new Date().toISOString();
const entry = (message, parentId, at) => ({
  type: "message",
  id: randomUUID().slice(0, 8),
  parentId,
  timestamp: new Date(at).toISOString(),
  message,
});
const system = entry(
  {
    role: "system",
    content: "You are a coding assistant running inside pi.",
    sections: {
      tools: "- read: read a file\n- edit: edit a file\n- bash: run a command",
      skills: "skill-creator: create a skill\nplugin-dev: develop a plugin",
      project_context: "AGENTS.md project rules and repository conventions",
    },
    timestamp: Date.now(),
  },
  null,
  Date.now() - 4_000,
);
const user = entry(
  {
    role: "user",
    content: [{ type: "text", text: "Explain the context window breakdown." }],
    timestamp: Date.now(),
  },
  system.id,
  Date.now() - 3_000,
);
const assistant = entry(
  {
    role: "assistant",
    content: [
      { type: "text", text: "The prompt is split into system, tools, skills and conversation." },
      { type: "toolCall", id: "call-read", name: "read", arguments: { path: "src/overview/usage.ts" } },
      { type: "toolCall", id: "call-bash", name: "bash", arguments: { command: "echo ok" } },
      { type: "thinking", thinking: "Check how the workbench estimates each part." },
    ],
    api: "openai-completions",
    provider: "workbench",
    model: "qoder/dfmodel",
    usage: {
      input: 1_800,
      output: 120,
      cacheRead: 18_000,
      cacheWrite: 0,
      totalTokens: 19_920,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  },
  user.id,
  Date.now() - 2_000,
);
const read = entry(
  {
    role: "toolResult",
    toolCallId: "call-read",
    toolName: "read",
    content: [{ type: "text", text: "src/overview/usage.ts\n".repeat(9_000) }],
    isError: false,
    timestamp: Date.now(),
  },
  assistant.id,
  Date.now() - 1_000,
);
const bash = entry(
  {
    role: "toolResult",
    toolCallId: "call-bash",
    toolName: "bash",
    content: [{ type: "text", text: "ok\n".repeat(200) }],
    isError: false,
    timestamp: Date.now(),
  },
  read.id,
  Date.now() - 500,
);
await writeFile(
  join(sessionDir, `${timestamp.replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`),
  `${JSON.stringify({ type: "session", version: 3, id, timestamp, cwd: root })}
${JSON.stringify(system)}
${JSON.stringify(user)}
${JSON.stringify(assistant)}
${JSON.stringify(read)}
${JSON.stringify(bash)}
`,
);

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
  await page.click('.panel-tab[data-panel="overview.environment"]');
  await page.waitForSelector('[data-pw-ui="overview"] .ov-sec[data-section="usage"].open', {
    timeout: 15_000,
  });
  await page.waitForSelector('[data-pw-ui="overview"] .ov-stack i', { timeout: 15_000 }).catch(
    async (error) => {
      const text = await page
        .locator('[data-pw-ui="overview"] .ov-sec[data-section="usage"]')
        .innerText()
        .catch(() => "");
      console.log("usage debug", text);
      throw error;
    },
  );

  const info = await page.evaluate(() => {
    const usage = document.querySelector('[data-pw-ui="overview"] .ov-sec[data-section="usage"]');
    return {
      text: usage?.innerText ?? "",
      segments: [...usage.querySelectorAll(".ov-stack i")].map((node) => ({
        cls: node.className,
        width: node.style.width,
      })),
      legs: [...usage.querySelectorAll(".ov-leg")].map((node) => node.textContent?.trim() ?? ""),
      cache: usage.querySelector(".ov-cache-h b")?.textContent ?? "",
      health: usage.querySelector(".ov-health")?.textContent ?? "",
    };
  });
  assert.match(info.text, /提示词缓存/, "the card shows the prompt cache");
  assert.match(info.text, /剩余空间/, "the card shows remaining headroom");
  assert.match(info.text, /工具结果/, "tool outputs are a category");
  assert.match(info.text, /文件/, "read results are a category");
  assert.match(info.text, /会话内容/, "conversation is a category");
  assert.match(info.text, /记忆/, "project context is counted as memory");
  const metrics = await page.evaluate(() =>
    [...document.querySelectorAll('[data-pw-ui="overview"] .ov-metric')].map((node) =>
      node.textContent?.trim(),
    ),
  );
  assert.deepEqual(metrics, ["1轮次", "2工具调用", "19.9K累计 tokens", "$0.00费用"]);
  assert(info.segments.length >= 4, `the stack has per-part segments (${info.segments.length})`);
  assert(
    info.segments.some((segment) => segment.cls === "p-free"),
    "the stack keeps a free tail for the rest of the window",
  );
  const usedShare = info.segments
    .filter((segment) => segment.cls !== "p-free")
    .reduce((sum, segment) => sum + Number.parseFloat(segment.width), 0);
  assert(usedShare < 100, `used segments stop before the full width (${usedShare.toFixed(1)}%)`);
  assert(
    usedShare > 20 && usedShare < 30,
    `the bar fills roughly a quarter of the window (${usedShare.toFixed(1)}%)`,
  );
  assert.match(info.text, /剩 15\dK/, "the header states the remaining room in tokens");
  assert.doesNotMatch(info.text, /已用 /, "the old percent-only line is gone");
  assert(info.cache === "91%", `cache hit is 91% (got ${info.cache})`);
  assert.equal(info.health, "健康", "an 8% window is healthy");
  await page.screenshot({ path: join(evidence, "233-overview-context-usage.png") });
  console.log(
    `usage · ${info.legs.join(" / ")} · cache ${info.cache} · ${info.health} · ${metrics.join(" / ")}`,
  );
} finally {
  await app.close();
}
