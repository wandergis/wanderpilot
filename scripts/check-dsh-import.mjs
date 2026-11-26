import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "dsh-import-data");
const dshHome = join(root, ".workbench", "dsh-import-home");
const evidence = join(root, "docs", "evidence");
await Promise.all([
  rm(dataDir, { recursive: true, force: true }),
  rm(dshHome, { recursive: true, force: true }),
]);
await mkdir(evidence, { recursive: true });

const profileDir = join(dshHome, "profiles", "web");
const nodeModules = join(profileDir, "node_modules");
await mkdir(nodeModules, { recursive: true });
await writeFile(
  join(profileDir, "package.json"),
  JSON.stringify({
    name: "dsh-profile-web",
    private: true,
    dependencies: { "demo-skill": "1.0.0", "demo-theme": "1.0.0", "demo-ui": "1.0.0" },
  }),
  "utf8",
);

const writePackage = async (name, files) => {
  const dir = join(nodeModules, name);
  for (const [relative, content] of Object.entries(files)) {
    const path = join(dir, relative);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, content, "utf8");
  }
};

await writePackage("demo-skill", {
  "package.json": JSON.stringify({ name: "demo-skill", version: "1.0.0", main: "index.js" }),
  "index.js": "export function apply(ctx) { ctx.skills.register() }",
  "skills/demo/SKILL.md":
    "---\nname: demo\ndescription: Demo skill\n---\n\nRead `kb/` before answering.\n",
  "kb/note.md": "reference",
});
await writePackage("demo-theme", {
  "package.json": JSON.stringify({ name: "demo-theme", version: "1.0.0", main: "index.js" }),
  "index.js": "export function apply() {}",
  "skin.json": JSON.stringify({ id: "demo", name: "Demo Skin", colorSchemes: ["light", "dark"] }),
  "client.js": `const LIGHT = {
  page: '#F7F7F2', sidebar: '#F5F5F0', card: '#FFFFFF', input: '#FFFFFF',
  text: '#252525', textSub: '#737373', border: '#E5E5DF', accent: '#397C68',
  btnText: '#FFFFFF', selected: '#E5EEE8',
};
const DARK = {
  page: '#1E1E1E', sidebar: '#262626', card: '#303030', input: '#262626',
  text: '#E5E5E5', textSub: '#A3A3A3', border: '#3A3A3A', accent: '#78B89E',
  btnText: '#1E1E1E', selected: '#30483D',
};
`,
});
await writePackage("demo-ui", {
  "package.json": JSON.stringify({
    name: "demo-ui",
    version: "1.0.0",
    description: "Demo UI plugin",
    main: "index.js",
    dsh: { client: { platform: "web" } },
  }),
  "index.js": "export function apply(ctx) { ctx.tools.register() }",
});

const errors = [];
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    DSH_HOME: dshHome,
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (error) => errors.push(error.stack ?? String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.click('[data-pw-ui="rail"] [data-action="plugins"]');
  await page.waitForSelector('[data-pw-ui="customize"]', { timeout: 15_000 });
  await page.locator('[data-plugin-tab="experimental"]').click();
  await page.waitForSelector('[data-dsh-item]', { timeout: 15_000 });
  assert(
    (await page.locator('[data-pw-ui="dsh-import"]').count()) === 0,
    "dsh import renders inline instead of a separate page",
  );

  const text = await page.locator('[data-pw-ui="customize"]').innerText();
  assert(text.includes("demo-theme"), "theme package is listed");
  assert(text.includes("demo-skill"), "skill package is listed");
  assert(text.includes("demo-ui"), "UI package is listed");
  assert(text.includes("Port"), "UI package is marked for porting");

  await page.locator('[data-dsh-import="theme:web:demo-theme"]').click();
  const waitForPlugin = async (id) => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const list = await page.evaluate(() => window.workbenchBridge.invoke("plugins:list"));
      if (list.some((plugin) => plugin.id === id)) return;
      await page.waitForTimeout(150);
    }
    const body = await page.locator('[data-pw-ui="customize"]').innerText();
    throw new Error(`Plugin ${id} was not installed. Page: ${body.slice(0, 800)}`);
  };
  await waitForPlugin("dsh.demo-theme");
  const plugins = await page.evaluate(() => window.workbenchBridge.invoke("plugins:list"));
  assert(
    plugins.some((plugin) => plugin.id === "dsh.demo-theme"),
    `theme import installs a workbench plugin (${plugins.map((plugin) => plugin.id).join(", ")})`,
  );
  const themes = await page.evaluate(() => window.workbenchBridge.invoke("themes:list"));
  assert(
    themes.some((theme) => theme.id === "dsh-demo-light"),
    "imported theme is registered in the theme gallery",
  );

  await page.locator('[data-dsh-import="skill:web:demo-skill"]').click();
  await waitForPlugin("dsh.demo-skill");
  const afterSkill = await page.evaluate(() => window.workbenchBridge.invoke("plugins:list"));
  assert(
    afterSkill.some((plugin) => plugin.id === "dsh.demo-skill"),
    "skill import installs a workbench plugin",
  );

  await page.screenshot({ path: join(evidence, "234-dsh-import.png"), fullPage: true });
  const portButtons = await page.locator('[data-dsh-port="plugin:web:demo-ui"]').count();
  assert(portButtons === 1, "porting action is offered for host UI plugins");
  assert.deepEqual(errors, [], `renderer errors: ${errors.join("\n")}`);
  console.log("DSH IMPORT E2E PASS");
} finally {
  await app.close();
}
