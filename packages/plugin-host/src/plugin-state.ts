import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Reading and writing `<dataDir>/plugin-state.json`.
 *
 * This one file holds everything a person configured through plugins: model
 * providers and their API keys, SSH hosts, layers, the active theme, per-plugin
 * settings. It used to be written with a plain `writeFile` and read with a
 * `catch` that answered "no settings" to any failure — which turns one
 * interrupted write into permanent, silent configuration loss:
 *
 *   1. the process dies mid-write and leaves half a JSON document
 *   2. the next launch cannot parse it and starts from an empty state
 *   3. the first plugin that saves anything writes that empty state back
 *
 * Both halves of that are fixed here, and both are cheap: rename is atomic, and
 * keeping the previous generation costs one file copy per save.
 *
 * Kept out of `plugin-host.ts` so the file behaviour can be tested without
 * standing up a whole host with twenty services.
 */

export interface StateRead {
  ok: boolean;
  state?: Record<string, unknown>;
  /** The file exists but could not be used. */
  damaged: boolean;
  reason?: string;
}

/**
 * Reads and parses a state file, telling "absent" apart from "unreadable".
 *
 * That distinction is the point: an absent file is a first run and needs
 * nothing, while a file that will not parse is damage the caller has to
 * preserve before it writes again.
 */
export async function readStateFile(path: string): Promise<StateRead> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    return { ok: false, damaged: false, reason: "missing" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      damaged: true,
      reason: error instanceof Error ? error.message : "invalid JSON",
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, damaged: true, reason: "not a JSON object" };
  }
  return { ok: true, state: parsed as Record<string, unknown>, damaged: false };
}

export interface WriteOptions {
  /**
   * Keep the current file as `<path>.bak` before replacing it.
   *
   * Skipped when the current content is not trustworthy: rotating a file that
   * failed to parse would overwrite the last good generation with a broken one.
   */
  rotate: boolean;
}

export async function writeStateFile(
  path: string,
  state: unknown,
  options: WriteOptions,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  if (options.rotate && existsSync(path)) {
    await copyFile(path, `${path}.bak`).catch(() => undefined);
  }
  // Atomic on the same filesystem: the file is the old content or the new one,
  // never a prefix of either.
  await rename(temporary, path);
}

/**
 * Moves a damaged file out of the way instead of deleting it.
 *
 * The person may still recover it by hand — a truncated JSON document usually
 * only lost its tail. Returns the name it was kept under, or `undefined` when
 * there was nothing to move.
 */
export async function preserveDamagedState(path: string): Promise<string | undefined> {
  if (!existsSync(path)) return undefined;
  const kept = `${path}.broken-${Date.now()}`;
  await rename(path, kept).catch(() => undefined);
  return existsSync(kept) ? kept : undefined;
}
