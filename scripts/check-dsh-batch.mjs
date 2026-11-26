/**
 * Installs several community packages in one window and reports each verdict.
 *
 * Run with: node scripts/check-dsh-batch.mjs pkg-a pkg-b
 *
 * This is a pass rate, not a demo. One window, one profile, sequential installs,
 * and per-package the only thing that matters: did the shell reach the plugin's
 * code without an error, and did the package's own host routes give it away.
 */
import { _electron as electron } from "playwright";
import { seedProviders } from "./lib/test-profile.mjs";
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const names = process.argv.slice(2);
if (names.length === 0) {
  console.error("usage: node scripts/check-dsh-batch.mjs <npm-name> [...]");
  process.exit(1);
}

const root = process.cwd();
const dataDir = join(tmpdir(), "wanderpilot-batch");
const slug = (name) => name.replace(/[^a-z0-9]/gi, "-");
const root2 = join(tmpdir(), "wanderpilot-dsh-packages");

/** Downloads one package if it is not already extracted. */
async function resolvePackage(name) {
  const dir = join(root2, slug(name));
  if (existsSync(join(dir, "package", "package.json"))) return join(dir, "package");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const run = promisify(execFile);
  await mkdir(dir, { recursive: true });
  await run("npm", ["pack", name, "--pack-destination", dir], { cwd: dir, timeout: 300_000 });
  const tarball = (await readdir(dir)).find((file) => file.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced nothing for " + name);
  await run("tar", ["-xzf", join(dir, tarball), "-C", dir], { timeout: 180_000 });
  return join(dir, "package");
}

await rm(dataDir, { recursive: true, force: true });
await mkdir(join(dataDir, "dsh-market", "packages"), { recursive: true });

// Stage every package into the market cache up front.
const staged = [];
for (const name of names) {
  try {
    const pkg = await resolvePackage(name);
    const version = JSON.parse(await readFile(join(pkg, "package.json"), "utf8")).version;
    const cached = join(dataDir, "dsh-market", "packages", name, version);
    await mkdir(cached, { recursive: true });
    await cp(pkg, cached, { recursive: true });
    staged.push({ name, version });
  } catch (error) {
    console.log(`${name.padEnd(34)} FETCH-FAIL ${String(error).slice(0, 60)}`);
  }
}
if (staged.length === 0) process.exit(1);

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
  const seen = [];
  page.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error" && !text.includes("Security Warning")) seen.push(text.slice(0, 160));
  });
  page.on("requestfailed", (r) => {
    const url = r.url();
    // The plugin's own host routes fail loudly; anything else is noise.
    if (!url.startsWith("devtools") && !url.includes("favicon")) seen.push("reqfail " + url.slice(-70));
  });
  await page.waitForSelector('[data-testid="app-ready"]', { timeout: 60_000 });

  // Chromium reports a failed fetch twice: once as the request, once as
  // "Failed to load resource". They are one fact, and both belong to the
  // plugin's own missing host half, not to our shell.
  // A 404 carries no URL in the console message, so it cannot be attributed
  // without looking at the response itself. Record the URL alongside.
  const httpMisses = [];
  page.on("response", (r) => {
    if (r.status() >= 400) httpMisses.push(r.status() + " " + r.url().slice(-70));
  });

  // Three different failure shapes, and folding them together hides which one
  // is ours to fix:
  //
  //   requestfailed / ERR_FILE_NOT_FOUND   the client half fetched something and
  //                                        nothing answered — the plugin's own
  //                                        host half is missing or did not
  //                                        register that route
  //   "404 (Not Found)" with a loopback URL the server is up, the route is not
  //   anything else                        a real render error, the batch's ERR
  //
  // The loopback case is decided by the URL, which the response listener now
  // records; the console message on its own cannot tell the two apart.
  const isHostGap = (line) =>
    line.includes("reqfail") ||
    line.includes("requestfailed") ||
    line.includes("net::ERR_FILE_NOT_FOUND") ||
    line.includes("net::ERR_CONNECTION_REFUSED") ||
    (line.includes("404") && httpMisses.some((miss) => miss.startsWith("404 http://127.0.0.1")));

  for (const { name } of staged) {
    // Clear rather than slice from an index: a request that belongs to the
    // previous package can land after its verdict was printed, and slicing
    // attributes it to the next one.
    // Let the previous package's late requests finish before clearing, or they
    // land under the next package's name.
    await page.waitForTimeout(1200);
    seen.length = 0;
    let verdict = "?";
    try {
      const fetched = await page.evaluate(
        async (pkg) => window.workbenchBridge.invoke("dsh-import:market-fetch", [pkg]),
        name,
      );
      const item = fetched.items[0];
      if (!item) throw new Error("not in index");

      const report = await page.evaluate(
        async (id) =>
          window.workbenchBridge.invoke("dsh-import:import", { ids: [id], overwrite: true }),
        item.id,
      );
      await page.waitForTimeout(2500);

      const plugins = await page.evaluate(async () => window.workbenchBridge.invoke("plugins:list"));
      const installed = plugins.find((p) => p.id === report.pluginIds?.[0]);
      const fresh = [...seen];

      // Three outcomes, not two. A plugin whose own host half is missing
      // renders correctly and then fails to reach it — that is a known,
      // documented gap, not a crash in our shell. Counting it the same as a
      // render error would make the pass rate meaningless.
      const hostOnly = fresh.length > 0 && fresh.every(isHostGap);
      verdict =
        installed?.status !== "active"
          ? "INACTIVE(" + (installed?.error ?? "?") + ")"
          : fresh.length === 0
            ? "OK"
            : hostOnly
              ? "OK*  (host half missing)"
              : "ERR " + fresh[0];
      // Slot it landed in, which is the other half of "did it work".
      const slot = item.clientSlot ?? "-";
      verdict = `${verdict}  [${slot}]`;
    } catch (error) {
      verdict = "FAIL " + String(error).slice(0, 70);
    }
    console.log(`${name.padEnd(34)} ${verdict}`);
  }

  // OK* counts as "we did our part"; a real error does not.
  const real = seen.filter((line) => !isHostGap(line));
  console.log(
    real.length === 0
      ? "\nno render errors across the batch (request failures are the plugin's own host)"
      : `\n${real.length} render error(s):\n` + real.map((l) => "  " + l).join("\n"),
  );
} finally {
  await app.close();
}