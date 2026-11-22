import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, sep } from "node:path";
import { promisify } from "node:util";
import type { RuntimeReport, RuntimeToolReport } from "@wanderpilot/plugin-api";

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
  version: (command: string) => Promise<string | undefined>;
}

export function resolveBundledToolsDir(projectRoot: string, packaged: boolean): string {
  return packaged
    ? join(projectRoot, "runtime", "bin")
    : join(projectRoot, "resources", "runtime", "bin");
}

/** Dedupes while keeping the first occurrence, so bundled tools win. */
export function mergePathList(entries: Array<string | undefined>): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const entry of entries.flatMap((value) => (value ?? "").split(":"))) {
    const part = entry.trim();
    if (!part || seen.has(part)) continue;
    seen.add(part);
    parts.push(part);
  }
  return parts.join(":");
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
  process.env.PATH = mergePathList([
    existsSync(bundledDir) ? bundledDir : undefined,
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
    const version = path ? await probe.version(tool.command) : undefined;
    tools.push(classify(tool.id, tool.command, path, version, options.bundledDir));
  }
  return { tools, bundledDir: options.bundledDir };
}

async function which(command: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec("/bin/sh", ["-c", 'command -v "$1"', "_", command], {
      timeout: PROBE_TIMEOUT_MS,
    });
    const path = stdout.trim().split("\n").pop()?.trim();
    return path || undefined;
  } catch {
    return undefined;
  }
}

async function version(command: string): Promise<string | undefined> {
  try {
    const { stdout } = await exec(command, ["--version"], {
      timeout: PROBE_TIMEOUT_MS,
      maxBuffer: 256 * 1024,
    });
    const lines = stdout
      .trim()
      .split("\n")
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
