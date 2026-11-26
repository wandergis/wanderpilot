/**
 * The whole market-to-installed path, driven the way a person drives it.
 *
 * Earlier runs called the IPC handlers directly and reported a stale list —
 * the refresh lives in the panel's own handler, so bypassing it tested
 * something nobody does. This clicks the buttons.
 *
 * Run with: node scripts/check-dsh-flow.mjs
 */
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-dsh-flow");
const SOURCE = "/tmp/holo/package";

if (!existsSync(SOURCE)) {
  console.error("missing " + SOURCE);
  process.exit(1);
}

await rm(dataDir, { recursive: true, force: true });
const version = JSON.parse(await readFile(join(SOURCE, "package.json"), "utf8")).version;
const cached = join(dataDir, "dsh-market", "packages", "dsh-theme-holo", version);
await mkdir(cached, { recursive: true });
await cp(SOURCE, cached, { recursive: true });

const app = await electron.launch({
  args: [join(root, "apps", "desktop")],
  cwd: root,
  env: {
    ...process.env,
    WANDERPILOT_DATA_DIR: await seedProviders(dataDir),
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    DSH_HOME: join(dataDir, "dsh-home"),
  },
});

try {
  const page = await app.firstWindow();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 180)));
  const notes = [];
  page.on("console", (m) => { if (m.text().includes("[dsh-import]")) notes.push(m.text()); });
  app.process().stdout?.on("data", (d) => {
    const line = String(d);
    if (line.includes("[dsh-apply]")) console.log("MAIN:", line.trim());
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  await page.click('[data-pw-ui="rail"] [data-action="plugins"]');
  await page.waitForSelector('[data-pw-ui="customize"]', { timeout: 15_000 });
  await page.locator('[data-plugin-tab="experimental"]').click();
  await page.waitForTimeout(1000);

  // 1. Lands on 已安装, which is empty.
  const landing = await page.evaluate(() => {
    const active = document.querySelector("[data-dsh-source].active");
    return {
      source: active?.getAttribute("data-dsh-source"),
      empty: document.querySelector('[data-pw-ui="customize"]').innerText.includes("还没装"),
    };
  });
  console.log("1 landing:", JSON.stringify(landing));

  // 2. Market: search, fetch, then the row should offer 导入.
  await page.locator('[data-dsh-source="market"]').click();
  await page.waitForTimeout(600);
  const search = page.locator(".cu-dsh-market-search");
  await search.first().fill("dsh-theme-holo");
  await search.first().press("Enter");
  await page.waitForTimeout(6000);

  // Match the card by its exact package name in the title, not by "contains"
  // — the search returns neighbours and `first()` picked the wrong one, which
  // is why every earlier run was reading a plugin that carries no theme.
  const cards = page.locator(".cu-dsh-market-list > *");
  const total = await cards.count();
  let card = null;
  for (let index = 0; index < total; index += 1) {
    const candidate = cards.nth(index);
    const name = await candidate.locator(".cu-name span").first().innerText().catch(() => "");
    if (name.trim() === "dsh-theme-holo") {
      card = candidate;
      break;
    }
  }
  if (!card) throw new Error("no card whose name is exactly dsh-theme-holo");
  console.log("  card index found");
  const fetched = card.locator("[data-dsh-fetch]");
  if ((await fetched.count()) === 0) throw new Error("no fetch button on the holo card");
  await fetched.click();
  await page.waitForTimeout(8000);

  const afterFetch = await page.evaluate(() => {
    const card = [...document.querySelectorAll(".cu-dsh-market-list > *")].find((el) =>
      el.textContent?.includes("dsh-theme-holo"),
    );
    if (!card) return "no-card";
    return {
      hasImport: !!card.querySelector("[data-dsh-import]"),
      hasFetch: !!card.querySelector("[data-dsh-fetch]"),
      text: card.innerText.replace(/\s+/g, " ").slice(-40),
    };
  });
  console.log("2 after fetch:", JSON.stringify(afterFetch));

  // 3. Import from the market row itself.
  const importButton = card.locator("[data-dsh-import]");
  if ((await importButton.count()) === 0) throw new Error("market row still has no import button");
  await importButton.click();
  await page.waitForTimeout(3000);
  // Did a toast appear? A click that reaches runDshImport always produces one.
  const toasts = await page.evaluate(() =>
    [...document.querySelectorAll('[class*="toast"], [role="status"]')].map((el) =>
      el.innerText.replace(/\s+/g, " ").slice(0, 60),
    ),
  );
  console.log("  toasts after click:", JSON.stringify(toasts));
  await page.waitForTimeout(9000);

  // 4. It now appears under 已安装, with its actions.
  await page.locator('[data-dsh-source="installed"]').click();
  await page.waitForTimeout(1500);
  const installed = await page.evaluate(() => {
    const host = document.querySelector('[data-pw-ui="customize"]');
    const row = host.querySelector("[data-dsh-installed]");
    return {
      count: host.querySelectorAll("[data-dsh-installed]").length,
      id: row?.getAttribute("data-dsh-installed"),
      actions: row
        ? [...row.querySelectorAll("[data-dsh-toggle],[data-dsh-reload],[data-dsh-remove]")].map(
            (el) => el.innerText.trim(),
          )
        : [],
      text: row?.innerText.replace(/\s+/g, " ").slice(0, 120),
    };
  });
  console.log("3 installed view:", JSON.stringify(installed));
  const panelError = await page.evaluate(() => {
    const el = document.querySelector('[data-pw-ui="customize"] .cu-error-message');
    return el ? el.innerText.replace(/\s+/g, " ").slice(0, 200) : null;
  });
  console.log("  panel error:", JSON.stringify(panelError));

  // 5. Does the theme it carried get applied? Ask after the import has settled —
  // the earlier reads were racing the apply.
  await page.waitForTimeout(3000);
  const theme = await page.evaluate(async () =>
    window.workbenchBridge.invoke("themes:active").then((t) => ({ id: t?.id, name: t?.name })),
  );
  console.log("4 active theme:", JSON.stringify(theme));


  // What actually reached disk: a theme that is only a JSON file is half done.
  const { readdir } = await import("node:fs/promises");
  const installedDir = join(dataDir, "plugins", "dsh.theme-holo");
  const onDisk = await readdir(installedDir).catch(() => []);
  console.log("5 on disk:", onDisk.join(", "));
  const themesDir = join(installedDir, "themes");
  console.log("6 theme files:", (await readdir(themesDir).catch(() => [])).join(", "));
  const uiDir = join(installedDir, "ui");
  console.log("7 shell:", (await readdir(uiDir).catch(() => [])).join(", "));

  await page.locator('[data-pw-ui="customize"]').screenshot({ path: "/tmp/dsh-flow.png" });
  // The panel may run in its own context, so console capture is unreliable.
  // Ask the app what themes it knows about instead — that is the fact that matters.
  const themeTruth = await page.evaluate(async () => {
    const list = await window.workbenchBridge.invoke("themes:list");
    return {
      loaded: list.filter((t) => String(t.id).includes("holo")).map((t) => ({ id: t.id, name: t.name })),
      total: list.length,
    };
  });
  console.log("theme truth:", JSON.stringify(themeTruth));

  // Does an explicit apply work at all? If it does, the auto-apply is the bug;
  // if it throws, the theme itself is unusable.
  const applied = await page.evaluate(async () => {
    try {
      await window.workbenchBridge.invoke("themes:apply", "dsh-theme-holo-light");
      const now = await window.workbenchBridge.invoke("themes:active");
      return { ok: true, active: now?.id };
    } catch (e) {
      return { ok: false, error: String(e).slice(0, 160) };
    }
  });
  console.log("explicit apply:", JSON.stringify(applied));

  // What does the import report actually carry? Call it directly, once, with a
  // fresh id, and read the field.
  const report = await page.evaluate(async () => {
    const r = await window.workbenchBridge.invoke("dsh-import:import", {
      ids: ["theme:market:dsh-theme-holo"],
      overwrite: true,
    });
    return { themeIds: r.themeIds, keys: Object.keys(r) };
  });
  console.log("report:", JSON.stringify(report));
  console.log("errors:", errors.slice(0, 3));
} finally {
  await app.close();
}