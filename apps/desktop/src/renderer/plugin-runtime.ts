import type {
  AgentContextInfo,
  ChatItem,
  CommandResult,
  ContextProvider,
  ContextProviderModule,
  Locale,
  PluginPanelRequest,
  PluginLogEntry,
  PluginSnapshot,
  ResolvedArtifactRenderer,
  ResolvedFileViewer,
  ResolvedMenuItem,
  PluginUiApi,
  SearchResults,
  SessionChange,
  SessionSummary,
  WorkbenchSnapshot,
  WorkbenchTheme,
} from "@wanderpilot/plugin-api";
import {
  createScopedTranslator,
  evaluateWhen,
  formatAge,
  formatCompactAge,
  translate,
} from "@wanderpilot/plugin-api";
import { invoke } from "./bridge";
import { pluginModuleUrl } from "./plugin-url";
import { modelSwitchFailure } from "./model-switch";

export type PluginEventName =
  | "theme"
  | "plugin:data"
  | "chat"
  | "file:opened"
  | "session"
  | "plugins"
  | "agent"
  | "status"
  | "attention"
  | "changes"
  | "conflict"
  | "terminal"
  | "settings"
  | "workspace"
  | "automations";

const BRIDGE_EVENTS = new Set<PluginEventName>([
  "theme",
  "plugin:data",
  "chat",
  "file:opened",
  "session",
  "plugins",
  "agent",
  "status",
  "changes",
  "conflict",
  "terminal",
  "settings",
  "workspace",
]);

type Listener = (payload: unknown) => void;

function pluginIdFromStack(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  return /wander-plugin:\/\/([^/]+)\//.exec(value)?.[1];
}

export interface PluginRuntimeOptions {
  toast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  showOverlay: (id: string, section?: string) => void;
  closeOverlay: () => void;
}

export interface LoadedContextProvider {
  id: string;
  title: string;
  pluginId: string;
  provider: ContextProvider;
}

export class PluginRuntime {
  private readonly listeners = new Map<PluginEventName, Set<Listener>>();
  private readonly options: PluginRuntimeOptions;
  private snapshot?: WorkbenchSnapshot;
  private readonly contextProviders = new Map<string, Promise<ContextProvider>>();
  private locale: Locale = "en";
  private readonly localeListeners = new Set<() => void>();
  private lastChat?: { sessionId?: string; items: ChatItem[] };
  private readonly errorReportedAt = new Map<string, number>();
  private readonly panels = new Map<
    string,
    { plugin: PluginSnapshot; panel: PluginPanelRequest }
  >();

  constructor(options: PluginRuntimeOptions) {
    this.options = options;
    if (typeof window !== "undefined") {
      window.addEventListener("error", (event) => {
        const id = pluginIdFromStack(event.error?.stack ?? event.filename);
        if (id) this.reportError(id, event.error?.message ?? event.message ?? "Plugin error");
      });
      window.addEventListener("unhandledrejection", (event) => {
        const reason = event.reason;
        const id = pluginIdFromStack(reason instanceof Error ? reason.stack : String(reason));
        if (id) {
          this.reportError(id, reason instanceof Error ? reason.message : String(reason));
        }
      });
    }
  }

  /** Attributes renderer failures to the owning plugin; the host decides when to disable it. */
  reportError(pluginId: string, message: string, kind: "runtime" | "mount" = "runtime"): void {
    const now = Date.now();
    const last = this.errorReportedAt.get(pluginId) ?? 0;
    if (now - last < 1000) return;
    this.errorReportedAt.set(pluginId, now);
    void invoke("plugins:report-error", pluginId, message.slice(0, 2000), kind).catch((error: unknown) => {
      console.warn(`[plugin:${pluginId}] could not report error`, error);
    });
  }

  setSnapshot(snapshot: WorkbenchSnapshot): void {
    this.snapshot = snapshot;
    for (const [id, entry] of this.panels) {
      const next = snapshot.plugins.find((plugin) => plugin.id === entry.plugin.id);
      if (!next || !next.enabled || next.status === "disabled" || next.status === "error") {
        this.closePanel(id);
      }
    }
  }

  /** Closes a runtime panel opened through `api.ui.openPanel`. */
  closePanel(id: string): void {
    if (!this.panels.delete(id)) return;
    window.dispatchEvent(
      new CustomEvent("workbench:panel", {
        detail: { type: "close", id },
      }),
    );
  }

  /** Hot-swaps the locale for every mounted plugin UI. */
  setLocale(locale: Locale): void {
    if (this.locale === locale) return;
    this.locale = locale;
    for (const listener of Array.from(this.localeListeners)) {
      try {
        listener();
      } catch (error) {
        console.error("[plugin-i18n]", error);
      }
    }
  }

  getLocale(): Locale {
    return this.locale;
  }

  on(name: PluginEventName, listener: Listener): () => void {
    const set = this.listeners.get(name) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(name, set);
    return () => set.delete(listener);
  }

  emit(name: PluginEventName, payload?: unknown): void {
    if (name === "chat") {
      this.lastChat = payload as { sessionId?: string; items: ChatItem[] };
    }
    const set = this.listeners.get(name);
    if (!set) return;
    for (const listener of Array.from(set)) {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[plugin-event:${name}]`, error);
      }
    }
  }

  /**
   * Imports every active `contributes.context` entry and returns providers in
   * contribution order. A failing provider is logged and skipped so one broken
   * plugin cannot take the composer down.
   */
  async loadContextProviders(plugins: PluginSnapshot[]): Promise<LoadedContextProvider[]> {
    const entries = plugins
      .filter(
        (plugin) =>
          (plugin.status === "active" || plugin.status === "inactive") && plugin.enabled,
      )
      .flatMap((plugin) =>
        plugin.contributions.context.map((contribution) => ({ plugin, contribution })),
      )
      .sort((a, b) => a.contribution.order - b.contribution.order);

    const loaded = await Promise.all(
      entries.map(async ({ plugin, contribution }) => {
        try {
          const provider = await this.loadContextProvider(plugin, contribution);
          return {
            id: `${plugin.id}:${contribution.id}`,
            title: contribution.title,
            pluginId: plugin.id,
            provider,
          };
        } catch (error) {
          console.error(`[context-provider:${plugin.id}/${contribution.id}]`, error);
          return undefined;
        }
      }),
    );
    return loaded.filter((entry): entry is LoadedContextProvider => entry !== undefined);
  }

  private loadContextProvider(
    plugin: PluginSnapshot,
    contribution: { id: string; entry: string },
  ): Promise<ContextProvider> {
    const key = `${plugin.id}:${plugin.dir}:${plugin.version}:${plugin.revision ?? 0}:${contribution.entry}`;
    const cached = this.contextProviders.get(key);
    if (cached) return cached;
    const url = pluginModuleUrl(plugin, contribution.entry);
    const created = import(/* @vite-ignore */ url).then((module: unknown) => {
      const factory = (module as Partial<ContextProviderModule>).createProvider;
      if (typeof factory !== "function") {
        throw new Error("context entry must export createProvider(api)");
      }
      return factory(this.apiFor(plugin, contribution));
    });
    this.contextProviders.set(key, created);
    return created;
  }

  apiFor(plugin: PluginSnapshot, contribution: { id: string; title?: string }): PluginUiApi {
    const currentLocale = () => this.locale;
    return {
      plugin: { id: plugin.id, name: plugin.name, dir: plugin.dir },
      slot: { id: contribution.id, title: contribution.title },
      i18n: {
        get locale() {
          return currentLocale();
        },
        t: (key, params) => translate(currentLocale(), key, params),
        scope: (messages) => (key, params) =>
          createScopedTranslator(currentLocale(), messages)(key, params),
        formatAge: (iso) => formatAge(currentLocale(), iso),
        formatCompactAge: (iso) => formatCompactAge(currentLocale(), iso),
        onChange: (listener) => {
          this.localeListeners.add(listener);
          return () => this.localeListeners.delete(listener);
        },
      },
      services: {
        workspace: {
          state: () => invoke("workspace:state"),
          snapshot: () => invoke("workspace:snapshot"),
          switch: (path) => invoke("workspace:switch", path),
          pick: () => invoke("workspace:pick"),
          projects: () => invoke("workspace:projects"),
          remove: (path) => invoke("workspace:remove", path),
          setAlias: (path, alias) => invoke("workspace:alias", path, alias),
          sessions: (path) => invoke("workspace:sessions", path),
          openSession: (path, id) => invoke("workspace:open-session", path, id),
          newSession: (path) => invoke("workspace:new-session", path),
          worktree: (name) => invoke("workspace:worktree", name),
          worktrees: () => invoke("workspace:worktrees"),
          removeWorktree: (path) => invoke("workspace:remove-worktree", path),
        },
        sessions: {
          activeId: async () => this.snapshot?.activeSessionId,
          list: async () => (await invoke<SessionSummary[]>("sessions:list")) as never,
          create: async () => {
            const sessions = await invoke<SessionSummary[]>("sessions:create");
            return sessions.find((session) => session.active)?.id ?? "";
          },
          select: async (id) => {
            await invoke("sessions:select", id);
          },
          rename: async (id, name) => {
            await invoke("sessions:rename", id, name);
          },
          remove: async (id) => {
            await invoke("sessions:remove", id);
          },
          setPinned: (id, pinned) => invoke("sessions:pin", id, pinned),
          setArchived: (id, archived) => invoke("sessions:archive", id, archived),
          export: (id) => invoke("sessions:export", id),
          exportAs: (id) => invoke("sessions:export-as", id),
          checkpoints: () => invoke("sessions:checkpoints"),
          rewind: (entryId) => invoke("sessions:rewind", entryId),
          fork: (entryId) => invoke("sessions:fork", entryId),
        },
        files: {
          list: (path) => invoke("files:list", path),
          tree: () => invoke<string[]>("files:tree"),
          read: (path) => invoke("files:read", path),
          open: async (path, line) => {
            await invoke("files:open", path, line);
          },
          write: (path, content, expectedModified) =>
            invoke("files:write", path, content, expectedModified),
          recent: () => invoke("files:recent"),
          artifacts: () => invoke("files:artifacts"),
          thumbnail: (path) => invoke("files:thumbnail", path),
          revert: async (path) => {
            await invoke("files:revert", path);
          },
          revertHunk: (path, index) => invoke("files:revertHunk", path, index),
          rename: (path, name) => invoke("files:rename", path, name),
          remove: async (path) => {
            await invoke("files:delete", path);
          },
          reveal: async (path) => {
            await invoke("files:reveal", path);
          },
          saveCopy: (path) => invoke("files:save-copy", path),
          openExternal: async (path) => {
            await invoke("files:open-external", path);
          },
        },
        search: {
          query: (query) => invoke<SearchResults>("search", query),
        },
        changes: {
          list: () => invoke<SessionChange[]>("changes:list"),
        },
        git: {
          status: () => invoke("git:status"),
          diff: (path, staged) => invoke("git:diff", path, staged),
          stage: (paths) => invoke("git:stage", paths),
          unstage: (paths) => invoke("git:unstage", paths),
          commit: (message) => invoke("git:commit", message),
          log: (limit) => invoke("git:log", limit),
          commitDetail: (ref) => invoke("git:commit-detail", ref),
          init: () => invoke("git:init"),
          branches: () => invoke("git:branches"),
          worktrees: () => invoke("git:worktrees"),
          addWorktree: (options) => invoke("git:worktree-add", options),
          removeWorktree: (path, force) => invoke("git:worktree-remove", path, force),
          pruneWorktrees: () => invoke("git:worktree-prune"),
          submodules: () => invoke("git:submodules"),
          updateSubmodules: (paths) => invoke("git:submodule-update", paths),
          updateSubmodulesRemote: (paths) => invoke("git:submodule-update-remote", paths),
          addSubmodule: (options) => invoke("git:submodule-add", options),
          syncSubmodules: () => invoke("git:submodule-sync"),
        },
        terminal: {
          run: (command) => invoke("terminal:run", command),
          stop: (id) => invoke("terminal:stop", id),
          list: () => invoke("terminal:list"),
          sessions: () => invoke("terminal:sessions"),
          sessionStatus: () => invoke("terminal:session-status"),
          createSession: () => invoke("terminal:session-create"),
          selectSession: (id) => invoke("terminal:session-select", id),
          startSession: () => invoke("terminal:session-start"),
          writeSession: (data, id) => invoke("terminal:session-write", data, id),
          resizeSession: (cols, rows, id) => invoke("terminal:session-resize", cols, rows, id),
          stopSession: (id) => invoke("terminal:session-stop", id),
          closeSession: (id) => invoke("terminal:session-close", id),
          restartSession: (id) => invoke("terminal:session-restart", id),
        },
        browser: {
          tabs: () => invoke("browser:tabs"),
          bindTab: (tabId, guestId) => invoke("browser:bind", tabId, guestId),
          unbindTab: (tabId) => invoke("browser:unbind", tabId),
          selectTab: (tabId) => invoke("browser:select", tabId),
          status: (tabId) => invoke("browser:status", tabId),
          navigate: (url, tabId) => invoke("browser:navigate", url, tabId),
          cdp: (method, params, tabId) => invoke("browser:cdp", method, params, tabId),
          evaluate: (expression, tabId) => invoke("browser:evaluate", expression, tabId),
          click: (selector, tabId) => invoke("browser:click", selector, tabId),
          type: (text, selector, tabId) => invoke("browser:type", text, selector, tabId),
          snapshot: (limit, tabId) => invoke("browser:snapshot", limit, tabId),
          screenshot: (tabId, options) => invoke("browser:screenshot", tabId, options),
        captureImage: (tabId, rect) => invoke("browser:capture-image", tabId, rect),
          openDevTools: (tabId) => invoke("browser:devtools", "open", tabId),
          closeDevTools: (tabId) => invoke("browser:devtools", "close", tabId),
        },
        commands: {
          list: () => invoke("commands:list"),
          invoke: (id, args) => invoke<CommandResult>("commands:invoke", id, args),
        },
        dsh: {
          hostBase: () => invoke("dsh:host-base"),
        },
        themes: {
          list: () => invoke<WorkbenchTheme[]>("themes:list"),
          ghostty: () => invoke<WorkbenchTheme[]>("themes:ghostty"),
          applyGhostty: async (id) => {
            await invoke("themes:apply-ghostty", id);
          },
          active: async () =>
            (await invoke<WorkbenchTheme>("themes:active")).id,
          apply: async (id) => {
            await invoke("themes:apply", id);
          },
        },
        settings: {
          get: () => invoke("settings:get"),
          set: async (patch) => {
            await invoke("settings:set", patch);
          },
        },
        plugins: {
          list: () => invoke<PluginSnapshot[]>("plugins:list"),
          enable: async (id) => {
            await invoke("plugins:enable", id);
          },
          disable: async (id) => {
            await invoke("plugins:disable", id);
          },
          reload: (id) => invoke<PluginSnapshot>("plugins:reload", id),
          logs: (id) => invoke<PluginLogEntry[]>("plugins:logs", id),
          clearLogs: async (id) => {
            await invoke("plugins:clear-logs", id);
          },
          install: (path) => invoke<PluginSnapshot>("plugins:install", path),
          uninstall: async (id) => {
            await invoke("plugins:uninstall", id);
          },
          settings: (id) =>
            invoke<Record<string, string | number | boolean>>("pluginSettings:get", id),
          setSettings: async (id, patch) => {
            await invoke("pluginSettings:set", id, patch);
          },
        },
        exports: {
          consume: (id, exportId) => invoke("pluginExports:consume", id, exportId),
        },
        diagnostics: {
          list: () => invoke("diagnostics:list"),
          report: () => invoke("diagnostics:report"),
          export: () => invoke("diagnostics:export"),
          clear: () => invoke("diagnostics:clear"),
          record: (input) => invoke("diagnostics:record", { ...input, source: "plugin" }),
        },
        memory: {
          list: () => invoke("memory:list"),
          projects: () => invoke("memory:projects"),
          instructions: () => invoke("memory:instructions"),
          createInstruction: (scope) => invoke("memory:create-instruction", scope),
          add: (input, projectPath) => invoke("memory:add", input, projectPath),
          update: (scope, id, patch, projectPath) =>
            invoke("memory:update", scope, id, patch, projectPath),
          remove: (scope, id, projectPath) => invoke("memory:remove", scope, id, projectPath),
          clear: (scope, projectPath) => invoke("memory:clear", scope, projectPath),
          setEnabled: (scope, enabled) => invoke("memory:set-enabled", scope, enabled),
          setAutoCapture: (enabled) => invoke("memory:set-auto-capture", enabled),
        },
        runtime: {
          inspect: () => invoke("runtime:inspect"),
          probe: (input: { python: string[]; npm: string[] }) => invoke("runtime:probe", input),
        },
        harness: {
          list: () => invoke("harness:list"),
          setEnabled: (id, enabled) => invoke("harness:set-enabled", id, enabled),
          install: (source) => invoke("harness:install", source),
          remove: (id) => invoke("harness:remove", id),
        },
        dshImport: {
          scan: (options) => invoke("dsh-import:scan", options),
          pickHome: () => invoke("dsh-import:pick-home"),
          market: (query) => invoke("dsh-import:market", query),
          fetchMarket: (names) => invoke("dsh-import:market-fetch", names),
          import: (selection) => invoke("dsh-import:import", selection),
        },
        skillMarket: {
          search: (query, limit) => invoke("skills-market:search", query, limit),
          install: (input) => invoke("skills-market:install", input),
          installed: () => invoke("skills-market:installed"),
          checkUpdates: () => invoke("skills-market:check-updates"),
          update: (path) => invoke("skills-market:update", path),
          remove: (path) => invoke("skills-market:remove", path),
        },
        processes: {
          list: () => invoke("processes:list"),
          output: (id, tailLines) => invoke("processes:output", id, tailLines),
          start: (name, command, cwd) => invoke("processes:start", name, command, cwd),
          kill: (id) => invoke("processes:kill", id),
          clear: () => invoke("processes:clear"),
        },
        scripts: {
          list: () => invoke("scripts:list"),
        },
        catalog: {
          list: () => invoke("catalog:list"),
          install: (id) => invoke("catalog:install", id),
        },
        agent: {
          prompt: async (text) => {
            await invoke("agent:prompt", text);
          },
          abort: async () => {
            await invoke("agent:abort");
          },
          models: () => invoke("agent:models"),
          complete: (request) => invoke("agent:complete", plugin.id, request),
          usage: (options) => invoke("usage:stats", options),
          capabilities: () => invoke("agent:capabilities"),
          subagents: () => invoke("agent:subagents"),
          subagentChat: (id) => invoke("agent:subagent-chat", id),
          setModel: async (provider, id) => {
            try {
              await invoke("agent:setModel", provider, id);
            } catch (error) {
              // A failed model switch is exactly the kind of error that used to
              // live only in a toast: gone the moment it faded, and never in the
              // diagnostics panel someone opens precisely because "the model
              // will not switch". Record it where they will look.
              void invoke("diagnostics:record", modelSwitchFailure(provider, id, error)).catch(
                () => {},
              );
              throw error;
            }
          },
          context: () => invoke("agent:context"),
          /*
           * 会话接入了哪些工作台。
           *
           * 面板用它做「接入 / 断开」开关 —— 比如 GIS 面板上一个按钮：
           * 「让 Agent 操作本面板」。接上之后，当前会话的模型就能看到
           * `gis_*` 工具；断开之后看不见。
           *
           * 这是**会话级**的：同一个应用里开另一个会话说「帮我改个 CSS」，
           * 那边不会带着 8 个 GIS 工具。
           */
          toolkits: () => invoke<string[]>("agent:toolkits"),
          setToolkits: (toolkits: string[]) => invoke("agent:set-toolkits", toolkits),
          compact: (instructions) => invoke("agent:compact", instructions),
          setThinking: async (level) => {
            const info = await invoke<AgentContextInfo>("agent:thinking", level);
            // The composer footer mirrors the reasoning level, so plugins that
            // change it announce the new context snapshot to the shell.
            window.dispatchEvent(new CustomEvent("workbench:agent-context", { detail: info }));
            return info;
          },
          skills: () => invoke("agent:skills"),
          refreshModels: (options?: { apply?: boolean }) => invoke("agent:refresh-models", options),
          skillFile: (baseDir: string) => invoke("agent:skill-file", baseDir),
          setSkillEnabled: (baseDir, enabled) => invoke("agent:set-skill", baseDir, enabled),
          providers: () => invoke("agent:providers"),
          providerImports: (sources) => invoke("agent:provider-imports", sources),
          mcpServers: () => invoke("agent:mcp"),
          saveMcpServer: (server) => invoke("agent:save-mcp", server),
          saveMcpServerJson: (json) => invoke("agent:save-mcp-json", json),
          removeMcpServer: (name) => invoke("agent:remove-mcp", name),
          tools: async () => this.snapshot?.tools ?? [],
        },
        automations: {
          list: () => invoke("automations:list"),
          create: (input) => invoke("automations:create", input),
          update: (id, patch) => invoke("automations:update", id, patch),
          remove: (id) => invoke("automations:remove", id),
          runNow: (id) => invoke("automations:runNow", id),
        },
      },
      store: {
        get: () => invoke("pluginData:get", plugin.id),
        set: async (value) => {
          await invoke("pluginData:set", plugin.id, value);
        },
      },
      secrets: {
        has: (key) => invoke<boolean>("secrets:has", plugin.id, key),
        set: async (key, value) => {
          await invoke("secrets:set", plugin.id, key, value);
        },
        delete: async (key) => {
          await invoke("secrets:delete", plugin.id, key);
        },
        keys: () => invoke<string[]>("secrets:keys", plugin.id),
      },
      settings: {
        get: () =>
          invoke<Record<string, string | number | boolean>>("pluginSettings:get", plugin.id),
        set: async (patch) => {
          await invoke("pluginSettings:set", plugin.id, patch);
        },
      },
      rpc: {
        invoke: (channel, payload) =>
          invoke("pluginRpc:invoke", plugin.id, plugin.id, channel, payload),
        invokePlugin: (pluginId, channel, payload) =>
          invoke("pluginRpc:invoke", pluginId, plugin.id, channel, payload),
        on: (event, listener) => {
          const handler = (raw: Event) => {
            const detail = (raw as CustomEvent).detail as
              | { pluginId?: string; event?: string; payload?: unknown }
              | undefined;
            if (!detail || detail.pluginId !== plugin.id || detail.event !== event) return;
            try {
              listener(detail.payload);
            } catch (error) {
              console.error(`[plugin:${plugin.id}] rpc listener failed`, error);
            }
          };
          window.addEventListener("plugin-rpc", handler);
          return () => window.removeEventListener("plugin-rpc", handler);
        },
      },
      menus: {
        list: (location, context = {}) => {
          const snapshot = this.snapshot;
          if (!snapshot) return [];
          const items: ResolvedMenuItem[] = [];
          for (const plugin of snapshot.plugins) {
            if (!plugin.enabled || plugin.status === "disabled" || plugin.status === "error") {
              continue;
            }
            for (const menu of plugin.contributions.menus ?? []) {
              if (menu.location !== location) continue;
              if (!evaluateWhen(menu.when, context)) continue;
              const command = plugin.contributions.commands.find(
                (entry) => entry.id === menu.command,
              );
              items.push({
                pluginId: plugin.id,
                pluginName: plugin.name,
                id: `${plugin.id}/${menu.id}`,
                command: menu.command,
                title: menu.title ?? command?.title ?? menu.command,
                location: menu.location,
                group: menu.group,
                order: menu.order,
              });
            }
          }
          return items.sort((a, b) => a.order - b.order);
        },
      },
      fileViewers: {
        match: (path, mimeType) => {
          const snapshot = this.snapshot;
          if (!snapshot) return [];
          const name = path.split("/").filter(Boolean).pop() ?? path;
          const ext = name.includes(".") ? `.${name.split(".").pop()!.toLowerCase()}` : "";
          const items: ResolvedFileViewer[] = [];
          for (const plugin of snapshot.plugins) {
            if (!plugin.enabled || plugin.status === "disabled" || plugin.status === "error") {
              continue;
            }
            for (const viewer of plugin.contributions.fileViewers ?? []) {
              const extensionHit = viewer.extensions?.some(
                (value) => value.toLowerCase() === ext,
              );
              const mimeHit = Boolean(
                mimeType && viewer.mimeTypes?.includes(mimeType),
              );
              if (!extensionHit && !mimeHit) continue;
              items.push({
                pluginId: plugin.id,
                pluginName: plugin.name,
                id: `${plugin.id}/${viewer.id}`,
                title: viewer.title,
                extensions: viewer.extensions,
                mimeTypes: viewer.mimeTypes,
                priority: viewer.priority,
                entry: viewer.entry,
              });
            }
          }
          return items.sort((a, b) => b.priority - a.priority);
        },
        mount: async (root, viewer, context) => {
          const plugin = this.snapshot?.plugins.find(
            (entry) => entry.id === viewer.pluginId,
          );
          if (!plugin) throw new Error(`Unknown plugin ${viewer.pluginId}`);
          const url = pluginModuleUrl(plugin, viewer.entry);
          const module = (await import(/* @vite-ignore */ url)) as {
            mount?: (root: HTMLElement, api: unknown, context: unknown) => void | (() => void);
          };
          if (typeof module.mount !== "function") {
            throw new Error("file viewer must export mount(root, api, context)");
          }
          const result = module.mount(
            root,
            this.apiFor(plugin, { id: viewer.id, title: viewer.title }),
            context,
          );
          return typeof result === "function" ? result : () => {};
        },
      },
      artifactRenderers: {
        match: (entry) => {
          const snapshot = this.snapshot;
          if (!snapshot) return [];
          const ext = entry.extension
            ? `.${entry.extension.replace(/^\./, "").toLowerCase()}`
            : entry.name.includes(".")
              ? `.${entry.name.split(".").pop()!.toLowerCase()}`
              : "";
          const items: ResolvedArtifactRenderer[] = [];
          for (const plugin of snapshot.plugins) {
            if (!plugin.enabled || plugin.status === "disabled" || plugin.status === "error") {
              continue;
            }
            for (const renderer of plugin.contributions.artifactRenderers ?? []) {
              const kindHit = renderer.kinds?.includes(entry.kind);
              const extensionHit = renderer.extensions?.some(
                (value) => value.toLowerCase() === ext,
              );
              if (!kindHit && !extensionHit) continue;
              items.push({
                pluginId: plugin.id,
                pluginName: plugin.name,
                id: `${plugin.id}/${renderer.id}`,
                title: renderer.title,
                kinds: renderer.kinds,
                extensions: renderer.extensions,
                priority: renderer.priority,
                entry: renderer.entry,
              });
            }
          }
          return items.sort((a, b) => b.priority - a.priority);
        },
        mount: async (root, renderer, context) => {
          const plugin = this.snapshot?.plugins.find(
            (entry) => entry.id === renderer.pluginId,
          );
          if (!plugin) throw new Error(`Unknown plugin ${renderer.pluginId}`);
          const url = pluginModuleUrl(plugin, renderer.entry);
          const module = (await import(/* @vite-ignore */ url)) as {
            mount?: (root: HTMLElement, api: unknown, context: unknown) => void | (() => void);
          };
          if (typeof module.mount !== "function") {
            throw new Error("artifact renderer must export mount(root, api, context)");
          }
          const result = module.mount(
            root,
            this.apiFor(plugin, { id: renderer.id, title: renderer.title }),
            context,
          );
          return typeof result === "function" ? result : () => {};
        },
      },
      ui: {
        toast: (message, tone = "info") => this.options.toast(message, tone),
        showOverlay: (id, section) => {
          this.options.showOverlay(id, section);
          void invoke("ui:showOverlay", id, section);
        },
        openPanel: (panel) => {
          if (!panel.id || !panel.entry) {
            throw new Error("openPanel requires id and entry");
          }
          if (panel.entry.startsWith("/") || panel.entry.split(/[\\/]/).includes("..")) {
            throw new Error("panel entry must be a relative path inside the plugin");
          }
          this.panels.set(panel.id, { plugin, panel });
          window.dispatchEvent(
            new CustomEvent("workbench:panel", {
              detail: { type: "open", pluginId: plugin.id, panel },
            }),
          );
          return () => this.closePanel(panel.id);
        },
        closePanel: (id) => {
          this.closePanel(id);
        },
        pick: async (items, options) =>
          invoke<string | undefined>("ui:prompt", {
            kind: "pick",
            title: options?.title,
            placeholder: options?.placeholder,
            items,
          }),
        input: (options) =>
          invoke<string | undefined>("ui:prompt", { kind: "input", ...options }),
        confirm: async (options) => {
          const value = await invoke<string | undefined>("ui:prompt", {
            kind: "pick",
            title: options.title,
            message: options.message,
            items: [
              { id: "confirm", label: options.confirmLabel ?? "Confirm" },
              { id: "cancel", label: options.cancelLabel ?? "Cancel" },
            ],
          });
          return value === "confirm";
        },
        clipboard: {
          writeText: async (text) => {
            await invoke("ui:clipboard-write", text);
          },
          writeImage: (dataUrl) => invoke<boolean>("ui:clipboard-write-image", dataUrl),
          readText: () => invoke<string>("ui:clipboard-read"),
        },
        closeOverlay: () => {
          this.options.closeOverlay();
          void invoke("ui:closeOverlay");
        },
        openFile: async (path) => {
          await invoke("files:open", path);
        },
        openExternal: async (url) => {
          await invoke("ui:openExternal", url);
        },
        copyScreenshot: (rect) => invoke<boolean>("ui:copy-screenshot", rect),
        copyDocumentScreenshot: (input) =>
          invoke<boolean>("ui:copy-document-screenshot", input),
        saveTextFile: (input) => invoke<string | undefined>("ui:save-text-file", input),
        pickFile: (input) => invoke<string[] | undefined>("ui:pick-file", input ?? {}),
        saveBinaryFile: (input) => invoke<string | undefined>("ui:save-binary-file", input),
        openTranscript: (input) => {
          window.dispatchEvent(new CustomEvent("workbench:open-transcript", { detail: input }));
        },
      },
      events: {
        on: (name, listener) => {
          if (name === "plugin:data") {
            return this.on(name, (payload) => {
              const data = payload as { pluginId?: string; data?: unknown } | undefined;
              if (!data || data.pluginId === plugin.id) listener(data?.data);
            });
          }
          if (name === "chat") {
            const off = this.on(name, listener);
            const snapshot = this.lastChat;
            if (snapshot) queueMicrotask(() => listener(snapshot));
            return off;
          }
          if (!BRIDGE_EVENTS.has(name)) {
            // App-level broadcasts travel as window events so plugin UI can
            // observe features the shell does not know about.
            const domName = `workbench:${name}`;
            const handler = (event: Event) =>
              listener((event as CustomEvent<unknown>).detail);
            window.addEventListener(domName, handler);
            return () => window.removeEventListener(domName, handler);
          }
          return this.on(name, listener);
        },
      },
      format: {
        time: (iso) => {
          const date = new Date(iso);
          if (Number.isNaN(date.getTime())) return "—";
          return date.toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          });
        },
        duration: (ms) => {
          if (!Number.isFinite(ms) || ms < 0) return "—";
          if (ms < 1000) return `${Math.round(ms)}ms`;
          if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
          return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
        },
      },
      // The same modules the host itself renders with. Handing them over means a
      // React plugin is a few hundred bytes instead of a second copy of React.
      // `main.tsx` puts them on globalThis for the dsh bundle (which calls
      // `require("react")` before it has any object from us); this is the
      // documented way to reach them from a plugin that does get an api object.
      react: (globalThis as { __wanderReact?: PluginUiApi["react"] }).__wanderReact,
    };
  }
}
