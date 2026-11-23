import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  DshMarketCategory,
  DshMarketEntry,
  DshMarketPage,
  DshMarketQuery,
  DshMarketText,
} from "@wanderpilot/plugin-api";
import { inspectDshPackage, type DshImportItem } from "./dsh-import";

/**
 * The community catalogue publishes a format-1 index over plain HTTPS. It lists
 * name, localized copy and versions only; package bytes still come from the npm
 * registry. Nothing here executes the downloaded code — the result is fed to the
 * same classifier as a local dsh installation.
 */
const INDEX_URLS = [
  "https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json",
  "https://dshmarket.com/index.json",
  "https://awesome-dsh-plugin.com/index.json",
];
const REGISTRIES = ["https://registry.npmjs.org", "https://registry.npmmirror.com"];
const INDEX_TTL_MS = 10 * 60_000;
const INDEX_TIMEOUT_MS = 20_000;
// Whole-body deadline, not an idle timeout. Theme packages bundle screenshots
// and assets, so a 60s ceiling dropped the larger ones on a slow link — the
// first batch run lost dsh-theme-holo this way and reported nothing.
const PACKAGE_TIMEOUT_MS = 180_000;

export interface MarketIndex {
  source: string;
  fetchedAt: number;
  entries: DshMarketEntry[];
  categories: DshMarketCategory[];
}

interface CachedIndex {
  fetchedAt: number;
  source: string;
  raw: unknown;
}

interface RawVersion {
  version?: unknown;
  publishTimestamp?: unknown;
  engines?: unknown;
}

interface RawPlugin {
  name?: unknown;
  title?: unknown;
  description?: unknown;
  homepage?: unknown;
  repository?: { url?: unknown; directory?: unknown };
  metadata?: { category?: unknown };
  versions?: unknown;
}

function text(value: unknown): DshMarketText {
  if (typeof value === "string") return { en: value, zh: value };
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return {
      en: typeof record.en === "string" ? record.en : undefined,
      zh: typeof record.zh === "string" ? record.zh : undefined,
    };
  }
  return {};
}

function engines(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const output: Record<string, string> = {};
  for (const [key, requirement] of Object.entries(value as Record<string, unknown>)) {
    if (typeof requirement === "string") output[key] = requirement;
  }
  return output;
}

export function normalizeDshMarketIndex(raw: unknown, source: string): MarketIndex {
  const document = (raw ?? {}) as {
    format?: unknown;
    metadata?: { categories?: Record<string, { title?: unknown }> };
    plugins?: unknown;
  };
  if (document.format !== 1 || !Array.isArray(document.plugins)) {
    throw new Error("Unexpected dsh market index format");
  }
  const entries: DshMarketEntry[] = [];
  for (const item of document.plugins as RawPlugin[]) {
    if (typeof item?.name !== "string" || !item.name.trim()) continue;
    const versions = (Array.isArray(item.versions) ? item.versions : []) as RawVersion[];
    const latest = versions
      .filter((row) => typeof row?.version === "string")
      .sort(
        (a, b) =>
          Number(b.publishTimestamp ?? 0) - Number(a.publishTimestamp ?? 0) ||
          String(b.version).localeCompare(String(a.version)),
      )[0];
    if (!latest) continue;
    const repositoryUrl =
      item.repository && typeof item.repository.url === "string"
        ? item.repository.url
        : undefined;
    const repositoryDir =
      item.repository && typeof item.repository.directory === "string"
        ? item.repository.directory
        : undefined;
    entries.push({
      name: item.name,
      title: text(item.title),
      description: text(item.description),
      version: String(latest.version),
      homepage: typeof item.homepage === "string" ? item.homepage : undefined,
      repository: repositoryUrl
        ? `${repositoryUrl}${repositoryDir ? `#${repositoryDir}` : ""}`
        : undefined,
      category:
        item.metadata && typeof item.metadata.category === "string"
          ? item.metadata.category
          : undefined,
      engines: engines(latest.engines),
    });
  }
  const categories: DshMarketCategory[] = Object.entries(
    document.metadata?.categories ?? {},
  ).map(([id, value]) => ({ id, title: text(value?.title) }));
  return { source, fetchedAt: Date.now(), entries, categories };
}

/**
 * npm tarballs must stay under their `package/` root. Rejecting absolute paths
 * and `..` segments keeps a hostile archive from escaping the cache directory.
 */
export function isSafeTarballEntry(line: string): boolean {
  const clean = line.trim().replace(/^\.\//, "");
  if (!clean) return true;
  return clean.startsWith("package/") && !clean.startsWith("/") && !clean.split("/").includes("..");
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "wanderpilot" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.json();
}

async function readCachedIndex(path: string): Promise<CachedIndex | undefined> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as CachedIndex;
    if (!parsed || typeof parsed !== "object" || !parsed.raw) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * Loads the index once per 10 minutes. A stale disk copy is still usable when
 * every mirror is unreachable, so the importer keeps working offline.
 */
export async function loadDshMarketIndex(options: {
  cachePath: string;
  refresh?: boolean;
}): Promise<{ index: MarketIndex; cached: boolean; warnings: string[] }> {
  const warnings: string[] = [];
  const cached = await readCachedIndex(options.cachePath);
  const fresh = cached && Date.now() - cached.fetchedAt < INDEX_TTL_MS;
  if (cached && fresh && !options.refresh) {
    return { index: normalizeDshMarketIndex(cached.raw, cached.source), cached: true, warnings };
  }
  for (const url of INDEX_URLS) {
    try {
      const raw = await fetchJson(url, INDEX_TIMEOUT_MS);
      const index = normalizeDshMarketIndex(raw, url);
      await mkdir(dirname(options.cachePath), { recursive: true });
      await writeFile(
        options.cachePath,
        JSON.stringify({ fetchedAt: Date.now(), source: url, raw }),
        "utf8",
      );
      return { index, cached: false, warnings };
    } catch (error) {
      warnings.push(`${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (cached) {
    warnings.push("Index mirrors unreachable; using the cached copy.");
    return { index: normalizeDshMarketIndex(cached.raw, cached.source), cached: true, warnings };
  }
  throw new Error(`Could not load the dsh market index. ${warnings.join(" · ")}`);
}

export function queryDshMarket(index: MarketIndex, query: DshMarketQuery = {}): DshMarketPage {
  const needle = (query.query ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(query.limit ?? 60, 1), 200);
  const matched = index.entries.filter((entry) => {
    if (query.category && entry.category !== query.category) return false;
    if (!needle) return true;
    return [
      entry.name,
      entry.title.en,
      entry.title.zh,
      entry.description.en,
      entry.description.zh,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle));
  });
  return {
    entries: matched.slice(0, limit),
    total: matched.length,
    categories: index.categories,
    source: index.source,
    cached: false,
    warnings: [],
  };
}

function fileSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/^@/, "")
      .replace(/[/\\]+/g, "-")
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 64) || "plugin"
  );
}

function registryPath(name: string): string {
  return name.startsWith("@") ? name.replace("/", "%2F") : encodeURIComponent(name);
}

async function registryMetadata(
  name: string,
  version: string,
): Promise<{ tarball: string; version: string } | undefined> {
  for (const registry of REGISTRIES) {
    try {
      const document = (await fetchJson(
        `${registry}/${registryPath(name)}`,
        INDEX_TIMEOUT_MS,
      )) as {
        versions?: Record<string, { dist?: { tarball?: unknown } }>;
        "dist-tags"?: { latest?: unknown };
      };
      const versions = document.versions ?? {};
      const latest =
        typeof document["dist-tags"]?.latest === "string"
          ? document["dist-tags"].latest
          : undefined;
      // The index pins a version; fall back to the registry's latest only when
      // that exact version is gone, so a stale index still yields something.
      const resolved =
        versions[version] !== undefined
          ? version
          : latest && versions[latest]
            ? latest
            : Object.keys(versions).at(-1);
      const tarball = resolved ? versions[resolved]?.dist?.tarball : undefined;
      if (typeof tarball === "string" && resolved) return { tarball, version: resolved };
    } catch {
      // Try the mirror; the caller reports one failure per package.
    }
  }
  return undefined;
}

/**
 * Downloads and extracts one npm tarball. Entries must stay under the npm
 * `package/` root; anything absolute or containing `..` aborts the extraction so
 * a malicious tarball cannot write outside the cache directory.
 */
async function ensurePackage(
  entry: DshMarketEntry,
  cacheRoot: string,
): Promise<string | undefined> {
  const slugDir = join(cacheRoot, fileSlug(entry.name));
  const indexed = join(slugDir, entry.version);
  if (existsSync(join(indexed, "package.json"))) return indexed;
  const metadata = await registryMetadata(entry.name, entry.version);
  if (!metadata) return undefined;
  const dir = join(slugDir, metadata.version);
  if (existsSync(join(dir, "package.json"))) return dir;
  // A fetch that times out throws; without this the throw escaped into the
  // batch loop and took the remaining packages with it. One slow tarball must
  // cost exactly one package.
  let response: Response;
  try {
    response = await fetch(metadata.tarball, {
      headers: { "user-agent": "wanderpilot" },
      signal: AbortSignal.timeout(PACKAGE_TIMEOUT_MS),
    });
  } catch {
    return undefined;
  }
  if (!response.ok) return undefined;
  const archive = `${dir}.tgz`;
  await mkdir(slugDir, { recursive: true });
  // The body read is covered by the same deadline and can abort mid-stream.
  let body: Buffer;
  try {
    body = Buffer.from(await response.arrayBuffer());
  } catch {
    return undefined;
  }
  await writeFile(archive, body);
  const listing = spawnSync("tar", ["-tzf", archive], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: PACKAGE_TIMEOUT_MS,
  });
  if (listing.status !== 0) {
    await rm(archive, { force: true });
    return undefined;
  }
  const unsafe = String(listing.stdout)
    .split("\n")
    .some((line) => {
      const clean = line.trim();
      return clean.length > 0 && !isSafeTarballEntry(clean);
    });
  if (unsafe) {
    await rm(archive, { force: true });
    return undefined;
  }
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const extraction = spawnSync(
    "tar",
    ["-xzf", archive, "-C", dir, "--strip-components=1"],
    { encoding: "utf8", timeout: PACKAGE_TIMEOUT_MS },
  );
  await rm(archive, { force: true });
  if (extraction.status !== 0 || !existsSync(join(dir, "package.json"))) {
    await rm(dir, { recursive: true, force: true });
    return undefined;
  }
  return dir;
}

/**
 * Downloads the selected market packages into the app profile and runs the same
 * classifier as a local installation. The extracted directories stay cached so
 * the later import step can read the assets again without a second download.
 */
export async function fetchDshMarketPackages(options: {
  index: MarketIndex;
  names: string[];
  cacheRoot: string;
  existingPluginIds: string[];
}): Promise<{ items: DshImportItem[]; warnings: string[] }> {
  const warnings: string[] = [];
  const installed = new Set(options.existingPluginIds);
  const byName = new Map(options.index.entries.map((entry) => [entry.name, entry]));
  const items: DshImportItem[] = [];
  for (const name of new Set(options.names)) {
    const entry = byName.get(name);
    if (!entry) {
      warnings.push(`${name}: not in the current index`);
      continue;
    }
    try {
      const dir = await ensurePackage(entry, options.cacheRoot);
      if (!dir) {
        warnings.push(`${name}: download or extraction failed`);
        continue;
      }
      const item = await inspectDshPackage({
        pkgDir: dir,
        name: entry.name,
        profile: "market",
        installed,
      });
      if (!item) {
        warnings.push(`${name}: package has no readable manifest`);
        continue;
      }
      items.push(item);
    } catch (error) {
      warnings.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { items, warnings };
}
