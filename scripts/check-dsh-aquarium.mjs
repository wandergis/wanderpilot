/**
 * Loads dsh-tiny-aquarium in a real Electron window and checks the scene renders.
 *
 * Run with:
 *   node scripts/check-dsh-aquarium.mjs [package-dir]
 *
 * The package defaults to the market cache under the given data dir, and is
 * downloaded from npm when that cache is empty — a hard-coded /tmp path made
 * this script unrunnable on the next boot, which is worse than not having it.
 *
 * The scene is the reason this exists. Every earlier attempt reached
 * "plugin installed, widget visible" and then failed when the user clicked: the
 * widget's click handler calls require.async("./client.scene.js") and the chunk
 * never arrived. A green unit test says nothing about whether WebGL drew
 * anything, so this checks for actual pixels.
 */
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-dsh-aquarium");
const dshHome = join(dataDir, "dsh-home");

const PACKAGE_NAME = "dsh-tiny-aquarium";

/**
 * Resolves the package either from the argument, a previous extraction, or npm.
 * `npm pack` is used rather than hand-rolling a tarball fetch so the version
 * resolution and integrity check come from npm itself.
 */
async function resolvePackage() {
  const given = process.argv[2];
  if (given) {
    if (!existsSync(join(given, "package.json"))) {
      console.error("not a package directory: " + given);
      process.exit(1);
    }
    return given;
  }
  const extracted = join(tmpdir(), "wanderpilot-dsh-packages", PACKAGE_NAME);
  if (existsSync(join(extracted, "package.json"))) return extracted;

  console.log("fetching " + PACKAGE_NAME + " from npm…");
  await mkdir(extracted, { recursive: true });
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const run = promisify(execFile);
  await run("npm", ["pack", PACKAGE_NAME, "--pack-destination", extracted], {
    cwd: extracted,
    timeout: 300_000,
  });
  const tarball = (await (await import("node:fs/promises")).readdir(extracted)).find((file) =>
    file.endsWith(".tgz"),
  );
  if (!tarball) {
    console.error("npm pack produced no tarball");
    process.exit(1);
  }
  await run("tar", ["-xzf", join(extracted, tarball), "-C", extracted], { timeout: 120_000 });
  if (!existsSync(join(extracted, "package", "package.json"))) {
    console.error("tarball did not contain a package/ directory");
    process.exit(1);
  }
  return join(extracted, "package");
}

const PACKAGE = await resolvePackage();

await rm(dataDir, { recursive: true, force: true });
await mkdir(join(dataDir, "dsh-market", "packages"), { recursive: true });

// Seed the market cache so this run exercises the loader, not the network.
const slug = "dsh-tiny-aquarium";
const version = JSON.parse(
  await (await import("node:fs/promises")).readFile(join(PACKAGE, "package.json"), "utf8"),
).version;
const cached = join(dataDir, "dsh-market", "packages", slug, version);
await mkdir(cached, { recursive: true });
await cp(PACKAGE, cached, { recursive: true });

const source = join(dataDir, "dsh-home-source");
await mkdir(source, { recursive: true });
await writeFile(
  join(source, "package.json"),
  JSON.stringify({
    name: slug,
    version,
    description: "tiny aquarium",
    main: "lib/host.js",
    dsh: {
      client: { platform: "web" },
      assets: [{ from: "lib/client.js", to: "client.js" }],
    },
  }),
);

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
  const logs = [];
  page.on("console", (message) => {
    const text = message.text();
    logs.push(text.slice(0, 200));
    if (message.type() === "error") errors.push(text);
  });
  // The plugin exposes a test hook only when this flag is set before it loads.
  await page.addInitScript(() => {
    globalThis.__DSH_AQUARIUM_TEST__ = true;
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const fetched = await page.evaluate(async () =>
    window.workbenchBridge.invoke("dsh-import:market-fetch", ["dsh-tiny-aquarium"]),
  );
  console.log("market items:", fetched.items.map((item) => `${item.id} hostable=${item.hostable}`));

  const item = fetched.items[0];
  if (!item) throw new Error("market returned no item");

  const result = await page.evaluate(
    async (id) => window.workbenchBridge.invoke("dsh-import:import", { ids: [id], overwrite: true }),
    item.id,
  );
  console.log("imported:", result.imported, "skipped:", JSON.stringify(result.skipped));

  const pluginId = result.pluginIds?.[0] ?? "dsh-tiny-aquarium";
  const plugin = await page.evaluate(async () =>
    window.workbenchBridge.invoke("plugins:list"),
  ).then((list) => list.find((entry) => entry.id === pluginId) ?? null);
  console.log("plugin:", plugin && { id: plugin.id, status: plugin.status, error: plugin.error });

  // The persistent overlay is where a shell.overlay plugin lands.
  await page.waitForTimeout(2500);
  const placed = await page.evaluate(async () => {
    const list = await window.workbenchBridge.invoke("plugins:list");
    const plugin = list.find((p) => p.id?.includes("aquarium"));
    const slots = [...document.querySelectorAll("[data-slot]")].map((el) => ({
      slot: el.dataset.slot,
      children: el.children.length,
    }));
    return { plugin: plugin?.id, slots: slots.filter((s) => s.children > 0) };
  });
  console.log("placed:", JSON.stringify(placed).slice(0, 300));

  // Click the aquarium's own widget to open the full view; that is what forces
  // the chunk load.
  const before = await page.evaluate(() => document.querySelectorAll("canvas").length);
  // A synthetic dispatchEvent does not reach React's synthetic handler, so the
  // overlay never opened and require.async was never called. Use a real click.
  const buttons = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="persistent-overlay"] button, [data-testid="persistent-overlay"] [role=button]')]
      .map((element, index) => ({
        index,
        tag: element.tagName,
        text: (element.innerText || element.getAttribute("aria-label") || "").trim().slice(0, 24),
        rect: (() => { const r = element.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
      })),
  );
  console.log("buttons:", JSON.stringify(buttons).slice(0, 500));

  const hit = await page.evaluate(() => {
    const button = document.querySelector('[data-testid="persistent-overlay"] button');
    if (!button) return "no-button";
    const rect = button.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    const top = document.elementFromPoint(x, y);
    return {
      // If this is not the button (or inside it), a wrapper is swallowing the click.
      topTag: top?.tagName,
      topClass: top?.className?.toString().slice(0, 60),
      insideButton: !!(top && button.contains(top)),
      coords: [Math.round(x), Math.round(y)],
    };
  });
  console.log("hit test:", JSON.stringify(hit));

  if (hit && hit.insideButton) {
    await page.mouse.click(hit.coords[0], hit.coords[1]);
  }
  await page.waitForTimeout(3500);
  // Did the overlay actually open? If the widget is still the only thing there,
  // the click registered on a different element than the plugin's handler.
  const afterClick = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="persistent-overlay"]');
    return {
      html: host ? host.innerHTML.length : 0,
      text: host ? host.innerText.trim().slice(0, 120) : "",
      buttons: host ? host.querySelectorAll("button").length : 0,
      canvases: host ? host.querySelectorAll("canvas").length : 0,
    };
  });
  console.log("after click:", JSON.stringify(afterClick));
  const hostHtml = await page.evaluate(
    () => document.querySelector('[data-testid="persistent-overlay"]')?.innerHTML ?? "",
  );
  console.log("overlay html:", JSON.stringify(hostHtml.slice(0, 300)));

  // The tank starts empty by design; feeding it is what puts fish on screen.
  const fed = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="persistent-overlay"]');
    if (!host) return "no-host";
    const button = [...host.querySelectorAll("button")].find((element) =>
      (element.innerText || element.getAttribute("aria-label") || "").toLowerCase().includes("feed"),
    );
    if (!button) {
      return "no-feed:" + [...host.querySelectorAll("button")].map((e) => e.innerText.trim()).join("|");
    }
    button.click();
    return "fed";
  });
  console.log("feed:", fed);
  await page.waitForTimeout(4000);
  const afterFeed = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="persistent-overlay"]');
    return { text: host ? host.innerText.replace(/\s+/g, " ").slice(0, 200) : "" };
  });
  console.log("after feed text:", JSON.stringify(afterFeed.text));
  await page.waitForTimeout(3000);

  const canvases = await page.evaluate(() =>
    [...document.querySelectorAll("canvas")].map((canvas) => ({
      width: canvas.width,
      height: canvas.height,
      // A blank canvas is uniform: sample a few pixels and count distinct colours.
      distinct: (() => {
        try {
          const context = canvas.getContext("2d") ?? canvas.getContext("webgl2") ?? canvas.getContext("webgl");
          if (!context) return -1;
          if (context.getImageData) {
            const pixels = context.getImageData(0, 0, Math.min(40, canvas.width), Math.min(40, canvas.height)).data;
            const seen = new Set();
            for (let index = 0; index < pixels.length; index += 4) {
              seen.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`);
            }
            return seen.size;
          }
          return -2;
        } catch {
          return -3;
        }
      })(),
    })),
  );
  console.log("canvases before:", before, "after:", JSON.stringify(canvases));

  const hook = await page.evaluate(() => {
    const t = globalThis.__DSH_AQUARIUM_TEST__;
    if (!t) return "no-hook";
    return {
      theme: t.readTheme?.() ?? null,
      config: (() => { try { return t.readConfig?.(); } catch (e) { return String(e); } })(),
      ledger: (() => { try { return t.readLedger?.(); } catch (e) { return String(e); } })(),
    };
  });
  console.log("hook:", JSON.stringify(hook)?.slice(0, 400));

  const text = await page.locator('[data-testid="persistent-overlay"]').innerText().catch(() => "");
  console.log("overlay text:", JSON.stringify(text.slice(0, 160)));
  console.log("errors:", errors.slice(0, 3));
  console.log("chunk logs:", logs.filter((line) => line.includes("dsh-chunk")).slice(0, 4));
  // Any console output at all around the click tells us whether the effect ran.
  console.log("all logs:", logs.slice(-12));
} finally {
  await app.close();
}