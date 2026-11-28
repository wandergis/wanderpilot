import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, sep } from "node:path";
import { promisify } from "node:util";
import type { RuntimeReport, RuntimeToolReport } from "@wanderpilot/plugin-api";
import { needsShellWrapper, pathDelimiter, whichCommand } from "./platform";

const exec = promisify(execFile);
const PROBE_TIMEOUT_MS = 4_000;

const TOOLS: Array<{ id: RuntimeToolReport["id"]; command: string }> = [
  { id: "rg", command: "rg" },
  { id: "fd", command: "fd" },
  { id: "git", command: "git" },
  { id: "node", command: "node" },
  { id: "npx", command: "npx" },
  { id: "duckdb", command: "duckdb" },
  { id: "bash", command: "bash" },
];

export interface RuntimePaths {
  bundledDir: string;
  loginShellPath: boolean;
}

export interface RuntimeProbe {
  which: (command: string) => Promise<string | undefined>;
  /** Pass the path `which` returned so Windows can tell a `.cmd` shim apart. */
  version: (command: string, resolvedPath?: string) => Promise<string | undefined>;
}

export function resolveBundledToolsDir(projectRoot: string, packaged: boolean): string {
  return packaged
    ? join(projectRoot, "runtime", "bin")
    : join(projectRoot, "resources", "runtime", "bin");
}

/**
 * Extra directories the bundled Git needs on PATH, by platform.
 *
 * On darwin the shipped `git` is a shell wrapper in `bin/`, which is already the
 * bundled dir — it exports GIT_EXEC_PATH and re-execs the real binary, so nothing
 * else has to be on PATH.
 *
 * Windows has no such wrapper (no /bin/sh to write one for). dugite ships
 * `cmd/git.exe` plus a `ucrt64/` tree that it resolves relative to itself, so the
 * way to make `git` resolvable is to put `cmd/` on PATH. Without this the app
 * ships a working git that nothing can find, and `git status` in the workbench
 * falls back to whatever the user happens to have installed — or nothing.
 */
export function bundledGitPathDirs(
  projectRoot: string,
  packaged: boolean,
  platform: NodeJS.Platform = process.platform,
): string[] {
  if (platform !== "win32") return [];
  const runtime = packaged
    ? join(projectRoot, "runtime")
    : join(projectRoot, "resources", "runtime");
  return [join(runtime, "git", "cmd")];
}

/**
 * Dedupes while keeping the first occurrence, so bundled tools win.
 *
 * The delimiter follows the platform: splitting a Windows PATH on `:` cuts
 * `C:\Windows\system32` into `C` and `\Windows\system32`.
 */
export function mergePathList(
  entries: Array<string | undefined>,
  platform: NodeJS.Platform = process.platform,
): string {
  const delimiter = pathDelimiter(platform);
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const entry of entries.flatMap((value) => (value ?? "").split(delimiter))) {
    const part = entry.trim();
    if (!part || seen.has(part)) continue;
    seen.add(part);
    parts.push(part);
  }
  return parts.join(delimiter);
}

export function parseLoginShellPath(output: string): string | undefined {
  const line = output
    .split("\n")
    .reverse()
    .find((entry) => entry.startsWith("__PIW_PATH__"));
  if (!line) return undefined;
  const value = line.slice("__PIW_PATH__".length).trim();
  return value.includes("/") ? value : undefined;
}

async function queryShell(shell: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await exec(
      shell,
      [...args, "printf '__PIW_PATH__%s\\n' \"$PATH\""],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
    );
    return parseLoginShellPath(stdout);
  } catch {
    return undefined;
  }
}

/**
 * GUI apps inherit launchd's minimal PATH, which hides Homebrew, nvm and
 * user-installed CLIs. Merge the login shell's PATH once, then put bundled
 * tools first so Pi never downloads ripgrep/fd into ~/.pi.
 */
export async function prepareRuntimePaths(options: {
  projectRoot: string;
  packaged: boolean;
  shell?: string;
}): Promise<RuntimePaths> {
  const bundledDir = resolveBundledToolsDir(options.projectRoot, options.packaged);
  let loginPath: string | undefined;
  const shell = options.shell ?? process.env.SHELL;
  if (process.platform !== "win32" && shell) {
    loginPath = await queryShell(shell, ["-ilc"]);
    loginPath ??= await queryShell(shell, ["-lc"]);
  }
  // The git directories come after bin/ so a bundled `rg`/`fd` still wins, but
  // before the login shell's PATH so the app's git beats a system install.
  const gitDirs = bundledGitPathDirs(options.projectRoot, options.packaged).filter((dir) =>
    existsSync(dir),
  );
  process.env.PATH = mergePathList([
    existsSync(bundledDir) ? bundledDir : undefined,
    ...gitDirs,
    loginPath,
    process.env.PATH,
  ]);
  prepared = { bundledDir, loginShellPath: Boolean(loginPath) };
  return prepared;
}

/**
 * Applies the user's package-registry and proxy choices to the environment the
 * agent's shell inherit.
 *
 * Every one of these is a plain environment variable, verified against the
 * tools themselves rather than assumed:
 *
 *   UV_DEFAULT_INDEX       uv reads this for `uv pip install` / `uv run --with`
 *   npm_config_registry    npm's documented env-var form of `registry=`
 *   HTTPS_PROXY / HTTP_PROXY / ALL_PROXY  what curl, uv and npm all honour
 *
 * `UV_INDEX_URL` exists too but is deprecated in favour of `UV_DEFAULT_INDEX`;
 * setting the deprecated one first would be honoured, then warn on each run.
 *
 * Empty means "not configured": the variable is left untouched so a user who
 * never opened the setting sees no behaviour change.
 */
/**
 * One package-registry probe: a real request for a real package index page.
 *
 * HEAD would be cheaper but several mirrors answer it differently from GET, and
 * the number that matters is "how long until the agent can install from here",
 * which is a GET against the index. `six` is used because it exists on every
 * mirror and its index page is a few KB — big enough to exercise TLS and the
 * CDN, small enough that transfer time stays out of the measurement.
 */
const PROBE_PYTHON_PACKAGE = "six";
const PROBE_NPM_PACKAGE = "abbrev";
const REGISTRY_PROBE_TIMEOUT_MS = 8_000;

export interface RegistryProbe {
  /** The candidate the caller passed in; the key to match results against. */
  registry: string;
  /** The exact URL fetched, for error messages. */
  url: string;
  ok: boolean;
  /** Round-trip milliseconds; undefined when the request failed. */
  ms?: number;
  /** Failure reason, already shortened for display. */
  error?: string;
}

export function pythonIndexProbeUrl(index: string): string {
  const base = index.trim().replace(/\/+$/, "");
  // The official index and most mirrors serve PEP 503 pages at `<base>/<name>/`.
  return `${base}/${PROBE_PYTHON_PACKAGE}/`;
}

export function npmRegistryProbeUrl(registry: string): string {
  const base = registry.trim().replace(/\/+$/, "");
  // npm's registry doc endpoint; no trailing slash on the package name.
  return `${base}/${PROBE_NPM_PACKAGE}`;
}

async function probeOne(registry: string, url: string): Promise<RegistryProbe> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REGISTRY_PROBE_TIMEOUT_MS);
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: "GET",
      // Follow mirrors that redirect to a CDN, which Aliyun does for some
      // packages; a redirect is part of the latency the user will feel.
      redirect: "follow",
      signal: controller.signal,
      headers: {
        // Some mirrors reject requests without a UA, and a bare Node UA is not
        // what `uv` sends either.
        "user-agent": "wanderpilot-registry-probe",
        accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      },
    });
    const ms = Math.round(performance.now() - started);
    if (!response.ok) {
      return { registry, url, ok: false, ms, error: `HTTP ${response.status}` };
    }
    // Drain so the timing includes the body, and the socket is reusable.
    await response.arrayBuffer();
    return { registry, url, ok: true, ms: Math.round(performance.now() - started) };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      registry,
      url,
      ok: false,
      error: aborted
        ? `timed out after ${REGISTRY_PROBE_TIMEOUT_MS / 1000}s`
        : (error instanceof Error ? error.message : String(error)).slice(0, 120),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probes every candidate at once. Serialising them would measure the queue
 * rather than the network: the second mirror would look slow only because the
 * first one was still connected.
 */
export async function probeRegistries(input: {
  python: string[];
  npm: string[];
}): Promise<{ python: RegistryProbe[]; npm: RegistryProbe[] }> {
  const unique = (values: string[]): string[] => [...new Set(values.map((v) => v.trim()).filter(Boolean))];
  const python = unique(input.python);
  const npm = unique(input.npm);
  const [py, js] = await Promise.all([
    Promise.all(python.map((registry) => probeOne(registry, pythonIndexProbeUrl(registry)))),
    Promise.all(npm.map((registry) => probeOne(registry, npmRegistryProbeUrl(registry)))),
  ]);
  return { python: py, npm: js };
}

export interface NetworkSettings {
  pythonIndex?: string;
  npmRegistry?: string;
  proxyMode?: "none" | "system" | "custom";
  proxy?: string;
}

export function applyNetworkEnvironment(settings: NetworkSettings | undefined): void {
  if (!settings) return;

  const python = settings.pythonIndex?.trim();
  if (python) process.env.UV_DEFAULT_INDEX = python;

  const npm = settings.npmRegistry?.trim();
  if (npm) process.env.npm_config_registry = npm;

  if (settings.proxyMode === "custom") {
    const proxy = settings.proxy?.trim();
    if (proxy) {
      // Lower-case as well: curl and uv read either, but some tools (and
      // Python's `requests` under `trust_env`) only check the lower-case pair.
      process.env.HTTPS_PROXY = proxy;
      process.env.HTTP_PROXY = proxy;
      process.env.ALL_PROXY = proxy;
      process.env.https_proxy = proxy;
      process.env.http_proxy = proxy;
      process.env.all_proxy = proxy;
    }
  } else if (settings.proxyMode === "none") {
    // Clearing matters as much as setting: a proxy inherited from launchd is
    // exactly the case where "no proxy" has to mean no proxy.
    for (const key of [
      "HTTPS_PROXY",
      "HTTP_PROXY",
      "ALL_PROXY",
      "https_proxy",
      "http_proxy",
      "all_proxy",
    ]) {
      delete process.env[key];
    }
  }
}

let prepared: RuntimePaths | undefined;

export function preparedRuntimePaths(): RuntimePaths | undefined {
  return prepared;
}

function classify(
  id: RuntimeToolReport["id"],
  command: string,
  path: string | undefined,
  version: string | undefined,
  bundledDir: string,
): RuntimeToolReport {
  if (!path) {
    return { id, command, found: false, source: "missing" };
  }
  const source = path.startsWith(`${bundledDir}${sep}`) ? "bundled" : "system";
  return { id, command, found: true, path, version, source };
}

export async function inspectRuntime(options: {
  bundledDir: string;
  probe?: RuntimeProbe;
}): Promise<RuntimeReport> {
  const probe = options.probe ?? defaultProbe;
  const tools: RuntimeToolReport[] = [];
  for (const tool of TOOLS) {
    const path = await probe.which(tool.command);
    const version = path ? await probe.version(tool.command, path) : undefined;
    tools.push(classify(tool.id, tool.command, path, version, options.bundledDir));
  }
  return { tools, bundledDir: options.bundledDir };
}

async function which(command: string): Promise<string | undefined> {
  try {
    // `command -v` on POSIX, `where` on Windows — see platform.ts.
    const probe = whichCommand(command);
    const { stdout } = await exec(probe.file, probe.args, {
      timeout: PROBE_TIMEOUT_MS,
    });
    const path = stdout.trim().split(/\r?\n/).pop()?.trim();
    return path || undefined;
  } catch {
    return undefined;
  }
}

async function version(command: string, resolvedPath?: string): Promise<string | undefined> {
  try {
    const target = resolvedPath ?? command;
    const opts = { timeout: PROBE_TIMEOUT_MS, maxBuffer: 256 * 1024 };
    // execFile cannot launch a `.cmd` shim, but it can hand the command to a shell
    // when asked to. Only Windows needs that, and only for the shims.
    const { stdout } = needsShellWrapper(target)
      ? await exec(target, ["--version"], { ...opts, shell: true })
      : await exec(target, ["--version"], opts);
    const lines = stdout
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const line = lines.find((entry) => /\d+\.\d+/.test(entry)) ?? lines[0];
    return line ? line.slice(0, 96) : undefined;
  } catch {
    return undefined;
  }
}

const defaultProbe: RuntimeProbe = { which, version };

let cached: { at: number; report: RuntimeReport } | undefined;

export async function inspectRuntimeCached(bundledDir: string): Promise<RuntimeReport> {
  if (cached && Date.now() - cached.at < 15_000) return cached.report;
  const report = await inspectRuntime({ bundledDir });
  cached = { at: Date.now(), report };
  return report;
}
