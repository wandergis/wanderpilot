import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import {
  parseWorkbenchTheme,
  type ThemeTokenName,
  type WorkbenchTheme,
} from "@pi-workbench/plugin-api";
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
  /** Present when at least part of the plugin needs an LLM-assisted port. */
  portPrompt?: string;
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
  const hasClient = Boolean(manifest.dsh?.client);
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
  const portParts = [
    flags.client && !themeAuto && "客户端 UI（dsh.client / React 设计系统）",
    flags.preset && "agent preset / persona",
    flags.tools && "Cordis 工具注册",
    flags.commands && "Cordis 命令注册",
    flags.providers && "Cordis Provider 注册",
    flags.mcp && "Cordis MCP 集成",
  ].filter((part): part is string => Boolean(part));
  const classification: DshClassification =
    portParts.length === 0 && (skills.length > 0 || themes.length > 0)
      ? "auto"
      : skills.length > 0 || themes.length > 0
        ? "partial"
        : "port";
  const pluginId = kind === "plugin" ? undefined : dshPluginId(manifest.name);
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
  const skinPath = join(pkgDir, "skin.json");
  if (!existsSync(skinPath)) return [];
  const skin = (await readJson(skinPath)) as
    | { id?: string; name?: string; colorSchemes?: string[] }
    | undefined;
  if (!skin) return [];
  const sourceCandidates = [
    join(pkgDir, "client.js"),
    join(pkgDir, "client.mjs"),
    join(pkgDir, "client.ts"),
    join(pkgDir, "src", "client.ts"),
    join(pkgDir, manifest.main ?? "index.js"),
  ];
  const sourcePath = sourceCandidates.find((path) => existsSync(path));
  if (!sourcePath) return [];
  const source = await readFile(sourcePath, "utf8").catch(() => "");
  const light = paletteObject(source, "LIGHT") ?? paletteObject(source, "light");
  const dark = paletteObject(source, "DARK") ?? paletteObject(source, "dark");
  const direct = cssPalette(source);
  const themes: DshThemeAsset[] = [];
  const baseId = skin.id || manifest.name || basename(pkgDir);
  const baseName = skin.name || manifest.name || baseId;
  for (const appearance of ["light", "dark"] as const) {
    const palette = appearance === "light" ? light ?? direct : dark ?? (direct ? undefined : light);
    if (!palette) continue;
    const theme = buildTheme({
      id: `dsh-${slug(baseId)}-${appearance}`,
      name: `${baseName} · ${appearance === "light" ? "Light" : "Dark"}`,
      appearance,
      palette,
    });
    if (theme) themes.push({ theme, source: sourcePath });
  }
  return themes;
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
    "--dsw-alias-brand-primary": "accent",
  };
  for (const [token, key] of Object.entries(map)) {
    const match = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(source);
    if (match) palette[key] = match[1]!.trim();
  }
  return Object.keys(palette).length > 0 ? palette : undefined;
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
    panel: card,
    panelRaised: p.input ?? card,
    border: p.border ?? (input.appearance === "light" ? "#e5e5df" : "#3a3a3a"),
    borderStrong: p.border ?? (input.appearance === "light" ? "#d4d4cc" : "#4a4a4a"),
    text,
    textMuted: p.textSub ?? text,
    textDim: p.textSub ?? text,
    accent,
    accentContrast: p.btnText ?? (input.appearance === "light" ? "#ffffff" : "#1e1e1e"),
    accentSoft: alpha(accent, 0.16),
    success: p.success ?? (input.appearance === "light" ? "#2f9e44" : "#69db7c"),
    warning: p.warning ?? (input.appearance === "light" ? "#f59e0b" : "#f5ad31"),
    danger: p.danger ?? (input.appearance === "light" ? "#ec1313" : "#f25a5a"),
    codeBg: p.input ?? page,
    selection: p.selected ?? p.hover ?? alpha(accent, 0.12),
    shadow:
      input.appearance === "light" ? "rgba(37, 37, 37, 0.12)" : "rgba(0, 0, 0, 0.42)",
  };
  const parsed = parseWorkbenchTheme({
    id: input.id,
    name: input.name,
    appearance: input.appearance,
    colors,
  });
  return parsed.ok ? parsed.theme : undefined;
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
    `把 dsh 插件 ${item.packageName ?? item.name} 移植到 Pi Workbench，并完成调试。`,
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
  kind: "skill" | "theme";
}

/**
 * Materialises one importable item into a workbench plugin folder. Skills and
 * themes become ordinary plugins, so they inherit install/disable/remove and
 * theme reload behaviour instead of bypassing the plugin host.
 */
export async function stageDshPlugin(
  item: DshImportItem,
  stagingRoot: string,
): Promise<StagedDshPlugin> {
  if (item.kind === "mcp") throw new Error("MCP entries are merged into mcp.json, not staged as plugins.");
  if (item.kind !== "skill" && item.kind !== "theme") {
    throw new Error("Only skill and theme items can be staged as plugins.");
  }
  const pluginId = item.pluginId ?? dshPluginId(item.packageName ?? item.name);
  const dir = join(stagingRoot, pluginId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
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
    manifest.contributes = { skills: ["skills"] };
  } else {
    const themes = item.themes ?? [];
    if (themes.length === 0) throw new Error("No themes to import.");
    await mkdir(join(dir, "themes"), { recursive: true });
    for (const theme of themes) {
      await writeFile(
        join(dir, "themes", `${theme.theme.id}.json`),
        `${JSON.stringify(theme.theme, null, 2)}\n`,
        "utf8",
      );
    }
    manifest.contributes = { themes: ["themes"] };
  }
  await writeFile(join(dir, "main.mjs"), "export function activate() {}\n", "utf8");
  await writeFile(join(dir, "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { dir, pluginId, kind: item.kind };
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

