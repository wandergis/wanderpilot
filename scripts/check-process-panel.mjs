import assert from "node:assert/strict";
import { appendFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

/**
 * The inline Processes card sits above the composer and must read as part of
 * that column: same width, and no red for ordinary stderr output (python's
 * http.server logs every request there).
 */
const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, ".workbench", "process-panel");
const evidence = join(root, "docs", "evidence");
await rm(dataDir, { recursive: true, force: true });
await mkdir(dataDir, { recursive: true });
await mkdir(evidence, { recursive: true });
await writeFile(join(dataDir, "settings.json"), "{}\n");

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: join(root, "apps", "desktop"),
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});

const port = 8300 + Math.floor(Math.random() * 400);
let page;
let processId = "";
try {
  page = await app.firstWindow();
  page.on("pageerror", (error) => console.log("[pageerror]", error.message));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1400, 900));
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
  await page.waitForTimeout(2000);

  const started = await page.evaluate(
    (serverPort) =>
      window.workbenchBridge.invoke(
        "processes:start",
        "gallery-server",
        `python3 -m http.server ${serverPort} --bind 127.0.0.1`,
      ),
    port,
  );
  assert(started?.ok, `process starts: ${JSON.stringify(started)}`);
  processId = started.id ?? "";
  await page.waitForTimeout(1200);
  const status = await fetch(`http://127.0.0.1:${port}/`).then((response) => response.status);
  assert.equal(status, 200, "the server answers a request");

  const panel = page.locator('[data-pw-ui="processes"]');
  await panel.waitFor({ timeout: 20_000 });
  if ((await panel.getAttribute("class"))?.includes("open") !== true) {
    await panel.locator('[data-action="toggle"]').click();
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(1500);

  const layout = await page.evaluate(() => {
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const card = rect('[data-pw-ui="processes"]');
    const composer = rect(".composer");
    const output = document.querySelector('[data-pw-ui="processes"] .pa-output');
    const lines = [...document.querySelectorAll('[data-pw-ui="processes"] .pa-output span')];
    const color = (node) => (node ? getComputedStyle(node).color : "");
    const find = (type) => lines.find((node) => node.className === `pa-line-${type}`);
    // Resolve --color-danger through a probe so the check follows the active theme.
    const probe = document.createElement("span");
    probe.style.color = getComputedStyle(output).getPropertyValue("--color-danger");
    document.body.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return {
      card: { left: card?.left, right: card?.right },
      composer: { left: composer?.left, right: composer?.right },
      danger,
      stdout: color(find("stdout")),
      stderr: color(find("stderr")),
      texts: lines.slice(0, 3).map((node) => node.textContent),
    };
  });
  assert(
    Math.abs(layout.card.left - layout.composer.left) <= 1 &&
      Math.abs(layout.card.right - layout.composer.right) <= 1,
    `the card lines up with the composer: ${JSON.stringify(layout)}`,
  );
  assert(layout.stderr.length > 0, "the server writes its access log to stderr");
  assert.notEqual(layout.stderr, layout.danger, "stderr is not painted with the danger colour");
  assert(
    layout.texts.some((text) => text.includes("GET")),
    `the access log is visible: ${JSON.stringify(layout.texts)}`,
  );

  await page.screenshot({ path: join(evidence, "263-process-panel.png") });

  await page.evaluate(() => window.workbenchBridge.invoke("themes:apply", "github-dark"));
  await page.waitForFunction(
    () => document.documentElement.dataset.appearance === "dark",
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(600);
  const dark = await page.evaluate(() => {
    const output = document.querySelector('[data-pw-ui="processes"] .pa-output');
    const line = output?.querySelector(".pa-line-stderr");
    const probe = document.createElement("span");
    probe.style.color = getComputedStyle(output).getPropertyValue("--color-danger");
    document.body.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    return { stderr: line ? getComputedStyle(line).color : "", danger };
  });
  assert.notEqual(dark.stderr, dark.danger, "dark theme keeps stderr out of the danger colour");
  await page.screenshot({ path: join(evidence, "264-process-panel-dark.png") });

  await appendFile(
    join(evidence, "checks.txt"),
    `\n[process-panel] ${new Date().toISOString()} card=${layout.card.left}-${layout.card.right} composer=${layout.composer.left}-${layout.composer.right} stderr=${layout.stderr}/${dark.stderr} danger=${layout.danger}/${dark.danger}\n`,
  );
  console.log("PROCESS PANEL PASS", JSON.stringify(layout));
} finally {
  if (page && processId) {
    await page
      .evaluate((id) => window.workbenchBridge.invoke("processes:kill", id), processId)
      .catch(() => {});
  }
  await app.close();
}
