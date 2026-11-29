/**
 * Puts a short `~/.wanderpilot` link next to the app's real data directory.
 *
 * The real path is `~/Library/Application Support/WanderPilot/workbench` — correct
 * per Apple's conventions, and painful to type when you want to look at a session
 * file. A thread's transcript lives at
 * `~/Library/Application Support/WanderPilot/workbench/sessions/<ts>_<uuid>.jsonl`,
 * which is 94 characters before the part that identifies the file.
 *
 * The link stops at `workbench`, not at its parent. The parent is Electron's
 * profile — `Cache`, `Code Cache`, `GPUCache`, `IndexedDB` and the rest — so
 * pointing there sent anyone opening the shortcut into a folder of browser caches
 * with the actual data one level further down.
 *
 * This is a convenience link, not a relocation: the app keeps reading and
 * writing the Application Support path, so nothing else has to change and
 * removing the link breaks nothing.
 *
 * Never touches an existing entry. If the user already has a file or directory
 * at that path — their own, unrelated to us — overwriting it would be the worst
 * kind of surprise for a feature nobody asked for.
 */
import { existsSync, lstatSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface DataLinkResult {
  /** Where the link points once this returns. */
  linkPath: string;
  created: boolean;
  /** Why no link was made, when `created` is false. */
  skipped?: "not-macos" | "same-place" | "occupied" | "failed";
}

/**
 * @param dataRoot   The app's userData directory (`.../WanderPilot`).
 * @param options.home  Overridable for tests; defaults to the real home.
 */
export function ensureDataLink(
  dataRoot: string,
  options: { home?: string; platform?: NodeJS.Platform } = {},
): DataLinkResult {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const linkPath = join(home, ".wanderpilot");

  // The link name is a Unix convention; Windows has its own profile layout and
  // no equivalent habit, so there is nothing to mirror.
  if (platform !== "darwin") return { linkPath, created: false, skipped: "not-macos" };

  // A development run may already point userData at a temp directory; linking
  // that would be misleading, and linking the link is a loop.
  if (dataRoot === linkPath || dataRoot.startsWith(`${linkPath}/`)) {
    return { linkPath, created: false, skipped: "same-place" };
  }

  try {
    const stat = lstatSync(linkPath);
    if (stat.isSymbolicLink()) {
      // Re-point a stale link (the user moved their home or removed the
      // target), but leave a correct one alone so startup is read-only.
      if (readlinkSync(linkPath) === dataRoot) {
        return { linkPath, created: false };
      }
      // symlinkSync refuses to replace an existing entry, so the stale link
      // has to go first. `unlink` on a symlink removes the link, not the
      // directory it points at.
      unlinkSync(linkPath);
      symlinkSync(dataRoot, linkPath);
      return { linkPath, created: true };
    }
    // A real file or directory: someone else's, so hands off.
    return { linkPath, created: false, skipped: "occupied" };
  } catch {
    // lstat threw: nothing there yet, which is the normal first-run case.
    if (existsSync(linkPath)) return { linkPath, created: false, skipped: "occupied" };
  }

  try {
    symlinkSync(dataRoot, linkPath, "dir");
    return { linkPath, created: true };
  } catch {
    // Read-only home, sandbox, or a race with another instance. A convenience
    // link is never worth failing startup over.
    return { linkPath, created: false, skipped: "failed" };
  }
}