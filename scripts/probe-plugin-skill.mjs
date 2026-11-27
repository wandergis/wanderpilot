/**
 * Runs a plugin-development request against the real app and reports what the agent
 * actually did: which references it read, whether it picked a framework, how many
 * tool calls it took, and what came out.
 *
 * Deliberately a harness, not an assertion suite — the thing being measured is
 * judgement, and that shows up in the transcript, not in a pass/fail.
 *
 *   node scripts/probe-plugin-skill.mjs --id <name> --prompt <file> [--wait <min>]
 */
import { join, resolve } from "node:path";
import { rm, readFile, mkdir, writeFile } from "node:fs/promises";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

const id = arg("id", "probe");
const promptFile = arg("prompt");
const waitMin = Number(arg("wait", "12"));
const prompt = await readFile(promptFile, "utf8");

const ws = `/tmp/probe-${id}-ws`;
const dataDir = join(root, ".workbench", `probe-${id}`);
await rm(ws, { recursive: true, force: true });
await rm(dataDir, { recursive: true, force: true });
await mkdir(ws, { recursive: true });
await writeFile(join(ws, "README.md"), "# workspace\n");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")], cwd: root,
  env: { ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: ws,
    WANDERPILOT_NATIVE: "off",
    WANDERPILOT_CONFIRM_QUIT: "off" },
});
const page = await app.firstWindow();
const started = Date.now();
try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 90_000 });
  await page.waitForTimeout(3500);
  const box = page.locator(".composer textarea, .composer [contenteditable=true]").first();
  await box.click();
  await box.fill(prompt);
  await page.keyboard.press("Enter");

  const deadline = started + waitMin * 60_000;
  let settled = false;
  while (Date.now() < deadline) {
    await page.waitForTimeout(3000);
    const s = await page.evaluate(async () => (await window.workbenchBridge.invoke("snapshot"))?.status);
    if (s === "idle") {
      const n = await page.evaluate(() =>
        document.querySelectorAll('[data-testid="assistant-message"]').length);
      if (n > 0) { settled = true; break; }
    }
  }
  const sid = await page.evaluate(async () => (await window.workbenchBridge.invoke("snapshot"))?.activeSessionId);
  const reply = await page.evaluate(() => {
    const items = [...document.querySelectorAll('[data-testid="assistant-message"]')];
    return items.at(-1)?.textContent?.replace(/\s+/g, " ").trim().slice(-1200) ?? null;
  });
  await page.screenshot({ path: `/tmp/probe-${id}.png` });
  console.log(JSON.stringify({ id, settled, minutes: Math.round((Date.now() - started) / 60_000), sid }, null, 1));
  console.log(reply);
} finally { await app.close(); }
