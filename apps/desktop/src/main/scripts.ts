import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ProjectScript, ProjectScriptPackage, ScriptManager } from "@pi-workbench/plugin-api";

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".workbench",
  "dist",
  "out",
  "build",
  ".next",
  "coverage",
]);
const MAX_PACKAGES = 12;
const MAX_SCRIPTS = 40;
const MANAGER_LOCKFILES: Array<[ScriptManager, string[]]> = [
  ["pnpm", ["pnpm-lock.yaml"]],
  ["yarn", ["yarn.lock"]],
  ["bun", ["bun.lockb", "bun.lock"]],
  ["npm", ["package-lock.json"]],
];

interface PackageJson {
  name?: string;
  scripts?: Record<string, string>;
  packageManager?: string;
  workspaces?: string[] | { packages?: string[] };
}

async function readJson(path: string): Promise<PackageJson | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as PackageJson;
  } catch {
    return undefined;
  }
}

function isManager(value: string | undefined): value is ScriptManager {
  return value === "pnpm" || value === "yarn" || value === "bun" || value === "npm";
}

function detectManager(root: string, pkg: PackageJson | undefined): ScriptManager {
  const declared = pkg?.packageManager?.split("@")[0];
  if (isManager(declared)) return declared;
  for (const [manager, files] of MANAGER_LOCKFILES) {
    if (files.some((file) => existsSync(join(root, file)))) return manager;
  }
  return "npm";
}

/** Reads `apps/*`-style patterns from package.json or pnpm-workspace.yaml. */
async function workspacePatterns(root: string, pkg: PackageJson | undefined): Promise<string[]> {
  const declared = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages;
  if (declared?.length) return declared;
  try {
    const yaml = await readFile(join(root, "pnpm-workspace.yaml"), "utf8");
    return yaml
      .split("\n")
      .map((line) => /^\s*-\s*["']?([^"'#]+)["']?\s*$/.exec(line)?.[1]?.trim() ?? "")
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Expands the common `dir/*` workspace forms. Anything fancier is not worth a
 * dependency: the worst case is falling back to the root package.
 */
async function expandWorkspaces(root: string, patterns: string[]): Promise<string[]> {
  const dirs: string[] = [];
  for (const pattern of patterns) {
    const trimmed = pattern.replace(/^\.\//, "").replace(/\/+$/, "");
    if (!trimmed.endsWith("/*")) continue;
    const base = trimmed.slice(0, -2);
    let entries;
    try {
      entries = await readdir(join(root, base), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
      dirs.push(join(root, base, entry.name));
    }
  }
  return dirs;
}

/** Packages directly under a folder that holds no package.json of its own. */
async function childPackages(root: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter(
      (entry) =>
        entry.isDirectory() && !entry.name.startsWith(".") && !SKIP_DIRS.has(entry.name),
    )
    .map((entry) => join(root, entry.name))
    .filter((dir) => existsSync(join(dir, "package.json")));
}

function scriptEntries(pkg: PackageJson): ProjectScript[] {
  return Object.entries(pkg.scripts ?? {})
    .filter(([name, command]) => Boolean(name.trim()) && typeof command === "string")
    .slice(0, MAX_SCRIPTS)
    .map(([name, command]) => ({ name, command }));
}

/**
 * Lists runnable package.json scripts for the workspace root and its workspace
 * packages. Navigation and dependency folders are skipped; only real `dir/*`
 * workspace patterns are expanded.
 */
export async function discoverProjectScripts(root: string): Promise<ProjectScriptPackage[]> {
  const workspace = resolve(root);
  const rootPkg = await readJson(join(workspace, "package.json"));
  const manager = detectManager(workspace, rootPkg);

  const dirs = new Set<string>([workspace]);
  if (rootPkg) {
    for (const dir of await expandWorkspaces(workspace, await workspacePatterns(workspace, rootPkg))) {
      dirs.add(dir);
    }
  } else {
    for (const dir of await childPackages(workspace)) dirs.add(dir);
  }

  const packages: ProjectScriptPackage[] = [];
  for (const dir of dirs) {
    const pkg = dir === workspace ? rootPkg : await readJson(join(dir, "package.json"));
    if (!pkg) continue;
    const scripts = scriptEntries(pkg);
    if (scripts.length === 0) continue;
    const relativeDir = dir === workspace ? "" : dir.slice(workspace.length + 1);
    packages.push({
      dir,
      relativeDir,
      name: pkg.name || relativeDir || "package.json",
      manager,
      scripts,
    });
    if (packages.length >= MAX_PACKAGES) break;
  }
  return packages.sort((left, right) =>
    left.relativeDir === "" ? -1 : right.relativeDir === "" ? 1 : left.relativeDir.localeCompare(right.relativeDir),
  );
}
