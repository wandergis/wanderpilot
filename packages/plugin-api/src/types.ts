import type {
  PluginCapability,
  PluginConfiguration,
  PluginManifest,
  PluginMenuLocation,
} from "./manifest";
import type { WhenContext } from "./menus";
import type { WorkbenchTheme } from "./theme";
import type { Locale, MessageParams, PluginMessages, Translator } from "./i18n";
import type { MemoryServiceApi } from "./memory";

export type PluginSource = "builtin" | "installed";
/**
 * `inactive` means enabled but not loaded yet because its `activationEvents`
 * have not fired. UI contributions still render; commands activate it on demand.
 */
export type PluginStatus = "active" | "inactive" | "disabled" | "error";

export interface PluginSnapshot {
  id: string;
  /** Localized display name for the active locale. */
  name: string;
  /** English manifest name when it differs from `name`; the primary list label. */
  nameEnglish?: string;
  version: string;
  apiVersion: string;
  description: string;
  author?: string;
  capabilities: PluginCapability[];
  activationEvents: string[];
  extensionDependencies: string[];
  /** Declarative settings schema; absent when the plugin does not contribute one. */
  configuration?: PluginConfiguration;
  dir: string;
  source: PluginSource;
  /** True when `dir` is a symlink to the plugin's source folder. */
  linked?: boolean;
  /**
   * Bumped on every reload.
   *
   * The renderer imports a plugin's UI entry as an ES module, and module
   * identity is the URL. Keying that URL on version+dir meant a reload produced
   * the same URL as the previous load, so the browser handed back the cached
   * module and the edit never appeared — the reload looked like a no-op and only
   * a full restart worked. This is what makes the URL change.
   */
  revision?: number;
  enabled: boolean;
  status: PluginStatus;
  error?: string;
  /** Stack trace captured the last time the plugin failed, when available. */
  errorStack?: string;
  contributions: {
    commands: Array<{ id: string; title: string; description?: string; keybinding?: string }>;
    ui: Array<{ id: string; slot: string; title?: string; entry: string; order: number }>;
    chatBlocks: Array<{
      id: string;
      entry: string;
      order: number;
      tools?: string[];
      block?: string;
      standalone?: boolean;
      streamArgs?: boolean;
    }>;
    context: Array<{ id: string; title: string; entry: string; order: number }>;
    menus: Array<{
      id: string;
      command: string;
      location: PluginMenuLocation;
      title?: string;
      when?: string;
      group?: string;
      order: number;
    }>;
    fileViewers: Array<{
      id: string;
      title?: string;
      extensions?: string[];
      mimeTypes?: string[];
      priority: number;
      entry: string;
    }>;
    artifactRenderers: Array<{
      id: string;
      title?: string;
      kinds?: ArtifactKind[];
      extensions?: string[];
      priority: number;
      entry: string;
    }>;
    themes: string[];
    skills: string[];
    tools: string[];
    providers: string[];
    /** Export ids this plugin currently provides for other plugins. */
    exports: string[];
    /**
     * 输入框上方「能力条」用的声明（manifest 的 `contributes.workbench`）。
     *
     * 宿主统一渲染 —— 插件只提供数据（chip / title / examples），不提供界面。
     * 十个插件的卡片长什么样必须一致，否则装满之后就是一片乱七八糟。
     */
    workbench?: {
      id: string;
      chip: string;
      title: string;
      blurb: string;
      tools?: number;
      accent?: string;
      examples: string[];
    };
  };
}

export interface ResolvedMenuItem {
  pluginId: string;
  pluginName: string;
  id: string;
  command: string;
  title: string;
  location: PluginMenuLocation;
  group?: string;
  order: number;
}

export interface ResolvedFileViewer {
  pluginId: string;
  pluginName: string;
  id: string;
  title?: string;
  extensions?: string[];
  mimeTypes?: string[];
  priority: number;
  entry: string;
}

export interface ResolvedArtifactRenderer {
  pluginId: string;
  pluginName: string;
  id: string;
  title?: string;
  kinds?: ArtifactKind[];
  extensions?: string[];
  priority: number;
  entry: string;
}

export interface ContextSuggestion {
  id: string;
  label: string;
  detail?: string;
  /**
   * `file` asks the composer to draw the workspace file-type icon for `id`.
   * Leave it unset for other kinds of context.
   */
  kind?: "file";
}

export interface ContextDocument {
  label: string;
  text: string;
}

export interface SearchHit {
  kind: "session" | "file";
  id: string;
  title: string;
  detail: string;
  path?: string;
  line?: number;
}

export interface SearchResults {
  sessions: SearchHit[];
  files: SearchHit[];
}

export interface SearchServiceApi {
  query: (query: string) => Promise<SearchResults>;
}

export interface PromptImage {
  /** Base64 data without the `data:` prefix. */
  data: string;
  mimeType: string;
  name?: string;
  /**
   * Restored history images reference their session file instead of carrying
   * megabytes of base64 in every state payload. The renderer resolves them on
   * demand through `files:transcript-images`.
   */
  lazy?: {
    sessionPath: string;
    /** Tool call id that produced the image. */
    callId: string;
    index: number;
  };
}

export interface ContextProvider {
  search: (query: string) => Promise<ContextSuggestion[]> | ContextSuggestion[];
  resolve: (id: string) => Promise<ContextDocument> | ContextDocument;
}

export interface ContextProviderModule {
  createProvider: (api: PluginUiApi) => ContextProvider;
}

export interface CommandSnapshot {
  id: string;
  title: string;
  description?: string;
  keybinding?: string;
  palette: boolean;
  pluginId: string;
}

export type PiCommandSource = "builtin" | "extension" | "prompt" | "skill";

/**
 * A slash command that Pi itself understands. Built-ins come from Pi's
 * interactive command set; the other sources are discovered from the live
 * session so extensions, prompt templates and skills appear without the
 * workbench hardcoding them.
 */
export interface PiCommandInfo {
  /** Command name without the leading slash, e.g. `skill:review` or `compact`. */
  name: string;
  description?: string;
  source: PiCommandSource;
  argumentHint?: string;
  scope?: "user" | "project" | "temporary";
  origin?: "package" | "top-level";
}

export type CommandResult =
  | void
  | {
      toast?: string;
      overlay?: string;
      section?: string;
      closeOverlay?: boolean;
      refresh?: boolean;
      /** Optional payload returned to the caller of `commands.invoke`. */
      data?: unknown;
    }
  | undefined;

/** Main-process secret access, namespaced to the calling plugin. */
export interface PluginSecretsApi {
  get: (key: string) => Promise<string | undefined>;
  set: (key: string, value: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  /** Key names only; values never leave the main process. */
  keys: () => Promise<string[]>;
}

/**
 * Renderer-side secret access. Plugins can write or clear credentials and ask
 * whether one exists, but cannot read plaintext back into the renderer.
 */
export interface PluginSecretUiApi {
  has: (key: string) => Promise<boolean>;
  set: (key: string, value: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  keys: () => Promise<string[]>;
}

export type PluginSettingValue = string | number | boolean;

/** Settings resolved from the plugin's schema, global values and workspace overrides. */
export interface PluginSettingsApi {
  get: () => Promise<Record<string, PluginSettingValue>>;
  set: (patch: Record<string, PluginSettingValue>) => Promise<void>;
}

/** Shell-level access used by management surfaces to edit another plugin's settings. */
export interface PluginSettingsAdminApi {
  settings: (id: string) => Promise<Record<string, PluginSettingValue>>;
  setSettings: (
    id: string,
    patch: Record<string, PluginSettingValue>,
  ) => Promise<void>;
}

export interface PluginRpcContext {
  /** Plugin id that initiated the call, when it came from another plugin. */
  caller?: string;
}

export type PluginRpcHandler = (
  payload: unknown,
  context: PluginRpcContext,
) => unknown | Promise<unknown>;

/** Main-process RPC: handle own channels, call other plugins, push events to the owning UI. */
export interface PluginRpcApi {
  handle: (channel: string, handler: PluginRpcHandler) => void;
  invoke: (pluginId: string, channel: string, payload?: unknown) => Promise<unknown>;
  emit: (event: string, payload?: unknown) => void;
  on: (event: string, listener: (payload: unknown) => void) => () => void;
}

/** Renderer RPC: call the owning main module or another plugin, subscribe to pushed events. */
export interface PluginRpcUiApi {
  invoke: (channel: string, payload?: unknown) => Promise<unknown>;
  invokePlugin: (pluginId: string, channel: string, payload?: unknown) => Promise<unknown>;
  on: (event: string, listener: (payload: unknown) => void) => () => void;
}

/** Cross-plugin exports. Values must be structured-cloneable across worker boundaries. */
export interface PluginExportsApi {
  provide: (id: string, value: unknown) => Promise<void> | void;
  consume: (pluginId: string, id: string) => Promise<unknown> | unknown;
}

export interface PluginPickItem {
  id: string;
  label: string;
  description?: string;
  detail?: string;
}

export interface PluginPromptOptions {
  title?: string;
  message?: string;
  placeholder?: string;
  value?: string;
  password?: boolean;
}

export interface PluginConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export type PluginTone = "info" | "success" | "warning" | "error";

export type PluginLogLevel = "debug" | "info" | "warn" | "error";

export interface PluginLogEntry {
  at: string;
  level: PluginLogLevel;
  message: string;
  detail?: string;
}

export interface PluginOutputChannel {
  readonly name: string;
  append: (text: string) => void;
  appendLine: (text: string) => void;
  clear: () => void;
  /** Opens the plugin's log view in Customize. */
  show: () => void;
  dispose: () => void;
}

/** Console-style logger; `ctx.log("msg")` stays the shorthand for `info`. */
export type PluginLogger = ((message: string, detail?: unknown) => void) & {
  debug: (message: string, detail?: unknown) => void;
  info: (message: string, detail?: unknown) => void;
  warn: (message: string, detail?: unknown) => void;
  error: (message: string, detail?: unknown) => void;
};

export interface PluginProgressContext {
  /** Updates the host progress card; percent is clamped to 0-100. */
  report: (message: string, percent?: number) => void;
  signal: AbortSignal;
}

export interface PluginWatchEvent {
  event: "change" | "rename";
  /** Workspace-relative path. */
  path: string;
}

export interface PluginOAuthOptions {
  /** Human-readable provider name shown in the browser tab title. */
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  clientId: string;
  /** Public clients use PKCE; a secret is optional. */
  clientSecret?: string;
  scopes?: string[];
  /** Extra query parameters for the authorize URL. */
  authorizeParams?: Record<string, string>;
  /** Loopback ports tried in order; default is an ephemeral port. */
  ports?: number[];
}

export interface PluginAuthSession {
  accessToken: string;
  tokenType?: string;
  refreshToken?: string;
  /** Unix epoch milliseconds. */
  expiresAt?: number;
  scopes?: string[];
}

export interface PluginNotificationAction {
  label: string;
  /** Command id invoked when the action is clicked. */
  command: string;
  args?: string;
}

export interface PluginNotification {
  message: string;
  tone?: PluginTone;
  actions?: PluginNotificationAction[];
}

/** Runtime panel opened by a plugin UI without a manifest `ui` contribution. */
export interface PluginPanelRequest {
  id: string;
  /** Plugin-relative module path; must export `mount(root, api)`. */
  entry: string;
  title?: string;
  /** Panel width in px; the shell clamps it to the window. */
  width?: number;
}

/** Host-owned UI primitives, so command plugins do not need to build a panel. */
export interface PluginUiPrimitives {
  pick: (
    items: PluginPickItem[],
    options?: { title?: string; placeholder?: string },
  ) => Promise<string | undefined>;
  input: (options?: PluginPromptOptions) => Promise<string | undefined>;
  confirm: (options: PluginConfirmOptions) => Promise<boolean>;
  clipboard: {
    writeText: (text: string) => Promise<void>;
    readText: () => Promise<string>;
    /**
     * Writes PNG bytes as an image.
     *
     * A data URL, not a path: the caller usually has a canvas in hand and no
     * file. Resolves false when the bytes do not decode, which is the only way
     * the caller learns the clipboard still holds the previous image.
     */
    writeImage: (dataUrl: string) => Promise<boolean>;
  };
}

export interface AgentToolDefinition {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  /**
   * 这组工具属于哪个「工作台」。
   *
   * 不填 = 永远可用（文件读写、插件管理这些谁都用得上）。
   *
   * 填了就是**按会话挂载**：一个会话要么接了 GIS 工作台、要么没接。没接的
   * 会话里模型的工具清单里根本没有这些工具 —— 用户在新会话里说「帮我改个
   * CSS」时，不会先被 8 个 GIS 工具的描述消耗注意力。
   *
   * 为什么需要这个：工具是全局注册的（`registerTool` 在 `activate` 里调一次），
   * 而「这个会话用不用得上某个工作台」是**会话的属性**，不是插件的属性。
   * 没有这一层的话，装了插件就等于每个会话都带着它的全套工具。
   *
   * 用一个小写的短标识（`gis`、`ssh`），会话里存的就是这些标识。
   */
  toolkit?: string;
  execute: (input: Record<string, unknown>, ctx: AgentToolRuntimeContext) => Promise<AgentToolResult>;
}

export interface AgentToolRuntimeContext {
  cwd: string;
  signal?: AbortSignal;
  pluginId: string;
  /** Streams an incremental progress line into the tool card. */
  onUpdate?: (text: string) => void;
}

export interface AgentToolResult {
  text: string;
  details?: unknown;
}

/** One tool invocation, as seen by a middleware before any bytes are written. */
export interface PluginToolCall {
  /** Pi call id; nested calls use `<parent>/<n>`. */
  id: string;
  name: string;
  args: Record<string, unknown>;
  cwd: string;
}

/** Final tool outcome, before it is shown to the model. */
export interface PluginToolOutcome extends PluginToolCall {
  /** Concatenated text blocks; image blocks are not included. */
  text: string;
  details: unknown;
  isError: boolean;
  durationMs: number;
}

export interface PluginToolBeforeResult {
  /** Refuses the call; later middleware and the tool do not run. */
  block?: boolean;
  reason?: string;
  /** Stops the agent after the current tool batch when blocked. */
  terminate?: boolean;
  /** Replaces the arguments passed to the tool. */
  args?: Record<string, unknown>;
}

export interface PluginToolAfterResult {
  /**
   * Replaces all text blocks in the result. Image blocks are dropped when this
   * is set, so do not use it for redaction of mixed text/image results.
   */
  text?: string;
  details?: unknown;
  isError?: boolean;
}

/**
 * A composable tool interceptor. Middleware runs in ascending `order`, then in
 * plugin discovery order; the built-in dangerous-command guard sees the
 * arguments after every `before` hook has run. Handlers must be fast; a worker
 * middleware that exceeds five seconds is skipped and recorded as a plugin
 * error.
 */
export interface PluginToolMiddleware {
  /** Unique inside the plugin; registering the same id again replaces it. */
  id: string;
  /** Lower runs first. Defaults to 100. */
  order?: number;
  /** Exact tool names to intercept; omit for every tool. */
  tools?: string[];
  before?: (call: PluginToolCall) => PluginToolBeforeResult | void | Promise<PluginToolBeforeResult | void>;
  after?: (outcome: PluginToolOutcome) => PluginToolAfterResult | void | Promise<PluginToolAfterResult | void>;
}

export interface DelegateTaskInput {
  task: string;
  context?: string;
  signal?: AbortSignal;
}

export interface DelegateStep {
  name: string;
  summary: string;
  status: "running" | "ok" | "error";
  durationMs?: number;
}

export interface DelegateTaskResult {
  text: string;
  sessionId: string;
  steps: DelegateStep[];
}

export type AutomationSchedule =
  | { kind: "minutes"; every: number }
  | { kind: "daily"; time: string }
  | { kind: "weekdays"; time: string };

export interface AutomationInput {
  name: string;
  prompt: string;
  schedule: AutomationSchedule;
  enabled?: boolean;
}

export interface Automation {
  id: string;
  name: string;
  prompt: string;
  schedule: AutomationSchedule;
  /** Absolute workspace path this task belongs to; it only fires while open. */
  workspace: string;
  enabled: boolean;
  createdAt: number;
  /** Next scheduled fire time, epoch ms. Recomputed after every run. */
  nextRunAt?: number;
  runs: number;
  lastRunAt?: number;
  lastStatus?: "ok" | "error" | "running";
  lastText?: string;
  sessionId?: string;
}

export interface ProviderContribution {
  id: string;
  name?: string;
  baseUrl: string;
  apiKey?: string;
  api?: string;
  models: ProviderModelContribution[];
}

export interface ProviderModelContribution {
  id: string;
  name: string;
  reasoning?: boolean;
  input?: Array<"text" | "image">;
  contextWindow?: number;
  maxTokens?: number;
  cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

/** One model as the shell sees it: identity plus the capability metadata Pi provides. */
export interface ModelSummary {
  provider: string;
  id: string;
  name: string;
  active?: boolean;
  input?: Array<"text" | "image">;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export type ApprovalDecision = "allow" | "allow-session" | "deny";

export interface ApprovalRequest {
  id: string;
  toolName: string;
  command: string;
  rule: string;
  title: string;
  reason: string;
  timestamp: number;
}

export interface DiffLine {
  type: "add" | "del" | "ctx";
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  relativePath: string;
  status: ChangeStatus;
  additions: number;
  deletions: number;
  binary?: boolean;
  truncated?: boolean;
  hunks: DiffHunk[];
  before?: string;
  after?: string;
}

export type ChangeStatus = "created" | "modified" | "deleted";

export interface SessionChange {
  path: string;
  relativePath: string;
  status: ChangeStatus;
  additions: number;
  deletions: number;
  updatedAt: number;
  diff: FileDiff;
}

/** Two running sessions in one folder touched the same file during their turns. */
export interface SessionConflict {
  cwd: string;
  path: string;
  sessionId: string;
  sessionName: string;
  otherSessionId: string;
  otherSessionName: string;
  at: number;
}

export interface GitFileEntry {
  path: string;
  index: string;
  worktree: string;
}

export interface GitStatus {
  repo: boolean;
  branch?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  files: GitFileEntry[];
}

export interface GitCommitEntry {
  hash: string;
  subject: string;
  author: string;
  when: string;
}

export interface GitCommitFileEntry {
  path: string;
  additions: number | null;
  deletions: number | null;
}

export interface GitCommitDetail extends GitCommitEntry {
  fullHash: string;
  email?: string;
  body?: string;
  files: GitCommitFileEntry[];
  patch: string;
}

export interface WorktreeAddOptions {
  /** Folder slug and new branch suffix. Ignored when `branch` is set. */
  name?: string;
  /** Existing local branch to check out in the new worktree. */
  branch?: string;
}

export interface SubmoduleAddOptions {
  url: string;
  /** Workspace-relative folder; derived from the URL when omitted. */
  path?: string;
  branch?: string;
}

export interface TerminalRun {
  id: string;
  command: string;
  cwd: string;
  status: "running" | "exited" | "killed";
  exitCode?: number;
  startedAt: number;
  endedAt?: number;
  output: string;
}

export interface TerminalSessionStatus {
  id: string;
  index: number;
  title: string;
  running: boolean;
  pid?: number;
  shell: string;
  cwd: string;
  startedAt?: number;
  exitCode?: number;
  cols?: number;
  rows?: number;
  buffer: string;
}

export interface TerminalServiceApi {
  run: (command: string) => Promise<TerminalRun>;
  stop: (id: string) => Promise<TerminalRun>;
  list: () => Promise<TerminalRun[]>;
  sessions: () => Promise<TerminalSessionStatus[]>;
  sessionStatus: (id?: string) => Promise<TerminalSessionStatus>;
  createSession: () => Promise<TerminalSessionStatus>;
  selectSession: (id: string) => Promise<TerminalSessionStatus>;
  startSession: () => Promise<TerminalSessionStatus>;
  writeSession: (data: string, id?: string) => Promise<TerminalSessionStatus>;
  resizeSession: (cols: number, rows: number, id?: string) => Promise<TerminalSessionStatus>;
  stopSession: (id?: string) => Promise<TerminalSessionStatus>;
  closeSession: (id?: string) => Promise<TerminalSessionStatus>;
  restartSession: (id?: string) => Promise<TerminalSessionStatus>;
}

export interface BrowserStatus {
  attached: boolean;
  url: string;
  title: string;
  cdp: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

export interface BrowserTabStatus extends BrowserStatus {
  id: string;
  active: boolean;
}

export interface BrowserServiceApi {
  /** Every page the Browser panel has bound; the active one is the default target. */
  tabs: () => Promise<BrowserTabStatus[]>;
  bindTab: (tabId: string, guestId: number) => Promise<BrowserTabStatus>;
  unbindTab: (tabId: string) => Promise<BrowserTabStatus[]>;
  selectTab: (tabId: string) => Promise<BrowserTabStatus[]>;
  status: (tabId?: string) => Promise<BrowserStatus>;
  navigate: (url: string, tabId?: string) => Promise<BrowserStatus>;
  cdp: (method: string, params?: Record<string, unknown>, tabId?: string) => Promise<unknown>;
  evaluate: (expression: string, tabId?: string) => Promise<unknown>;
  click: (selector: string, tabId?: string) => Promise<{ x: number; y: number }>;
  type: (text: string, selector?: string, tabId?: string) => Promise<void>;
  snapshot: (limit?: number, tabId?: string) => Promise<string>;
  /**
   * `content` trims the capture to the page's primary content; `viewport`
   * keeps the whole visible page, which annotation markers need.
   */
  screenshot: (
    tabId?: string,
    options?: { mode?: "content" | "viewport" },
  ) => Promise<{
    path: string;
    bytes: number;
    /**
     * The same image as a data URL.
     *
     * Present so a caller can put the shot on the clipboard without reading the
     * file back — the panel does exactly that rather than sending the user to
     * Finder after a screenshot.
     */
    dataUrl: string;
  }>;
  /**
   * The visible page as PNG bytes, cropped to `rect` when given.
   *
   * Separate from `screenshot` because the destination differs: that one writes
   * a file and reports a path for the prompt, this one hands the pixels back so
   * the caller can annotate and copy them. `rect` is in CSS pixels relative to
   * the guest viewport.
   */
  captureImage: (
    tabId?: string,
    rect?: { x: number; y: number; width: number; height: number },
  ) => Promise<{ dataUrl: string; width: number; height: number }>;
  openDevTools: (tabId?: string) => Promise<BrowserStatus>;
  closeDevTools: (tabId?: string) => Promise<BrowserStatus>;
}

export interface GitServiceApi {
  status: () => Promise<GitStatus>;
  diff: (path: string, staged: boolean) => Promise<string>;
  stage: (paths: string[]) => Promise<GitStatus>;
  unstage: (paths: string[]) => Promise<GitStatus>;
  commit: (message: string) => Promise<{ output: string; status: GitStatus }>;
  log: (limit?: number) => Promise<GitCommitEntry[]>;
  commitDetail: (ref: string) => Promise<GitCommitDetail>;
  init: () => Promise<GitStatus>;
  /** Local branches, for checking one out in a new worktree. */
  branches: () => Promise<string[]>;
  worktrees: () => Promise<WorktreeInfo[]>;
  addWorktree: (options?: WorktreeAddOptions) => Promise<WorktreeResult>;
  removeWorktree: (path: string, force?: boolean) => Promise<WorktreeInfo[]>;
  pruneWorktrees: () => Promise<WorktreeInfo[]>;
  submodules: () => Promise<SubmoduleInfo[]>;
  /** `git submodule update --init --recursive`; omit paths to update all. */
  updateSubmodules: (paths?: string[]) => Promise<SubmoduleInfo[]>;
  /** `git submodule update --remote --init --recursive`; moves the pin to the remote branch tip. */
  updateSubmodulesRemote: (paths?: string[]) => Promise<SubmoduleInfo[]>;
  addSubmodule: (options: SubmoduleAddOptions) => Promise<SubmoduleInfo[]>;
  syncSubmodules: () => Promise<SubmoduleInfo[]>;
}

export interface McpServerSummary {
  name: string;
  transport: "stdio" | "http" | "sse" | "unknown";
  enabled: boolean;
  description?: string;
  /**
   * Where the entry came from: the app profile's `mcp.json` or a plugin's
   * manifest. Plugin servers are registered in memory and never written to the
   * user's config, so they disappear when the plugin is disabled.
   */
  source?: "profile" | "plugin";
  /** Owning plugin id for `source: "plugin"` entries. */
  pluginId?: string;
}

export interface McpServerDetail extends McpServerSummary {
  command?: string;
  url?: string;
  args?: string[];
  /**
   * Stored env/header maps and timeout.
   *
   * Reported so the edit form can repopulate them: saving rewrites the whole
   * entry, so a form that cannot see these fields erases them on save.
   */
  env?: Record<string, string>;
  headers?: Record<string, string>;
  timeout?: number;
  /**
   * Tools Pi registered from this server in the active session, so the app can
   * show that a server actually connected. `undefined` before the session
   * exists; an empty list means the server offers none (or failed to connect).
   */
  tools?: McpToolInfo[];
}

export interface McpToolInfo {
  name: string;
  description?: string;
}

/**
 * One MCP server a plugin declares in its manifest (`contributes.mcpServers`).
 *
 * The host registers these with Pi in memory for the lifetime of the plugin, so
 * they never land in the app profile's `mcp.json`. A server the user configured
 * under the same resolved name wins, because the user's own config stays
 * authoritative.
 */
export interface PluginMcpServerContribution {
  /** Stable within the plugin; the host namespaces it into `plugin-<pluginId>-<id>`. */
  id: string;
  label?: string;
  description?: string;
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  /** Pi exposure; defaults to `codemode` so tools stay out of the tool declarations. */
  exposure?: "codemode" | "deferred" | "direct" | "hidden";
  /** Plugin id that declared it; filled in by the host. */
  pluginId?: string;
}

/**
 * One-shot completion against a model the user already configured.
 *
 * This is a completion, not a turn: no tools, no session transcript, no
 * thinking, and the result never enters the conversation. The host owns
 * credentials, timeouts and the per-plugin call budget.
 */
export interface PluginCompletionMessage {
  role: "user" | "assistant";
  content: string;
}

export interface PluginCompletionRequest {
  /** Defaults to the session's active model. */
  model?: { provider: string; id: string };
  system?: string;
  messages: PluginCompletionMessage[];
  /** Defaults to 512, clamped to 1..4096. */
  maxTokens?: number;
  /** Clamped to 0..2. */
  temperature?: number;
}

export interface PluginCompletionResult {
  text: string;
  model: { provider: string; id: string };
  usage?: { input: number; output: number };
  stopReason?: string;
  /** True when the host or the provider cut the answer at the token budget. */
  truncated?: boolean;
}

export interface McpServerInput {
  name: string;
  /**
   * The name this server was stored under before the user renamed it. Without
   * it a rename would write the new entry and leave the old one behind as an
   * orphan, since entries are keyed by name.
   */
  previousName?: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  /** Terminal-style command line; split into command + args by the host. */
  commandLine?: string;
  url?: string;
  args?: string;
  description?: string;
  enabled?: boolean;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  timeout?: number;
}

export interface SkillSummary {
  name: string;
  description: string;
  baseDir: string;
  /** Pi's raw source label (`local`, package name, ...). */
  source: string;
  /** Where the skill root lives, used to group the Skills page. */
  origin: SkillOrigin;
  /** Ships with the app (builtin plugin or bundled Pi package). */
  bundled?: boolean;
  enabled: boolean;
}

export type SkillOrigin = "project" | "profile" | "shared" | "plugin";

/** One hit from the public skills.sh search endpoint. */
export interface SkillMarketItem {
  id: string;
  /** GitHub `owner/repo`; other sources cannot be installed automatically. */
  source: string;
  slug: string;
  name: string;
  installs: number;
  url?: string;
  installable: boolean;
}

export interface SkillMarketInstallInput {
  /** Unique skills.sh id; identical display names live under different ids. */
  marketId?: string;
  source: string;
  slug: string;
  name?: string;
  /** `profile` writes to the app profile; `project` writes to `<cwd>/.pi/skills`. */
  scope: "profile" | "project";
}

export interface SkillMarketInstallResult {
  path: string;
  name: string;
  description?: string;
  scope: "profile" | "project";
  /** Repository archive ETag used to detect later changes. */
  etag?: string;
}

/** One skill that this app installed from skills.sh and still tracks. */
export interface InstalledMarketSkill {
  path: string;
  name: string;
  /** skills.sh id recorded at install time; absent on legacy rows. */
  marketId?: string;
  source: string;
  slug: string;
  scope: "profile" | "project";
  etag?: string;
  /** Latest ETag seen during an update check; kept until the skill is updated. */
  remoteEtag?: string;
  installedAt: number;
  checkedAt?: number;
  updateAvailable?: boolean;
}

export interface ProviderSummary {
  id: string;
  name: string;
  api?: string;
  baseUrl?: string;
  models: number;
  source: "pi" | "plugin";
  active: boolean;
}

export interface AgentCapabilities {
  tools: string[];
  skills: string[];
  mcpServers: McpServerSummary[];
  native: {
    extensions: number;
    skills: number;
    themes: number;
    prompts: number;
    extensionPaths: string[];
    skillPaths: string[];
    themePaths: string[];
    promptPaths: string[];
    copied: string[];
    diagnostics: string[];
  };
}

export interface RuntimeToolReport {
  id: "rg" | "fd" | "git" | "node" | "npx" | "duckdb" | "bash";
  command: string;
  found: boolean;
  path?: string;
  version?: string;
  source: "bundled" | "system" | "missing";
}

/** One registry that was timed. */
export interface RegistryProbe {
  /** The candidate the caller passed in; results are matched on this. */
  registry: string;
  /** The exact URL fetched, useful in error text. */
  url: string;
  ok: boolean;
  /** Round-trip milliseconds; absent when the request failed. */
  ms?: number;
  error?: string;
}

export interface RegistryProbeReport {
  python: RegistryProbe[];
  npm: RegistryProbe[];
}

/** One collected error, as the diagnostics panel sees it. */
export interface DiagnosticEntryView {
  at: string;
  level: "error" | "warn" | "info";
  source: string;
  message: string;
  detail?: string;
  context?: Record<string, string>;
}

export interface DiagnosticsSnapshotView {
  entries: DiagnosticEntryView[];
  /** Absolute path of the log file. */
  path: string;
  /** Entries recorded this session, including ones aged out of the ring. */
  total: number;
}

export interface RuntimeReport {
  tools: RuntimeToolReport[];
  bundledDir: string;
}

export type AgentContextPartKind =
  | "system"
  | "tools"
  | "skills"
  | "memory"
  | "files"
  | "results"
  | "chat";

export interface AgentContextPart {
  kind: AgentContextPartKind;
  tokens: number;
}

export interface AgentContextCache {
  /** Prompt tokens the provider read from its cache. */
  read: number;
  /** Input + cache read + cache write tokens of the last response. */
  total: number;
}

export interface AgentContextInfo {
  tokens: number | null;
  contextWindow: number;
  percent: number | null;
  thinkingLevel: string;
  thinkingLevels: string[];
  supportsThinking: boolean;
  /** Estimated split of the prompt, largest first-fit order is fixed. */
  parts: AgentContextPart[];
  /** Last response's prompt cache hit, or null when the provider reported none. */
  cache: AgentContextCache | null;
  /** True when `tokens` comes from the local estimate, before any response. */
  estimated: boolean;
}

export interface SessionCheckpoint {
  id: string;
  text: string;
  index: number;
}

export interface WorkspaceState {
  cwd: string;
  home: string;
  recent: string[];
}

/**
 * One consistent view of the sidebar tree: the folder that is open, its
 * projects and its conversations. Fetching these separately lets a workspace
 * switch land between the calls and pair a new cwd with another folder's
 * session list.
 */
export interface WorkspaceSnapshot {
  cwd: string;
  projects: ProjectSummary[];
  sessions: SessionSummary[];
}

export interface WorktreeResult {
  path: string;
  branch: string;
}

export interface WorktreeInfo {
  path: string;
  branch: string;
  detached: boolean;
  main: boolean;
  /** Commit checked out in this worktree. */
  head?: string;
  /** `git worktree lock` marker; locked trees are skipped by prune. */
  locked?: boolean;
  /** The folder is gone or otherwise stale; `pruneWorktrees` drops the record. */
  prunable?: boolean;
  /** Staged or unstaged changes exist (untracked files ignored). */
  dirty?: boolean;
  /** This worktree is the folder the workbench currently has open. */
  current?: boolean;
}

export interface SubmoduleInfo {
  path: string;
  url: string;
  branch?: string;
  sha: string;
  shortSha: string;
  /** Nesting depth from `submodule status --recursive`; 0 for top-level entries. */
  depth: number;
  /** Nearest ancestor submodule path when this entry is nested. */
  parent?: string;
  /** Number of submodules nested below this one, recursively. */
  nested: number;
  /** `false` until `submodule update --init` has cloned it. */
  initialized: boolean;
  /** Checked-out commit differs from the commit recorded in the index. */
  modified: boolean;
  conflict: boolean;
  /** Uncommitted changes inside the submodule working tree. */
  dirty?: boolean;
  describe?: string;
}

export interface ProjectSummary {
  path: string;
  name: string;
  sessions: number;
  latest?: string;
  active: boolean;
}

export interface ProviderImportModel {
  id: string;
  name?: string;
  reasoning?: boolean;
  input?: string[];
  contextWindow?: number;
  maxTokens?: number;
}

/**
 * A provider found in another local tool. Scanning is explicit (user-triggered)
 * and importing copies it into the workbench's own provider store; the source
 * config is never modified.
 */
export type ProviderImportSource = "pi" | "opencode";

/** One importer, whether or not it matched any file on this machine. */
export interface ProviderImportSourceInfo {
  id: ProviderImportSource;
  /** Config files that exist for this source; empty when nothing matched. */
  files: string[];
  found: boolean;
  /** Candidates this source contributed in the current scan. */
  candidates: number;
  scanned: boolean;
  error?: string;
}

export interface ProviderImportCandidate {
  source: ProviderImportSource;
  /** Config file the provider came from. */
  path: string;
  id: string;
  name: string;
  api: string;
  baseUrl: string;
  apiKey: string;
  enabled: boolean;
  models: ProviderImportModel[];
}

export interface ProviderImportScan {
  candidates: ProviderImportCandidate[];
  files: string[];
  errors: string[];
  /** Every known importer, so the UI can offer per-source switches. */
  sources: ProviderImportSourceInfo[];
}

export interface CatalogEntry {
  id: string;
  name: string;
  description: string;
  category: string;
  version?: string;
  installed: boolean;
  /** The version on disk, so the card can offer Update instead of Install. */
  installedVersion?: string;
  minAppVersion?: string;
  apiVersion?: string;
  capabilities?: string[];
  changelog?: string;
  /** How the entry installs: a source folder ships with the app, a zip is built. */
  path?: string;
  download?: string;
  /** Built zip size in bytes, for the card. Absent for source-folder entries. */
  size?: number;
  keywords?: string[];
  screenshots?: string[];
  /** Locale-specific display overrides for the bundled registry. */
  nls?: Partial<Record<Locale, CatalogEntryText>>;
}

export interface CatalogEntryText {
  name?: string;
  description?: string;
  category?: string;
  changelog?: string;
}

/** One Pi ecosystem package bundled with the workbench and loaded by Pi. */
export interface HarnessPackageInfo {
  id: string;
  name: string;
  title: string;
  description: string;
  version?: string;
  tools: readonly string[];
  skills?: readonly string[];
  path: string;
  available: boolean;
  enabled: boolean;
  /** Bundled ecosystem packages ship with the app; the rest are user installs. */
  kind: "bundled" | "npm" | "local";
  /** Original install source for user-installed packages. */
  source?: string;
  removable: boolean;
}

export interface HarnessSnapshot {
  packages: HarnessPackageInfo[];
  /** Tools actually declared by the live Pi session for these packages. */
  liveTools: string[];
}

/** One dsh skill folder discovered by the importer. */
export interface DshSkillAsset {
  name: string;
  description: string;
  path: string;
  /** Package-root relative assets referenced from SKILL.md. */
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

/**
 * A dsh plugin, skill folder or MCP entry as seen by the importer. `auto` items
 * can be installed without an LLM; `partial` items import their data assets and
 * leave the rest to a porting session; `port` items have no data assets.
 */
export interface DshImportItem {
  id: string;
  kind: "skill" | "theme" | "mcp" | "plugin";
  classification: "auto" | "partial" | "port";
  name: string;
  description: string;
  profile: string;
  packageName?: string;
  version?: string;
  path: string;
  pluginId?: string;
  installed?: boolean;
  reasons: string[];
  contents: string[];
  skills?: DshSkillAsset[];
  themes?: DshThemeAsset[];
  mcp?: DshMcpAsset[];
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

/** Localized text from the community dsh index. */
export interface DshMarketText {
  en?: string;
  zh?: string;
}

/** One plugin listed by the format-1 dsh market index. */
export interface DshMarketEntry {
  name: string;
  title: DshMarketText;
  description: DshMarketText;
  version: string;
  homepage?: string;
  repository?: string;
  category?: string;
  engines: Record<string, string>;
}

export interface DshMarketCategory {
  id: string;
  title: DshMarketText;
}

export interface DshMarketQuery {
  query?: string;
  category?: string;
  limit?: number;
  /** Bypass the in-memory/disk index cache. */
  refresh?: boolean;
}

export interface DshMarketPage {
  entries: DshMarketEntry[];
  total: number;
  categories: DshMarketCategory[];
  source: string;
  cached: boolean;
  warnings: string[];
}

/**
 * One subagent visible to the workbench, rebuilt from the public
 * `subagents:*` event bus channels of the bundled pi-subagents package.
 */
export interface SubagentRun {
  id: string;
  /** Spawn type, e.g. `general-purpose` or a named agent file. */
  type: string;
  /** The task line the parent model wrote for this agent. */
  description: string;
  status: "running" | "completed" | "failed" | "stopped";
  startedAt: number;
  updatedAt: number;
  durationMs?: number;
  tokens?: number;
  toolUses?: number;
  model?: string;
  thinking?: string;
  /** Depth > 1 marks a nested agent owned by another subagent. */
  depth?: number;
  parentAgentId?: string;
  error?: string;
  /** Tail of the final answer, for the expanded row. */
  result?: string;
}

export interface ProcessInfoSummary {
  id: string;
  name: string;
  pid: number;
  command: string;
  cwd: string;
  startTime: number;
  endTime: number | null;
  status: "running" | "terminating" | "terminate_timeout" | "exited" | "killed";
  exitCode: number | null;
  success: boolean | null;
}

export interface ProcessOutputLine {
  type: "stdout" | "stderr";
  text: string;
}

export interface ProcessCommandResult {
  ok: boolean;
  error?: string;
  id?: string;
}

export type ScriptManager = "pnpm" | "npm" | "yarn" | "bun";

/** One entry from `package.json` → `scripts`. */
export interface ProjectScript {
  name: string;
  command: string;
}

/** A package.json with runnable scripts, discovered in the workspace. */
export interface ProjectScriptPackage {
  /** Absolute folder holding this package.json. */
  dir: string;
  /** Folder relative to the workspace root; empty for the root package. */
  relativeDir: string;
  /** `package.json` name, falling back to the folder. */
  name: string;
  manager: ScriptManager;
  scripts: ProjectScript[];
}

/** Hooks bridged from the Pi session; each plugin may register one handler per name. */
export type PluginHookName =
  | "context"
  | "beforeProviderRequest"
  | "beforeProviderHeaders"
  | "afterProviderResponse"
  | "sessionBeforeCompact"
  | "sessionCompact";

export const PLUGIN_HOOK_NAMES = [
  "context",
  "beforeProviderRequest",
  "beforeProviderHeaders",
  "afterProviderResponse",
  "sessionBeforeCompact",
  "sessionCompact",
] as const satisfies readonly PluginHookName[];

export interface PluginModelRef {
  provider: string;
  id: string;
}

export interface PluginContextHookMessage {
  role: "system" | "user" | "assistant" | "tool";
  text: string;
}

export interface PluginContextHookEvent {
  /** Request transcript without system messages; tool results use role `tool`. */
  messages: PluginContextHookMessage[];
  model?: PluginModelRef;
}

export interface PluginContextHookResult {
  /** Appended as user messages for this LLM call only; never written to the transcript. */
  append?: Array<{ role: "user"; text: string }>;
}

export interface PluginProviderRequestHookEvent {
  /** Provider-native request payload; return a replacement to rewrite it. */
  payload: unknown;
  model?: PluginModelRef;
}

export interface PluginProviderHeadersHookEvent {
  headers: Record<string, string | null>;
}

export interface PluginProviderResponseHookEvent {
  status: number;
  headers: Record<string, string>;
}

export interface PluginCompactHookEvent {
  reason: "manual" | "threshold" | "overflow";
  willRetry: boolean;
  tokensBefore?: number;
  customInstructions?: string;
}

export interface PluginBeforeCompactHookResult {
  cancel?: boolean;
  customInstructions?: string;
}

export interface PluginCompactResultEvent extends PluginCompactHookEvent {
  tokensAfter?: number;
}

type MaybePromise<T> = T | Promise<T>;

export interface PluginHookHandlers {
  context: (event: PluginContextHookEvent) => MaybePromise<PluginContextHookResult | void>;
  beforeProviderRequest: (event: PluginProviderRequestHookEvent) => MaybePromise<unknown | void>;
  beforeProviderHeaders: (
    event: PluginProviderHeadersHookEvent,
  ) => MaybePromise<Record<string, string | null> | void>;
  afterProviderResponse: (event: PluginProviderResponseHookEvent) => MaybePromise<void>;
  sessionBeforeCompact: (
    event: PluginCompactHookEvent,
  ) => MaybePromise<PluginBeforeCompactHookResult | void>;
  sessionCompact: (event: PluginCompactResultEvent) => MaybePromise<void>;
}

export interface PluginMainContext {
  plugin: PluginManifest;
  dir: string;
  cwd: string;
  /**
   * This plugin's own dsh context, built from `dshHost`.
   *
   * The generated host wrapper passes it to the plugin's `apply(ctx)`. Present
   * only for a plugin that ships a host half.
   */
  dshHostContext?: { ctx: unknown; dispose: () => void; provided: () => string[] };
  /**
   * Services for a dsh plugin's host half.
   *
   * A dsh host bundle exports `apply(ctx)` and expects `ctx.webServer`,
   * `ctx.settings` and `ctx.credentials`. Those are the services the workbench
   * can answer honestly; the object here is what gets handed to
   * createDshHostContext. Absent for ordinary plugins, which never look at it.
   */
  dshHost?: {
    webServer?: {
      register: (route: {
        kind?: "exact" | "prefix";
        path: string;
        handler: (req: never, res: never) => void | Promise<void>;
      }) => () => void;
      port: () => number;
      baseUrl: () => string;
      close: () => Promise<void>;
      routes: () => string[];
    };
    settings?: {
      register: (
        namespace: string,
        schema?: unknown,
        options?: { applies?: string },
      ) => {
        get: () => Record<string, unknown>;
        set: (key: string, value: unknown) => unknown;
        subscribe: (listener: () => void) => () => void;
      };
      snapshot: () => Record<string, Record<string, unknown>>;
    };
    credentials?: {
      resolve: (name: string) => Promise<{ value: string; source: string } | undefined>;
      readRecord: (key: string) => Promise<undefined>;
    };
    systemPrompt?: {
      register: (contribution: { id: string; text: () => string } | string) => () => void;
      collect: () => string[];
    };
    /**
     * Builds one plugin's dsh context.
     *
     * The plugin host does not know how a dsh context is assembled — that lives
     * in pi-bridge, which the host does not depend on. So the desktop side
     * passes the constructor in, and the host calls it per plugin.
     */
    createContext?: () => {
      ctx: unknown;
      dispose: () => void;
      provided: () => string[];
    };
  };
  /** Active locale plus plugin-owned catalogs, mirroring the UI translator. */
  i18n: {
    readonly locale: Locale;
    scope: (messages: PluginMessages) => Translator;
  };
  data: unknown;
  setData: (next: unknown) => void;
  /** Awaitable access to the same persisted plugin store the UI reads. */
  store: {
    get: () => Promise<unknown>;
    /**
     * Replaces the whole store, it does not merge.
     *
     * `set({ lastId })` drops every other key. To change one field, read first
     * and spread:
     *
     *     const state = (await api.store.get()) ?? {};
     *     await api.store.set({ ...state, lastId });
     *
     * `settings.set` merges; this does not.
     */
    set: (value: unknown) => Promise<void>;
  };
  /**
   * Absolute locations of things a plugin sometimes has to name.
   *
   * The provider importer reads a drop folder another agent wrote into, and the
   * onboarding guide tells that agent where to put it — both need a real path, and
   * neither can reconstruct one from `~` reliably.
   */
  paths: {
    /** App data directory: `plugin-state.json`, `settings.json`, and `import/`. */
    dataDir: string;
  };
  log: PluginLogger;
  output: {
    createChannel: (name: string) => PluginOutputChannel;
    log: (level: PluginLogLevel, message: string, detail?: unknown) => void;
    entries: () => Promise<PluginLogEntry[]>;
    clear: () => void;
  };
  /** Watches workspace paths with simple glob patterns; returns a disposer. */
  watch: (
    patterns: string | string[],
    listener: (event: PluginWatchEvent) => void,
  ) => () => void;
  notify: (notification: string | PluginNotification, tone?: PluginTone) => void;
  secrets: PluginSecretsApi;
  settings: PluginSettingsApi;
  rpc: PluginRpcApi;
  exports: PluginExportsApi;
  commands: {
    handle: (id: string, handler: (input: { args?: string }) => Promise<CommandResult> | CommandResult) => void;
  };
  agent: {
    registerTool: (tool: AgentToolDefinition) => void;
    /** Replaces an existing contribution with the same id. */
    registerProvider: (provider: ProviderContribution) => void;
    /** Removes a contribution registered by this plugin. */
    unregisterProvider: (id: string) => void;
    /** Re-syncs plugin contributions into the live Pi runtime. */
    refreshProviders: () => void;
    hooks: {
      /** One handler per hook name; re-registering replaces it and returns a disposer. */
      on: <K extends PluginHookName>(name: K, handler: PluginHookHandlers[K]) => () => void;
    };
  };
  /** Tool interception shared by built-in, plugin, MCP and codemode calls. */
  tools: {
    /** Registers one interceptor; returns a disposer. */
    intercept: (middleware: PluginToolMiddleware) => () => void;
  };
  ui: {
    showOverlay: (id: string, section?: string) => void;
    closeOverlay: () => void;
    /** Runs a cancellable task behind a host progress card. */
    progress: <T>(
      options: { title: string; message?: string; cancellable?: boolean },
      task: (context: PluginProgressContext) => Promise<T>,
    ) => Promise<T>;
    emit: (name: string, payload?: unknown) => void;
    pick: PluginUiPrimitives["pick"];
    input: PluginUiPrimitives["input"];
    confirm: PluginUiPrimitives["confirm"];
    clipboard: PluginUiPrimitives["clipboard"];
  };
  services: {
    /** OAuth 2.0 authorization-code + PKCE through the system browser. */
    auth: {
      oauth: (options: PluginOAuthOptions) => Promise<PluginAuthSession>;
    };
    /**
     * Error log, local only.
     *
     * Same surface in both processes: a UI plugin reporting its own failure
     * should land in the same place as a main-module one.
     */
    diagnostics: {
      list: () => Promise<DiagnosticsSnapshotView>;
      report: () => Promise<string>;
      export: () => Promise<string>;
      clear: () => Promise<void>;
      record: (input: {
        level?: "error" | "warn" | "info";
        message: string;
        detail?: string;
        context?: Record<string, string>;
      }) => Promise<void>;
    };
    workspace: {
      state: () => Promise<WorkspaceState>;
      /** cwd + projects + sessions from one generation, for the session tree. */
      snapshot: () => Promise<WorkspaceSnapshot>;
      switch: (path: string) => Promise<WorkspaceState>;
      pick: () => Promise<string | undefined>;
      projects: () => Promise<ProjectSummary[]>;
      remove: (path: string) => Promise<ProjectSummary[]>;
      /** Sets a display name for a project row; empty clears it. */
      setAlias: (path: string, alias: string) => Promise<ProjectSummary[]>;
      sessions: (path: string) => Promise<SessionSummary[]>;
      openSession: (path: string, id: string) => Promise<void>;
      newSession: (path: string) => Promise<string>;
      worktree: (name?: string) => Promise<WorktreeResult>;
      worktrees: () => Promise<WorktreeInfo[]>;
      removeWorktree: (path: string) => Promise<WorktreeInfo[]>;
    };
    files: FilesServiceApi;
    search: SearchServiceApi;
    git: GitServiceApi;
    terminal: TerminalServiceApi;
    browser: BrowserServiceApi;
    sessions: {
      activeId: () => Promise<string | undefined>;
      create: () => Promise<string>;
      select: (id: string) => Promise<void>;
      rename: (id: string, name: string) => Promise<void>;
      remove: (id: string) => Promise<void>;
      setPinned: (id: string, pinned: boolean) => Promise<SessionSummary[]>;
      setArchived: (id: string, archived: boolean) => Promise<SessionSummary[]>;
      export: (id: string) => Promise<string>;
      checkpoints: () => Promise<SessionCheckpoint[]>;
      rewind: (entryId: string) => Promise<string | undefined>;
      fork: (entryId: string) => Promise<string>;
    };
    // This interface is implemented twice: in-process (plugin-host, synchronous)
    // and across IPC (plugin-runtime, Promise). The plugin-facing shape is the
    // Promise one, so that is what this declares — a plugin author reading the
    // types gets the truth, and a caller that forgets `await` gets a type error
    // instead of "x.find is not a function" at runtime.
    themes: {
      list: () => Promise<WorkbenchTheme[]>;
      active: () => Promise<string>;
      apply: (id: string) => Promise<void>;
      cycle: () => Promise<string>;
    };
    plugins: {
      activate: (id: string) => Promise<void>;
      deactivate: (id: string) => Promise<void>;
      reload: (id: string) => Promise<PluginSnapshot>;
      logs: (id: string) => Promise<PluginLogEntry[]>;
      clearLogs: (id: string) => Promise<void>;
      install: (path: string) => Promise<PluginSnapshot>;
      uninstall: (id: string) => Promise<void>;
      settings: PluginSettingsAdminApi["settings"];
      setSettings: PluginSettingsAdminApi["setSettings"];
    };
    skillMarket: {
      /** Public skills.sh search; returns GitHub sources only for installation. */
      search: (query: string, limit?: number) => Promise<SkillMarketItem[]>;
      install: (input: SkillMarketInstallInput) => Promise<SkillMarketInstallResult>;
      /** Skills installed by this app, read from its own registry. */
      installed: () => Promise<InstalledMarketSkill[]>;
      /** Compares stored repository ETags with codeload's current HEAD. */
      checkUpdates: () => Promise<{ skills: InstalledMarketSkill[]; warnings: string[] }>;
      /** Re-downloads and replaces one tracked skill. */
      update: (path: string) => Promise<SkillMarketInstallResult>;
      /** Deletes a tracked skill directory and forgets it. */
      remove: (path: string) => Promise<InstalledMarketSkill[]>;
    };
    memory: MemoryServiceApi;
    runtime: {
      /** Probes the external commands Pi and MCP servers depend on. */
      inspect: () => Promise<RuntimeReport>;
      /**
       * Times package registries from this machine. Candidates are passed in
       * rather than read from settings, so a page can compare options the user
       * has not saved yet.
       */
      probe: (input: { python: string[]; npm: string[] }) => Promise<RegistryProbeReport>;
    };
    harness: {
      list: () => Promise<HarnessSnapshot>;
      setEnabled: (id: string, enabled: boolean) => Promise<HarnessSnapshot>;
      install: (source: string) => Promise<HarnessSnapshot>;
      remove: (id: string) => Promise<HarnessSnapshot>;
    };
    dshImport: {
      /** Scans the local dsh home and classifies every installed package. */
      scan: (options?: { home?: string }) => Promise<DshScanReport>;
      /** Opens a folder picker for a different dsh home. */
      pickHome: () => Promise<string | undefined>;
      /** Queries the community format-1 index without downloading packages. */
      market: (query?: DshMarketQuery) => Promise<DshMarketPage>;
      /** Downloads and classifies the selected market packages. */
      fetchMarket: (names: string[]) => Promise<{ items: DshImportItem[]; warnings: string[] }>;
      /** Imports the selected data assets and installs generated plugins. */
      import: (selection: DshImportSelection) => Promise<DshImportResult>;
    };
    processes: {
      list: () => Promise<ProcessInfoSummary[]>;
      output: (id: string, tailLines?: number) => Promise<ProcessOutputLine[]>;
      start: (name: string, command: string, cwd?: string) => Promise<ProcessCommandResult>;
      kill: (id: string) => Promise<ProcessCommandResult>;
      clear: () => Promise<number>;
    };
    scripts: {
      /** package.json scripts for the workspace and its workspace packages. */
      list: () => Promise<ProjectScriptPackage[]>;
    };
    agent: {
      prompt: (text: string) => Promise<void>;
      abort: () => Promise<void>;
      context: () => Promise<AgentContextInfo>;
      compact: (instructions?: string) => Promise<AgentContextInfo>;
      /**
       * One-shot completion against a configured model: no tools, no transcript,
       * no turn. Bounded by the host (timeout, token budget, calls per minute).
       */
      complete: (request: PluginCompletionRequest) => Promise<PluginCompletionResult>;
      setThinking: (level: string) => Promise<AgentContextInfo>;
      /**
       * 当前会话接入了哪些工作台（`"gis"` 之类）。
       *
       * 给了「按会话挂载工具」的能力：带 `toolkit` 的插件工具默认不激活，
       * 接上之后模型才看得到。没接的会话里，模型完全不知道这些工具存在 ——
       * 于是在一个跟地图无关的会话里，不会先被 GIS 工具的描述占用注意力。
       */
      toolkits: () => Promise<string[]>;
      setToolkits: (toolkits: string[]) => Promise<void>;
      skills: () => Promise<SkillSummary[]>;
      /** Re-reads every provider's model list from its endpoint. */
      refreshModels: () => Promise<unknown>;
      /** The skill's SKILL.md, so the UI can show what it actually does. */
      skillFile: (baseDir: string) => Promise<string>;
      setSkillEnabled: (baseDir: string, enabled: boolean) => Promise<SkillSummary[]>;
      providers: () => Promise<ProviderSummary[]>;
      /** False while the agent engine is still booting, so `[]` is not final yet. */
      ready: () => boolean;
      providerImports: (sources?: ProviderImportSource[]) => Promise<ProviderImportScan>;
      mcpServers: () => Promise<McpServerDetail[]>;
      saveMcpServer: (server: McpServerInput) => Promise<McpServerDetail[]>;
      /** Merges a pasted `mcpServers` JSON document into the app profile. */
      saveMcpServerJson: (json: string) => Promise<McpServerDetail[]>;
      removeMcpServer: (name: string) => Promise<McpServerDetail[]>;
      subagents: () => Promise<SubagentRun[]>;
      subagentChat: (id: string) => Promise<ChatItem[]>;
      /**
       * Runs a focused task in a child Pi session with its own context window.
       * The child sees the same workspace, model provider and skills, but not
       * plugin tools, so a delegated task can never re-delegate.
       */
      delegate: (
        input: DelegateTaskInput,
        onUpdate?: (text: string) => void,
      ) => Promise<DelegateTaskResult>;
    };
    automations: {
      list: () => Promise<Automation[]>;
      create: (input: AutomationInput) => Promise<Automation[]>;
      update: (id: string, patch: Partial<AutomationInput>) => Promise<Automation[]>;
      remove: (id: string) => Promise<Automation[]>;
      runNow: (id: string) => Promise<Automation[]>;
    };
  };
}

export interface PluginModule {
  activate?: (ctx: PluginMainContext) => void | (() => void) | Promise<void | (() => void)>;
  deactivate?: () => void | Promise<void>;
}

export interface PluginUiApi {
  plugin: { id: string; name: string; dir: string };
  slot: { id: string; title?: string };
  /**
   * Live locale for plugin UI. Call `t` inside render paths and subscribe with
   * `onChange` to repaint when the user switches languages; the host also
   * re-emits `settings` events.
   */
  i18n: {
    readonly locale: Locale;
    t: (key: string, params?: MessageParams) => string;
    /**
     * Builds a translator from plugin-owned catalogs. Plugin strings stay in
     * the plugin folder; missing locales fall back to the plugin's English
     * entries, then to the core catalog.
     */
    scope: (messages: PluginMessages) => Translator;
    formatAge: (iso: string) => string;
    formatCompactAge: (iso: string) => string;
    onChange: (listener: () => void) => () => void;
  };
  services: {
    /** Error log, local only. Same surface the main module sees. */
    diagnostics: {
      list: () => Promise<DiagnosticsSnapshotView>;
      report: () => Promise<string>;
      export: () => Promise<string>;
      clear: () => Promise<void>;
      record: (input: {
        level?: "error" | "warn" | "info";
        message: string;
        detail?: string;
        context?: Record<string, string>;
      }) => Promise<void>;
    };
    workspace: {
      state: () => Promise<WorkspaceState>;
      /** cwd + projects + sessions from one generation, for the session tree. */
      snapshot: () => Promise<WorkspaceSnapshot>;
      switch: (path: string) => Promise<WorkspaceState>;
      pick: () => Promise<string | undefined>;
      projects: () => Promise<ProjectSummary[]>;
      remove: (path: string) => Promise<ProjectSummary[]>;
      /** Sets a display name for a project row; empty clears it. */
      setAlias: (path: string, alias: string) => Promise<ProjectSummary[]>;
      sessions: (path: string) => Promise<SessionSummary[]>;
      openSession: (path: string, id: string) => Promise<void>;
      newSession: (path: string) => Promise<string>;
      worktree: (name?: string) => Promise<WorktreeResult>;
      worktrees: () => Promise<WorktreeInfo[]>;
      removeWorktree: (path: string) => Promise<WorktreeInfo[]>;
    };
    sessions: {
      activeId: () => Promise<string | undefined>;
      list: () => Promise<
        Array<{
          id: string;
          path: string;
          name?: string;
          firstMessage: string;
          messageCount: number;
          modified: string;
          active: boolean;
        }>
      >;
      create: () => Promise<string>;
      select: (id: string) => Promise<void>;
      rename: (id: string, name: string) => Promise<void>;
      remove: (id: string) => Promise<void>;
      setPinned: (id: string, pinned: boolean) => Promise<SessionSummary[]>;
      setArchived: (id: string, archived: boolean) => Promise<SessionSummary[]>;
      export: (id: string) => Promise<string>;
      /** Native save dialog; resolves to an empty string when cancelled. */
      exportAs: (id: string) => Promise<string>;
      checkpoints: () => Promise<SessionCheckpoint[]>;
      rewind: (entryId: string) => Promise<string | undefined>;
      fork: (entryId: string) => Promise<string>;
    };
    files: FilesServiceApi;
    search: SearchServiceApi;
    changes: {
      list: () => Promise<SessionChange[]>;
    };
    git: GitServiceApi;
    terminal: TerminalServiceApi;
    browser: BrowserServiceApi;
    commands: {
      list: () => Promise<CommandSnapshot[]>;
      invoke: (id: string, args?: string) => Promise<CommandResult>;
    };
    skillMarket: {
      /** Public skills.sh search; returns GitHub sources only for installation. */
      search: (query: string, limit?: number) => Promise<SkillMarketItem[]>;
      install: (input: SkillMarketInstallInput) => Promise<SkillMarketInstallResult>;
      /** Skills installed by this app, read from its own registry. */
      installed: () => Promise<InstalledMarketSkill[]>;
      /** Compares stored repository ETags with codeload's current HEAD. */
      checkUpdates: () => Promise<{ skills: InstalledMarketSkill[]; warnings: string[] }>;
      /** Re-downloads and replaces one tracked skill. */
      update: (path: string) => Promise<SkillMarketInstallResult>;
      /** Deletes a tracked skill directory and forgets it. */
      remove: (path: string) => Promise<InstalledMarketSkill[]>;
    };
    /**
     * The dsh host services a client half can reach.
     *
     * A dsh client bundle builds its request URLs as `new URL(path, baseURI)`,
     * and in a dsh page baseURI is the harness origin. Here it is a file: URL,
     * so the shell rewrites those requests to hostBase() — the loopback server
     * the plugin's own host half is listening on.
     */
    dsh: {
      hostBase: () => Promise<string>;
    };
    themes: {
      list: () => Promise<WorkbenchTheme[]>;
      /** Ghostty palettes discovered on this machine, scanned on first call. */
      ghostty: () => Promise<WorkbenchTheme[]>;
      applyGhostty: (id: string) => Promise<void>;
      active: () => Promise<string>;
      apply: (id: string) => Promise<void>;
    };
    settings: {
      get: () => Promise<Record<string, unknown>>;
      set: (patch: Record<string, unknown>) => Promise<void>;
    };
    plugins: {
      list: () => Promise<PluginSnapshot[]>;
      enable: (id: string) => Promise<void>;
      disable: (id: string) => Promise<void>;
      reload: (id: string) => Promise<PluginSnapshot>;
      logs: (id: string) => Promise<PluginLogEntry[]>;
      clearLogs: (id: string) => Promise<void>;
      install: (path: string) => Promise<PluginSnapshot>;
      uninstall: (id: string) => Promise<void>;
      settings: PluginSettingsAdminApi["settings"];
      setSettings: PluginSettingsAdminApi["setSettings"];
    };
    exports: {
      consume: (pluginId: string, id: string) => Promise<unknown>;
    };
    memory: MemoryServiceApi;
    runtime: {
      /** Probes the external commands Pi and MCP servers depend on. */
      inspect: () => Promise<RuntimeReport>;
      /** Times package registries from this machine; see the main API docs. */
      probe: (input: { python: string[]; npm: string[] }) => Promise<RegistryProbeReport>;
    };
    harness: {
      list: () => Promise<HarnessSnapshot>;
      setEnabled: (id: string, enabled: boolean) => Promise<HarnessSnapshot>;
      install: (source: string) => Promise<HarnessSnapshot>;
      remove: (id: string) => Promise<HarnessSnapshot>;
    };
    dshImport: {
      scan: (options?: { home?: string }) => Promise<DshScanReport>;
      pickHome: () => Promise<string | undefined>;
      market: (query?: DshMarketQuery) => Promise<DshMarketPage>;
      fetchMarket: (names: string[]) => Promise<{ items: DshImportItem[]; warnings: string[] }>;
      import: (selection: DshImportSelection) => Promise<DshImportResult>;
    };
    processes: {
      list: () => Promise<ProcessInfoSummary[]>;
      output: (id: string, tailLines?: number) => Promise<ProcessOutputLine[]>;
      start: (name: string, command: string, cwd?: string) => Promise<ProcessCommandResult>;
      kill: (id: string) => Promise<ProcessCommandResult>;
      clear: () => Promise<number>;
    };
    scripts: {
      list: () => Promise<ProjectScriptPackage[]>;
    };
    catalog: {
      list: () => Promise<CatalogEntry[]>;
      install: (id: string) => Promise<PluginSnapshot>;
    };
    agent: {
      prompt: (text: string) => Promise<void>;
      abort: () => Promise<void>;
      models: () => Promise<Array<{ provider: string; id: string; name: string; active: boolean }>>;
      /**
       * One-shot completion against a configured model: no tools, no transcript,
       * no turn. Bounded by the host (timeout, token budget, calls per minute).
       */
      complete: (request: PluginCompletionRequest) => Promise<PluginCompletionResult>;
      /**
       * Token usage and cost across every stored session.
       *
       * Read from Pi's own session files; the scan is incremental so calling it
       * on a repaint is cheap. Pass `force` from an explicit refresh.
       */
      usage: (options?: { days?: number; force?: boolean }) => Promise<unknown>;
      setModel: (provider: string, id: string) => Promise<void>;
      tools: () => Promise<string[]>;
      capabilities: () => Promise<AgentCapabilities>;
      context: () => Promise<AgentContextInfo>;
      compact: (instructions?: string) => Promise<AgentContextInfo>;
      setThinking: (level: string) => Promise<AgentContextInfo>;
      /**
       * 当前会话接入了哪些工作台（`"gis"` 之类）。
       *
       * 给了「按会话挂载工具」的能力：带 `toolkit` 的插件工具默认不激活，
       * 接上之后模型才看得到。没接的会话里，模型完全不知道这些工具存在 ——
       * 于是在一个跟地图无关的会话里，不会先被 GIS 工具的描述占用注意力。
       */
      toolkits: () => Promise<string[]>;
      setToolkits: (toolkits: string[]) => Promise<void>;
      skills: () => Promise<SkillSummary[]>;
      /** Re-reads every provider's model list from its endpoint. */
      refreshModels: () => Promise<unknown>;
      /** The skill's SKILL.md, so the UI can show what it actually does. */
      skillFile: (baseDir: string) => Promise<string>;
      setSkillEnabled: (baseDir: string, enabled: boolean) => Promise<SkillSummary[]>;
      providers: () => Promise<ProviderSummary[]>;
      providerImports: (sources?: ProviderImportSource[]) => Promise<ProviderImportScan>;
      mcpServers: () => Promise<McpServerDetail[]>;
      saveMcpServer: (server: McpServerInput) => Promise<McpServerDetail[]>;
      saveMcpServerJson: (json: string) => Promise<McpServerDetail[]>;
      removeMcpServer: (name: string) => Promise<McpServerDetail[]>;
      subagents: () => Promise<SubagentRun[]>;
      subagentChat: (id: string) => Promise<ChatItem[]>;
    };
    automations: {
      list: () => Promise<Automation[]>;
      create: (input: AutomationInput) => Promise<Automation[]>;
      update: (id: string, patch: Partial<AutomationInput>) => Promise<Automation[]>;
      remove: (id: string) => Promise<Automation[]>;
      runNow: (id: string) => Promise<Automation[]>;
    };
  };
  store: {
    get: () => Promise<unknown>;
    set: (value: unknown) => Promise<void>;
  };
  secrets: PluginSecretUiApi;
  settings: PluginSettingsApi;
  rpc: PluginRpcUiApi;
  menus: {
    /** Resolved menu items for one surface, already filtered by `when`. */
    list: (location: PluginMenuLocation, context?: WhenContext) => ResolvedMenuItem[];
  };
  fileViewers: {
    /** Viewers for a path, most specific first. */
    match: (path: string, mimeType?: string) => ResolvedFileViewer[];
    /** Mounts a viewer entry into `root`; returns a cleanup function. */
    mount: (
      root: HTMLElement,
      viewer: ResolvedFileViewer,
      context: { path: string; name?: string; record?: unknown },
    ) => Promise<() => void>;
  };
  artifactRenderers: {
    match: (entry: ArtifactEntry) => ResolvedArtifactRenderer[];
    mount: (
      root: HTMLElement,
      renderer: ResolvedArtifactRenderer,
      context: { entry: ArtifactEntry },
    ) => Promise<() => void>;
  };
  ui: {
    toast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
    showOverlay: (id: string, section?: string) => void;
    closeOverlay: () => void;
    /** Opens a runtime panel; returns a disposer that closes it again. */
    openPanel: (panel: PluginPanelRequest) => () => void;
    closePanel: (id: string) => void;
    pick: PluginUiPrimitives["pick"];
    input: PluginUiPrimitives["input"];
    confirm: PluginUiPrimitives["confirm"];
    clipboard: PluginUiPrimitives["clipboard"];
    openFile: (path: string) => Promise<void>;
    openExternal: (url: string) => Promise<void>;
    /** Captures a region of the workbench window and writes it to the clipboard. */
    copyScreenshot: (rect: CaptureRect) => Promise<boolean>;
    /**
     * Renders a full HTML document in a hidden window at the document's own
     * height and copies the screenshot. `script` runs after load, which lets a
     * widget replay its final markup before the capture.
     */
    copyDocumentScreenshot: (input: {
      document: string;
      script?: string;
      width?: number;
    }) => Promise<boolean>;
    /** Writes text to a file chosen in the native save dialog. */
    saveTextFile: (input: SaveTextFileInput) => Promise<string | undefined>;
    /**
     * Writes base64 bytes to a file chosen in the native save dialog.
     * Returns the path, or undefined when cancelled.
     */
    saveBinaryFile: (input: SaveBinaryFileInput) => Promise<string | undefined>;
    /**
     * Asks the user for one or more files and returns their absolute paths.
     * Undefined when the dialog was cancelled.
     */
    pickFile: (input?: PickFileInput) => Promise<string[] | undefined>;
    /**
     * Opens a read-only conversation drawer rendered with the same message and
     * tool UI as the main transcript. Used for subagent runs today; any plugin
     * holding `ChatItem[]` can reuse it.
     */
    openTranscript: (input: {
      title: string;
      subtitle?: string;
      items: ChatItem[];
      /** Live subagent run: the drawer keeps polling its transcript until it settles. */
      subagentId?: string;
    }) => void;
  };
  events: {
    on: (
      name:
        | "theme"
        | "plugin:data"
        | "chat"
        | "file:opened"
        | "session"
        | "plugins"
        | "agent"
        | "status"
        | "changes"
        | "terminal"
        | "settings"
        | "workspace"
        | "automations",
      listener: (payload: unknown) => void,
    ) => () => void;
  };
  format: {
    time: (iso: string) => string;
    duration: (ms: number) => string;
  };
  /**
   * React, already loaded — for plugins that want to be React components.
   *
   * The host renders with React, so it hands the same instance over instead of
   * having every plugin bundle its own copy. `react-dom` plus `react` is ~225 KB
   * minified; a plugin that bundles its own pays that per plugin, and two copies
   * of React in one window is also two copies of its internals.
   *
   *     const { createRoot, useState } = api.react.react;
   *     const { jsx, jsxs } = api.react.jsxRuntime;
     *
   * Build the plugin with JSX as usual, but mark `react`, `react-dom` and
   * `react/jsx-runtime` external so the bundler emits imports rather than code:
   *
   *     esbuild panel.jsx --bundle --format=esm --external:react --external:react-dom \
   *       --external:react/jsx-runtime --outfile=build/panel.mjs
   *
   * The panel has to read these off `api` (or `globalThis.__wanderReact`) instead
   * of importing them, because plugin modules are loaded without an import map —
   * a bare `import "react"` cannot resolve. The common pattern is a tiny shim
   * module that re-exports from the global, so the rest of the code is ordinary
   * React.
   *
   * Absent when the workbench was built without React (it never is, but the field
   * is optional so a plugin does not break on an unknown host).
   */
  react?: {
    react: typeof import("react");
    reactDom: typeof import("react-dom");
    jsxRuntime: typeof import("react/jsx-runtime");
    jsxDevRuntime: typeof import("react/jsx-dev-runtime");
  };
}

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SaveTextFileInput {
  title?: string;
  defaultName: string;
  content: string;
  buttonLabel?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

/**
 * Saving bytes, not text.
 *
 * A plugin panel runs in the renderer, so the obvious way to write a downloaded
 * file is a Blob URL on an `<a download>`. That looks like it works — the click
 * fires, nothing throws — and the file never appears: Electron routes the
 * navigation to its download manager, which has no `will-download` handler here
 * and quietly drops it. ssh-deck reported "已保存" for a file that was not on
 * disk.
 *
 * So the main process writes it, the same way it writes text.
 */
export interface SaveBinaryFileInput {
  title?: string;
  defaultName: string;
  /** Base64. The data usually arrives base64-encoded from the far end anyway. */
  data: string;
  buttonLabel?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
}

/**
 * A native open dialog, for a plugin that needs a file rather than a folder.
 *
 * The counterpart of `saveTextFile`. Before this existed the only way to get a
 * path out of the user was to make them type it, which is why installing a
 * plugin from a downloaded zip had no entry point at all.
 */
export interface PickFileInput {
  title?: string;
  buttonLabel?: string;
  /** Absolute path the dialog starts in. */
  defaultPath?: string;
  filters?: Array<{ name: string; extensions: string[] }>;
  /** Allow more than one selection; the result is still an array. */
  multiple?: boolean;
}

export interface FileTreeEntry {
  name: string;
  path: string;
  relativePath: string;
  type: "file" | "directory";
  size: number;
  modified: string;
}

export interface FilePreview {
  path: string;
  relativePath: string;
  name: string;
  kind: "text" | "image" | "video" | "audio" | "binary" | "directory";
  content?: string;
  dataUrl?: string;
  language?: string;
  size: number;
  modified: string;
}

export type ArtifactKind =
  | "image"
  | "video"
  | "audio"
  | "document"
  | "web"
  | "data"
  | "code"
  | "other";

/**
 * `output` is a file the agent produced (write/edit), `read` is something it
 * inspected, `opened` is a user-opened file. Outputs win when a path is both.
 */
export type ArtifactSource = "output" | "read" | "opened";

export interface ArtifactChange {
  status: ChangeStatus;
  additions: number;
  deletions: number;
}

export interface ArtifactEntry {
  path: string;
  name: string;
  relativePath: string;
  folder: string;
  kind: ArtifactKind;
  extension: string;
  size: number;
  modified: string;
  source: ArtifactSource;
  exists: boolean;
  /** Present when this session wrote or edited the file; carries diff counts. */
  change?: ArtifactChange;
}

export interface FilesServiceApi {
  list: (path?: string) => Promise<FileTreeEntry[]>;
  tree: () => Promise<string[]>;
  read: (path: string) => Promise<FilePreview>;
  open: (path: string, line?: number) => Promise<void>;
  write: (path: string, content: string, expectedModified?: string) => Promise<FilePreview>;
  recent: () => Promise<string[]>;
  /** Session outputs and inspected files, newest first, with type metadata. */
  artifacts: () => Promise<ArtifactEntry[]>;
  /** Small data URL for an image artifact, used by the gallery. */
  thumbnail: (path: string) => Promise<string | undefined>;
  revert: (path: string) => Promise<void>;
  /** Reverts one hunk by index; refuses when the file changed since the diff. */
  revertHunk: (path: string, index: number) => Promise<SessionChange | undefined>;
  rename: (path: string, name: string) => Promise<FilePreview>;
  remove: (path: string) => Promise<void>;
  reveal: (path: string) => Promise<void>;
  /** Copies an artifact to a location chosen in a native save dialog; returns that path. */
  saveCopy: (path: string) => Promise<string | undefined>;
  openExternal: (path: string) => Promise<void>;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: number;
}

export type ChatItem =
  | {
      kind: "user";
      id: string;
      text: string;
      images?: PromptImage[];
      timestamp: number;
      pending?: boolean;
      /** Delivered into the running turn instead of waiting for the next one. */
      steer?: boolean;
      /** Files this turn changed, with enough detail to offer a one-click undo. */
      files?: TurnFileSummary[];
      /** Set once the user restored the files this turn produced. */
      filesUndone?: boolean;
    }
  | {
      kind: "assistant";
      id: string;
      text: string;
      thinking: string;
      thinkingStartedAt?: number;
      thinkingEndedAt?: number;
      streaming: boolean;
      error?: string;
      usage?: TokenUsage;
      timestamp: number;
    }
  | {
      kind: "tool";
      id: string;
      callId: string;
      name: string;
      args: Record<string, unknown>;
      /**
       * Raw tool-argument JSON while the model is still producing it. Streaming
       * renderers use it to paint partial output before the tool executes.
       */
      argsText?: string;
      /** Image blocks returned by the tool, decoded as base64 for preview. */
      images?: PromptImage[];
      /**
       * `aborted` is a terminal state for a tool whose turn ended before it did —
       * an interrupted run, or a provider that dropped the stream. Without it the
       * card kept rendering its spinner forever.
       */
      status: "running" | "ok" | "error" | "aborted";
      output: string;
      details?: unknown;
      durationMs?: number;
      artifactPath?: string;
      timestamp: number;
    }
  | {
      kind: "notice";
      id: string;
      text: string;
      tone: "info" | "success" | "warning" | "error";
      timestamp: number;
    }
  | {
      /** Pi summarized earlier turns: a boundary marker, not a chat message. */
      kind: "compaction";
      id: string;
      reason?: "manual" | "threshold" | "overflow";
      tokensBefore?: number;
      /** Still summarizing, so the row reads as in progress. */
      live?: boolean;
      timestamp: number;
    }
  | {
      kind: "approval";
      id: string;
      request: ApprovalRequest;
      status: "pending" | "allowed" | "denied";
      timestamp: number;
    }
  | {
      kind: "block";
      id: string;
      block: string;
      data: unknown;
      timestamp: number;
    };

export interface TurnFileSummary {
  relativePath: string;
  status: ChangeStatus;
  additions: number;
  deletions: number;
}

export interface ChatBlockContribution {
  id: string;
  entry: string;
  order: number;
  tools?: string[];
  block?: string;
  /** Rendered on its own instead of inside a collapsed tool-run group. */
  standalone?: boolean;
  /** Receives `argsText` while the model is still writing the arguments. */
  streamArgs?: boolean;
}

export interface ChatBlockMatch {
  plugin: PluginSnapshot;
  contribution: ChatBlockContribution;
}

export interface ChatBlockContext {
  item: ChatItem;
  api: PluginUiApi;
}

export type ChatBlockMount = (
  root: HTMLElement,
  context: ChatBlockContext,
) => void | (() => void);

/**
 * Optional in-place update hook. When present the host mounts once per item
 * lifecycle and calls `update` for every streamed change, which lets a block
 * patch its DOM (morphdom, canvas draw, …) instead of remounting.
 */
export type ChatBlockUpdate = (root: HTMLElement, context: ChatBlockContext) => void;

export interface ChatBlockModule {
  mount: ChatBlockMount;
  update?: ChatBlockUpdate;
}

export interface SessionSummary {
  id: string;
  path: string;
  name?: string;
  firstMessage: string;
  messageCount: number;
  /** When the conversation started. */
  created: string;
  /** Last activity, which is what the sidebar sorts and dates by. */
  modified: string;
  active: boolean;
  pinned?: boolean;
  archived?: boolean;
  running?: boolean;
  /** Finished in the background and not opened since. */
  attention?: "done" | "error";
}

export interface WorkbenchSnapshot {
  cwd: string;
  workspaceRecent: string[];
  home: string;
  appVersion: string;
  piVersion: string;
  theme: WorkbenchTheme;
  themes: WorkbenchTheme[];
  /** User override for `--font-ui`; empty keeps the theme's own stack. */
  uiFont?: string;
  /**
   * Whether a keystroke may stop the running turn (`mod+.`, or a bare Ctrl+C).
   *
   * Off by default: the stop button is in the composer, and a shortcut that ends a
   * turn is easy to hit by accident.
   */
  stopShortcut?: boolean;
  plugins: PluginSnapshot[];
  commands: CommandSnapshot[];
  piCommands: PiCommandInfo[];
  sessions: SessionSummary[];
  activeSessionId?: string;
  tab?: string;
  models: ModelSummary[];
  activeModel?: ModelSummary;
  skills: string[];
  tools: string[];
  status: "booting" | "ready" | "idle" | "running" | "error";
  error?: string;
  /** Recipient-facing flags: a shipped build hides internal runtime plumbing. */
  distribution?: {
    /** Shipped builds hide builtin plugins and internals. */
    hideInternals: boolean;
    /** Whether unfinished features are offered; off in a shipped build. */
    experimental: boolean;
    author: string;
  };
}

