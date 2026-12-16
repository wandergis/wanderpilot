import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { HarnessPackageInfo } from "@wanderpilot/plugin-api";

/**
 * Pi ecosystem packages that ship with the workbench. They stay ordinary Pi
 * packages: the only thing this app owns is which of them are declared in the
 * workbench profile's settings and therefore loaded by DefaultResourceLoader.
 */
export const HARNESS_PACKAGES = [
  {
    id: "subagents",
    name: "@tintinweb/pi-subagents",
    title: "Subagents",
    description: "Parallel child agents with their own context windows, plus background result retrieval.",
    tools: ["Agent", "get_subagent_result", "steer_subagent", "SubagentWorkflow"],
    skills: ["workflow-authoring"],
  },
  {
    id: "ask-user-question",
    name: "@juicesharp/rpiv-ask-user-question",
    title: "Ask user question",
    description: "Structured multiple-choice questions answered inline in the conversation.",
    tools: ["ask_user_question"],
  },
  {
    id: "todo",
    name: "@juicesharp/rpiv-todo",
    title: "Todo",
    description: "A persistent task graph with dependencies and in-progress tracking.",
    tools: ["todo"],
  },
  {
    id: "mcp",
    name: "pi-mcp-adapter",
    title: "MCP adapter",
    description: "MCP gateway for installing, authenticating and calling Model Context Protocol servers.",
    tools: ["mcp"],
  },
  {
    id: "processes",
    name: "@aliou/pi-processes",
    title: "Processes",
    description: "Long-running background processes with output history and log watches.",
    tools: ["process"],
    skills: ["pi-processes"],
  },
  {
    id: "fff",
    name: "@ff-labs/pi-fff",
    title: "Fast search",
    description: "Native fuzzy file search and grep with ranked results.",
    tools: ["ffgrep", "fffind", "fff-multi-grep"],
  },
  {
    /**
     * No tools: image-guard works through the `tool_result`, `message_end` and
     * `context` hooks plus an `/imageguard` command. That is why its card shows
     * no tool list and never gets the "live" badge — `liveTools` is matched
     * against registered tools, and there are none to match.
     */
    id: "image-guard",
    name: "pi-image-guard",
    title: "Image guard",
    description:
      "Shrinks oversized images from tools, replaces ones that cannot be decoded, and keeps history under an image byte budget.",
    tools: [],
  },
] as const;

export type HarnessPackageId = (typeof HARNESS_PACKAGES)[number]["id"];

interface HarnessStateFile {
  disabled?: string[];
}

export interface InstalledHarnessPackage {
  id: string;
  source: string;
  path: string;
  kind: "npm" | "local";
}

interface HarnessInstalledFile {
  installed?: InstalledHarnessPackage[];
}

const nodeRequire = createRequire(import.meta.url);

/** Resolve a package root without importing its TypeScript entry. */
export function resolvePackageRoot(name: string): string | undefined {
  try {
    return dirname(nodeRequire.resolve(`${name}/package.json`));
  } catch {
    try {
      return dirname(nodeRequire.resolve(name));
    } catch {
      return undefined;
    }
  }
}

function statePath(agentDir: string): string {
  return join(agentDir, "harness.json");
}

/**
 * Electron cannot `dlopen` a library that lives inside `app.asar`, and ffi-based
 * loaders (fff) call `dlopen` directly instead of going through the patched
 * `process.dlopen`. Harness packages are listed in `asarUnpack`, so load them
 * from the unpacked mirror and their nested dependencies resolve to real files
 * as well.
 */
export function unpackedHarnessPath(
  path: string,
  exists: (candidate: string) => boolean = existsSync,
): string {
  const marker = `${sep}app.asar${sep}`;
  const index = path.indexOf(marker);
  if (index < 0) return path;
  const candidate = `${path.slice(0, index)}${sep}app.asar.unpacked${sep}${path.slice(
    index + marker.length,
  )}`;
  return exists(candidate) ? candidate : path;
}

function installedPath(agentDir: string): string {
  return join(agentDir, "packages.json");
}

function slug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/^@/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "extension"
  );
}

function normalizeSource(source: string): { source: string; kind: "npm" | "local" } {
  const trimmed = source.trim();
  if (isAbsolute(trimmed) || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return { source: resolve(trimmed), kind: "local" };
  }
  if (/^(npm:|git:|https?:|ssh:)/.test(trimmed)) {
    return { source: trimmed, kind: "npm" };
  }
  return { source: `npm:${trimmed}`, kind: "npm" };
}

export async function readInstalledHarnessPackages(
  agentDir: string,
): Promise<InstalledHarnessPackage[]> {
  try {
    const raw = JSON.parse(await readFile(installedPath(agentDir), "utf8")) as HarnessInstalledFile;
    if (!Array.isArray(raw.installed)) return [];
    return raw.installed.filter(
      (entry): entry is InstalledHarnessPackage =>
        Boolean(entry) &&
        typeof entry.id === "string" &&
        typeof entry.source === "string" &&
        typeof entry.path === "string" &&
        (entry.kind === "npm" || entry.kind === "local"),
    );
  } catch {
    return [];
  }
}

async function writeInstalledHarnessPackages(
  agentDir: string,
  installed: InstalledHarnessPackage[],
): Promise<void> {
  await mkdir(agentDir, { recursive: true });
  await writeFile(
    installedPath(agentDir),
    `${JSON.stringify({ installed }, null, 2)}\n`,
    "utf8",
  );
}

export async function readHarnessDisabled(agentDir: string): Promise<string[]> {
  try {
    const raw = JSON.parse(await readFile(statePath(agentDir), "utf8")) as HarnessStateFile;
    const known = new Set<string>([
      ...HARNESS_PACKAGES.map((entry) => entry.id),
      ...(await readInstalledHarnessPackages(agentDir)).map((entry) => entry.id),
    ]);
    return Array.isArray(raw.disabled)
      ? [
          ...new Set(
            raw.disabled.filter(
              (id): id is string => typeof id === "string" && known.has(id),
            ),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

export async function writeHarnessDisabled(agentDir: string, disabled: string[]): Promise<void> {
  await mkdir(agentDir, { recursive: true });
  const known = new Set<string>([
    ...HARNESS_PACKAGES.map((entry) => entry.id),
    ...(await readInstalledHarnessPackages(agentDir)).map((entry) => entry.id),
  ]);
  const clean = [...new Set(disabled.filter((id) => known.has(id)))];
  await writeFile(statePath(agentDir), `${JSON.stringify({ disabled: clean }, null, 2)}\n`, "utf8");
}

export async function harnessSnapshot(agentDir: string): Promise<HarnessPackageInfo[]> {
  const disabled = new Set(await readHarnessDisabled(agentDir));
  const bundled: HarnessPackageInfo[] = HARNESS_PACKAGES.map((entry) => {
    const path = resolvePackageRoot(entry.name);
    return {
      ...entry,
      tools: [...entry.tools],
      path: path ?? entry.name,
      available: Boolean(path && existsSync(path)),
      enabled: !disabled.has(entry.id),
      kind: "bundled",
      removable: false,
    };
  });
  const installed = await readInstalledHarnessPackages(agentDir);
  const extra: HarnessPackageInfo[] = [];
  for (const entry of installed) {
    const info = await describePackage(entry);
    extra.push({
      ...info,
      enabled: !disabled.has(entry.id),
    });
  }
  return [...bundled, ...extra];
}

/** Absolute package roots for the loader; disabled packages are omitted entirely. */
export async function enabledHarnessSources(agentDir: string): Promise<string[]> {
  const disabled = new Set(await readHarnessDisabled(agentDir));
  const sources = HARNESS_PACKAGES.filter((entry) => !disabled.has(entry.id))
    .map((entry) => resolvePackageRoot(entry.name))
    .filter((path): path is string => Boolean(path))
    .map((path) => unpackedHarnessPath(path));
  const installed = await readInstalledHarnessPackages(agentDir);
  for (const entry of installed) {
    if (disabled.has(entry.id)) continue;
    if (existsSync(entry.path)) sources.push(entry.path);
  }
  return sources;
}

async function describePackage(
  entry: InstalledHarnessPackage,
): Promise<HarnessPackageInfo> {
  const available = existsSync(entry.path);
  let name = entry.source.replace(/^npm:/, "");
  let description = "";
  let version: string | undefined;
  if (available) {
    try {
      const manifest = JSON.parse(
        await readFile(join(entry.path, "package.json"), "utf8"),
      ) as { name?: string; description?: string; version?: string };
      if (manifest.name) name = manifest.name;
      if (manifest.description) description = manifest.description;
      if (manifest.version) version = manifest.version;
    } catch {
      name = basename(entry.path);
    }
  }
  return {
    id: entry.id,
    name,
    title: name.split("/").pop() ?? name,
    description: description || entry.path,
    version,
    tools: [],
    path: entry.path,
    available,
    enabled: true,
    kind: entry.kind,
    source: entry.source,
    removable: true,
  };
}

function createPackageManager(agentDir: string, cwd: string): DefaultPackageManager {
  return new DefaultPackageManager({
    cwd,
    agentDir,
    settingsManager: SettingsManager.inMemory({}, { projectTrusted: true }),
  });
}

/**
 * Installs a third-party Pi package into this app's profile. Only the public
 * package manager is used, so npm/git sources keep the exact semantics Pi has.
 */
export async function installHarnessPackage(
  agentDir: string,
  cwd: string,
  rawSource: string,
): Promise<InstalledHarnessPackage> {
  const { source, kind } = normalizeSource(rawSource);
  const manager = createPackageManager(agentDir, cwd);
  await manager.install(source);
  const path = manager.getInstalledPath(source, "user") ?? (kind === "local" ? source : undefined);
  if (!path) throw new Error(`Pi package manager could not resolve ${source}`);
  let identity = source.replace(/^npm:/, "");
  try {
    const manifest = JSON.parse(await readFile(join(path, "package.json"), "utf8")) as {
      name?: string;
    };
    if (manifest.name) identity = manifest.name;
  } catch {
    // Keep the source string as the identity.
  }
  const id = `user-${slug(identity)}`;
  const installed = (await readInstalledHarnessPackages(agentDir)).filter(
    (entry) => entry.id !== id,
  );
  const record: InstalledHarnessPackage = { id, source, path, kind };
  await writeInstalledHarnessPackages(agentDir, [...installed, record]);
  return record;
}

export async function removeHarnessPackage(
  agentDir: string,
  cwd: string,
  id: string,
): Promise<void> {
  const installed = await readInstalledHarnessPackages(agentDir);
  const record = installed.find((entry) => entry.id === id);
  if (!record) throw new Error(`Unknown extension: ${id}`);
  if (record.kind === "npm") {
    try {
      await createPackageManager(agentDir, cwd).remove(record.source);
    } catch {
      // The package folder may already be gone; dropping the record is enough.
    }
  }
  const disabled = (await readHarnessDisabled(agentDir)).filter((entry) => entry !== id);
  await writeHarnessDisabled(agentDir, disabled);
  await writeInstalledHarnessPackages(
    agentDir,
    installed.filter((entry) => entry.id !== id),
  );
}
