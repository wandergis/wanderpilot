import { posix, win32 } from "node:path";

/**
 * The places where a shell command cannot be the same on every OS.
 *
 * Everything here is a pure function so the Windows behaviour is testable on a
 * Mac — we cannot run the Windows build, so the only way these branches ever get
 * exercised is by being data instead of `process.platform` scattered through the
 * call sites.
 */

/** `:` on POSIX, `;` on Windows. Splitting a Windows PATH on `:` breaks `C:\...`. */
export function pathDelimiter(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? ";" : ":";
}

export interface ShellCommand {
  /** The program to launch. */
  file: string;
  /** Leading arguments. */
  args: string[];
}

/**
 * How to run a shell one-liner.
 *
 * `process.env.SHELL` is unset on Windows, so a bare `?? "/bin/zsh"` runs a path
 * that does not exist. Windows gets `COMSPEC` (cmd.exe), which every Windows
 * install has; PowerShell is not guaranteed on older builds and is slower to
 * start for a one-shot probe.
 */
export function shellCommand(
  script: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): ShellCommand {
  if (platform === "win32") {
    return { file: env.COMSPEC || "cmd.exe", args: ["/d", "/s", "/c", script] };
  }
  return { file: env.SHELL || "/bin/sh", args: ["-c", script] };
}

/**
 * How to ask the shell where a command lives.
 *
 * POSIX uses `command -v`; cmd.exe has no equivalent, so it asks `where`. Both
 * print one result per line on success and nothing useful on failure.
 */
export function whichCommand(
  command: string,
  platform: NodeJS.Platform = process.platform,
): ShellCommand {
  if (platform === "win32") {
    // `where` writes the match to stdout; wrap in quotes so a space in the path
    // or a shell metacharacter in the name cannot split the argument.
    return { file: "cmd.exe", args: ["/d", "/s", "/c", `where "${command}"`] };
  }
  return { file: "/bin/sh", args: ["-c", 'command -v "$1"', "_", command] };
}

/**
 * The executable suffixes to try when resolving a bare command name.
 *
 * Windows `npm` is `npm.cmd`; `spawn("npm")` fails with ENOENT because the PATHEXT
 * lookup that cmd.exe does is not something Node does for you. Notably this
 * includes `.cmd` and `.bat` — Node refuses to `execFile` those without
 * `shell: true` on some versions, which is a call-site decision, not a lookup one.
 */
export function executableSuffixes(platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== "win32") return [""];
  return ["", ".exe", ".cmd", ".bat", ".com"];
}

/**
 * Windows will not `execFile` a `.cmd`/`.bat` script directly — the CLI shims that
 * npm, npx, pnpm and yarn ship are exactly that, so `execFile("npx", ...)` fails
 * with ENOENT while `execFile("npx.cmd", ...)` also fails unless a shell wraps it.
 *
 * `where <name>` finds the real file; callers that only need the path should use
 * that instead of executing the shim. This says which names need that treatment so
 * call sites do not each keep their own list.
 */
export function needsShellWrapper(
  command: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== "win32") return false;
  return /\.(cmd|bat)$/i.test(command);
}

/**
 * Resolves `candidate` under `root` and says whether it stays there.
 *
 * A string prefix check (`target.startsWith(root + "/")`) is wrong twice over:
 * the separator is not `/` on Windows, and it accepts a sibling directory whose
 * name merely starts with the root's — `/work/proj-evil` passes a check meant for
 * `/work/proj`. Walking the relative path answers both.
 *
 * Returns the resolved target when it is inside the root, otherwise undefined.
 */
export function resolveInside(
  root: string,
  candidate: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  // node:path picks its dialect from the running OS, so the default export cannot
  // be used to test the Windows branches from a Mac. Borrow the dialect instead.
  const path = platform === "win32" ? win32 : posix;
  if (!candidate) return undefined;
  const base = path.resolve(root);
  const target = path.resolve(path.isAbsolute(candidate) ? candidate : path.join(base, candidate));
  const rel = path.relative(base, target);
  // "" is the root itself, which counts as inside.
  if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
  return target;
}

/**
 * The default terminal shell.
 *
 * `process.env.SHELL` covers macOS and most Linux desktops. Windows has
 * `COMSPEC` (normally `C:\Windows\system32\cmd.exe`); PowerShell is a nicer
 * default for a coding tool but is not present on every supported build.
 */
export function defaultShell(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (platform === "win32") return env.COMSPEC || "cmd.exe";
  return env.SHELL || "/bin/zsh";
}