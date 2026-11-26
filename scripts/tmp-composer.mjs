import { _electron as electron } from "playwright";
import { join, resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({ args: [join(root, "apps", "desktop")], cwd: root,
  env: { ...process.env, WANDERPILOT_NATIVE: "off", WANDERPILOT_CONFIRM_QUIT: "off", WANDERPILOT_CWD: root } });
const page = await app.firstWindow();
try {
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(3500);
  for (const w of [1440, 1100, 900, 820]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const tools = document.querySelector(".composer-tools");
      const left = document.querySelector(".composer-tools-left");
      const right = document.querySelector(".composer-tools-right");
      if (!tools) return null;
      const kids = [...left.children].map((c) => ({
        cls: (c.className || "").toString().split(" ")[0],
        w: Math.round(c.getBoundingClientRect().width),
        top: Math.round(c.getBoundingClientRect().top),
      }));
      return {
        rowH: Math.round(tools.getBoundingClientRect().height),
        leftW: Math.round(left.getBoundingClientRect().width),
        rightW: Math.round(right?.getBoundingClientRect().width ?? 0),
        rows: new Set(kids.map((k) => k.top)).size,
        kids,
      };
    });
    console.log(w, "→", JSON.stringify(m));
  }
} finally { await app.close(); }
