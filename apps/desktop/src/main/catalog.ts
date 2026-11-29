import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { PLUGIN_CAPABILITIES, type Locale } from "@wanderpilot/plugin-api";

/**
 * One row of a registry, before install state is known.
 *
 * Distinct from the `CatalogEntry` the plugin API exposes, which adds `installed`
 * and `installedVersion`. The main process reads the registry, then decorates it
 * — keeping those two shapes separate means "did I remember to fill in
 * `installed`" cannot be answered by the type checker quietly saying yes.
 */
export interface CatalogSourceEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  version?: string;
  /**
   * Where the package's source folder lives inside the app root.
   *
   * Exactly one of `path` and `download` is set: a catalog entry either points at
   * a source folder that ships with the app, or at a built zip. Both install
   * through the same host method.
   */
  path?: string;
  /**
   * The built zip — a path relative to `resources/market/` for a bundled entry,
   * or an absolute `https://` URL for a remote one.
   *
   * One field rather than a `url` beside a `download`: a remote registry has no
   * app root to be relative to, and carrying two mutually exclusive fields means
   * every reader has to check both before deciding which one means anything.
   */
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
  entries: CatalogSourceEntry[];
  notes: string[];
}

const ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

/** A path that resolves inside whatever root it is joined to. */
function isSafeRelative(value: string): boolean {
  return !isAbsolute(value) && !value.split(/[\\/]/).includes("..");
}

/**
 * Whether `download` is a URL the app may fetch.
 *
 * https only. A registry is data from outside the app, so a plain `http://` value
 * would let the checksum be the only thing between a network attacker and an
 * installed plugin — and the checksum protects the bytes, not the decision to
 * install them.
 */
function isRemoteUrl(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Whether an entry's zip comes from the network rather than the app bundle.
 *
 * Takes the shape it needs rather than the whole `CatalogSourceEntry`: the main process
 * entry and the plugin-API entry are two types with the same fields, and binding
 * this to either one makes callers convert between them for no reason.
 */
export function isRemoteEntry(entry: { download?: string }): boolean {
  return Boolean(entry.download && isRemoteUrl(entry.download));
}

/**
 * Reads the bundled capability catalog. Entries point at folders that ship with
 * the app, so an install is a local copy with no network or account involved.
 */
export async function readCatalog(root: string): Promise<CatalogDiagnostics> {
  const file = join(root, "plugins", "registry.json");
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return { entries: [], notes: [`No registry at ${file}`] };
  }
  return parseCatalog(text, file);
}

/**
 * Validates a registry document.
 *
 * Shared by the bundled file and the remote fetch on purpose: the entry rules are
 * a property of the format, not of where it was loaded from. A registry must not
 * become valid — or invalid — by changing transport.
 */
export function parseCatalog(text: string, origin: string): CatalogDiagnostics {
  const notes: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { entries: [], notes: [`Could not parse the registry at ${origin}`] };
  }
  const list = Array.isArray((raw as { plugins?: unknown })?.plugins)
    ? (raw as { plugins: unknown[] }).plugins
    : [];
  const entries: CatalogSourceEntry[] = [];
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
    // Three shapes, and they are not interchangeable.
    //
    //   path                    a folder inside the app root
    //   download: https://…      a remote zip
    //   download: packages/…     a bundled zip, relative to resources/market
    //
    // So "is this a URL" is the question that tells a remote download from a
    // bundled one — not a validity check. Treating a bare relative path as an
    // invalid URL rejects every bundled package.
    const downloadKind = !download
      ? "none"
      : isRemoteUrl(download)
        ? "remote"
        : /^[a-z][a-z0-9+.-]*:/i.test(download)
          ? "unsupported" // http:, ftp:, file: — a scheme we will not fetch
          : isSafeRelative(download)
            ? "bundled"
            : "escaping";
    const valid = path
      ? isSafeRelative(path)
      : downloadKind === "remote" || downloadKind === "bundled";
    if (!valid) {
      const detail =
        downloadKind === "unsupported"
          ? "uses a scheme other than https"
          : downloadKind === "escaping"
            ? "points outside the app root"
            : "is not a safe relative path or an https URL";
      notes.push(`Skipped catalog entry whose ${path ? "path" : "download"} ${detail}: ${id}`);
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
  entry: CatalogSourceEntry,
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
export function catalogEntryPath(root: string, entry: CatalogSourceEntry): string {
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
  entry: CatalogSourceEntry,
  packaged: boolean,
): string {
  if (!entry.download) throw new Error(`Catalog entry ${entry.id} has no download`);
  return resolve(
    packaged ? join(root, "market", entry.download) : join(root, "resources", "market", entry.download),
  );
}

/**
 * Reads a catalog from a URL.
 *
 * Kept separate from `readCatalog` because the failure modes are different.
 * A bundled registry that fails to parse is a build problem and deserves a
 * diagnostic; a remote registry that fails is a laptop on a train. So this
 * returns the same shape but never throws, and the caller decides whether an
 * empty list means "no plugins" or "could not ask".
 *
 * The response is bounded by `maxBytes` before parsing: a registry is a few
 * kilobytes, and a server that streams a gigabyte into `JSON.parse` is either
 * misconfigured or hostile. Reading the declared `content-length` first avoids
 * the download entirely when the server is honest about the size.
 */
export async function fetchCatalog(
  url: string,
  options: {
    fetch?: typeof globalThis.fetch;
    timeoutMs?: number;
    maxBytes?: number;
  } = {},
): Promise<CatalogDiagnostics> {
  const { fetch = globalThis.fetch, timeoutMs = 8000, maxBytes = 4 * 1024 * 1024 } = options;
  if (!isRemoteUrl(url)) {
    return { entries: [], notes: [`Refusing to fetch a catalog over anything but https: ${url}`] };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { entries: [], notes: [`Catalog ${url} answered ${response.status}`] };
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { entries: [], notes: [`Catalog ${url} is ${declared} bytes, over the limit`] };
    }
    const text = await response.text();
    if (text.length > maxBytes) {
      return { entries: [], notes: [`Catalog ${url} exceeded ${maxBytes} bytes`] };
    }
    // The same validator as the bundled file, so a registry cannot become valid
    // by being remote — the entry rules are a property of the format.
    return parseCatalog(text, url);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { entries: [], notes: [`Could not read catalog ${url}: ${reason}`] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a remote entry's zip to a temporary file.
 *
 * The checksum is verified against the bytes that were written, before the caller
 * sees a path. Splitting "download" from "verify" would leave a window where a
 * verified name points at unverified contents.
 *
 * A remote entry has no `sha256` is not a smaller kind of install — it is an
 * install with no integrity check at all, which the catalog refuses to represent.
 */
export async function downloadEntryZip(
  entry: CatalogSourceEntry,
  destination: string,
  options: {
    fetch?: typeof globalThis.fetch;
    timeoutMs?: number;
    maxBytes?: number;
  } = {},
): Promise<void> {
  const { fetch = globalThis.fetch, timeoutMs = 120_000, maxBytes = 64 * 1024 * 1024 } = options;
  if (!entry.download || !isRemoteUrl(entry.download)) {
    throw new Error(`Catalog entry ${entry.id} has no remote download`);
  }
  if (!entry.sha256) {
    throw new Error(`Catalog entry ${entry.id} is remote but carries no sha256`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(entry.download, { redirect: "follow", signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Download for ${entry.id} answered ${response.status}`);
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Download for ${entry.id} is ${declared} bytes, over the limit`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) {
      throw new Error(`Download for ${entry.id} exceeded ${maxBytes} bytes`);
    }
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (actual !== entry.sha256) {
      // Name both values. "Checksum mismatch" alone leaves the reader unable to
      // tell a corrupted mirror from a stale registry entry.
      throw new Error(
        `Checksum mismatch for ${entry.id}: expected ${entry.sha256.slice(0, 12)}…, got ${actual.slice(0, 12)}…`,
      );
    }
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  } finally {
    clearTimeout(timer);
  }
}
