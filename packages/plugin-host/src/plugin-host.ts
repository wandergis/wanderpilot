import { EventEmitter } from "node:events";
import { unzipSync } from "fflate";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { preserveDamagedState, readStateFile, writeStateFile } from "./plugin-state";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import {
  PLUGIN_HOOK_NAMES,
  piThemeToWorkbench,
  parseWorkbenchTheme,
  satisfiesVersion,
  validateManifest,
  localizeManifest,
  parsePluginNls,
  createScopedTranslator,
  type AgentToolDefinition,
  type CommandResult,
  type CommandSnapshot,
  type Locale,
  type PluginConfirmOptions,
  type PluginConfigurationProperty,
  type PluginHookName,
  type PluginMainContext,
  type PluginCompletionRequest,
  type PluginCompletionResult,
  type PluginManifest,
  type PluginMcpServerContribution,
  type PluginNls,
  type PluginAuthSession,
  type PluginLogEntry,
  type PluginLogger,
  type PluginLogLevel,
  type PluginMessages,
  type PluginNotificationAction,
  type PluginOAuthOptions,
  type PluginProgressContext,
  type PluginWatchEvent,
  type PluginTone,
  type PluginModule,
  type PluginPickItem,
  type PluginPromptOptions,
  type PluginRpcHandler,
  type PluginSnapshot,
  type PluginToolAfterResult,
  type PluginToolBeforeResult,
  type PluginToolCall,
  type PluginToolMiddleware,
  type PluginToolOutcome,
  type ProviderContribution,
  type WorkbenchTheme,
} from "@wanderpilot/plugin-api";
import { ThemeRegistry, defaultTheme } from "./theme-registry";
import type { PluginWorker, PluginWorkerFactory } from "./worker";

export interface HostServices {
  workspace: PluginMainContext["services"]["workspace"];
  files: PluginMainContext["services"]["files"];
  search: PluginMainContext["services"]["search"];
  git: PluginMainContext["services"]["git"];
  terminal: PluginMainContext["services"]["terminal"];
  browser: PluginMainContext["services"]["browser"];
  sessions: PluginMainContext["services"]["sessions"];
  memory: PluginMainContext["services"]["memory"];
  diagnostics: PluginMainContext["services"]["diagnostics"];
  runtime: PluginMainContext["services"]["runtime"];
  harness: PluginMainContext["services"]["harness"];
  dshImport: PluginMainContext["services"]["dshImport"];
  skillMarket: PluginMainContext["services"]["skillMarket"];
  processes: PluginMainContext["services"]["processes"];
  scripts: PluginMainContext["services"]["scripts"];
  agent: Omit<PluginMainContext["services"]["agent"], "complete"> & {
    /**
     * One-shot completion. The host passes the owning plugin id so the call
     * budget and the error message can be attributed to one plugin.
     */
    complete: (
      pluginId: string,
      request: PluginCompletionRequest,
    ) => Promise<PluginCompletionResult>;
  };
  automations: PluginMainContext["services"]["automations"];
  secrets: {
    read: (pluginId: string, key: string) => Promise<string | undefined> | string | undefined;
    write: (pluginId: string, key: string, value: string) => Promise<void> | void;
    remove: (pluginId: string, key: string) => Promise<void> | void;
    keys: (pluginId: string) => Promise<string[]> | string[];
  };
  notify: (
    message: string,
    tone?: PluginTone,
    actions?: PluginNotificationAction[],
  ) => void;
  /** OAuth 2.0 + PKCE through the system browser and a loopback listener. */
  auth: {
    oauth: (options: PluginOAuthOptions) => Promise<PluginAuthSession>;
  };
  /**
   * Services for a dsh plugin's host half.
   *
   * Optional so the host can run without them (tests, headless), and so the
   * desktop side owns starting the loopback listener rather than the plugin
   * host discovering it needs one on the first activate.
   */
  dshHost?: PluginMainContext["dshHost"];
  progress: {
    open: (
      pluginId: string,
      options: { title: string; message?: string; cancellable?: boolean },
    ) => string;
    report: (id: string, message: string, percent?: number) => void;
    close: (id: string) => void;
    onCancel: (id: string, cancel: () => void) => void;
  };
  /** Watches the active workspace; returns a disposer. */
  watch: (
    patterns: string | string[],
    listener: (event: PluginWatchEvent) => void,
  ) => () => void;
  showOverlay: (id: string, section?: string) => void;
  closeOverlay: () => void;
  /** Host-owned dialogs so command plugins do not have to build a panel. */
  prompt: {
    pick: (
      items: PluginPickItem[],
      options?: { title?: string; placeholder?: string },
    ) => Promise<string | undefined> | string | undefined;
    input: (
      options?: PluginPromptOptions,
    ) => Promise<string | undefined> | string | undefined;
    confirm: (options: PluginConfirmOptions) => Promise<boolean> | boolean;
  };
  clipboard: {
    writeText: (text: string) => Promise<void> | void;
    readText: () => Promise<string> | string;
    /** PNG data URL; resolves false when the bytes do not decode. */
    writeImageBytes: (dataUrl: string) => Promise<boolean> | boolean;
  };
}

export interface PluginHostOptions {
  builtinDir: string;
  /**
   * 额外的插件源码目录，**只在开发模式下有值**。
   *
   * 用途是让 `plugins/market/*` 像 builtin 一样直接从源码加载，不用先打包、
   * 再解压到 `<dataDir>/plugins/`。开发者改一行就该看到效果，而不是
   * 「build → 打包 → 装 → 重启」四步，而这四步里任何一步的顺序错了都会
   * 得到「我明明改了」的假象。
   *
   * 同一个 id 在两处都存在时，**这里的优先** —— 源码比之前解压出来的副本新。
   */
  devDirs?: string[];
  userDir: string;
  statePath: string;
  cwd: string;
  nativeThemes?: WorkbenchTheme[];
  services: HostServices;
  /** Installed plugins run through this factory; builtin plugins stay in-process. */
  createWorker?: PluginWorkerFactory;
  /** Best-effort budget for plugin cleanup before the host drops its contributions. */
  deactivateTimeoutMs?: number;
  /** App version used to validate `engines.workbench`. */
  appVersion?: string;
  /** Locale used to resolve `plugin.nls.json` placeholders. */
  locale?: Locale;
}

interface PersistedState {
  disabled: string[];
  data: Record<string, unknown>;
  /** Global values plus per-workspace overrides, keyed by plugin id. */
  settings?: Record<
    string,
    {
      global?: Record<string, unknown>;
      workspace?: Record<string, Record<string, unknown>>;
    }
  >;
  activeTheme?: string;
}

interface ActiveToolMiddleware {
  id: string;
  order: number;
  tools?: string[];
  before?: PluginToolMiddleware["before"];
  after?: PluginToolMiddleware["after"];
  /** Worker-hosted handlers are called through the plugin's utility process. */
  worker?: boolean;
}

interface ActivePlugin {
  /** Manifest as validated from disk, before `plugin.nls.json` is applied. */
  rawManifest?: PluginManifest;
  nls?: PluginNls;
  manifest: PluginManifest;
  dir: string;
  source: "builtin" | "installed";
  /** True when `dir` is a symlink to the source folder rather than a copy. */
  linked?: boolean;
  /** Bumped on each reload so the renderer's module URL changes. */
  revision?: number;
  enabled: boolean;
  status: "active" | "inactive" | "disabled" | "error";
  error?: string;
  errorStack?: string;
  module?: PluginModule;
  disposer?: () => void | Promise<void>;
  commandHandlers: Map<string, (input: { args?: string }) => Promise<CommandResult> | CommandResult>;
  tools: AgentToolDefinition[];
  toolMiddleware: ActiveToolMiddleware[];
  providers: ProviderContribution[];
  hooks: Map<PluginHookName, PluginHookEntry>;
  themes: WorkbenchTheme[];
  data?: unknown;
  worker?: PluginWorker;
  stopping?: boolean;
  errorTimes?: number[];
  loaded?: boolean;
  rpcHandlers?: Map<string, PluginRpcHandler>;
  rpcListeners?: Map<string, Set<(payload: unknown) => void>>;
  workerRpcChannels?: Set<string>;
}

interface PluginHookEntry {
  /** In-process handler; absent for worker plugins. */
  handler?: (payload: unknown) => unknown;
  worker?: boolean;
}

export interface PluginHostEvents {
  changed: [];
  "agent-changed": [];
  themes: [];
  data: [{ pluginId: string; data: unknown }];
  toast: [{ message: string; tone: string }];
  overlay: [{ id?: string; section?: string; close?: boolean }];
  "ui-event": [{ name: string; payload?: unknown }];
  "plugin-settings": [{ pluginId: string; settings: Record<string, unknown> }];
}

/** Middleware resolved for one tool call; handlers already guard errors/timeouts. */
export interface PluginToolMiddlewareContribution {
  pluginId: string;
  id: string;
  order: number;
  tools?: string[];
  before?: (call: PluginToolCall) => PluginToolBeforeResult | void | Promise<PluginToolBeforeResult | void>;
  after?: (outcome: PluginToolOutcome) => PluginToolAfterResult | void | Promise<PluginToolAfterResult | void>;
}

/** One hook resolved for the live Pi session; errors and timeouts already swallowed. */
export interface PluginHookContribution {
  pluginId: string;
  name: PluginHookName;
  run: (payload: unknown) => Promise<unknown>;
}

const TOOL_MIDDLEWARE_TIMEOUT_MS = 5000;
const HOOK_TIMEOUT_MS = 2000;

export class PluginHost extends EventEmitter {
  private readonly plugins = new Map<string, ActivePlugin>();
  private readonly builtinDir: string;
  /** 开发模式下额外扫的源码目录；生产环境是空数组。 */
  private readonly devDirs: string[];
  private readonly userDir: string;
  private readonly statePath: string;
  private cwd: string;
  private readonly services: HostServices;
  private readonly createWorker?: PluginWorkerFactory;
  private readonly deactivateTimeoutMs: number;
  private readonly appVersion?: string;
  private locale: Locale;
  private readonly activating = new Set<string>();
  private readonly exports = new Map<string, unknown>();
  private readonly logs = new Map<string, PluginLogEntry[]>();
  readonly themes: ThemeRegistry;
  private state: PersistedState = { disabled: [], data: {} };

  /**
   * Whether `state` reflects what is on disk.
   *
   * False after a file that would not parse: saving over it would destroy the
   * copy the person might still rescue by hand, and rotating it to `.bak` would
   * replace the last good generation with a broken one.
   */
  private stateHealthy = true;

  /** Saves in flight, so `destroy()` can wait for them. */
  private saveChain: Promise<void> = Promise.resolve();
  private initialized = false;

  constructor(options: PluginHostOptions) {
    super();
    this.builtinDir = resolve(options.builtinDir);
    this.devDirs = (options.devDirs ?? []).map((dir) => resolve(dir));
    this.userDir = resolve(options.userDir);
    this.statePath = resolve(options.statePath);
    this.cwd = resolve(options.cwd);
    this.services = options.services;
    this.createWorker = options.createWorker;
    this.deactivateTimeoutMs = options.deactivateTimeoutMs ?? 2000;
    this.appVersion = options.appVersion;
    this.locale = options.locale ?? "en";
    this.themes = new ThemeRegistry({
      nativeThemes: options.nativeThemes,
      onChange: () => this.emit("themes"),
    });
  }

  /** Keep newly activated plugins pointed at the active workspace. */
  setCwd(cwd: string): void {
    this.cwd = resolve(cwd);
    if (!this.initialized) return;
    const pending = [...this.plugins.values()].filter(
      (plugin) =>
        plugin.enabled &&
        plugin.status === "inactive" &&
        this.matchesWorkspace(plugin.manifest, this.cwd),
    );
    if (pending.length === 0) return;
    void Promise.all(pending.map((plugin) => this.activateEntry(plugin)))
      .then(() => {
        this.emit("changed");
        this.emit("agent-changed");
      })
      .catch((error: unknown) => {
        console.warn("[plugin-host] lazy workspace activation failed", error);
      });
  }

  /**
   * Re-resolves `%key%` placeholders in every manifest. Command titles, menu
   * labels and the Customize list all read from `manifest`, so one pass is
   * enough; ids and paths are untouched.
   */
  setLocale(locale: Locale): void {
    if (locale === this.locale) return;
    this.locale = locale;
    if (!this.initialized) return;
    for (const plugin of this.plugins.values()) {
      if (!plugin.rawManifest) continue;
      plugin.manifest = localizeManifest(plugin.rawManifest, plugin.nls, locale);
      void Promise.resolve(plugin.worker?.setLocale?.(locale, plugin.manifest)).catch(
        (error: unknown) => {
          console.warn(`[plugin:${plugin.manifest.id}] locale update failed`, error);
        },
      );
    }
    this.emit("changed");
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await mkdir(this.userDir, { recursive: true });
    await this.loadState();
    const builtins = await this.discover(this.builtinDir, "builtin");
    const installed = await this.discover(this.userDir, "installed");
    /*
     * 开发模式下的源码目录。
     *
     * 放在已安装之后、但覆盖它的位置 —— 同一个 id 两边都有时，源码胜出。
     * 理由很直接：源码是刚改过的，而 `userDir` 里那份是上次解压 zip 留下的
     * 副本，它的时间戳取决于「你最后一次装插件」而不是「你最后一次改代码」。
     *
     * 这跟 builtin 的做法一致：dev 下 builtin 也是直接读 `plugins/builtin`，
     * 不打拷。
     */
    const dev = [];
    for (const dir of this.devDirs) {
      dev.push(...(await this.discover(dir, "installed")));
    }
    const entries = [...builtins, ...installed, ...dev];
    // 后写的覆盖先写的：dev → installed → builtin 的顺序里 dev 最后，赢。
    for (const entry of entries) this.plugins.set(entry.manifest.id, entry);
    for (const entry of entries) {
      if (this.plugins.get(entry.manifest.id) !== entry) continue;
      if (entry.status === "inactive") {
        try {
          entry.themes = await this.loadPluginThemes(entry);
          this.themes.setPluginThemes(entry.manifest.id, entry.themes);
        } catch (error) {
          console.warn(`[plugin:${entry.manifest.id}] cannot load themes`, error);
        }
        continue;
      }
      await this.activateEntry(entry);
    }
    const stored = this.state.activeTheme
      ? this.themes.get(this.state.activeTheme)
      : undefined;
    const fallback = defaultTheme(this.themes.list());
    this.themes.setActive(stored?.id ?? fallback.id);
    this.emit("changed");
  }

  /** Resolved configuration: schema defaults, then global values, then workspace overrides. */
  getPluginSettings(id: string): Record<string, string | number | boolean> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Unknown plugin: ${id}`);
    const schema = plugin.manifest.contributes.configuration?.properties ?? {};
    const stored = this.state.settings?.[id];
    const result: Record<string, string | number | boolean> = {};
    for (const [key, property] of Object.entries(schema)) {
      const overrides =
        property.scope === "workspace" ? stored?.workspace?.[this.cwd] : stored?.global;
      const value = overrides && key in overrides ? overrides[key] : property.default;
      const coerced = coerceSetting(property, value);
      if (coerced !== undefined) result[key] = coerced;
    }
    return result;
  }

  async setPluginSettings(
    id: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Unknown plugin: ${id}`);
    const schema = plugin.manifest.contributes.configuration?.properties;
    if (!schema) throw new Error(`Plugin ${id} does not declare configuration`);
    this.state.settings ??= {};
    const bucket = (this.state.settings[id] ??= {});
    for (const [key, raw] of Object.entries(patch)) {
      const property = schema[key];
      if (!property) throw new Error(`Unknown setting ${id}.${key}`);
      const value = coerceSetting(property, raw);
      if (value === undefined) throw new Error(`Invalid value for ${id}.${key}`);
      if (property.scope === "workspace") {
        bucket.workspace ??= {};
        bucket.workspace[this.cwd] = { ...bucket.workspace[this.cwd], [key]: value };
      } else {
        bucket.global = { ...bucket.global, [key]: value };
      }
    }
    await this.saveState();
    this.emit("plugin-settings", { pluginId: id, settings: this.getPluginSettings(id) });
  }

  /** Calls a plugin-owned RPC channel, activating the target when needed. */
  async invokeRpc(
    pluginId: string,
    channel: string,
    payload?: unknown,
    caller?: string,
  ): Promise<unknown> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || !plugin.enabled) throw new Error(`Unknown plugin: ${pluginId}`);
    if (plugin.status === "inactive") await this.activateEntry(plugin);
    if (plugin.status !== "active") {
      throw new Error(
        `Plugin ${pluginId} is ${plugin.status}${plugin.error ? `: ${plugin.error}` : ""}`,
      );
    }
    if (plugin.worker) return plugin.worker.invokeRpc(channel, payload, caller);
    const handler = plugin.rpcHandlers?.get(channel);
    if (!handler) throw new Error(`Plugin ${pluginId} has no RPC handler for ${channel}`);
    return await handler(payload, { caller });
  }

  /** Pushes an event to the owning plugin's main listeners and UI. */
  emitRpc(pluginId: string, event: string, payload?: unknown): void {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || plugin.status !== "active") return;
    for (const listener of plugin.rpcListeners?.get(event) ?? []) {
      try {
        listener(payload);
      } catch (error) {
        console.warn(`[plugin:${pluginId}] rpc listener failed`, error);
      }
    }
    void plugin.worker?.emitRpc(event, payload).catch((error: unknown) => {
      console.warn(`[plugin:${pluginId}] rpc event delivery failed`, error);
    });
    this.emit("ui-event", {
      name: "plugin-rpc",
      payload: { pluginId, event, payload },
    });
  }

  provideExport(pluginId: string, id: string, value: unknown): void {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || plugin.status !== "active") {
      throw new Error(`Plugin ${pluginId} is not active`);
    }
    this.exports.set(exportKey(pluginId, id), value);
  }

  consumeExport(pluginId: string, id: string): unknown {
    const key = exportKey(pluginId, id);
    if (!this.exports.has(key)) {
      throw new Error(`Plugin ${pluginId} does not provide export ${id}`);
    }
    return this.exports.get(key);
  }

  exportIds(pluginId: string): string[] {
    const prefix = `${pluginId}\0`;
    return [...this.exports.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .toSorted();
  }

  appendLog(
    pluginId: string,
    level: PluginLogLevel,
    message: string,
    detail?: unknown,
    channel?: string,
  ): void {
    const entries = this.logs.get(pluginId) ?? [];
    const text = String(message ?? "");
    const line: PluginLogEntry = {
      at: new Date().toISOString(),
      level,
      message: channel ? `[${channel}] ${text}` : text,
    };
    if (detail !== undefined) {
      try {
        line.detail =
          typeof detail === "string" ? detail : JSON.stringify(detail, null, 2);
      } catch {
        line.detail = String(detail);
      }
    }
    entries.push(line);
    if (entries.length > 500) entries.splice(0, entries.length - 500);
    this.logs.set(pluginId, entries);
  }

  logsFor(pluginId: string): PluginLogEntry[] {
    return [...(this.logs.get(pluginId) ?? [])];
  }

  clearLogs(pluginId: string, channel?: string): void {
    if (!channel) {
      this.logs.delete(pluginId);
      return;
    }
    const prefix = `[${channel}] `;
    const entries = (this.logs.get(pluginId) ?? []).filter(
      (entry) => !entry.message.startsWith(prefix),
    );
    if (entries.length === 0) this.logs.delete(pluginId);
    else this.logs.set(pluginId, entries);
  }

  /** Re-reads the plugin from disk by cycling enable/disable. */
  /**
   * Brings a plugin's panel to the front.
   *
   * Set by the desktop shell, which owns panel state; the host itself has no idea
   * which tab is showing. Used by `plugin_reload` so a reloaded panel is visible
   * without the user hunting for the tab.
   */
  focusPanel: ((pluginId: string) => string | undefined) | undefined;

  async reload(id: string): Promise<PluginSnapshot> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Unknown plugin: ${id}`);
    const wasEnabled = plugin.enabled;
    // Bump before the cycle so the new snapshot — and the module URL the
    // renderer derives from it — differs from the previous one. Without this a
    // dev-mode reload re-imports a cached ES module and nothing changes.
    const revision = (plugin.revision ?? 0) + 1;
    if (plugin.status === "active" || plugin.status === "error") {
      await this.setEnabled(id, false);
    }
    if (wasEnabled) await this.setEnabled(id, true);
    const next = this.plugins.get(id);
    if (!next) throw new Error(`Plugin ${id} disappeared while reloading`);
    next.revision = revision;
    this.emit("changed");
    return this.snapshot(next);
  }

  list(): PluginSnapshot[] {
    return [...this.plugins.values()]
      .map((plugin) => this.snapshot(plugin))
      .sort((a, b) => {
        if (a.source !== b.source) return a.source === "builtin" ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }

  /** True when a plugin is installed, enabled and activated successfully. */
  isActive(id: string): boolean {
    const plugin = this.plugins.get(id);
    return plugin?.status === "active" && plugin.enabled === true;
  }

  commands(): CommandSnapshot[] {
    const result: CommandSnapshot[] = [];
    for (const plugin of this.plugins.values()) {
      if (!plugin.enabled || plugin.status === "error") continue;
      for (const command of plugin.manifest.contributes.commands) {
        result.push({
          id: command.id,
          title: command.title,
          description: command.description,
          keybinding: command.keybinding,
          palette: command.palette,
          pluginId: plugin.manifest.id,
        });
      }
    }
    return result.sort((a, b) => a.title.localeCompare(b.title));
  }

  async invokeCommand(id: string, args?: string): Promise<CommandResult> {
    for (const plugin of this.plugins.values()) {
      if (!plugin.enabled) continue;
      const declared = plugin.manifest.contributes.commands.find((command) => command.id === id);
      if (!declared) continue;
      if (plugin.status === "inactive") await this.activateEntry(plugin);
      if (plugin.status !== "active") {
        throw new Error(
          `Plugin ${plugin.manifest.id} is ${plugin.status}: ${plugin.error ?? "not activated"}`,
        );
      }
      let result: CommandResult;
      if (plugin.worker) {
        result = await plugin.worker.invokeCommand(id, args);
      } else {
        const handler = plugin.commandHandlers.get(id);
        if (!handler) throw new Error(`Command ${id} has no handler`);
        result = await handler({ args });
      }
      if (result && typeof result === "object") {
        if (result.toast) this.services.notify(result.toast, "success");
        if (result.overlay) {
          // No showOverlay() call here: the emitter decides whether this opens or
          // dismisses, and calling both meant every repeat request opened and then
          // immediately closed — the button looked dead.
          //
          // `repeatable` tells the workbench this request may dismiss the overlay
          // it targets. Results that also carry a toast are actions ("run this
          // automation"), not navigation: closing their panel would delete the
          // user's context mid-task, so they always open.
          this.emit("overlay", {
            id: result.overlay,
            section: result.section,
            repeatable: !result.toast,
          });
        }
        if (result.closeOverlay) {
          this.services.closeOverlay();
          this.emit("overlay", { close: true });
        }
      }
      return result;
    }
    throw new Error(`Unknown command: ${id}`);
  }

  getAgentContributions(): {
    tools: Array<{ pluginId: string; tool: AgentToolDefinition }>;
    providers: Array<{ pluginId: string; provider: ProviderContribution }>;
    toolMiddleware: PluginToolMiddlewareContribution[];
    hooks: PluginHookContribution[];
    skillPaths: string[];
    /** Manifest-declared MCP servers of every enabled plugin, in load order. */
    mcpServers: PluginMcpServerContribution[];
  } {
    const tools: Array<{ pluginId: string; tool: AgentToolDefinition }> = [];
    const providers: Array<{ pluginId: string; provider: ProviderContribution }> = [];
    const toolMiddleware: PluginToolMiddlewareContribution[] = [];
    const hooks: PluginHookContribution[] = [];
    const skillPaths: string[] = [];
    const mcpServers: PluginMcpServerContribution[] = [];

    const guard = async <T>(
      pluginId: string,
      label: string,
      timeoutMs: number,
      run: () => Promise<T> | T,
    ): Promise<T | undefined> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
      });
      try {
        return await Promise.race([Promise.resolve(run()), timeout]);
      } catch (error) {
        this.reportError(
          pluginId,
          `${label} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        return undefined;
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    for (const plugin of this.plugins.values()) {
      if (!plugin.enabled || plugin.status === "error") continue;
      // MCP servers are declarative, so they follow the manifest rather than
      // activation: a plugin that only contributes a server does not have to
      // register anything at runtime.
      for (const server of plugin.manifest.contributes.mcpServers) {
        mcpServers.push({ ...server, pluginId: plugin.manifest.id });
      }
      if (plugin.status === "active") {
        for (const tool of plugin.tools) tools.push({ pluginId: plugin.manifest.id, tool });
        for (const provider of plugin.providers) {
          providers.push({ pluginId: plugin.manifest.id, provider });
        }
        for (const middleware of plugin.toolMiddleware) {
          const pluginId = plugin.manifest.id;
          const { id, order, tools: names } = middleware;
          const before =
            middleware.before || middleware.worker
              ? async (call: PluginToolCall): Promise<PluginToolBeforeResult | undefined> =>
                  (await guard<PluginToolBeforeResult | undefined>(
                    pluginId,
                    `tool middleware "${id}"`,
                    TOOL_MIDDLEWARE_TIMEOUT_MS,
                    async () => {
                    if (middleware.worker) {
                      return (await plugin.worker?.invokeToolMiddleware?.(
                        "before",
                        id,
                        call,
                        TOOL_MIDDLEWARE_TIMEOUT_MS,
                      )) as PluginToolBeforeResult | undefined;
                    }
                    return (await middleware.before?.(call)) ?? undefined;
                    },
                  )) ?? undefined
              : undefined;
          const after =
            middleware.after || middleware.worker
              ? async (outcome: PluginToolOutcome): Promise<PluginToolAfterResult | undefined> =>
                  (await guard<PluginToolAfterResult | undefined>(
                    pluginId,
                    `tool middleware "${id}"`,
                    TOOL_MIDDLEWARE_TIMEOUT_MS,
                    async () => {
                    if (middleware.worker) {
                      return (await plugin.worker?.invokeToolMiddleware?.(
                        "after",
                        id,
                        outcome,
                        TOOL_MIDDLEWARE_TIMEOUT_MS,
                      )) as PluginToolAfterResult | undefined;
                    }
                    return (await middleware.after?.(outcome)) ?? undefined;
                    },
                  )) ?? undefined
              : undefined;
          toolMiddleware.push({
            pluginId,
            id,
            order,
            tools: names,
            before,
            after,
          });
        }
        for (const [name, hook] of plugin.hooks) {
          const pluginId = plugin.manifest.id;
          hooks.push({
            pluginId,
            name,
            run: async (payload: unknown) =>
              await guard<unknown>(pluginId, `agent hook "${name}"`, HOOK_TIMEOUT_MS, async () => {
                if (hook.worker) {
                  return await plugin.worker?.invokeHook?.(name, payload, HOOK_TIMEOUT_MS);
                }
                return await hook.handler?.(payload);
              }),
          });
        }
      }
      for (const relative of plugin.manifest.contributes.skills) {
        const path = this.pluginPath(plugin, relative);
        if (existsSync(path)) skillPaths.push(path);
      }
    }
    toolMiddleware.sort((left, right) => left.order - right.order);
    return { tools, providers, toolMiddleware, hooks, skillPaths, mcpServers };
  }

  getData(pluginId: string): unknown {
    return this.state.data[pluginId];
  }

  async setData(pluginId: string, data: unknown): Promise<void> {
    this.state.data[pluginId] = data;
    const plugin = this.plugins.get(pluginId);
    if (plugin) plugin.data = data;
    await this.saveState();
    this.emit("data", { pluginId, data });
  }

  /**
   * Installs from a `.zip` that contains `plugin.json` at its root.
   *
   * This is the shape a plugin travels in — one file you can download, send, or drop
   * into a chat. The unpacked result is handed to `installFromPath`, so the archive
   * path and the directory path share every rule downstream (duplicate ids, status,
   * activation). The only thing new here is the unpacking.
   *
   * Two shapes show up in practice and both are accepted, because both are what a
   * person actually produces: a zip of the plugin folder's *contents* (`plugin.json`
   * at the top), and a zip of the *folder* (`plugin.json` inside one directory). The
   * macOS Finder makes the second one by default when you right-click a folder.
   */
  async installFromArchive(archivePath: string): Promise<PluginSnapshot> {
    const archive = resolve(archivePath);
    if (!existsSync(archive)) throw new Error(`Archive not found: ${archive}`);
    if (!archive.toLowerCase().endsWith(".zip")) {
      throw new Error(`Only .zip archives are supported (got ${basename(archive)})`);
    }

    const staging = await mkdtemp(join(tmpdir(), "wander-plugin-"));
    try {
      await unpackZip(archive, staging);

      // A zip of a folder has one directory at the top and nothing else. Descend into
      // it rather than requiring the author to re-zip from inside.
      let root = staging;
      if (!existsSync(join(root, "plugin.json"))) {
        const entries = (await readdir(root, { withFileTypes: true })).filter(
          (entry) => entry.isDirectory() && !entry.name.startsWith("__MACOSX"),
        );
        if (entries.length === 1) root = join(root, entries[0].name);
      }

      if (!existsSync(join(root, "plugin.json"))) {
        throw new Error(
          "Archive has no plugin.json at its root (or inside a single top-level folder)",
        );
      }
      // `root` is a directory we just created, so this cannot loop back into
      // `installFromArchive` — only a `.zip` suffix takes that branch.
      return await this.installFromPath(root);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  async installFromPath(sourcePath: string): Promise<PluginSnapshot> {
    const source = resolve(sourcePath);
    // One entry point for both shapes. A caller that has a path should not have to
    // know whether it points at a folder or an archive — and the plugin tools, the
    // IPC layer and the UI all hand over whatever the user picked.
    if (source.toLowerCase().endsWith(".zip")) return this.installFromArchive(source);
    const { manifest, rawManifest, nls } = await this.readManifest(source);
    if (this.plugins.has(manifest.id)) throw new Error(`Plugin already exists: ${manifest.id}`);
    const target = join(this.userDir, manifest.id);
    if (existsSync(target)) throw new Error(`Plugin directory already exists: ${target}`);
    await mkdir(this.userDir, { recursive: true });
    await cp(source, target, { recursive: true });
    this.state.disabled = this.state.disabled.filter((id) => id !== manifest.id);
    await this.saveState();
    const entry: ActivePlugin = {
      manifest,
      rawManifest,
      nls,
      dir: target,
      source: "installed",
      enabled: true,
      status: this.startupStatus(manifest),
      commandHandlers: new Map(),
      tools: [],
      toolMiddleware: [],
      hooks: new Map(),
      providers: [],
      themes: [],
    };
    if (entry.status === "inactive") this.plugins.set(manifest.id, entry);
    const plugin = entry.status === "inactive" ? entry : await this.activateEntry(entry);
    this.emit("changed");
    this.emit("agent-changed");
    return this.snapshot(plugin);
  }

  /**
   * Installs by symlink instead of copying, for iterating on a plugin in place.
   *
   * `installFromPath` copies, which is right for something you are handing to
   * someone else: the installed plugin keeps working after the source folder is
   * deleted. It is wrong for development, where every edit would need a
   * reinstall. A symlink means `reload` picks up the new source directly.
   *
   * The link lives in the plugin directory, so everything downstream — resolving
   * entries, reading assets, the asarUnpack path rules — behaves the same as a
   * copied install. Walking `plugins/<id>/` still works because a symlink to a
   * directory reads as a directory.
   */
  async linkFromPath(sourcePath: string): Promise<PluginSnapshot> {
    const source = resolve(sourcePath);
    const { manifest, rawManifest, nls } = await this.readManifest(source);
    const existing = this.plugins.get(manifest.id);
    if (existing) {
      // Re-linking an already-linked plugin is how you recover from a moved
      // folder; re-linking a copied one would silently change its meaning.
      if (!existing.linked) throw new Error(`Plugin already exists: ${manifest.id}`);
      await this.deactivateEntry(existing);
      this.plugins.delete(manifest.id);
      await rm(existing.dir, { recursive: true, force: true });
    }
    const target = join(this.userDir, manifest.id);
    if (existsSync(target)) await rm(target, { recursive: true, force: true });
    await mkdir(this.userDir, { recursive: true });
    await symlink(source, target, "dir");
    this.state.disabled = this.state.disabled.filter((id) => id !== manifest.id);
    await this.saveState();
    const entry: ActivePlugin = {
      manifest,
      rawManifest,
      nls,
      dir: target,
      source: "installed",
      linked: true,
      enabled: true,
      status: this.startupStatus(manifest),
      commandHandlers: new Map(),
      tools: [],
      toolMiddleware: [],
      hooks: new Map(),
      providers: [],
      themes: [],
    };
    if (entry.status === "inactive") this.plugins.set(manifest.id, entry);
    const plugin = entry.status === "inactive" ? entry : await this.activateEntry(entry);
    this.emit("changed");
    this.emit("agent-changed");
    return this.snapshot(plugin);
  }

  async uninstall(id: string): Promise<void> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Unknown plugin: ${id}`);
    if (plugin.source !== "installed") throw new Error("Builtin plugins can be disabled, not uninstalled");
    await this.deactivateEntry(plugin);
    this.plugins.delete(id);
    delete this.state.data[id];
    await rm(plugin.dir, { recursive: true, force: true });
    await this.saveState();
    this.emit("changed");
    this.emit("agent-changed");
  }

  async setEnabled(id: string, enabled: boolean): Promise<void> {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new Error(`Unknown plugin: ${id}`);
    const unchanged = enabled === plugin.enabled;
    if (unchanged && !(enabled && plugin.status === "inactive")) return;
    plugin.enabled = enabled;
    this.state.disabled = enabled
      ? this.state.disabled.filter((item) => item !== id)
      : [...new Set([...this.state.disabled, id])];
    await this.saveState();
    if (enabled) {
      await this.activateEntry(plugin);
    } else {
      await this.deactivateEntry(plugin);
    }
    this.emit("changed");
    this.emit("agent-changed");
  }

  /**
   * Records a failure reported by a plugin's UI half.
   *
   * `kind` decides whether it counts toward auto-disable, and the distinction is
   * the whole point:
   *
   *   "runtime"  the plugin is running and throwing — a poll loop, an event
   *              handler, a timer. It can fire forever, so three inside a minute
   *              means the plugin is broken and should come out.
   *   "mount"    the UI entry failed to import or mount. That happens once per
   *              mount attempt, and reload *is* a mount attempt — so an author
   *              iterating on a broken file hits the threshold immediately and
   *              the plugin gets disabled mid-fix, taking its panel tab with it.
   *              A failed mount is already visible as the fallback box, and the
   *              next reload retries it; it never spins, so it does not need the
   *              circuit breaker.
   *
   * Both are logged and both set `plugin.error`, so either way the failure is
   * readable. Only `runtime` counts toward disabling.
   */
  reportError(id: string, message: string, kind: "runtime" | "mount" = "runtime"): boolean {
    const plugin = this.plugins.get(id);
    if (!plugin) return false;
    console.warn(`[plugin:${id}] ${kind} error: ${message}`);
    // Record it where someone can actually look. This used to only console.warn
    // and set a field that the UI shows after three failures — so a UI entry that
    // failed to import left `plugins:logs` empty, plugin status `active`, and
    // `plugin_reload` reporting success. The only trace was a tooltip on the
    // fallback box, which you had to hover to find.
    this.appendLog(id, "error", message, undefined, "ui");
    // A failed mount is recorded but never counted: reloading a half-fixed file
    // must not disable the plugin the author is working on.
    if (kind === "mount") {
      plugin.error = message;
      plugin.errorStack = undefined;
      return false;
    }
    if (plugin.source !== "installed") return false;
    const now = Date.now();
    plugin.errorTimes = (plugin.errorTimes ?? []).filter((time) => now - time < 60_000);

    // The same message three times is one broken handler hit three times — the
    // same fault, not three separate ones.
    if (plugin.error === message) return false;
    plugin.errorTimes.push(now);
    plugin.error = message;
    plugin.errorStack = undefined;
    if (plugin.errorTimes.length < 3) return false;
    plugin.errorTimes = [];
    void this.setEnabled(id, false)
      .then(() => {
        this.services.notify(
          `${plugin.manifest.name} was disabled after repeated errors`,
          "error",
        );
      })
      .catch((error: unknown) => {
        console.warn(`[plugin:${id}] auto-disable failed`, error);
      });
    return true;
  }

  async applyTheme(id: string): Promise<WorkbenchTheme> {
    const theme = this.themes.setActive(id);
    this.state.activeTheme = theme.id;
    await this.saveState();
    this.emit("themes");
    return theme;
  }

  async destroy(): Promise<void> {
    for (const plugin of this.plugins.values()) {
      await this.deactivateEntry(plugin);
    }
    // Deactivation saves state; a caller that removes the data directory right
    // after this returns must not race a write that is still queued.
    await this.saveChain;
  }

  private async discover(
    root: string,
    source: "builtin" | "installed",
  ): Promise<ActivePlugin[]> {
    if (!existsSync(root)) return [];
    const entries = await readdir(root, { withFileTypes: true });
    const result: ActivePlugin[] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const dir = join(root, entry.name);
      if (!existsSync(join(dir, "plugin.json"))) continue;
      try {
        const { manifest, rawManifest, nls } = await this.readManifest(dir);
        const enabled = !this.state.disabled.includes(manifest.id);
        result.push({
          manifest,
          rawManifest,
          nls,
          dir,
          source,
          enabled,
          status: enabled ? this.startupStatus(manifest) : "disabled",
          commandHandlers: new Map(),
          tools: [],
          toolMiddleware: [],
          hooks: new Map(),
          providers: [],
          themes: [],
        });
      } catch (error) {
        const dirName = basename(dir);
        this.plugins.set(`invalid:${dirName}`, {
          manifest: {
            id: `invalid:${dirName}`,
            name: dirName,
            version: "0.0.0",
            apiVersion: "1.0",
            description: "",
            main: "main.mjs",
            capabilities: [],
            activationEvents: ["onStartup"],
            extensionDependencies: [],
            contributes: {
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
            },
          },
          dir,
          source,
          enabled: false,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
          errorStack: error instanceof Error ? error.stack : undefined,
          commandHandlers: new Map(),
          tools: [],
          toolMiddleware: [],
          hooks: new Map(),
          providers: [],
          themes: [],
        });
      }
    }
    return result;
  }

  private startupStatus(manifest: PluginManifest): "active" | "inactive" {
    const events = manifest.activationEvents;
    if (events.length === 0 || events.includes("onStartup")) return "active";
    return this.matchesWorkspace(manifest, this.cwd) ? "active" : "inactive";
  }

  private matchesWorkspace(manifest: PluginManifest, cwd: string): boolean {
    return manifest.activationEvents.some((event) => {
      if (!event.startsWith("workspaceContains:")) return false;
      const needle = event.slice("workspaceContains:".length);
      return existsSync(resolve(cwd, needle));
    });
  }

  private validateEngine(manifest: PluginManifest): void {
    const range = manifest.engines?.workbench;
    if (!range || !this.appVersion) return;
    if (!satisfiesVersion(range, this.appVersion)) {
      throw new Error(`Requires workbench ${range}, running ${this.appVersion}`);
    }
  }

  private async activateDependencies(manifest: PluginManifest): Promise<void> {
    for (const dependency of manifest.extensionDependencies) {
      const target = this.plugins.get(dependency);
      if (!target) throw new Error(`Missing extension dependency: ${dependency}`);
      if (!target.enabled) {
        throw new Error(`Extension dependency is disabled: ${dependency}`);
      }
      if (target.status === "inactive") await this.activateEntry(target);
      if (target.status !== "active" || !target.loaded) {
        throw new Error(
          `Extension dependency failed: ${dependency}${target.error ? ` (${target.error})` : ""}`,
        );
      }
    }
  }

  private async readManifest(dir: string): Promise<{
    manifest: PluginManifest;
    rawManifest: PluginManifest;
    nls?: PluginNls;
  }> {
    const manifestPath = join(dir, "plugin.json");
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(manifestPath, "utf8"));
    } catch (error) {
      throw new Error(
        `Cannot read ${manifestPath}: ${error instanceof Error ? error.message : error}`,
        { cause: error },
      );
    }
    const result = validateManifest(raw);
    if (!result.ok || !result.manifest) {
      throw new Error(`Invalid plugin manifest: ${result.errors.join("; ")}`);
    }
    const rawManifest = result.manifest;
    const nls = await this.readNls(dir);
    return {
      rawManifest,
      nls,
      manifest: localizeManifest(rawManifest, nls, this.locale),
    };
  }

  private async readNls(dir: string): Promise<PluginNls | undefined> {
    const path = join(dir, "plugin.nls.json");
    if (!existsSync(path)) return undefined;
    try {
      return parsePluginNls(JSON.parse(await readFile(path, "utf8")));
    } catch (error) {
      console.warn(`[plugin] cannot read ${path}`, error);
      return undefined;
    }
  }

  private async activateEntry(entry: ActivePlugin): Promise<ActivePlugin> {
    if (entry.loaded && entry.status === "active") return entry;
    const existing = this.plugins.get(entry.manifest.id);
    if (existing && existing !== entry) {
      throw new Error(`Duplicate plugin id: ${entry.manifest.id}`);
    }
    const id = entry.manifest.id;
    if (this.activating.has(id)) {
      this.failEntry(entry, new Error(`Circular extension dependency: ${id}`));
      return entry;
    }
    this.activating.add(id);
    try {
      this.validateEngine(entry.manifest);
      await this.activateDependencies(entry.manifest);
    } catch (error) {
      this.activating.delete(id);
      this.failEntry(entry, error);
      this.plugins.set(id, entry);
      return entry;
    }
    this.plugins.set(entry.manifest.id, entry);
    entry.status = entry.enabled ? "active" : "disabled";
    entry.error = undefined;
    entry.errorStack = undefined;
    entry.commandHandlers.clear();
    entry.tools = [];
    entry.toolMiddleware = [];
    entry.hooks.clear();
    entry.providers = [];
    entry.themes = [];
    entry.stopping = false;
    this.themes.removePluginThemes(entry.manifest.id);

    if (!entry.enabled) {
      this.activating.delete(id);
      return entry;
    }

    try {
      entry.themes = await this.loadPluginThemes(entry);
      this.themes.setPluginThemes(entry.manifest.id, entry.themes);
      // A plugin that ships a dsh host half must run in this process: its
      // apply() opens an HTTP listener and holds route handlers, none of which
      // survive crossing into a worker. Sending it to one silently dropped its
      // activate — the plugin reported active and served nothing.
      const needsHost = await this.hasDshHostHalf(entry);
      if (entry.source === "installed" && this.createWorker && !needsHost) {
        await this.activateWorker(entry);
      } else {
        await this.activateMain(entry);
      }
      this.validateRegistrations(entry);
      entry.loaded = true;
    } catch (error) {
      this.failEntry(entry, error);
      entry.tools = [];
      entry.toolMiddleware = [];
      entry.hooks.clear();
      entry.providers = [];
      entry.themes = [];
      entry.commandHandlers.clear();
      const worker: PluginWorker | undefined = entry.worker;
      entry.worker = undefined;
      await worker?.stop().catch(() => {});
      this.themes.removePluginThemes(entry.manifest.id);
      entry.loaded = false;
    } finally {
      this.activating.delete(id);
    }
    return entry;
  }

  private failEntry(entry: ActivePlugin, error: unknown): void {
    entry.status = "error";
    entry.error =
      error instanceof Error ? error.message : String(error ?? "Plugin failed to load");
    entry.errorStack = error instanceof Error ? error.stack : undefined;
  }

  private async deactivateEntry(entry: ActivePlugin): Promise<void> {
    entry.stopping = true;
    const worker = entry.worker;
    entry.worker = undefined;
    try {
      if (worker) {
        await withTimeout(
          worker.deactivate(),
          this.deactivateTimeoutMs,
          `plugin ${entry.manifest.id} deactivate`,
        );
      } else {
        await withTimeout(
          Promise.resolve().then(async () => {
            await entry.module?.deactivate?.();
            await entry.disposer?.();
          }),
          this.deactivateTimeoutMs,
          `plugin ${entry.manifest.id} deactivate`,
        );
      }
    } catch (error) {
      entry.error = error instanceof Error ? error.message : String(error);
      entry.errorStack = error instanceof Error ? error.stack : undefined;
    } finally {
      await worker?.stop().catch((error: unknown) => {
        console.warn(`[plugin:${entry.manifest.id}] worker stop failed`, error);
      });
    }
    entry.module = undefined;
    entry.disposer = undefined;
    entry.commandHandlers.clear();
    entry.rpcHandlers?.clear();
    entry.rpcListeners?.clear();
    entry.workerRpcChannels?.clear();
    entry.tools = [];
    entry.toolMiddleware = [];
    entry.hooks.clear();
    entry.providers = [];
    entry.themes = [];
    entry.status = "disabled";
    entry.loaded = false;
    this.clearExports(entry.manifest.id);
    this.themes.removePluginThemes(entry.manifest.id);
  }

  /** Whether a plugin ships a dsh host bundle that needs this process. */
  private async hasDshHostHalf(entry: ActivePlugin): Promise<boolean> {
    const mainPath = this.pluginPath(entry, entry.manifest.main);
    if (!existsSync(mainPath)) return false;
    try {
      const source = await readFile(mainPath, "utf8");
      return source.includes("dshHostContext");
    } catch {
      return false;
    }
  }

  private async activateMain(entry: ActivePlugin): Promise<void> {
    const currentLocale = () => this.locale;
    const scopedTranslator = (messages: PluginMessages) =>
      createScopedTranslator(this.locale, messages);
    const mainPath = this.pluginPath(entry, entry.manifest.main);
    if (!existsSync(mainPath)) return;
    const url = `${pathToFileURL(mainPath).href}?v=${Date.now()}`;
    const module = (await import(url)) as PluginModule;
    entry.module = module;
    entry.rpcHandlers ??= new Map();
    entry.rpcListeners ??= new Map();
    if (!module.activate) return;
    const id = entry.manifest.id;
    const ctx: PluginMainContext = {
      plugin: entry.manifest,
      dir: entry.dir,
      cwd: this.cwd,
      dshHost: this.services.dshHost,
      // Built per plugin so its effects and routes can be torn down without
      // touching another plugin's. Absent when the workbench has no dsh host.
      dshHostContext: this.services.dshHost?.createContext?.(),
      i18n: {
        get locale() {
          return currentLocale();
        },
        scope: scopedTranslator,
      },
      data: this.state.data[id],
      setData: (next) => {
        void this.setData(id, next);
      },
      store: {
        get: async () => this.getData(id),
        set: async (next) => this.setData(id, next),
      },
      paths: {
        // `statePath` is `<dataDir>/plugin-state.json`; the directory is its home.
        dataDir: dirname(this.statePath),
      },
      log: this.createLogger(id),
      output: {
        createChannel: (name) => {
          const channel = String(name || "output");
          return {
            name: channel,
            append: (text) => this.appendLog(id, "info", String(text).replace(/\n$/, ""), undefined, channel),
            appendLine: (text) => this.appendLog(id, "info", String(text), undefined, channel),
            clear: () => this.clearLogs(id, channel),
            show: () => this.emit("overlay", { id: "plugins", repeatable: false }),
            dispose: () => {},
          };
        },
        log: (level, message, detail) => this.appendLog(id, level, message, detail),
        entries: async () => this.logsFor(id),
        clear: () => this.clearLogs(id),
      },
      watch: (patterns, listener) => this.services.watch(patterns, listener),
      notify: (notification, tone = "info") => {
        const resolved =
          typeof notification === "string"
            ? { message: notification, tone }
            : { tone, ...notification };
        this.services.notify(resolved.message, resolved.tone, resolved.actions);
        this.emit("toast", resolved);
      },
      secrets: {
        get: async (key) => this.services.secrets.read(id, key),
        set: async (key, value) => {
          await this.services.secrets.write(id, key, value);
        },
        delete: async (key) => {
          await this.services.secrets.remove(id, key);
        },
        keys: async () => this.services.secrets.keys(id),
      },
      settings: {
        get: async () => this.getPluginSettings(id),
        set: async (patch) => this.setPluginSettings(id, patch),
      },
      rpc: {
        handle: (channel, handler) => {
          validateRpcName(channel);
          entry.rpcHandlers!.set(channel, handler);
        },
        invoke: async (pluginId, channel, payload) =>
          this.invokeRpc(pluginId, channel, payload, id),
        emit: (event, payload) => this.emitRpc(id, event, payload),
        on: (event, listener) => {
          const listeners = entry.rpcListeners!;
          const set = listeners.get(event) ?? new Set();
          set.add(listener);
          listeners.set(event, set);
          return () => set.delete(listener);
        },
      },
      exports: {
        provide: (exportId, value) => this.provideExport(id, exportId, value),
        consume: (pluginId, exportId) => this.consumeExport(pluginId, exportId),
      },
      commands: {
        handle: (commandId, handler) => {
          entry.commandHandlers.set(commandId, handler);
        },
      },
      agent: {
        registerTool: (tool) => {
          if (!/^[a-z][a-z0-9_]*$/.test(tool.name)) {
            throw new Error(`Invalid tool name: ${tool.name}`);
          }
          entry.tools.push(tool);
        },
        registerProvider: (provider) => {
          entry.providers = entry.providers.filter((item) => item.id !== provider.id);
          entry.providers.push(provider);
        },
        unregisterProvider: (providerId) => {
          entry.providers = entry.providers.filter((item) => item.id !== providerId);
        },
        refreshProviders: () => {
          this.emit("agent-changed");
        },
        hooks: {
          on: (name, handler) => {
            if (!PLUGIN_HOOK_NAMES.includes(name)) {
              throw new Error(`Unknown agent hook: ${name}`);
            }
            if (typeof handler !== "function") {
              throw new Error(`Agent hook ${name} needs a function`);
            }
            entry.hooks.set(name, { handler: handler as (payload: unknown) => unknown });
            return () => {
              if (entry.hooks.get(name)?.handler === handler) entry.hooks.delete(name);
            };
          },
        },
      },
      tools: {
        intercept: (middleware) => {
          if (!/^[a-z0-9][a-z0-9._-]*$/i.test(middleware.id)) {
            throw new Error(`Invalid tool middleware id: ${middleware.id}`);
          }
          entry.toolMiddleware = entry.toolMiddleware.filter((item) => item.id !== middleware.id);
          entry.toolMiddleware.push({
            id: middleware.id,
            order: middleware.order ?? 100,
            tools: middleware.tools,
            before: middleware.before,
            after: middleware.after,
          });
          return () => {
            entry.toolMiddleware = entry.toolMiddleware.filter((item) => item.id !== middleware.id);
          };
        },
      },
      ui: {
        // The emitter owns the open/close decision; calling showOverlay here too
        // made every repeat request open and then immediately close.
        showOverlay: (overlayId, section) => {
          // Programmatic navigation always opens: a plugin moving the user between
          // panels must not accidentally close the one it names.
          this.emit("overlay", { id: overlayId, section, repeatable: false });
        },
        closeOverlay: () => {
          this.services.closeOverlay();
          this.emit("overlay", { close: true });
        },
        emit: (name, payload) => {
          this.emit("ui-event", { name, payload });
        },
        progress: (options, task) => this.runProgress(id, options, task),
        pick: async (items, options) => this.services.prompt.pick(items, options),
        input: async (options) => this.services.prompt.input(options),
        confirm: async (options) => this.services.prompt.confirm(options),
        clipboard: {
          writeText: async (text) => {
            await this.services.clipboard.writeText(text);
          },
          writeImage: async (dataUrl) => this.services.clipboard.writeImageBytes(dataUrl),
          readText: async () => this.services.clipboard.readText(),
        },
      },
      services: this.pluginServices(entry.manifest.id),
    };
    const disposer = await module.activate(ctx);
    if (typeof disposer === "function") entry.disposer = disposer;
  }

  private async activateWorker(entry: ActivePlugin): Promise<void> {
    if (!this.createWorker) {
      await this.activateMain(entry);
      return;
    }
    let worker: PluginWorker | undefined;
    /**
     * Only the worker that is *still installed* counts.
     *
     * `deactivateEntry` clears `entry.worker` but cannot clear this local, so the
     * old closure kept handing out a killed worker. Anything built against it —
     * notably a tool's `execute` — then posted into the void and never settled.
     */
    const currentWorker = () => (entry.worker === worker ? worker : undefined);
    const bridge = {
      call: (path: string[], args: unknown[]) =>
        this.handleWorkerCall(entry, path, args, currentWorker),
    };
    worker = this.createWorker({
      plugin: {
        id: entry.manifest.id,
        dir: entry.dir,
        manifest: entry.manifest,
      },
      cwd: this.cwd,
      locale: this.locale,
      data: this.state.data[entry.manifest.id],
      bridge,
      onLog: (level, message, detail) =>
        this.appendLog(entry.manifest.id, level, message, detail),
      onExit: (error) => {
        if (entry.worker === worker) this.handleWorkerExit(entry, error);
      },
    });
    entry.worker = worker;
    try {
      await worker.activate();
    } catch (error) {
      entry.worker = undefined;
      await worker.stop().catch(() => {});
      throw error;
    }
  }

  private handleWorkerExit(entry: ActivePlugin, error?: Error): void {
    if (entry.stopping) return;
    entry.worker = undefined;
    entry.commandHandlers.clear();
    entry.rpcHandlers?.clear();
    entry.rpcListeners?.clear();
    entry.workerRpcChannels?.clear();
    entry.tools = [];
    entry.toolMiddleware = [];
    entry.hooks.clear();
    entry.providers = [];
    entry.themes = [];
    entry.status = "error";
    entry.loaded = false;
    entry.error = error?.message ?? "Plugin worker exited";
    entry.errorStack = error?.stack;
    this.clearExports(entry.manifest.id);
    this.themes.removePluginThemes(entry.manifest.id);
    console.warn(`[plugin:${entry.manifest.id}] worker exited`, error ?? "");
    this.emit("changed");
    this.emit("agent-changed");
  }

  private async handleWorkerCall(
    entry: ActivePlugin,
    path: string[],
    args: unknown[],
    getWorker: () => PluginWorker | undefined,
  ): Promise<unknown> {
    const [root, ...rest] = path;
    switch (root) {
      case "store":
        if (rest[0] === "get") return this.getData(entry.manifest.id);
        if (rest[0] === "set") return this.setData(entry.manifest.id, args[0]);
        break;
      case "setData":
        return this.setData(entry.manifest.id, args[0]);
      case "notify": {
        const payload =
          typeof args[0] === "string"
            ? {
                message: String(args[0]),
                tone: (args[1] as PluginTone | undefined) ?? "info",
              }
            : {
                tone: "info" as PluginTone,
                ...((args[0] ?? {}) as {
                  message?: string;
                  tone?: PluginTone;
                  actions?: PluginNotificationAction[];
                }),
                message: String((args[0] as { message?: string } | undefined)?.message ?? ""),
              };
        this.services.notify(payload.message, payload.tone, payload.actions);
        this.emit("toast", payload);
        return undefined;
      }
      case "agent": {
        const action = rest[0];
        if (action === "registerTool") {
          const tool = args[0] as Omit<AgentToolDefinition, "execute">;
          if (!/^[a-z][a-z0-9_]*$/.test(tool.name)) {
            throw new Error(`Invalid tool name: ${tool.name}`);
          }
          // `getWorker` returns undefined once the plugin is deactivated, so a tool
          // captured before a reload fails here instead of posting into a killed
          // worker and hanging the turn.
          entry.tools.push({
            ...tool,
            execute: async (input, context) => {
              const worker = getWorker();
              if (!worker) {
                throw new Error(
                  `Plugin ${entry.manifest.id} was reloaded, so this tool is out of date. Run it again.`,
                );
              }
              return worker.invokeTool(tool.name, input, {
                cwd: context.cwd,
                signal: context.signal,
                onUpdate: context.onUpdate,
              });
            },
          });
          return undefined;
        }
        if (action === "registerProvider") {
          const provider = args[0] as ProviderContribution;
          entry.providers = entry.providers.filter((item) => item.id !== provider.id);
          entry.providers.push(provider);
          return undefined;
        }
        if (action === "unregisterProvider") {
          const providerId = String(args[0] ?? "");
          entry.providers = entry.providers.filter((item) => item.id !== providerId);
          return undefined;
        }
        if (action === "refreshProviders") {
          this.emit("agent-changed");
          return undefined;
        }
        if (action === "hookRegister") {
          const name = String(args[0] ?? "") as PluginHookName;
          if (!PLUGIN_HOOK_NAMES.includes(name)) {
            throw new Error(`Unknown agent hook: ${name}`);
          }
          entry.hooks.set(name, { worker: true });
          return undefined;
        }
        if (action === "hookUnregister") {
          entry.hooks.delete(String(args[0] ?? "") as PluginHookName);
          return undefined;
        }
        break;
      }
      case "tools": {
        const action = rest[0];
        if (action === "intercept") {
          const meta = args[0] as { id?: unknown; order?: unknown; tools?: unknown };
          const id = String(meta?.id ?? "");
          if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) {
            throw new Error(`Invalid tool middleware id: ${id}`);
          }
          entry.toolMiddleware = entry.toolMiddleware.filter((item) => item.id !== id);
          entry.toolMiddleware.push({
            id,
            order: typeof meta.order === "number" ? meta.order : 100,
            tools: Array.isArray(meta.tools)
              ? meta.tools.filter((name): name is string => typeof name === "string")
              : undefined,
            worker: true,
          });
          return undefined;
        }
        if (action === "unintercept") {
          const id = String(args[0] ?? "");
          entry.toolMiddleware = entry.toolMiddleware.filter((item) => item.id !== id);
          return undefined;
        }
        break;
      }
      case "ui": {
        const action = rest[0];
        if (action === "showOverlay") {
          const overlayId = String(args[0] ?? "");
          const section = args[1] as string | undefined;
          this.emit("overlay", { id: overlayId, section, repeatable: false });
          return undefined;
        }
        if (action === "closeOverlay") {
          this.services.closeOverlay();
          this.emit("overlay", { close: true });
          return undefined;
        }
        if (action === "emit") {
          this.emit("ui-event", { name: args[0], payload: args[1] });
          return undefined;
        }
        if (action === "pick") {
          return this.services.prompt.pick(
            (args[0] ?? []) as PluginPickItem[],
            args[1] as { title?: string; placeholder?: string } | undefined,
          );
        }
        if (action === "input") {
          return this.services.prompt.input(
            args[0] as PluginPromptOptions | undefined,
          );
        }
        if (action === "confirm") {
          return this.services.prompt.confirm(args[0] as PluginConfirmOptions);
        }
        if (action === "clipboardWrite") {
          return this.services.clipboard.writeText(String(args[0] ?? ""));
        }
        if (action === "clipboardRead") {
          return this.services.clipboard.readText();
        }
        break;
      }
      case "secrets": {
        const action = rest[0];
        const key = String(args[0] ?? "");
        if (action === "get") return this.services.secrets.read(entry.manifest.id, key);
        if (action === "set") {
          return this.services.secrets.write(
            entry.manifest.id,
            key,
            String(args[1] ?? ""),
          );
        }
        if (action === "delete") return this.services.secrets.remove(entry.manifest.id, key);
        if (action === "keys") return this.services.secrets.keys(entry.manifest.id);
        break;
      }
      case "output": {
        const action = rest[0];
        const name = String(args[0] ?? "");
        if (action === "append") {
          this.appendLog(
            entry.manifest.id,
            "info",
            String(args[1] ?? ""),
            undefined,
            name || undefined,
          );
          return undefined;
        }
        if (action === "clear") {
          this.clearLogs(entry.manifest.id, name || undefined);
          return undefined;
        }
        if (action === "entries") return this.logsFor(entry.manifest.id);
        break;
      }
      case "progress": {
        const action = rest[0];
        if (action === "open") {
          const options = (args[0] ?? {}) as {
            title?: string;
            message?: string;
            cancellable?: boolean;
          };
          const id = this.services.progress.open(entry.manifest.id, {
            title: options.title ?? entry.manifest.name,
            message: options.message,
            cancellable: options.cancellable,
          });
          this.services.progress.onCancel(id, () => {
            getWorker()?.cancelProgress?.(id);
          });
          return id;
        }
        if (action === "report") {
          this.services.progress.report(
            String(args[0] ?? ""),
            String(args[1] ?? ""),
            typeof args[2] === "number" ? args[2] : undefined,
          );
          return undefined;
        }
        if (action === "close") {
          this.services.progress.close(String(args[0] ?? ""));
          return undefined;
        }
        break;
      }
      case "settings": {
        const action = rest[0];
        if (action === "get") return this.getPluginSettings(entry.manifest.id);
        if (action === "set") {
          const patch = (args[0] ?? {}) as Record<string, unknown>;
          return this.setPluginSettings(entry.manifest.id, patch);
        }
        break;
      }
      case "rpc": {
        const action = rest[0];
        if (action === "handle") {
          const channel = String(args[0] ?? "");
          validateRpcName(channel);
          entry.workerRpcChannels ??= new Set();
          entry.workerRpcChannels.add(channel);
          return undefined;
        }
        if (action === "invoke") {
          return this.invokeRpc(
            String(args[0] ?? ""),
            String(args[1] ?? ""),
            args[2],
            entry.manifest.id,
          );
        }
        if (action === "emit") {
          this.emitRpc(entry.manifest.id, String(args[0] ?? ""), args[1]);
          return undefined;
        }
        break;
      }
      case "exports": {
        const action = rest[0];
        if (action === "provide") {
          this.provideExport(entry.manifest.id, String(args[0] ?? ""), args[1]);
          return undefined;
        }
        if (action === "consume") {
          return this.consumeExport(String(args[0] ?? ""), String(args[1] ?? ""));
        }
        break;
      }
      case "services":
        return this.resolveService(this.pluginServices(entry.manifest.id), rest, args);
      default:
        break;
    }
    throw new Error(`Unknown plugin worker call: ${path.join(".")}`);
  }

  private async resolveService(
    services: PluginMainContext["services"],
    path: string[],
    args: unknown[],
  ): Promise<unknown> {
    let owner: Record<string, unknown> | undefined;
    let target: unknown = services;
    for (const key of path) {
      owner = target as Record<string, unknown>;
      target = owner?.[key];
    }
    if (typeof target !== "function") {
      throw new Error(`Unknown plugin service: ${path.join(".")}`);
    }
    return await (target as (...values: unknown[]) => unknown).apply(owner, args);
  }

  private pluginServices(pluginId: string): PluginMainContext["services"] {
    const diagnostics = this.services.diagnostics;
    return {
      // Wrapped so every entry a plugin records carries its id — otherwise the
      // panel cannot tell which plugin is failing. Guarded because a test host
      // legitimately supplies only the services its plugins touch; reading
      // `.list` off undefined would fail every such test on any new service.
      diagnostics: diagnostics
        ? {
            list: diagnostics.list,
            report: diagnostics.report,
            export: diagnostics.export,
            clear: diagnostics.clear,
            record: (input) =>
              diagnostics.record({
                ...input,
                context: { ...input.context, plugin: pluginId },
              }),
          }
        : (undefined as never),
      auth: this.services.auth,
      workspace: this.services.workspace,
      files: this.services.files,
      search: this.services.search,
      git: this.services.git,
      terminal: this.services.terminal,
      browser: this.services.browser,
      sessions: this.services.sessions,
      memory: this.services.memory,
      runtime: this.services.runtime,
      harness: this.services.harness,
      dshImport: this.services.dshImport,
      skillMarket: this.services.skillMarket,
      processes: this.services.processes,
      scripts: this.services.scripts,
      agent: {
        ...this.services.agent,
        complete: (request) => this.services.agent.complete(pluginId, request),
      },
      automations: this.services.automations,
      themes: {
        // Declared async to match the plugin-facing interface, which is the
        // shape a plugin actually sees (it comes over IPC). In-process callers
        // await it like any other, so there is one contract rather than two.
        list: async () => this.themes.list(),
        active: async () => this.themes.getActiveId(),
        apply: async (themeId) => {
          await this.applyTheme(themeId);
        },
        cycle: async () => this.themes.cycle().id,
      },
      plugins: {
        activate: async (pluginId) => this.setEnabled(pluginId, true),
        deactivate: async (pluginId) => this.setEnabled(pluginId, false),
        reload: async (pluginId) => this.reload(pluginId),
        logs: async (pluginId) => this.logsFor(pluginId),
        clearLogs: async (pluginId) => {
          this.clearLogs(pluginId);
        },
        install: async (sourcePath) => this.installFromPath(sourcePath),
        uninstall: async (pluginId) => this.uninstall(pluginId),
        settings: async (pluginId) => this.getPluginSettings(pluginId),
        setSettings: async (pluginId, patch) => this.setPluginSettings(pluginId, patch),
      },
    };
  }

  private validateRegistrations(entry: ActivePlugin): void {
    const toolOwners = new Map<string, string>();
    const providerOwners = new Map<string, string>();
    const commandOwners = new Map<string, string>();
    for (const plugin of this.plugins.values()) {
      if (plugin.status !== "active" || plugin === entry) continue;
      for (const tool of plugin.tools) toolOwners.set(tool.name, plugin.manifest.id);
      for (const provider of plugin.providers) providerOwners.set(provider.id, plugin.manifest.id);
      for (const command of plugin.manifest.contributes.commands) {
        commandOwners.set(command.id, plugin.manifest.id);
      }
    }
    for (const tool of entry.tools) {
      const owner = toolOwners.get(tool.name);
      if (owner) throw new Error(`Tool ${tool.name} is already registered by ${owner}`);
      toolOwners.set(tool.name, entry.manifest.id);
    }
    for (const provider of entry.providers) {
      const owner = providerOwners.get(provider.id);
      if (owner) throw new Error(`Provider ${provider.id} is already registered by ${owner}`);
      providerOwners.set(provider.id, entry.manifest.id);
    }
    for (const command of entry.manifest.contributes.commands) {
      const owner = commandOwners.get(command.id);
      if (owner) throw new Error(`Command ${command.id} is already registered by ${owner}`);
      commandOwners.set(command.id, entry.manifest.id);
    }
  }

  private async loadPluginThemes(entry: ActivePlugin): Promise<WorkbenchTheme[]> {
    const themes: WorkbenchTheme[] = [];
    for (const relative of entry.manifest.contributes.themes) {
      const path = this.pluginPath(entry, relative);
      const files = await this.themeFiles(path);
      for (const file of files) {
        try {
          const raw = JSON.parse(await readFile(file, "utf8"));
          const parsed = parseWorkbenchTheme(raw);
          if (parsed.ok && parsed.theme) {
            themes.push({
              ...parsed.theme,
              source: entry.source === "builtin" ? "builtin" : "plugin",
              pluginId: entry.manifest.id,
            });
            continue;
          }
          const native = piThemeToWorkbench(raw);
          if (native.ok && native.theme) {
            themes.push({ ...native.theme, pluginId: entry.manifest.id });
            continue;
          }
          console.warn(`[plugin:${entry.manifest.id}] invalid theme ${file}`, parsed.errors);
        } catch (error) {
          console.warn(`[plugin:${entry.manifest.id}] cannot load theme ${file}`, error);
        }
      }
    }
    return themes;
  }

  private async themeFiles(path: string): Promise<string[]> {
    if (!existsSync(path)) return [];
    const info = await stat(path);
    if (info.isFile()) return path.endsWith(".json") ? [path] : [];
    const entries = await readdir(path, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => join(path, entry.name))
      .sort();
  }

  private pluginPath(entry: ActivePlugin, relative: string): string {
    const path = resolve(entry.dir, relative);
    const root = entry.dir.endsWith(sep) ? entry.dir : `${entry.dir}${sep}`;
    if (path !== entry.dir && !path.startsWith(root)) {
      throw new Error(`Path escapes plugin directory: ${relative}`);
    }
    return path;
  }

  private clearExports(pluginId: string): void {
    const prefix = `${pluginId}\0`;
    for (const key of this.exports.keys()) {
      if (key.startsWith(prefix)) this.exports.delete(key);
    }
  }

  private createLogger(pluginId: string): PluginLogger {
    const write =
      (level: PluginLogLevel) =>
      (message: string, detail?: unknown): void => {
        this.appendLog(pluginId, level, message, detail);
        const line = `[plugin:${pluginId}] ${message}`;
        if (level === "error") console.error(line, detail ?? "");
        else if (level === "warn") console.warn(line, detail ?? "");
        else console.log(line, detail ?? "");
      };
    const logger = write("info") as PluginLogger;
    logger.debug = write("debug");
    logger.info = write("info");
    logger.warn = write("warn");
    logger.error = write("error");
    return logger;
  }

  private async runProgress<T>(
    pluginId: string,
    options: { title: string; message?: string; cancellable?: boolean },
    task: (context: PluginProgressContext) => Promise<T>,
  ): Promise<T> {
    const id = this.services.progress.open(pluginId, options);
    const controller = new AbortController();
    this.services.progress.onCancel(id, () => controller.abort());
    try {
      return await task({
        report: (message, percent) =>
          this.services.progress.report(id, message, percent),
        signal: controller.signal,
      });
    } finally {
      this.services.progress.close(id);
    }
  }

  private snapshot(plugin: ActivePlugin): PluginSnapshot {
    const englishName =
      plugin.rawManifest && plugin.nls
        ? localizeManifest(plugin.rawManifest, plugin.nls, "en").name
        : (plugin.rawManifest?.name ?? plugin.manifest.name);
    return {
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      ...(englishName && englishName !== plugin.manifest.name
        ? { nameEnglish: englishName }
        : {}),
      version: plugin.manifest.version,
      apiVersion: plugin.manifest.apiVersion,
      description: plugin.manifest.description,
      author: plugin.manifest.author,
      capabilities: plugin.manifest.capabilities,
      activationEvents: plugin.manifest.activationEvents,
      extensionDependencies: plugin.manifest.extensionDependencies,
      configuration: plugin.manifest.contributes.configuration,
      dir: plugin.dir,
      source: plugin.source,
      linked: plugin.linked,
      revision: plugin.revision ?? 0,
      enabled: plugin.enabled,
      status: plugin.status,
      error: plugin.error,
      errorStack: plugin.errorStack,
      contributions: {
        commands: plugin.manifest.contributes.commands.map((command) => ({
          id: command.id,
          title: command.title,
          description: command.description,
          keybinding: command.keybinding,
        })),
        ui: plugin.manifest.contributes.ui.map((ui) => ({
          id: ui.id,
          slot: ui.slot,
          title: ui.title,
          entry: ui.entry,
          order: ui.order,
        })),
        chatBlocks: plugin.manifest.contributes.chatBlocks.map((block) => ({
          id: block.id,
          entry: block.entry,
          order: block.order,
          tools: block.tools,
          block: block.block,
          standalone: block.standalone,
          streamArgs: block.streamArgs,
        })),
        context: plugin.manifest.contributes.context.map((provider) => ({
          id: provider.id,
          title: provider.title,
          entry: provider.entry,
          order: provider.order,
        })),
        menus: plugin.manifest.contributes.menus
          .map((menu) => ({
            id: menu.id,
            command: menu.command,
            location: menu.location,
            title: menu.title,
            when: menu.when,
            group: menu.group,
            order: menu.order,
          }))
          .toSorted((a, b) => a.order - b.order),
        fileViewers: plugin.manifest.contributes.fileViewers
          .map((viewer) => ({
            id: viewer.id,
            title: viewer.title,
            extensions: viewer.extensions,
            mimeTypes: viewer.mimeTypes,
            priority: viewer.priority,
            entry: viewer.entry,
          }))
          .toSorted((a, b) => b.priority - a.priority),
        artifactRenderers: plugin.manifest.contributes.artifactRenderers
          .map((renderer) => ({
            id: renderer.id,
            title: renderer.title,
            kinds: renderer.kinds,
            extensions: renderer.extensions,
            priority: renderer.priority,
            entry: renderer.entry,
          }))
          .toSorted((a, b) => b.priority - a.priority),
        themes: plugin.themes.map((theme) => theme.id),
        // Resolved to absolute paths, not the manifest's raw relative strings.
        // `manifest.contributes.skills` is `["skills"]`, and consumers that
        // compare these against a real directory (the engine's bundled-skill
        // check does exactly that) resolved `"skills"` against the process cwd
        // and never matched, so a builtin plugin's own skills were reported as
        // user-installed. `pluginPath` also rejects paths that escape the
        // plugin directory.
        skills: plugin.manifest.contributes.skills
          .flatMap((relative) => {
            // A malformed entry must not take the whole plugin list down; the
            // loader already logs it, so this only keeps the report honest.
            try {
              const path = this.pluginPath(plugin, relative);
              return existsSync(path) ? [path] : [];
            } catch {
              return [];
            }
          }),
        tools: plugin.tools.map((tool) => tool.name),
        providers: plugin.providers.map((provider) => provider.id),
        exports: this.exportIds(plugin.manifest.id),
        /*
         * 输入框上方「能力条」的声明。
         *
         * 原样带出去，宿主统一渲染 —— 插件不画界面，只给 chip / title /
         * examples 这些数据。这是「样式不可能乱套」的前提。
         */
        workbench: plugin.manifest.contributes.workbench
          ? {
              id: plugin.manifest.contributes.workbench.id,
              chip: plugin.manifest.contributes.workbench.chip,
              title: plugin.manifest.contributes.workbench.title,
              blurb: plugin.manifest.contributes.workbench.blurb,
              tools: plugin.manifest.contributes.workbench.tools,
              accent: plugin.manifest.contributes.workbench.accent,
              examples: plugin.manifest.contributes.workbench.examples,
            }
          : undefined,
      },
    };
  }

  /**
   * Loads `<dataDir>/plugin-state.json`, falling back to its previous generation.
   *
   * This file holds everything a person configured through plugins — providers
   * and their API keys, SSH hosts, layers, the active theme. Treating an
   * unreadable file as "no settings" is a data-loss bug, not a fallback: the
   * next save writes that empty state back over the user's configuration.
   *
   * So a file that will not parse is set aside rather than discarded, and the
   * copy taken before the last save is tried. Nothing here can invent the lost
   * data; what it can do is stop the loss from being silent.
   */
  private async loadState(): Promise<void> {
    const loaded = await readStateFile(this.statePath);
    if (loaded.ok) {
      this.applyState(loaded.state ?? {});
      this.stateHealthy = true;
      return;
    }

    if (loaded.damaged) {
      // Set aside, not deleted: a truncated JSON document usually lost only its
      // tail, and it is the only record of what the person had configured.
      const kept = await preserveDamagedState(this.statePath);
      // A warning in diagnostics, not a toast: the file is set aside, so the
      // only thing left to act on is that something went wrong.
      void this.services.diagnostics.record({
        level: "warn",
        message: `plugin-state.json could not be read (${loaded.reason}); kept as ${kept ?? this.statePath}`,
        context: { source: "plugin-host" },
      });
    }

    const backup = await readStateFile(`${this.statePath}.bak`);
    if (backup.ok) {
      this.applyState(backup.state ?? {});
      this.stateHealthy = true;
      void this.services.diagnostics.record({
        level: "warn",
        message: `recovered plugin state from ${this.statePath}.bak`,
        context: { source: "plugin-host" },
      });
      return;
    }

    this.state = { disabled: [], data: {}, settings: {} };
    // Nothing was recovered, so the next save must not overwrite the only
    // remaining evidence.
    this.stateHealthy = !loaded.damaged;
  }

  private applyState(parsed: Partial<PersistedState>): void {
    this.state = {
      disabled: Array.isArray(parsed.disabled) ? parsed.disabled : [],
      data: parsed.data && typeof parsed.data === "object" ? parsed.data : {},
      settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {},
      activeTheme: typeof parsed.activeTheme === "string" ? parsed.activeTheme : undefined,
    };
    if (this.state.activeTheme) this.themes.setActive(this.state.activeTheme);
  }

  /**
   * Writes the state beside the target and renames it into place.
   *
   * A plain `writeFile` truncates first: a process killed mid-write — a crash, a
   * force quit, a full disk — leaves half a JSON document, and the next launch
   * reads it as "no settings". Rename is atomic, so the file is either the old
   * content or the new one.
   *
   * The previous version is kept as `.bak` first, and only while this run's
   * state is trustworthy. Rotating a file that failed to parse would destroy the
   * one good copy left.
   */
  private async saveState(): Promise<void> {
    // Saves queue behind each other: `setData` is fire-and-forget from the
    // plugin bridge, so several can overlap, and `destroy()` has to be able to
    // wait for all of them — a write that lands after teardown creates a file in
    // a directory the caller already removed.
    const run = this.saveChain.then(() =>
      writeStateFile(this.statePath, this.state, { rotate: this.stateHealthy }),
    );
    this.saveChain = run.catch(() => undefined);
    try {
      await run;
      this.stateHealthy = true;
    } catch (error) {
      // A save that cannot complete must not become an unhandled rejection:
      // most call sites are `void setData(...)`. Recording it keeps the failure
      // visible in diagnostics, which is where a missing provider would be
      // traced back from.
      void this.services.diagnostics.record({
        level: "error",
        message: `plugin-state.json could not be written: ${
          error instanceof Error ? error.message : String(error)
        }`,
        context: { source: "plugin-host" },
      });
    }
  }
}

/**
 * Extracts a zip into `destination`, refusing anything that would land outside it.
 *
 * `unzipSync` returns the archive's entry names verbatim — including `../../x` and
 * `/abs/x`, both of which a crafted archive can contain. Verified: it does not
 * sanitize them. So every name is checked here before a single byte is written, and
 * the whole archive is rejected rather than partially unpacked — a plugin that
 * silently loses files is worse than one that refuses to install.
 *
 * No shelling out to `unzip`: that exists on macOS and most Linux, but not on
 * Windows, and a plugin system that only installs on one OS is not a plugin system.
 */
async function unpackZip(archive: string, destination: string): Promise<void> {
  const entries = unzipSync(new Uint8Array(await readFile(archive)));

  const root = `${resolve(destination)}${sep}`;
  const writes: Array<[string, Uint8Array]> = [];

  for (const [name, bytes] of Object.entries(entries)) {
    // Directory entries carry no payload and need no file.
    if (name.endsWith("/")) continue;
    // macOS adds this to every archive it makes; it is not part of the plugin.
    if (name.startsWith("__MACOSX/") || name.endsWith(".DS_Store")) continue;

    // Normalize before comparing: `a/../../b` must be judged by where it lands, not
    // by how it is spelled.
    const target = resolve(destination, name);
    if (target !== resolve(destination) && !target.startsWith(root)) {
      throw new Error(`Archive entry escapes the plugin directory: ${name}`);
    }
    if (target === resolve(destination)) {
      throw new Error(`Archive entry resolves to the directory itself: ${name}`);
    }
    writes.push([target, bytes]);
  }

  for (const [target, bytes] of writes) {
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  if (ms <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function coerceSetting(
  property: PluginConfigurationProperty,
  raw: unknown,
): string | number | boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (property.type === "boolean") {
    return typeof raw === "boolean" ? raw : undefined;
  }
  if (property.type === "number") {
    const value =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && raw.trim()
          ? Number(raw)
          : Number.NaN;
    if (!Number.isFinite(value)) return undefined;
    if (property.minimum !== undefined && value < property.minimum) return undefined;
    if (property.maximum !== undefined && value > property.maximum) return undefined;
    if (property.enum && !property.enum.includes(value)) return undefined;
    return value;
  }
  if (typeof raw !== "string") return undefined;
  if (property.enum && !property.enum.includes(raw)) return undefined;
  return raw;
}

function validateRpcName(value: string): void {
  if (!/^[a-zA-Z0-9][\w.:-]{0,80}$/.test(value)) {
    throw new Error(`Invalid RPC channel: ${value}`);
  }
}

function exportKey(pluginId: string, id: string): string {
  return `${pluginId}\0${id}`;
}

/** Supports `^1.2.3`, `~1.2.0`, comparators and bare `1` / `1.2` prefixes. */
