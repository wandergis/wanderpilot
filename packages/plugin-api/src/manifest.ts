import { z } from "zod";
import { CONTRIBUTION_LIMITS, MANIFEST_LIMITS } from "./manifest-limits";
import { assertWhenClause } from "./menus";
import { isApiVersionCompatible } from "./version.mjs";

export const PLUGIN_API_VERSION = "1.0";

/**
 * Disclosure-only capability labels. The host shows them in install and
 * management surfaces; they do not gate runtime access.
 */
export const PLUGIN_CAPABILITIES = [
  "fs",
  "process",
  "network",
  "secrets",
  "clipboard",
  "agent",
  "browser",
  "terminal",
  "ui",
] as const;

export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number];

export const UI_SLOTS = [
  "titlebar.right",
  "app.rail.top",
  "app.rail.bottom",
  "sidebar.header",
  "sidebar.primary",
  "sidebar.bottom",
  "chat.header",
  "chat.aside",
  "chat.floating",
  "chat.activity",
  "composer.actions",
  "right.panel",
  "statusbar.left",
  "statusbar.right",
  "overlay",
  /**
   * A layer that stays on screen, unlike `overlay` which is modal.
   *
   * dsh has one such slot (`shell.overlay`) and plugins use it for ambient
   * decoration — a tank in the corner, a wallpaper. Putting those in `overlay`
   * meant they rendered only while a modal was open, so an aquarium plugin
   * installed cleanly and then showed nothing.
   *
   * The layer is inert by default (`pointer-events: none`) because it covers the
   * whole window; a plugin that wants clicks opts back in on its own elements.
   */
  "overlay.persistent",
] as const;

export type UiSlot = (typeof UI_SLOTS)[number];

const relativePath = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.startsWith("\\") &&
      !value.split(/[\\/]/).includes(".."),
    "must be a relative path inside the plugin directory",
  );

const commandSchema = z.object({
  id: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
  title: z.string().min(1).max(80),
  description: z.string().max(240).optional(),
  keybinding: z.string().max(40).optional(),
  palette: z.boolean().default(true),
});

const uiSchema = z.object({
  id: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
  slot: z.enum(UI_SLOTS),
  title: z.string().max(80).optional(),
  entry: relativePath,
  order: z.number().int().min(0).max(10000).default(100),
});

/**
 * 工作台在「召唤」面板里的样子。
 *
 * 约束的核心是**插件描述自己，不控制界面**：
 *
 * - `id` 就是接进会话时用的 toolkit 标识（`"gis"`），两边必须一致 ——
 *   这是唯一能让「点这个按钮」和「哪些工具被激活」对上关系的东西。
 * - `title / blurb` 是文案，纯文本。
 * - `examples` 是给用户的起点，**点一下只是把文字填进输入框**，不是执行。
 *   所以必须是纯文本、必须短。带 HTML 或换行的会被拒 —— 一个能在提示词里
 *   藏脚本的入口，比没有这个入口危险得多。
 * - `accent` 只允许调色板里的几个值，不许插件自定义颜色：十个插件凑出十种
 *   按钮风格，界面就没法看了。
 */
const workbenchExample = z
  .string()
  .min(4)
  .max(60)
  .refine((value) => !/[<>\r\n]/.test(value), "examples must be plain single-line text");

const workbenchSchema = z.object({
  id: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z][a-z0-9_-]*$/, "lowercase id, matches the toolkit name"),
  title: z.string().min(2).max(40),
  /**
   * 收起时那一行里显示的词。
   *
   * **这是整个交互的钩子。** 收起状态只有一行，用户能不能被吸引全靠它 ——
   * 「地图分析」四个字比「GIS Studio」有用得多，「4 个能力」更是等于没说。
   *
   * 限 2–8 个字：写不下就说明没想清楚自己能干什么。不许带品牌名或版本号，
   * 那些在展开后的 title 里。
   */
  chip: z
    .string()
    .min(2)
    .max(8)
    .refine((v) => !/[<>\r\n]/.test(v), "chip must be plain single-line text"),
  blurb: z.string().min(2).max(80),
  /** 工具数量，显示成「8 个工具」。省略就不显示。 */
  tools: z.number().int().min(0).max(999).optional(),
  accent: z.enum(["blue", "green", "orange", "purple", "teal", "gray"]).optional(),
  examples: z.array(workbenchExample).max(3).default([]),
});

const chatBlockSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
    entry: relativePath,
    order: z.number().int().min(0).max(10000).default(100),
    tools: z.array(z.string().min(1).max(64)).min(1).max(20).optional(),
    block: z
      .string()
      .min(2)
      .max(64)
      .regex(/^[a-z][a-z0-9.-]*$/, "must be a lowercase block name")
      .optional(),
    /** Keep this card outside the collapsed tool-run group. */
    standalone: z.boolean().default(false),
    /** Feed raw tool-argument deltas to the renderer while the model writes them. */
    streamArgs: z.boolean().default(false),
  })
  .refine((value) => Boolean(value.tools?.length || value.block), {
    message: "a chat block must declare tools or block",
  });

const contextProviderSchema = z.object({
  id: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
  title: z.string().min(1).max(80),
  entry: relativePath,
  order: z.number().int().min(0).max(10000).default(100),
});

export const MENU_LOCATIONS = [
  "files.context",
  "chat.message",
  "chat.tool",
  "editor.title",
] as const;

export type PluginMenuLocation = (typeof MENU_LOCATIONS)[number];

const menuSchema = z.object({
  id: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
  command: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
  location: z.enum(MENU_LOCATIONS),
  title: z.string().min(1).max(80).optional(),
  when: z.string().min(1).max(200).optional(),
  group: z.string().min(1).max(40).optional(),
  order: z.number().int().min(0).max(10000).default(100),
});

const fileViewerSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
    title: z.string().min(1).max(80).optional(),
    extensions: z
      .array(z.string().regex(/^\.[a-z0-9]+$/i, "must be a file extension like .geojson"))
      .min(1)
      .max(20)
      .optional(),
    mimeTypes: z.array(z.string().min(1).max(120)).min(1).max(20).optional(),
    priority: z.number().int().min(0).max(1000).default(100),
    entry: relativePath,
  })
  .refine((value) => Boolean(value.extensions?.length || value.mimeTypes?.length), {
    message: "a file viewer must declare extensions or mimeTypes",
  });

const artifactRendererSchema = z
  .object({
    id: z
      .string()
      .min(3)
      .max(80)
      .regex(/^[a-z0-9][a-z0-9._-]*$/, "must be lowercase, dot-separated"),
    title: z.string().min(1).max(80).optional(),
    kinds: z
      .array(
        z.enum(["image", "video", "audio", "document", "web", "data", "code", "other"]),
      )
      .min(1)
      .max(8)
      .optional(),
    extensions: z
      .array(z.string().regex(/^\.[a-z0-9]+$/i, "must be a file extension like .geojson"))
      .min(1)
      .max(20)
      .optional(),
    priority: z.number().int().min(0).max(1000).default(100),
    entry: relativePath,
  })
  .refine((value) => Boolean(value.kinds?.length || value.extensions?.length), {
    message: "an artifact renderer must declare kinds or extensions",
  });

const activationEventSchema = z
  .string()
  .max(120)
  .regex(
    /^(onStartup|onCommand:[a-z0-9][a-z0-9._-]*|workspaceContains:[^\s].*)$/,
    "must be onStartup, onCommand:<id> or workspaceContains:<path>",
  );

const configurationPropertySchema = z
  .object({
    type: z.enum(["string", "number", "boolean"]),
    title: z.string().min(1).max(80).optional(),
    description: z.string().max(400).optional(),
    default: z.union([z.string(), z.number(), z.boolean()]).optional(),
    enum: z.array(z.union([z.string(), z.number()])).min(1).max(50).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    scope: z.enum(["global", "workspace"]).default("global"),
  })
  .superRefine((value, ctx) => {
    if (value.type === "boolean" && value.enum) {
      ctx.addIssue({ code: "custom", message: "boolean settings cannot declare an enum" });
    }
    if (
      value.enum &&
      value.default !== undefined &&
      typeof value.default !== "boolean" &&
      !value.enum.includes(value.default)
    ) {
      ctx.addIssue({ code: "custom", message: "default must be one of the enum values" });
    }
    if (value.type !== "number" && (value.minimum !== undefined || value.maximum !== undefined)) {
      ctx.addIssue({ code: "custom", message: "minimum/maximum only apply to numbers" });
    }
    if (typeof value.default === "number" && value.minimum !== undefined && value.default < value.minimum) {
      ctx.addIssue({ code: "custom", message: "default is below the minimum" });
    }
    if (typeof value.default === "number" && value.maximum !== undefined && value.default > value.maximum) {
      ctx.addIssue({ code: "custom", message: "default is above the maximum" });
    }
  });

export type PluginConfigurationProperty = z.infer<typeof configurationPropertySchema>;

export interface PluginConfiguration {
  title?: string;
  description?: string;
  properties: Record<string, PluginConfigurationProperty>;
}

const configurationSchema = z.object({
  title: z.string().min(1).max(80).optional(),
  description: z.string().max(400).optional(),
  properties: z.record(
    z.string().regex(/^[a-z][a-zA-Z0-9._-]{0,63}$/, "must be a camelCase setting key"),
    configurationPropertySchema,
  ),
});

const pluginIdSchema = z
  .string()
  .min(3)
  .max(64)
  .regex(
    /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/,
    "id must contain lowercase letters, digits, dots, dashes or underscores",
  );

/**
 * One MCP server a plugin brings with it.
 *
 * Values are static strings — a plugin cannot interpolate the user's settings or
 * secrets here, so a server a plugin declares never carries a credential the
 * plugin could not already read. The host namespaces `id` into
 * `plugin-<pluginId>-<id>` and registers it in memory: nothing is written to the
 * app profile's `mcp.json`, and disabling the plugin unregisters the server.
 */
const mcpServerSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(32)
      .regex(/^[a-z0-9][a-z0-9-]*$/, "must be lowercase letters, digits or dashes"),
    label: z.string().min(1).max(80).optional(),
    description: z.string().max(300).optional(),
    transport: z.enum(["stdio", "http"]),
    command: z.string().min(1).max(200).optional(),
    args: z.array(z.string().max(400)).max(20).default([]),
    env: z
      .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(2000))
      .optional(),
    url: z.string().max(500).optional(),
    headers: z.record(z.string().min(1).max(120), z.string().max(2000)).optional(),
    exposure: z.enum(["codemode", "deferred", "direct", "hidden"]).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.transport === "stdio") {
      if (!value.command) {
        ctx.addIssue({ code: "custom", message: "stdio servers need a command" });
      }
      if (value.url || value.headers) {
        ctx.addIssue({ code: "custom", message: "stdio servers cannot declare url or headers" });
      }
      if (value.command && (value.command.includes("/") || value.command.includes("\\"))) {
        ctx.addIssue({
          code: "custom",
          message: "command must be a bare executable found on PATH",
        });
      }
    }
    if (value.transport === "http") {
      if (!value.url) {
        ctx.addIssue({ code: "custom", message: "http servers need a url" });
      } else if (!/^https?:\/\//i.test(value.url)) {
        ctx.addIssue({ code: "custom", message: "url must be http or https" });
      }
      if (value.command || value.args.length > 0 || value.env) {
        ctx.addIssue({
          code: "custom",
          message: "http servers cannot declare command, args or env",
        });
      }
    }
  });

export const pluginManifestSchema = z.object({
  id: pluginIdSchema,
  name: z.string().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, "must be semver"),
  /**
   * The oldest plugin API this plugin was written against — a floor, not a pin.
   *
   * It used to be `z.literal(PLUGIN_API_VERSION)`, which rejected every plugin
   * the moment the host gained a feature: `1.0 !== 1.1`. That makes an additive
   * change a breaking one for every plugin in the wild, which is the opposite of
   * what a version number is for.
   *
   * Within a major version the contract is additive, so any plugin requiring
   * `1.0` runs on a `1.1` host. A major bump is where removals are allowed, and
   * `isApiVersionCompatible` refuses across majors in both directions.
   */
  apiVersion: z
    .string()
    .regex(/^\d+\.\d+$/, "must be MAJOR.MINOR, e.g. \"1.0\"")
    .refine((value) => isApiVersionCompatible(value, PLUGIN_API_VERSION), {
      message: `this build provides plugin API ${PLUGIN_API_VERSION}, which cannot run a plugin requiring a different major or a newer API`,
    }),
  description: z.string().max(400).default(""),
  author: z.string().max(120).optional(),
  main: relativePath.default("main.mjs"),
  /** Workbench version range, e.g. `^1.2.0`. */
  engines: z
    .object({
      workbench: z.string().min(1).max(40),
    })
    .optional(),
  /** Plugin ids that must be active before this plugin loads. */
  extensionDependencies: z.array(pluginIdSchema).max(MANIFEST_LIMITS.extensionDependencies).default([]),
  capabilities: z
    .array(z.enum(PLUGIN_CAPABILITIES))
    .max(PLUGIN_CAPABILITIES.length)
    .default([]),
  activationEvents: z.array(activationEventSchema).min(1).max(MANIFEST_LIMITS.activationEvents).default(["onStartup"]),
  contributes: z
    .object({
      commands: z.array(commandSchema).max(CONTRIBUTION_LIMITS.commands).default([]),
      ui: z.array(uiSchema).max(CONTRIBUTION_LIMITS.ui).default([]),
      themes: z.array(relativePath).max(CONTRIBUTION_LIMITS.themes).default([]),
      skills: z.array(relativePath).max(CONTRIBUTION_LIMITS.skills).default([]),
      chatBlocks: z.array(chatBlockSchema).max(CONTRIBUTION_LIMITS.chatBlocks).default([]),
      context: z.array(contextProviderSchema).max(CONTRIBUTION_LIMITS.context).default([]),
      menus: z.array(menuSchema).max(CONTRIBUTION_LIMITS.menus).default([]),
      fileViewers: z.array(fileViewerSchema).max(CONTRIBUTION_LIMITS.fileViewers).default([]),
      artifactRenderers: z.array(artifactRendererSchema).max(CONTRIBUTION_LIMITS.artifactRenderers).default([]),
      mcpServers: z.array(mcpServerSchema).max(CONTRIBUTION_LIMITS.mcpServers).default([]),
      workbench: workbenchSchema.optional(),
      configuration: configurationSchema.optional(),
    })
    .default({
      commands: [],
      ui: [],
      themes: [],
      skills: [],
      chatBlocks: [],
      context: [],
      menus: [],
      fileViewers: [],
      artifactRenderers: [],
      mcpServers: [],
    }),
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;
export type PluginCommandContribution = z.infer<typeof commandSchema>;
export type PluginUiContribution = z.infer<typeof uiSchema>;
export type PluginChatBlockContribution = z.infer<typeof chatBlockSchema>;
export type PluginContextProviderContribution = z.infer<typeof contextProviderSchema>;
export type PluginMenuContribution = z.infer<typeof menuSchema>;
export type PluginFileViewerContribution = z.infer<typeof fileViewerSchema>;
export type PluginArtifactRendererContribution = z.infer<typeof artifactRendererSchema>;
export type PluginMcpServerDeclaration = z.infer<typeof mcpServerSchema>;

export interface ManifestValidationResult {
  ok: boolean;
  manifest?: PluginManifest;
  errors: string[];
}

export function validateManifest(input: unknown): ManifestValidationResult {
  const parsed = pluginManifestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "manifest";
        return `${path}: ${issue.message}`;
      }),
    };
  }

  const errors: string[] = [];
  const capabilities = new Set<string>();
  for (const capability of parsed.data.capabilities) {
    if (capabilities.has(capability)) errors.push(`duplicate capability: ${capability}`);
    capabilities.add(capability);
  }
  const activationEvents = new Set<string>();
  for (const event of parsed.data.activationEvents) {
    if (activationEvents.has(event)) errors.push(`duplicate activation event: ${event}`);
    activationEvents.add(event);
  }
  const dependencies = new Set<string>();
  for (const dependency of parsed.data.extensionDependencies) {
    if (dependency === parsed.data.id) {
      errors.push(`plugin cannot depend on itself: ${dependency}`);
    }
    if (dependencies.has(dependency)) {
      errors.push(`duplicate extension dependency: ${dependency}`);
    }
    dependencies.add(dependency);
  }
  const commandIds = new Set<string>();
  for (const command of parsed.data.contributes.commands) {
    if (commandIds.has(command.id)) errors.push(`duplicate command id: ${command.id}`);
    commandIds.add(command.id);
  }

  const uiIds = new Set<string>();
  for (const contribution of parsed.data.contributes.ui) {
    if (uiIds.has(contribution.id)) errors.push(`duplicate ui id: ${contribution.id}`);
    uiIds.add(contribution.id);
  }

  const blockIds = new Set<string>();
  for (const contribution of parsed.data.contributes.chatBlocks) {
    if (blockIds.has(contribution.id)) errors.push(`duplicate chat block id: ${contribution.id}`);
    blockIds.add(contribution.id);
  }

  const menuIds = new Set<string>();
  for (const contribution of parsed.data.contributes.menus) {
    if (menuIds.has(contribution.id)) errors.push(`duplicate menu id: ${contribution.id}`);
    menuIds.add(contribution.id);
    if (!commandIds.has(contribution.command)) {
      errors.push(
        `menu ${contribution.id} references unknown command: ${contribution.command}`,
      );
    }
    if (contribution.when) {
      try {
        assertWhenClause(contribution.when);
      } catch (error) {
        errors.push(`menu ${contribution.id}: ${(error as Error).message}`);
      }
    }
  }

  const viewerIds = new Set<string>();
  for (const viewer of parsed.data.contributes.fileViewers) {
    if (viewerIds.has(viewer.id)) errors.push(`duplicate file viewer id: ${viewer.id}`);
    viewerIds.add(viewer.id);
  }

  const rendererIds = new Set<string>();
  for (const renderer of parsed.data.contributes.artifactRenderers) {
    if (rendererIds.has(renderer.id)) {
      errors.push(`duplicate artifact renderer id: ${renderer.id}`);
    }
    rendererIds.add(renderer.id);
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, manifest: parsed.data, errors: [] };
}
