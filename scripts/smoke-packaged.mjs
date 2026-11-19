import { spawn } from "node:child_process";
import { access, appendFile, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(import.meta.dirname, "..");
const builtinDir = join(root, "plugins", "builtin");
const expectedPlugins = (
  await Promise.all(
    (await readdir(builtinDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        try {
          await access(join(builtinDir, entry.name, "plugin.json"));
          return true;
        } catch {
          return false;
        }
      }),
  )
).filter(Boolean).length;
const executable = join(
  root,
  "release",
  "mac-arm64",
  "Pi Workbench.app",
  "Contents",
  "MacOS",
  "Pi Workbench",
);

// Remove the fixture before the app boots so the Pi session records it as a
// created file; a leftover file would be tracked as a modification and revert
// would restore its old contents instead of deleting it.
const proof = join(root, "packaged-diff-proof.txt");
await rm(proof, { force: true });

// Release builds disable the node-inspect fuse, so Playwright's Electron
// channel cannot attach. Drive the renderer over CDP instead; every assertion
// below already goes through window.workbenchBridge.
const port = await new Promise((done) => {
  const server = createServer();
  server.listen(0, "127.0.0.1", () => {
    const { port: free } = server.address();
    server.close(() => done(free));
  });
});
const child = spawn(
  executable,
  [`--remote-debugging-port=${port}`, `--user-data-dir=${join(root, ".workbench", "packaged-chromium")}`],
  {
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      PI_WORKBENCH_DATA_DIR: join(root, ".workbench", "packaged"),
      PI_WORKBENCH_CWD: root,
      PI_WORKBENCH_NATIVE: "off",
      OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
      OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
    },
  },
);
child.unref();
const stopApp = () => {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {}
};
process.on("exit", stopApp);

let browser;
for (let attempt = 0; attempt < 120; attempt += 1) {
  try {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    break;
  } catch {
    await new Promise((done) => setTimeout(done, 500));
  }
}
if (!browser) throw new Error("packaged app did not expose a CDP endpoint");
let page;
for (let attempt = 0; attempt < 60 && !page; attempt += 1) {
  page = browser
    .contexts()
    .flatMap((context) => context.pages())
    .find((candidate) => candidate.url().includes("renderer/index.html"));
  if (!page) await new Promise((done) => setTimeout(done, 500));
}
if (!page) throw new Error("packaged app did not open a window");
page.on("pageerror", (error) => console.error("[pageerror]", error.message));
page.on("console", (message) => {
  if (message.type() === "error") console.error("[console]", message.text());
});
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

async function expandToolRuns() {
  const heads = page.locator('[data-testid="tool-run-head"]');
  const count = await heads.count();
  for (let index = 0; index < count; index += 1) {
    const head = heads.nth(index);
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
  }
}

const plugins = await invoke("plugins:list");
const overview = plugins.find((plugin) => plugin.id === "builtin.overview");
if (
  plugins.length < expectedPlugins ||
  !overview ||
  plugins.some((plugin) => plugin.status !== "active")
) {
  throw new Error(`builtin plugins were not packaged (${plugins.length} loaded)`);
}
console.log(`packaged builtin plugins active: ${plugins.length}/${expectedPlugins}`);
const catalog = await invoke("catalog:list");
if (!catalog.some((entry) => entry.id === "example.focus")) {
  throw new Error("packaged app did not ship the plugin registry");
}
console.log(`packaged registry entries: ${catalog.length}`);
const changes = plugins.find((plugin) => plugin.id === "builtin.changes");
if (!changes || changes.status !== "active") throw new Error("builtin.changes is not active");
const diffBlock = changes.contributions.chatBlocks.find((block) => block.tools?.includes("write"));
if (!diffBlock) throw new Error("builtin.changes does not ship a write diff renderer");

await page.fill(
  '[data-testid="composer-input"]',
  "Create a file named packaged-diff-proof.txt containing exactly: packaged diff ok. Use the write tool, then reply with one short sentence.",
);
await page.click('button[aria-label="Send"]');
await page.waitForFunction(() => !document.querySelector(".send-button.stop"), undefined, {
  timeout: 180_000,
});
await expandToolRuns();
await page.waitForSelector('[data-testid="diff-card"]', { timeout: 30_000 });
const diffCard = page.locator('[data-testid="diff-card"]').first();
if (!(await diffCard.locator(".dc-body").isVisible())) {
  await diffCard.locator(".dc-head").click();
}
const diffText = (await page.locator('[data-testid="diff-card"]').first().innerText()).replace(
  /\s+/g,
  " ",
);
if (!diffText.includes("packaged-diff-proof.txt") || !diffText.includes("+1")) {
  throw new Error(`packaged diff card is incomplete: ${diffText}`);
}
await page.locator('[data-testid="diff-card"] [data-action="revert"]').first().click();
let reverted = false;
for (let attempt = 0; attempt < 40; attempt += 1) {
  if (!(await access(proof).then(() => true).catch(() => false))) {
    reverted = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}
if (!reverted) {
  const toast = await page.locator(".toast").allInnerTexts().catch(() => []);
  throw new Error(`packaged revert did not remove the created file: ${toast.join(" | ")}`);
}

await page.locator('.panel-tab[data-panel="terminal.panel"]').click();
await page.waitForSelector('[data-pw-ui="terminal"] .xterm-rows', { timeout: 20_000 });
await page.click('[data-pw-ui="terminal"] .xterm');
await page.keyboard.type("printf 'packaged-pty-ok\\n'");
await page.keyboard.press("Enter");
await page.waitForFunction(
  () =>
    document
      .querySelector('[data-pw-ui="terminal"] .xterm-rows')
      ?.innerText.includes("packaged-pty-ok"),
  undefined,
  { timeout: 20_000 },
);

const context = await invoke("agent:context");
if (!(context.contextWindow > 0) || !context.thinkingLevels.includes("high")) {
  throw new Error(`packaged context meter is not wired: ${JSON.stringify(context)}`);
}
const checkpoints = await invoke("sessions:checkpoints");
if (checkpoints.length === 0) throw new Error("packaged session checkpoints are empty");
const providers = await invoke("agent:providers");
if (!providers.some((provider) => provider.id === "workbench")) {
  throw new Error("packaged provider panel lost the gateway provider");
}
const search = await invoke("search", "packaged");
if (search.sessions.length === 0) {
  throw new Error("packaged global search did not read the session transcript");
}
const activeId = (await invoke("snapshot")).activeSessionId;
const pinned = await invoke("sessions:pin", activeId, true);
if (!pinned.find((session) => session.id === activeId)?.pinned) {
  throw new Error("packaged session pin did not persist");
}
await invoke("sessions:pin", activeId, false);
const exportedPath = await invoke("sessions:export", activeId);
const exported = await readFile(exportedPath, "utf8");
if (!exported.includes("## You") || !exported.includes("## Pi")) {
  throw new Error("packaged session export is incomplete");
}
await invoke("settings:set", { shortcuts: { "palette.open": "Mod+Shift+P" } });
const rebound = (await invoke("commands:list")).find((command) => command.id === "palette.open");
if (rebound?.keybinding !== "Mod+Shift+P") {
  throw new Error("packaged shortcut override did not reach the command list");
}
await invoke("settings:set", { shortcuts: {} });
await page.click('[data-pw-ui="models-context"] [data-action="toggle"]');
await page.waitForSelector(".cx-pop", { timeout: 10_000 });
await page.keyboard.press("Escape");
await page
  .waitForFunction(() => document.querySelectorAll(".toast").length === 0, undefined, {
    timeout: 10_000,
  })
  .catch(() => {});

const modelChip = (await page.locator('[data-testid="model-button"]').innerText())
  .replace(/\s+/g, " ")
  .trim();
if (!modelChip || modelChip === "unknown") {
  throw new Error(`packaged app picked no usable model (${modelChip || "empty"})`);
}

await page.screenshot({ path: join(root, "docs", "evidence", "06-packaged-app.png") });
const summary = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 260);
const log = `PACKAGED E2E PASS ${summary}\npackaged diff card and revert verified\npackaged node-pty terminal verified\npackaged context meter verified (${context.tokens}/${context.contextWindow})\npackaged checkpoints verified (${checkpoints.length})\npackaged providers verified (${providers.length})\npackaged search verified (${search.sessions.length})\npackaged pin and export verified\npackaged shortcut override verified\nexported ${exportedPath}\nplugins ${
  plugins.length
}: ${plugins.map((plugin) => `${plugin.id}:${plugin.status}`).join(", ")}\n`;
await writeFile(join(root, "docs", "evidence", "packaged-smoke.txt"), log, "utf8");
await appendFile(
  join(root, "docs", "evidence", "packaged-smoke.txt"),
  `packaged default model verified (${modelChip})\npackaged registry verified (${catalog.length})\n`,
  "utf8",
);
console.log(log.trim());
console.log(`packaged default model verified (${modelChip})`);
await browser.close();
stopApp();
