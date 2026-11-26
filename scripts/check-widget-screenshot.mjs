/**
 * Widget screenshot must contain the whole document, not just the visible
 * iframe slice, and must not include the scrollbar gutter.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "widget-shot-check");
await rm(dataDir, { recursive: true, force: true });
const sessionDir = join(dataDir, "sessions");
await mkdir(sessionDir, { recursive: true });

const code = `<section style="height:600px;background:linear-gradient(160deg,#1e293b,#0f172a);color:#e2e8f0;padding:24px">
  <h2>Section one</h2><p>This block is visible in the inline card.</p></section>
<section style="height:600px;background:linear-gradient(160deg,#0f766e,#042f2e);color:#ccfbf1;padding:24px">
  <h2>Section two</h2><p>This block lives below the fold.</p></section>
<section style="height:600px;background:linear-gradient(160deg,#7c2d12,#431407);color:#ffedd5;padding:24px">
  <h2>Section three</h2><p>Still part of the same widget.</p></section>
<canvas id="tail" width="640" height="160" style="display:block;width:100%;height:160px"></canvas>
<script>const ctx=document.getElementById('tail').getContext('2d');ctx.fillStyle='#f97316';ctx.fillRect(0,0,640,160);ctx.fillStyle='#fff';ctx.font='28px sans-serif';ctx.fillText('CANVAS TAIL', 24, 90);</script>`;

const id = randomUUID();
const startedAt = new Date();
const at = startedAt.getTime();
const sessionFile = join(
  sessionDir,
  `${startedAt.toISOString().replaceAll(":", "-").replaceAll(".", "-")}_${id}.jsonl`,
);
const lines = [{ type: "session", version: 3, id, timestamp: startedAt.toISOString(), cwd: root }];
let parentId = null;
const push = (index, role, content, extra = {}) => {
  const entry = { type: "message", id: randomUUID().slice(0, 8), parentId, timestamp: new Date(at + index * 1000).toISOString(), message: { role, content, timestamp: at + index * 1000, ...extra } };
  parentId = entry.id;
  lines.push(entry);
};
push(1, "user", [{ type: "text", text: "Render a tall widget." }]);
push(2, "assistant", [{ type: "toolCall", id: "call-widget", name: "show_widget", arguments: { title: "Tall widget", widget_code: code } }]);
push(3, "toolResult", [{ type: "text", text: "Widget rendered: Tall widget" }], {
  toolCallId: "call-widget",
  toolName: "show_widget",
  isError: false,
  details: { workbenchWidget: { title: "Tall widget", code } },
});
push(4, "assistant", [{ type: "text", text: "Widget ready." }], { stopReason: "stop" });
await writeFile(sessionFile, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: { ...process.env, WANDERPILOT_DATA_DIR: await seedProviders(dataDir), WANDERPILOT_CWD: root, WANDERPILOT_NATIVE: "off", OPENAI_API_KEY: "magpie", OPENAI_BASE_URL: "http://127.0.0.1:3425/v1" },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const invoke = (method, ...args) =>
    page.evaluate(([name, params]) => window.workbenchBridge.invoke(name, ...params), [method, args]);
  await invoke("sessions:select", id);
  await page.waitForSelector('[data-testid="widget-card"]', { timeout: 30_000 });
  await page.waitForSelector('[data-testid="widget-screenshot"]:not([disabled])', { timeout: 30_000 });
  await page.waitForTimeout(1500);
  // The check reads the clipboard, so drop any image the user copied earlier.
  await app.evaluate(({ clipboard }) => clipboard.clear());
  const frameSize = await page.evaluate(() => {
    const frame = document.querySelector(".widget-frame");
    return { width: Math.round(frame.getBoundingClientRect().width), height: Math.round(frame.getBoundingClientRect().height) };
  });
  await page.click('[data-testid="widget-screenshot"]');
  let shot;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await page.waitForTimeout(250);
    shot = await app.evaluate(({ clipboard }) => {
      const image = clipboard.readImage();
      if (image.isEmpty()) return undefined;
      const size = image.getSize();
      return { size, png: image.toPNG().toString("base64") };
    });
    if (shot && shot.size.height > frameSize.height * 2 + 200) break;
  }
  if (!shot) throw new Error("clipboard did not receive an image");
  await writeFile(join(root, "docs", "evidence", "184-widget-screenshot-full.png"), Buffer.from(shot.png, "base64"));
  console.log(JSON.stringify({ frameSize, shot: shot.size }));
  const ok = shot.size.width <= 1440 + 2 && shot.size.height > 3000;
  if (!ok) {
    console.error("widget screenshot is still clipped");
    process.exitCode = 1;
  }
} finally {
  await app.close();
}
