import { createHash } from "node:crypto";
import { existsSync, readFileSync, watch, writeFileSync } from "node:fs";
import { nextOverlayState } from "./overlay-toggle";
import { archiveImports, readImport } from "./import-drop";
// The plugin owns this store, but the validator it uses is a plain module —
// reusing it here is what keeps the import path and the settings page agreeing.
import { normalizeProvider } from "../../../../plugins/builtin/providers/provider-spec.mjs";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { homedir } from "node:os";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  nativeImage,
  Notification,
  shell,
  type WebContents,
} from "electron";
import {
  discoverNativePiResources,
  dshHome,
  fetchDshMarketPackages,
  checkSkillMarketUpdates,
  forgetInstalledMarketSkill,
  getInstalledMarketSkill,
  mergeDshMcp,
  harnessSnapshot,
  HARNESS_PACKAGES,
  installHarnessPackage,
  installSkillFromMarket,
  isPlaceholderModel,
  startupModel,
  listInstalledMarketSkills,
  loadDshMarketIndex,
  PiEngine,
  queryDshMarket,
  readHarnessDisabled,
  removeHarnessPackage,
  sameMarketSkill,
  scanGhosttyThemes,
  createDshCredentialsService,
  createDshHostContext,
  createDshSettingsService,
  createDshSystemPromptService,
  scanDsh,
  startDshWebServer,
  searchSkillsMarket,
  saveInstalledMarketSkill,
  stageDshPlugin,
  uniqueSkillKey,
  writeHarnessDisabled,
  type DshImportResult,
  type DshImportItem,
  type DshImportSelection,
  type DshScanReport,
  type MarketIndex,
  type PiEngineState,
  type PiUiEvent,
  type PromptInput,
} from "@wanderpilot/pi-bridge";
import { referencedArtifacts } from "@wanderpilot/plugin-api/artifact-refs";
import { PluginHost } from "@wanderpilot/plugin-host";
import {
  applyNetworkEnvironment,
  inspectRuntimeCached,
  preparedRuntimePaths,
  probeRegistries,
} from "./runtime";
import { ensureMcpFileCredentialStore } from "./mcp-credentials";
import { resolveInside } from "./platform";
import { createSecretStore, type SecretStore } from "./secrets";
import type {
  AgentCapabilities,
  ApprovalDecision,
  ApprovalRequest,
  ArtifactEntry,
  ArtifactSource,
  Automation,
  AutomationInput,
  CaptureRect,
  CatalogEntry,
  PluginCompletionRequest,
  PluginCompletionResult,
  CommandResult,
  CommandSnapshot,
  DshMarketQuery,
  SkillMarketInstallInput,
  FilePreview,
  FileTreeEntry,
  Locale,
  LocalePreference,
  McpServerInput,
  MemoryAddInput,
  MemoryInjection,
  MemoryInstructionFile,
  MemoryScope,
  MemoryUpdateInput,
  HarnessSnapshot,
  PluginLogEntry,
  PluginSnapshot,
  PluginMainContext,
  PromptImage,
  ProviderImportSource,
  ReplyLanguage,
  PickFileInput,
  SaveBinaryFileInput,
  SaveTextFileInput,
  SearchResults,
  SessionChange,
  SessionSummary,
  SubagentRun,
  SubmoduleAddOptions,
  TurnFileSummary,
  WorkspaceSnapshot,
  WorkspaceState,
  WorkbenchSnapshot,
  WorkbenchTheme,
  WorktreeAddOptions,
  WorktreeInfo,
  WorktreeResult,
} from "@wanderpilot/plugin-api";
import {
  EMERGENCY_THEME,
  isApiVersionCompatible,
  isNewerVersion,
  matchGlob,
  PLUGIN_API_VERSION,
  resolveLocale,
  satisfiesVersion,
  storedLocalePreference,
} from "@wanderpilot/plugin-api";
import type { BootstrapPayload, UiPromptRequest, WorkbenchEvent } from "../shared/ipc";
import { collectWorkspacePaths } from "./workspace-tree";
import { buildProjects, type ProjectRow } from "./workspace";
import { checkForUpdate, type UpdateStatus } from "./updates";
import { scanProviderImports } from "./provider-import";
import {
  catalogDownloadPath,
  downloadEntryZip,
  fetchCatalog,
  isRemoteEntry,
  readCatalog,
  type CatalogSourceEntry,
} from "./catalog";
import { Diagnostics } from "./diagnostics";
import { GitService } from "./git";
import { externalTarget } from "./external";
import { summarizeMcpServers } from "./mcp-config";
import { mcpDefaultsEnabled, seedDefaultMcpServers } from "./mcp-defaults";
import { TerminalService } from "./terminal";
import { BrowserService } from "./browser";
import { shouldNotifyTurnEnd, turnEndNotification } from "./notifications";
import { searchFiles, searchSessions } from "./search";
import { SessionRuntime } from "./session-runtime";
import { editability, isStale, MAX_EDIT_BYTES } from "./file-edit";
import { renderSessionMarkdown } from "./session-export";
import { duplicateBinding, normalizeBinding } from "./shortcuts";
import {
  forgetWorkspace,
  pruneWorkspaces,
  rememberWorkspace,
  resolveStartupWorkspace,
} from "./workspace";
import { resolveRestoreSession } from "./session-restore";
import { sanitizeDrafts } from "./drafts";
import { findConflicts } from "./conflict";
import { AutomationService } from "./automations";
import { artifactEntry, mergeArtifactSource } from "./artifacts";
import { MEDIA_MIME } from "./protocol";
import { MemoryStore } from "./memory";
import { discoverProjectScripts } from "./scripts";
import { createUtilityPluginWorker } from "./plugin-worker-host";
import { authorizeOAuth } from "./plugin-oauth";
import { UsageService } from "./usage";
import {
  buildExtractionPrompt,
  buildMemoryDigest,
  lastAssistantId,
  MEMORY_EXTRACTION_SYSTEM,
  parseMemoryCandidates,
} from "./memory-extract";

interface AppSettings {
  language?: LocalePreference;
  /** Model reply language; independent from the interface language. */
  replyLanguage?: ReplyLanguage;
  themeId?: string;
  /** User-picked interface font family; empty means the theme's own stack. */
  uiFont?: string;
  /** Explorer tree: show dot-entries and honour .gitignore. */
  fileTree?: { showHidden?: boolean; respectGitignore?: boolean };
  model?: { provider: string; id: string };
  /**
   * Thinking level the composer last picked.
   *
   * Stored per installation, not per session: it describes how this person wants
   * the models to answer, which does not change when they open a different
   * conversation. Without it the level fell back to `off` on every launch and after
   * every reinstall.
   */
  thinking?: string;
  terminal?: { fontFamily?: string; fontSize?: number };
  disabledSkills?: string[];
  notifications?: { enabled?: boolean; onlyWhenUnfocused?: boolean };
  shortcuts?: Record<string, string>;
  /**
   * Whether a keystroke may stop the running turn.
   *
   * Off by default: the stop button is right there, and a shortcut that ends a
   * turn is easy to trigger by accident — Escape used to do it, which also made
   * dismissing a panel kill the run. People who want the terminal habit can opt in.
   */
  stopShortcut?: boolean;
  recentWorkspaces?: string[];
  /** Alternate dsh home for the experimental importer; empty uses DSH_HOME. */
  dshHome?: string;
  /**
   * Package registries and the proxy used when the agent downloads things.
   * Empty strings mean "use the tool's own default", so an untouched profile
   * behaves exactly as before this existed.
   */
  network?: {
    pythonIndex?: string;
    npmRegistry?: string;
    /** `system` inherits the launch environment, `custom` uses `proxy`. */
    proxyMode?: "none" | "system" | "custom";
    proxy?: string;
  };
  /**
   * Where to look for plugin packages beyond the ones that ship with the app.
   *
   * One URL, not a list: two catalogs that disagree about the same plugin id is a
   * question the UI has no answer for, and an ordered list would make the answer
   * "whichever is first", which is invisible to the reader. A single registry can
   * still be republished at will.
   *
   * Empty means "bundled only" — the default, so an untouched profile never
   * reaches the network.
   */
  marketUrl?: string;
  /** Display names for project rows; the folder on disk is never renamed. */
  projectAliases?: Record<string, string>;
  lastWorkspace?: string;
  lastSessionId?: string;
  /** Last conversation viewed in each workspace, used when switching back. */
  lastSessionByWorkspace?: Record<string, string>;
  layout?: {
    sidebarWidth?: number;
    inspectorWidth?: number;
    panel?: string;
    sidebarCollapsed?: boolean;
    railVisible?: boolean;
    sidebarVisible?: boolean;
    inspectorVisible?: boolean;
    statusbarVisible?: boolean;
    islands?: boolean;
  };
  drafts?: Record<string, string>;
  /** Folder of the last Markdown export, reused as the dialog default. */
  exportDir?: string;
  memory?: { global?: boolean; project?: boolean; autoCapture?: boolean };
  /** Bundled MCP servers this profile has already been offered. */
  seededMcpServers?: string[];
}

interface SessionMeta {
  pinned: string[];
  archived: string[];
  /**
   * 每个会话接入了哪些工作台。
   *
   * `{ "<sessionId>": ["gis"] }`。没记录的会话 = 一个都没接，模型只看得到
   * 通用工具（文件读写、插件管理）。
   *
   * 存这里而不是存 session 自己的 jsonl：那是 pi 的格式，往里塞我们的字段
   * 会跟它的版本升级打架。而「接了什么」是宿主的概念。
   */
  toolkits: Record<string, string[]>;
}

export interface WorkbenchCoreOptions {
  projectRoot: string;
  appDataDir: string;
  cwd: string;
  builtinPluginsDir: string;
  /**
   * 开发模式下额外从源码加载的插件目录。
   *
   * `plugins/market/*` 平时要走「打包成 zip → 安装 → 解压到 appDataDir」，
   * 每改一行都得重来一遍。开了这个之后它们跟 builtin 一样直接读源码 ——
   * 改完（重新构建 dist）刷新就生效。
   *
   * 生产环境不传，行为完全不变。
   */
  devPluginDirs?: string[];
  /** `app.isPackaged`; a shipped build hides internal plugin/extension plumbing. */
  packaged?: boolean;
  /** Path to the utility-process bootstrap for installed plugins. */
  pluginWorkerPath?: string;
  appVersion: string;
  includeNative?: boolean;
  /** Lets the shell rebuild native chrome (menus) when the language changes. */
  onLanguageChange?: (language: LocalePreference) => void;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);
/**
 * Media the preview streams through `wander-media` instead of inlining as a data
 * URL: a video can be hundreds of megabytes, and seeking needs Range requests.
 * Both sets derive from the protocol's MIME table so the two cannot drift.
 */
const MEDIA_EXTENSIONS = new Set(Object.keys(MEDIA_MIME));
const MEDIA_VIDEO_EXTENSIONS = new Set(
  Object.entries(MEDIA_MIME)
    .filter(([, type]) => type.startsWith("video/"))
    .map(([extension]) => extension),
);
const TEXT_EXTENSIONS = new Set([
  ".md",
  ".mdx",
  ".txt",
  ".json",
  ".jsonl",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".css",
  ".scss",
  ".html",
  ".yml",
  ".yaml",
  ".toml",
  ".xml",
  ".sh",
  ".zsh",
  ".py",
  ".rs",
  ".go",
  ".sql",
  ".graphql",
  ".csv",
]);
const IGNORED_DIRS = new Set(["node_modules", ".git", "out", "dist", "release", ".deploy"]);
/** Idle background engines keep their Pi session warm this long before disposal. */
const BACKGROUND_ENGINE_TTL = 30 * 60_000;

/** The store key the providers plugin owns. */
const PROVIDERS_PLUGIN = "builtin.providers";
const MEMORY_CAPTURE_DELAY = Number(process.env.WANDERPILOT_MEMORY_DELAY_MS ?? 15_000);

export class WorkbenchCore {
  private readonly options: WorkbenchCoreOptions;
  private window?: BrowserWindow;
  private host!: PluginHost;
  private engine!: PiEngine;
  private usageService?: UsageService;
  /** Lazily scanned Ghostty palettes, shared by the appearance gallery. */
  private ghosttyCatalog?: WorkbenchTheme[];
  /** Memoised dsh host services; see dshHostServices(). */
  private dshHostCache?: NonNullable<PluginMainContext["dshHost"]>;
  /** The shared loopback listener, once it has bound. */
  private dshServer?: Awaited<ReturnType<typeof startDshWebServer>>;
  /** Prompt contributions registered by dsh host plugins. */
  private dshPrompts?: ReturnType<typeof createDshSystemPromptService>;
  /**
   * One engine per live conversation. Switching sessions only moves the active
   * pointer, so a background turn keeps streaming instead of being disposed.
   */
  private readonly runtime = new SessionRuntime<PiEngine>();
  private readonly starting = new Set<PiEngine>();
  private readonly engineStatus = new WeakMap<PiEngine, PiEngineState["status"]>();
  private readonly runningSince = new WeakMap<PiEngine, number>();
  private readonly conflictNotices = new Map<string, number>();
  /** Kept alive until dismissed so the click handler is not collected. */
  private readonly notifications = new Set<Notification>();
  /** Progress cards opened by plugins, keyed by card id. */
  private readonly pluginProgress = new Map<string, { cancel?: () => void }>();
  /** Live workspace watchers; dropped when the workspace changes. */
  private readonly pluginWatchers = new Set<() => void>();
  private readonly idleTimers = new Map<PiEngine, NodeJS.Timeout>();
  private git: GitService;
  private terminal: TerminalService;
  private readonly browser: BrowserService;
  private readonly memory: MemoryStore;
  readonly diagnostics: Diagnostics;
  private secrets!: SecretStore;
  private automations!: AutomationService;
  private settings: AppSettings = {};
  private sessionMeta: SessionMeta = { pinned: [], archived: [], toolkits: {} };
  private overlayId?: string;
  /**
   * True only while `setModel` is applying a picker choice.
   *
   * The engine also reports models it selected on its own; persisting those
   * would let a temporary fallback (Bedrock, because a provider has not
   * registered yet) become the user's saved default.
   */
  private modelChosenByUser = false;
  private overlaySection?: string;
  private artifactsBySession = new Map<
    string,
    Map<string, { source: ArtifactSource; at: number }>
  >();
  private readonly thumbnails = new Map<string, { modified: number; dataUrl?: string }>();
  private stateTimer?: NodeJS.Timeout;
  private initializing = true;
  private initError?: string;
  /** Last update check, reused for a minute so repeated calls share one request. */
  private updateStatus?: UpdateStatus;
  private readonly pendingApprovals = new Map<
    string,
    (decision: ApprovalDecision) => void
  >();
  private readonly pendingPrompts = new Map<string, (value: string | undefined) => void>();
  private readonly memoryTimers = new Map<PiEngine, NodeJS.Timeout>();
  private readonly memoryExtracted = new WeakMap<PiEngine, string>();
  private readonly memoryExtracting = new Set<PiEngine>();
  /** Last fetched market index, reused by search and multi-select downloads. */
  private marketIndex?: MarketIndex;
  /** Market packages fetched but not imported yet, keyed by importer item id. */
  private readonly marketItems = new Map<string, DshImportItem>();

  constructor(options: WorkbenchCoreOptions, diagnostics?: Diagnostics) {
    this.options = options;
    // Injected so the instance that caught startup errors is the one the panel
    // reads — creating a second one here would split the log in two.
    this.diagnostics =
      diagnostics ??
      new Diagnostics({ dir: join(options.appDataDir, ".."), version: "0.0.0" });
    this.git = new GitService(options.cwd);
    this.terminal = this.createTerminal(options.cwd);
    this.browser = new BrowserService(options.cwd, options.appDataDir);
    this.memory = new MemoryStore(join(options.appDataDir, "memory"));
  }

  private createTerminal(cwd: string): TerminalService {
    return new TerminalService(
      cwd,
      (id, chunk, stream) => this.send({ type: "terminal", id, chunk, stream }),
      (run) => this.send({ type: "terminal", id: run.id, run }),
      undefined,
      (id, data) => this.send({ type: "terminal-data", sessionId: id, data }),
      (session) => this.send({ type: "terminal-session", session }),
    );
  }

  attachWindow(window: BrowserWindow): void {
    this.window = window;
  }

  attachBrowserGuest(contents: WebContents): void {
    this.browser.registerGuest(contents);
  }

  async initialize(): Promise<void> {
    await mkdir(this.options.appDataDir, { recursive: true });
    await mkdir(join(this.options.appDataDir, "agent"), { recursive: true });
    await mkdir(join(this.options.appDataDir, "plugins"), { recursive: true });
    this.secrets = createSecretStore({
      file: join(this.options.appDataDir, "secrets.json"),
      // The app never touches the login keychain: unsigned/ad-hoc builds would
      // re-prompt on every rebuild, and recipients read that as a red flag. The
      // 0600 profile file is the same protection level as provider keys.
      cipher: {
        available: () => false,
        encrypt: () => {
          throw new Error("The OS keychain is disabled.");
        },
        decrypt: () => {
          throw new Error("The OS keychain is disabled.");
        },
      },
    });
    // Must run before any engine spawns an MCP server: the adapter reads this
    // env var when it opens its credential store.
    await ensureMcpFileCredentialStore({
      profileDir: join(this.options.appDataDir, "agent"),
      secrets: this.secrets,
    });
    this.settings = await this.readSettings();
    // Registries and proxy must be in place before the first `bash` runs, which
    // is well after `prepareRuntimePaths` — the profile is not loaded yet at
    // that point.
    applyNetworkEnvironment(this.settings.network);
    const seededMcp = await seedDefaultMcpServers({
      profileDir: join(this.options.appDataDir, "agent"),
      settings: this.settings,
      enabled: mcpDefaultsEnabled(),
    });
    if (seededMcp.changed) {
      this.settings = seededMcp.settings;
      await this.writeSettings();
    }
    this.sessionMeta = await this.readSessionMeta();
    this.automations = new AutomationService({
      file: join(this.options.appDataDir, "automations.json"),
      currentWorkspace: () => this.options.cwd,
      isBusy: () => this.runtime.runningIds().size > 0,
      run: (automation) => this.engine.runAutomation(automation),
      onChange: (list) =>
        this.send({ type: "ui-event", name: "automations", payload: list }),
      notify: (message, tone) =>
        this.send({ type: "toast", message, tone: tone ?? "info" }),
    });

    const startup = resolveStartupWorkspace({
      envCwd: process.env.WANDERPILOT_CWD,
      saved: this.settings.lastWorkspace,
      fallback: this.options.cwd,
    });
    if (resolve(startup) !== resolve(this.options.cwd)) {
      this.options.cwd = startup;
      this.git = new GitService(startup);
      this.terminal.dispose();
      this.terminal = this.createTerminal(startup);
    }
    this.settings.lastWorkspace = startup;
    this.settings.recentWorkspaces = rememberWorkspace(
      pruneWorkspaces(this.settings.recentWorkspaces),
      startup,
      { promote: false },
    );
    await this.writeSettings();

    const native = await discoverNativePiResources({
      cwd: this.options.cwd,
      profileDir: join(this.options.appDataDir, "agent"),
      includeNative: this.options.includeNative,
    });
    // Ghostty palettes live outside the app; only the stored one is registered
    // at boot so the snapshot stays small and the gallery can scan lazily.
    const restoredGhostty =
      typeof this.settings.themeId === "string" && this.settings.themeId.startsWith("ghostty-")
        ? (await scanGhosttyThemes()).find((theme) => theme.id === this.settings.themeId)
        : undefined;

    this.host = new PluginHost({
      builtinDir: this.options.builtinPluginsDir,
      devDirs: this.options.devPluginDirs,
      userDir: join(this.options.appDataDir, "plugins"),
      statePath: join(this.options.appDataDir, "plugin-state.json"),
      cwd: this.options.cwd,
      appVersion: this.options.appVersion,
      // `getSettings()` reports "en" when nothing is stored, so the host must
      // resolve the same default or plugin manifests would drift from the UI.
      locale: resolveLocale(storedLocalePreference(this.settings.language), app.getLocale()),
      nativeThemes: restoredGhostty ? [...native.themes, restoredGhostty] : native.themes,
      createWorker: this.options.pluginWorkerPath
        ? (options) =>
            createUtilityPluginWorker({
              ...options,
              workerPath: this.options.pluginWorkerPath!,
            })
        : undefined,
      services: {
        workspace: {
          state: async () => this.workspaceState(),
          snapshot: async () => this.workspaceSnapshot(),
          switch: async (path) => this.switchWorkspace(path),
          pick: async () => this.pickWorkspace(),
          projects: async () => this.listProjects(),
          remove: async (path) => this.removeProject(path),
          setAlias: async (path, alias) => this.setProjectAlias(path, alias),
          sessions: async (path) => this.listProjectSessions(path),
          openSession: async (path, id) => this.openProjectSession(path, id),
          newSession: async (path) => this.newProjectSession(path),
          worktree: async (name) => this.createWorktree(name),
          worktrees: async () => this.git.listWorktrees(),
          removeWorktree: async (path) => this.removeWorktree(path),
        },
        files: {
          list: async (path) => this.listFiles(path),
          tree: async () => this.listTree(),
          read: async (path) => this.readFile(path),
          open: async (path, line) => this.openFile(path, line),
          write: async (path, content, expectedModified) =>
            this.saveFile(path, content, expectedModified),
          recent: async () => this.recentArtifacts(),
          artifacts: async () => this.listArtifacts(),
          thumbnail: async (path) => this.artifactThumbnail(path),
          revert: async (path) => this.revertChange(path),
          revertHunk: async (path, index) => this.revertHunk(path, index),
          rename: async (path, name) => this.renameFile(path, name),
          remove: async (path) => this.deleteFile(path),
          reveal: async (path) => this.revealFile(path),
          saveCopy: async (path) => this.saveFileCopy(path),
          openExternal: async (path) => this.openFileExternal(path),
        },
        search: {
          query: async (query) => this.search(query),
        },
        git: {
          status: () => this.git.status(),
          diff: (path, staged) => this.git.diff(path, staged),
          stage: (paths) => this.git.stage(paths),
          unstage: (paths) => this.git.unstage(paths),
          commit: (message) => this.git.commit(message),
          log: (limit) => this.git.log(limit),
          commitDetail: (ref) => this.git.commitDetail(ref),
          init: () => this.git.init(),
          branches: () => this.git.branches(),
          worktrees: () => this.git.listWorktrees(),
          addWorktree: (options) => this.gitAddWorktree(options),
          removeWorktree: (path, force) => this.removeWorktree(path, force),
          pruneWorktrees: () => this.git.pruneWorktrees(),
          submodules: () => this.git.listSubmodules(),
          updateSubmodules: (paths) => this.git.updateSubmodules(paths),
          updateSubmodulesRemote: (paths) => this.git.updateSubmodulesRemote(paths),
          addSubmodule: (options) => this.git.addSubmodule(options),
          syncSubmodules: () => this.git.syncSubmodules(),
        },
        terminal: {
          run: async (command) => this.terminal.run(command),
          stop: async (id) => this.terminal.stop(id),
          list: async () => this.terminal.list(),
          sessionStatus: async () => this.terminal.sessionStatus(),
          sessions: async () => this.terminal.sessionsList(),
          createSession: async () => this.terminal.createSession(),
          selectSession: async (id) => this.terminal.selectSession(id),
          startSession: async () => this.terminal.startSession(),
          writeSession: async (data, id) => this.terminal.writeSession(data, id),
          resizeSession: async (cols, rows, id) => this.terminal.resizeSession(cols, rows, id),
          stopSession: async (id) => this.terminal.stopSession(id),
          closeSession: async (id) => this.terminal.closeSession(id),
          restartSession: async (id) => this.terminal.restartSession(id),
        },
        diagnostics: {
          list: async () => this.diagnostics.snapshot(),
          report: async () => this.diagnostics.buildReport(),
          export: async () => this.diagnostics.writeReport(),
          clear: async () => this.diagnostics.clear(),
          record: async (input) => {
            this.diagnostics.record({ ...input, source: "plugin" });
          },
        },
        browser: {
          tabs: async () => this.browser.tabsList(),
          bindTab: async (tabId, guestId) => this.browser.bindTab(tabId, guestId),
          unbindTab: async (tabId) => this.browser.unbindTab(tabId),
          selectTab: async (tabId) => this.browser.selectTab(tabId),
          status: async (tabId) => this.browser.status(tabId),
          navigate: async (url, tabId) => this.browser.navigate(url, tabId),
          cdp: async (method, params, tabId) => this.browser.cdp(method, params, tabId),
          evaluate: async (expression, tabId) => this.browser.evaluate(expression, tabId),
          click: async (selector, tabId) => this.browser.click(selector, tabId),
          type: async (text, selector, tabId) => this.browser.type(text, selector, tabId),
          snapshot: async (limit, tabId) => this.browser.snapshot(limit, tabId),
          screenshot: async (tabId) => this.browser.screenshot(tabId),
          captureImage: async (tabId, rect) => this.browser.captureImage(tabId, rect),
          openDevTools: async (tabId) => this.browser.openDevTools(tabId),
          closeDevTools: async (tabId) => this.browser.closeDevTools(tabId),
        },
        sessions: {
          activeId: async () => this.engine?.getState().sessionId,
          create: async () =>
            (await this.createSession()).find((session) => session.active)?.id ?? "",
          select: async (id) => {
            await this.selectSession(id);
          },
          rename: async (id, name) => {
            await this.renameSession(id, name);
          },
          remove: async (id) => {
            await this.deleteSession(id);
          },
          setPinned: async (id, pinned) => this.setSessionPinned(id, pinned),
          setArchived: async (id, archived) => this.setSessionArchived(id, archived),
          export: async (id) => this.exportSession(id),
          checkpoints: async () => this.engine.listCheckpoints(),
          rewind: async (entryId) => {
            const text = await this.engine.rewind(entryId);
            this.syncRecentFromTranscript();
            return text;
          },
          fork: async (entryId) => this.engine.fork(entryId),
        },
        memory: {
          list: async () => this.memorySnapshot(),
          projects: async () => this.memoryProjects(),
          instructions: async () => this.memoryInstructions(),
          createInstruction: async (scope) => this.memoryCreateInstruction(scope),
          add: async (input, projectPath) => this.memoryAdd(input, projectPath),
          update: async (scope, id, patch, projectPath) =>
            this.memoryUpdate(scope, id, patch, projectPath),
          remove: async (scope, id, projectPath) => this.memoryRemove(scope, id, projectPath),
          clear: async (scope, projectPath) => this.memoryClear(scope, projectPath),
          setEnabled: async (scope, enabled) => this.memorySetEnabled(scope, enabled),
          setAutoCapture: async (enabled) => this.memorySetAutoCapture(enabled),
        },
        runtime: {
          inspect: async () => {
            const paths = preparedRuntimePaths();
            return paths ? inspectRuntimeCached(paths.bundledDir) : { tools: [], bundledDir: "" };
          },
          probe: async (input) => {
            const value = (input ?? {}) as { python?: unknown; npm?: unknown };
            const list = (candidate: unknown): string[] =>
              Array.isArray(candidate)
                ? candidate.filter((item): item is string => typeof item === "string")
                : [];
            return probeRegistries({ python: list(value.python), npm: list(value.npm) });
          },
        },
        harness: {
          list: async () => this.harnessList(),
          setEnabled: async (id, enabled) => this.harnessSetEnabled(id, enabled),
          install: async (source) => this.harnessInstall(source),
          remove: async (id) => this.harnessRemove(id),
        },
        dshImport: {
          scan: async (options) => this.dshImportScan(options),
          pickHome: async () => this.dshImportPickHome(),
          market: async (query) => this.dshImportMarket(query),
          fetchMarket: async (names) => this.dshImportFetchMarket(names),
          import: async (selection) => this.dshImportApply(selection),
        },
        skillMarket: {
          search: async (query, limit) => searchSkillsMarket(query, limit),
          install: async (input) => this.skillMarketInstall(input),
          installed: async () => this.skillMarketInstalled(),
          checkUpdates: async () => this.skillMarketCheckUpdates(),
          update: async (path) => this.skillMarketUpdate(path),
          remove: async (path) => this.skillMarketRemove(path),
        },
        processes: {
          list: async () => (await this.engine?.listProcesses()) ?? [],
          output: async (id, tailLines) => (await this.engine?.processOutput(id, tailLines)) ?? [],
          start: async (name, command, cwd) =>
            (await this.engine?.startProcess(name, command, cwd)) ?? {
              ok: false,
              error: "No active session",
            },
          kill: async (id) =>
            (await this.engine?.killProcess(id)) ?? { ok: false, error: "No active session" },
          clear: async () => (await this.engine?.clearProcesses()) ?? 0,
        },
        scripts: {
          list: async () => discoverProjectScripts(this.options.cwd),
        },
        agent: {
          prompt: async (text) => this.engine.prompt(text),
          abort: async () => this.engine.abort(),
          complete: async (pluginId, request) => this.complete(pluginId, request),
          context: async () => this.engine.contextInfo(),
          compact: async (instructions) => this.engine.compact(instructions),
          setThinking: async (level) => this.engine.setThinkingLevel(level),
          toolkits: async () => this.agentToolkits(),
          setToolkits: async (toolkits) => this.agentSetToolkits(toolkits),
          skills: async () => this.engine.listSkills(),
          skillFile: async (baseDir) => this.engine.readSkillFile(baseDir),
          refreshModels: async () => this.refreshModels(),
          setSkillEnabled: async (baseDir, enabled) => {
            const skills = await this.engine.setSkillEnabled(baseDir, enabled);
            this.settings.disabledSkills = skills
              .filter((skill) => !skill.enabled)
              .map((skill) => skill.baseDir);
            await this.writeSettings();
            return skills;
          },
          // The engine is created after `host.initialize()`, so a plugin that
          // probes providers on activation can arrive first — onboarding does
          // exactly that on a timer. Answering with an empty list is honest:
          // nothing is registered yet. Throwing here only produced a startup
          // error in the log with no user-visible effect.
          providers: async () => this.engine?.listProviders() ?? [],
          /**
           * Whether the agent engine exists yet.
           *
           * `providers()` cannot distinguish "no engine" from "no provider": it
           * answers `[]` for both, which is why the first-run guide could only
           * guess by polling for twenty seconds. With this, a probe is either a
           * settled answer or an early one, and the caller can wait on the boot
           * instead of on a clock.
           */
          ready: () => Boolean(this.engine),
          providerImports: async (sources) => this.scanProviderImports(sources),
          mcpServers: async () => this.engine.listMcpServers(),
          saveMcpServer: async (server) => this.engine.saveMcpServer(server),
          saveMcpServerJson: async (json) => this.engine.saveMcpServerJson(json),
          removeMcpServer: async (name) => this.engine.removeMcpServer(name),
          subagents: async () => this.engine.getSubagents(),
          subagentChat: async (id) => this.engine.subagentChat(id),
          delegate: async (input, onUpdate) => this.engine.delegate(input, onUpdate),
        },
        automations: {
          list: async () => this.automations.list(),
          create: async (input) => this.automations.create(input),
          update: async (id, patch) => this.automations.update(id, patch),
          remove: async (id) => this.automations.remove(id),
          runNow: async (id) => this.automations.runNow(id),
        },
        secrets: {
          read: async (pluginId, key) => this.secrets.read(pluginId, key),
          write: async (pluginId, key, value) => this.secrets.write(pluginId, key, value),
          remove: async (pluginId, key) => this.secrets.remove(pluginId, key),
          keys: async (pluginId) => this.secrets.keys(pluginId),
        },
        auth: {
          oauth: (options) => authorizeOAuth(options),
        },
        // A dsh plugin's host half answers HTTP for its own client half. One
        // loopback listener serves all of them; this is where it comes from.
        // Without it half the market renders and every request fails with
        // ERR_FILE_NOT_FOUND, which reads as "installed but broken".
        dshHost: this.dshHostServices(),
        progress: {
          open: (pluginId, options) => {
            const id = randomUUID();
            this.pluginProgress.set(id, {});
            this.send({
              type: "plugin-progress",
              id,
              pluginId,
              title: options.title,
              message: options.message,
              percent: 0,
              cancellable: options.cancellable === true,
            });
            return id;
          },
          report: (id, message, percent) => {
            if (!this.pluginProgress.has(id)) return;
            this.send({ type: "plugin-progress", id, message, percent });
          },
          close: (id) => {
            if (!this.pluginProgress.delete(id)) return;
            this.send({ type: "plugin-progress", id, close: true });
          },
          onCancel: (id, cancel) => {
            const card = this.pluginProgress.get(id);
            if (card) card.cancel = cancel;
          },
        },
        watch: (patterns, listener) => this.watchWorkspace(patterns, listener),
        notify: (message, tone, actions) =>
          this.send({ type: "toast", message, tone: tone ?? "info", actions }),
        prompt: {
          pick: (items, options) =>
            this.showPrompt({
              kind: "pick",
              title: options?.title,
              placeholder: options?.placeholder,
              items,
            }),
          input: (options) =>
            this.showPrompt({
              kind: "input",
              title: options?.title,
              message: options?.message,
              placeholder: options?.placeholder,
              value: options?.value,
              password: options?.password,
            }),
          confirm: (options) => this.confirmPrompt(options),
        },
        clipboard: {
          writeText: (text) => clipboard.writeText(text),
          readText: () => clipboard.readText(),
          writeImageBytes: async (dataUrl: string) => {
            // `data:image/png;base64,….` — createFromDataURL takes the whole
            // string, so nothing is re-encoded on the way through.
            if (!dataUrl.startsWith("data:image/")) return false;
            const image = nativeImage.createFromDataURL(dataUrl);
            if (image.isEmpty()) return false;
            clipboard.writeImage(image);
            return true;
          },
        },
        showOverlay: (id, section) => {
          this.overlayId = id;
          this.overlaySection = section;
          this.send({ type: "overlay", id, section });
        },
        closeOverlay: () => {
          this.overlayId = undefined;
          this.overlaySection = undefined;
          this.send({ type: "overlay", close: true });
        },
      },
    });

    this.host.on("changed", () => {
      this.send({ type: "plugins", plugins: this.host.list() });
      this.scheduleState();
    });
    this.host.on("themes", () => {
      this.send({ type: "theme", theme: this.host.themes.getActive() });
      this.scheduleState();
    });
    this.host.on("overlay", ({ id, section, close, repeatable }) => {
      // A repeat request for the overlay that is already open dismisses it: a
      // status-bar button like the token chip has to be able to close itself.
      const current = { id: this.overlayId, section: this.overlaySection };
      const next = nextOverlayState(current, { id, section, close, repeatable });
      this.overlayId = next.id;
      this.overlaySection = next.section;
      this.send(next.id ? { type: "overlay", id: next.id, section: next.section } : { type: "overlay", close: true });
    });
    this.host.on("data", ({ pluginId, data }) =>
      this.send({ type: "plugin-data", pluginId, data }),
    );
    this.host.on("ui-event", ({ name, payload }) =>
      this.send({ type: "ui-event", name, payload }),
    );
    this.host.on("agent-changed", () => {
      if (!this.engine) return;
      void Promise.all(
        this.runtime.list().map((engine) => engine.syncPluginContributions()),
      ).then(() => {
        this.send({ type: "agent" });
        this.scheduleState();
      });
    });

    await this.host.initialize();

    // Another agent may have dropped provider config for us (the onboarding guide
    // hands the person a prompt that writes it). Do it here rather than inside the
    // providers plugin: `activate()` runs before the host store it would have to
    // touch is settled, and a failure there is silent — the file never moves.
    await this.applyProviderImport();

    let booted: PiEngine | undefined;
    try {
      // Capture before initialize: the fresh session Pi creates emits a state
      // event that would otherwise overwrite the id we want to restore.
      const savedSessionId = this.settings.lastSessionId;
      booted = await this.bootEngine();
      this.activateEngine(booted);
      const restore = resolveRestoreSession(savedSessionId, await this.listSessions());
      if (restore && restore !== booted.getState().sessionId) {
        const restored = await this.bootEngine(restore);
        this.activateEngine(restored);
        this.runtime.detach(booted);
        await booted.dispose();
      }
    } catch (error) {
      this.initError = error instanceof Error ? error.message : String(error);
      console.error("[workbench] Pi engine failed to initialize", error);
      if (booted) this.activateEngine(booted);
    }
    this.initializing = false;
    await this.automations.initialize();
    this.scheduleState();
  }

  /**
   * The plugin host, plus the one shell-side capability the tools need: raising a
   * plugin's panel. The host owns discovery and lifecycle; the window owns tabs.
   */
  private hostWithPanels(): PluginHost {
    this.host.focusPanel = (pluginId) => {
      const snapshot = this.host.list().find((plugin) => plugin.id === pluginId);
      // Only the inspector holds tabs; a plugin whose UI lives elsewhere (rail,
      // titlebar, chat) has nothing to raise, and saying so would be a lie.
      const panel = snapshot?.contributions.ui.find((entry) => entry.slot === "right.panel");
      if (!panel) return undefined;
      // The renderer listens for `workbench:panel-focus` with `detail.panel` — the
      // same event a file-open or tool focus raises.
      // `ui-event` dispatches `new CustomEvent(name)` verbatim, so the name carries the
      // prefix the listener uses.
      this.send({
        type: "ui-event",
        name: "workbench:panel-focus",
        payload: { panel: panel.id },
      });
      return panel.title ?? panel.id;
    };
    return this.host;
  }

  private createEngine(initialSessionId?: string, lazyRestore = false): PiEngine {
    let engine!: PiEngine;
    engine = new PiEngine({
      cwd: this.options.cwd,
      appDataDir: this.options.appDataDir,
      pluginHost: this.hostWithPanels(),
      replyLanguage: this.replyLocale(),
      includeNative: this.options.includeNative,
      initialSessionId,
      lazyRestore,
      disabledSkills: this.settings.disabledSkills,
      defaultThinking: this.settings.thinking,
      // The model the user last picked is the only honest default: passing
      // `undefined` makes the engine fall back to the first catalog entry, which
      // is whatever provider sorts first, not what this machine uses.
      defaultModel: startupModel(this.settings.model),
      onUiEvent: (event) => this.handleUiEvent(engine, event),
      onState: (state) => this.handleEngineState(engine, state),
      onSessionsChanged: () => {
        // A background engine in another project must not replace the list
        // that belongs to the workspace currently on screen.
        if (resolve(engine.getState().cwd) === resolve(this.options.cwd)) {
          void this.listSessions().then((sessions) => this.send({ type: "sessions", sessions }));
        }
        this.scheduleState();
      },
      onModelChanged: (model) => {
        if (isPlaceholderModel(model) || engine !== this.engine) return;
        // Automatic picks (session restore, catalog fallback while a provider is
        // still registering) must not become the saved preference: doing so is
        // how a momentarily-missing gateway silently rewrote the user's choice.
        if (!this.modelChosenByUser) return;
        this.settings.model = { provider: model.provider, id: model.id };
        void this.writeSettings();
      },
      onChanges: (changes) => {
        if (engine === this.engine) this.send({ type: "changes", changes });
        this.reportConflicts();
      },
      onExtensionDialog: (request) => {
        if (engine !== this.engine) {
          engine.respondToUiRequest(request.id, undefined);
          return;
        }
        this.send({ type: "extension-dialog", request, sessionId: engine.sessionId });
      },
      onExtensionDialogResolved: (id) => {
        this.send({ type: "extension-dialog-resolved", id, sessionId: engine.sessionId });
      },
      onDialogTimedOut: (id, answer) => {
        this.send({ type: "extension-dialog-resolved", id, sessionId: engine.sessionId });
        // Say what happened rather than letting the card vanish. A run that
        // continued on the first option looks identical to one the user
        // answered, which is worse than being told.
        this.send({
          type: "dialog-timeout",
          id,
          sessionId: engine.sessionId,
          answer: typeof answer === "string" ? answer : undefined,
        });
      },
      onApprovalRequest: (request, signal) => this.requestApproval(engine, request, signal),
    });
    return engine;
  }

  /**
   * Warn once per file when two sessions streaming in one folder write the
   * same path during the same turn. Historical edits are ignored, and the
   * notice is throttled so a long tool loop cannot spam the toast.
   */
  private reportConflicts(): void {
    const participants = this.runtime
      .list()
      .map((engine) => {
        const state = engine.getState();
        const since = this.runningSince.get(engine) ?? 0;
        return {
          sessionId: state.sessionId ?? "",
          sessionName: state.sessionName || state.sessionId || "session",
          cwd: resolve(state.cwd),
          running: state.status === "running",
          paths: engine
            .listChanges()
            .filter((change) => change.updatedAt >= since)
            .map((change) => change.relativePath),
        };
      })
      .filter((participant) => participant.sessionId && participant.running);
    if (participants.length < 2) return;
    const now = Date.now();
    for (const conflict of findConflicts(participants, now)) {
      const key = [conflict.path, conflict.sessionId, conflict.otherSessionId].sort().join("|");
      const last = this.conflictNotices.get(key) ?? 0;
      if (now - last < 5 * 60_000) continue;
      this.conflictNotices.set(key, now);
      this.send({ type: "conflict", conflict });
    }
    for (const [key, at] of this.conflictNotices) {
      if (now - at > 10 * 60_000) this.conflictNotices.delete(key);
    }
  }

  /** Boots an engine without letting its startup events reach the renderer. */
  private async bootEngine(initialSessionId?: string, lazyRestore = false): Promise<PiEngine> {
    const engine = this.createEngine(initialSessionId, lazyRestore);
    this.starting.add(engine);
    try {
      await engine.initialize();
      return engine;
    } catch (error) {
      this.runtime.detach(engine);
      await engine.dispose().catch(() => undefined);
      throw error;
    } finally {
      this.starting.delete(engine);
    }
  }

  private activateEngine(engine: PiEngine): void {
    if (this.engine && this.engine !== engine) {
      // A background conversation cannot answer an inline dialog; cancel it
      // instead of leaving that turn blocked forever.
      this.engine.cancelPendingDialogs();
    }
    this.engine = engine;
    this.runtime.activate(engine);
    /*
     * 把这个会话接的工作台告诉引擎。
     *
     * `activateEngine` 是所有「切到某个会话」的唯一入口（新建、打开、恢复、
     * 后台转前台），所以在这里注入一次就够 —— 不必在四个调用点各写一遍。
     *
     * `setSessionToolkits` 同时会更新 live 的工具集，所以已经建好的引擎切回来
     * 时也能立刻拿到正确的清单。
     */
    const sessionId = engine.getState().sessionId;
    engine.setSessionToolkits((sessionId && this.sessionMeta.toolkits[sessionId]) || []);

    this.updateDockBadge();
    const idle = this.idleTimers.get(engine);
    if (idle) {
      clearTimeout(idle);
      this.idleTimers.delete(engine);
    }
    const state = engine.getState();
    this.engineStatus.set(engine, state.status);
    if (state.sessionId) {
      this.settings.lastSessionId = state.sessionId;
      const workspace = resolve(state.cwd || this.options.cwd);
      this.settings.lastSessionByWorkspace = {
        ...this.settings.lastSessionByWorkspace,
        [workspace]: state.sessionId,
      };
      void this.writeSettings();
    }
    this.send({ type: "engine", state });
    if (state.sessionId) {
      this.send({ type: "attention", sessionId: state.sessionId, kind: null });
    }
    this.send({ type: "changes", changes: engine.listChanges() });
    this.syncRecentFromTranscript();
    this.scheduleState();
  }

  /**
   * Sessions with a turn in flight.
   *
   * Used by the quit guard: disposing while a turn runs kills it mid-stream,
   * and the user gets no chance to finish or stop it first.
   */
  runningSessions(): Array<{ sessionId: string; title: string }> {
    const running: Array<{ sessionId: string; title: string }> = [];
    for (const engine of this.runtime.list()) {
      const state = engine.getState();
      if (state.status !== "running" || !state.sessionId) continue;
      running.push({
        sessionId: state.sessionId,
        title: state.sessionName ?? state.sessionId.slice(0, 8),
      });
    }
    return running;
  }

  async dispose(): Promise<void> {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    for (const notification of this.notifications) notification.close();
    this.notifications.clear();
    this.automations?.dispose();
    for (const finish of this.pendingApprovals.values()) finish("deny");
    this.pendingApprovals.clear();
    for (const finish of this.pendingPrompts.values()) finish(undefined);
    this.pendingPrompts.clear();
    for (const timer of this.idleTimers.values()) clearTimeout(timer);
    this.idleTimers.clear();
    this.terminal.dispose();
    this.browser.dispose();
    await Promise.all(this.runtime.list().map((engine) => engine.dispose()));
    // Last, so anything the shutdown path itself logs still reaches disk.
    await this.diagnostics.flush();
    if (this.engine) this.runtime.detach(this.engine);
    await this.host?.destroy();
  }

  workspaceState(): WorkspaceState {
    const recent = pruneWorkspaces(this.settings.recentWorkspaces);
    if (recent.length !== (this.settings.recentWorkspaces?.length ?? 0)) {
      this.settings.recentWorkspaces = recent;
      void this.writeSettings();
    }
    return {
      cwd: this.options.cwd,
      home: this.options.projectRoot,
      recent,
    };
  }

  /** Recent workspaces with per-folder conversation counts for the sidebar list. */
  /**
   * Consume anything another agent dropped in `<dataDir>/import/`.
   *
   * Never overwrites: an id that already exists is skipped and reported. The write
   * goes through `host.setData`, which is the same store the providers plugin owns,
   * and the plugin is asked to re-read it afterwards — so the settings page and this
   * path can never disagree about what is installed.
   */
  private async applyProviderImport(): Promise<void> {
    try {
      const store = (this.host.getData(PROVIDERS_PLUGIN) ?? {}) as {
        version?: number;
        providers?: unknown[];
      };
      const current = Array.isArray(store.providers) ? store.providers : [];
      const existing = current
        .map((entry) => (entry as { id?: unknown })?.id)
        .filter((id): id is string => typeof id === "string");

      const { outcome, providers } = await readImport({
        dataDir: this.options.appDataDir,
        existing,
        // Same gate the settings page runs, so a file that passes here is a file
        // the page would have accepted.
        normalize: (raw) => normalizeProvider(raw),
      });

      if (outcome.changed) {
        await this.host.setData(PROVIDERS_PLUGIN, {
          ...store,
          version: store.version ?? 1,
          providers: [...current, ...providers],
        });
        // The plugin activated against the old store; ask it to re-read so the new
        // providers register before the first engine boots.
        await this.host
          .invokeCommand("providers.reload", "")
          .catch(() => undefined);
        await Promise.all(this.runtime.list().map((engine) => engine.syncPluginContributions()));
        this.send({ type: "plugins", plugins: this.host.list() });
      }

      for (const error of outcome.errors) {
        this.diagnostics.record({ level: "warn", source: "main", message: `provider import: ${error}` });
      }
      await archiveImports(this.options.appDataDir, outcome.files);
    } catch (error) {
      this.diagnostics.record({
        level: "error",
        source: "main",
        message: "provider import failed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async listProjects(): Promise<ProjectRow[]> {
    const recent = this.workspaceState().recent;
    const stats = new Map<string, { sessions: number; latest?: string }>();
    await Promise.all(
      recent.map(async (path) => {
        const sessions = await this.engine?.listWorkspaceSessions(path).catch(() => []);
        if (!sessions?.length) {
          stats.set(resolve(path), { sessions: 0 });
          return;
        }
        const latest = sessions.reduce(
          (newest, session) => (newest && newest > session.modified ? newest : session.modified),
          "",
        );
        stats.set(resolve(path), { sessions: sessions.length, latest: latest || undefined });
      }),
    );
    return buildProjects(recent, stats, this.options.cwd, this.settings.projectAliases);
  }

  /**
   * Everything the session tree needs, captured as one generation.
   *
   * The sidebar used to fetch the cwd, the project rows and the conversation
   * list in parallel; a workspace switch landing between those calls paired the
   * new cwd with the previous folder's sessions. Capturing the cwd and
   * re-checking it before returning guarantees the three fields agree.
   */
  async workspaceSnapshot(): Promise<WorkspaceSnapshot> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const cwd = this.options.cwd;
      const [projects, sessions] = await Promise.all([
        this.listProjects(),
        this.listSessions(),
      ]);
      if (resolve(this.options.cwd) === resolve(cwd)) return { cwd, projects, sessions };
    }
    const cwd = this.options.cwd;
    const [projects, sessions] = await Promise.all([this.listProjects(), this.listSessions()]);
    return { cwd, projects, sessions };
  }

  /**
   * Removes one folder from the project list. Nothing on disk is touched: the
   * folder, its files and its session transcripts stay exactly where they are.
   * Removing the project you are in hops to the next one instead of leaving the
   * list pointing at a folder that no longer has a row.
   */
  async removeProject(path: string): Promise<ProjectRow[]> {
    const target = resolve(path);
    const remaining = forgetWorkspace(
      pruneWorkspaces(this.settings.recentWorkspaces),
      target,
    );
    if (target === resolve(this.options.cwd)) {
      if (remaining.length === 0) {
        throw new Error("Keep at least one project in the list.");
      }
      await this.switchWorkspace(remaining[0]);
    }
    this.settings.recentWorkspaces = forgetWorkspace(
      pruneWorkspaces(this.settings.recentWorkspaces),
      target,
    );
    await this.writeSettings();
    this.send({
      type: "workspace",
      cwd: this.options.cwd,
      recent: this.settings.recentWorkspaces ?? [],
    });
    return this.listProjects();
  }

  /**
   * Stores a display name for a project row. An empty value clears the alias so
   * the row goes back to the folder name; the directory itself is untouched.
   */
  async setProjectAlias(path: string, alias: string): Promise<ProjectRow[]> {
    const target = resolve(path);
    const next = alias.trim();
    const aliases = { ...this.settings.projectAliases };
    if (next) aliases[target] = next;
    else delete aliases[target];
    this.settings.projectAliases = Object.keys(aliases).length > 0 ? aliases : undefined;
    await this.writeSettings();
    this.send({
      type: "workspace",
      cwd: this.options.cwd,
      recent: this.settings.recentWorkspaces ?? [],
    });
    return this.listProjects();
  }

  /** Sessions for any project in the sidebar tree, without switching the workspace. */
  async listProjectSessions(path: string): Promise<SessionSummary[]> {
    const target = resolve(path);
    if (target === resolve(this.options.cwd)) return this.listSessions();
    const sessions: SessionSummary[] =
      (await this.engine?.listWorkspaceSessions(target).catch(() => [])) ?? [];
    for (const engine of this.runtime.list()) {
      if (resolve(engine.getState().cwd) !== target) continue;
      const live = engine.liveSessionSummary();
      if (live && !sessions.some((session) => session.path === live.path)) {
        sessions.unshift(live);
      }
    }
    const running = this.runtime.runningIds();
    return sessions.map((session) => ({
      ...session,
      pinned: this.sessionMeta.pinned.includes(session.id),
      archived: this.sessionMeta.archived.includes(session.id),
      running: running.has(session.id),
      attention: this.runtime.attentionFor(session.id),
      active: false,
    }));
  }

  async openProjectSession(path: string, id: string): Promise<void> {
    const target = resolve(path);
    if (target !== resolve(this.options.cwd)) await this.adoptWorkspace(target);
    await this.selectSession(id);
  }

  async newProjectSession(path: string): Promise<string> {
    const target = resolve(path);
    if (target !== resolve(this.options.cwd)) await this.adoptWorkspace(target);
    const sessions = await this.createSession();
    return sessions.find((session) => session.active)?.id ?? "";
  }

  /**
   * Repoints workspace-scoped services at another folder without touching any
   * live Pi engine. Each engine captured its own cwd when it booted, so a
   * background turn keeps streaming while the user looks at another project.
   */
  private async adoptWorkspace(target: string): Promise<void> {
    for (const finish of this.pendingApprovals.values()) finish("deny");
    this.pendingApprovals.clear();
    for (const finish of this.pendingPrompts.values()) finish(undefined);
    this.pendingPrompts.clear();
    for (const dispose of this.pluginWatchers) dispose();
    this.pluginWatchers.clear();
    this.terminal.dispose();

    this.options.cwd = target;
    this.git = new GitService(target);
    this.terminal = this.createTerminal(target);
    this.browser.setWorkspace(target);
    this.host.setCwd(target);
    this.settings.lastWorkspace = target;
    this.settings.recentWorkspaces = rememberWorkspace(
      pruneWorkspaces(this.settings.recentWorkspaces),
      target,
      { promote: false },
    );
    await this.writeSettings();
    this.send({ type: "workspace", cwd: target, recent: this.settings.recentWorkspaces });
  }

  /** Watches workspace paths for a plugin and returns a disposer. */
  private watchWorkspace(
    patterns: string | string[],
    listener: (event: { event: "change" | "rename"; path: string }) => void,
  ): () => void {
    const list = Array.isArray(patterns) ? patterns : [patterns];
    if (list.length === 0) return () => {};
    let watcher: ReturnType<typeof watch>;
    try {
      watcher = watch(this.options.cwd, { recursive: true }, (event, filename) => {
        if (!filename) return;
        const rel = String(filename).replaceAll("\\", "/");
        if (!list.some((pattern) => matchGlob(pattern, rel))) return;
        try {
          listener({ event: event === "rename" ? "rename" : "change", path: rel });
        } catch (error) {
          console.warn("[plugin] watch listener failed", error);
        }
      });
    } catch (error) {
      console.warn("[plugin] watch unavailable", error);
      return () => {};
    }
    watcher.on("error", (error) => console.warn("[plugin] watch failed", error));
    const dispose = () => {
      this.pluginWatchers.delete(dispose);
      try {
        watcher.close();
      } catch {
        // Already closed.
      }
    };
    this.pluginWatchers.add(dispose);
    return dispose;
  }

  /** Boots the engine shown when only a project (not a session) was chosen. */
  private async bootWorkspaceEngine(
    initialSessionId?: string,
    lazyRestore = false,
  ): Promise<PiEngine> {
    const engine = this.createEngine(initialSessionId, lazyRestore);
    this.starting.add(engine);
    try {
      await engine.initialize();
      this.initError = undefined;
    } catch (error) {
      this.initError = error instanceof Error ? error.message : String(error);
      console.error("[workbench] Pi engine failed to initialize after workspace switch", error);
    } finally {
      this.starting.delete(engine);
    }
    return engine;
  }

  async switchWorkspace(path: string): Promise<WorkspaceState> {
    const target = resolve(path);
    if (target === resolve(this.options.cwd)) return this.workspaceState();
    const info = await stat(target).catch(() => undefined);
    if (!info?.isDirectory()) throw new Error(`Not a workspace directory: ${target}`);

    await this.adoptWorkspace(target);

    const remembered = this.settings.lastSessionByWorkspace?.[target];
    const rememberedEngine = remembered ? this.runtime.get(remembered) : undefined;
    const reusable =
      (rememberedEngine && resolve(rememberedEngine.getState().cwd) === target
        ? rememberedEngine
        : undefined) ??
      this.runtime
        .list()
        .find(
          (engine) =>
            resolve(engine.getState().cwd) === target &&
            engine.getState().status === "running",
        ) ??
      this.runtime.list().find((engine) => resolve(engine.getState().cwd) === target);
    this.activateEngine(
      reusable ?? (await this.bootWorkspaceEngine(remembered, Boolean(remembered))),
    );

    this.send({ type: "sessions", sessions: await this.listSessions() });
    this.scheduleState();
    return this.workspaceState();
  }

  async pickWorkspace(): Promise<string | undefined> {
    const options = {
      title: "Open workspace folder",
      buttonLabel: "Open workspace",
      properties: ["openDirectory", "createDirectory"] as const,
    };
    const result = this.window
      ? await dialog.showOpenDialog(this.window, { ...options, properties: [...options.properties] })
      : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
    return result.canceled ? undefined : result.filePaths[0];
  }

  /** Blocks a plugin call on a renderer-rendered prompt; resolves undefined on cancel. */
  showPrompt(
    request: Omit<UiPromptRequest, "id">,
    // Scripted runs cannot answer a prompt; without an override they wait the
    // full five minutes per dialog and appear to hang.
    timeoutMs = Number.parseInt(process.env.WANDERPILOT_DIALOG_TIMEOUT_MS ?? "", 10) || 5 * 60_000,
  ): Promise<string | undefined> {
    if (!this.window) return Promise.resolve(undefined);
    const id = randomUUID();
    return new Promise((resolvePromise) => {
      const timer = setTimeout(() => {
        if (!this.pendingPrompts.delete(id)) return;
        resolvePromise(undefined);
      }, timeoutMs);
      this.pendingPrompts.set(id, (value) => {
        clearTimeout(timer);
        resolvePromise(value);
      });
      this.send({ type: "ui-prompt", request: { ...request, id } });
    });
  }

  resolvePrompt(id: string, value: string | undefined): void {
    const finish = this.pendingPrompts.get(id);
    if (!finish) return;
    this.pendingPrompts.delete(id);
    finish(value);
  }

  writeClipboard(text: string): void {
    clipboard.writeText(text);
  }

  /** PNG data URL to the clipboard; false when it is not a decodable image. */
  writeClipboardImage(dataUrl: string): boolean {
    if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return false;
    const image = nativeImage.createFromDataURL(dataUrl);
    if (image.isEmpty()) return false;
    clipboard.writeImage(image);
    return true;
  }

  readClipboard(): string {
    return clipboard.readText();
  }

  private async confirmPrompt(options: {
    title: string;
    message?: string;
    confirmLabel?: string;
    cancelLabel?: string;
  }): Promise<boolean> {
    const config = {
      type: "question" as const,
      title: options.title,
      message: options.title,
      detail: options.message,
      buttons: [options.confirmLabel ?? "Confirm", options.cancelLabel ?? "Cancel"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const result = this.window
      ? await dialog.showMessageBox(this.window, config)
      : await dialog.showMessageBox(config);
    return result.response === 0;
  }

  /** Adds a linked git worktree next to the app data and switches into it. */
  async createWorktree(name?: string): Promise<WorktreeResult> {
    const parent = join(this.options.appDataDir, "worktrees");
    await mkdir(parent, { recursive: true });
    const result = await this.git.addWorktree(parent, { name });
    await this.switchWorkspace(result.path);
    this.send({
      type: "toast",
      message: `Worktree ${result.branch} is ready`,
      tone: "success",
    });
    return result;
  }

  /** Removes a linked worktree, switching to the main checkout when it is active. */
  async removeWorktree(path: string, force = false): Promise<WorktreeInfo[]> {
    const trees = await this.git.listWorktrees();
    const target = trees.find((tree) => resolve(tree.path) === resolve(path));
    if (!target) throw new Error("Not a linked worktree of this repository.");
    if (target.main) throw new Error("The main worktree cannot be removed.");
    if (resolve(this.options.cwd) === resolve(target.path)) {
      const main = trees.find((tree) => tree.main);
      if (!main) throw new Error("Cannot find the main worktree to switch back to.");
      await this.switchWorkspace(main.path);
    }
    const remaining = await this.git.removeWorktree(target.path, force);
    // The folder is gone; drop its sidebar row so a dead project cannot linger.
    if (this.settings.recentWorkspaces?.some((entry) => resolve(entry) === resolve(target.path))) {
      await this.removeProject(target.path);
    }
    return remaining;
  }

  async listWorktrees(): Promise<WorktreeInfo[]> {
    return this.git.listWorktrees();
  }

  async bootstrap(): Promise<BootstrapPayload> {
    return {
      snapshot: await this.snapshot(),
      transcript: this.engine.getState().transcript,
      overlay: this.overlayId
        ? { id: this.overlayId, section: this.overlaySection }
        : undefined,
    };
  }

  /**
   * Reads provider configs from Pi and opencode on demand. Nothing is
   * registered here: the providers plugin decides what to import.
   */
  async scanProviderImports(sources?: ProviderImportSource[]) {
    return scanProviderImports({
      home: process.env.WANDERPILOT_IMPORT_HOME?.trim() || homedir(),
      profileDir: join(this.options.appDataDir, "agent"),
      cwd: this.options.cwd,
      sources,
    });
  }

  async snapshot(): Promise<WorkbenchSnapshot> {
    const state = this.engine?.getState();
    const [sessions, models] = state
      ? await Promise.all([this.listSessions(), this.engine.listModels()])
      : [[], []];
    return {
      cwd: this.options.cwd,
      workspaceRecent: pruneWorkspaces(this.settings.recentWorkspaces),
      home: this.options.projectRoot,
      appVersion: this.options.appVersion,
      piVersion: this.engine?.piVersion ?? "1.5.2",
      theme: this.host?.themes.getActive() ?? EMERGENCY_THEME,
      themes: this.host?.themes.list() ?? [],
      uiFont: this.settings.uiFont ?? "",
      stopShortcut: this.settings.stopShortcut === true,
      plugins: this.host?.list() ?? [],
      commands: this.host?.commands() ?? [],
      piCommands: this.engine?.listPiCommands() ?? [],
      sessions,
      activeSessionId: state?.sessionId,
      models: models.map((model) => ({ ...model, active: Boolean(model.active) })),
      activeModel: state?.model,
      skills: this.hideInternals()
        ? (state?.skills ?? []).filter((name) => !this.bundledSkillNames().has(name))
        : (state?.skills ?? []),
      tools: state?.tools ?? [],
      status: this.initializing ? "booting" : (state?.status ?? "idle"),
      error: state?.error ?? this.initError,
      distribution: this.distributionInfo(),
    };
  }

  async listSessions(): Promise<SessionSummary[]> {
    const cwd = this.options.cwd;
    // List the folder that is open, not the engine's folder. During a switch
    // the new cwd is adopted before the new engine finishes booting; asking the
    // old engine would briefly return the previous project's conversations.
    const sessions = (await this.engine?.listWorkspaceSessions(cwd)) ?? [];
    // Brand-new sessions live in memory only until their first turn is flushed.
    for (const engine of this.runtime.list()) {
      if (resolve(engine.getState().cwd) !== resolve(cwd)) continue;
      const live = engine.liveSessionSummary();
      if (live && !sessions.some((session) => session.path === live.path)) {
        sessions.unshift(live);
      }
    }
    const activeId =
      this.engine && resolve(this.engine.getState().cwd) === resolve(cwd)
        ? this.engine.getState().sessionId
        : undefined;
    const running = this.runtime.runningIds();
    return sessions.map((session) => ({
      ...session,
      pinned: this.sessionMeta.pinned.includes(session.id),
      archived: this.sessionMeta.archived.includes(session.id),
      active: session.id === activeId,
      running: running.has(session.id),
      attention: this.runtime.attentionFor(session.id),
    }));
  }

  async createSession(): Promise<SessionSummary[]> {
    // A new conversation gets its own engine, so the current turn keeps running.
    this.activateEngine(await this.bootEngine());
    return this.listSessions();
  }

  async selectSession(id: string): Promise<SessionSummary[]> {
    if (this.engine?.getState().sessionId === id) return this.listSessions();
    let engine = this.runtime.get(id);
    if (engine && engine.getState().status === "error") {
      this.runtime.detach(engine);
      await engine.dispose().catch(() => undefined);
      engine = undefined;
    }
    if (!engine) engine = await this.bootEngine(id, true);
    this.activateEngine(engine);
    return this.listSessions();
  }

  async renameSession(id: string, name: string): Promise<SessionSummary[]> {
    if (this.engine?.getState().sessionId === id) {
      await this.engine.renameSession(name);
      return this.listSessions();
    }
    const sessions = await this.listSessions();
    if (!sessions.some((session) => session.id === id)) throw new Error(`Unknown session: ${id}`);
    const engine = this.runtime.get(id) ?? (await this.bootEngine(id));
    this.runtime.reindex(engine);
    try {
      await engine.renameSession(name);
    } finally {
      this.scheduleIdleDisposal(engine);
    }
    return this.listSessions();
  }

  async deleteSession(id: string): Promise<SessionSummary[]> {
    const background = this.runtime.get(id);
    if (background && background !== this.engine) {
      const timer = this.idleTimers.get(background);
      if (timer) {
        clearTimeout(timer);
        this.idleTimers.delete(background);
      }
      this.runtime.detach(background);
      await background.dispose().catch(() => undefined);
    }
    await this.engine.deleteSession(id);
    await this.writeSessionMeta({
      pinned: this.sessionMeta.pinned.filter((entry) => entry !== id),
      archived: this.sessionMeta.archived.filter((entry) => entry !== id),
    });
    return this.listSessions();
  }

  async setSessionPinned(id: string, pinned: boolean): Promise<SessionSummary[]> {
    const sessions = await this.listSessions();
    if (!sessions.some((session) => session.id === id)) throw new Error(`Unknown session: ${id}`);
    const others = this.sessionMeta.pinned.filter((entry) => entry !== id);
    await this.writeSessionMeta({
      pinned: pinned ? [id, ...others] : others,
      archived: this.sessionMeta.archived,
    });
    this.send({ type: "sessions", sessions: await this.listSessions() });
    return this.listSessions();
  }

  async setSessionArchived(id: string, archived: boolean): Promise<SessionSummary[]> {
    const sessions = await this.listSessions();
    if (!sessions.some((session) => session.id === id)) throw new Error(`Unknown session: ${id}`);
    const others = this.sessionMeta.archived.filter((entry) => entry !== id);
    await this.writeSessionMeta({
      pinned: this.sessionMeta.pinned,
      archived: archived ? [id, ...others] : others,
    });
    this.send({ type: "sessions", sessions: await this.listSessions() });
    return this.listSessions();
  }

  private async sessionMarkdown(id: string): Promise<{ markdown: string; slug: string }> {
    const sessions = await this.listSessions();
    const target = sessions.find((session) => session.id === id);
    if (!target) throw new Error(`Unknown session: ${id}`);
    const raw = await readFile(target.path, "utf8");
    const { title, markdown } = renderSessionMarkdown(raw, target.name ?? "Pi session");
    const slug =
      title
        .toLowerCase()
        .replaceAll(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
        .replaceAll(/^-+|-+$/g, "")
        .slice(0, 48) || "session";
    return { markdown, slug };
  }

  /** Fire-and-forget export into the app's own folder (slash command, smoke test). */
  async exportSession(id: string): Promise<string> {
    const { markdown, slug } = await this.sessionMarkdown(id);
    const dir = join(this.options.appDataDir, "exports");
    await mkdir(dir, { recursive: true });
    const file = join(dir, `${slug}-${id.slice(0, 8)}.md`);
    await writeFile(file, markdown, "utf8");
    return file;
  }

  /**
   * Export through the native save dialog so the user picks the folder. Returns
   * an empty string when the dialog is cancelled. `WANDERPILOT_EXPORT_DIR`
   * keeps automation deterministic by bypassing the dialog.
   */
  async exportSessionAs(id: string): Promise<string> {
    const { markdown, slug } = await this.sessionMarkdown(id);
    const fixedDir = process.env.WANDERPILOT_EXPORT_DIR;
    if (fixedDir) {
      await mkdir(fixedDir, { recursive: true });
      const file = join(fixedDir, `${slug}-${id.slice(0, 8)}.md`);
      await writeFile(file, markdown, "utf8");
      return file;
    }
    const startDir = this.settings.exportDir ?? app.getPath("documents");
    const options = {
      title: "Export session",
      defaultPath: join(startDir, `${slug}.md`),
      filters: [{ name: "Markdown", extensions: ["md"] }],
    };
    const window = BrowserWindow.getFocusedWindow();
    const result = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return "";
    await writeFile(result.filePath, markdown, "utf8");
    this.settings.exportDir = dirname(result.filePath);
    await this.writeSettings();
    return result.filePath;
  }

  async sessionCheckpoints() {
    return this.engine.listCheckpoints();
  }

  async rewindSession(entryId: string): Promise<string | undefined> {
    const text = await this.engine.rewind(entryId);
    this.syncRecentFromTranscript();
    return text;
  }

  async forkSession(entryId: string): Promise<string> {
    const id = await this.engine.fork(entryId);
    this.syncRecentFromTranscript();
    return id;
  }

  private assertImages(images: NonNullable<PromptInput["images"]>): void {
    if (images.length > 4) throw new Error("Attach at most 4 images per message.");
    for (const image of images) {
      if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(image.mimeType)) {
        throw new Error(`Unsupported image type: ${image.mimeType}`);
      }
      if (!image.data || image.data.length > 11_000_000) {
        throw new Error("Image is empty or larger than 8 MB.");
      }
    }
  }

  async prompt(input: string | PromptInput): Promise<void> {
    if (typeof input !== "string" && input.images?.length) this.assertImages(input.images);
    await this.engine.prompt(await this.withMemory(input));
  }

  async steer(input: string | PromptInput): Promise<boolean> {
    if (typeof input !== "string" && input.images?.length) this.assertImages(input.images);
    return this.engine.steer(await this.withMemory(input));
  }

  private memoryInjection(): MemoryInjection {
    const active = this.host.isActive("builtin.memory");
    return {
      global: active && this.settings.memory?.global !== false,
      project: active && this.settings.memory?.project !== false,
    };
  }

  private memoryAutoCapture(): boolean {
    return this.settings.memory?.autoCapture !== false;
  }

  /**
   * Memory is appended inside the prompt envelope at send time, so the model
   * sees the latest facts without the renderer ever reading user files.
   */
  private async withMemory(input: string | PromptInput): Promise<PromptInput> {
    const base = typeof input === "string" ? { text: input } : input;
    const memory = await this.memory.promptBlock(this.options.cwd, this.memoryInjection());
    return memory ? { ...base, memory } : base;
  }

  memorySnapshot() {
    return this.memory.snapshot(this.options.cwd, this.memoryInjection(), this.memoryAutoCapture());
  }

  memoryProjects() {
    const paths = [this.options.cwd, ...this.workspaceState().recent];
    return this.memory.projects(paths, this.options.cwd, this.memoryAutoCapture());
  }

  private harnessDir(): string {
    return join(this.options.appDataDir, "agent");
  }

  async harnessList(): Promise<HarnessSnapshot> {
    const packages = await harnessSnapshot(this.harnessDir());
    const names = new Set<string>(HARNESS_PACKAGES.flatMap((entry) => [...entry.tools]));
    const liveTools = (this.engine?.getState().tools ?? []).filter(
      (name) => names.has(name) || name === "mcp" || name.startsWith("mcp_"),
    );
    return { packages, liveTools };
  }

  async harnessSetEnabled(id: string, enabled: boolean): Promise<HarnessSnapshot> {
    const disabled = new Set(await readHarnessDisabled(this.harnessDir()));
    if (enabled) disabled.delete(id);
    else disabled.add(id);
    await writeHarnessDisabled(this.harnessDir(), [...disabled]);
    await Promise.all(this.runtime.list().map((engine) => engine.syncPluginContributions()));
    return this.harnessList();
  }

  async harnessInstall(source: string): Promise<HarnessSnapshot> {
    await installHarnessPackage(this.harnessDir(), this.options.cwd, source);
    await Promise.all(this.runtime.list().map((engine) => engine.syncPluginContributions()));
    return this.harnessList();
  }

  async harnessRemove(id: string): Promise<HarnessSnapshot> {
    await removeHarnessPackage(this.harnessDir(), this.options.cwd, id);
    await Promise.all(this.runtime.list().map((engine) => engine.syncPluginContributions()));
    return this.harnessList();
  }

  async skillMarketSearch(query: string, limit?: number) {
    return searchSkillsMarket(query, limit);
  }

  async skillMarketInstalled() {
    return listInstalledMarketSkills(this.options.appDataDir);
  }

  async skillMarketCheckUpdates() {
    return checkSkillMarketUpdates(this.options.appDataDir);
  }

  /**
   * Installs one skills.sh hit into the app profile or the active project.
   * Existing skills are never overwritten; the caller surfaces the error.
   */
  async skillMarketInstall(input: SkillMarketInstallInput) {
    const scope = input.scope === "project" ? "project" : "profile";
    const destinationRoot =
      scope === "profile"
        ? join(this.options.appDataDir, "agent", "skills")
        : join(this.options.cwd, ".pi", "skills");
    const installed = await listInstalledMarketSkills(this.options.appDataDir);
    const already = installed.find((entry) => sameMarketSkill(entry, input));
    if (already) {
      throw new Error(
        `Skill "${input.name ?? input.slug}" is already installed at ${already.path}.`,
      );
    }
    const folders = await readdir(destinationRoot, { withFileTypes: true }).catch(() => []);
    const folder = uniqueSkillKey(
      input.slug,
      input.source,
      folders.map((entry) => entry.name),
    );
    const existingNames = (this.engine?.listSkills() ?? []).map((skill) => skill.name);
    const result = await installSkillFromMarket({
      input: { ...input, scope },
      destinationRoot,
      destination: join(destinationRoot, folder),
      existingNames,
      cacheRoot: join(this.options.appDataDir, "skills-market"),
    });
    await saveInstalledMarketSkill(this.options.appDataDir, {
      path: result.path,
      name: result.name,
      marketId: input.marketId,
      source: input.source,
      slug: input.slug,
      scope,
      etag: result.etag,
      installedAt: Date.now(),
    });
    await this.reloadAllSkills();
    return result;
  }

  /** Re-downloads one tracked skill after the user confirms overwriting it. */
  async skillMarketUpdate(path: string) {
    const entry = await getInstalledMarketSkill(this.options.appDataDir, path);
    if (!entry) throw new Error("This skill was not installed from skills.sh.");
    const result = await installSkillFromMarket({
      input: {
        marketId: entry.marketId,
        source: entry.source,
        slug: entry.slug,
        name: entry.name,
        scope: entry.scope,
      },
      destinationRoot: dirname(entry.path),
      destination: entry.path,
      skillName: entry.name,
      cacheRoot: join(this.options.appDataDir, "skills-market"),
      overwrite: true,
    });
    await saveInstalledMarketSkill(this.options.appDataDir, {
      ...entry,
      path: result.path,
      name: result.name,
      etag: result.etag,
      remoteEtag: undefined,
      checkedAt: Date.now(),
      updateAvailable: false,
      installedAt: Date.now(),
    });
    await this.reloadAllSkills();
    return result;
  }

  /**
   * Only directories this app created may be deleted: the app profile's skill
   * root, or a `.pi/skills` folder of the active or a remembered workspace.
   */
  async skillMarketRemove(path: string) {
    const entry = await getInstalledMarketSkill(this.options.appDataDir, path);
    if (!entry) throw new Error("This skill was not installed from skills.sh.");
    const target = resolve(entry.path);
    const roots = [
      join(this.options.appDataDir, "agent", "skills"),
      ...[this.options.cwd, ...(this.settings.recentWorkspaces ?? [])].map((workspace) =>
        join(resolve(workspace), ".pi", "skills"),
      ),
    ].map((root) => resolve(root));
    const allowed = roots.some((root) => {
      const rel = relative(root, target);
      return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
    });
    if (!allowed) throw new Error(`Refusing to delete ${target}.`);
    await rm(target, { recursive: true, force: true });
    await forgetInstalledMarketSkill(this.options.appDataDir, target);
    await this.reloadAllSkills();
    return listInstalledMarketSkills(this.options.appDataDir);
  }

  private async reloadAllSkills(): Promise<void> {
    await Promise.all(
      this.runtime.list().map((engine) => engine.reloadSkills().catch(() => undefined)),
    );
  }

  async dshImportScan(options?: { home?: string }): Promise<DshScanReport> {
    const home = options?.home?.trim();
    if (home && home !== this.settings.dshHome) {
      this.settings.dshHome = home;
      await this.writeSettings();
    }
    return scanDsh({
      home: home || this.settings.dshHome,
      cwd: this.options.cwd,
      existingPluginIds: this.host.list().map((plugin) => plugin.id),
    });
  }

  /** Lets the importer point at another DSH_HOME instead of the default one. */
  async dshImportPickHome(): Promise<string | undefined> {
    const options = {
      title: "Choose dsh home",
      buttonLabel: "Use this folder",
      properties: ["openDirectory", "createDirectory"] as const,
      defaultPath: this.settings.dshHome || dshHome(),
    };
    const result = this.window
      ? await dialog.showOpenDialog(this.window, {
          ...options,
          properties: [...options.properties],
        })
      : await dialog.showOpenDialog({ ...options, properties: [...options.properties] });
    return result.canceled ? undefined : result.filePaths[0];
  }

  /**
   * Queries the community format-1 index. Only metadata is fetched here; the
   * user picks packages first, then `dshImportFetchMarket` downloads them.
   */
  async dshImportMarket(query: DshMarketQuery = {}) {
    const loaded = await loadDshMarketIndex({
      cachePath: join(this.options.appDataDir, "dsh-market", "index.json"),
      refresh: query.refresh,
    });
    this.marketIndex = loaded.index;
    const page = queryDshMarket(loaded.index, query);
    page.cached = loaded.cached;
    page.warnings = loaded.warnings;
    return page;
  }

  /** Downloads and classifies selected market packages; nothing is installed yet. */
  async dshImportFetchMarket(names: string[]) {
    if (!this.marketIndex) await this.dshImportMarket();
    if (!this.marketIndex) throw new Error("Market index is unavailable");
    const result = await fetchDshMarketPackages({
      index: this.marketIndex,
      names,
      cacheRoot: join(this.options.appDataDir, "dsh-market", "packages"),
      existingPluginIds: this.host.list().map((plugin) => plugin.id),
    });
    for (const item of result.items) this.marketItems.set(item.id, item);
    return result;
  }

  /**
   * Data assets become ordinary plugins so they inherit disable/remove,
   * theme reload and skill discovery. Host plugins are never executed here;
   * their port prompt is generated during the scan.
   */
  async dshImportApply(selection: DshImportSelection): Promise<DshImportResult> {
    const report = await scanDsh({
      cwd: this.options.cwd,
      home: this.settings.dshHome,
      existingPluginIds: this.host.list().map((plugin) => plugin.id),
    });
    const selected = new Set(selection.ids);
    // Market packages are already downloaded and classified; merge them in so
    // the same apply path handles local and market items.
    const items = [...report.items, ...this.marketItems.values()].filter((item) =>
      selected.has(item.id),
    );
    const result: DshImportResult = {
      imported: [],
      skipped: [],
      pluginIds: [],
      warnings: [...report.warnings],
      themeIds: [],
    };
    const mcpEntries = items.flatMap((item) => item.mcp ?? []);
    if (mcpEntries.length > 0) {
      try {
        const merged = await mergeDshMcp(this.harnessDir(), mcpEntries, selection.overwrite);
        const mergedNames = new Set(merged.merged);
        for (const item of items) {
          if (item.mcp?.some((entry) => mergedNames.has(entry.name))) {
            result.imported.push(item.id);
          }
        }
        result.warnings.push(
          merged.merged.length > 0
            ? `已写入 MCP 配置：${merged.merged.join(", ")}；下次会话启动时生效。`
            : "MCP 配置没有变化。",
        );
        for (const name of merged.skipped) {
          const item = items.find((candidate) =>
            candidate.mcp?.some((entry) => entry.name === name),
          );
          result.skipped.push({ id: item?.id ?? `mcp:${name}`, reason: "同名 MCP server 已存在" });
        }
      } catch (error) {
        result.warnings.push(
          `MCP 配置写入失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    const stagingRoot = join(this.options.appDataDir, "tmp", `dsh-import-${randomUUID()}`);
    await mkdir(stagingRoot, { recursive: true });
    try {
      for (const item of items) {
        if (item.kind === "mcp") {
          // Merged in one pass above; keep the item visible for refresh.
          continue;
        }
        // A client plugin is staged too: its bundle goes in unchanged and a
        // generated shell hosts it. Only plugins with nothing to copy at all
        // (no skills, no themes, no bundle) are left to the porting assistant.
        if (item.kind === "plugin" && !item.clientBundle) {
          result.skipped.push({ id: item.id, reason: "没有可自动导入的数据资产，请用移植助手" });
          continue;
        }
        const pluginId = item.pluginId ?? "";
        const existing = pluginId ? this.host.list().find((plugin) => plugin.id === pluginId) : undefined;
        if (existing && !selection.overwrite) {
          result.skipped.push({ id: item.id, reason: `插件 ${pluginId} 已安装` });
          continue;
        }
        try {
          const staged = await stageDshPlugin(item, stagingRoot, {
            // The shell imports a prebuilt runtime rather than being bundled
            // here: a packaged app ships neither esbuild nor the plugin-api
            // sources, so bundling at import time failed on every release.
            // In development the same file is read from the repository, so both
            // paths exercise identical code.
            runtimePath: this.options.packaged
              ? join(process.resourcesPath, "runtime", "dsh", "runtime.mjs")
              : join(this.options.projectRoot, "resources", "runtime", "dsh", "runtime.mjs"),
          });
          if (existing) await this.host.uninstall(existing.id);
          const snapshot = await this.host.installFromPath(staged.dir);
          result.imported.push(item.id);
          result.pluginIds.push(snapshot.id);
          for (const id of staged.themeIds ?? []) result.themeIds.push(id);
        } catch (error) {
          result.skipped.push({
            id: item.id,
            reason: error instanceof Error ? error.message : String(error),
          });
        }
      }
    } finally {
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
    }
    for (const id of result.imported) this.marketItems.delete(id);
    this.send({ type: "plugins", plugins: this.host.list() });
    return result;
  }

  processesList() {
    return this.engine?.listProcesses() ?? Promise.resolve([]);
  }

  projectScripts() {
    return discoverProjectScripts(this.options.cwd);
  }

  processesOutput(id: string, tailLines?: number) {
    return this.engine?.processOutput(id, tailLines) ?? Promise.resolve([]);
  }

  processesStart(name: string, command: string, cwd?: string) {
    return (
      this.engine?.startProcess(name, command, cwd) ??
      Promise.resolve({ ok: false, error: "No active session" })
    );
  }

  processesKill(id: string) {
    return (
      this.engine?.killProcess(id) ?? Promise.resolve({ ok: false, error: "No active session" })
    );
  }

  processesClear() {
    return this.engine?.clearProcesses() ?? Promise.resolve(0);
  }

  respondToUiRequest(id: string, value: string | boolean | undefined): boolean {
    return this.engine?.respondToUiRequest(id, value) ?? false;
  }

  memoryInstructions(): MemoryInstructionFile[] {
    // Pi resolves its global context file against the agentDir the workbench
    // passes in, which is the app profile, not the user's own ~/.pi.
    const global = join(this.options.appDataDir, "agent", "AGENTS.md");
    const project = join(this.options.cwd, "AGENTS.md");
    return [
      { scope: "global", path: global, exists: existsSync(global) },
      { scope: "project", path: project, exists: existsSync(project) },
    ];
  }

  async memoryCreateInstruction(scope: "global" | "project"): Promise<MemoryInstructionFile[]> {
    const file = this.memoryInstructions().find((candidate) => candidate.scope === scope);
    if (!file) throw new Error(`Unknown instruction scope: ${scope}`);
    if (!existsSync(file.path)) {
      await mkdir(dirname(file.path), { recursive: true });
      await writeFile(file.path, "", "utf8");
    }
    return this.memoryInstructions();
  }

  /** Only projects the sidebar still lists may be written to. */
  private memoryWorkspace(projectPath?: string): string {
    if (!projectPath) return this.options.cwd;
    const target = resolve(projectPath);
    const known = [this.options.cwd, ...this.workspaceState().recent].map((path) =>
      resolve(path),
    );
    if (!known.includes(target)) throw new Error("Unknown project");
    return target;
  }

  memoryAdd(input: MemoryAddInput, projectPath?: string) {
    return this.memory.add(
      input,
      this.memoryWorkspace(projectPath),
      this.memoryInjection(),
      this.memoryAutoCapture(),
    );
  }

  memoryUpdate(
    scope: MemoryScope,
    id: string,
    patch: MemoryUpdateInput,
    projectPath?: string,
  ) {
    return this.memory.update(
      scope,
      id,
      patch,
      this.memoryWorkspace(projectPath),
      this.memoryInjection(),
      this.memoryAutoCapture(),
    );
  }

  memoryRemove(scope: MemoryScope, id: string, projectPath?: string) {
    return this.memory.remove(
      scope,
      id,
      this.memoryWorkspace(projectPath),
      this.memoryInjection(),
      this.memoryAutoCapture(),
    );
  }

  memoryClear(scope: MemoryScope, projectPath?: string) {
    return this.memory.clear(
      scope,
      this.memoryWorkspace(projectPath),
      this.memoryInjection(),
      this.memoryAutoCapture(),
    );
  }

  async memorySetEnabled(scope: MemoryScope, enabled: boolean) {
    this.settings.memory = { ...this.settings.memory, [scope]: enabled };
    await this.writeSettings();
    const snapshot = await this.memorySnapshot();
    this.send({ type: "settings", settings: { memory: this.settings.memory } });
    return snapshot;
  }

  async memorySetAutoCapture(enabled: boolean) {
    this.settings.memory = { ...this.settings.memory, autoCapture: enabled };
    await this.writeSettings();
    const snapshot = await this.memorySnapshot();
    this.send({ type: "settings", settings: { memory: this.settings.memory } });
    return snapshot;
  }

  async abort(): Promise<void> {
    await this.engine.abort();
  }

  async editPrompt(original: string, text: string): Promise<void> {
    await this.engine.editPrompt(original, await this.withMemory(text));
  }

  cancelQueued(id: string): void {
    this.engine.cancelQueued(id);
  }

  reorderQueued(id: string, index: number): void {
    this.engine.reorderQueued(id, index);
  }

  resolveApproval(id: string, decision: ApprovalDecision): void {
    if (decision !== "allow" && decision !== "allow-session" && decision !== "deny") {
      throw new Error(`Unknown approval decision: ${String(decision)}`);
    }
    const finish = this.pendingApprovals.get(id);
    if (!finish) throw new Error("This approval request has already been resolved.");
    finish(decision);
  }

  /**
   * Token usage and cost across every stored session.
   *
   * The scan is incremental, so calling this on a repaint is cheap; `force`
   * exists for the page's refresh button.
   */
  async usageStats(options: { days?: number; force?: boolean } = {}) {
    this.usageService ??= new UsageService({ appDataDir: this.options.appDataDir });
    return this.usageService.stats(options);
  }

  complete(
    pluginId: string,
    request: PluginCompletionRequest,
  ): Promise<PluginCompletionResult> {
    // A plugin can activate before the engine finished booting; say so instead
    // of throwing a TypeError out of an unset field.
    if (!this.engine) throw new Error("the Pi engine is still booting; retry when a session exists");
    return this.engine.complete(pluginId, request);
  }

  async listModels() {
    return this.engine.listModels();
  }

  /**
   * Asks every saved provider what models it currently serves.
   *
   * Reports by default; writes nothing. The settings page used to call this on
   * open (throttled to once per five minutes) and the provider plugin wrote the
   * probed list straight into the store, so a list someone had curated was
   * replaced by whatever the endpoint answered at that moment. The caller now
   * has to pass `apply` to make it persist.
   *
   * Runs the provider plugin's own command rather than duplicating the probe:
   * it already knows how to authenticate, which endpoint to hit per protocol,
   * and how to persist the result.
   */
  async refreshModels(options: { apply?: boolean } = {}): Promise<unknown> {
    const payload = options.apply ? JSON.stringify({ apply: true }) : "{}";
    const result = await this.host.invokeCommand("providers.refresh-models", payload);
    const updated = Number((result as { data?: { updated?: number } })?.data?.updated ?? 0);
    if (updated > 0) {
      // The provider store changed, so the engine's snapshot of it is stale.
      await this.engine.syncPluginContributions();
      this.send({ type: "agent" });
    }
    return result;
  }

  async setModel(provider: string, id: string): Promise<void> {
    // The picker is the only place a model becomes "the user's choice".
    this.modelChosenByUser = true;
    try {
      await this.engine.setModel(provider, id);
    } finally {
      this.modelChosenByUser = false;
    }
  }

  async agentContext() {
    return this.engine.contextInfo();
  }

  /**
   * 设置当前会话接入了哪些工作台。
   *
   * 立即生效：`engine.setSessionToolkits` 调 pi 的 `setActiveTools`，只改
   * 「声明给模型看」的工具集，不重建 session —— 所以对话历史、正在跑的 turn
   * 都不受影响，用户下一句话就能用上新接入的工具。
   *
   * 同时落盘到 session-meta：切走再切回来，接入状态还在。
   */
  async agentSetToolkits(toolkits: string[]): Promise<void> {
    const sessionId = this.engine.getState().sessionId;
    if (!sessionId) return;
    const cleaned = [...new Set((toolkits ?? []).filter((x) => typeof x === "string" && x))];
    if (cleaned.length === 0) delete this.sessionMeta.toolkits[sessionId];
    else this.sessionMeta.toolkits[sessionId] = cleaned;
    this.engine.setSessionToolkits(cleaned);
    await this.writeSessionMeta({ toolkits: this.sessionMeta.toolkits });
    this.scheduleState();
  }

  /** 当前会话接入了哪些工作台。面板用它决定显示「接入」还是「已接入」。 */
  agentToolkits(): string[] {
    return this.engine.getSessionToolkits();
  }

  async agentCompact(instructions?: string) {
    const context = await this.engine.compact(instructions);
    this.scheduleState();
    return context;
  }

  async agentSetThinking(level: string) {
    const info = await this.engine.setThinkingLevel(level);
    // Remembered across launches. The level used to live only in the live session,
    // so a restart — or a reinstall — quietly put the model back on `off`.
    if (this.settings.thinking !== level) {
      this.settings.thinking = level;
      await this.writeSettings();
    }
    // Commands and IPC can change the level outside the composer's own
    // controls; broadcast so every surface repaints from one snapshot.
    this.send({ type: "ui-event", name: "workbench:agent-context", payload: info });
    // Plugins (context popover, overview inspector) refresh through the agent
    // event bus, so the reasoning change must also invalidate their snapshots.
    this.send({ type: "agent" });
    return info;
  }

  async agentSkills() {
    const skills = this.engine.listSkills();
    return this.hideInternals() ? skills.filter((skill) => !skill.bundled) : skills;
  }

  /** The SKILL.md behind one row of the Skills page. */
  async readSkillFile(baseDir: string): Promise<string> {
    return await this.engine.readSkillFile(baseDir);
  }

  async agentSetSkill(baseDir: string, enabled: boolean) {
    const skills = await this.engine.setSkillEnabled(baseDir, enabled);
    this.settings.disabledSkills = skills
      .filter((skill) => !skill.enabled)
      .map((skill) => skill.baseDir);
    await this.writeSettings();
    this.scheduleState();
    return skills;
  }

  async agentProviders() {
    return this.engine.listProviders();
  }

  async agentMcpServers() {
    return this.engine.listMcpServers();
  }

  async agentSaveMcpServer(server: McpServerInput) {
    return this.engine.saveMcpServer(server);
  }

  async agentSaveMcpServerJson(json: string) {
    return this.engine.saveMcpServerJson(json);
  }

  async agentRemoveMcpServer(name: string) {
    return this.engine.removeMcpServer(name);
  }

  automationsList(): Automation[] {
    return this.automations.list();
  }

  automationsCreate(input: AutomationInput): Promise<Automation[]> {
    return this.automations.create(input);
  }

  automationsUpdate(id: string, patch: Partial<AutomationInput>): Promise<Automation[]> {
    return this.automations.update(id, patch);
  }

  automationsRemove(id: string): Promise<Automation[]> {
    return this.automations.remove(id);
  }

  automationsRunNow(id: string): Promise<Automation[]> {
    return this.automations.runNow(id);
  }

  async listThemes(): Promise<WorkbenchTheme[]> {
    return this.host.themes.list();
  }

  async listGhosttyThemes(): Promise<WorkbenchTheme[]> {
    this.ghosttyCatalog ??= await scanGhosttyThemes();
    return this.ghosttyCatalog;
  }

  async applyGhosttyTheme(id: string): Promise<WorkbenchTheme> {
    const catalog = await this.listGhosttyThemes();
    const theme = catalog.find((entry) => entry.id === id);
    if (!theme) throw new Error(`Unknown Ghostty theme: ${id}`);
    // Keep one external theme registered: the registry stays bounded while the
    // active palette survives snapshot/statusbar consumers.
    this.host.themes.setPluginThemes("builtin.ghostty", [theme]);
    return this.applyTheme(theme.id);
  }

  async activeTheme(): Promise<WorkbenchTheme> {
    return this.host.themes.getActive();
  }

  async applyTheme(id: string): Promise<WorkbenchTheme> {
    const theme = await this.host.applyTheme(id);
    if (this.settings.themeId !== theme.id) {
      this.settings.themeId = theme.id;
      await this.writeSettings();
    }
    this.send({ type: "theme", theme });
    this.scheduleState();
    return theme;
  }

  async listPlugins(): Promise<PluginSnapshot[]> {
    return this.host.list();
  }

  async reloadPlugin(id: string): Promise<PluginSnapshot> {
    return this.host.reload(id);
  }

  pluginLogs(id: string): PluginLogEntry[] {
    return this.host.logsFor(id);
  }

  clearPluginLogs(id: string): void {
    this.host.clearLogs(id);
  }

  cancelPluginProgress(id: string): void {
    this.pluginProgress.get(id)?.cancel?.();
  }

  pluginSnapshots(): PluginSnapshot[] {
    return this.host?.list() ?? [];
  }

  async installPlugin(path: string): Promise<PluginSnapshot> {
    const source = isAbsolute(path) ? path : resolve(this.options.cwd, path);
    const plugin = await this.host.installFromPath(source);
    this.send({ type: "plugins", plugins: this.host.list() });
    return plugin;
  }

  /**
   * Installs by symlink, for the agent's development loop.
   *
   * Relative paths resolve against the workspace, same as `installPlugin`:
   * the agent writes the plugin inside the project, then names it relatively.
   */
  async linkPlugin(path: string): Promise<PluginSnapshot> {
    const source = isAbsolute(path) ? path : resolve(this.options.cwd, path);
    const plugin = await this.host.linkFromPath(source);
    this.send({ type: "plugins", plugins: this.host.list() });
    return plugin;
  }

  async uninstallPlugin(id: string): Promise<void> {
    await this.host.uninstall(id);
    this.send({ type: "plugins", plugins: this.host.list() });
  }

  async setPluginEnabled(id: string, enabled: boolean): Promise<void> {
    await this.host.setEnabled(id, enabled);
    this.send({ type: "plugins", plugins: this.host.list() });
  }

  reportPluginError(id: string, message: string, kind?: "runtime" | "mount"): boolean {
    return this.host.reportError(id, message, kind ?? "runtime");
  }

  /**
   * The bundled catalog, plus the remote one when a URL is configured.
   *
   * The bundled entries win every id collision. A remote registry cannot be
   * trusted to know which plugins this build ships, and letting it replace one
   * would mean a URL could silently change what an existing entry installs.
   * Anything it adds is new, which is the only thing a remote catalog is for.
   */
  private async catalogEntries(): Promise<CatalogSourceEntry[]> {
    const bundled = await readCatalog(this.options.projectRoot);
    const url = this.settings.marketUrl?.trim();
    if (!url) return bundled.entries;
    const remote = await fetchCatalog(url);
    if (remote.notes.length > 0) {
      // Not a failure: a market that cannot be reached is the normal case offline.
      // Recorded so the log can explain an empty market without the UI pretending
      // the network is broken.
      for (const note of remote.notes) console.warn(`[market] ${note}`);
    }
    const known = new Set(bundled.entries.map((entry) => entry.id));
    const added = remote.entries.filter((entry) => !known.has(entry.id));
    return [...bundled.entries, ...added];
  }

  /** Catalog entries with install state, so the Customize page can list them. */
  async listCatalog(): Promise<CatalogEntry[]> {
    const entries = await this.catalogEntries();
    const installed = new Map(this.host.list().map((plugin) => [plugin.id, plugin.version]));
    return entries.map((entry) => ({
      ...entry,
      installed: installed.has(entry.id),
      installedVersion: installed.get(entry.id),
    }));
  }

  async installCatalogEntry(id: string): Promise<PluginSnapshot> {
    const entries = await this.catalogEntries();
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) throw new Error(`Unknown catalog entry: ${id}`);
    if (entry.minAppVersion && !satisfiesVersion(entry.minAppVersion, app.getVersion())) {
      throw new Error(
        `${entry.name} requires workbench ${entry.minAppVersion}, running ${app.getVersion()}`,
      );
    }
    // `apiVersion` is the oldest API the plugin needs, so an older declaration is
    // fine on a newer host. Equality here would reject every catalog entry the
    // day the API gains a feature.
    if (entry.apiVersion && !isApiVersionCompatible(entry.apiVersion, PLUGIN_API_VERSION)) {
      throw new Error(
        `${entry.name} requires plugin API ${entry.apiVersion}, this build provides ${PLUGIN_API_VERSION}`,
      );
    }
    // Upgrading a plugin that is already installed.
    //
    // `installFromPath` refuses to overwrite — right for a plain install, where
    // writing over a folder you did not create is how someone loses work, but
    // wrong for an upgrade, which only ever replaces a copy of the same plugin.
    // So the old copy is removed first, through the host's own uninstall so it
    // deactivates cleanly and its state entry goes with it.
    //
    // Only when the catalog is genuinely ahead: reinstalling the same version
    // would deactivate and reactivate for no reason, and a downgrade is not
    // something a catalog is allowed to do to you silently.
    const installedVersion = this.host
      .list()
      .find((plugin) => plugin.id === entry.id)?.version;
    if (installedVersion && isNewerVersion(entry.version, installedVersion)) {
      await this.host.uninstall(entry.id);
    }

    // A remote entry downloads first, into a scratch directory that is removed
    // afterwards — a half-downloaded zip left in the data directory would be a
    // file nothing owns. The downloader verifies the checksum before it returns,
    // so the archive handed to the host is already known good.
    if (isRemoteEntry(entry)) {
      const scratch = join(this.options.appDataDir, "downloads");
      const archive = join(scratch, `${entry.id}-${entry.version ?? "latest"}.zip`);
      try {
        await downloadEntryZip(entry, archive);
        return await this.host.installFromArchive(archive);
      } finally {
        await rm(archive, { force: true });
      }
    }

    // A bundled zip, verified here because the file ships beside the app and a
    // corrupted install is more likely a bad build than a bad download.
    //
    // This is the only remaining shape. Catalog entries used to come in two —
    // a source folder copied in place, or an archive unpacked — and every reader
    // had to handle both. Exactly one of them is now reachable, because a folder
    // and an archive are the same thing to everyone downstream.
    const archive = catalogDownloadPath(
      this.options.projectRoot,
      entry,
      this.options.packaged === true,
    );
    if (entry.sha256) {
      const actual = createHash("sha256").update(await readFile(archive)).digest("hex");
      if (actual !== entry.sha256) {
        throw new Error(`Checksum mismatch for ${entry.id}: ${entry.download}`);
      }
    }
    return this.host.installFromArchive(archive);
  }

  getPluginData(pluginId: string): unknown {
    return this.host.getData(pluginId);
  }

  async setPluginData(pluginId: string, data: unknown): Promise<void> {
    await this.host.setData(pluginId, data);
  }

  pluginSettings(pluginId: string): Record<string, string | number | boolean> {
    return this.host.getPluginSettings(pluginId);
  }

  async setPluginSettings(
    pluginId: string,
    patch: Record<string, string | number | boolean>,
  ): Promise<void> {
    await this.host.setPluginSettings(pluginId, patch);
  }

  pluginSecretKeys(pluginId: string): Promise<string[]> {
    return this.secrets.keys(pluginId);
  }

  async hasPluginSecret(pluginId: string, key: string): Promise<boolean> {
    return (await this.secrets.read(pluginId, key)) !== undefined;
  }

  async setPluginSecret(pluginId: string, key: string, value: string): Promise<void> {
    await this.secrets.write(pluginId, key, value);
  }

  async deletePluginSecret(pluginId: string, key: string): Promise<void> {
    await this.secrets.remove(pluginId, key);
  }

  invokePluginRpc(
    targetId: string,
    callerId: string,
    channel: string,
    payload?: unknown,
  ): Promise<unknown> {
    return this.host.invokeRpc(targetId, channel, payload, callerId);
  }

  consumePluginExport(pluginId: string, id: string): unknown {
    return this.host.consumeExport(pluginId, id);
  }

  async invokeCommand(id: string, args?: string): Promise<CommandResult> {
    return this.host.invokeCommand(id, args);
  }

  commands(): CommandSnapshot[] {
    const list = this.host?.commands() ?? [];
    const overrides = this.settings.shortcuts ?? {};
    return list.map((command) =>
      overrides[command.id] !== undefined
        ? { ...command, keybinding: overrides[command.id] || undefined }
        : command,
    );
  }

  closeOverlay(): void {
    this.overlayId = undefined;
    this.overlaySection = undefined;
    this.send({ type: "overlay", close: true });
  }

  showOverlay(id: string, section?: string): void {
    this.overlayId = id;
    this.overlaySection = section;
    this.send({ type: "overlay", id, section });
  }

  toast(message: string, tone = "info"): void {
    this.send({ type: "toast", message, tone });
  }

  async openExternal(url: string): Promise<void> {
    const target = externalTarget(url);
    if (target.kind === "file") {
      const error = await shell.openPath(target.value);
      if (error) throw new Error(error);
      return;
    }
    await shell.openExternal(target.value);
  }

  /** Resolves `auto` against the interface language so engines stay locale-agnostic. */
  private replyLocale(): Locale {
    const preference = this.settings.replyLanguage ?? "auto";
    return preference === "auto"
      ? resolveLocale(storedLocalePreference(this.settings.language), app.getLocale())
      : preference;
  }

  private syncReplyLanguage(): void {
    const locale = this.replyLocale();
    for (const engine of this.runtime.list()) engine.setReplyLanguage(locale);
  }

  /**
   * A DMG build should read like a product, not a checkout: builtin plugin and
   * extension plumbing is hidden unless the env override asks for it.
   */
  private hideInternals(): boolean {
    if (process.env.WANDERPILOT_HIDE_INTERNALS === "1") return true;
    if (process.env.WANDERPILOT_SHOW_INTERNALS === "1") return false;
    return this.options.packaged === true;
  }

  /**
   * What this build chooses to show.
   *
   * `hideInternals` hides the plumbing a user did not install themselves.
   * `experimental` is a different question: a feature that is not finished enough
   * to be the first thing someone sees, but is still shipped and still reachable.
   * Keeping them separate means DSH plugins can stay visible while the DSH market
   * is still settling, and the market can be turned on for a build without also
   * exposing builtin plugins and internals.
   */
  private distributionInfo(): {
    hideInternals: boolean;
    experimental: boolean;
    author: string;
  } {
    return {
      hideInternals: this.hideInternals(),
      experimental: this.experimental(),
      author: "wandergis",
    };
  }

  /**
   * Unfinished features are on in a development checkout and off in a shipped
   * build, with either overridable — the point is that a release does not have to
   * remember to flip a flag, and a curious user does not have to build from source
   * to look.
   */
  private experimental(): boolean {
    if (process.env.WANDERPILOT_EXPERIMENTAL === "1") return true;
    if (process.env.WANDERPILOT_EXPERIMENTAL === "0") return false;
    return this.options.packaged !== true;
  }

  private bundledSkillNames(): Set<string> {
    return new Set(
      (this.engine?.listSkills() ?? [])
        .filter((skill) => skill.bundled)
        .map((skill) => skill.name),
    );
  }

  /**
   * Measures every candidate registry so the settings page can show which one
   * is actually fastest from this machine. Takes URLs from the caller rather
   * than reading settings: the point is to compare options the user has not
   * committed to yet.
   */
  async probeNetwork(input: unknown): Promise<unknown> {
    const value = (input ?? {}) as { python?: unknown; npm?: unknown };
    const list = (candidate: unknown): string[] =>
      Array.isArray(candidate) ? candidate.filter((item): item is string => typeof item === "string") : [];
    return probeRegistries({ python: list(value.python), npm: list(value.npm) });
  }

  async getSettings(): Promise<Record<string, unknown>> {
    const state = this.engine.getState();
    return {
      cwd: this.options.cwd,
      language: storedLocalePreference(this.settings.language),
      replyLanguage: this.settings.replyLanguage ?? "auto",
      replyLanguageResolved: this.replyLocale(),
      distribution: this.distributionInfo(),
      appVersion: this.options.appVersion,
      profileDir: state.profileDir,
      sessionPath: state.sessionPath,
      piVersion: this.engine.piVersion,
      themeId: this.host.themes.getActiveId(),
      uiFont: this.settings.uiFont ?? "",
      fileTree: this.settings.fileTree ?? {},
      pluginCount: this.host.list().filter((plugin) => plugin.status === "active").length,
      native: state.native,
      model: state.model,
      // Kept in step with DEFAULT_TERMINAL_FONT in plugins/builtin/shared/fonts.mjs:
      // the settings picker and the terminal resolve an empty value the same way.
      terminal: this.settings.terminal ?? { fontFamily: "menlo", fontSize: 11 },
      network: this.settings.network ?? {},
      // Top-level, not inside `network`: this is where the app looks for plugin
      // packages, not a mirror for a package manager the agent shells out to.
      marketUrl: this.settings.marketUrl ?? "",
      disabledSkills: this.settings.disabledSkills ?? [],
      notifications: {
        enabled: this.settings.notifications?.enabled !== false,
        onlyWhenUnfocused: this.settings.notifications?.onlyWhenUnfocused !== false,
      },
      memory: this.memoryInjection(),
      shortcuts: this.settings.shortcuts ?? {},
      stopShortcut: this.settings.stopShortcut === true,
      layout: this.settings.layout ?? {},
      drafts: this.settings.drafts ?? {},
    };
  }

  async updateSettings(patch: Record<string, unknown>): Promise<void> {
    if (typeof patch.language === "string") {
      const next =
        patch.language === "zh-CN" || patch.language === "en" ? patch.language : "system";
      if (this.settings.language !== next) {
        this.settings.language = next;
        await this.writeSettings();
        this.host?.setLocale(resolveLocale(next, app.getLocale()));
        this.send({ type: "settings", settings: { language: next } });
        this.options.onLanguageChange?.(next);
        // `auto` reply language follows the interface, so engines re-read it.
        this.syncReplyLanguage();
      }
    }
    if (typeof patch.replyLanguage === "string") {
      const next: ReplyLanguage =
        patch.replyLanguage === "zh-CN" || patch.replyLanguage === "en"
          ? patch.replyLanguage
          : "auto";
      if (this.settings.replyLanguage !== next) {
        this.settings.replyLanguage = next;
        await this.writeSettings();
        this.send({ type: "settings", settings: { replyLanguage: next } });
        this.syncReplyLanguage();
      }
    }
    if (typeof patch.themeId === "string") await this.applyTheme(patch.themeId);
    if (typeof patch.uiFont === "string") {
      const next = patch.uiFont.trim().slice(0, 120);
      if (next !== (this.settings.uiFont ?? "")) {
        this.settings.uiFont = next;
        await this.writeSettings();
        this.send({ type: "settings", settings: { uiFont: next } });
        this.scheduleState();
      }
    }
    if (typeof patch.marketUrl === "string") {
      // `""` is a value, not an absence: it means "bundled only", which is how a
      // user turns a remote market back off.
      const next = patch.marketUrl.trim();
      if (next !== (this.settings.marketUrl ?? "")) {
        this.settings.marketUrl = next;
        await this.writeSettings();
        this.send({ type: "settings", settings: { marketUrl: next } });
      }
    }
    if (patch.fileTree && typeof patch.fileTree === "object") {
      const tree = patch.fileTree as { showHidden?: unknown; respectGitignore?: unknown };
      const next = { ...this.settings.fileTree };
      let changed = false;
      if (typeof tree.showHidden === "boolean" && tree.showHidden !== next.showHidden) {
        next.showHidden = tree.showHidden;
        changed = true;
      }
      if (
        typeof tree.respectGitignore === "boolean" &&
        tree.respectGitignore !== next.respectGitignore
      ) {
        next.respectGitignore = tree.respectGitignore;
        changed = true;
      }
      if (changed) {
        this.settings.fileTree = next;
        await this.writeSettings();
        this.send({ type: "settings", settings: { fileTree: next } });
      }
    }
    if (patch.model && typeof patch.model === "object") {
      const model = patch.model as { provider?: string; id?: string };
      if (model.provider && model.id) await this.setModel(model.provider, model.id);
    }
    if (patch.terminal && typeof patch.terminal === "object") {
      const terminal = patch.terminal as { fontFamily?: unknown; fontSize?: unknown };
      const next = { ...this.settings.terminal };
      // Long enough for a pasted CSS stack, short enough to reject junk.
      if (typeof terminal.fontFamily === "string" && terminal.fontFamily.length <= 256) {
        next.fontFamily = terminal.fontFamily;
      }
      if (
        typeof terminal.fontSize === "number" &&
        Number.isFinite(terminal.fontSize) &&
        terminal.fontSize >= 9 &&
        terminal.fontSize <= 22
      ) {
        next.fontSize = Math.round(terminal.fontSize);
      }
      this.settings.terminal = next;
      await this.writeSettings();
      this.send({ type: "settings", settings: { terminal: next } });
    }
    if (patch.notifications && typeof patch.notifications === "object") {
      const notifications = patch.notifications as {
        enabled?: unknown;
        onlyWhenUnfocused?: unknown;
      };
      const next = {
        enabled: this.settings.notifications?.enabled !== false,
        onlyWhenUnfocused: this.settings.notifications?.onlyWhenUnfocused !== false,
      };
      if (typeof notifications.enabled === "boolean") next.enabled = notifications.enabled;
      if (typeof notifications.onlyWhenUnfocused === "boolean") {
        next.onlyWhenUnfocused = notifications.onlyWhenUnfocused;
      }
      this.settings.notifications = next;
      await this.writeSettings();
      this.send({ type: "settings", settings: { notifications: next } });
    }
    if (typeof patch.stopShortcut === "boolean") {
      this.settings.stopShortcut = patch.stopShortcut;
      await this.writeSettings();
      this.send({ type: "settings", settings: { stopShortcut: this.settings.stopShortcut } });
    }
    if (patch.shortcuts && typeof patch.shortcuts === "object") {
      const known = new Set((this.host?.commands() ?? []).map((command) => command.id));
      const next: Record<string, string> = {};
      for (const [id, raw] of Object.entries(patch.shortcuts)) {
        if (!known.has(id) || typeof raw !== "string") continue;
        if (!raw.trim()) continue;
        const binding = normalizeBinding(raw);
        if (!binding) throw new Error(`Unsupported shortcut: ${raw}`);
        next[id] = binding;
      }
      const effective = (this.host?.commands() ?? []).map((command) => ({
        id: command.id,
        keybinding: next[command.id] ?? command.keybinding,
      }));
      const duplicate = duplicateBinding(effective);
      if (duplicate) throw new Error(`Shortcut conflict: ${duplicate}`);
      this.settings.shortcuts = next;
      await this.writeSettings();
      this.send({ type: "commands", commands: this.commands() });
      this.send({ type: "settings", settings: { shortcuts: next } });
    }
    if (patch.layout && typeof patch.layout === "object") {
      const layout = patch.layout as {
        sidebarWidth?: unknown;
        inspectorWidth?: unknown;
        panel?: unknown;
        sidebarCollapsed?: unknown;
        railVisible?: unknown;
        sidebarVisible?: unknown;
        inspectorVisible?: unknown;
        statusbarVisible?: unknown;
        islands?: unknown;
      };
      const next = { ...this.settings.layout };
      if (
        typeof layout.sidebarWidth === "number" &&
        Number.isFinite(layout.sidebarWidth) &&
        layout.sidebarWidth >= 200 &&
        layout.sidebarWidth <= 420
      ) {
        next.sidebarWidth = Math.round(layout.sidebarWidth);
      }
      if (
        typeof layout.inspectorWidth === "number" &&
        Number.isFinite(layout.inspectorWidth) &&
        layout.inspectorWidth >= 280 &&
        layout.inspectorWidth <= 680
      ) {
        next.inspectorWidth = Math.round(layout.inspectorWidth);
      }
      if (
        typeof layout.panel === "string" &&
        layout.panel.length > 0 &&
        layout.panel.length <= 120
      ) {
        next.panel = layout.panel;
      }
      if (typeof layout.sidebarCollapsed === "boolean") {
        next.sidebarCollapsed = layout.sidebarCollapsed;
      }
      if (typeof layout.railVisible === "boolean") next.railVisible = layout.railVisible;
      if (typeof layout.sidebarVisible === "boolean") next.sidebarVisible = layout.sidebarVisible;
      if (typeof layout.inspectorVisible === "boolean") {
        next.inspectorVisible = layout.inspectorVisible;
      }
      if (typeof layout.statusbarVisible === "boolean") {
        next.statusbarVisible = layout.statusbarVisible;
      }
      if (typeof layout.islands === "boolean") next.islands = layout.islands;
      this.settings.layout = next;
      await this.writeSettings();
      this.send({ type: "settings", settings: { layout: next } });
    }
    if (patch.drafts !== undefined) {
      this.settings.drafts = sanitizeDrafts(patch.drafts);
      await this.writeSettings();
    }
    if (patch.network !== undefined) {
      const incoming = (patch.network ?? {}) as Record<string, unknown>;
      const text = (value: unknown): string | undefined =>
        typeof value === "string" && value.trim() ? value.trim() : undefined;
      const mode =
        incoming.proxyMode === "none" ||
        incoming.proxyMode === "system" ||
        incoming.proxyMode === "custom"
          ? incoming.proxyMode
          : undefined;
      this.settings.network = {
        pythonIndex: text(incoming.pythonIndex),
        npmRegistry: text(incoming.npmRegistry),
        proxyMode: mode,
        proxy: text(incoming.proxy),
      };
      await this.writeSettings();
      // Take effect immediately: the next `bash` call should already use the
      // new registry, without a restart.
      applyNetworkEnvironment(this.settings.network);
      this.send({ type: "settings", settings: { network: this.settings.network } });
    }
  }

  async listFiles(path?: string): Promise<FileTreeEntry[]> {
    const target = this.resolveFile(path || this.options.cwd);
    const entries = await readdir(target, { withFileTypes: true });
    const result: FileTreeEntry[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".pi" && entry.name !== ".workbench") {
        if (entry.name !== ".gitignore" && entry.name !== ".npmrc") continue;
      }
      if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) continue;
      const full = join(target, entry.name);
      const info = await stat(full);
      result.push({
        name: entry.name,
        path: full,
        relativePath: relative(this.options.cwd, full),
        type: entry.isDirectory() ? "directory" : "file",
        size: info.size,
        modified: info.mtime.toISOString(),
      });
    }
    return result.sort((a, b) => {
      if (a.type !== b.type) return a.type === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async listTree(): Promise<string[]> {
    return collectWorkspacePaths(this.options.cwd, {
      showHidden: this.settings.fileTree?.showHidden === true,
      respectGitignore: this.settings.fileTree?.respectGitignore !== false,
    });
  }

  /**
   * Which of `paths` exist on disk.
   *
   * The renderer asks this before turning a path a reply merely mentions into
   * an artifact row: a model offering "shall I generate index.html?" has not
   * created anything, and a row pointing at a missing file is worse than none.
   * Paths outside the workspace or with a `..` segment never resolve, so the
   * answer cannot leak arbitrary filesystem existence.
   */
  async existingPaths(paths: string[]): Promise<string[]> {
    return paths.flatMap((path) => {
      const target = resolveInside(this.options.cwd, path);
      return target && existsSync(target) ? [target] : [];
    });
  }

  /**
   * Gate for `wander-media`: only a real media file on disk is servable. Keeping
   * the check here means the protocol has no path-escaping logic of its own —
   * the same `resolveFile` rules that govern every other file read apply.
   */
  isMediaPath(path: string): boolean {
    if (!MEDIA_EXTENSIONS.has(extname(path).toLowerCase())) return false;
    try {
      return existsSync(this.resolveFile(path));
    } catch {
      return false;
    }
  }

  async readFile(path: string): Promise<FilePreview> {
    const target = this.resolveFile(path);
    const info = await stat(target);
    const extension = extname(target).toLowerCase();
    const base = {
      path: target,
      relativePath: relative(this.options.cwd, target),
      name: basename(target),
      size: info.size,
      modified: info.mtime.toISOString(),
    };
    if (info.isDirectory()) return { ...base, kind: "directory" };
    // Media never gets buffered: a video can be hundreds of megabytes, and the
    // renderer streams it through `wander-media` instead. Answer before reading.
    if (MEDIA_EXTENSIONS.has(extension)) {
      return {
        ...base,
        kind: MEDIA_VIDEO_EXTENSIONS.has(extension) ? "video" : "audio",
      };
    }
    const buffer = await readFile(target);
    if (IMAGE_EXTENSIONS.has(extension) && buffer.length < 8 * 1024 * 1024) {
      const mime =
        extension === ".svg" ? "image/svg+xml" : extension === ".jpg" ? "image/jpeg" : `image/${extension.slice(1)}`;
      return {
        ...base,
        kind: "image",
        dataUrl: `data:${mime};base64,${buffer.toString("base64")}`,
      };
    }
    const binary = buffer.subarray(0, 4096).includes(0) && !TEXT_EXTENSIONS.has(extension);
    if (binary) return { ...base, kind: "binary" };
    return {
      ...base,
      kind: "text",
      content: buffer.subarray(0, 1024 * 1024).toString("utf8"),
      language: extension.replace(".", "") || "text",
    };
  }

  async saveFile(
    path: string,
    content: string,
    expectedModified?: string,
  ): Promise<FilePreview> {
    const target = this.resolveFile(path);
    const info = await stat(target);
    if (info.isDirectory()) throw new Error("Directories cannot be edited.");
    if (Buffer.byteLength(content, "utf8") > MAX_EDIT_BYTES) {
      throw new Error("Edited content is larger than 1 MB.");
    }
    const buffer = await readFile(target);
    const guard = editability(info.size, buffer.subarray(0, 4096));
    if (!guard.ok) throw new Error(guard.reason);
    if (isStale(info.mtime.toISOString(), expectedModified)) {
      throw new Error("File changed on disk since you opened it. Reopen it before saving.");
    }
    await writeFile(target, content, "utf8");
    this.send({ type: "agent" });
    return this.readFile(target);
  }

  recentArtifacts(): string[] {
    const session = this.engine?.getState().sessionPath ?? "default";
    const entries = this.artifactsBySession.get(session);
    if (!entries) return [];
    const live: Array<[string, { source: ArtifactSource; at: number }]> = [];
    for (const entry of entries) {
      if (existsSync(entry[0])) live.push(entry);
      else entries.delete(entry[0]);
    }
    return live
      .sort((a, b) => b[1].at - a[1].at)
      .map(([path]) => path);
  }

  async listArtifacts(): Promise<ArtifactEntry[]> {
    const session = this.engine?.getState().sessionPath ?? "default";
    const entries = this.artifactsBySession.get(session);
    if (!entries) return [];
    const changes = new Map(
      (this.engine?.listChanges() ?? []).map((change) => [resolve(change.path), change]),
    );
    const rows = await Promise.all(
      [...entries.entries()].map(async ([path, meta]) => {
        let size = 0;
        let modified = "";
        let exists = true;
        try {
          const info = await stat(path);
          size = info.size;
          modified = info.mtime.toISOString();
        } catch {
          exists = false;
        }
        const change = changes.get(resolve(path));
        return {
          entry: {
            ...artifactEntry({
              cwd: this.options.cwd,
              path,
              source: meta.source,
              size,
              modified,
              exists,
            }),
            ...(change
              ? {
                  change: {
                    status: change.status,
                    additions: change.additions,
                    deletions: change.deletions,
                  },
                }
              : {}),
          },
          at: meta.at,
        };
      }),
    );
    const live = rows.filter((row) => row.entry.exists);
    for (const row of rows) {
      if (!row.entry.exists) entries.delete(row.entry.path);
    }
    return live.toSorted((a, b) => b.at - a.at).map((row) => row.entry);
  }

  async artifactThumbnail(path: string): Promise<string | undefined> {
    const target = resolve(isAbsolute(path) ? path : join(this.options.cwd, path));
    const extension = extname(target).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(extension)) {
      return undefined;
    }
    let modified = 0;
    try {
      modified = (await stat(target)).mtimeMs;
    } catch {
      return undefined;
    }
    const cached = this.thumbnails.get(target);
    if (cached?.modified === modified) return cached.dataUrl;
    let dataUrl: string | undefined;
    if (extension === ".svg") {
      const buffer = await readFile(target).catch(() => undefined);
      if (buffer && buffer.length < 1024 * 1024) {
        dataUrl = `data:image/svg+xml;base64,${buffer.toString("base64")}`;
      }
    } else {
      const image = nativeImage.createFromPath(target);
      if (!image.isEmpty()) {
        const width = image.getSize().width;
        const resized = width > 360 ? image.resize({ width: 360, quality: "good" }) : image;
        dataUrl = resized.toDataURL();
      }
    }
    this.thumbnails.set(target, { modified, dataUrl });
    while (this.thumbnails.size > 80) {
      const oldest = this.thumbnails.keys().next().value;
      if (!oldest) break;
      this.thumbnails.delete(oldest);
    }
    return dataUrl;
  }

  async transcriptImages(sessionPath: string, callId: string): Promise<PromptImage[]> {
    if (!this.engine) return [];
    return this.engine.readTranscriptImages(sessionPath, callId);
  }

  /**
   * Full-size image for the lightbox. Thumbnails are capped at 360px, which is
   * too coarse for a full-screen preview, so this resizes on demand instead of
   * caching a large data URL per artifact.
   */
  async artifactImage(
    path: string,
    max = 1800,
  ): Promise<{ dataUrl: string; width?: number; height?: number } | undefined> {
    const target = resolve(isAbsolute(path) ? path : join(this.options.cwd, path));
    const extension = extname(target).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"].includes(extension)) {
      return undefined;
    }
    if (extension === ".svg") {
      const buffer = await readFile(target).catch(() => undefined);
      if (!buffer || buffer.length > 4 * 1024 * 1024) return undefined;
      return { dataUrl: `data:image/svg+xml;base64,${buffer.toString("base64")}` };
    }
    const image = nativeImage.createFromPath(target);
    if (image.isEmpty()) return undefined;
    const size = image.getSize();
    const scale = Math.min(1, max / Math.max(size.width, size.height));
    const resized =
      scale < 1
        ? image.resize({
            width: Math.round(size.width * scale),
            height: Math.round(size.height * scale),
            quality: "best",
          })
        : image;
    const output = resized.getSize();
    return { dataUrl: resized.toDataURL(), width: output.width, height: output.height };
  }

  /**
   * Version check against the release host.
   *
   * Cached per run: the menu item and the automatic check share one request, and
   * a user hammering "Check for updates" cannot turn into a request loop.
   */
  async checkForUpdate(): Promise<UpdateStatus> {
    const current = this.options.appVersion;
    if (this.updateStatus && Date.now() - (this.updateStatus.checkedAt ?? 0) < 60_000) {
      return this.updateStatus;
    }
    this.updateStatus = await checkForUpdate({ current });
    return this.updateStatus;
  }

  async search(query: string): Promise<SearchResults> {
    const needle = query.trim();
    if (needle.length < 2) return { sessions: [], files: [] };
    const [sessions, files] = await Promise.all([
      searchSessions(join(this.options.appDataDir, "sessions"), needle),
      searchFiles(this.options.cwd, needle),
    ]);
    return { sessions, files };
  }

  async openFile(path: string, line?: number): Promise<void> {
    const target = this.resolveFile(path);
    this.rememberArtifact(target, "opened");
    this.send({ type: "file", action: "open", path: target, line });
    this.send({ type: "agent" });
  }

  async renameFile(path: string, name: string): Promise<FilePreview> {
    const target = this.resolveFile(path);
    const clean = name.trim();
    if (!clean || clean === "." || clean === ".." || /[/\\]/.test(clean)) {
      throw new Error("Enter a file name without slashes.");
    }
    const next = join(dirname(target), clean);
    this.assertInsideWorkspace(next);
    if (next !== target && existsSync(next)) throw new Error(`Already exists: ${clean}`);
    await rename(target, next);
    for (const [session, entries] of this.artifactsBySession) {
      const updated = new Map<string, { source: ArtifactSource; at: number }>();
      for (const [entry, meta] of entries) {
        const moved =
          entry === target
            ? next
            : entry.startsWith(`${target}/`)
              ? `${next}${entry.slice(target.length)}`
              : entry;
        updated.set(moved, meta);
      }
      this.artifactsBySession.set(session, updated);
    }
    this.send({ type: "agent" });
    return this.readFile(next);
  }

  async deleteFile(path: string): Promise<void> {
    const target = this.resolveFile(path);
    if (target === this.options.cwd) throw new Error("Refusing to delete the workspace root.");
    this.assertInsideWorkspace(target);
    await rm(target, { recursive: true, force: false });
    for (const entries of this.artifactsBySession.values()) {
      for (const entry of entries.keys()) {
        if (entry === target || entry.startsWith(`${target}/`)) entries.delete(entry);
      }
    }
    this.send({ type: "agent" });
  }

  async revealFile(path: string): Promise<void> {
    shell.showItemInFolder(this.resolveFile(path));
  }

  async saveFileCopy(path: string): Promise<string | undefined> {
    const source = this.resolveFile(path);
    const info = await stat(source);
    if (info.isDirectory()) throw new Error("Folders cannot be saved as a copy.");
    const options = {
      title: "Save a copy",
      defaultPath: basename(source),
      buttonLabel: "Save copy",
    };
    const result = this.window
      ? await dialog.showSaveDialog(this.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return undefined;
    await copyFile(source, result.filePath);
    return result.filePath;
  }

  /**
   * Puts an image on the clipboard from bytes the renderer produced.
   *
   * The renderer cannot call `clipboard.writeImage` — that is a main-process
   * API. It can produce a PNG (a canvas `toBlob`, or the original file), so the
   * bytes come across and become a native image here.
   */
  copyImageBytes(bytes: Uint8Array): boolean {
    if (bytes.byteLength === 0) return false;
    const image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image.isEmpty()) return false;
    clipboard.writeImage(image);
    return true;
  }

  /** Copies a rendered region (for example a widget iframe) as a PNG image. */
  async copyScreenshot(rect: CaptureRect): Promise<boolean> {
    if (!this.window || rect.width < 1 || rect.height < 1) return false;
    const image = await this.window.webContents.capturePage({
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.width)),
      height: Math.max(1, Math.round(rect.height)),
    });
    if (image.isEmpty()) return false;
    clipboard.writeImage(image);
    return true;
  }

  /**
   * Widget captures used to clip the visible iframe, so anything below the
   * fold (and the scrollbar gutter) was lost. Render the same document in a
   * hidden window, wait for its scripts and full height, then copy the whole
   * page. The window is never shown, so it does not steal focus.
   */
  async copyDocumentScreenshot(input: {
    document: string;
    script?: string;
    width?: number;
  }): Promise<boolean> {
    if (!input.document) return false;
    const width = Math.min(1600, Math.max(280, Math.round(input.width ?? 720)));
    const file = join(
      app.getPath("temp"),
      `wander-document-shot-${Date.now()}-${Math.random().toString(36).slice(2)}.html`,
    );
    await writeFile(file, input.document, "utf8");
    const win = new BrowserWindow({
      show: false,
      width,
      height: 900,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    try {
      await win.loadFile(file);
      if (input.script) {
        await win.webContents.executeJavaScript(input.script, true).catch(() => undefined);
      }
      // Widgets load CDN scripts; wait for the runtime to finish them, then let
      // fonts, canvas draws and three.js settle before reading the height.
      for (let attempt = 0; attempt < 60; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const status = await win.webContents
          .executeJavaScript("document.documentElement.dataset.widgetScripts || ''", true)
          .catch(() => "");
        if (status === "done" || status === "error") break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      let previous = 0;
      let height = 0;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const measured = await win.webContents
          .executeJavaScript("document.documentElement.scrollHeight", true)
          .catch(() => 0);
        height = Math.max(0, Math.round(Number(measured) || 0));
        if (height > 40 && Math.abs(height - previous) < 2) break;
        previous = height;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const fullHeight = Math.min(6000, Math.max(120, height));
      win.setContentSize(width, fullHeight);
      await new Promise((resolve) => setTimeout(resolve, 350));
      const image = await win.webContents.capturePage();
      if (image.isEmpty()) return false;
      clipboard.writeImage(image);
      return true;
    } finally {
      win.destroy();
      await rm(file, { force: true }).catch(() => undefined);
    }
  }

  async saveTextFile(input: SaveTextFileInput): Promise<string | undefined> {
    if (!input.content) return undefined;
    const options = {
      title: input.title ?? "Save file",
      defaultPath: basename(input.defaultName || "export.txt"),
      buttonLabel: input.buttonLabel ?? "Save",
      filters: input.filters,
    };
    const result = this.window
      ? await dialog.showSaveDialog(this.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return undefined;
    await writeFile(result.filePath, input.content, "utf8");
    return result.filePath;
  }

  /**
   * Base64 bytes to a file chosen in the native save dialog.
   *
   * Exists because a renderer-side `<a download>` does not save anything here:
   * the click succeeds, nothing throws, and the file is never written, since
   * there is no `will-download` handler to catch what Electron's download
   * manager hands it. ssh-deck showed "已保存" over an empty Downloads folder.
   */
  async saveBinaryFile(input: SaveBinaryFileInput): Promise<string | undefined> {
    if (!input.data) return undefined;
    const options = {
      title: input.title ?? "Save file",
      defaultPath: basename(input.defaultName || "download.bin"),
      buttonLabel: input.buttonLabel ?? "Save",
      filters: input.filters,
    };
    const result = this.window
      ? await dialog.showSaveDialog(this.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return undefined;
    await writeFile(result.filePath, Buffer.from(input.data, "base64"));
    return result.filePath;
  }

  /**
   * A native open dialog. Returns absolute paths, or undefined when cancelled.
   *
   * `properties` is built from `multiple` rather than always allowing it: a
   * caller that expects one file should not have to guard against an array of
   * three, and the dialog should not invite a selection it will silently ignore.
   */
  async pickFile(input: PickFileInput = {}): Promise<string[] | undefined> {
    const options = {
      title: input.title ?? "Choose a file",
      ...(input.defaultPath ? { defaultPath: input.defaultPath } : {}),
      buttonLabel: input.buttonLabel ?? "Choose",
      filters: input.filters,
      properties: [
        "openFile",
        ...(input.multiple ? (["multiSelections"] as const) : []),
      ] as Array<"openFile" | "multiSelections">,
    };
    const result = this.window
      ? await dialog.showOpenDialog(this.window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return undefined;
    return result.filePaths;
  }

  async openFileExternal(path: string): Promise<void> {
    const error = await shell.openPath(this.resolveFile(path));
    if (error) throw new Error(error);
  }

  listChanges(): SessionChange[] {
    return this.engine?.listChanges() ?? [];
  }

  async revertChange(path: string): Promise<void> {
    const target = resolve(isAbsolute(path) ? path : join(this.options.cwd, path));
    this.assertInsideWorkspace(target);
    const change = this.engine?.getChange(target);
    if (!change) throw new Error("This file has no tracked change in the current session.");
    if (change.status !== "created" && change.diff.before === undefined) {
      throw new Error("This change is too large to revert automatically.");
    }
    if (change.status === "created") {
      await rm(target, { force: true });
    } else {
      await writeFile(target, change.diff.before ?? "", "utf8");
    }
    this.engine.forgetChange(target);
    this.send({
      type: "toast",
      message: `Reverted ${change.relativePath}`,
      tone: "success",
    });
  }

  async revertHunk(path: string, index: number): Promise<SessionChange | undefined> {
    const change = await this.engine.revertHunk(path, index);
    this.send({
      type: "ui-event",
      name: "workbench:files-restored",
      payload: { paths: [path] },
    });
    return change;
  }

  turnCheckpoints() {
    return this.engine?.listTurnCheckpoints() ?? [];
  }

  async restoreTurnFiles(turnId: string): Promise<TurnFileSummary[]> {
    const files = await this.engine.restoreTurn(turnId);
    this.send({ type: "agent" });
    this.send({
      type: "ui-event",
      name: "workbench:files-restored",
      payload: { paths: files.map((file) => file.relativePath) },
    });
    return files;
  }

  gitStatus() {
    return this.git.status();
  }

  gitDiff(path: string, staged: boolean) {
    return this.git.diff(path, staged);
  }

  gitStage(paths: string[]) {
    return this.git.stage(paths);
  }

  gitUnstage(paths: string[]) {
    return this.git.unstage(paths);
  }

  gitCommit(message: string) {
    return this.git.commit(message);
  }

  gitLog(limit?: number) {
    return this.git.log(limit);
  }

  gitCommitDetail(ref: string) {
    return this.git.commitDetail(ref);
  }

  gitInit() {
    return this.git.init();
  }

  gitBranches() {
    return this.git.branches();
  }

  gitWorktrees() {
    return this.git.listWorktrees();
  }

  /** Creates a worktree under the app profile without switching the workspace. */
  async gitAddWorktree(options?: WorktreeAddOptions) {
    const parent = join(this.options.appDataDir, "worktrees");
    await mkdir(parent, { recursive: true });
    return this.git.addWorktree(parent, options);
  }

  gitRemoveWorktree(path: string, force = false) {
    return this.removeWorktree(path, force);
  }

  gitPruneWorktrees() {
    return this.git.pruneWorktrees();
  }

  gitSubmodules() {
    return this.git.listSubmodules();
  }

  gitUpdateSubmodules(paths?: string[]) {
    return this.git.updateSubmodules(paths);
  }

  gitUpdateSubmodulesRemote(paths?: string[]) {
    return this.git.updateSubmodulesRemote(paths);
  }

  gitAddSubmodule(options: SubmoduleAddOptions) {
    return this.git.addSubmodule(options);
  }

  gitSyncSubmodules() {
    return this.git.syncSubmodules();
  }

  terminalRun(command: string) {
    return this.terminal.run(command);
  }

  terminalStop(id: string) {
    return this.terminal.stop(id);
  }

  terminalList() {
    return this.terminal.list();
  }

  terminalSessionStatus(id?: string) {
    return this.terminal.sessionStatus(id);
  }

  terminalSessions() {
    return this.terminal.sessionsList();
  }

  terminalCreateSession() {
    return this.terminal.createSession();
  }

  terminalSelectSession(id: string) {
    return this.terminal.selectSession(id);
  }

  terminalStartSession() {
    return this.terminal.startSession();
  }

  terminalWriteSession(data: string, id?: string) {
    return this.terminal.writeSession(data, id);
  }

  terminalResizeSession(cols: number, rows: number, id?: string) {
    return this.terminal.resizeSession(cols, rows, id);
  }

  terminalStopSession(id?: string) {
    return this.terminal.stopSession(id);
  }

  terminalCloseSession(id?: string) {
    return this.terminal.closeSession(id);
  }

  terminalRestartSession(id?: string) {
    return this.terminal.restartSession(id);
  }

  browserStatus(tabId?: string) {
    return this.browser.status(tabId);
  }

  browserTabs() {
    return this.browser.tabsList();
  }

  browserBindTab(tabId: string, guestId: number) {
    return this.browser.bindTab(tabId, guestId);
  }

  browserUnbindTab(tabId: string) {
    return this.browser.unbindTab(tabId);
  }

  browserSelectTab(tabId: string) {
    return this.browser.selectTab(tabId);
  }

  browserNavigate(url: string, tabId?: string) {
    return this.browser.navigate(url, tabId);
  }

  browserCdp(method: string, params?: Record<string, unknown>, tabId?: string) {
    return this.browser.cdp(method, params, tabId);
  }

  browserEvaluate(expression: string, tabId?: string) {
    return this.browser.evaluate(expression, tabId);
  }

  browserClick(selector: string, tabId?: string) {
    return this.browser.click(selector, tabId);
  }

  browserType(text: string, selector?: string, tabId?: string) {
    return this.browser.type(text, selector, tabId);
  }

  browserSnapshot(limit?: number, tabId?: string) {
    return this.browser.snapshot(limit, tabId);
  }

  browserScreenshot(tabId?: string, options?: { mode?: "content" | "viewport" }) {
    return this.browser.screenshot(tabId, options);
  }

  browserCaptureImage(
    tabId?: string,
    rect?: { x: number; y: number; width: number; height: number },
  ) {
    return this.browser.captureImage(tabId, rect);
  }

  browserDevTools(action: "open" | "close", tabId?: string) {
    return action === "open" ? this.browser.openDevTools(tabId) : this.browser.closeDevTools(tabId);
  }

  async capabilities(): Promise<AgentCapabilities> {
    const state = this.engine.getState();
    let config: unknown;
    try {
      config = JSON.parse(await readFile(join(state.profileDir, "mcp.json"), "utf8"));
    } catch {
      config = undefined;
    }
    return {
      tools: state.tools,
      skills: state.skills,
      mcpServers: summarizeMcpServers(config),
      native: state.native,
    };
  }

  /** Live pi-subagents fleet for the activity strip and the agent service. */
  subagents(): SubagentRun[] {
    return this.engine.getSubagents();
  }

  subagentChat(id: string) {
    return this.engine.subagentChat(id);
  }

  private handleUiEvent(engine: PiEngine, event: PiUiEvent): void {
    if (this.starting.has(engine)) return;
    if (event.type === "tool-start" && event.artifactPath) {
      const source: ArtifactSource =
        event.name === "write" || event.name === "edit"
          ? "output"
          : event.name === "read"
            ? "read"
            : "opened";
      this.rememberArtifact(event.artifactPath, source, engine);
    }
    if (event.type === "assistant-end") {
      const cwd = engine.getState().cwd || this.options.cwd;
      // Only a file that is really there counts as a deliverable: a reply that
      // offers "shall I generate index.html?" names a path with nothing behind
      // it, and remembering that would plant a dead entry in the artifact list.
      const cited = referencedArtifacts(event.text, cwd).filter((reference) =>
        existsSync(reference.path),
      );
      for (const reference of cited) this.rememberArtifact(reference.path, "output", engine);
      if (cited.length > 0 && engine === this.engine) this.send({ type: "agent" });
    }
    // A background conversation is not on screen; its transcript is replayed
    // from engine state when the user switches back to it.
    if (engine !== this.engine) {
      if (event.type === "approval-request") {
        this.send({
          type: "toast",
          message: `Blocked a risky command in "${engine.getState().sessionName ?? "a background session"}". Open that session and retry.`,
          tone: "warning",
        });
      }
      return;
    }
    if (event.type === "tool-end") {
      this.send({ type: "agent" });
    }
    this.send({ type: "ui", event, sessionId: engine.sessionId });
  }

  private requestApproval(
    engine: PiEngine,
    request: ApprovalRequest,
    signal?: AbortSignal,
  ): Promise<ApprovalDecision> {
    if (!this.window || this.window.isDestroyed()) return Promise.resolve("deny");
    // The approval card lives in the conversation transcript, so only the
    // visible conversation can ask. Background turns deny instead of hanging.
    if (engine !== this.engine) return Promise.resolve("deny");
    return new Promise((complete) => {
      let settled = false;
      const finish = (decision: ApprovalDecision) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.pendingApprovals.delete(request.id);
        complete(decision);
      };
      const onAbort = () => finish("deny");
      const timer = setTimeout(() => finish("deny"), 60_000);
      this.pendingApprovals.set(request.id, finish);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private rememberArtifact(
    path: string,
    source: ArtifactSource = "opened",
    engine: PiEngine = this.engine,
  ): void {
    // Browser captures are working frames under .workbench; they are cleaned
    // up with the workspace and must not outlive their turn as "artifacts".
    if (this.isTransientShot(path)) return;
    const session = engine?.getState().sessionPath ?? "default";
    const entries = this.artifactsBySession.get(session) ?? new Map();
    const current = entries.get(path);
    entries.delete(path);
    entries.set(path, {
      source: current ? mergeArtifactSource(current.source, source) : source,
      at: Date.now(),
    });
    while (entries.size > 60) {
      const oldest = entries.keys().next().value;
      if (!oldest) break;
      entries.delete(oldest);
    }
    this.artifactsBySession.set(session, entries);
  }

  private isTransientShot(path: string): boolean {
    const shots = resolve(this.options.cwd, ".workbench", "browser-shots");
    const rel = relative(shots, resolve(path));
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  }

  private syncRecentFromTranscript(): void {
    const transcript = this.engine.getState().transcript;
    const cwd = this.engine.getState().cwd || this.options.cwd;
    for (const item of transcript) {
      if (item.kind === "tool" && item.artifactPath) {
        const source: ArtifactSource =
          item.name === "write" || item.name === "edit"
            ? "output"
            : item.name === "read"
              ? "read"
              : "opened";
        this.rememberArtifact(item.artifactPath, source);
      }
      // Scripts and build steps create files no tool call names directly; the
      // reply citing them is the turn's declaration of what it delivered.
      if (item.kind === "assistant" && item.text && !item.streaming) {
        for (const reference of referencedArtifacts(item.text, cwd)) {
          this.rememberArtifact(reference.path, "output");
        }
      }
    }
  }

  private resolveFile(path: string): string {
    const target = resolve(isAbsolute(path) ? path : join(this.options.cwd, path));
    if (!existsSync(target)) throw new Error(`File not found: ${path}`);
    return target;
  }

  private assertInsideWorkspace(target: string): void {
    const rel = relative(this.options.cwd, target);
    if (rel.startsWith("..") || isAbsolute(rel)) throw new Error("Path is outside the workspace");
  }

  private scheduleState(): void {
    if (this.stateTimer) clearTimeout(this.stateTimer);
    this.stateTimer = setTimeout(() => {
      void this.snapshot().then((snapshot) => this.send({ type: "snapshot", snapshot }));
    }, 80);
  }

  private send(event: WorkbenchEvent): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send("workbench:event", event);
    }
  }

  private handleEngineState(engine: PiEngine, state: PiEngineState): void {
    if (this.starting.has(engine)) return;
    const active = engine === this.engine;
    const previous = this.engineStatus.get(engine);
    this.engineStatus.set(engine, state.status);
    if (state.status === "running") {
      if (previous !== "running") this.runningSince.set(engine, Date.now());
    } else {
      this.runningSince.delete(engine);
    }
    this.runtime.reindex(engine);
    if (active) {
      if (state.sessionId && state.sessionId !== this.settings.lastSessionId) {
        this.settings.lastSessionId = state.sessionId;
        void this.writeSettings();
      }
      this.send({ type: "engine", state });
    } else {
      // The transcript stays in the engine; the renderer replays it on switch.
      this.send({ type: "engine", state: { ...state, transcript: [] }, background: true });
    }
    this.scheduleIdleDisposal(engine);
    if (state.status === "running") this.cancelMemoryCapture(engine);
    if (previous === "running" && state.status !== "running") this.scheduleMemoryCapture(engine);
    if (previous !== "running" || state.status === "running") return;
    if (!active && state.sessionId) {
      const kind = state.status === "error" ? "error" : "done";
      this.runtime.markAttention(state.sessionId, kind);
      this.send({ type: "attention", sessionId: state.sessionId, kind });
      this.updateDockBadge();
    }
    if (resolve(state.cwd) === resolve(this.options.cwd)) {
      void this.listSessions().then((sessions) => this.send({ type: "sessions", sessions }));
    }
    if (!Notification.isSupported()) return;
    const policy = {
      enabled: this.settings.notifications?.enabled !== false,
      onlyWhenUnfocused: this.settings.notifications?.onlyWhenUnfocused !== false,
      focused: Boolean(this.window?.isFocused()),
      minimized: Boolean(this.window?.isMinimized()),
    };
    if (!shouldNotifyTurnEnd(policy)) return;
    // Copied first, so this never touched the transcript — but the lint rule
    // cannot see that through the spread, and toReversed says it outright.
    const lastAssistant = state.transcript.toReversed().find((item) => item.kind === "assistant");
    const note = turnEndNotification({
      sessionName: state.sessionName,
      projectName: state.cwd.split("/").filter(Boolean).pop(),
      status: state.status === "error" ? "error" : "idle",
      excerpt:
        lastAssistant?.kind === "assistant" ? lastAssistant.text || state.error : state.error,
    });
    const notification = new Notification(note);
    this.notifications.add(notification);
    const release = () => this.notifications.delete(notification);
    notification.on("close", release);
    notification.on("click", () => {
      release();
      if (!this.window || this.window.isDestroyed()) return;
      if (this.window.isMinimized()) this.window.restore();
      this.window.show();
      this.window.focus();
      if (state.sessionId) {
        void this.openProjectSession(state.cwd, state.sessionId).catch(() => undefined);
      }
    });
    notification.show();
  }

  private cancelMemoryCapture(engine: PiEngine): void {
    const timer = this.memoryTimers.get(engine);
    if (!timer) return;
    clearTimeout(timer);
    this.memoryTimers.delete(engine);
  }

  /** macOS Dock badge: how many background turns are waiting to be opened. */
  private updateDockBadge(): void {
    const count = this.runtime.attentionCount();
    app.dock?.setBadge(count > 0 ? String(count) : "");
  }

  /**
   * Extraction waits for a short idle window so a quick follow-up or steer does
   * not spend a model call on a turn the user is still shaping.
   */
  private scheduleMemoryCapture(engine: PiEngine): void {
    if (!this.host.isActive("builtin.memory") || !this.memoryAutoCapture()) return;
    this.cancelMemoryCapture(engine);
    const timer = setTimeout(() => {
      this.memoryTimers.delete(engine);
      void this.captureMemory(engine);
    }, Number.isFinite(MEMORY_CAPTURE_DELAY) ? Math.max(0, MEMORY_CAPTURE_DELAY) : 15_000);
    timer.unref?.();
    this.memoryTimers.set(engine, timer);
  }

  private async captureMemory(engine: PiEngine): Promise<void> {
    if (!this.host.isActive("builtin.memory") || !this.memoryAutoCapture()) return;
    const state = engine.getState();
    if (state.status === "running" || !state.sessionId || this.memoryExtracting.has(engine)) return;
    const items = engine.transcriptItems;
    const digest = buildMemoryDigest(items);
    const fingerprint = lastAssistantId(items);
    if (!digest || !fingerprint || this.memoryExtracted.get(engine) === fingerprint) return;

    this.memoryExtracting.add(engine);
    try {
      const injection = this.memoryInjection();
      const snapshot = await this.memory.snapshot(
        this.options.cwd,
        injection,
        this.memoryAutoCapture(),
      );
      const raw = await engine.completeText({
        systemPrompt: MEMORY_EXTRACTION_SYSTEM,
        prompt: buildExtractionPrompt({
          workspace: this.options.cwd,
          digest,
          existing: snapshot,
        }),
        maxTokens: 700,
      });
      this.memoryExtracted.set(engine, fingerprint);
      const candidates = parseMemoryCandidates(raw).filter((candidate) => injection[candidate.scope]);
      if (candidates.length === 0) return;
      await this.memory.addMany(
        candidates,
        this.options.cwd,
        injection,
        this.memoryAutoCapture(),
      );
      this.send({
        type: "ui-event",
        name: "memory-changed",
        payload: { source: "auto", count: candidates.length },
      });
    } catch (error) {
      console.warn("[memory] automatic capture failed:", error);
    } finally {
      this.memoryExtracting.delete(engine);
    }
  }

  /**
   * Background engines keep their MCP connections and model runtime warm.
   * They are disposed once idle for a while; the transcript is on disk.
   */
  private scheduleIdleDisposal(engine: PiEngine): void {
    const existing = this.idleTimers.get(engine);
    if (existing) {
      clearTimeout(existing);
      this.idleTimers.delete(engine);
    }
    if (engine === this.engine) return;
    const status = engine.getState().status;
    if (status === "running" || status === "booting") return;
    const timer = setTimeout(() => {
      this.idleTimers.delete(engine);
      if (engine === this.engine) return;
      this.runtime.detach(engine);
      void engine.dispose();
    }, BACKGROUND_ENGINE_TTL);
    timer.unref?.();
    this.idleTimers.set(engine, timer);
  }

  private async readSettings(): Promise<AppSettings> {
    const path = join(this.options.appDataDir, "settings.json");
    if (!existsSync(path)) return {};
    try {
      return JSON.parse(await readFile(path, "utf8")) as AppSettings;
    } catch {
      return {};
    }
  }

  private async writeSettings(): Promise<void> {
    await writeFile(
      join(this.options.appDataDir, "settings.json"),
      `${JSON.stringify(this.settings, null, 2)}\n`,
      "utf8",
    );
  }

  private async readSessionMeta(): Promise<SessionMeta> {
    const path = join(this.options.appDataDir, "session-meta.json");
    if (!existsSync(path)) return { pinned: [], archived: [], toolkits: {} };
    try {
      const parsed = JSON.parse(await readFile(path, "utf8")) as Partial<SessionMeta>;
      const toolkits: Record<string, string[]> = {};
      if (parsed.toolkits && typeof parsed.toolkits === "object") {
        for (const [id, list] of Object.entries(parsed.toolkits)) {
          if (Array.isArray(list)) toolkits[id] = list.filter((x) => typeof x === "string");
        }
      }
      return {
        pinned: Array.isArray(parsed.pinned) ? parsed.pinned.filter(String) : [],
        archived: Array.isArray(parsed.archived) ? parsed.archived.filter(String) : [],
        toolkits,
      };
    } catch {
      return { pinned: [], archived: [], toolkits: {} };
    }
  }

  /**
   * The services a dsh plugin's host half gets.
   *
   * Built once and memoised: one loopback listener serves every plugin, which is
   * what dsh semantics assume (one shared route table, longest path wins).
   *
   * Registration is accepted before the socket binds. `startDshWebServer` is
   * async, but a plugin's `apply()` is called from a synchronous context during
   * activation, so the service queues registrations and replays them once the
   * listener is up. A plugin that fetches immediately after registering still
   * works, because the first request waits for the same promise.
   */
  private dshHostServices(): NonNullable<PluginMainContext["dshHost"]> {
    if (this.dshHostCache) return this.dshHostCache;

    const settingsFile = join(this.options.appDataDir, "dsh-plugin-settings.json");
    const readSettings = (): Record<string, Record<string, unknown>> => {
      try {
        if (!existsSync(settingsFile)) return {};
        const parsed = JSON.parse(readFileSync(settingsFile, "utf8")) as unknown;
        return parsed && typeof parsed === "object"
          ? (parsed as Record<string, Record<string, unknown>>)
          : {};
      } catch {
        // A corrupt file must not stop plugins loading; it is rewritten on the
        // next save.
        return {};
      }
    };

    type Route = {
      kind?: "exact" | "prefix";
      path: string;
      handler: (req: unknown, res: unknown) => void | Promise<void>;
    };

    // Routes registered before the socket exists live here, with their
    // disposers, and are replayed onto the real server in registration order.
    const pending: Array<{ route: Route; dispose?: () => void; cancelled: boolean }> = [];
    let server: Awaited<ReturnType<typeof startDshWebServer>> | undefined;

    const ready = startDshWebServer().then(async (started) => {
      server = started;
      for (const entry of pending) {
        if (entry.cancelled) continue;
        entry.dispose = started.register(entry.route as never);
      }
      this.dshServer = started;
      return started;
    });
    // A failure here must not become an unhandled rejection; plugins degrade to
    // "no webServer" which is the pre-existing behaviour.
    ready.catch(() => undefined);

    const resolvePort = () => server?.port() ?? 0;

    this.dshHostCache = {
      webServer: {
        register: (route) => {
          const entry = { route: route as Route, cancelled: false, dispose: undefined } as {
            route: Route;
            cancelled: boolean;
            dispose?: () => void;
          };
          if (server) {
            entry.dispose = server.register(route as never);
          } else {
            pending.push(entry);
          }
          return () => {
            entry.cancelled = true;
            entry.dispose?.();
            entry.dispose = undefined;
          };
        },
        // Reading the port before the listener binds yields 0; the shell reads
        // this lazily, on the first fetch, by which point it is bound.
        port: () => resolvePort(),
        baseUrl: () => `http://127.0.0.1:${resolvePort()}`,
        close: async () => {
          pending.length = 0;
          await server?.close();
          server = undefined;
          this.dshServer = undefined;
        },
        routes: () => server?.routes() ?? pending.map((entry) => entry.route.path),
      },
      settings: createDshSettingsService({
        read: readSettings,
        write: (namespace, values) => {
          const all = readSettings();
          all[namespace] = values;
          try {
            writeFileSync(settingsFile, `${JSON.stringify(all, null, 2)}\n`, "utf8");
          } catch {
            // Losing a settings write is better than failing the plugin's apply.
          }
        },
      }),
      credentials: createDshCredentialsService(),
      systemPrompt: this.dshPromptService(),
      // Each plugin gets its own bundle so unloading one runs only its own
      // effects, and its routes go with it.
      createContext: () => {
        const built = createDshHostContext({
          webServer: this.dshHostCache?.webServer as never,
          settings: this.dshHostCache?.settings as never,
          credentials: this.dshHostCache?.credentials as never,
          systemPrompt: this.dshHostCache?.systemPrompt as never,
        });
        return built;
      },
    };
    return this.dshHostCache;
  }

  /**
   * Prompt contributions from dsh host plugins.
   *
   * Memoised so every plugin shares one collection. A plugin's text is read at
   * prompt-build time, not registration time, so a plugin that changes its
   * contribution later still takes effect.
   */
  /**
   * Base URL of the dsh host listener, for the renderer.
   *
   * Reading this starts the listener if it is not up yet. The renderer asks
   * when it mounts a dsh client bundle, which is exactly when the port becomes
   * necessary, so there is no reason to pay for it at boot.
   */
  dshHostBase(): string {
    return this.dshHostServices().webServer?.baseUrl() ?? "";
  }

  private dshPromptService(): ReturnType<typeof createDshSystemPromptService> {
    this.dshPrompts ??= createDshSystemPromptService();
    return this.dshPrompts;
  }

  /**
   * 写 session-meta.json。
   *
   * `next` 可以只带要改的字段 —— `toolkits` 尤其容易被冲掉：它跟
   * pinned/archived 由完全不同的操作维护（一个是「接入工作台」，一个是
   * 「置顶/归档」），每次置顶都要求调用方把 toolkits 也传一遍是不现实的。
   * 所以这里做一次浅合并。
   */
  private async writeSessionMeta(next: Partial<SessionMeta>): Promise<void> {
    this.sessionMeta = {
      pinned: next.pinned ?? this.sessionMeta.pinned,
      archived: next.archived ?? this.sessionMeta.archived,
      toolkits: next.toolkits ?? this.sessionMeta.toolkits,
    };
    await writeFile(
      join(this.options.appDataDir, "session-meta.json"),
      `${JSON.stringify(this.sessionMeta, null, 2)}\n`,
      "utf8",
    );
  }
}
