/**
 * Regenerates the README screenshots in `docs/screenshots/`.
 *
 * Run with `node scripts/capture-screenshots.mjs` after a visual change. It
 * boots the app against a throwaway profile seeded with two weeks of usage, so
 * the screenshots show a realistic history rather than an empty first launch.
 *
 * The seeded data is fake: it is written only into `.workbench/`, which is
 * gitignored, and never touches a real profile.
 */
import { _electron as electron } from "playwright";
import { join, resolve } from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
const root = resolve(import.meta.dirname, "..");
const out = join(root, "docs", "screenshots");
await mkdir(out, { recursive: true });

const LANGS = { en: "en", zh: "zh-CN" };
const specs = [
  { file: "01-welcome-en", lang: "en", open: null },
  { file: "02-welcome-zh", lang: "zh", open: null },
  { file: "03-provider-presets", lang: "en", open: "providers.open", after: "presets" },
  { file: "04-usage-en", lang: "en", open: "usage.open" },
  { file: "05-plugins", lang: "en", open: "customize.plugins" },
];

for (const spec of specs) {
  const dataDir = join(root, ".workbench", `shot-${spec.file}`);
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(join(dataDir, "sessions"), { recursive: true });
  await writeFile(join(dataDir, "settings.json"), JSON.stringify({ language: LANGS[spec.lang] }), "utf8");

  // A little history so the usage page has something real to show.
  const now = Date.now();
  const lines = [];
  const models = ["qwen-token-plan/deepseek-v4.1-flash-1017", "codingplan/glm-5", "codingplan/qwen3.7-plus"];
  for (let d = 13; d >= 0; d -= 1) {
    const day = new Date(now - d * 86400000);
    const stamp = day.toISOString().replace(/[:.]/g, "-");
    const prompts = [
      "Refactor the auth middleware to use the new token shape",
      "Why does the diff panel scroll jump on long files?",
      "Add a keyboard shortcut for the command palette",
      "The file tree does not refresh after an external rename",
      "Speed up the usage page on a large history",
      "Write tests for the MCP rename path",
      "Make the browser panel remember its width",
      "Investigate the flaky session restore test",
    ];
    const prompt = prompts[d % prompts.length];
    lines.push(JSON.stringify({ type: "session", version: 3, id: `s${d}`, timestamp: day.toISOString(), cwd: join(root) }));
    lines.push(JSON.stringify({
      type: "message", id: `u${d}`, timestamp: day.toISOString(),
      message: { role: "user", content: [{ type: "text", text: prompt }] },
    }));
    const n = 2 + ((d * 7) % 9);
    for (let i = 0; i < n; i += 1) {
      const model = models[(d + i) % models.length];
      const input = 4000 + ((d * 977 + i * 313) % 38000);
      const cacheRead = Math.floor(input * (0.35 + ((d + i) % 5) / 10));
      const output = 120 + ((d * 53 + i * 89) % 900);
      lines.push(JSON.stringify({
        type: "message", id: `m${d}-${i}`, timestamp: new Date(day.getTime() + i * 3600000).toISOString(),
        message: { role: "assistant", provider: "magpie", model, durationMs: 1200 + ((d * 31 + i * 47) % 3000),
          thinkingLevel: ["low", "medium", "high"][i % 3],
          usage: { input, output, cacheRead, cacheWrite: 0, reasoning: 0, totalTokens: input + output + cacheRead,
            cost: { input: input * 3e-8, output: output * 6e-7, cacheRead: cacheRead * 3e-9, cacheWrite: 0,
              total: input * 3e-8 + output * 6e-7 + cacheRead * 3e-9, totalFromProvider: false } } },
      }));
    }
    await writeFile(join(dataDir, "sessions", `${stamp}_seed-${d}.jsonl`), lines.join("\n") + "\n", "utf8");
    lines.length = 0;
  }

  const app = await electron.launch({ args: [join(root, "apps", "desktop")], cwd: root,
    env: { ...process.env, WANDERPILOT_DATA_DIR: dataDir, WANDERPILOT_CWD: root, WANDERPILOT_NATIVE: "off",
      OPENAI_BASE_URL: "http://127.0.0.1:3425/v1", OPENAI_API_KEY: "magpie" } });
  const page = await app.firstWindow();
  await page.setViewportSize?.({ width: 1440, height: 900 }).catch(() => {});
  await page.waitForTimeout(12000);
  if (spec.open) {
    await page.evaluate((cmd) => window.workbenchBridge.invoke("commands:invoke", cmd), spec.open);
    await page.waitForTimeout(3200);
  }
  if (spec.after === "presets") {
    // The preset picker is the feature worth showing, not a 47-model list.
    await page.locator("[data-provider-add]").first().click();
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(out, `${spec.file}.png`) });
  console.log("shot:", spec.file);
  await app.close();
}
