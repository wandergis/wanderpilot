/**
 * Import data-only parts of a dsh installation: skills, theme palettes and MCP
 * servers. Host plugins that speak Cordis are not evaluated; they are reported
 * with a porting prompt so an agent can rewrite them against the Pi/workbench
 * APIs instead of pretending a binary-compatible layer exists.
 *
 * This file is the read half — scan a profile, decide what each package is.
 * Writing lives in dsh-stage.ts; the palette, skill, MCP and shell code each
 * have their own file. Re-exports at the bottom keep the old import path working.
 */

import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DSH_SLOT_MAP } from "@wanderpilot/plugin-api";
import { buildPortPrompt, compatibilityOf } from "./dsh-compat";
import { collectSkills } from "./dsh-skills";
import { collectThemes } from "./dsh-theme-extract";
import { findDomDependencies, findHostCalls } from "./dsh-dom-deps";
import { dshPluginId, readJson } from "./dsh-shared";
import { scanMcpConfig } from "./dsh-mcp";
import type {
  DshClassification,
  DshImportItem,
  DshImportKind,
  DshManifest,
  DshScanReport,
} from "./dsh-import-types";

/**
 * Where a package's browser bundle can live.
 *
 * Ordered by how often each turned up in the market crawl. `src/client.js` was
 * added after @1e0zj/dsh-plugin-mall was rejected for having "no importable
 * assets" — it declares `dsh.client` and its bundle is right there, the list
 * simply did not look in that directory.
 */
const CLIENT_BUNDLE_CANDIDATES = [
  "client.js",
  "client.mjs",
  "lib/client.js",
  "client/client.js",
  "client/index.js",
  "src/client.js",
  "src/client.ts",
  "src/index/client.js",
  "dist/client.js",
];

/**
 * Finds the file whose `apply(ctx)` is a package's host half.
 *
 * `main` is the declared entry, and for these packages it is the host bundle:
 * they are dsh plugins, so the Node-facing half is what npm treats as the
 * package's main. The two fallbacks exist because a few packages point `main` at
 * a source file or omit the extension.
 */
async function resolveHostEntry(pkgDir: string, mainPath: string): Promise<string | undefined> {
  const candidates = [mainPath, join(pkgDir, "index.js"), join(pkgDir, "lib", "index.js")];
  for (const candidate of candidates) {
    if (!existsSync(candidate) || !(await isFile(candidate))) continue;
    // Only ESM with an `apply` export counts; a CommonJS helper file is not a
    // host half and would only add a failed import at activate time.
    const source = await readFile(candidate, "utf8").catch(() => "");
    if (/export\s+(?:async\s+)?function\s+apply\b|export\s+(?:const|let)\s+apply\b/.test(source)) {
      return candidate;
    }
  }
  return undefined;
}

/** True when the path is a plain file. A directory named `index.js` is not. */
async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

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

  // Where the host half lives, if the package has one. Its `apply(ctx)` is what
  // registers HTTP routes for the client half; without it the plugin renders and
  // every fetch fails, which is the failure mode that made half the market look
  // "installed but broken".
  const hostEntry = await resolveHostEntry(input.pkgDir, mainPath);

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
    if (hostEntry) item.hostBundle = hostEntry;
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

// The public surface, unchanged from before the split so no call site had to
// move. `export * from` for the types; explicit re-exports for everything else.
export * from "./dsh-import-types";
export { buildPortPrompt, compatibilityOf } from "./dsh-compat";
export { clientShellModule } from "./dsh-shell";
export { collectSkills } from "./dsh-skills";
export { collectThemes } from "./dsh-theme-extract";
export { dshPluginId } from "./dsh-shared";
export { mergeDshMcp, normalizeMcpEntry, scanMcpConfig } from "./dsh-mcp";
export { stageDshPlugin } from "./dsh-stage";
export type { StagedDshPlugin } from "./dsh-stage";
