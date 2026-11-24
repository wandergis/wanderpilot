/**
 * Small helpers shared by the dsh import modules.
 *
 * These three were private to dsh-import.ts until the palette code moved out and
 * needed `slug` and `readJson` too. Keeping one definition beats a copy — the
 * plugin-id rule in particular has to stay identical, because the generated shell
 * and the theme bridge both key off it.
 */

import { readFile } from "node:fs/promises";

/** Turns a package name into the id fragment used for plugins and theme ids. */
export function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/^@/, "")
      .replace(/[/\\]+/g, "-")
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 48) || "imported"
  );
}

/** Narrowing helper: a plain object, not an array and not null. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a JSON file, returning undefined for anything that is not an object. */
export async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The plugin id a dsh package gets on install: `dsh-theme-holo` -> `dsh.theme-holo`.
 *
 * Three modules depend on this being identical — the generated shell keys off it,
 * the theme bridge builds asset URLs from it, and the import report matches
 * installed plugins by it. One definition.
 */
export function dshPluginId(name: string): string {
  const base = slug(name || "imported").replace(/^dsh[-.]/, "");
  return `dsh.${base}`;
}
