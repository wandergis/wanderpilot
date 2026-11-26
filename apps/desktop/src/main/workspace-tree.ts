import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { isIgnored, parseGitignore, type GitignoreRule } from "./gitignore";

// `.workbench` holds Playwright scripts, screenshots and per-check data dirs
// (.workbench/*/sessions/*.jsonl). Walking it fills the entry budget before any
// real source folder, so it never belongs in the explorer or the `@` menu.
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".workbench",
  "out",
  "dist",
  "release",
  ".deploy",
]);
/**
 * Dotfiles shown even when `showHidden` is off: they are workspace
 * configuration people expect to reach from the explorer, not clutter.
 */
const ALLOWED_DOTFILES = new Set([".pi", ".gitignore", ".npmrc"]);

export interface WorkspaceTreeLimits {
  maxEntries?: number;
  maxDepth?: number;
  /** Caps one folder's file rows so a media dump cannot eat the whole budget. */
  maxFilesPerDir?: number;
  /** Include dot-entries (`.github/`, `.env`, …) beyond the always-on allowlist. */
  showHidden?: boolean;
  /** Hide what `.gitignore` hides. Defaults to true. */
  respectGitignore?: boolean;
}

/**
 * Rules declared by one directory's own `.gitignore`. Missing files are
 * skipped; a broken one must never break the walk.
 */
async function ownGitignoreRules(cwd: string, dir: string): Promise<GitignoreRule[]> {
  const file = join(dir, ".gitignore");
  if (!existsSync(file)) return [];
  const body = await readFile(file, "utf8").catch(() => "");
  if (!body) return [];
  const base = relative(cwd, dir).split("\\").join("/");
  return parseGitignore(body, base === "." ? "" : base);
}

/**
 * Collects a flat, sorted path list for the inspector tree. Directories carry a
 * trailing slash. The walk is breadth-first: an umbrella folder with 200
 * projects stays complete at the top level instead of spending the entry budget
 * inside the first project's deep tree. Files per folder are capped so a single
 * media dump cannot hide every sibling folder.
 */
export async function collectWorkspacePaths(
  cwd: string,
  limits: WorkspaceTreeLimits = {},
): Promise<string[]> {
  const maxEntries = limits.maxEntries ?? 12000;
  // Deep enough for a real project. Six was not: `resources/runtime/lib/node_modules/…`
  // and any Scala/Maven-style source layout go past it, and the tree simply stopped —
  // folders below the cut looked empty with nothing saying why. `maxEntries` and the
  // gitignore walk are what actually bound the work; depth was the wrong lever.
  const maxDepth = limits.maxDepth ?? 14;
  const maxFilesPerDir = limits.maxFilesPerDir ?? 400;
  const showHidden = limits.showHidden === true;
  const respectGitignore = limits.respectGitignore !== false;
  const paths: string[] = [];
  const queue: Array<{ dir: string; depth: number; rules: GitignoreRule[] }> = [
    { dir: cwd, depth: 0, rules: respectGitignore ? await ownGitignoreRules(cwd, cwd) : [] },
  ];

  while (queue.length > 0 && paths.length < maxEntries) {
    const { dir, depth, rules } = queue.shift()!;
    if (depth > maxDepth) continue;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    // A nested `.gitignore` only applies below its own folder, so its rules are
    // appended as the walk enters that folder. The queue carries the rules that
    // already apply here; only `dir`'s own file still needs reading.
    const localRules =
      respectGitignore && dir !== cwd
        ? [...rules, ...(await ownGitignoreRules(cwd, dir))]
        : rules;
    let files = 0;
    for (const entry of entries) {
      if (paths.length >= maxEntries) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const isDirectory = entry.isDirectory();
      if (entry.name.startsWith(".") && !showHidden && !ALLOWED_DOTFILES.has(entry.name)) {
        continue;
      }
      const full = join(dir, entry.name);
      const rel = relative(cwd, full).split("\\").join("/");
      if (respectGitignore && isIgnored(localRules, rel, isDirectory)) continue;
      if (isDirectory) {
        paths.push(`${rel}/`);
        queue.push({ dir: full, depth: depth + 1, rules: localRules });
      } else {
        if (files >= maxFilesPerDir) continue;
        paths.push(rel);
        files += 1;
      }
    }
  }

  return paths;
}
