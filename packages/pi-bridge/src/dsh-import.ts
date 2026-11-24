import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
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
  DshScanReport,
  DshSkillAsset,
  DshThemeAsset,
} from "./dsh-import-types";
export { collectThemes } from "./dsh-theme-extract";
export { mergeDshMcp, normalizeMcpEntry, scanMcpConfig } from "./dsh-mcp";
export { clientShellModule } from "./dsh-shell";
export { stageDshPlugin } from "./dsh-stage";
export type { StagedDshPlugin } from "./dsh-stage";
export { dshPluginId } from "./dsh-shared";
import { scanMcpConfig } from "./dsh-mcp";
import { collectThemes } from "./dsh-theme-extract";
import { dshPluginId, readJson, slug } from "./dsh-shared";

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
