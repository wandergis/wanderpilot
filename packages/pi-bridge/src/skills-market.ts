import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type {
  InstalledMarketSkill,
  SkillMarketInstallInput,
  SkillMarketInstallResult,
  SkillMarketItem,
} from "@pi-workbench/plugin-api";

/**
 * skills.sh publishes an unauthenticated search endpoint used by its own site.
 * The documented `/api/v1/*` routes require a Vercel OIDC token, which a local
 * desktop app cannot mint, so search uses the public route and installation
 * resolves the source repository directly on GitHub.
 */
const SEARCH_URL = "https://www.skills.sh/api/search";
const CODELOAD_URL = "https://codeload.github.com";
const SEARCH_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;
const MAX_ARCHIVE_BYTES = 60 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 20_000;
const MAX_SKILL_BYTES = 256 * 1024;
const MAX_SCAN_DEPTH = 8;
const GITHUB_SOURCE = /^[\w.-]+\/[\w.-]+$/;
const REGISTRY_FILE = "registry.json";

export interface SkillCandidate {
  /** Absolute directory that contains SKILL.md. */
  dir: string;
  name: string;
  description?: string;
}

export function normalizeSkillName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Picks a folder or skill name for one market entry. The plain slug stays the
 * default; when another repository already owns it, the source is appended so
 * identical names can coexist. The result is valid for both folder names and
 * the Agent Skills `name` field.
 */
export function uniqueSkillKey(
  slug: string,
  source: string,
  taken: Iterable<string>,
): string {
  const base = normalizeSkillName(slug) || "skill";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  const suffix = normalizeSkillName(source) || "market";
  let candidate = `${base}-${suffix}`;
  let index = 2;
  while (used.has(candidate)) candidate = `${base}-${suffix}-${index++}`;
  return candidate;
}

/**
 * Replaces (or inserts) the `name` field in a SKILL.md frontmatter block,
 * leaving the body and every other field untouched.
 */
export function rewriteSkillFrontmatterName(content: string, name: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return content;
  const lines = match[1].split(/\r?\n/);
  const index = lines.findIndex((line) => /^name:\s*/.test(line));
  if (index === -1) lines.unshift(`name: ${name}`);
  else lines[index] = `name: ${name}`;
  return `---\n${lines.join("\n")}\n---${content.slice(match[0].length)}`;
}

/** Matches one tracked install against a market hit, including legacy rows. */
export function sameMarketSkill(
  installed: InstalledMarketSkill,
  input: Pick<SkillMarketInstallInput, "marketId" | "source" | "slug">,
): boolean {
  if (installed.marketId && input.marketId) return installed.marketId === input.marketId;
  return (
    installed.source === input.source &&
    normalizeSkillName(installed.slug) === normalizeSkillName(input.slug)
  );
}

/** Rejects absolute paths and `..` segments before a tarball is extracted. */
export function isSafeSkillArchiveEntry(line: string): boolean {
  const clean = line.trim();
  if (!clean) return true;
  if (clean.startsWith("/") || clean.startsWith("\\")) return false;
  return !clean.split(/[\\/]/).includes("..");
}

/**
 * Reads the small YAML subset skills use: single-line `name` and
 * `description`. Block scalars are accepted but left empty.
 */
export function parseSkillFrontmatter(content: string): {
  name?: string;
  description?: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return {};
  const fields: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) continue;
    let value = pair[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value === ">" || value === "|" || value === ">-" || value === "|-") value = "";
    fields[pair[1]] = value;
  }
  return { name: fields.name, description: fields.description };
}

/**
 * Matches the skills.sh slug (or display name) against the folder name and the
 * SKILL.md `name`. A repository with exactly one skill is unambiguous even when
 * its folder was renamed.
 */
export function pickSkillCandidate(
  candidates: SkillCandidate[],
  slug: string,
  name?: string,
): SkillCandidate | undefined {
  const targets = new Set(
    [slug, name].filter((value): value is string => Boolean(value)).map(normalizeSkillName),
  );
  const matched = candidates.find((candidate) => {
    if (targets.has(normalizeSkillName(basename(candidate.dir)))) return true;
    return targets.has(normalizeSkillName(candidate.name));
  });
  if (matched) return matched;
  return candidates.length === 1 ? candidates[0] : undefined;
}

function normalizeItem(raw: {
  id?: unknown;
  source?: unknown;
  skillId?: unknown;
  name?: unknown;
  installs?: unknown;
}): SkillMarketItem | undefined {
  if (
    typeof raw.id !== "string" ||
    typeof raw.source !== "string" ||
    typeof raw.skillId !== "string" ||
    typeof raw.name !== "string"
  ) {
    return undefined;
  }
  return {
    id: raw.id,
    source: raw.source,
    slug: raw.skillId,
    name: raw.name,
    installs: typeof raw.installs === "number" ? raw.installs : 0,
    url: `https://www.skills.sh/${raw.id}`,
    installable: GITHUB_SOURCE.test(raw.source),
  };
}

export async function searchSkillsMarket(query: string, limit = 30): Promise<SkillMarketItem[]> {
  const needle = query.trim();
  if (needle.length < 2) return [];
  const size = Math.min(Math.max(limit, 1), 100);
  const response = await fetch(
    `${SEARCH_URL}?q=${encodeURIComponent(needle)}&limit=${size}`,
    {
      headers: { accept: "application/json", "user-agent": "pi-workbench" },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`skills.sh search failed: HTTP ${response.status}`);
  const payload = (await response.json()) as { skills?: unknown };
  const rows = Array.isArray(payload.skills) ? payload.skills : [];
  const seen = new Set<string>();
  const items: SkillMarketItem[] = [];
  for (const row of rows) {
    const item = normalizeItem((row ?? {}) as Record<string, unknown>);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return items.sort((left, right) => right.installs - left.installs).slice(0, size);
}

async function downloadArchive(
  source: string,
  target: string,
): Promise<{ ok: boolean; etag?: string }> {
  const [owner, repo] = source.split("/");
  for (const ref of ["HEAD", "main", "master"]) {
    try {
      const response = await fetch(`${CODELOAD_URL}/${owner}/${repo}/tar.gz/${ref}`, {
        headers: { "user-agent": "pi-workbench" },
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) continue;
      const declared = Number(response.headers.get("content-length") ?? 0);
      if (declared > MAX_ARCHIVE_BYTES) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.byteLength > MAX_ARCHIVE_BYTES) continue;
      await writeFile(target, bytes);
      return { ok: true, etag: response.headers.get("etag") ?? undefined };
    } catch {
      // Try the next ref; the caller reports a single failure.
    }
  }
  return { ok: false };
}

async function extractArchive(archive: string, destination: string): Promise<boolean> {
  const listing = spawnSync("tar", ["-tzf", archive], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: DOWNLOAD_TIMEOUT_MS,
  });
  if (listing.status !== 0) return false;
  const entries = String(listing.stdout)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (entries.length === 0 || entries.length > MAX_ARCHIVE_ENTRIES) return false;
  if (entries.some((entry) => !isSafeSkillArchiveEntry(entry))) return false;
  await mkdir(destination, { recursive: true });
  const extraction = spawnSync(
    "tar",
    ["-xzf", archive, "-C", destination, "--strip-components=1"],
    { encoding: "utf8", timeout: DOWNLOAD_TIMEOUT_MS },
  );
  return extraction.status === 0;
}

async function collectCandidates(
  root: string,
  depth = 0,
): Promise<SkillCandidate[]> {
  if (depth > MAX_SCAN_DEPTH) return [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const skillFile = entries.find(
    (entry) => entry.isFile() && entry.name.toLowerCase() === "skill.md",
  );
  if (skillFile) {
    try {
      const info = await lstat(join(root, skillFile.name));
      if (info.size > MAX_SKILL_BYTES) return [];
      const parsed = parseSkillFrontmatter(await readFile(join(root, skillFile.name), "utf8"));
      return [{ dir: root, name: parsed.name ?? basename(root), description: parsed.description }];
    } catch {
      return [];
    }
  }
  const found: SkillCandidate[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    found.push(...(await collectCandidates(join(root, entry.name), depth + 1)));
  }
  return found;
}

async function hasSymlink(root: string): Promise<boolean> {
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isSymbolicLink()) return true;
    if (entry.isDirectory() && (await hasSymlink(path))) return true;
  }
  return false;
}

/**
 * Downloads one GitHub repository archive, resolves the skill folder and copies
 * it into the caller-provided root. Skills are instructions and assets only;
 * nothing is executed here.
 */
export async function installSkillFromMarket(options: {
  input: SkillMarketInstallInput;
  destinationRoot: string;
  /** Exact target folder, used by updates to overwrite the tracked path. */
  destination?: string;
  /** Names already visible to Pi; a duplicate gets a source suffix. */
  existingNames?: Iterable<string>;
  /** Forces the installed name, used by updates to keep the tracked identity. */
  skillName?: string;
  cacheRoot: string;
  /** Replaces an existing directory only when the caller confirmed an update. */
  overwrite?: boolean;
}): Promise<SkillMarketInstallResult> {
  const { input, destinationRoot, cacheRoot, overwrite = false } = options;
  if (!GITHUB_SOURCE.test(input.source)) {
    throw new Error("Only GitHub repositories can be installed automatically.");
  }
  const slug = normalizeSkillName(input.slug);
  if (!slug) throw new Error("Invalid skill slug.");
  await mkdir(cacheRoot, { recursive: true });
  const workspace = await mkdtemp(join(cacheRoot, "install-"));
  const archive = join(workspace, "source.tgz");
  const extracted = join(workspace, "source");
  try {
    const download = await downloadArchive(input.source, archive);
    if (!download.ok) {
      throw new Error(`Could not download ${input.source}.`);
    }
    if (!(await extractArchive(archive, extracted))) {
      throw new Error(`${input.source} is not a safe tarball.`);
    }
    const candidates = await collectCandidates(extracted);
    const chosen = pickSkillCandidate(candidates, input.slug, input.name);
    if (!chosen) {
      const names = candidates.map((candidate) => basename(candidate.dir)).slice(0, 8);
      throw new Error(
        names.length > 0
          ? `Skill "${input.slug}" was not found. Candidates: ${names.join(", ")}`
          : `No SKILL.md found in ${input.source}.`,
      );
    }
    if (await hasSymlink(chosen.dir)) {
      throw new Error(`Skill "${input.slug}" contains symbolic links.`);
    }
    const originalName = normalizeSkillName(chosen.name || slug);
    const installedName = options.skillName
      ? normalizeSkillName(options.skillName)
      : uniqueSkillKey(
          originalName,
          input.source,
          [...(options.existingNames ?? [])].map(normalizeSkillName),
        );
    const destination = options.destination
      ? resolve(options.destination)
      : resolve(join(destinationRoot, slug));
    if (existsSync(destination) && !overwrite) {
      throw new Error(`Skill "${slug}" is already installed at ${destination}.`);
    }
    await mkdir(destinationRoot, { recursive: true });
    if (existsSync(destination)) {
      // Stage the replacement first so a failed copy never removes the old skill.
      const staging = `${destination}.staging-${randomUUID()}`;
      const backup = `${destination}.backup-${randomUUID()}`;
      await cp(chosen.dir, staging, { recursive: true, dereference: false });
      await rename(destination, backup);
      try {
        await rename(staging, destination);
      } catch (error) {
        await rename(backup, destination).catch(() => undefined);
        await rm(staging, { recursive: true, force: true }).catch(() => undefined);
        throw error;
      }
      await rm(backup, { recursive: true, force: true }).catch(() => undefined);
    } else {
      await cp(chosen.dir, destination, { recursive: true, dereference: false });
    }
    if (!existsSync(join(destination, "SKILL.md"))) {
      await rm(destination, { recursive: true, force: true });
      throw new Error(`Failed to copy skill "${input.slug}".`);
    }
    if (options.skillName || installedName !== originalName) {
      const skillFile = join(destination, "SKILL.md");
      const content = await readFile(skillFile, "utf8");
      const renamed = rewriteSkillFrontmatterName(content, installedName);
      if (renamed !== content) await writeFile(skillFile, renamed, "utf8");
    }
    return {
      path: destination,
      name: installedName,
      description: chosen.description,
      scope: input.scope,
      etag: download.etag,
    };
  } finally {
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}

function registryPath(appDataDir: string): string {
  return join(appDataDir, "skills-market", REGISTRY_FILE);
}

function isRegistryEntry(value: unknown): value is InstalledMarketSkill {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.path === "string" &&
    typeof row.name === "string" &&
    (row.marketId === undefined || typeof row.marketId === "string") &&
    typeof row.source === "string" &&
    typeof row.slug === "string" &&
    (row.scope === "profile" || row.scope === "project") &&
    typeof row.installedAt === "number"
  );
}

async function readRegistry(appDataDir: string): Promise<InstalledMarketSkill[]> {
  try {
    const parsed = JSON.parse(await readFile(registryPath(appDataDir), "utf8")) as {
      skills?: unknown;
    };
    if (!Array.isArray(parsed.skills)) return [];
    return parsed.skills.filter(isRegistryEntry);
  } catch {
    return [];
  }
}

async function writeRegistry(
  appDataDir: string,
  skills: InstalledMarketSkill[],
): Promise<void> {
  const path = registryPath(appDataDir);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ skills }, null, 2), "utf8");
}

/**
 * Returns tracked installs, dropping entries whose directory disappeared (for
 * example after deleting a project) so the Skills page never shows ghost rows.
 */
export async function listInstalledMarketSkills(
  appDataDir: string,
): Promise<InstalledMarketSkill[]> {
  const skills = await readRegistry(appDataDir);
  const alive = skills.filter((skill) => existsSync(skill.path));
  if (alive.length !== skills.length) await writeRegistry(appDataDir, alive);
  return alive.sort((left, right) => right.installedAt - left.installedAt);
}

export async function getInstalledMarketSkill(
  appDataDir: string,
  path: string,
): Promise<InstalledMarketSkill | undefined> {
  const target = resolve(path);
  return (await listInstalledMarketSkills(appDataDir)).find(
    (skill) => resolve(skill.path) === target,
  );
}

export async function saveInstalledMarketSkill(
  appDataDir: string,
  entry: InstalledMarketSkill,
): Promise<void> {
  const target = resolve(entry.path);
  const skills = await readRegistry(appDataDir);
  await writeRegistry(appDataDir, [
    ...skills.filter((skill) => resolve(skill.path) !== target),
    { ...entry, path: target },
  ]);
}

export async function forgetInstalledMarketSkill(
  appDataDir: string,
  path: string,
): Promise<void> {
  const target = resolve(path);
  const skills = await readRegistry(appDataDir);
  await writeRegistry(
    appDataDir,
    skills.filter((skill) => resolve(skill.path) !== target),
  );
}

/**
 * Codeload exposes one stable ETag per repository revision, so a HEAD request
 * per source is enough. Comparing a downloaded archive would cost a full tarball
 * per check; comparing commit SHAs would need the rate-limited GitHub API.
 */
export async function checkSkillMarketUpdates(
  appDataDir: string,
): Promise<{ skills: InstalledMarketSkill[]; warnings: string[] }> {
  const skills = await listInstalledMarketSkills(appDataDir);
  const warnings: string[] = [];
  const sources = [...new Set(skills.map((skill) => skill.source))];
  const etags = new Map<string, string>();
  for (const source of sources) {
    if (!GITHUB_SOURCE.test(source)) {
      warnings.push(`${source}: unsupported source`);
      continue;
    }
    try {
      const response = await fetch(`${CODELOAD_URL}/${source}/tar.gz/HEAD`, {
        method: "HEAD",
        headers: { "user-agent": "pi-workbench" },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        warnings.push(`${source}: HTTP ${response.status}`);
        continue;
      }
      const etag = response.headers.get("etag");
      if (!etag) {
        warnings.push(`${source}: missing ETag`);
        continue;
      }
      etags.set(source, etag);
    } catch (error) {
      warnings.push(`${source}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const checkedAt = Date.now();
  const next = skills.map((skill) => {
    const remote = etags.get(skill.source);
    if (!remote) return skill;
    return {
      ...skill,
      remoteEtag: remote,
      checkedAt,
      updateAvailable: Boolean(skill.etag && skill.etag !== remote),
    };
  });
  await writeRegistry(appDataDir, next);
  return { skills: next, warnings };
}

