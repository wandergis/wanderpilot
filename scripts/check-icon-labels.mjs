import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";

// Icon-only controls must explain themselves on hover. A shared `title` bubble
// renders the text; an aria-label alone does not, since sighted users never see it.

const root = resolve(import.meta.dirname, "..");
const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(join(root, ".workbench", "icon-labels-data")),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL ?? "http://127.0.0.1:3425/v1",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? "magpie",
  },
});
const page = await app.firstWindow();
page.on("pageerror", (error) => console.log("[pageerror]", error.message));
await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });
await page.waitForTimeout(800);

const invoke = (method, ...args) =>
  page.evaluate(
    ([name, values]) => window.workbenchBridge.invoke(name, ...values),
    [method, args],
  );

const missing = [];
const audit = async (surface) => {
  const offenders = await page.evaluate(() => {
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
    };
    return [...document.querySelectorAll("button, [role='button']")]
      .filter((el) => visible(el))
      .map((el) => ({
        text: (el.innerText || "").replace(/\s+/g, " ").trim(),
        title: el.getAttribute("title")?.trim() ?? "",
        aria: el.getAttribute("aria-label")?.trim() ?? "",
        html: el.outerHTML.slice(0, 160).replace(/\s+/g, " "),
      }))
      .filter((item) => !item.text && !item.title)
      .map(({ text: _text, ...rest }) => rest);
  });
  if (offenders.length > 0) {
    console.log(`\n[${surface}] ${offenders.length} icon-only controls without a hover tip`);
    for (const item of offenders) {
      console.log(`  aria="${item.aria}" ${item.html}`);
      missing.push({ surface, ...item });
    }
  }
};

await audit("home");

for (const [label, id] of [
  ["settings", "settings.open"],
  ["customize", "customize.open"],
  ["pages", "plugins.manage"],
  ["review", "changes.review"],
  ["palette", "palette.open"],
  ["history", "session.history"],
  ["quick-open", "files.quick-open"],
  ["search", "search.open"],
]) {
  await invoke("commands:invoke", id);
  await page.waitForTimeout(900);
  await audit(label);
  await invoke("ui:closeOverlay");
  await page.waitForTimeout(400);
}

await invoke("commands:invoke", "settings.open");
await page.waitForTimeout(700);
for (const section of await page
  .locator(".set-nav [data-section]")
  .evaluateAll((nodes) => nodes.map((node) => node.dataset.section))) {
  await page.locator(`.set-nav [data-section="${section}"]`).click();
  await page.waitForTimeout(350);
  await audit(`settings:${section}`);
}
await invoke("ui:closeOverlay");

for (const section of ["plugins", "skills", "extensions", "mcp"]) {
  await invoke("commands:invoke", `customize.${section}`);
  await page.waitForTimeout(700);
  await audit(`customize:${section}`);
  await invoke("ui:closeOverlay");
}

for (const panel of [
  "files.inspector",
  "git.panel",
  "browser.panel",
  "terminal.panel",
  "overview.environment",
]) {
  const tab = page.locator(`.panel-tab[data-panel="${panel}"]`);
  if ((await tab.count()) === 0) continue;
  await tab.first().click();
  await page.waitForTimeout(900);
  await audit(panel);
}

await page.locator('[data-testid="composer-input"]').click();
await audit("composer");

await invoke("agent:prompt", { text: "Reply with just: ok" });
await page.waitForSelector('[data-testid="assistant-message"]', { timeout: 120_000 });
await page.waitForTimeout(1200);
await audit("conversation");

await page.locator('[data-testid="thinking-chip"]').click();
await page.waitForTimeout(300);
await audit("thinking-menu");
await page.keyboard.press("Escape");

const modelChip = page.locator('[data-testid="model-chip"]');
if ((await modelChip.count()) > 0) {
  await modelChip.click();
  await page.waitForTimeout(300);
  await audit("model-menu");
  await page.keyboard.press("Escape");
}

await page.locator('.panel-tab[data-panel="files.inspector"]').first().click();
await page.waitForTimeout(700);
const firstFile = page.locator('[data-pw-ui="files"] [data-path]').first();
if ((await firstFile.count()) > 0) {
  await firstFile.click({ button: "right" });
  await page.waitForTimeout(300);
  await audit("file-menu");
  await page.keyboard.press("Escape");
}

const sessionItem = page.locator('[data-pw-ui="sessions"] .s-item').first();
if ((await sessionItem.count()) > 0) {
  await sessionItem.hover();
  await page.waitForTimeout(300);
  await audit("session-row");
}

await app.close();

if (missing.length > 0) {
  console.error(`\nICON LABELS FAIL · ${missing.length} controls need a hover tip`);
  process.exit(1);
}
console.log("\nICON LABELS PASS · every icon-only control has a hover tip");
