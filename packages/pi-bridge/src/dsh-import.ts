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
import { DSH_SLOT_MAP } from "@wanderpilot/plugin-api";
import { parseDocument } from "yaml";
import { assertValidMcpEntry } from "./mcp-json";

/**
 * Import data-only parts of a dsh installation: skills, theme palettes and MCP
 * servers. Host plugins that speak Cordis are not evaluated; they are reported
 * with a porting prompt so an agent can rewrite them against the Pi/workbench
 * APIs instead of pretending a binary-compatible layer exists.
 */

export * from "./dsh-import-types";
// `export *` re-exports without bringing the names into this file's scope, so
// the types have to be imported as well.
import type {
  DshClassification,
  DshCompatibilityEntry,
  DshImportItem,
  DshImportKind,
  DshManifest,
  DshMcpAsset,
  DshScanReport,
  DshSkillAsset,
  DshThemeAsset,
} from "./dsh-import-types";
export { collectThemes } from "./dsh-theme-extract";
import { collectThemes } from "./dsh-theme-extract";
import { readJson, isRecord, slug } from "./dsh-shared";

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

