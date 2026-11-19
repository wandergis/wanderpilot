import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "overview-align-data");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
// Chinese labels are the tightest case: CJK glyphs fill the line box, so a
// drifting icon shows up here first.
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n');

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
  await page.waitForTimeout(800);
  await page.click('.panel-tab[data-panel="overview.environment"]');
  await page.waitForSelector('[data-pw-ui="overview"] .ov-head', { timeout: 15_000 });

  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('[data-pw-ui="overview"] .ov-sec')].map((section) => {
      const head = section.querySelector(".ov-head");
      const center = (element) => {
        const box = element.getBoundingClientRect();
        return (box.top + box.bottom) / 2;
      };
      return {
        section: section.dataset.section,
        head: center(head),
        chevron: center(head.querySelector(".ov-chevron")),
        icon: center(head.querySelector(".ov-icon")),
        title: center(head.querySelector(".ov-title")),
      };
    }),
  );

  assert(rows.length > 0, "overview renders section headers");
  for (const row of rows) {
    for (const key of ["chevron", "icon", "title"]) {
      assert(
        Math.abs(row[key] - row.head) <= 0.5,
        `${row.section}: ${key} centre ${row[key]} vs head ${row.head}`,
      );
    }
  }

  await page.screenshot({ path: join(evidence, "62-overview-head-align.png"), fullPage: true });
  console.log(
    `OVERVIEW ALIGN PASS · ${rows.length} headers · ${rows.map((row) => row.section).join(", ")}`,
  );
  console.log(`screenshot: ${evidence}/62-overview-head-align.png`);
} finally {
  await app.close();
}
