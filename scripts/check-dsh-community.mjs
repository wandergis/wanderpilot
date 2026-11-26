/**
 * Installs a community dsh plugin and reports what actually rendered.
 *
 * Run with: node scripts/check-dsh-community.mjs <npm-name>
 *
 * The point is to stop guessing from a bundle's static analysis. A package can
 * look hostile (six `require`s, a DOM skin) and still work, or look simple and
 * fail on the first `react/jsx-runtime`. This measures.
 */
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const name = process.argv[2];
if (!name) {
  console.error("usage: node scripts/check-dsh-community.mjs <npm-name>");
  process.exit(1);
}

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-community-" + name.replace(/[^a-z0-9]/gi, "-"));
const extracted = join(tmpdir(), "wanderpilot-dsh-packages", name.replace(/[^a-z0-9]/gi, "-"));

/** One package, from npm or a previous extraction. */
async function resolvePackage() {
  if (existsSync(join(extracted, "package", "package.json"))) return join(extracted, "package");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const run = promisify(execFile);
  await mkdir(extracted, { recursive: true });
  console.log("fetching", name, "…");
  await run("npm", ["pack", name, "--pack-destination", extracted], {
    cwd: extracted,
    timeout: 600_000,
  });
  const tarball = (await readdir(extracted)).find((file) => file.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced nothing");
  await run("tar", ["-xzf", join(extracted, tarball), "-C", extracted], { timeout: 300_000 });
  return join(extracted, "package");
}

const pkgDir = await resolvePackage();
const version = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8")).version;
console.log("package:", name, version);

await rm(dataDir, { recursive: true, force: true });
const cached = join(dataDir, "dsh-market", "packages", name, version);
await mkdir(cached, { recursive: true });
await cp(pkgDir, cached, { recursive: true });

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
  const chunks = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  // A console 404 says nothing about which URL missed, and the difference
  // matters: a miss on our loopback server is the plugin's host half failing,
  // while a miss on wander-plugin:// is a missing asset. Printing the URL keeps
  // those two from being read as one problem.
  page.on("response", (r) => {
    if (r.status() >= 400) console.log("http " + r.status() + ": " + r.url());
  });
  // The request URL, not just "a resource failed".
  page.on("requestfailed", (r) => {
    const url = r.url();
    if (!url.startsWith("devtools")) errors.push("requestfailed: " + url.slice(-90));
  });
  page.on("console", (m) => {
    const text = m.text();
    if (text.includes("[dsh-chunk]")) chunks.push(text.slice(0, 160));
    if (m.type() === "error" && !text.includes("Security Warning")) errors.push(text.slice(0, 200));
    // Diagnostics the shell emits (host base, fetch rewriting) are warnings;
    // they were being dropped, which made "nothing logged" look like "nothing
    // ran".
    if (text.includes("[dsh-")) console.log("page:", text.slice(0, 160));
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  const fetched = await page.evaluate(
    async (pkg) => window.workbenchBridge.invoke("dsh-import:market-fetch", [pkg]),
    name,
  );
  const item = fetched.items[0];
  if (!item) throw new Error("market returned no item: " + JSON.stringify(fetched.warnings));
  console.log("classified:", item.kind, "| hostable:", item.hostable, "| slot:", item.clientSlot);

  const report = await page.evaluate(
    async (id) => window.workbenchBridge.invoke("dsh-import:import", { ids: [id], overwrite: true }),
    item.id,
  );
  console.log("imported:", report.imported, "skipped:", JSON.stringify(report.skipped).slice(0, 200));
  await page.waitForTimeout(5000);

  const plugins = await page.evaluate(async () => window.workbenchBridge.invoke("plugins:list"));
  const installed = plugins.find((p) => p.id === report.pluginIds?.[0]);
  console.log("plugin:", installed && { id: installed.id, status: installed.status, error: installed.error });

  // Did the shell render anything, anywhere?
  const rendered = await page.evaluate(() => {
    const hosts = ["overlay.persistent", "right.panel", "sidebar.primary", "settings"].map((slot) => ({
      slot,
      html: 0,
    }));
    const marks = {
      persistent: document.querySelector('[data-testid="persistent-overlay"]')?.innerHTML.length ?? 0,
      rightPanel: document.querySelector('[data-testid="right-panel"]')?.innerHTML.length ?? 0,
      // Anything the plugin created for itself.
      bodyChildren: document.body.children.length,
      canvases: document.querySelectorAll("canvas").length,
      svgs: document.querySelectorAll("svg").length,
      newNodes: [...document.body.children]
        .map((el) => el.id || el.className?.toString().slice(0, 30) || el.tagName)
        .filter(Boolean)
        .slice(0, 10),
    };
    void hosts;
    return marks;
  });
  console.log("rendered:", JSON.stringify(rendered));

  const dir = join(dataDir, "plugins", report.pluginIds?.[0] ?? "unknown");
  console.log("on disk:", (await readdir(dir).catch(() => [])).join(", "));
  // Which resource did it fail to find? "ERR_FILE_NOT_FOUND" alone says nothing.
  const missing = await page.evaluate(() =>
    [...document.querySelectorAll("img")].map((img) => ({
      src: (img.getAttribute("src") || "").slice(-70),
      broken: img.naturalWidth === 0,
    })).filter((entry) => entry.broken),
  );
  console.log("broken images:", JSON.stringify(missing).slice(0, 300));
  console.log("chunks:", chunks);
  console.log("errors:", errors.slice(0, 4));
} finally {
  await app.close();
}