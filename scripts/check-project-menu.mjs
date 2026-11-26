import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const evidence = join(root, "docs", "evidence");
const dataDir = join(root, ".workbench", "project-menu-data");
const secondProject = join(root, ".workbench", "second-project");

await mkdir(evidence, { recursive: true });
await mkdir(secondProject, { recursive: true });
await mkdir(dataDir, { recursive: true });
await writeFile(
  join(dataDir, "settings.json"),
  `${JSON.stringify(
    {
      lastWorkspace: root,
      recentWorkspaces: [root, secondProject],
      layout: { panel: "builtin.overview:overview.panel" },
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
  },
});

try {
  const page = await app.firstWindow();
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  const count = await page.locator('[data-testid="projects-count"]').innerText();
  assert.equal(count, "2", "the projects header reports both folders");
  const info = await page.evaluate(() => ({
    popovers: document.querySelectorAll('[data-testid="project-list"]').length,
    worktreeButtons: document.querySelectorAll('[data-testid="projects-worktrees"]').length,
    addIcon: document
      .querySelector('[data-testid="projects-add"] svg path')
      ?.getAttribute("d"),
    addLabel: document.querySelector('[data-testid="projects-add"] span')?.textContent?.trim(),
    treeRows: document.querySelectorAll('[data-pw-ui="sessions"] [data-testid="project-row"]')
      .length,
    folderButtons: document.querySelectorAll('[data-testid="projects-add"]').length,
  }));
  assert.equal(info.popovers, 0, "the header no longer owns a project popover");
  assert.equal(info.worktreeButtons, 0, "worktrees are not a global header entry");
  assert.equal(info.treeRows, 2, "the session tree owns project switching");
  assert.equal(info.folderButtons, 1, "a single add-project button sits in the projects header");
  assert.match(
    info.addIcon ?? "",
    /^m6 14/,
    `the add button reads as "open folder", not a plus (${info.addIcon})`,
  );
  assert.equal(info.addLabel, "New Project", "the folder glyph is followed by a label");
  const file = join(evidence, "project-switcher-clean.png");
  await page.screenshot({ path: file, fullPage: true });
  console.log(JSON.stringify(info), "docs/evidence/project-switcher-clean.png");
} finally {
  await app.close();
}
