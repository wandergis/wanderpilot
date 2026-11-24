import { existsSync } from "node:fs";
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import {
  type DshDomDependency,
  describeForeignDom,
  findDomDependencies,
  findHostCalls,
} from "./dsh-dom-deps";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import {
  DSH_SLOT_MAP,
  parseWorkbenchTheme,
  type ThemeTokenName,
  type WorkbenchTheme,
} from "@wanderpilot/plugin-api";
import { parseDocument } from "yaml";
import { assertValidMcpEntry } from "./mcp-json";

/**
 * Import data-only parts of a dsh installation: skills, theme palettes and MCP
 * servers. Host plugins that speak Cordis are not evaluated; they are reported
 * with a porting prompt so an agent can rewrite them against the Pi/workbench
 * APIs instead of pretending a binary-compatible layer exists.
 */

export type DshClassification = "auto" | "partial" | "port";
export type DshImportKind = "skill" | "theme" | "mcp" | "plugin";

export interface DshSkillAsset {
  /** Skill name from SKILL.md frontmatter, falling back to the folder name. */
  name: string;
  description: string;
  path: string;
  /** Package-root relative files/folders referenced from the skill body. */
  assets: string[];
}

export interface DshThemeAsset {
  theme: WorkbenchTheme;
  source: string;
}

export interface DshMcpAsset {
  name: string;
  entry: Record<string, unknown>;
  source: string;
}

export interface DshImportItem {
  /** Stable id: `<kind>:<profile>:<package>:<name>`. */
  id: string;
  kind: DshImportKind;
  classification: DshClassification;
  name: string;
  description: string;
  profile: string;
  packageName?: string;
  version?: string;
  path: string;
  /** Generated plugin id for skill/theme packs; absent for MCP entries. */
  pluginId?: string;
  /** Already installed in the workbench. */
  installed?: boolean;
  reasons: string[];
  contents: string[];
  skills?: DshSkillAsset[];
  themes?: DshThemeAsset[];
  mcp?: DshMcpAsset[];
  /** Absolute path to the dsh client bundle, when this is a client plugin. */
  clientBundle?: string;
  /** Workbench slot the shell hosts it in. */
  clientSlot?: string;
  /** Present when at least part of the plugin needs an LLM-assisted port. */
  portPrompt?: string;
  /**
   * What carries over and what does not, one line per capability.
   *
   * `reasons` is prose meant to be read once. This is meant to be scanned and
   * compared across packages: every entry names a capability, says whether it
   * transferred, and — when it did not — what it would take.
   */
  compatibility?: DshCompatibilityEntry[];
}

export interface DshCompatibilityEntry {
  /** The dsh capability, e.g. "dsh.client", "Cordis 工具注册". */
  capability: string;
  /** `native` works as-is, `partial` needs rewriting, `none` cannot transfer. */
  status: "native" | "partial" | "none";
  /** Where the original lives, so a port has something to read. */
  source?: string;
  /** What the workbench offers instead, or why there is nothing. */
  note?: string;
}

export interface DshScanReport {
  home: string;
  profiles: string[];
  items: DshImportItem[];
  warnings: string[];
  scannedAt: number;
}

export interface DshImportSelection {
  ids: string[];
  overwrite?: boolean;
}

export interface DshImportResult {
  imported: string[];
  skipped: Array<{ id: string; reason: string }>;
  pluginIds: string[];
  warnings: string[];
  /** Theme ids that landed on disk, in the order they were imported. */
  themeIds: string[];
}

interface DshManifest {
  name?: string;
  version?: string;
  description?: string;
  main?: string;
  dependencies?: Record<string, string>;
  dsh?: {
    bundle?: { patch?: string };
    client?: { platform?: string; inject?: string[] };
    profile?: { bundles?: string[] };
  };
}

/**
 * Where a dsh client bundle may live. Measured, not invented: the market ships
 * `client.js`, `lib/client.js` and `client/client.js` in roughly equal numbers.
 */
const CLIENT_BUNDLE_CANDIDATES = [
  "client.js",
  "client.mjs",
  "lib/client.js",
  "client/client.js",
  "client/index.js",
  "src/client.ts",
];

/**
 * Picks the slot a client plugin's components should land in.
 *
 * A dsh plugin can register into several slots at once (tiny-aquarium uses three)
 * but a workbench UI contribution names exactly one. The first supported slot it
 * registers into wins; the rest still render inside that same host, because the
 * shell filters by `entry.target`.
 */
function primaryClientSlot(source: string): string {
  // Prefer a slot we can host, in the plugin's own declaration order.
  const declared = [...source.matchAll(/["']([a-z][a-z0-9.]*\.[a-z][a-z0-9.]*)["']/g)].map(
    (match) => match[1]!,
  );
  for (const slot of declared) {
    const target = slotTarget(slot);
    if (target) return target;
  }
  // Nothing recognised. Land it in the overlay rather than inventing a panel:
  // an ambient widget is visible without displacing anything.
  return "overlay.persistent";
}

/**
 * Which of our slots a dsh slot lands in, for the shell's initial placement.
 *
 * This used to be a hand-kept copy of `DSH_SLOT_MAP`, and it drifted exactly as
 * a hand-kept copy does: four composer slots were added to the real map and this
 * one still did not know them, so emoji-panel — a button next to the input box —
 * was mounted into the full-window overlay.
 *
 * It is derived now, from the same table the runtime uses.
 */
function slotTarget(slot: string): string | undefined {
  return DSH_SLOT_MAP[slot];
}

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "build", ".cache"]);

export function dshHome(explicit?: string): string {
  return resolve(explicit?.trim() || process.env.DSH_HOME?.trim() || join(homedir(), ".dsh"));
}

export function dshPluginId(name: string): string {
  const base = slug(name || "imported").replace(/^dsh[-.]/, "");
  return `dsh.${base}`;
}

function slug(value: string): string {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

async function readManifest(dir: string): Promise<DshManifest | undefined> {
  return (await readJson(join(dir, "package.json"))) as DshManifest | undefined;
}

function packageDir(profileDir: string, name: string): string | undefined {
  try {
    const require = createRequire(join(profileDir, "package.json"));
    return dirname(require.resolve(`${name}/package.json`));
  } catch {
    const fallback = join(profileDir, "node_modules", name);
    return existsSync(fallback) ? fallback : undefined;
  }
}

export async function scanDsh(options: {
  home?: string;
  cwd?: string;
  existingPluginIds?: string[];
}): Promise<DshScanReport> {
  const home = dshHome(options.home);
  const warnings: string[] = [];
  const items: DshImportItem[] = [];
  const profilesDir = join(home, "profiles");
  const profiles = existsSync(profilesDir)
    ? (await readdir(profilesDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
  if (!existsSync(home)) {
    warnings.push(`没有找到 dsh home：${home}`);
  }
  const installed = new Set(options.existingPluginIds ?? []);

  for (const profile of profiles) {
    const dir = join(profilesDir, profile);
    const manifest = await readManifest(dir);
    if (!manifest) {
      warnings.push(`Profile ${profile} 缺少 package.json，已跳过。`);
      continue;
    }
    const names = new Set<string>([
      ...Object.keys(manifest.dependencies ?? {}),
      ...(manifest.dsh?.profile?.bundles ?? []),
    ]);
    for (const name of [...names].sort()) {
      const pkgDir = packageDir(dir, name);
      if (!pkgDir) {
        // Built-in dsh bundles are not installed in the profile; only warn for
        // direct dependencies, which the user or market actually added.
        if (manifest.dependencies && name in manifest.dependencies) {
          warnings.push(`Profile ${profile} 的依赖 ${name} 没有安装，已跳过。`);
        }
        continue;
      }
      const item = await inspectDshPackage({ pkgDir, name, profile, installed });
      if (item) items.push(item);
    }
    items.push(...(await scanMcpConfig(join(dir, "cordis.patch.yml"), profile)));
  }

  if (existsSync(join(home, "cordis.patch.yml"))) {
    items.push(...(await scanMcpConfig(join(home, "cordis.patch.yml"), "home")));
  }

  const globalSkills = await collectSkills(join(home, "skills"));
  if (globalSkills.length > 0) {
    const name = "dsh user skills";
    const pluginId = dshPluginId(`dsh-user-skills`);
    items.push({
      id: `skill:global:user-skills`,
      kind: "skill",
      classification: "auto",
      name,
      description: globalSkills.map((skill) => skill.description).filter(Boolean).join(" · "),
      profile: "global",
      path: join(home, "skills"),
      pluginId,
      installed: installed.has(pluginId),
      reasons: ["来自 dsh 用户技能目录，可直接导入为工作台技能插件。"],
      contents: [`${globalSkills.length} 个技能`],
      skills: globalSkills,
    });
  }

  return {
    home,
    profiles,
    items: dedupeItems(items),
    warnings,
    scannedAt: Date.now(),
  };
}

function dedupeItems(items: DshImportItem[]): DshImportItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export async function inspectDshPackage(input: {
  pkgDir: string;
  name: string;
  profile: string;
  installed: Set<string>;
}): Promise<DshImportItem | undefined> {
  const manifest = await readManifest(input.pkgDir);
  if (!manifest?.name) return undefined;
  const mainPath = manifest.main ? join(input.pkgDir, manifest.main) : join(input.pkgDir, "index.js");
  const mainText = existsSync(mainPath) ? await readFile(mainPath, "utf8").catch(() => "") : "";
  const skills = await collectSkills(input.pkgDir);
  const themes = await collectThemes(input.pkgDir, manifest);
  // `manifest.dsh.client` is the declared way to say "this ships a browser
  // module", but packages exist that ship `client.js` without declaring it.
  // Checking both means the port prompt does not silently omit the largest
  // piece of work.
  const hasClient =
    Boolean(manifest.dsh?.client) ||
    CLIENT_BUNDLE_CANDIDATES.some((path) => existsSync(join(input.pkgDir, path)));
  const patchPath = manifest.dsh?.bundle?.patch
    ? resolve(input.pkgDir, manifest.dsh.bundle.patch)
    : join(input.pkgDir, "cordis.patch.yml");
  const patchText = existsSync(patchPath) ? await readFile(patchPath, "utf8").catch(() => "") : "";
  const themeSource = themes[0] ? await readFile(themes[0].source, "utf8").catch(() => "") : "";
  const decorativeTheme =
    themes.length > 0 &&
    /requestAnimationFrame|setInterval|document\.|createElement|<style|@keyframes|background-image|WebAudio|canvas/i.test(
      themeSource,
    );
  // A skin.json plus extractable palettes is a complete colour import. Only
  // decorative/animated skins keep a porting step.
  const themeAuto = themes.length > 0 && !decorativeTheme;
  const flags = {
    skills: /ctx\.skills|skills\.register|registerSkill/.test(mainText),
    tools: /ctx\.tools|ctx\.tool\b|registerTool/.test(mainText),
    commands: /ctx\.commands|ctx\.command\b|registerCommand/.test(mainText),
    providers: /ctx\.providers|registerProvider|ctx\.llm/.test(mainText),
    preset: /dsh-agent-preset|@deepseek-ai\/dsh-persona|agent-preset/.test(`${patchText}\n${mainText}`),
    mcp: /dsh-mcp|ctx\.mcp|mcp-server/i.test(`${patchText}\n${mainText}`),
    client: hasClient,
  };
  const kind: DshImportKind = themes.length > 0 ? "theme" : skills.length > 0 ? "skill" : "plugin";
  let clientBundlePath: string | undefined;
  const portParts = [
    flags.client && !themeAuto && "客户端 UI（dsh.client / React 设计系统）",
    flags.preset && "agent preset / persona",
    flags.tools && "Cordis 工具注册",
    flags.commands && "Cordis 命令注册",
    flags.providers && "Cordis Provider 注册",
    flags.mcp && "Cordis MCP 集成",
  ].filter((part): part is string => Boolean(part));

  // Resolve the browser bundle *before* classification: having one is what makes
  // a client plugin hostable rather than a port. Doing this after the
  // classification was computed left every hostable plugin classified as port.
  let clientBundle: string | undefined;
  let clientSlot: string | undefined;
  if (hasClient) {
    const bundle = CLIENT_BUNDLE_CANDIDATES.map((path) => join(input.pkgDir, path)).find((path) =>
      existsSync(path),
    );
    if (bundle) {
      clientBundle = bundle;
      clientSlot = primaryClientSlot(await readFile(bundle, "utf8").catch(() => ""));
    }
  }
  clientBundlePath = clientBundle;

  const pluginId = kind === "plugin" ? undefined : dshPluginId(manifest.name);
  // Classification is decided after `clientBundle` is resolved: the bundle path
  // is what makes a client plugin hostable, and computing this before that lookup
  // left every one of them classified as a port.
  const hostable = hasClient && clientBundlePath !== undefined;
  const classification: DshClassification =
    portParts.length === 0 && (skills.length > 0 || themes.length > 0)
      ? "auto"
      : skills.length > 0 || themes.length > 0 || hostable
        ? "partial"
        : "port";
  const contents: string[] = [];
  if (skills.length > 0) contents.push(`${skills.length} 个技能`);
  if (themes.length > 0) {
    contents.push(`${themes.length} 套主题（${themes.map((theme) => theme.theme.appearance).join("/")}）`);
  }
  if (flags.client) {
    contents.push(themeAuto ? "dsh.client 注入层（调色板已提取）" : "dsh.client 前端模块");
  }
  if (flags.preset) contents.push("agent preset");
  if (flags.tools) contents.push("工具注册");
  if (flags.providers) contents.push("Provider 注册");
  if (contents.length === 0) contents.push("Cordis 宿主插件");

  const reasons: string[] = [];
  if (skills.length > 0) reasons.push("技能目录与 SKILL.md 可直接导入为工作台技能插件。");
  if (themes.length > 0) reasons.push("调色板可转换为工作台主题，无需运行 dsh 客户端代码。");
  if (themeAuto) reasons.push("主题只做颜色注入，dsh.client 本身不需要移植。");
  if (decorativeTheme) reasons.push("主题包含动画/装饰层，颜色以外的效果需要移植。");
  if (portParts.length > 0) {
    reasons.push(`以下部分无法机械转换，需要移植：${portParts.join("、")}。`);
  }
  if (classification === "port") {
    reasons.push("没有可独立导入的数据资产，需要按 Pi extension / Workbench 插件 API 重写。");
  }

  const item: DshImportItem = {
    id: `${kind}:${input.profile}:${manifest.name}`,
    kind,
    classification,
    name: manifest.name,
    description: manifest.description ?? "",
    profile: input.profile,
    packageName: manifest.name,
    version: manifest.version,
    path: input.pkgDir,
    pluginId,
    installed: pluginId ? input.installed.has(pluginId) : false,
    reasons,
    contents,
    skills: skills.length > 0 ? skills : undefined,
    themes: themes.length > 0 ? themes : undefined,
  };
  if (clientBundle) {
    item.clientBundle = clientBundle;
    item.clientSlot = clientSlot;
  }

  item.compatibility = compatibilityOf({
    root: input.pkgDir,
    manifest,
    mainText,
    patchText,
    skills,
    themes,
    themeAuto,
    decorativeTheme,
    flags,
    themeSource: themes[0]?.source,
    domDeps: clientBundle
      ? findDomDependencies(await readFile(clientBundle, "utf8").catch(() => ""))
      : undefined,
    hostRoutes: clientBundle
      ? findHostCalls(await readFile(clientBundle, "utf8").catch(() => ""))
      : undefined,
  });

  if (classification !== "auto") {
    item.portPrompt = buildPortPrompt(item, {
      manifest,
      mainText,
      patchText,
      flags,
    });
  }
  return item;
}

async function collectSkills(root: string): Promise<DshSkillAsset[]> {
  if (!existsSync(root)) return [];
  const files = await walk(root, (path) => basename(path) === "SKILL.md", 4);
  const skills: DshSkillAsset[] = [];
  const seen = new Set<string>();
  for (const path of files) {
    const text = await readFile(path, "utf8").catch(() => "");
    if (!text.trim()) continue;
    const meta = parseFrontmatter(text);
    const name = slug(meta.name || basename(dirname(path)));
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const skillDir = dirname(path);
    skills.push({
      name,
      description: meta.description ?? "",
      path,
      assets: await referencedAssets(skillDir, text),
    });
  }
  return skills;
}

function parseFrontmatter(text: string): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const result: { name?: string; description?: string } = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^(name|description):\s*(.*)$/.exec(line);
    if (!field) continue;
    const value = field[2]!.trim().replace(/^['"]|['"]$/g, "");
    if (value) result[field[1] as "name" | "description"] = value;
  }
  return result;
}

/**
 * SKILL.md bodies often point at package-level folders such as `kb/`. Copy
 * those folders next to the skill so the imported plugin remains self-contained.
 */
async function referencedAssets(skillDir: string, text: string): Promise<string[]> {
  const skillRoot = resolve(skillDir);
  const pkgRoot = findPackageRoot(skillRoot);
  if (!pkgRoot) return [];
  const assets = new Set<string>();
  for (const match of text.matchAll(/`([^`\n]{2,160})`/g)) {
    const raw = match[1]!.trim().replace(/[),.;:]+$/, "");
    if (!raw || /^(https?:|mailto:|@|\/|~)/.test(raw) || raw.includes("..")) continue;
    if (raw.includes(" ") && !raw.endsWith("/")) continue;
    const first = raw.split(/[/\\]/)[0]!;
    for (const candidate of [
      join(pkgRoot, raw),
      join(skillDir, raw),
      join(pkgRoot, first),
      join(skillDir, first),
    ]) {
      if (!existsSync(candidate)) continue;
      const resolved = resolve(candidate);
      if (resolved === skillRoot || resolved.startsWith(`${skillRoot}${sep}`)) break;
      assets.add(relative(pkgRoot, resolved));
      break;
    }
  }
  const sorted = [...assets].sort((left, right) => left.length - right.length);
  return sorted.filter(
    (asset) => !sorted.some((other) => other !== asset && asset.startsWith(`${other}${sep}`)),
  );
}

function findPackageRoot(start: string): string | undefined {
  let current = start;
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(current, "package.json"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
}

async function walk(
  root: string,
  match: (path: string) => boolean,
  depth: number,
): Promise<string[]> {
  if (depth < 0 || !existsSync(root)) return [];
  const info = await stat(root).catch(() => undefined);
  if (!info) return [];
  if (info.isFile()) return match(root) ? [root] : [];
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const result: string[] = [];
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) result.push(...(await walk(path, match, depth - 1)));
    else if (match(path)) result.push(path);
  }
  return result;
}

async function collectThemes(pkgDir: string, manifest: DshManifest): Promise<DshThemeAsset[]> {
  // `skin.json` used to be a hard requirement here. None of the themes in the
  // community market ship one — they declare themselves through
  // `cordis.patch.yml` and carry their palette in `client.js` or `src/theme.css`.
  // Requiring it meant the whole extraction path returned [] for every real
  // package, so every theme arrived classified as an opaque `dsh.client` module.
  // It is optional now: if present it supplies the id and name, otherwise those
  // come from the manifest.
  const skinPath = join(pkgDir, "skin.json");
  const skin = existsSync(skinPath)
    ? ((await readJson(skinPath)) as
        | { id?: string; name?: string; colorSchemes?: string[] }
        | undefined)
    : undefined;
  const sourceCandidates = [
    join(pkgDir, "client.js"),
    join(pkgDir, "client.mjs"),
    join(pkgDir, "client.ts"),
    join(pkgDir, "src", "client.ts"),
    join(pkgDir, "src", "theme.css"),
    join(pkgDir, "theme.css"),
    join(pkgDir, "style.css"),
    join(pkgDir, manifest.main ?? "index.js"),
  ];
  const sourcePath = sourceCandidates.find((path) => existsSync(path));
  if (!sourcePath) return [];
  const source = await readFile(sourcePath, "utf8").catch(() => "");
  const light = paletteObject(source, "LIGHT") ?? paletteObject(source, "light");
  const dark = paletteObject(source, "DARK") ?? paletteObject(source, "dark");
  const direct = cssPalette(source);
  const themes: DshThemeAsset[] = [];
  const baseId = skin?.id || manifest.name || basename(pkgDir);
  const baseName = skin?.name || manifest.name || baseId;
  // A single extracted palette has no declared appearance — it must be read
  // off the background, not assigned to "light" because that is the first
  // iteration. That mislabelled every dark theme from the market as light.
  const directAppearance = direct ? appearanceOf(direct.page ?? direct.canvas) : undefined;
  for (const appearance of ["light", "dark"] as const) {
    const fallback = directAppearance ? (appearance === directAppearance ? direct : undefined) : direct;
    const palette = appearance === "light" ? light ?? fallback : dark ?? fallback;
    if (!palette) continue;
    const theme = buildTheme({
      // Most market packages already start with `dsh-`; prefixing blindly gave
      // ids like `dsh-dsh-cyber-green-theme-dark`.
      id: `${slug(baseId).startsWith("dsh-") ? "" : "dsh-"}${slug(baseId)}-${appearance}`,
      name: `${baseName} · ${appearance === "light" ? "Light" : "Dark"}`,
      appearance,
      palette,
    });
    if (theme) themes.push({ theme, source: sourcePath });
  }
  return themes;
}

/**
 * Light or dark, from the background colour.
 *
 * WCAG relative luminance, threshold at the midpoint. Used instead of naming a
 * default because a theme that says nothing about its appearance still has one,
 * and picking the first iteration order gets it wrong half the time.
 */
function appearanceOf(color: string | undefined): "light" | "dark" | undefined {
  if (!color) return undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color.trim());
  if (!hex) return undefined;
  const raw = hex[1]!;
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw.slice(0, 6);
  if (full.length !== 6) return undefined;
  const channel = (offset: number) => {
    const v = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
  return luminance > 0.35 ? "light" : "dark";
}

function paletteObject(source: string, name: string): Record<string, string> | undefined {
  const match = new RegExp(
    `(?:const|let|var)\\s+${name}\\s*=\\s*\\{([\\s\\S]*?)\\n\\s*\\};?`,
  ).exec(source);
  if (!match) return undefined;
  const palette: Record<string, string> = {};
  for (const entry of match[1]!.matchAll(
    /([A-Za-z][\w]*)\s*:\s*['"](#[0-9a-fA-F]{3,8}|rgba?\([^'"]+\))['"]/g,
  )) {
    palette[entry[1]!] = entry[2]!;
  }
  return Object.keys(palette).length > 0 ? palette : undefined;
}

function cssPalette(source: string): Record<string, string> | undefined {
  const palette: Record<string, string> = {};
  const map: Record<string, string> = {
    "--dsw-alias-bg-base": "page",
    "--dsw-specific-sidebar-fill": "sidebar",
    "--dsw-alias-bg-layer-1": "card",
    "--dsw-specific-input-major": "input",
    "--dsw-alias-label-primary": "text",
    "--dsw-alias-label-secondary": "textSub",
    "--dsw-alias-border-l1": "border",
    "--dsw-alias-border-l2": "borderStrong",
    "--dsw-alias-label-tertiary": "textDim",
    "--dsw-alias-bg-layer-2": "cardAlt",
    "--dsw-alias-markdown-code-block": "codeBg",
    "--dsw-alias-interactive-bg-active": "selected",
    "--dsw-alias-brand-primary": "accent",
  };
  // Two shapes carry the same information:
  //   stylesheet      --dsw-alias-bg-base: #0b100e;
  //   JS object literal '--dsw-alias-bg-base': '#FBF7EF',
  // Theme packages use whichever suits them — dsh-cyber-green ships src/theme.css,
  // dsh-theme-holo keeps 98 tokens inside client.js. Matching only the first
  // made the second look like it had no palette at all.
  const shapes = [
    (token: string) => new RegExp(`${token}\\s*:\\s*([^;]+);`),
    (token: string) => new RegExp(`['"]${token}['"]\\s*:\\s*['"]([^'"]+)['"]`),
  ];
  for (const [token, key] of Object.entries(map)) {
    for (const build of shapes) {
      const match = build(token).exec(source);
      if (!match) continue;
      palette[key] = match[1]!.trim();
      break;
    }
  }
  return Object.keys(palette).length > 0 ? palette : undefined;
}

/**
 * Nudges a colour one step away from the canvas, for a surface that must read
 * as "above" it. `steps` is how many of those nudges to apply.
 *
 * Themes are free to ship only a base colour; the layers above it are implied.
 * Leaving them equal to the base is what makes an imported theme look flat, so
 * this synthesises the missing rungs instead.
 */
function shiftForLayer(color: string, appearance: "light" | "dark", steps: number): string {
  const rgb = parseRgb(color);
  if (!rgb) return color;
  // Light themes get slightly darker with height, dark themes slightly lighter.
  const delta = (appearance === "light" ? -1 : 1) * 5 * steps;
  return toHex({
    r: clamp(rgb.r + delta),
    g: clamp(rgb.g + delta),
    b: clamp(rgb.b + delta),
    a: rgb.a,
  });
}

/**
 * Returns `value`, or a nudged copy of it when that value is indistinguishable
 * from the surface below.
 *
 * "Indistinguishable" is literal equality here, not a perceptual distance: the
 * failure being fixed is a theme whose layer-1 token is the same string as its
 * base token, which produces a panel you cannot see.
 */
function distinct(
  value: string,
  below: string,
  appearance: "light" | "dark",
  steps: number,
): string {
  return value.trim().toLowerCase() === below.trim().toLowerCase()
    ? shiftForLayer(value, appearance, steps)
    : value;
}

/**
 * A border that actually reads stronger than the one it is derived from.
 *
 * DSH themes often declare a single border token; repeating it for the strong
 * slot removes the only cue that separates an active element from an idle one.
 */
function strongBorder(border: string | undefined, appearance: "light" | "dark"): string {
  if (!border) return appearance === "light" ? "#d4d4cc" : "#4a4a4a";
  const rgb = parseRgb(border);
  if (!rgb) return border;
  // Mostly about opacity: raise it, and darken/lighten the ink a little too so
  // it survives on an opaque background as well.
  const a = rgb.a === undefined ? 1 : Math.min(1, rgb.a * 2.4 + 0.12);
  const delta = appearance === "light" ? -18 : 18;
  return toHex({
    r: clamp(rgb.r + delta),
    g: clamp(rgb.g + delta),
    b: clamp(rgb.b + delta),
    a,
  });
}

/** A third text level, dimmer than the second. */
function dimmer(text: string | undefined, canvas: string | undefined, appearance: "light" | "dark"): string | undefined {
  if (!text) return undefined;
  const rgb = parseRgb(text);
  const back = parseRgb(canvas ?? (appearance === "light" ? "#ffffff" : "#000000"));
  if (!rgb || !back) return text;
  // Move 22% of the way from the text colour toward the background.
  const mix = (a: number, b: number) => Math.round(a + (b - a) * 0.22);
  return toHex({ r: mix(rgb.r, back.r), g: mix(rgb.g, back.g), b: mix(rgb.b, back.b), a: rgb.a });
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

/** #rgb, #rrggbb, #rrggbbaa and rgb()/rgba() into channels. */
function parseRgb(color: string): { r: number; g: number; b: number; a?: number } | undefined {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const raw = hex[1]!;
    const expanded =
      raw.length === 3 || raw.length === 4
        ? raw
            .split("")
            .map((c) => c + c)
            .join("")
        : raw;
    if (expanded.length !== 6 && expanded.length !== 8) return undefined;
    const channel = (i: number) => parseInt(expanded.slice(i, i + 2), 16);
    return {
      r: channel(0),
      g: channel(2),
      b: channel(4),
      a: expanded.length === 8 ? channel(6) / 255 : undefined,
    };
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (!fn) return undefined;
  const parts = fn[1]!.split(",").map((part) => Number.parseFloat(part.trim()));
  if (parts.length < 3 || parts.slice(0, 3).some((n) => Number.isNaN(n))) return undefined;
  return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] };
}

function toHex(color: { r: number; g: number; b: number; a?: number }): string {
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  const base = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
  if (color.a === undefined || color.a >= 1) return base;
  return `${base}${hex(Math.round(Math.max(0, color.a) * 255))}`;
}

/**
 * What survives the crossing, one line per capability.
 *
 * Built from the package on disk rather than from prose, because the question
 * being answered is "what will actually happen if I install this", and the
 * answer differs per file. Each entry names the dsh capability, whether it
 * transferred, where the original is, and what takes its place.
 */
function compatibilityOf(input: {
  root: string;
  manifest: DshManifest;
  mainText: string;
  patchText: string;
  skills: DshSkillAsset[];
  themes: DshThemeAsset[];
  themeAuto: boolean;
  decorativeTheme: boolean;
  flags: {
    skills: boolean;
    tools: boolean;
    commands: boolean;
    providers: boolean;
    preset: boolean;
    mcp: boolean;
    client: boolean;
  };
  themeSource?: string;
  /** DOM selectors the client bundle queries; `foreign` ones break the plugin. */
  domDeps?: DshDomDependency[];
  /** Routes the client bundle calls on its own host half, which we do not run. */
  hostRoutes?: string[];
}): DshCompatibilityEntry[] {
  const out: DshCompatibilityEntry[] = [];
  const rel = (path: string) => relative(input.root, path) || "package.json";

  if (input.skills.length > 0) {
    out.push({
      capability: "技能（SKILL.md）",
      status: "native",
      source: rel(join(input.root, "skills")),
      note: `直接成为技能插件，${input.skills.length} 个。`,
    });
  } else if (input.flags.skills) {
    // Registered at runtime instead of shipped as files. Nothing to copy.
    out.push({
      capability: "技能（运行时注册）",
      status: "none",
      source: rel(join(input.root, input.manifest.main ?? "index.js")),
      note: "技能在激活时用代码注册，没有 SKILL.md 可迁移；需要按 SKILL.md 重写。",
    });
  }

  if (input.themes.length > 0) {
    out.push({
      capability: "主题配色",
      status: input.themeAuto ? "native" : "partial",
      source: input.themeSource ? rel(input.themeSource) : undefined,
      note: input.decorativeTheme
        ? "颜色已提取，动画/装饰层（扫描线、背景图、开场动画）无法迁移。"
        : "调色板已提取为工作台主题。",
    });
  }

  if (input.flags.client) {
    const clientPath = [
      join(input.root, "client.js"),
      join(input.root, "client.mjs"),
      join(input.root, "client", "client.js"),
      join(input.root, "client", "index.js"),
      join(input.root, "src", "client.ts"),
    ].find((path) => existsSync(path));
    // A client bundle is hostable — the shell loads it and implements the ctx
    // services it asks for. What decides whether the user sees anything is how
    // it reaches the screen: `ctx.slots.register` is an abstraction we implement,
    // while a query against dsh's own markup finds nothing here.
    const foreign = input.domDeps ? describeForeignDom(input.domDeps) : undefined;
    out.push({
      capability: "dsh.client 前端模块",
      status: foreign ? "none" : "native",
      source: clientPath ? rel(clientPath) : undefined,
      note: input.themeAuto
        ? "只取配色；动画与装饰层按 dsh 的界面结构写死，这里不生效。"
        : (foreign ??
          "通过 ctx.slots 注册，界面正常挂载。"),
    });
    if (input.hostRoutes && input.hostRoutes.length > 0) {
      out.push({
        capability: "宿主 HTTP 接口",
        status: "none",
        note: `界面会挂上，但它要向自己的 host 端请求 ${input.hostRoutes.join("、")}；这台应用不运行 dsh host，所以那些请求会失败，界面上是该插件自己的报错。`,
      });
    }
    if (foreign && input.domDeps) {
      out.push({
        capability: "dsh 界面结构依赖",
        status: "none",
        note: `${input.domDeps.filter((dep) => dep.origin === "foreign").length} 处选择器指向 dsh 的节点；它们在这台应用里不存在，插件会运行但界面上看不到变化。`,
      });
    }
  }

  if (input.flags.tools) {
    out.push({
      capability: "工具注册",
      status: "native",
      note: "对应 ctx.agent.registerTool（JSON Schema）。",
    });
  }
  if (input.flags.commands) {
    out.push({
      capability: "命令注册",
      status: "native",
      note: "对应 contributes.commands + ctx.commands.handle。",
    });
  }
  if (input.flags.providers) {
    out.push({
      capability: "Provider 注册",
      status: "native",
      note: "对应 ctx.agent.registerProvider。",
    });
  }
  if (input.flags.mcp) {
    out.push({
      capability: "MCP server",
      status: "native",
      note: "对应 profile 的 mcp.json。",
    });
  }
  if (input.flags.preset) {
    out.push({
      capability: "agent preset / persona",
      status: "none",
      note: "没有等价物；只能改写成技能或系统提示词。",
    });
  }

  // Host-side JS that is not a client module and registers nothing we can
  // name still cannot run: there is no Cordis container to load it into.
  const registersSomething =
    input.flags.tools ||
    input.flags.commands ||
    input.flags.providers ||
    input.flags.mcp ||
    input.flags.skills ||
    input.flags.preset ||
    input.flags.client;
  if (!registersSomething) {
    out.push({
      capability: "Cordis 宿主插件",
      status: "none",
      source: rel(join(input.root, input.manifest.main ?? "index.js")),
      note: "没有可识别的注册点；代码依赖 Cordis 容器，无法在工作台加载。",
    });
  }

  return out;
}

function buildTheme(input: {
  id: string;
  name: string;
  appearance: "light" | "dark";
  palette: Record<string, string>;
}): WorkbenchTheme | undefined {
  const p = input.palette;
  const page = p.page ?? p.canvas ?? (input.appearance === "light" ? "#f7f7f2" : "#1e1e1e");
  const card = p.card ?? p.panel ?? page;
  const text = p.text ?? (input.appearance === "light" ? "#252525" : "#e5e5e5");
  const accent = p.accent ?? (input.appearance === "light" ? "#397c68" : "#78b89e");
  const colors: Record<ThemeTokenName, string> = {
    canvas: page,
    sidebar: p.sidebar ?? page,
    // `panel` and `panelRaised` exist to sit above the canvas. Copying the
    // canvas into them flattens the whole layout — sidebar, editor and right
    // rail all read as one surface. Sources frequently do declare
    // `bg-layer-1 === bg-base`, so equality has to be checked, not assumed.
    panel: distinct(p.cardAlt ?? card, page, input.appearance, 1),
    panelRaised: distinct(p.input ?? p.cardAlt ?? card, page, input.appearance, 2),
    border: p.border ?? (input.appearance === "light" ? "#e5e5df" : "#3a3a3a"),
    // A strong border that equals the weak one means nothing reads as
    // emphasised. Derive it from the weak one rather than repeating it.
    borderStrong: p.borderStrong ?? strongBorder(p.border, input.appearance),
    text,
    textMuted: p.textSub ?? text,
    // Same trap as borderStrong: three text levels that collapse into two.
    // A theme that declares only one text colour still needs a third level, so
    // the fallback chain ends at the main text colour rather than undefined —
    // an undefined token fails schema validation and drops the whole theme.
    textDim:
      p.textDim ??
      dimmer(p.textSub ?? text, p.page ?? p.canvas, input.appearance) ??
      text,
    accent,
    accentContrast: p.btnText ?? (input.appearance === "light" ? "#ffffff" : "#1e1e1e"),
    accentSoft: alpha(accent, 0.16),
    success: p.success ?? (input.appearance === "light" ? "#2f9e44" : "#69db7c"),
    warning: p.warning ?? (input.appearance === "light" ? "#f59e0b" : "#f5ad31"),
    danger: p.danger ?? (input.appearance === "light" ? "#ec1313" : "#f25a5a"),
    codeBg: p.codeBg ?? p.input ?? shiftForLayer(page, input.appearance, 1),
    selection: p.selected ?? p.hover ?? alpha(accent, 0.12),
    shadow:
      input.appearance === "light" ? "rgba(37, 37, 37, 0.12)" : "rgba(0, 0, 0, 0.42)",
  };
  // Any token left undefined fails schema validation and the whole theme is
  // dropped with no visible error — it simply never appears in the list. Filling
  // from the canvas keeps a partially-specified source usable, and says so
  // loudly under the debug flag so the gap can be traced back to its token.
  for (const token of Object.keys(colors) as ThemeTokenName[]) {
    if (typeof colors[token] === "string" && colors[token].length > 0) continue;
    colors[token] = page;
    if (process.env.DSH_IMPORT_DEBUG) {
      console.warn(`[dsh-import] ${input.id}: no value for ${token}, fell back to the canvas`);
    }
  }
  const parsed = parseWorkbenchTheme({
    id: input.id,
    name: input.name,
    appearance: input.appearance,
    colors,
  });
  if (!parsed.ok) {
    if (process.env.DSH_IMPORT_DEBUG) {
      console.warn(`[dsh-import] ${input.id} rejected: ${parsed.errors.join("; ")}`);
    }
    return undefined;
  }
  return parsed.theme;
}

function alpha(color: string, opacity: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (!match) return color;
  const value = Number.parseInt(match[1]!, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

async function scanMcpConfig(path: string, profile: string): Promise<DshImportItem[]> {
  if (!existsSync(path)) return [];
  const text = await readFile(path, "utf8").catch(() => "");
  if (!text.trim()) return [];
  let parsed: unknown;
  try {
    const doc = parseDocument(text, { prettyErrors: false });
    parsed = doc.toJS({ maxAliasCount: 100 });
  } catch {
    return [];
  }
  const entries = new Map<string, DshMcpAsset>();
  const seen = new WeakSet<object>();
  const visit = (node: unknown, context: string): void => {
    if (!isRecord(node) && !Array.isArray(node)) return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) visit(item, context);
      return;
    }
    const name = typeof node.name === "string" ? node.name : "";
    const id = typeof node.id === "string" ? node.id : "";
    const mcpContext = /mcp/i.test(`${context} ${name} ${id}`);
    for (const key of ["mcpServers", "servers"] as const) {
      const value = node[key];
      if (!isRecord(value)) continue;
      if (key === "servers" && !mcpContext) continue;
      for (const [serverName, entry] of Object.entries(value)) {
        const normalized = normalizeMcpEntry(entry);
        if (normalized) entries.set(serverName, { name: serverName, entry: normalized, source: path });
      }
    }
    const childContext = mcpContext ? `${context} mcp` : context;
    for (const [key, value] of Object.entries(node)) visit(value, `${childContext} ${key}`);
  };
  visit(parsed, "");
  return [...entries.values()].map((asset) => {
    const command = typeof asset.entry.command === "string" ? asset.entry.command : "";
    const url = typeof asset.entry.url === "string" ? asset.entry.url : "";
    return {
      id: `mcp:${profile}:${asset.name}`,
      kind: "mcp" as const,
      classification: "auto" as const,
      name: asset.name,
      description: command || url,
      profile,
      path: asset.source,
      reasons: ["dsh mcp-manager 配置可直接合并进工作台 mcp.json，下次会话启动时生效。"],
      contents: [command ? `stdio · ${command}` : `http · ${url}`],
      mcp: [asset],
    };
  });
}

export function normalizeMcpEntry(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const transport = typeof value.transport === "string" ? value.transport : "";
  const command = typeof value.command === "string" ? value.command.trim() : "";
  const url = typeof value.url === "string" ? value.url.trim() : "";
  const entry: Record<string, unknown> = {
    type: transport === "stdio" || command ? "stdio" : "streamable-http",
  };
  if (value.enabled === false) entry.enabled = false;
  if (command) {
    entry.command = command;
    if (Array.isArray(value.args)) {
      const args = value.args.filter((arg): arg is string => typeof arg === "string");
      if (args.length > 0) entry.args = args;
    }
    if (isStringMap(value.env)) entry.env = { ...value.env };
    if (typeof value.cwd === "string" && value.cwd) entry.cwd = value.cwd;
  } else if (/^https?:\/\//.test(url)) {
    entry.url = url;
    if (isStringMap(value.headers)) entry.headers = { ...value.headers };
  } else {
    return undefined;
  }
  if (typeof value.toolCallTimeoutMs === "number" && value.toolCallTimeoutMs > 0) {
    entry.timeout = Math.max(1, Math.ceil(value.toolCallTimeoutMs / 1000));
  }
  if (isRecord(value.oauth)) entry.oauth = value.oauth;
  return entry;
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((item) => typeof item === "string");
}

function buildPortPrompt(
  item: DshImportItem,
  input: {
    manifest: DshManifest;
    mainText: string;
    patchText: string;
    flags: Record<string, boolean>;
  },
): string {
  const target = input.flags.client
    ? "Workbench 插件（main.mjs + ui/*.mjs）"
    : "Workbench 插件；若需要 Pi 钩子再补 Pi extension";
  return [
    `把 dsh 插件 ${item.packageName ?? item.name} 移植到 WanderPilot，并完成调试。`,
    "",
    `- 源目录：${item.path}`,
    `- dsh profile：${item.profile}`,
    `- 版本：${item.version ?? "unknown"}`,
    `- 检测到的能力：${item.contents.join("、")}`,
    `- 建议目标：${target}`,
    "",
    "先读内置的 plugin-development 技能，再动手。不要引入 Cordis 或复制 dsh 的 DI 容器；按能力逐项映射：",
    "- 工具：ctx.agent.registerTool（JSON Schema + AbortSignal）",
    "- 命令/快捷键：contributes.commands + ctx.commands.handle",
    "- Provider：ctx.agent.registerProvider",
    "- 技能：contributes.skills 或 SKILL.md 目录",
    "- UI：插件 ui/*.mjs + 固定 slot；不要用弹窗承载主页面",
    "- 后台进程/HTTP：ctx.services.processes / 插件自有 Node 能力",
    "- 主题：contributes.themes（WorkbenchTheme JSON）",
    "",
    "移植要求：",
    "1. 先列出 dsh 侧的入口、依赖、注册点与用户可见行为，说明哪些能机械映射、哪些要重写。",
    "2. 只改目标插件目录；插件清单、i18n、图标、错误处理按本仓库规范补齐。",
    "3. 需要用户配置的字段用 contributes.configuration，不要硬编码或写死路径。",
    "4. 完成后运行 pnpm typecheck、相关单测，并在应用里实际触发一次主路径。",
    "5. 最后给出改动清单、验证步骤和仍需我确认的差异。",
    "",
    "dsh 入口摘要：",
    "```",
    (input.mainText || "(no main entry)").slice(0, 4000),
    "```",
    input.patchText
      ? ["dsh patch 摘要：", "```", input.patchText.slice(0, 3000), "```"].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface StagedDshPlugin {
  dir: string;
  pluginId: string;
  kind: "skill" | "theme" | "plugin";
  /**
   * Themes this package contributed, by id.
   *
   * A theme lands on disk as a JSON file, which is not the same as being in
   * effect — the user still has to find it in the theme picker. Reporting the
   * ids back is what lets the import switch to one and say so.
   */
  themeIds?: string[];
}

/**
 * Writes the host shell that runs a dsh client bundle inside a workbench slot.
 *
 * The shell is deliberately thin. All the compatibility logic — module loader,
 * `ctx`, slots, services — lives in `@wanderpilot/plugin-api`, because that is a
 * tested module and this is a string emitted at import time. Anything the shell
 * did itself would be untested code running third-party bundles.
 *
 * `mount(root, api)` is the workbench's own contract; the shell bridges it to
 * dsh's `apply(ctx)` and keeps the returned disposer.
 */
function clientShellModule(input: {
  slot: string;
  label: string;
  bundleSource: string;
  /** The installed plugin id; wander-plugin:// matches on this, not on the name. */
  pluginId: string;
}): string {
  // Only APIs that exist on PluginUiApi are used here. Anything else would fail
  // at runtime in a generated file nobody reads — verify against
  // packages/plugin-api/src/types.ts before adding a call.
  return `import {
  DSH_PRIMITIVES_MODULE,
  assertDshReact,
  applyDshClient,
  createDshConfigFormsService,
  createDshContext,
  createDshEventsService,
  createDshLocaleService,
  createDshRightTabsService,
  createDshPrimitives,
  createDshSessionsService,
  createDshSlotsService,
  createDshThemeService,
  ClientModuleSystem,
  dshThemeBridgeCss,
  hasDshTokens,
  installAssetRetry,
  summarizeDshTrace,
} from "@wanderpilot/plugin-api";

const LABEL = ${JSON.stringify(input.label)};
const PLUGIN_ID = ${JSON.stringify(input.pluginId)};

/**
 * The props every dsh slot component receives.
 *
 * dsh composes these at the render site; a plugin written against them reads
 * props.useProjection and props.renderSlot directly. Handing over only a
 * translator made dsh-balance-widget throw
 * "props.useProjection is not a function" on its first render.
 *
 * useProjection has to obey the hook rules even when there is nothing to
 * project: it is called during render, so it must be a stable function that
 * returns a stable value. Returning a fresh object per call is exactly what
 * caused React #185 earlier, so the "nothing to project" answer is one frozen
 * undefined, returned every time.
 */
const NO_PROJECTION = undefined;
const SLOT_PROPS = {
  t: (key) => api.i18n.t(key),
  useProjection: () => NO_PROJECTION,
  renderSlot: () => null,
};
const TARGET_SLOT = ${JSON.stringify(input.slot)};

/**
 * dsh plugin ${input.label}, hosted in a workbench slot.
 *
 * Generated by the dsh importer. The bundle is third-party code: it is evaluated
 * as-is, never rewritten.
 */
export function mount(root, api) {
  // Synchronous on purpose: the host stores the return value as the cleanup
  // function and never awaits it, so an async mount would hand back a Promise
  // and lose the disposer. The bundle load is kicked off here and awaited
  // inside, where nobody is waiting on us.
  /**
   * The three React modules a bundle can ask for, by the specifier it uses.
   *
   * They are different objects and mapping them all to React broke two ways:
   * a bundle built with the automatic JSX transform called jsx, which React
   * itself does not export, and one calling createPortal got undefined.
   */
  const reactModules = globalThis.__wanderReact ?? {};
  const react = reactModules.react ?? reactModules;
  const reactDom = reactModules.reactDom ?? react;
  const jsxRuntime = reactModules.jsxRuntime ?? react;
  const jsxDevRuntime = reactModules.jsxDevRuntime ?? jsxRuntime;
  if (!react) {
    api.ui.toast(LABEL + ": 宿主没有提供 React", "error");
    return;
  }

  let disposed = false;
  const cleanups = [];
  // Deferred to a microtask: a plugin can register while React is rendering
  // (its component calls back into ctx during mount), and mounting a new root
  // inside that render makes React report an infinite loop (#185). Deferring
  // costs one tick and takes the reentrancy out.
  let renderQueued = false;
  const queueRender = () => {
    if (renderQueued || disposed) return;
    renderQueued = true;
    queueMicrotask(() => {
      renderQueued = false;
      render();
    });
  };
  const rightTabs = createDshRightTabsService();
  const slots = createDshSlotsService({ onChange: queueRender });

  // Mounted React roots keyed by slot:id. Rebuilding them on every change tore
  // down and recreated the component, which re-ran its effects and re-registered
  // — React reported that as an infinite loop (#185). Only genuinely new entries
  // get a root now.
  const mounted = new Map();

  /** Repaints the slot from whatever the plugin registered. */
  function render() {
    if (disposed) return;
    const wanted = slots.list().filter((entry) => entry.target === TARGET_SLOT);
    const keep = new Set(wanted.map((entry) => entry.slot + ":" + (entry.id || entry.order)));

    for (const [key, created] of mounted) {
      if (keep.has(key)) continue;
      try { created.unmount(); } catch {}
      created.host.remove();
      mounted.delete(key);
    }

    for (const entry of wanted) {
      const key = entry.slot + ":" + (entry.id || entry.order);
      if (mounted.has(key)) continue;
      const host = document.createElement("div");
      host.className = "dsh-slot-item";
      host.dataset.dshSlot = entry.slot;
      if (entry.id) host.dataset.dshId = entry.id;
      root.appendChild(host);
      const created = react.createRoot(host);
      created.host = host;
      mounted.set(key, created);
      created.render(
        react.createElement(
          class Boundary extends react.Component {
            constructor(props) {
              super(props);
              this.state = { error: "" };
            }
            static getDerivedStateFromError(error) {
              return { error: String(error && error.message ? error.message : error) };
            }
            render() {
              if (this.state.error) {
                return react.createElement("div", { className: "dsh-slot-error" }, LABEL + ": " + this.state.error);
              }
              return react.createElement(entry.component, SLOT_PROPS);
            }
          },
        ),
      );
    }
  }

  /**
   * Points our design tokens at whatever --dsw-* palette the plugin installs.
   *
   * dsh theme plugins put 116 --dsw-alias-* properties on <body> and expect
   * the host's component CSS to read them. Ours reads --color-*, so the
   * palette arrived intact and changed nothing. Injected only when the plugin
   * actually supplied a palette — see hasDshTokens.
   */
  const bridgeStyle = document.createElement("style");
  bridgeStyle.dataset.pluginDshBridge = LABEL;
  const applyThemeBridge = () => {
    if (!hasDshTokens(document.body)) return;
    if (bridgeStyle.isConnected) return;
    bridgeStyle.textContent = dshThemeBridgeCss();
    document.head.append(bridgeStyle);
  };

  // Artwork retry lives in installAssetRetry, outside this template: a regex
  // written here crosses two escaping layers (the template, then the emitted
  // file) and one of them always wins.
  const uninstallAssetRetry = installAssetRetry(PLUGIN_ID);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    uninstallAssetRetry();
    bridgeStyle.remove();
    for (const fn of cleanups.splice(0)) {
      try { fn(); } catch {}
    }
    for (const created of mounted.values()) {
      try { created.unmount(); } catch {}
    }
    mounted.clear();
    // The loader stayed installed so async chunks could resolve; it must not
    // outlive the plugin.
    try { uninstallLoader(); } catch {}
    slots.disposeAll();
    rightTabs.reset();
    root.replaceChildren();
  };

  let configCache = {};
  let sessionCache = [];
  const prime = (async () => {
    try {
      const stored = await api.store.get();
      if (stored && typeof stored === "object") configCache = stored;
    } catch {}
    try {
      sessionCache = (await api.services.sessions.list()).map((session) => ({
        id: session.id,
        title: session.name || session.firstMessage,
        running: session.active,
      }));
    } catch {}
  })();

  // dsh's own module system: bundles run as classic scripts, register a factory
  // through __ModuleLoader__.load, and are materialized on first require. The
  // previous version guessed at all three and got each one wrong.
  const ENTRY_ID = LABEL;
  const ENTRY_URL = "dsh-plugin://" + encodeURIComponent(LABEL) + "/client.js";
  const chunkBase = new URL("../client/", import.meta.url).href;
  const modules = new ClientModuleSystem({
    modules: {
      react: react,
      "react/jsx-runtime": jsxRuntime,
      "react/jsx-dev-runtime": jsxDevRuntime,
      "react-dom": reactDom,
      "react-dom/client": react,
      [DSH_PRIMITIVES_MODULE]: createDshPrimitives(),
    },
    chunkBase,
    resolveAsset: (reference) => new URL(reference, chunkBase).href,
    // A chunk that loads without registering leaves a blank scene with no error
    // anywhere, so every bundle execution is logged at info level.
    onLoad: (url, error) => {
      console.info("[dsh-chunk] " + url + (error ? " FAILED " + error : " ok"));
    },
    // The entry is inlined as a string (fetch cannot read wander-plugin://), so
    // it runs through the same Function transport the tests use. Chunks are real
    // files and go through a script tag, as upstream does.
    loadBundle: async (url) => {
      if (url === ENTRY_URL) {
        // String.fromCharCode(10) instead of a newline escape: this whole
        // generator is one big template literal, where a newline escape
        // becomes a real newline and cuts the generated literal in half.
        const factory = new Function(BUNDLE + String.fromCharCode(10) + "//# sourceURL=" + LABEL + "-client.js");
        factory();
        return;
      }
      const script = document.createElement("script");
      script.async = true;
      script.src = url;
      await new Promise((resolve, reject) => {
        script.addEventListener("load", () => { script.remove(); resolve(); });
        script.addEventListener("error", () => {
          script.remove();
          reject(new Error("chunk failed to load: " + url));
        });
        document.head.append(script);
      });
    },
  });

  // The loader goes in synchronously — a plugin must never see its own chunk
  // arrive at a window that has no __ModuleLoader__ yet — but the entry itself
  // loads asynchronously, so mount returns its disposer immediately and the
  // work joins the same promise chain as prime.
  const previousLoader = window.__ModuleLoader__;
  window.__ModuleLoader__ = modules.loader();
  const uninstallLoader = () => {
    window.__ModuleLoader__ = previousLoader;
  };

  /** Loads the entry and hands back its exports, or throws with a reason. */
  const loadEntry = async () => {
    await modules.loadEntry(ENTRY_ID, ENTRY_URL);
    return modules.get(ENTRY_ID);
  };

  const { ctx, trace } = createDshContext({
    services: {
      locale: createDshLocaleService({ locale: () => api.i18n.locale, onChange: api.i18n.onChange }),
      effect: (run) => {
        let cleanup;
        try { cleanup = run(); } catch {}
        const fn = typeof cleanup === "function" ? cleanup : () => {};
        cleanups.push(fn);
        return fn;
      },
      theme: createDshThemeService({
        appearance: () => (document.documentElement.dataset.appearance === "light" ? "light" : "dark"),
        onChange: (listener) => api.events.on("theme", listener),
      }),
      slots,
      sidebarRightTabs: rightTabs,
      // dsh reads both of these synchronously; the workbench API is async. The
      // caches below are filled ahead of time and refreshed on the matching
      // event, so a plugin's getSnapshot() never returns a Promise.
      configForms: createDshConfigFormsService({
        read: (name) => configCache[name],
        write: (name, value) => {
          configCache[name] = { value, revision: (configCache[name]?.revision ?? 0) + 1 };
          void api.store.set(configCache);
          return configCache[name].revision;
        },
      }),
      sessions: createDshSessionsService({
        list: () => sessionCache,
        subscribe: (listener) => api.events.on("session", listener),
      }),
      on: createDshEventsService({
        subscribe: (name, listener) =>
          api.events.on(name === "theme/change" ? "theme" : "session", listener),
        // dsh handlers read the payload: on("theme/change", (next) =>
        // next.active.colorScheme). The shape has to match getTheme().
        payload: (name) =>
          name === "theme/change"
            ? {
                active: {
                  colorScheme:
                    document.documentElement.dataset.appearance === "light" ? "light" : "dark",
                },
              }
            : { locale: api.i18n.locale },
      }).on,
    },
  });

  // Wait for the caches before apply: a plugin that reads config during apply
  // would otherwise see an empty document and overwrite the user's settings.
  Promise.all([prime, loadEntry()])
    .then(async ([, exports]) => applyDshClient(exports || {}, ctx))
    .then((result) => {
      if (disposed) return;
      if (!result.ok) {
        api.ui.toast(LABEL + ": " + (result.error || "apply 失败"), "error");
        return;
      }
      if (trace.stubbed.length > 0) {
        api.ui.toast(LABEL + ": " + summarizeDshTrace(trace), "warning");
      }
      applyThemeBridge();
      queueRender();
    })
    .catch((error) => {
      if (disposed) return;
      // A failed entry load used to disappear into an unhandled rejection, so
      // the plugin looked installed and simply never appeared.
      api.ui.toast(LABEL + ": " + (error && error.message ? error.message : error), "error");
    });

  return dispose;
}

/**
 * The bundle is inlined, not fetched.
 *
 * fetch() rejects non-HTTP schemes — the error is literally "URL scheme
 * wander-plugin is not supported" — and only the module loader can read
 * wander-plugin://. So the source ships inside this file as a string. It is
 * large, hundreds of KB for some plugins, but it is read once at import time
 * and the alternative is a bundle that cannot load at all.
 */
const BUNDLE = ${JSON.stringify(input.bundleSource)};
`;
}

export async function stageDshPlugin(
  item: DshImportItem,
  stagingRoot: string,
  /** Repository root, used to resolve the plugin-api sources when bundling. */
  options: { root?: string } = {},
): Promise<StagedDshPlugin> {
  if (item.kind === "mcp") throw new Error("MCP entries are merged into mcp.json, not staged as plugins.");
  if (item.kind !== "skill" && item.kind !== "theme" && item.kind !== "plugin") {
    throw new Error("Only skill, theme and client plugin items can be staged.");
  }
  const pluginId = item.pluginId ?? dshPluginId(item.packageName ?? item.name);
  const dir = join(stagingRoot, pluginId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  // Filled in below by whichever branch writes theme files; returned so the
  // caller can put one into effect instead of leaving it on disk unapplied.
  const stage: { themeIds?: string[] } = {};
  const manifest: Record<string, unknown> = {
    id: pluginId,
    name: item.packageName ?? item.name,
    version: "0.1.0",
    apiVersion: "1.0",
    description: item.description || `Imported from dsh: ${item.packageName ?? item.name}`,
    author: "dsh import",
    main: "main.mjs",
  };
  if (item.kind === "skill") {
    const skills = item.skills ?? [];
    if (skills.length === 0) throw new Error("No skills to import.");
    await mkdir(join(dir, "skills"), { recursive: true });
    for (const skill of skills) {
      const target = join(dir, "skills", skill.name);
      await copyFiltered(dirname(skill.path), target);
      for (const asset of skill.assets) {
        const source = join(item.path, asset);
        if (!existsSync(source)) continue;
        const destination = join(target, asset);
        await mkdir(dirname(destination), { recursive: true });
        await copyFiltered(source, destination);
      }
    }
    // A package can ship skills *and* a browser bundle. Treating those as
    // exclusive dropped tiny-aquarium's entire UI and installed only its six
    // skills — the plugin looked imported and did nothing visible.
    manifest.contributes = { skills: ["skills"] };
    const ui = await writeClientShell(item, dir, pluginId);
    if (ui) {
      manifest.contributes = { skills: ["skills"], ui: [ui] };
    }
  } else if (item.kind === "plugin" && item.clientBundle) {
    const bundlePath = item.clientBundle;
    if (!bundlePath || !existsSync(bundlePath)) {
      throw new Error("No client bundle to import.");
    }
    // The bundle is evaluated, not rewritten, so it is copied verbatim into a
    // subdirectory and the shell references it by relative path.
    await mkdir(join(dir, "client"), { recursive: true });
    await mkdir(join(dir, "ui"), { recursive: true });
    // The entry file is not the whole plugin: dsh bundles split into sibling
    // chunks (dsh-tiny-aquarium carries a 2.4 MB client.scene.js) that are
    // pulled in later with require.async("./client.scene.js"). Copying only the
    // entry left those unresolvable, and the plugin died the first time the user
    // clicked it.
    await copyBundleDirectory(bundlePath, join(dir, "client"));
    const slot = item.clientSlot ?? "overlay.persistent";
    await writeFile(
      join(dir, "ui", "mount.mjs"),
      clientShellModule({
        slot,
        label: item.packageName ?? item.name,
        pluginId,
        bundleSource: await readFile(join(dir, "client", basename(item.clientBundle)), "utf8"),
      }),
      "utf8",
    );
    manifest.contributes = {
      ui: [
        {
          id: "dsh-ui",
          slot,
          title: item.packageName ?? item.name,
          entry: "ui/mount.mjs",
          order: 50,
        },
      ],
    };
  } else {
    const themes = item.themes ?? [];
    if (themes.length === 0) throw new Error("No themes to import.");
    await mkdir(join(dir, "themes"), { recursive: true });
    stage.themeIds = themes.map((theme) => theme.theme.id);
    for (const theme of themes) {
      await writeFile(
        join(dir, "themes", `${theme.theme.id}.json`),
        `${JSON.stringify(theme.theme, null, 2)}\n`,
        "utf8",
      );
    }
    manifest.contributes = { themes: ["themes"] };
    // A theme package can also ship a browser half — dsh-theme-holo's entire
    // visual layer lives there, injected as a stylesheet and a set of DOM
    // decorations. Classifying it as a theme and keeping only the palette threw
    // that half away, which is why it installed, reported active, and changed
    // nothing.
    const ui = await writeClientShell(item, dir, pluginId);
    if (ui) {
      manifest.contributes = { themes: ["themes"], ui: [ui] };
    }
  }
  await writeFile(join(dir, "main.mjs"), "export function activate() {}\n", "utf8");
  // Bundle the shell so it resolves its imports at build time; the runtime has
  // no import map for `@wanderpilot/plugin-api`.
  const uiEntry = (manifest.contributes as { ui?: Array<{ entry: string }> } | undefined)?.ui?.[0]?.entry;
  if (uiEntry === "ui/mount.mjs") {
    try {
      await bundleShell({ dir, root: options.root ?? process.cwd() });
      (manifest.contributes as { ui: Array<{ entry: string }> }).ui[0]!.entry = "build/mount.mjs";
    } catch (error) {
      // Fail the import rather than ship a shell that cannot load: a plugin that
      // installs and then does nothing is worse than one that refuses.
      // esbuild's message alone is "Build failed with 1 error"; the location
      // lives in `errors[]`. Without it a generated-file syntax error is
      // untraceable, which cost a full round trip the first time.
      const detail =
        (error as { errors?: Array<{ text?: string; location?: { line?: number; lineText?: string } }> })
          .errors?.slice(0, 2)
          .map((e) => `${e.location?.line ?? "?"}: ${e.text ?? ""} ${e.location?.lineText ?? ""}`.trim())
          .join("; ") ?? "";
      throw new Error(
        `dsh 插件外壳打包失败：${error instanceof Error ? error.message : String(error)}${detail ? ` (${detail})` : ""}`,
      );
    }
  }
  await writeFile(join(dir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { dir, pluginId, kind: item.kind, themeIds: stage.themeIds };
}

/**
 * Writes the host shell for a package's client bundle, if it has one.
 *
 * Shared by the skill branch and the theme branch. Both used to be exclusive —
 * a package was skills *or* themes *or* a client plugin — and both times that
 * assumption cost a working plugin: tiny-aquarium lost its UI to its six skills,
 * and dsh-theme-holo lost its entire visual layer to its palette.
 *
 * Returns the `contributes.ui[0]` entry to publish, or undefined when there is
 * no bundle to host.
 */
async function writeClientShell(
  item: DshImportItem,
  dir: string,
  pluginId: string,
): Promise<Record<string, unknown> | undefined> {
  if (!item.clientBundle || !existsSync(item.clientBundle)) return undefined;
  await mkdir(join(dir, "client"), { recursive: true });
  await mkdir(join(dir, "ui"), { recursive: true });
  await copyBundleDirectory(item.clientBundle, join(dir, "client"));
  const slot = item.clientSlot ?? "overlay.persistent";
  await writeFile(
    join(dir, "ui", "mount.mjs"),
    clientShellModule({
      slot,
      label: item.packageName ?? item.name,
      pluginId,
      bundleSource: await readFile(join(dir, "client", basename(item.clientBundle)), "utf8"),
    }),
    "utf8",
  );
  return {
    id: "dsh-ui",
    slot,
    title: item.packageName ?? item.name,
    entry: "ui/mount.mjs",
    order: 50,
  };
}

/**
 * Re-points plugin artwork that asked for a host route.
 *
 * A dsh theme often ships its images and expects its own host half to serve
 * them: dsh-theme-holo has `const ASSET_BASE = "/holo-theme/assets/"` with a
 * comment saying so. Nothing serves that route here, so every image in an
 * otherwise perfect theme is a broken icon.
 *
 * The files are already in the package and wander-plugin:// can read them — only
 * the URL is wrong. So a failed image whose path contains /assets/ is retried
 * against the plugin's own directory.
 *
 * Written here rather than inside the shell template on purpose: a regex in
 * there crosses two escaping layers and the backslashes never survive both.
 */

/**
 * Bundles the generated shell into one self-contained file.
 *
 * Plugin UI modules are served over `wander-plugin://` with no import map, so a
 * bare `import "@wanderpilot/plugin-api"` cannot resolve at runtime — built-in
 * plugins work because the build step bundles them, and this does the same for
 * an imported one. esbuild is loaded lazily: it is only needed when someone
 * actually imports a dsh plugin, and it is a large module to pull into startup.
 */
async function bundleShell(input: { dir: string; root: string }): Promise<void> {
  const entry = join(input.dir, "ui", "mount.mjs");
  const out = join(input.dir, "build", "mount.mjs");
  const apiSrc = join(input.root, "packages", "plugin-api", "src");
  const esbuild = await import("esbuild");
  await esbuild.build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "browser",
    // "error" prints a code frame with the offending line. "silent" only gives
    // "Build failed with 1 error", which is useless for a generated file.
    logLevel: "error",
    // The generated shell may import the runtime and the primitives shim; both
    // are workbench-owned source, so they go into the bundle. React is not
    // bundled: the renderer hands its own copy over through globalThis.
    alias: {
      "@wanderpilot/plugin-api": join(apiSrc, "index.ts"),
      "@wanderpilot/plugin-api/dsh-client-runtime": join(apiSrc, "dsh-client-runtime.ts"),
      "@wanderpilot/plugin-api/dsh-slots": join(apiSrc, "dsh-slots.ts"),
      "@wanderpilot/plugin-api/dsh-primitives": join(apiSrc, "dsh-primitives.ts"),
    },
    external: ["react", "react-dom", "react-dom/client"],
  });
}

/**
 * Copies a dsh client entry and every sibling chunk into `target`.
 *
 * The entry keeps its original basename so that relative `require.async("./x.js")`
 * calls inside the bundle resolve against the same layout they were built with.
 * Only `.js`/`.mjs` files are taken — the rest of a package directory is docs and
 * assets the runtime never asks for.
 */
/**
 * Copies everything beside the entry that a bundle might reach for.
 *
 * This used to take only `.js`/`.mjs`, so every image, font, stylesheet and
 * JSON fixture a package shipped was left behind — the plugin loaded, called
 * URL(...) on a file that was not there, and the window showed a broken image
 * (`net::ERR_FILE_NOT_FOUND`) with no other symptom.
 *
 * Source maps and TypeScript sources are excluded: they are large, useless at
 * runtime, and one package ships its whole `src/` next to `lib/`.
 */
const BUNDLE_SKIP_EXTENSIONS = /\.(map|ts|tsx|md|yml|yaml)$/i;

async function copyBundleDirectory(entry: string, target: string): Promise<void> {
  const sourceDir = dirname(entry);
  await mkdir(target, { recursive: true });
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entryFile of entries) {
    const from = join(sourceDir, entryFile.name);
    const to = join(target, entryFile.name);
    if (entryFile.isDirectory()) {
      await cp(from, to, {
        recursive: true,
        filter: (path) => !SKIP_DIRS.has(basename(path)) && !BUNDLE_SKIP_EXTENSIONS.test(path),
      });
      continue;
    }
    if (!entryFile.isFile()) continue;
    if (BUNDLE_SKIP_EXTENSIONS.test(entryFile.name)) continue;
    await copyFile(from, to);
  }
}

async function copyFiltered(source: string, target: string): Promise<void> {
  const info = await stat(source);
  if (info.isDirectory()) {
    await cp(source, target, {
      recursive: true,
      filter: (path) => !SKIP_DIRS.has(basename(path)),
    });
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await cp(source, target);
}

/**
 * Merges MCP entries into the workbench profile. Existing names are kept
 * unless `overwrite` is set, so importing a profile twice cannot silently
 * replace credentials the user edited here.
 */
export async function mergeDshMcp(
  profileDir: string,
  entries: DshMcpAsset[],
  overwrite = false,
): Promise<{ merged: string[]; skipped: string[] }> {
  const path = join(profileDir, "mcp.json");
  const config = (await readJson(path)) ?? {};
  const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
  const merged: string[] = [];
  const skipped: string[] = [];
  for (const entry of entries) {
    if (servers[entry.name] !== undefined && !overwrite) {
      skipped.push(entry.name);
      continue;
    }
    assertValidMcpEntry(entry.name, entry.entry);
    servers[entry.name] = entry.entry;
    merged.push(entry.name);
  }
  if (merged.length > 0) {
    await mkdir(profileDir, { recursive: true });
    await writeFile(
      path,
      `${JSON.stringify({ ...config, mcpServers: servers }, null, 2)}\n`,
      "utf8",
    );
  }
  return { merged, skipped };
}

