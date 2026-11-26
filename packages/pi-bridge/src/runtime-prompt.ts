/**
 * A short description of what this machine has, prepended to the system prompt.
 *
 * The agent is a general-purpose model dropped into an app it knows nothing
 * about. Without this it guesses: writes a Python script because that is what
 * models do, reaches for `pip` when only `uv` exists, or shells out to a tool
 * that is not there. Every guess costs a failed command and a retry.
 *
 * Rules for what belongs here:
 *
 * - **Facts about the environment, not instructions about the task.** "node is
 *   bundled" is true everywhere; "prefer node" is a policy that belongs in a
 *   skill where it can be read in full.
 * - **Short.** This text is in every request of every turn. A paragraph costs
 *   real tokens on long sessions.
 * - **Only what differs from a generic Linux box.** No "curl is available" —
 *   that is true almost everywhere and carries no information.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface RuntimePromptFacts {
  /** Tools that ship inside the app, so they exist even on a bare macOS. */
  bundled: string[];
  /** True when the app itself provides a Python interpreter via uv. */
  hasUv?: boolean;
}

/**
 * Reads the facts off the live environment instead of threading them down from
 * the desktop app. `prepareRuntimePaths` has already put the bundled directory
 * on PATH by the time an engine exists, so `which` answers correctly and there
 * is no second source of truth to keep in sync.
 */
export function probeRuntimeFacts(): RuntimePromptFacts {
  const has = (cmd: string): boolean => {
    try {
      execFileSync("/usr/bin/which", [cmd], { stdio: "ignore", timeout: 2_000 });
      return true;
    } catch {
      return false;
    }
  };
  // `prepareRuntimePaths` prepends the bundled directory, so the first PATH
  // entry that ends in `runtime/bin` is the app's own tool directory.
  const bundledDir = (process.env.PATH ?? "")
    .split(":")
    .find((entry) => entry.endsWith("/runtime/bin"));
  const hasBundled = (cmd: string): boolean =>
    bundledDir !== undefined && existsSync(join(bundledDir, cmd));
  const bundled = ["duckdb", "rg", "fd", "node"].filter(has);
  // Only count uv when the app itself ships it. A developer machine often has
  // uv on PATH from a global install; the prompt must describe what the *user*
  // will have, not what this build host happens to have.
  return { bundled, hasUv: hasBundled("uv") };
}

export function runtimePrompt(facts: RuntimePromptFacts): string {
  const lines: string[] = [
    "## Environment",
    "",
    "This is WanderPilot, a desktop workbench on macOS. The shell is `bash`.",
  ];

  if (facts.bundled.length > 0) {
    lines.push(
      "",
      `Bundled and on PATH: ${facts.bundled.join(", ")}. These are inside the app, so they` +
        " work even when the user has installed nothing.",
    );
  }

  lines.push(
    "",
    "- `duckdb` reads CSV / Parquet / JSON / GeoParquet without a script, and its",
    "  `-agent` flag renders compact output meant for you. Prefer it over writing a",
    "  parser.",
    "- `rg` and `fd` replace `grep -r` and `find`.",
  );

  if (facts.hasUv) {
    lines.push(
      "- No system Python is guaranteed. Use `uv run --with <pkg> python …` to run",
      "  Python; it fetches an interpreter and the packages on demand. Never call",
      "  `pip install` into the system.",
    );
  } else {
    lines.push(
      "- No Python is bundled. Prefer `node` or `duckdb`; if Python is truly needed,",
      "  check for `python3` first — on macOS it prompts for Xcode tools when absent.",
    );
  }

  lines.push(
    "",
    "The BSD tools here differ from GNU: `sed -i` needs an argument (`sed -i ''`),",
    "`grep -P`, `find -printf` and `date -d` are absent. `jq`, `curl`, `tar` and",
    "`unzip` are present.",
  );

  // A pointer, not the manual. Everything about plugin authoring — manifest rules,
  // the mount contract, install/reload/uninstall and what needs a restart — lives
  // in one skill that stays current. Listing those verbs here would go stale the
  // first time one is added, and this block is in every request of every turn.
  lines.push(
    "",
    "This app has a plugin system: commands, panels, agent tools, providers, themes",
    "and skills can all come from a plugin, and they are installed, reloaded and",
    "removed at runtime. When a request involves building, changing or debugging one,",
    "read the `plugin-development` skill before starting — it is the reference for the",
    "current API surface rather than a fixed list here.",
  );

  return lines.join("\n");
}