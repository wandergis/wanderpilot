/**
 * Installs a host half's npm dependencies into the staged plugin directory.
 *
 * Why this is necessary
 * ---------------------
 * A dsh host half is ordinary Node code and imports ordinary packages —
 * `yaml`, `schemastery`, and dsh's own `@deepseek-ai/*` modules. The staged
 * plugin directory has no `node_modules`, so every such import fails with
 * "Cannot find package" and the plugin deactivates before its apply() runs.
 * Measured across the cached market sample, most host halves carry at least one
 * dependency, so skipping this leaves them all dead.
 *
 * Why it is best-effort
 * ---------------------
 * Installing reaches the network and can fail for reasons that have nothing to
 * do with the plugin (offline, registry down, a package unpublished). None of
 * that should fail the *import*: the client half still renders, and a plugin
 * whose host half is inert is the same outcome as before this function existed.
 * So the caller gets a reason instead of an exception.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";

export interface HostDependencyResult {
  /** Number of dependencies the package declares. */
  declared: number;
  /** True when an install actually ran and its node_modules exists. */
  installed: boolean;
  /** Why it did not install; empty when it did. */
  reason: string;
}

// dsh's own modules pull a real dependency tree, and a slow registry is normal
// rather than exceptional. The timeout exists to stop a hung install from
// stalling the import, not to cap how long a legitimate one takes.
const INSTALL_TIMEOUT_MS = 300_000;

/**
 * One install per plugin, with production dependencies only.
 *
 * `--omit=dev` because a host half never needs a build toolchain, and pulling
 * devDependencies for hundreds of plugins would be minutes of download for
 * nothing. `--no-audit --no-fund` because both add a network round trip whose
 * result nobody reads.
 */
export async function installHostDependencies(input: {
  /** The staged plugin directory that will gain node_modules. */
  target: string;
  /** The package's own directory, where package.json lives. */
  source: string;
  /** Registry to install from; defaults to the user's npm config. */
  registry?: string;
  /** Working directory for the child process, usually the app root. */
  cwd?: string;
  /**
   * Extra environment for npm.
   *
   * The workbench already applies the user's registry and proxy choices to
   * process.env; passing it through explicitly is what lets an install behind a
   * proxy work. Without it the child gets the plain environment and a slow or
   * blocked registry turns into a timeout that looks like a broken plugin.
   */
  env?: NodeJS.ProcessEnv;
}): Promise<HostDependencyResult> {
  let declared = 0;
  try {
    const raw = await readFile(join(input.source, "package.json"), "utf8");
    const manifest = JSON.parse(raw) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    // peerDependencies count. dsh packages declare the harness modules they
    // import as peers, assuming the host already has them — reasoning-tiers
    // imports @deepseek-ai/dsh-home-paths and declares it only as a peer. Since
    // there is no host to inherit from, reading dependencies alone found zero
    // and skipped the install, leaving the import to fail.
    declared = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }).length;
  } catch {
    return { declared: 0, installed: false, reason: "no package.json" };
  }

  if (declared === 0) {
    return { declared: 0, installed: false, reason: "no dependencies" };
  }

  // npm installs into the directory it is run in, and it needs a manifest there.
  //
  // A minimal one, not a copy. Copying the published manifest carried its
  // `scripts`, `devDependencies` and `engines` into the install, and a package
  // whose devDependencies use a `workspace:` specifier made npm abort the whole
  // install with EUNSUPPORTEDPROTOCOL — for a dependency set that was fine.
  // Writing only what the install needs sidesteps every field npm might trip on.
  try {
    const raw = await readFile(join(input.source, "package.json"), "utf8");
    const original = JSON.parse(raw) as {
      name?: string;
      version?: string;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const minimal = {
      name: original.name ?? "dsh-plugin-host-deps",
      version: original.version ?? "0.0.0",
      private: true,
      type: "module",
      // Peers go into dependencies: they are the modules this host half imports
      // and there is no parent package to supply them.
      dependencies: { ...original.peerDependencies, ...original.dependencies },
    };
    await writeFile(
      join(input.target, "package.json"),
      `${JSON.stringify(minimal, null, 2)}\n`,
      "utf8",
    );
  } catch (error) {
    return { declared, installed: false, reason: `manifest write failed: ${String(error)}` };
  }
  // No lockfile is copied on purpose.
  //
  // The published lockfile describes the author's workspace, and one that
  // references `workspace:` or `file:` entries makes npm abort the install with
  // EUNSUPPORTEDPROTOCOL — for a dependency set that installs fine without it.
  // Resolving fresh costs reproducibility and buys an install that works.
  //
  // A lockfile left over from a previous attempt in this same directory is
  // removed for the same reason: it can name the protocol that just failed.
  for (const name of ["package-lock.json", "npm-shrinkwrap.json"]) {
    await rm(join(input.target, name), { force: true });
  }

  // `--legacy-peer-deps` is what makes npm install a peer it would otherwise
  // treat as "expected from the parent": there is no parent here.
  const args = [
    "install",
    "--omit=dev",
    "--legacy-peer-deps",
    "--no-audit",
    "--no-fund",
    "--loglevel=error",
  ];
  if (input.registry) args.push(`--registry=${input.registry}`);

  const outcome = await run(input.cwd ?? input.target, args, input.env);
  const hasModules = existsSync(join(input.target, "node_modules"));
  if (!hasModules) {
    return { declared, installed: false, reason: outcome.reason || "install produced no node_modules" };
  }
  return { declared, installed: true, reason: "" };
}

/** Runs npm, resolving with a reason instead of rejecting. */
function run(
  cwd: string,
  args: string[],
  extraEnv?: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; reason: string }> {
  return new Promise((resolveRun) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("npm", args, {
        cwd,
        env: { ...process.env, ...extraEnv },
        stdio: ["ignore", "ignore", "pipe"],
      });
    } catch (error) {
      resolveRun({ ok: false, reason: `spawn failed: ${String(error)}` });
      return;
    }

    let stderr = "";
    const timer = setTimeout(() => {
      // A hung install must not stall the whole import; the plugin installs
      // either way and the host half stays inert.
      child.kill("SIGKILL");
      resolveRun({ ok: false, reason: "install timed out" });
    }, INSTALL_TIMEOUT_MS);
    timer.unref?.();

    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 4000) stderr = stderr.slice(-4000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolveRun({ ok: false, reason: `spawn error: ${String(error)}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolveRun({ ok: true, reason: "" });
        return;
      }
      const firstLine = stderr.split("\n").find((line) => line.trim().length > 0) ?? "";
      resolveRun({ ok: false, reason: `npm exited ${code}: ${firstLine.slice(0, 160)}` });
    });
  });
}

/**
 * Marker so a later install knows dependencies were attempted.
 *
 * Kept next to node_modules rather than in plugin.json: it describes the
 * directory's contents, not the plugin's identity.
 */
export async function writeDependencyRecord(
  target: string,
  result: HostDependencyResult,
): Promise<void> {
  try {
    await mkdir(target, { recursive: true });
    await writeFile(join(target, ".dsh-deps.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch {
    // A missing record only costs a repeated install attempt.
  }
}