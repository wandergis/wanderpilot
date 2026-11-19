import { mkdir, readFile, readdir, stat } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { piThemeToWorkbench, type WorkbenchTheme } from "@pi-workbench/plugin-api";

export interface NativePiResources {
  agentDir: string;
  extensionPaths: string[];
  skillPaths: string[];
  promptPaths: string[];
  themePaths: string[];
  themes: WorkbenchTheme[];
  settings: Record<string, unknown>;
  diagnostics: string[];
  copied: string[];
}

const EXTENSIONS = new Set([".ts", ".js", ".mjs", ".cjs"]);

export async function discoverNativePiResources(options: {
  cwd: string;
  profileDir: string;
  includeNative?: boolean;
}): Promise<NativePiResources> {
  const profileDir = resolve(options.profileDir);
  const diagnostics: string[] = [];
  await mkdir(profileDir, { recursive: true });

  if (options.includeNative === false) {
    diagnostics.push("Native Pi discovery disabled for this run.");
    return {
      agentDir: profileDir,
      extensionPaths: [],
      skillPaths: [],
      promptPaths: [],
      themePaths: [],
      themes: [],
      settings: {},
      diagnostics,
      copied: [],
    };
  }

  // The workbench owns one Pi profile. Discovery never reaches into the user's
  // `~/.pi` or `~/.agents` trees: those stay read-only and are not part of the
  // app's resource list.
  const settingsPath = join(profileDir, "settings.json");
  const settings = sanitizeSettings(await readJson(settingsPath), diagnostics);

  const extensionPaths = new Set<string>();
  for (const root of [join(profileDir, "extensions")]) {
    for (const path of await discoverExtensions(root)) extensionPaths.add(path);
  }
  for (const entry of localSettingPaths(settings, "extensions", settingsPath, profileDir)) {
    for (const path of await discoverExtensions(entry)) extensionPaths.add(path);
  }

  const skillPaths = new Set<string>();
  for (const path of [join(profileDir, "skills")]) {
    if (existsSync(path)) skillPaths.add(path);
  }
  for (const path of localSettingPaths(settings, "skills", settingsPath, profileDir)) {
    if (existsSync(path)) skillPaths.add(path);
  }

  const themePaths = new Set<string>();
  for (const path of [join(profileDir, "themes")]) {
    if (existsSync(path)) themePaths.add(path);
  }
  for (const path of localSettingPaths(settings, "themes", settingsPath, profileDir)) {
    if (existsSync(path)) themePaths.add(path);
  }

  const promptPaths = new Set<string>();
  for (const path of [join(profileDir, "prompts")]) {
    if (existsSync(path)) promptPaths.add(path);
  }
  for (const path of localSettingPaths(settings, "prompts", settingsPath, profileDir)) {
    if (existsSync(path)) promptPaths.add(path);
  }

  const themes: WorkbenchTheme[] = [];
  for (const path of themePaths) {
    for (const file of await jsonFiles(path)) {
      try {
        const parsed = piThemeToWorkbench(JSON.parse(await readFile(file, "utf8")));
        if (parsed.ok && parsed.theme) themes.push(parsed.theme);
      } catch (error) {
        diagnostics.push(`Skipped Pi theme ${file}: ${String(error)}`);
      }
    }
  }

  return {
    agentDir: profileDir,
    extensionPaths: [...extensionPaths],
    skillPaths: [...skillPaths],
    promptPaths: [...promptPaths],
    themePaths: [...themePaths],
    themes: dedupeThemes(themes),
    settings,
    diagnostics,
    copied: [],
  };
}

async function discoverExtensions(root: string): Promise<string[]> {
  if (!existsSync(root)) return [];
  const result: string[] = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(root, entry.name);
    if (entry.isFile() && EXTENSIONS.has(extname(entry.name))) {
      result.push(path);
      continue;
    }
    if (!entry.isDirectory()) continue;
    for (const index of ["index.ts", "index.js", "index.mjs", "index.cjs"]) {
      const candidate = join(path, index);
      if (existsSync(candidate)) {
        result.push(candidate);
        break;
      }
    }
  }
  return result;
}

function localSettingPaths(
  settings: Record<string, unknown>,
  key: string,
  settingsPath: string,
  profileDir: string,
): string[] {
  const value = settings[key];
  if (!Array.isArray(value)) return [];
  const base = dirname(settingsPath);
  return value
    .filter((item): item is string => typeof item === "string")
    .filter((item) => !/^(npm:|git:|https?:|ssh:)/.test(item))
    .map((item) => {
      if (item.startsWith("/")) return item;
      const candidates = [resolve(base, item), resolve(profileDir, item)];
      return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
    })
    .filter((path) => existsSync(path));
}

function sanitizeSettings(
  settings: Record<string, unknown>,
  diagnostics: string[],
): Record<string, unknown> {
  const next = { ...settings };
  // Packages are owned by the extensions page (and merged with bundled Pi
  // ecosystem packages), so the profile file must not add a second list.
  for (const key of ["packages"]) {
    if (key in next) {
      delete next[key];
    }
  }
  diagnostics.push(
    "Profile settings loaded read-only; the extensions page owns package installs.",
  );
  return next;
}

async function readJson(path: string): Promise<Record<string, unknown>> {
  if (!existsSync(path)) return {};
  try {
    const value = JSON.parse(await readFile(path, "utf8"));
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

async function jsonFiles(root: string): Promise<string[]> {
  if (!existsSync(root)) return [];
  const info = await stat(root);
  if (info.isFile()) return root.endsWith(".json") ? [root] : [];
  const entries = readdirSync(root, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => join(root, entry.name));
}

function dedupeThemes(themes: WorkbenchTheme[]): WorkbenchTheme[] {
  const seen = new Set<string>();
  return themes.filter((theme) => {
    if (seen.has(theme.id)) return false;
    seen.add(theme.id);
    return true;
  });
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function summarizeNativeResources(resources: NativePiResources): string {
  return [
    `${resources.extensionPaths.length} extensions`,
    `${resources.skillPaths.length} skill roots`,
    `${resources.themes.length} themes`,
    resources.copied.length > 0 ? `copied ${resources.copied.join(", ")}` : "no profile copies",
  ].join(" · ");
}

export function basenameWithoutExtension(path: string): string {
  return basename(path, extname(path));
}
