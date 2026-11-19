import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";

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
const ALLOWED_DOTFILES = new Set([".pi", ".gitignore", ".npmrc"]);

export interface WorkspaceTreeLimits {
  maxEntries?: number;
  maxDepth?: number;
  /** Caps one folder's file rows so a media dump cannot eat the whole budget. */
  maxFilesPerDir?: number;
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
  const maxDepth = limits.maxDepth ?? 6;
  const maxFilesPerDir = limits.maxFilesPerDir ?? 400;
  const paths: string[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: cwd, depth: 0 }];

  while (queue.length > 0 && paths.length < maxEntries) {
    const { dir, depth } = queue.shift()!;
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
    let files = 0;
    for (const entry of entries) {
      if (paths.length >= maxEntries) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith(".") && !ALLOWED_DOTFILES.has(entry.name)) continue;
      const full = join(dir, entry.name);
      const rel = relative(cwd, full);
      if (entry.isDirectory()) {
        paths.push(`${rel}/`);
        queue.push({ dir: full, depth: depth + 1 });
      } else {
        if (files >= maxFilesPerDir) continue;
        paths.push(rel);
        files += 1;
      }
    }
  }

  return paths;
}
