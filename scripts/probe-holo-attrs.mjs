/**
 * How much of dsh-theme-holo's stylesheet turns on if we supply one attribute?
 *
 * The earlier verdict ("the tokens do not overlap, nothing can be done") was
 * reached when the stylesheet was not even being injected — holoStyles was 0.
 * After the theme branch learned to keep its client bundle, 188 of its 199
 * rules turned out to use literal colours, and 105 of those are gated on
 * `html body:not([data-ds-dark-theme])` — one attribute, not our whole token
 * system.
 *
 * This measures the difference instead of arguing about it.
 *
 * Run with: node scripts/probe-holo-attrs.mjs
 */
import { _electron as electron } from "playwright";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-holo-attrs");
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
    WANDERPILOT_DATA_DIR: dataDir,
    WANDERPILOT_CWD: root,
    WANDERPILOT_NATIVE: "off",
    DSH_HOME: join(dataDir, "dsh-home"),
  },
});

try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => console.log("PAGEERROR", String(e).slice(0, 200)));
  page.on("console", (m) => {
    const t = m.text();
    if (t.includes("dsh") || t.includes("theme-holo")) console.log("LOG", t.slice(0, 200));
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const imported = await page.evaluate(async () => {
    const r = await window.workbenchBridge.invoke("dsh-import:market-fetch", ["dsh-theme-holo"]);
    if (!r.items[0]) return { error: "no item", warnings: r.warnings };
    const out = await window.workbenchBridge.invoke("dsh-import:import", {
      ids: [r.items[0].id],
      overwrite: true,
    });
    return { imported: out.imported, skipped: out.skipped, pluginIds: out.pluginIds };
  });
  console.log("0 import:", JSON.stringify(imported).slice(0, 300));
  await page.waitForTimeout(9000);

  /** What the page actually looks like, as numbers. */
  const sample = () =>
    page.evaluate(() => {
      const read = (el, prop) => (el ? getComputedStyle(el)[prop] : null);
      const root = document.documentElement;
      const body = document.body;
      return {
        // The three surfaces a theme has to win.
        htmlBg: read(root, "backgroundColor"),
        bodyBg: read(body, "backgroundColor"),
        bodyColor: read(body, "color"),
        // The tokens are set on <body>, not on <html> — reading the wrong
        // element is why they looked absent.
        bgBaseOnBody: getComputedStyle(body).getPropertyValue("--dsw-alias-bg-base").trim(),
        bgBaseOnHtml: getComputedStyle(root).getPropertyValue("--dsw-alias-bg-base").trim(),
        tokenCount: [...getComputedStyle(body)]
          .filter((name) => name.startsWith("--dsw-")).length,
        // Its own injected sheet.
        styles: [...document.querySelectorAll("style[data-plugin]")].map((el) => ({
          plugin: el.dataset.plugin,
          bytes: el.textContent?.length ?? 0,
        })),
        // Artefacts it would create if its scripts got far enough.
        wheat: !!document.querySelector("#holo-wheat"),
        boot: !!document.querySelector("#holo-boot"),
      };
    });

  console.log("1 before:", JSON.stringify(await sample()));
  const plugin = await page.evaluate(async () =>
    (await window.workbenchBridge.invoke("plugins:list")).find((x) => x.id?.includes("holo")),
  );
  console.log("1b plugin:", JSON.stringify({ status: plugin?.status, error: plugin?.error }).slice(0, 200));

  // The one attribute 105 rules are gated on. dsh sets it on <html> in light
  // mode and removes it in dark mode.
  const applied = await page.evaluate(() => {
    document.documentElement.setAttribute("data-ds-dark-theme", "");
    return document.documentElement.getAttribute("data-ds-dark-theme");
  });
  await page.waitForTimeout(600);
  console.log("2 with data-ds-dark-theme:", applied, JSON.stringify(await sample()));

  // How many of its rules match now? Count by asking the browser.
  const matched = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll("style[data-plugin]")];
    let total = 0;
    let hit = 0;
    for (const sheet of sheets) {
      const rules = sheet.sheet?.cssRules ?? [];
      for (const rule of rules) {
        if (!rule.selectorText) continue;
        total += 1;
        try {
          if (document.querySelector(rule.selectorText)) hit += 1;
        } catch {
          // A selector Chrome will not parse through querySelector is not a hit.
        }
      }
    }
    return { total, hit };
  });
  console.log("3 rules matching:", JSON.stringify(matched));

  // Which ones, and what do they set? A hit that only changes a hover state
  // proves nothing; a hit that paints a surface is what "the theme works" means.
  const detail = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll("style[data-plugin]")];
    const hits = [];
    for (const sheet of sheets) {
      for (const rule of sheet.sheet?.cssRules ?? []) {
        if (!rule.selectorText || !rule.style) continue;
        let ok = false;
        try {
          ok = !!document.querySelector(rule.selectorText);
        } catch {
          ok = false;
        }
        if (!ok) continue;
        const painted = ["backgroundColor", "color", "borderColor"]
          .map((prop) => rule.style[prop])
          .filter(Boolean);
        if (painted.length > 0) hits.push(rule.selectorText.slice(0, 70) + " => " + painted.join(", "));
      }
    }
    return hits.slice(0, 12);
  });
  console.log("4 painted rules:", JSON.stringify(detail, null, 1).slice(0, 900));

  // The one broken image left is a plugin asset; name it.
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll("img")]
      .filter((img) => img.naturalWidth === 0)
      .map((img) => (img.getAttribute("src") || "").slice(-80)),
  );
  console.log("5 broken images:", JSON.stringify(broken));

  await page.screenshot({ path: "/tmp/holo-attrs.png" });
  console.log("shot: /tmp/holo-attrs.png");
} finally {
  await app.close();
}