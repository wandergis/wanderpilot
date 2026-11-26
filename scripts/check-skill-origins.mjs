import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * Pi labels every local skill as `local`, so the Skills page must derive the
 * origin from the directory: project `.pi/skills`/`.agents/skills`, the shared
 * `~/.agents` library, the app profile and plugin contributions. Sources
 * switch through the same horizontal chips as plugins, with a description for
 * the active source instead of putting `~/.agents` in the chip label.
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "skill-origins", "data");
const projectDir = join(root, ".workbench", "skill-origins", "project");
const evidence = join(root, "docs", "evidence");

const writeSkill = async (dir, name, description) => {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
  );
};

await rm(join(root, ".workbench", "skill-origins"), { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(projectDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), '{"language":"en"}\n');
await writeSkill(
  join(projectDir, ".pi", "skills", "project-demo"),
  "project-demo",
  "A project-local skill used by the origin check.",
);
await writeSkill(
  join(dataDir, "agent", "skills", "profile-demo"),
  "profile-demo",
  "A skill installed in the app profile.",
);

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: projectDir,
    WANDERPILOT_MCP_DEFAULTS: "off",
  },
});

try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.evaluate(() => window.workbenchBridge.invoke("commands:invoke", "customize.skills"));

  const chip = (scope) => page.locator(`[data-skill-scope="${scope}"]`);
  await chip("all").waitFor({ timeout: 15_000 });
  assert.equal(await page.locator("[data-skill-scope]").count(), 5, "five source tabs");
  assert.equal(await page.locator('[data-skill-scope="path"]').count(), 0, "no custom-path tab");

  await chip("project").click();
  assert.match(await chip("project").innerText(), /Project · [1-9]\d*/i);
  assert.match(await page.locator('[data-pw-ui="customize"]').innerText(), /project-demo/);

  await chip("profile").click();
  assert.match(await chip("profile").innerText(), /App profile · 1/i);
  assert.match(await page.locator('[data-pw-ui="customize"]').innerText(), /profile-demo/);

  const sharedText = await chip("shared").innerText();
  assert.match(sharedText, /Shared · \d+/i);
  if (!sharedText.trim().endsWith("· 0")) {
    await chip("shared").click();
    assert.match(
      await page.locator('[data-pw-ui="customize"]').innerText(),
      /~\/\.agents\/skills/,
      "shared tab explains the ~/.agents library",
    );
  }
  assert.equal(
    await page.locator('[data-skill-group]').count(),
    0,
    "source groups are tabs, not inline headers",
  );

  await chip("plugin").click();
  assert.match(await chip("plugin").innerText(), /Plugins · [1-9]\d*/i);
  assert.match(await page.locator('[data-pw-ui="customize"]').innerText(), /plugin-development/);

  await chip("project").click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(evidence, "258-skill-origins.png"), fullPage: true });
  assert.deepEqual(errors, []);
  console.log("skill origins ok: project, app profile, shared and plugin tabs");
} finally {
  await app.close();
}
