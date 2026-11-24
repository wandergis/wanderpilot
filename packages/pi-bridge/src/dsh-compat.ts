/**
 * What survives the crossing, per capability, plus the prompt for what does not.
 *
 * Two answers to the same question. `compatibilityOf` produces the table a user
 * reads before installing: each dsh capability, whether it transferred, where
 * the original lives, what takes its place. `buildPortPrompt` produces the
 * instructions for an agent to rewrite the parts that could not come across.
 *
 * Both are pure functions of what was found on disk, which is why they sit apart
 * from the scanner that finds it.
 */

import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { describeForeignDom, type DshDomDependency } from "./dsh-dom-deps";
import type {
  DshCompatibilityEntry,
  DshImportItem,
  DshManifest,
  DshSkillAsset,
  DshThemeAsset,
} from "./dsh-import-types";

export /**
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


export function buildPortPrompt(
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
