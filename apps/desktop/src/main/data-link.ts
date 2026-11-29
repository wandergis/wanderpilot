/**
 * Puts a short link to the app's real data directory in the user's home.
 *
 * The real path follows each platform's own convention, and all three are deep
 * enough to be painful when you want to look at one file:
 *
 *   macOS    ~/Library/Application Support/WanderPilot/workbench
 *   Windows  %APPDATA%\WanderPilot\workbench
 *   Linux    ~/.config/WanderPilot/workbench
 *
 * A thread's transcript sits at `<that>/sessions/<ts>_<uuid>.jsonl`, so the
 * identifying part does not start until 60–94 characters in.
 *
 * The link is `~/.wanderpilot` everywhere — the leading dot is a Unix spelling but
 * it reads as "our app's folder" on Windows too, and a single name across
 * platforms is one thing to remember instead of three.
 *
 * It stops at `workbench`, not at its parent. The parent is Electron's profile —
 * `Cache`, `Code Cache`, `GPUCache`, `IndexedDB` and the rest — so pointing there
 * sent anyone opening the shortcut into a folder of browser caches with the
 * actual data one level further down.
 *
 * This is a convenience link, not a relocation: the app keeps reading and writing
 * the real path, so nothing else has to change and removing the link breaks
 * nothing.
 *
 * Never touches an existing real entry. If the user already has a file or
 * directory at that path — their own, unrelated to us — overwriting it would be
 * the worst kind of surprise for a feature nobody asked for.
 */
import { existsSync, lstatSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface DataLinkResult {
  /** Where the link points once this returns. */
  linkPath: string;
  created: boolean;
  /** Why no link was made, when `created` is false. */
  skipped?: "unsupported" | "same-place" | "occupied" | "failed";
}

/**
 * The link type to ask `symlinkSync` for.
 *
 * On Windows a plain file symlink needs Administrator or Developer Mode; a
 * directory junction does not, and it is what Windows tools themselves use for
 * this. Node accepts `"junction"` on every platform — elsewhere it is an ordinary
 * directory symlink — but the string is only meaningful on Windows, so it is
 * named rather than inlined.
 */
function linkType(platform: NodeJS.Platform): "junction" | "dir" {
  return platform === "win32" ? "junction" : "dir";
}

/**
 * Whether `linkPath` is a link at all, on any platform.
 *
 * A POSIX symlink and a Windows junction both answer `readlink`; a plain directory
 * throws EINVAL (POSIX) or resolves to nothing (Windows). That is the only test
 * that separates "our link" from "a folder the user made", because `lstat` reports
 * both as directories on Windows.
 */
function canReadLink(linkPath: string): boolean {
  try {
    readlinkSync(linkPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether `linkPath` currently resolves to `dataRoot`.
 *
 * `readlink` alone is not enough on Windows: a junction reports its target with a
 * `\\?\` prefix (`\\?\C:\Users\…`), so comparing it to the plain path never
 * matches and the link would be rewritten on every launch. The prefix is stripped
 * before comparing, and Windows paths are compared case-insensitively and with
 * backslashes normalised, because NTFS is case-insensitive and accepts both
 * separators.
 */
export function sameLinkTarget(
  reported: string,
  expected: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const strip = (value: string) => value.replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "");
  const normalise = (value: string) => {
    const cleaned = strip(value);
    return platform === "win32" ? cleaned.toLowerCase().replace(/\//g, "\\") : cleaned;
  };
  return normalise(reported) === normalise(expected);
}

function pointsAt(linkPath: string, dataRoot: string, platform: NodeJS.Platform): boolean {
  let target: string;
  try {
    target = readlinkSync(linkPath);
  } catch {
    return false;
  }
  return sameLinkTarget(target, dataRoot, platform);
}

/**
 * @param dataRoot   The app's data directory (`.../WanderPilot/workbench`).
 * @param options.home  Overridable for tests; defaults to the real home.
 */
export function ensureDataLink(
  dataRoot: string,
  options: { home?: string; platform?: NodeJS.Platform } = {},
): DataLinkResult {
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();
  const linkPath = join(home, ".wanderpilot");
  const type = linkType(platform);

  // Linking a path that is already inside the link is a loop, and a dev run may
  // point its data directory at a temp folder, which should not be linked at all.
  const within = platform === "win32" ? `${linkPath}\\` : `${linkPath}/`;
  if (dataRoot === linkPath || dataRoot.startsWith(within)) {
    return { linkPath, created: false, skipped: "same-place" };
  }

  try {
    const stat = lstatSync(linkPath);
    // On Windows a junction is a directory entry carrying a reparse point, so
    // `isSymbolicLink()` is false for it and `isDirectory()` is true — the same
    // pair a folder the user made would report. `readlink` is what separates
    // them: it succeeds only for a link. So a readable target means this is ours
    // and may be re-pointed; failing to read one means a real directory, which is
    // not ours to touch.
    if (stat.isSymbolicLink() || canReadLink(linkPath)) {
      if (pointsAt(linkPath, dataRoot, platform)) {
        return { linkPath, created: false };
      }
      // Stale link: re-point it. `unlink` removes the link, never its target.
      unlinkSync(linkPath);
      symlinkSync(dataRoot, linkPath, type);
      return { linkPath, created: true };
    }
    // A real file or directory the user owns: hands off.
    return { linkPath, created: false, skipped: "occupied" };
  } catch {
    // lstat threw: nothing there yet, which is the normal first-run case.
    if (existsSync(linkPath)) return { linkPath, created: false, skipped: "occupied" };
  }

  try {
    symlinkSync(dataRoot, linkPath, type);
    return { linkPath, created: true };
  } catch {
    // Read-only home, a Windows policy that forbids junctions, or a race with
    // another instance. A convenience link is never worth failing startup over.
    return { linkPath, created: false, skipped: "failed" };
  }
}