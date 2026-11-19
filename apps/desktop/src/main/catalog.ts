import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute, join, resolve, sep } from "node:path";
import { PLUGIN_CAPABILITIES, type Locale } from "@pi-workbench/plugin-api";

export interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  version?: string;
  /** Path inside the app root; the registry never points outside it. */
  path: string;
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
    const path = typeof value.path === "string" ? value.path : "";
    if (!ID_PATTERN.test(id) || !name || !path) {
      notes.push(`Skipped catalog entry without a valid id, name or path: ${String(value.id)}`);
      continue;
    }
    if (seen.has(id)) {
      notes.push(`Skipped duplicate catalog entry: ${id}`);
      continue;
    }
    if (isAbsolute(path) || path.split(/[\\/]/).includes("..")) {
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
  return resolve(join(root, entry.path));
}
