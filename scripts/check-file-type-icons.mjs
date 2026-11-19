import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

/**
 * Quick open, global search and the composer's `@` menu list workspace paths
 * outside the Explorer tree. They must draw the same per-type icons the tree
 * does, otherwise the same file looks like two different things depending on
 * where you found it.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "file-type-icon-data");
const workspace = join(root, ".workbench", "file-type-icon-workspace");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await rm(workspace, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(join(workspace, "src"), { recursive: true });
await mkdir(evidence, { recursive: true });
for (const [path, content] of [
  ["AGENTS.md", "# Agents\n\nThe AGENTS.md file is the repo guide.\n"],
  ["package.json", '{ "name": "icon-fixture" }\n'],
  ["pnpm-lock.yaml", "lockfileVersion: '9.0'\n"],
  ["src/app.ts", "export const answer = 42;\n"],
  ["notes.txt", "AGENTS.md notes\n"],
]) {
  await writeFile(join(workspace, path), content);
}

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    PI_WORKBENCH_DATA_DIR: dataDir,
    PI_WORKBENCH_CWD: workspace,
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
  const shot = async (name, selector, height) => {
    const clip = await page.evaluate(
      ([target, maxHeight]) => {
        const rect = document.querySelector(target).getBoundingClientRect();
        return {
          x: Math.max(0, rect.x - 6),
          y: Math.max(0, rect.y - 6),
          width: rect.width + 12,
          height: Math.min(rect.height + 12, maxHeight),
        };
      },
      [selector, height],
    );
    await page.screenshot({ path: join(evidence, name), clip });
  };
  // The Explorer tree is the reference: read the icon it paints per path.
  await page.locator('[data-panel="files.inspector"]').click();
  await page.locator('[data-pw-ui="files"] .f-tab[data-tab="files"]').click();
  await page.waitForSelector('[data-pw-ui="files"] .f-tree', { timeout: 20_000 });
  await page.waitForTimeout(800);
  const treeIcons = await page.evaluate(() => {
    const shadow = document.querySelector('[data-pw-ui="files"] .f-tree')?.firstElementChild
      ?.shadowRoot;
    const icons = {};
    for (const row of shadow?.querySelectorAll('[role="treeitem"][data-item-path]') ?? []) {
      const path = row.getAttribute("data-item-path");
      const use = row.querySelector('[data-item-section="icon"] use');
      if (path && use) icons[path] = use.getAttribute("href");
    }
    return icons;
  });
  const reference = ["AGENTS.md", "package.json", "pnpm-lock.yaml"].map((path) => {
    const href = treeIcons[path];
    assert(href, `the Explorer tree lists ${path}`);
    return { path, href };
  });
  console.log(`tree · ${reference.map((r) => `${r.path}=${r.href}`).join(" ")}`);

  const assertMatchesTree = (label, path, href) => {
    const expected = reference.find((entry) => entry.path === path)?.href;
    assert(expected, `no tree reference for ${path}`);
    assert.equal(href, expected, `${label} draws ${path} with the tree's icon`);
  };

  // 1. Quick open (Mod+P)
  await invoke("commands:invoke", "files.quick-open");
  await page.waitForSelector('[data-pw-ui="quick-open"] .q-row', { timeout: 15_000 });
  const quickInput = page.locator('[data-pw-ui="quick-open"] input');
  for (const { path } of reference) {
    await quickInput.fill(path.split(".")[0]);
    await page.waitForTimeout(250);
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('[data-pw-ui="quick-open"] .q-row')].map((row) => ({
        name: row.querySelector(".q-name")?.textContent ?? "",
        href: row.querySelector("use")?.getAttribute("href") ?? "",
      })),
    );
    const row = rows.find((entry) => entry.name === path);
    assert(row, `quick open finds ${path} (${rows.map((entry) => entry.name).join(", ")})`);
    assertMatchesTree("quick open", path, row.href);
  }
  await quickInput.fill("");
  await page.waitForTimeout(300);
  await shot("141-quick-open-file-icons.png", '[data-pw-ui="quick-open"]', 340);
  console.log(`quick open · ${reference.length} file types match the tree`);
  await page.keyboard.press("Escape");

  // 2. Composer `@` menu
  await page.locator('[data-testid="composer-input"]').fill("@AGENTS");
  await page.waitForSelector('[data-testid="context-menu"] .composer-menu-item', {
    timeout: 15_000,
  });
  const mention = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="context-menu"] .composer-menu-item');
    return {
      label: row?.querySelector(".composer-menu-label")?.textContent ?? "",
      href: row?.querySelector("use")?.getAttribute("href") ?? "",
    };
  });
  assert.equal(mention.label, "AGENTS.md", `@ menu lists AGENTS.md (${mention.label})`);
  assertMatchesTree("@ menu", "AGENTS.md", mention.href);
  await shot("142-context-menu-file-icons.png", '[data-testid="context-menu"]', 420);
  console.log(`@ menu · ${mention.label}=${mention.href}`);
  await page.locator('[data-testid="composer-input"]').fill("");

  // 3. Global search (Mod+Shift+F)
  await invoke("commands:invoke", "search.open");
  await page.waitForSelector('[data-pw-ui="search"] input', { timeout: 15_000 });
  await page.locator('[data-pw-ui="search"] input').fill("AGENTS.md");
  await page.waitForFunction(
    () => document.querySelectorAll('[data-pw-ui="search"] .s-row').length > 0,
    undefined,
    { timeout: 30_000 },
  );
  const hits = await page.evaluate(() =>
    [...document.querySelectorAll('[data-pw-ui="search"] .s-row')]
      .map((row) => row.querySelector(".s-kind"))
      .filter((kind) => kind?.querySelector("use"))
      .map((kind) => kind.querySelector("use").getAttribute("href")),
  );
  assert(hits.length > 0, "global search renders file hits with a sprite icon");
  assert(
    hits.some((href) => href.endsWith("-markdown")),
    `global search resolves markdown results (${hits.join(", ")})`,
  );
  await shot("143-global-search-file-icons.png", '[data-pw-ui="search"]', 400);
  console.log(`global search · ${hits.length} file hits, ${new Set(hits).size} icon types`);

  console.log("FILE TYPE ICONS PASS");
} finally {
  await app.close();
}
