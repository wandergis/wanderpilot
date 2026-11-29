import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { PLUGIN_CAPABILITIES, type Locale } from "@wanderpilot/plugin-api";

export interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  version?: string;
  /**
   * Where the package's source folder lives inside the app root.
   *
   * Exactly one of `path` and `download` is set: a catalog entry either points at
   * a source folder that ships with the app, or at a built zip under
   * `resources/market/`. Both install through the same host method.
   */
  path?: string;
  /** Built zip, relative to `resources/market/`. */
  download?: string;
  /** sha256 of that zip, verified before it is unpacked. */
  sha256?: string;
  /** Zip size in bytes, for the card. */
  size?: number;
  /** Where the package's source lives, for tracing a stale `download`. */
  source?: string;
  keywords?: string[];
  screenshots?: string[];
  /** Minimum app version, same range syntax as `engines.workbench`. */
  minAppVersion?: string;
  apiVersion?: string;
  /** Disclosure only: what the plugin can reach at runtime. */
  capabilities?: string[];
  /** Relative file path → sha256, verified before the folder is copied. */
  checksums?: Record<string, string>;
  /** Optional detached signature; recorded but not verified yet. */
  signature?: string;
  /** Release notes shown in the catalog detail. */
  changelog?: string;
  /** Locale-specific display overrides; ids and paths are never localized. */
  nls?: Partial<Record<Locale, CatalogEntryText>>;
}

export interface CatalogEntryText {
  name?: string;
  description?: string;
  category?: string;
  changelog?: string;
}

export interface CatalogDiagnostics {
  entries: CatalogEntry[];
  notes: string[];
}

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Reads the bundled capability catalog. Entries point at folders that ship with
 * the app, so an install is a local copy with no network or account involved.
 */
export async function readCatalog(root: string): Promise<CatalogDiagnostics> {
  const file = join(root, "plugins", "registry.json");
  const notes: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch {
    return { entries: [], notes: [`No registry at ${file}`] };
  }
  const list = Array.isArray((raw as { plugins?: unknown })?.plugins)
    ? (raw as { plugins: unknown[] }).plugins
    : [];
  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const value = item as Record<string, unknown>;
    const id = typeof value.id === "string" ? value.id : "";
    const name = typeof value.name === "string" ? value.name : "";
    const description = typeof value.description === "string" ? value.description : "";
    const path = typeof value.path === "string" && value.path ? value.path : undefined;
    const download =
      typeof value.download === "string" && value.download ? value.download : undefined;
    if (!ID_PATTERN.test(id) || !name || (!path && !download)) {
      notes.push(
        `Skipped catalog entry without a valid id, name and either path or download: ${String(value.id)}`,
      );
      continue;
    }
    if (path && download) {
      // Two ways to install the same entry is a question with no answer; say so
      // rather than picking one.
      notes.push(`Skipped catalog entry with both path and download: ${id}`);
      continue;
    }
    if (seen.has(id)) {
      notes.push(`Skipped duplicate catalog entry: ${id}`);
      continue;
    }
    const relative = path ?? download!;
    if (isAbsolute(relative) || relative.split(/[\\/]/).includes("..")) {
      notes.push(`Skipped catalog entry outside the app root: ${id}`);
      continue;
    }
    seen.add(id);
    entries.push({
      id,
      name,
      description,
      category: typeof value.category === "string" && value.category ? value.category : "Plugins",
      version: typeof value.version === "string" ? value.version : undefined,
      path,
      download,
      sha256: typeof value.sha256 === "string" ? value.sha256 : undefined,
      size: typeof value.size === "number" ? value.size : undefined,
      source: typeof value.source === "string" ? value.source : undefined,
      keywords: readStringArray(value.keywords),
      screenshots: readStringArray(value.screenshots),
      minAppVersion:
        typeof value.minAppVersion === "string" ? value.minAppVersion : undefined,
      apiVersion: typeof value.apiVersion === "string" ? value.apiVersion : undefined,
      capabilities: Array.isArray(value.capabilities)
        ? value.capabilities.filter((entry): entry is string =>
            typeof entry === "string" && (PLUGIN_CAPABILITIES as readonly string[]).includes(entry),
          )
        : undefined,
      checksums: readChecksums(value.checksums, id, notes),
      signature: typeof value.signature === "string" ? value.signature : undefined,
      changelog: typeof value.changelog === "string" ? value.changelog : undefined,
      nls: readCatalogNls(value.nls, id, notes),
    });
  }
  return { entries, notes };
}

/** A list of short strings, or undefined when the value is not one. */
function readStringArray(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const kept = input.filter((item): item is string => typeof item === "string" && item.length > 0);
  return kept.length > 0 ? kept : undefined;
}

const CATALOG_NLS_FIELDS = ["name", "description", "category", "changelog"] as const;
const CATALOG_LOCALES = new Set(["en", "zh-CN"]);

function readCatalogNls(
  input: unknown,
  id: string,
  notes: string[],
): Partial<Record<Locale, CatalogEntryText>> | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    notes.push(`Ignored invalid nls for ${id}`);
    return undefined;
  }
  const catalog: Partial<Record<Locale, CatalogEntryText>> = {};
  for (const [locale, value] of Object.entries(input as Record<string, unknown>)) {
    if (!CATALOG_LOCALES.has(locale) || !value || typeof value !== "object" || Array.isArray(value)) {
      continue;
    }
    const text: CatalogEntryText = {};
    for (const field of CATALOG_NLS_FIELDS) {
      const raw = (value as Record<string, unknown>)[field];
      if (typeof raw === "string" && raw.trim()) text[field] = raw;
    }
    if (Object.keys(text).length > 0) catalog[locale as Locale] = text;
  }
  return Object.keys(catalog).length > 0 ? catalog : undefined;
}

function readChecksums(
  input: unknown,
  id: string,
  notes: string[],
): Record<string, string> | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    notes.push(`Ignored invalid checksums for ${id}`);
    return undefined;
  }
  const checksums: Record<string, string> = {};
  for (const [rawPath, rawHash] of Object.entries(input as Record<string, unknown>)) {
    const relative = rawPath.replaceAll("\\", "/");
    const hash = typeof rawHash === "string" ? rawHash.toLowerCase() : "";
    if (
      !relative ||
      relative.startsWith("/") ||
      relative.split("/").includes("..") ||
      !/^[a-f0-9]{64}$/.test(hash)
    ) {
      notes.push(`Ignored invalid checksum for ${id}: ${rawPath}`);
      continue;
    }
    checksums[relative] = hash;
  }
  return Object.keys(checksums).length > 0 ? checksums : undefined;
}

/** Verifies every declared checksum before an entry is copied into the profile. */
export async function verifyCatalogChecksums(
  dir: string,
  entry: CatalogEntry,
): Promise<void> {
  if (!entry.checksums) return;
  const root = resolve(dir);
  for (const [relative, expected] of Object.entries(entry.checksums)) {
    const target = resolve(root, relative);
    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new Error(`Checksum path escapes the plugin folder: ${relative}`);
    }
    const actual = createHash("sha256")
      .update(await readFile(target))
      .digest("hex");
    if (actual !== expected) {
      throw new Error(`Checksum mismatch for ${entry.id}: ${relative}`);
    }
  }
}

/** Resolves an entry folder against the app root and reports install state. */
export function catalogEntryPath(root: string, entry: CatalogEntry): string {
  if (!entry.path) throw new Error(`Catalog entry ${entry.id} has no path`);
  return resolve(join(root, entry.path));
}

/**
 * Resolves an entry's built zip.
 *
 * Kept separate from `catalogEntryPath` because the two live at different roots,
 * and that root differs again between a checkout and an installed app: in the
 * repository the zips sit in `resources/market` (which `process.resourcesPath`
 * does not point at), while a packaged build copies them to `market` beside the
 * app's own resources. `resolveBundledToolsDir` has the same fork for the same
 * reason.
 */
export function catalogDownloadPath(
  root: string,
  entry: CatalogEntry,
  packaged: boolean,
): string {
  if (!entry.download) throw new Error(`Catalog entry ${entry.id} has no download`);
  return resolve(
    packaged ? join(root, "market", entry.download) : join(root, "resources", "market", entry.download),
  );
}
