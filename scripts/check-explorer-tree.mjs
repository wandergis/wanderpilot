import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * An umbrella folder with dozens of sibling projects must stay complete and
 * scroll. The walk used to be depth-first, so the first project's deep tree ate
 * the entry budget and later folders silently disappeared.
 */
const root = resolve(import.meta.dirname, "..");
const base = join(root, ".workbench", "explorer-tree");
const dataDir = join(base, "data");
const workspace = join(base, "workspace");
await rm(base, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(workspace, { recursive: true });
for (let index = 1; index <= 40; index += 1) {
  const folder = join(workspace, `project-${String(index).padStart(2, "0")}`);
  await mkdir(join(folder, "src"), { recursive: true });
  await writeFile(join(folder, "README.md"), `# project ${index}\n`, "utf8");
  await writeFile(join(folder, "src", "index.ts"), "export {};\n", "utf8");
  for (let file = 0; file < 30; file += 1) {
    await writeFile(join(folder, "src", `module-${file}.ts`), "export {};\n", "utf8");
  }
}
await mkdir(join(workspace, "zz-last-project"), { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"zh-CN"}\n', "utf8");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: workspace,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.locator('.panel-tab[data-panel="files.inspector"]').click();
  await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
  await page.waitForTimeout(1200);

  const paths = await page.evaluate(() => window.workbenchBridge.invoke("files:tree"));
  const topLevel = paths.filter((path) => /^[^/]+\/$/.test(path));
  assert.equal(topLevel.length, 41, `all sibling folders survive the walk (${topLevel.length})`);
  assert.ok(paths.includes("zz-last-project/"), "the last folder is not truncated");

  const tree = page.locator('[data-pw-ui="files"] .f-tree file-tree-container');
  const before = await tree.evaluate((host) => {
    const scroll = host.shadowRoot?.querySelector('[data-file-tree-virtualized-scroll="true"]');
    return {
      client: scroll?.clientHeight ?? 0,
      scroll: scroll?.scrollHeight ?? 0,
      rows: host.shadowRoot?.querySelectorAll('[data-type="item"]').length ?? 0,
    };
  });
  assert.ok(before.rows >= 12, `rows render (${before.rows})`);
  assert.ok(
    before.scroll > before.client + 200,
    `the tree scrolls instead of clipping (${before.scroll} > ${before.client})`,
  );

  await tree.evaluate((host) => {
    const scroll = host.shadowRoot?.querySelector('[data-file-tree-virtualized-scroll="true"]');
    if (scroll) scroll.scrollTop = scroll.scrollHeight;
  });
  await page.waitForTimeout(400);
  const pathsInView = await tree.evaluate((host) =>
    [...(host.shadowRoot?.querySelectorAll('[data-type="item"]') ?? [])].map(
      (row) => row.getAttribute("data-item-path"),
    ),
  );
  assert.ok(
    pathsInView.includes("zz-last-project/"),
    "the last folder is reachable by scrolling",
  );

  await page.screenshot({ path: join(root, "docs", "evidence", "274-explorer-scroll.png") });
  console.log(`EXPLORER TREE PASS · ${topLevel.length} folders · rows ${before.rows} · scroll ${before.scroll}/${before.client}`);
} finally {
  await app.close();
}
