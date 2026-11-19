import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, sep } from "node:path";
import { promisify } from "node:util";
import type { RuntimeReport, RuntimeToolReport } from "@pi-workbench/plugin-api";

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
