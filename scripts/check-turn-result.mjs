import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

// One real turn that writes code and a web page. The end-of-turn card must
// summarize both files, expose the page as an artifact, and undo cleanly.

const root = resolve(import.meta.dirname, "..");
const demo = join(root, ".workbench", "turn-result-demo");
await rm(demo, { recursive: true, force: true });
const dataDir = join(root, ".workbench", "turn-result-data");
await rm(dataDir, { recursive: true, force: true });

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

const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
page.on("console", (message) => {
  if (message.type() === "error") console.log("[console:error]", message.text());
});

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

const prompt = [
  "Use the write tool to create exactly two files, then stop.",
  "File 1: .workbench/turn-result-demo/notes.ts with three TypeScript comment lines.",
  'File 2: .workbench/turn-result-demo/preview.html with a minimal page: <title>Turn result</title> and one <h1>Turn result card</h1>.',
  "After both writes reply with the single word: done.",
].join("\n");

await page.fill('[data-testid="composer-input"]', prompt);
await page.click('button[aria-label="Send"]');

await page.waitForSelector('[data-testid="turn-result"]', { timeout: 240_000 });
await page.waitForTimeout(600);

const details = await page.locator('[data-testid="turn-result"]').evaluate((node) => ({
  title: node.querySelector(".turn-result-title")?.textContent,
  rows: [...node.querySelectorAll(".turn-result-path")].map((row) => row.textContent),
  artifacts: [...node.querySelectorAll(".turn-result-artifact")].map((row) => ({
    name: row.querySelector(".turn-result-name")?.textContent,
    meta: row.querySelector(".turn-result-meta")?.textContent,
  })),
}));
console.log("card", JSON.stringify(details));
assert(details.title?.includes("2 files changed"), "the header should count both files");
assert(
  details.rows.some((row) => row?.endsWith("notes.ts")),
  "the TypeScript file should be a summary row",
);
assert(
  details.artifacts.some((item) => item.name === "preview.html" && item.meta === "Web page"),
  "the page should be an artifact row, not a code row",
);
assert(
  !details.rows.some((row) => row?.endsWith("preview.html")),
  "the page should not also appear as a plain row",
);

const image = await app.evaluate(async ({ BrowserWindow }) => {
  const window = BrowserWindow.getAllWindows()[0];
  return (await window.capturePage()).toPNG().toString("base64");
});
await writeFile(join(root, "docs", "evidence", "84-turn-result.png"), Buffer.from(image, "base64"));
console.log("screenshot docs/evidence/84-turn-result.png");

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1080, 900));
await page.waitForTimeout(700);
const overflow = await page
  .locator('[data-testid="turn-result"]')
  .evaluate((node) => ({ scroll: node.scrollWidth, client: node.clientWidth }));
console.log("narrow card", JSON.stringify(overflow));
assert(overflow.scroll <= overflow.client + 1, "the card should fit a narrow conversation");

await page.click('[data-testid="turn-result-review"]');
await page.waitForSelector('[data-pw-ui="changes-review"]', { timeout: 15_000 });
console.log("review opened");
await page.click('[data-pw-ui="changes-review"] [data-action="close"]');
await page.waitForSelector('[data-pw-ui="changes-review"]', { state: "detached", timeout: 10_000 });

await page.locator('[data-testid="turn-result-artifact"] [data-testid="turn-result-open"]').click();
await page.waitForTimeout(1200);
const address = await page
  .locator('[data-pw-ui="browser"] [data-role="address"]')
  .inputValue();
console.log("browser", address);
assert(
  address.includes(".workbench/turn-result-demo/preview.html"),
  "opening the page artifact should load it in the embedded browser",
);

await page.click('[data-testid="turn-result-undo"]');
await page.waitForSelector('[data-testid="turn-result-undo-confirm"]', { timeout: 10_000 });
await page.click('[data-testid="turn-result-undo-confirm"]');
await page.waitForSelector('[data-testid="turn-result"]', { state: "detached", timeout: 30_000 });
const leftover = await invoke("files:read", join(demo, "notes.ts")).catch(() => undefined);
console.log("undo leaves", leftover === undefined ? "no notes.ts" : "notes.ts");
assert(leftover === undefined, "undo should remove the file this turn created");

await app.close();
await rm(demo, { recursive: true, force: true });
