import { existsSync, readFileSync, statSync } from "node:fs";
import { createPluginTools } from "./plugin-tools";
import { repairSessionFile } from "./session-repair";
import {
  TITLE_MAX_TOKENS,
  TITLE_SYSTEM_PROMPT,
  cleanTitle,
  hasNamingMaterial,
  titlePrompt,
} from "./session-title";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  VERSION,
  type AgentSession,
  type ExtensionAPI,
  type ExtensionFactory,
  isToolCallEventType,
} from "@earendil-works/pi-coding-agent";
import { listSessionsCached } from "./session-cache";
import type { PluginHost } from "@wanderpilot/plugin-host";
import type {
  AgentContextInfo,
  ApprovalDecision,
  ApprovalRequest,
  ChatItem,
  DelegateStep,
  DelegateTaskInput,
  DelegateTaskResult,
  FileDiff,
  Locale,
  McpServerDetail,
  McpServerInput,
  PiCommandInfo,
  PluginCompletionRequest,
  PluginCompletionResult,
  PromptImage,
  ProviderSummary,
  ProcessCommandResult,
  ProcessInfoSummary,
  ProcessOutputLine,
  SessionCheckpoint,
  SessionChange,
  SessionSummary,
  SkillSummary,
  SubagentRun,
} from "@wanderpilot/plugin-api";
import { Type } from "typebox";
import { approvalFor, resolveApproval } from "./approval";
import { runToolMiddlewareAfter, runToolMiddlewareBefore } from "./tool-middleware";
import {
  COMPLETION_LIMITS,
  CompletionBudget,
  completionResult,
  normalizeCompletionRequest,
  toPiMessages,
} from "./plugin-completion";
import { mcpSignature, planMcpSync, pluginMcpConfig } from "./plugin-mcp";
import {
  collectContextInjections,
  collectProviderHeaders,
  hasHook,
  rewriteProviderPayload,
  runBeforeCompactHooks,
  runHookObservers,
  summarizeContextMessages,
} from "./plugin-hooks";
import { assemblePiCommands, collectPiCommandSources } from "./commands";
import { buildPrompt, stripPromptContext, type PromptInput } from "./context";
import { writeFileSync } from "node:fs";
import { withReplyLanguage } from "./reply-language";
import { probeRuntimeFacts, runtimePrompt } from "./runtime-prompt";
import { createFileDiff } from "./diff";
import { isPlaceholderModel, pickStartupModel, publicModel, shouldCacheModels } from "./models";
import { mcpToolsFor } from "./mcp-tools";
import { estimateContextBreakdown } from "./context-usage";
import {
  assertMcpServerName,
  assertValidMcpEntry,
  parseMcpJsonInput,
  putMcpServer,
  splitCommandLine,
} from "./mcp-json";
import {
  applyUiEvent,
  settleRunningTools,
  contentToText,
  createPiEventMapper,
  displayUserPrompt,
  toolImagesFromSession,
  transcriptFromBranch,
  type PiEventMapper,
  type PiUiEvent,
} from "./events";
import { discoverNativePiResources, type NativePiResources } from "./native";
import { PromptQueue } from "./queue";
import {
  questionnaireForDialog,
  describeAnswer,
  findRunningQuestionnaire,
  type QuestionnaireQuestion,
  type QuestionnaireState,
} from "./questionnaire";
import {
  reduceSubagentEvent,
  subagentSignature,
  trimSubagentRuns,
} from "./subagents";
import {
  isSubagentOutputPath,
  parseSubagentChat,
  subagentOutputPath,
} from "./subagent-transcript";
import {
  attachCheckpoints,
  createTurnDraft,
  recordTurnFile,
  summarizeTurn,
  toStoredCheckpoint,
  type StoredTurnCheckpoint,
  type TurnFileSnapshot,
  type TurnDraft,
} from "./checkpoints";
import { revertHunkText } from "./hunks";
import {
  acquireModelRuntime,
  releaseModelRuntime,
  type ModelRuntimeLease,
} from "./runtime-pool";
import { enabledHarnessSources, HARNESS_PACKAGES, resolvePackageRoot } from "./harness";
import { skillOriginOf } from "./skill-origin";
import {
  createWorkbenchUiContext,
  type WorkbenchDialogRequest,
} from "./ui-context";

/**
 * How long an unanswered dialog waits before the turn is released.
 *
 * Overridable so a scripted run does not sit for two minutes waiting out a dialog
 * nobody can answer. The default is what a person gets.
 */
function positiveFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Two minutes: long enough to read a question and answer it, short enough that a
 * stuck run is obvious rather than silent. The approval prompt has its own
 * five-minute budget because approving a destructive command deserves more care.
 */
export const DIALOG_TIMEOUT_MS = positiveFromEnv("WANDERPILOT_DIALOG_TIMEOUT_MS", 2 * 60_000);

/**
 * What to answer when nobody answers.
 *
 * A `select` with options has a recommended first option, and continuing with it
 * keeps a run moving. Everything else — a free-text input, a confirmation, a
 * select with no options — has no defensible default, so the dialog is abandoned
 * and the agent is told nothing was chosen. Guessing which of two destructive
 * options was meant would be worse than stopping.
 */
export function dialogTimeoutAnswer(
  request: WorkbenchDialogRequest,
): string | boolean | undefined {
  if (request.kind !== "select") return undefined;
  const first = request.options?.[0];
  return typeof first === "string" && first.length > 0 ? first : undefined;
}

export interface ActiveModel {
  provider: string;
  id: string;
  name: string;
  active?: boolean;
  input?: Array<"text" | "image">;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export interface PiEngineState {
  cwd: string;
  profileDir: string;
  sessionPath?: string;
  sessionId?: string;
  sessionName?: string;
  status: "booting" | "idle" | "running" | "error";
  error?: string;
  model?: ActiveModel;
  tools: string[];
  skills: string[];
  transcript: ChatItem[];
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
  /** Live pi-subagents fleet, oldest first. */
  subagents: SubagentRun[];
}

export interface PiEngineOptions {
  cwd: string;
  appDataDir: string;
  pluginHost: PluginHost;
  /** Language the model should answer in; omitted keeps the prompt untouched. */
  replyLanguage?: Locale;
  includeNative?: boolean;
  disabledSkills?: string[];
  defaultModel?: { provider: string; id: string };
  /**
   * Thinking level to restore on boot.
   *
   * It was never persisted: the composer's picker called `agent:set-thinking`, which
   * only reached the live session. Every restart, and every reinstall, silently reset
   * the level to `off` — and the model went back to answering without reasoning.
   */
  defaultThinking?: string;
  /**
   * Generate a conversation title from the first exchange. Default on; tests and
   * scripted checks turn it off so a model call does not appear out of nowhere.
   */
  nameSessions?: boolean;
  /** Attach this engine straight to an existing session instead of a fresh one. */
  initialSessionId?: string;
  /**
   * Paint a restored transcript immediately and defer the Pi session boot
   * (extension/package discovery is the expensive part) to the first prompt.
   */
  lazyRestore?: boolean;
  onUiEvent: (event: PiUiEvent) => void;
  onState: (state: PiEngineState) => void;
  onSessionsChanged: () => void;
  onModelChanged: (model: ActiveModel) => void;
  onChanges?: (changes: SessionChange[]) => void;
  onExtensionDialog?: (request: EngineDialogRequest) => void;
  onExtensionDialogResolved?: (id: string) => void;
  /**
   * A dialog expired unanswered.
   *
   * `answer` is what was used instead — the recommended option for a select,
   * `undefined` when the run is being abandoned. The UI uses this to say so
   * instead of leaving the card looking like it is still waiting.
   */
  onDialogTimedOut?: (id: string, answer: string | boolean | undefined) => void;
  onApprovalRequest?: (
    request: ApprovalRequest,
    signal?: AbortSignal,
  ) => Promise<ApprovalDecision>;
}

export type EngineDialogRequest = WorkbenchDialogRequest & { id: string };

const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/**
 * Pulls a usable string out of whatever a plugin tool returned.
 *
 * The plugin API documented `{ content }` for a while while the host read
 * `{ text }`, so both shapes exist in the wild. `onUpdate` already took
 * `{ text }`. Anything that is not a string becomes a placeholder rather than
 * `undefined`: a `text` block with no `text` poisons the transcript permanently,
 * because pi's token estimator reads `block.text.length` on every later request.
 */
export function coerceToolText(result: unknown): string {
  const source = (result ?? {}) as Record<string, unknown>;
  for (const key of ["text", "content", "output", "message"]) {
    const value = source[key];
    if (typeof value === "string") return value;
  }
  // Some plugins return a bare string, or a content array like pi's own tools.
  if (typeof result === "string") return result;
  if (Array.isArray(source.content)) {
    const parts = (source.content as unknown[])
      .map((block) => {
        if (typeof block === "string") return block;
        const text = (block as { text?: unknown } | undefined)?.text;
        return typeof text === "string" ? text : "";
      })
      .filter((part) => part.length > 0);
    if (parts.length > 0) return parts.join("\n");
  }
  return "(no tool output)";
}

function normalizePromptInput(input: string | PromptInput): PromptInput {
  return typeof input === "string"
    ? { text: input }
    : { text: input.text, context: input.context, images: input.images, memory: input.memory };
}

function toImageContents(images: PromptInput["images"]) {
  return images?.map((image) => ({
    type: "image" as const,
    data: image.data,
    mimeType: image.mimeType,
  }));
}

export class PiEngine {
  private readonly cwd: string;
  private readonly appDataDir: string;
  private readonly sessionDir: string;
  private readonly checkpointDir: string;
  private readonly profileDir: string;
  private readonly pluginHost: PluginHost;
  private readonly includeNative: boolean;
  private readonly defaultModel?: { provider: string; id: string };
  private readonly initialSessionId?: string;
  private readonly lazyRestore: boolean;
  private readonly callbacks: Pick<
    PiEngineOptions,
    | "onUiEvent"
    | "onState"
    | "onSessionsChanged"
    | "onModelChanged"
    | "onChanges"
    | "onExtensionDialog"
    | "onExtensionDialogResolved"
    | "onDialogTimedOut"
    | "onApprovalRequest"
  >;
  private native!: NativePiResources;
  private replyLanguage?: Locale;
  /** Built once from the live PATH; the environment cannot change at runtime. */
  private runtimeSection?: string;
  /** Guards the one-shot prompt dump used by smoke tests. */
  private promptDumped = false;
  private session?: AgentSession;
  private manager?: SessionManager;
  private loader?: DefaultResourceLoader;
  private unsubscribe?: () => void;
  private mapper?: PiEventMapper;
  private transcript: ChatItem[] = [];
  private sessionSurfaced = false;
  private status: PiEngineState["status"] = "booting";
  private error?: string;
  private bridgePi?: ExtensionAPI;
  private eventBus?: ExtensionAPI["events"];
  /** Rolling per-plugin budget for `services.agent.complete`. */
  private readonly completionBudget = new CompletionBudget();
  /** Plugin MCP servers currently registered with Pi, keyed by resolved name. */
  private readonly pluginMcp = new Map<string, string>();
  private runtimeLease?: ModelRuntimeLease;
  private preferredModel?: { provider: string; id: string };
  private modelsCache?: { at: number; models: ActiveModel[] };
  private reloadQueued = false;
  private readonly sessionAllowedRules = new Set<string>();
  private readonly pendingEdits = new Map<
    string,
    { path: string; relativePath: string; before?: string }
  >();
  private readonly changes = new Map<string, SessionChange>();
  /**
   * The session-start content of every path the agent edits. Changes are shown
   * against this baseline, so undoing one turn does not erase earlier work.
   */
  private readonly baselines = new Map<string, { relativePath: string; before?: string }>();
  private readonly toolStartedAt = new Map<string, number>();
  private readonly turnCheckpoints = new Map<string, StoredTurnCheckpoint>();
  private readonly turnDrafts = new Map<string, TurnDraft>();
  private currentTurnId?: string;
  private readonly queue = new PromptQueue();
  private draining = false;
  private readonly disabledSkillDirs = new Set<string>();
  /** Package roots whose skills count as plugin-provided, not custom paths. */
  private harnessRoots: string[] = [];
  private allSkills: SkillSummary[] = [];
  /** Set while a restored session paints its transcript before the engine boots. */
  private bootPromise?: Promise<void>;
  private pendingManager?: SessionManager;
  private restoredThinking?: string;
  /** Set while a title request is in flight, so two turns cannot race for it. */
  private namingInFlight = false;
  /**
   * Whether to name sessions with the model at all.
   *
   * Off in tests and in the checks that drive a fake provider: a naming call is a
   * real request, and a harness that did not expect it would see its request count
   * change.
   */
  private readonly namingEnabled: boolean;
  private restoredModel?: ActiveModel;
  private breakdownCache?: { key: string; value: ReturnType<typeof estimateContextBreakdown> };
  private disposed = false;
  private dialogSeq = 0;
  private readonly pendingDialogs = new Map<
    string,
    (value: string | boolean | undefined) => void
  >();
  private subagents: SubagentRun[] = [];
  private subagentSignature = "";
  private subagentTimer?: NodeJS.Timeout;
  private subagentOff: Array<() => void> = [];
  /** Question the currently open select/input dialog belongs to. */
  private questionnaire?: QuestionnaireState;
  private readonly dialogQuestions = new Map<
    string,
    { question: QuestionnaireQuestion; multiSelect: boolean }
  >();

  constructor(options: PiEngineOptions) {
    this.cwd = resolve(options.cwd);
    this.appDataDir = resolve(options.appDataDir);
    for (const dir of options.disabledSkills ?? []) this.disabledSkillDirs.add(resolve(dir));
    this.sessionDir = join(this.appDataDir, "sessions");
    this.checkpointDir = join(this.appDataDir, "checkpoints");
    this.profileDir = join(this.appDataDir, "agent");
    this.pluginHost = options.pluginHost;
    this.restoredThinking = options.defaultThinking;
    this.namingEnabled = options.nameSessions !== false;
    this.includeNative = options.includeNative ?? true;
    this.defaultModel = options.defaultModel;
    this.replyLanguage = options.replyLanguage;
    this.initialSessionId = options.initialSessionId;
    this.lazyRestore = options.lazyRestore ?? false;
    this.callbacks = options;
  }

  /** Applies to the next run; the prompt addendum is rebuilt on every turn. */
  setReplyLanguage(locale: Locale | undefined): void {
    this.replyLanguage = locale;
  }

  async initialize(): Promise<void> {
    await mkdir(this.sessionDir, { recursive: true });
    await mkdir(this.checkpointDir, { recursive: true });
    // rpiv-* extensions honor XDG_CONFIG_HOME; keep their state inside the
    // workbench profile instead of writing to the user's ~/.config.
    process.env.XDG_CONFIG_HOME = join(this.appDataDir, "config");
    this.native = await discoverNativePiResources({
      cwd: this.cwd,
      profileDir: this.profileDir,
      includeNative: this.includeNative,
    });
    this.sessionAllowedRules.clear();
    process.env.PI_CODING_AGENT_DIR = this.profileDir;
    if (this.initialSessionId) {
      const existing = (await listSessionsCached(this.cwd, this.sessionDir)).find(
        (session) => session.id === this.initialSessionId,
      );
      if (existing) {
        this.sessionSurfaced = true;
        // A transcript written by an older build can contain a text block with
        // no `text`. pi's token estimator reads `block.text.length` on every
        // request, so such a session fails forever — and the record is already
        // on disk by the time anyone notices. Repairing before the manager
        // reads it is the only place that can fix an existing conversation.
        await repairSessionFile(existing.path).catch(() => undefined);
        const manager = SessionManager.open(existing.path, this.sessionDir, this.cwd);
        this.manager = manager;
        // Paint the stored conversation immediately; the loader and agent
        // session boot in the background so switching never waits on scans.
        this.transcript = this.decorateTranscript(
          transcriptFromBranch(manager.getBranch(), this.cwd, {
            sessionPath: existing.path,
            lazyImages: true,
          }),
        );
        this.restoredModel = await this.storedModel(manager);
        if (this.lazyRestore) {
          // Extensions and harness packages are the expensive part of a boot.
          // Load just skills/prompts/themes so slash commands still work, and
          // start the full Pi session on the first prompt.
          this.loader = await this.createPreviewLoader();
          this.pendingManager = manager;
          this.status = "idle";
          this.emitState();
          return;
        }
        this.status = "booting";
        this.emitState();
        this.bootPromise = this.createSession(manager)
          .catch((error) => {
            this.error = error instanceof Error ? error.message : String(error);
            this.status = "error";
            this.emitState();
          })
          .finally(() => {
            this.bootPromise = undefined;
          });
        return;
      }
    }
    await this.createSession(SessionManager.create(this.cwd, this.sessionDir));
  }

  getState(): PiEngineState {
    // Both sources can hold Pi's `unknown/unknown` placeholder: the live session
    // on a profile with no providers, and `restoredModel` read back from a
    // session file that was written while there were none.
    const current = this.session?.model ?? this.restoredModel;
    const sessionModel = publicModel(
      current
        ? {
            provider: current.provider,
            id: current.id,
            name: current.name ?? current.id,
          }
        : undefined,
    );
    return {
      cwd: this.cwd,
      profileDir: this.profileDir,
      sessionPath: this.session?.sessionFile ?? this.manager?.getSessionFile(),
      sessionId: this.session?.sessionId ?? this.manager?.getSessionId(),
      sessionName: this.session?.sessionName
        ? displayUserPrompt(this.session.sessionName)
        : this.manager?.getSessionName(),
      status: this.status,
      error: this.error,
      model: sessionModel,
      tools: this.session
        ? this.session.getAllTools().map((tool) => tool.name).sort()
        : [],
      skills: this.loader?.getSkills().skills.map((skill) => skill.name).sort() ?? [],
      transcript: this.transcript,
      native: {
        extensions: this.native.extensionPaths.length,
        skills: this.native.skillPaths.length,
        themes: this.native.themes.length,
        prompts: this.native.promptPaths.length,
        extensionPaths: this.native.extensionPaths,
        skillPaths: this.native.skillPaths,
        themePaths: this.native.themePaths,
        promptPaths: this.native.promptPaths,
        copied: this.native.copied,
        diagnostics: this.native.diagnostics,
      },
      subagents: trimSubagentRuns(this.subagents).map((run) => ({ ...run })),
    };
  }

  /**
   * Restored transcripts keep only a reference to each historical tool image;
   * the renderer asks for the bytes when a card is actually opened.
   */
  async readTranscriptImages(sessionPath: string, callId: string): Promise<PromptImage[]> {
    const target = resolve(sessionPath);
    const rel = relative(resolve(this.sessionDir), target);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error("Session file is outside the workbench store");
    }
    const raw = await readFile(target, "utf8");
    return toolImagesFromSession(raw, callId);
  }

  /** Live pi-subagents fleet for the activity strip. */
  getSubagents(): SubagentRun[] {
    return trimSubagentRuns(this.subagents).map((run) => ({ ...run }));
  }

  /**
   * Reads the transcript pi-subagents streams for one agent. The path comes
   * from the Agent tool result; the file is re-parsed on demand so the drawer
   * shows fresh tool calls while the agent is still running.
   */
  async subagentChat(id: string): Promise<ChatItem[]> {
    const path = subagentOutputPath(this.transcript, id);
    if (!path || !isSubagentOutputPath(path, id)) return [];
    try {
      const raw = await readFile(path, "utf8");
      return parseSubagentChat(raw);
    } catch {
      return [];
    }
  }

  get transcriptItems(): ChatItem[] {
    return this.transcript;
  }

  /** Cheap identity lookup for high-frequency event routing. */
  get sessionId(): string | undefined {
    return this.session?.sessionId ?? this.manager?.getSessionId();
  }

  /**
   * Everything Pi would offer behind `/`: built-ins, extension commands,
   * prompt templates and skills. Skills stay filtered by the workbench's
   * enable/disable state because the resource loader already dropped them.
   */
  listPiCommands(): PiCommandInfo[] {
    // A lazily restored session has a preview loader but no session yet; its
    // skills and prompts are already known, so the slash menu must not wait
    // for the first prompt to show them. Extension commands do need the
    // running session and appear once it boots.
    return assemblePiCommands(
      collectPiCommandSources({ session: this.session, loader: this.loader }),
    );
  }

  listChanges(): SessionChange[] {
    return [...this.changes.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getChange(path: string): SessionChange | undefined {
    return this.changes.get(resolve(path));
  }

  /**
   * Reverts a single hunk of a tracked diff. The file must still match the
   * `after` snapshot, so a stale review can never write over newer edits.
   */
  async revertHunk(relativePath: string, index: number): Promise<SessionChange | undefined> {
    const absolute = resolve(this.cwd, relativePath);
    const rel = relative(this.cwd, absolute);
    if (rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error("This change is outside the workspace.");
    }
    const change = this.changes.get(absolute);
    if (!change) throw new Error("This file has no tracked change in the current session.");
    const diff = change.diff;
    if (diff.truncated || diff.after === undefined) {
      throw new Error("This diff is too large for hunk-level revert; revert the whole file instead.");
    }
    const hunk = diff.hunks[index];
    if (!hunk) throw new Error(`Unknown hunk: ${index}`);
    const current = await readFile(absolute, "utf8");
    if (current !== diff.after) {
      throw new Error("The file changed on disk since this diff. Reopen the review to refresh.");
    }
    const next = revertHunkText(current, hunk);
    if (next === current) throw new Error("This hunk is already reverted.");
    await writeFile(absolute, next, "utf8");

    const baseline = this.baselines.get(absolute) ?? {
      relativePath,
      before: diff.before,
    };
    const nextDiff = createFileDiff(relativePath, baseline.before, next);
    if (!nextDiff) {
      this.changes.delete(absolute);
    } else {
      this.changes.set(absolute, {
        path: absolute,
        relativePath,
        status: nextDiff.status,
        additions: nextDiff.additions,
        deletions: nextDiff.deletions,
        updatedAt: Date.now(),
        diff: nextDiff,
      });
    }
    this.callbacks.onChanges?.(this.listChanges());
    return this.changes.get(absolute);
  }

  forgetChange(path: string): void {
    if (this.changes.delete(resolve(path))) {
      this.callbacks.onChanges?.(this.listChanges());
    }
  }

  /** Turns that changed files, newest first, for the active session. */
  listTurnCheckpoints(): Array<{
    id: string;
    text: string;
    createdAt: number;
    files: ReturnType<typeof summarizeTurn>;
  }> {
    return [...this.turnCheckpoints.values()]
      .sort((left, right) => right.createdAt - left.createdAt)
      .map((checkpoint) => ({
        id: checkpoint.id,
        text: checkpoint.text,
        createdAt: checkpoint.createdAt,
        files: summarizeTurn(checkpoint.files),
      }));
  }

  /**
   * Restores every file a turn touched to its content at the start of that
   * turn. Files the turn created are removed. Runs synchronously relative to
   * the agent, so it refuses while a turn is streaming.
   */
  async restoreTurn(turnId: string): Promise<ReturnType<typeof summarizeTurn>> {
    if (this.status === "running") {
      throw new Error("Stop the running turn before restoring files.");
    }
    const checkpoint = this.turnCheckpoints.get(turnId);
    if (!checkpoint || checkpoint.files.length === 0) {
      throw new Error("This turn has no tracked file changes to restore.");
    }
    for (const file of checkpoint.files) {
      const target = resolve(this.cwd, file.relativePath);
      const rel = relative(this.cwd, target);
      if (rel.startsWith("..") || isAbsolute(rel)) continue;
      if (file.before === undefined) {
        await rm(target, { force: true });
      } else {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, file.before, "utf8");
      }
      await this.refreshChangeAfterRestore(target, file.relativePath);
    }
    const summary = summarizeTurn(checkpoint.files);
    this.turnCheckpoints.delete(turnId);
    await this.saveCheckpoints();
    this.apply({
      type: "notice",
      text: `Restored ${summary.length} file${summary.length === 1 ? "" : "s"} from this turn.`,
      tone: "success",
    });
    this.apply({ type: "turn-files", id: turnId, undone: true });
    this.callbacks.onChanges?.(this.listChanges());
    this.emitState();
    return summary;
  }

  /**
   * Runs a task in a child Pi session. The child owns a fresh conversation and
   * context window, shares the workspace, model and skills, and gets no plugin
   * tools — so `delegate_task` cannot recurse. Progress streams back through
   * the tool card; the parent keeps its own transcript untouched.
   */
  async delegate(
    input: DelegateTaskInput,
    onUpdate?: (text: string) => void,
  ): Promise<DelegateTaskResult> {
    const task = input.task.trim();
    if (!task) throw new Error("delegate_task needs a task.");
    const subagentDir = join(this.appDataDir, "subagents");
    await mkdir(subagentDir, { recursive: true });

    const session = await this.createChildSession(subagentDir);

    const steps: DelegateStep[] = [];
    const running = new Map<string, { name: string; summary: string; startedAt: number }>();
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "tool_execution_start") {
        if (steps.length >= MAX_DELEGATE_STEPS) return;
        const summary = progressTarget(event.args);
        const step: DelegateStep = {
          name: event.toolName,
          summary,
          status: "running",
        };
        steps.push(step);
        running.set(event.toolCallId, {
          name: event.toolName,
          summary,
          startedAt: Date.now(),
        });
        onUpdate?.(`→ ${event.toolName}${summary ? ` ${summary}` : ""}`);
        return;
      }
      if (event.type === "tool_execution_end") {
        const pending = running.get(event.toolCallId);
        if (!pending) return;
        running.delete(event.toolCallId);
        const step = steps.find(
          (entry) =>
            entry.status === "running" &&
            entry.name === pending.name &&
            entry.summary === pending.summary,
        );
        if (step) {
          step.status = event.isError ? "error" : "ok";
          step.durationMs = Date.now() - pending.startedAt;
        }
        if (event.isError) {
          onUpdate?.(`✗ ${pending.name}${pending.summary ? ` ${pending.summary}` : ""}`);
        }
      }
    });

    const abort = () => void session.abort();
    input.signal?.addEventListener("abort", abort, { once: true });
    try {
      const prompt = input.context?.trim()
        ? `${task}\n\nContext from the parent agent:\n${input.context.trim()}`
        : task;
      await session.prompt(prompt);
      const text = session.getLastAssistantText()?.trim() ?? "";
      return {
        text: text || "The subagent finished without a written answer.",
        sessionId: session.sessionId,
        steps,
      };
    } finally {
      input.signal?.removeEventListener("abort", abort);
      unsubscribe();
      session.dispose();
    }
  }

  /**
   * Runs an unattended prompt in a child session stored in the normal session
   * folder, so the run shows up in the sidebar like any other conversation.
   * The active session and composer are left alone.
   */
  async runAutomation(input: {
    name: string;
    prompt: string;
  }): Promise<{ sessionId: string; text: string }> {
    if (this.status === "running") {
      throw new Error("Wait for the current turn to finish before running an automation.");
    }
    const session = await this.createChildSession(this.sessionDir);
    session.setSessionName(input.name);
    try {
      await session.prompt(input.prompt);
      return {
        sessionId: session.sessionId,
        text: session.getLastAssistantText()?.trim() ?? "",
      };
    } finally {
      session.dispose();
      this.callbacks.onSessionsChanged?.();
    }
  }

  private async createChildSession(sessionDir: string): Promise<AgentSession> {
    const parent = this.requireSession();
    const modelRuntime = await this.ensureModelRuntime();
    const settingsManager = SettingsManager.inMemory(this.native.settings, {
      projectTrusted: true,
    });
    const loader = new DefaultResourceLoader({
      cwd: this.cwd,
      agentDir: this.profileDir,
      settingsManager,
      additionalSkillPaths: [
        ...new Set([
          ...this.native.skillPaths,
          ...this.pluginHost.getAgentContributions().skillPaths,
        ]),
      ],
      additionalPromptTemplatePaths: this.native.promptPaths,
      additionalThemePaths: this.native.themePaths,
      extensionFactories: [this.createProviderOnlyFactory()],
    });
    await loader.reload();

    const manager = SessionManager.create(this.cwd, sessionDir);
    const { session } = await createAgentSession({
      cwd: this.cwd,
      agentDir: this.profileDir,
      modelRuntime,
      resourceLoader: loader,
      sessionManager: manager,
      settingsManager,
      model: parent.model,
      thinkingLevel: parent.thinkingLevel,
    });
    await session.bindExtensions({ mode: "json" });
    return session;
  }

  async prompt(input: string | PromptInput): Promise<void> {
    await this.waitForSession();
    const normalized = normalizePromptInput(input);
    if (this.status === "running") {
      const queued = this.queue.push(normalized);
      this.apply({
        type: "user-queued",
        id: queued.id,
        text: normalized.text,
        images: normalized.images,
        timestamp: Date.now(),
      });
      this.emitState();
      return;
    }
    await this.runTurn(normalized, `user-${Date.now()}`);
  }

  /**
   * Delivers a message into the turn that is already running. Pi hands it to the
   * model after the current tool calls finish, without aborting the run, so the
   * user can correct course without losing work. Returns false when idle: the
   * caller then sends a normal prompt instead.
   */
  async steer(input: string | PromptInput): Promise<boolean> {
    if (this.status !== "running") return false;
    const session = this.requireSession();
    const normalized = normalizePromptInput(input);
    await session.steer(buildPrompt(normalized), toImageContents(normalized.images));
    this.apply({
      type: "user-steer",
      id: `steer-${Date.now()}`,
      text: normalized.text,
      images: normalized.images,
      timestamp: Date.now(),
    });
    this.emitState();
    return true;
  }

  private async runTurn(input: PromptInput, id: string): Promise<void> {
    const session = this.requireSession();
    const timestamp = Date.now();
    const draft = createTurnDraft(id, input.text, timestamp);
    this.turnDrafts.set(id, draft);
    this.currentTurnId = id;
    this.apply({
      type: "user",
      id,
      text: input.text,
      images: input.images,
      timestamp,
    });
    this.status = "running";
    this.emitState();
    // Sessions are flushed to disk at turn end; surface the live thread now.
    if (!this.sessionSurfaced) {
      this.sessionSurfaced = true;
      this.callbacks.onSessionsChanged?.();
    }
    try {
      await session.prompt(buildPrompt(input), {
        images: toImageContents(input.images),
      });
      this.status = "idle";
      this.error = undefined;
    } catch (error) {
      this.status = "error";
      this.error = error instanceof Error ? error.message : String(error);
      this.apply({ type: "notice", text: this.error, tone: "error" });
    } finally {
      this.currentTurnId = undefined;
      this.turnDrafts.delete(id);
      const checkpoint =
        draft.files.size > 0 ? toStoredCheckpoint(draft) : undefined;
      if (checkpoint) {
        this.turnCheckpoints.set(id, checkpoint);
        this.pruneCheckpoints();
        void this.saveCheckpoints();
      }
      this.apply({
        type: "turn-files",
        id,
        files: checkpoint ? summarizeTurn(checkpoint.files) : undefined,
      });
      this.emitState();
      this.callbacks.onSessionsChanged();
      if (this.queue.size > 0 && this.status !== "error") void this.drainQueue();
    }
  }

  private async drainQueue(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.size > 0 && this.status !== "error") {
        const next = this.queue.shift();
        if (!next) break;
        await this.runTurn(next.input, next.id);
      }
      if (this.status === "error" && this.queue.size > 0) {
        const dropped = this.queue.clear();
        this.apply({ type: "queue-cleared", count: dropped });
        this.apply({
          type: "notice",
          text: `Discarded ${dropped} queued prompt${dropped === 1 ? "" : "s"} after an error.`,
          tone: "warning",
        });
      }
    } finally {
      this.draining = false;
    }
  }

  async abort(): Promise<void> {
    const dropped = this.queue.clear();
    await this.session?.abort();
    if (dropped > 0) {
      this.apply({ type: "queue-cleared", count: dropped });
      this.apply({
        type: "notice",
        text: `Stopped. Discarded ${dropped} queued prompt${dropped === 1 ? "" : "s"}.`,
        tone: "info",
      });
    }
    this.status = "idle";
    this.emitState();
  }

  cancelQueued(id: string): void {
    if (!this.queue.remove(id)) return;
    this.apply({ type: "queue-remove", id });
    this.emitState();
  }

  reorderQueued(id: string, index: number): void {
    if (!this.queue.move(id, index)) return;
    this.apply({ type: "queue-reorder", id, index });
    this.emitState();
  }

  contextInfo(): AgentContextInfo {
    const session = this.session;
    const usage = session?.getContextUsage();
    const contextWindow =
      usage?.contextWindow ??
      session?.model?.contextWindow ??
      this.restoredModel?.contextWindow ??
      0;
    const cacheKey = `${this.manager?.getEntryCount() ?? 0}:${usage?.tokens ?? "unknown"}`;
    const cached = this.manager ? this.breakdownCache : undefined;
    let breakdown = cached?.key === cacheKey ? cached.value : undefined;
    if (!breakdown) {
      // A lazily restored session has no live AgentSession yet; its manager
      // still holds the projected messages, so the split works before the
      // first prompt.
      const messages =
        this.manager?.buildSessionProjection().messages ?? session?.messages ?? [];
      breakdown = estimateContextBreakdown({
        messages,
        tools: session?.getAllTools() ?? [],
        activeToolNames: session?.getActiveToolNames(),
        usageTokens: usage?.tokens ?? null,
      });
    }
    if (this.manager && cached?.key !== cacheKey) {
      this.breakdownCache = { key: cacheKey, value: breakdown };
    }
    const estimated = breakdown.parts.reduce((sum, part) => sum + part.tokens, 0);
    const tokens = usage?.tokens ?? (estimated > 0 ? estimated : null);
    const percent =
      usage?.percent ??
      (tokens !== null && contextWindow > 0 ? (tokens / contextWindow) * 100 : null);
    const supportsThinking = session
      ? session.supportsThinking()
      : Boolean(this.restoredModel?.reasoning);
    return {
      tokens,
      contextWindow,
      percent,
      thinkingLevel: session?.thinkingLevel ?? this.restoredThinking ?? "off",
      thinkingLevels: session
        ? supportsThinking
          ? session.getAvailableThinkingLevels()
          : []
        : supportsThinking
          ? [...THINKING_LEVELS]
          : [],
      supportsThinking,
      estimated: usage?.tokens == null && estimated > 0,
      ...breakdown,
    };
  }

  async compact(instructions?: string): Promise<AgentContextInfo> {
    await this.waitForSession();
    const session = this.requireSession();
    await session.compact(instructions);
    this.emitState();
    return this.contextInfo();
  }

  /**
   * Names the live session, and writes the name into the session file so it
   * survives a restart.
   *
   * Pi already prefers `session.name` over the first message when listing
   * sessions — the field simply never got set for an ordinary conversation, so
   * every thread was labelled with whatever the user happened to type first.
   */
  async setSessionName(name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed || !this.session) return;
    this.session.setSessionName(trimmed);
    this.callbacks.onSessionsChanged?.();
    this.emitState();
  }

  /**
   * Names the conversation once, after its first exchange.
   *
   * The sidebar used to show the first user message, which stops describing the
   * session as soon as it gets interesting. This asks the active model for a short
   * title from the first ask and the first answer, then stores it so Pi's own
   * session list picks it up.
   *
   * Deliberately one-shot: a title that changes under the reader's cursor is worse
   * than one that has gone slightly stale, and a rename on every turn would also
   * mean a model call on every turn.
   */
  private async nameSessionIfNeeded(): Promise<void> {
    if (this.namingInFlight || this.session?.sessionName) return;
    if (!this.namingEnabled) return;

    const firstUser = this.transcript.find(
      (item): item is Extract<ChatItem, { kind: "user" }> =>
        item.kind === "user" && !item.pending,
    );
    const firstAssistant = this.transcript.find(
      (item): item is Extract<ChatItem, { kind: "assistant" }> =>
        item.kind === "assistant" && Boolean(item.text?.trim()),
    );
    const userText = firstUser?.text;
    const assistantText = firstAssistant?.text;
    if (!hasNamingMaterial({ userText, assistantText })) return;

    this.namingInFlight = true;
    try {
      const raw = await this.completeText({
        systemPrompt: TITLE_SYSTEM_PROMPT,
        prompt: titlePrompt({ userText: userText!, assistantText: assistantText! }),
        maxTokens: TITLE_MAX_TOKENS,
      });
      const title = cleanTitle(raw);
      // A rename must never surface as an error: the conversation is fine without a
      // title, and it already has a usable fallback (the first message).
      if (title) await this.setSessionName(title);
    } catch {
      // Model unavailable, no active model, rate limited — all leave the fallback
      // in place, which is what the sidebar showed before this existed.
    } finally {
      this.namingInFlight = false;
    }
  }

  /** The live session's name, if one was set. */
  get sessionName(): string | undefined {
    return this.session?.sessionName;
  }

  async setThinkingLevel(level: string): Promise<AgentContextInfo> {
    if (!this.session) {
      this.restoredThinking = level;
      return this.contextInfo();
    }
    const session = this.requireSession();
    session.setThinkingLevel(level as Parameters<AgentSession["setThinkingLevel"]>[0]);
    return this.contextInfo();
  }

  listCheckpoints(): SessionCheckpoint[] {
    const session = this.session;
    if (!session) {
      const manager = this.pendingManager ?? this.manager;
      if (!manager) return [];
      const checkpoints: SessionCheckpoint[] = [];
      for (const raw of manager.getBranch()) {
        const entry = raw as {
          type?: string;
          id?: string;
          message?: { role?: string; content?: unknown };
        };
        if (entry.type !== "message" || !entry.message || typeof entry.id !== "string") continue;
        if (entry.message.role !== "user") continue;
        checkpoints.push({
          id: entry.id,
          text: stripPromptContext(contentToText(entry.message.content)),
          index: checkpoints.length,
        });
      }
      return checkpoints;
    }
    const branch = new Set(session.sessionManager.getBranch().map((entry) => entry.id));
    return session
      .getUserMessagesForForking()
      .filter((entry) => branch.has(entry.entryId))
      .map((entry, index) => ({
        id: entry.entryId,
        text: stripPromptContext(entry.text),
        index,
      }));
  }

  async rewind(entryId: string): Promise<string | undefined> {
    await this.waitForSession();
    const session = this.requireSession();
    const dropped = this.queue.clear();
    if (dropped > 0) this.apply({ type: "queue-cleared", count: dropped });
    const result = await session.navigateTree(entryId, { summarize: false });
    this.afterBranchChange(session);
    return result.editorText ? stripPromptContext(result.editorText) : undefined;
  }

  async editPrompt(original: string, input: string | PromptInput): Promise<void> {
    if (this.status === "running") {
      throw new Error("Stop the running turn before editing an earlier message.");
    }
    const target = [...this.listCheckpoints()].reverse().find((entry) => entry.text === original);
    if (!target) {
      throw new Error(
        "This message is not on the active branch anymore. Use Session history to pick a checkpoint.",
      );
    }
    await this.rewind(target.id);
    await this.prompt(input);
  }

  async fork(entryId: string): Promise<string> {
    await this.waitForSession();
    const session = this.requireSession();
    const source = session.sessionFile;
    if (!source) throw new Error("This session has not been saved yet; send a prompt first.");
    const manager = SessionManager.forkFrom(source, this.cwd, this.sessionDir);
    await this.createSession(manager);
    const forked = this.requireSession();
    await forked.navigateTree(entryId, { summarize: false });
    this.afterBranchChange(forked);
    return forked.sessionId;
  }

  listSkills(): SkillSummary[] {
    return this.allSkills.map((skill) => ({ ...skill }));
  }

  /**
   * The full SKILL.md of one skill.
   *
   * The list only carries a one-line description, which is enough to pick a
   * skill by name but not to judge what it will actually do — the body is where
   * the rules live. Reading it here means the UI can show it without knowing
   * anything about where skills are stored.
   *
   * `baseDir` comes from the renderer, so it is checked against the loaded set
   * first: an arbitrary path would otherwise turn this into a file reader.
   */
  async readSkillFile(baseDir: string): Promise<string> {
    const skill = this.allSkills.find((entry) => entry.baseDir === baseDir);
    if (!skill) throw new Error(`Unknown skill: ${baseDir}`);
    const file = join(skill.baseDir, "SKILL.md");
    // A skill directory without SKILL.md is not a skill; the loader would not
    // have listed it.
    return await readFile(file, "utf8");
  }

  /** Re-reads skill roots after the profile or project gained a new skill. */
  async reloadSkills(): Promise<SkillSummary[]> {
    if (this.loader) await this.loader.reload();
    this.emitState();
    return this.listSkills();
  }

  /**
   * Skill roots that ship with the app: builtin plugin skills plus the bundled
   * Pi ecosystem packages. A shipped build hides these from user-facing lists.
   */
  private bundledSkillRoots(): string[] {
    const pluginSkills = this.pluginHost
      .list()
      .filter((plugin) => plugin.source === "builtin")
      .flatMap((plugin) => plugin.contributions.skills);
    const harnessRoots = HARNESS_PACKAGES.map((entry) => resolvePackageRoot(entry.name))
      .filter((root): root is string => Boolean(root));
    return [...pluginSkills, ...harnessRoots].map((root) => resolve(root));
  }

  private isBundledSkill(baseDir: string, roots: string[]): boolean {
    const target = resolve(baseDir);
    return roots.some((root) => {
      const rel = relative(root, target);
      return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
    });
  }

  async setSkillEnabled(baseDir: string, enabled: boolean): Promise<SkillSummary[]> {
    const target = resolve(baseDir);
    if (enabled) this.disabledSkillDirs.delete(target);
    else this.disabledSkillDirs.add(target);
    if (this.loader) await this.loader.reload();
    this.allSkills = this.allSkills.map((skill) => ({
      ...skill,
      enabled: !this.disabledSkillDirs.has(resolve(skill.baseDir)),
    }));
    this.emitState();
    return this.listSkills();
  }

  async listProviders(): Promise<ProviderSummary[]> {
    const active = this.session?.model ?? this.restoredModel;
    const result: ProviderSummary[] = [];
    const config = await readJsonFile(join(this.profileDir, "models.json"));
    const providers = isRecord(config?.providers)
      ? config.providers
      : isRecord(config)
        ? Object.fromEntries(
            Object.entries(config).filter(([, value]) => isRecord(value)),
          )
        : {};
    for (const [id, entry] of Object.entries(providers)) {
      if (!isRecord(entry)) continue;
      const models = Array.isArray(entry.models) ? entry.models.length : 0;
      result.push({
        id,
        name: typeof entry.name === "string" ? entry.name : id,
        api: typeof entry.api === "string" ? entry.api : undefined,
        baseUrl: typeof entry.baseUrl === "string" ? entry.baseUrl : undefined,
        models,
        source: "pi",
        active: Boolean(active && active.provider === id),
      });
    }
    for (const { pluginId, provider } of this.pluginHost.getAgentContributions().providers) {
      result.push({
        id: provider.id,
        name: provider.name ?? provider.id,
        api: provider.api,
        baseUrl: provider.baseUrl,
        models: provider.models?.length ?? 0,
        source: "plugin",
        active: Boolean(active && active.provider === provider.id),
      });
      void pluginId;
    }
    return result.sort((left, right) => left.name.localeCompare(right.name));
  }

  async listMcpServers(): Promise<McpServerDetail[]> {
    const config = await readJsonFile(join(this.profileDir, "mcp.json"));
    const servers = isRecord(config?.mcpServers) ? config.mcpServers : {};
    const liveTools = this.session?.getAllTools() ?? undefined;
    const result: McpServerDetail[] = [];
    for (const [name, entry] of Object.entries(servers)) {
      if (!isRecord(entry)) continue;
      result.push({
        name,
        transport: mcpTransport(entry),
        enabled: entry.enabled !== false,
        description: typeof entry.description === "string" ? entry.description : undefined,
        command: typeof entry.command === "string" ? entry.command : undefined,
        url: typeof entry.url === "string" ? entry.url : undefined,
        args: Array.isArray(entry.args)
          ? entry.args.filter((arg): arg is string => typeof arg === "string")
          : undefined,
        // The edit form repopulates from this; omitting them made saving an
        // edited server silently drop its env, headers and timeout.
        env: stringMap(entry.env),
        headers: stringMap(entry.headers),
        timeout: typeof entry.timeout === "number" ? entry.timeout : undefined,
        tools: liveTools ? mcpToolsFor(name, liveTools) : undefined,
      });
    }
    return result.sort((left, right) => left.name.localeCompare(right.name));
  }

  async saveMcpServer(server: McpServerInput): Promise<McpServerDetail[]> {
    const name = server.name.trim();
    assertMcpServerName(name);
    if (server.transport === "sse") {
      throw new Error(
        "Pi does not support legacy SSE servers. Use a streamable HTTP URL instead.",
      );
    }
    const path = join(this.profileDir, "mcp.json");
    const config = (await readJsonFile(path)) ?? {};
    const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
    const entry: Record<string, unknown> = {
      type: server.transport,
      enabled: server.enabled !== false,
    };
    if (server.transport === "stdio") {
      const line =
        server.commandLine?.trim() ||
        [server.command?.trim(), server.args?.trim()].filter(Boolean).join(" ");
      if (!line) throw new Error("stdio servers need a command.");
      const { command, args } = splitCommandLine(line);
      entry.command = command;
      if (args.length > 0) entry.args = args;
      if (server.env && Object.keys(server.env).length > 0) entry.env = server.env;
    } else {
      if (!/^https?:\/\//.test(server.url ?? "")) {
        throw new Error("HTTP servers need an http(s) URL.");
      }
      entry.url = server.url?.trim();
      if (server.headers && Object.keys(server.headers).length > 0) {
        entry.headers = server.headers;
      }
    }
    if (server.description?.trim()) entry.description = server.description.trim();
    if (server.timeout !== undefined) entry.timeout = server.timeout;
    assertValidMcpEntry(name, entry);
    // A rename has to drop the old key: entries are keyed by name, so writing
    // the new one alone would duplicate the server under both names.
    const nextServers = putMcpServer(servers, name, entry, server.previousName);
    await this.writeMcpConfig(path, { ...config, mcpServers: nextServers });
    return this.listMcpServers();
  }

  async saveMcpServerJson(raw: string): Promise<McpServerDetail[]> {
    const entries = parseMcpJsonInput(raw);
    const path = join(this.profileDir, "mcp.json");
    const config = (await readJsonFile(path)) ?? {};
    const servers = isRecord(config.mcpServers) ? { ...config.mcpServers } : {};
    for (const [name, entry] of Object.entries(entries)) servers[name] = entry;
    await this.writeMcpConfig(path, { ...config, mcpServers: servers });
    return this.listMcpServers();
  }

  async removeMcpServer(name: string): Promise<McpServerDetail[]> {
    const path = join(this.profileDir, "mcp.json");
    const config = (await readJsonFile(path)) ?? {};
    if (!isRecord(config.mcpServers) || !(name in config.mcpServers)) {
      throw new Error(`Unknown MCP server: ${name}`);
    }
    const servers = { ...config.mcpServers };
    delete servers[name];
    await this.writeMcpConfig(path, { ...config, mcpServers: servers });
    return this.listMcpServers();
  }

  async newSession(): Promise<string> {
    this.sessionAllowedRules.clear();
    this.sessionSurfaced = false;
    const manager = SessionManager.create(this.cwd, this.sessionDir);
    await this.createSession(manager);
    return manager.getSessionId();
  }

  async openSession(id: string): Promise<void> {
    const sessions = await this.listSessions();
    const target = sessions.find((session) => session.id === id);
    if (!target) throw new Error(`Unknown session: ${id}`);
    if (this.session?.sessionFile === target.path) return;
    this.sessionAllowedRules.clear();
    this.sessionSurfaced = true;
    const manager = SessionManager.open(target.path, this.sessionDir, this.cwd);
    await this.createSession(manager);
  }

  async renameSession(name: string): Promise<void> {
    await this.waitForSession();
    this.requireSession().setSessionName(name);
    this.callbacks.onSessionsChanged();
    this.emitState();
  }

  async deleteSession(id: string): Promise<void> {
    const sessions = await this.listSessions();
    const target = sessions.find((session) => session.id === id);
    if (!target) throw new Error(`Unknown session: ${id}`);
    const pendingPath = this.manager?.getSessionFile();
    if (
      this.session?.sessionFile === target.path ||
      (!this.session && pendingPath === target.path)
    ) {
      this.pendingManager = undefined;
      this.manager = undefined;
      await this.newSession();
    }
    await rm(target.path, { force: true });
    this.callbacks.onSessionsChanged();
  }

  /** Sessions recorded for a workspace folder, without touching the live session. */
  async listWorkspaceSessions(cwd: string): Promise<SessionSummary[]> {
    const sessions = await listSessionsCached(cwd, this.sessionDir);
    const activePath = this.session?.sessionFile ?? this.manager?.getSessionFile();
    return sessions.map((session) => ({
      id: session.id,
      path: session.path,
      name: session.name,
      firstMessage: displayUserPrompt(session.firstMessage),
      messageCount: session.messageCount,
      created: session.created.toISOString(),
      modified: session.modified.toISOString(),
      active: session.path === activePath,
    }));
  }

  async listSessions(): Promise<SessionSummary[]> {
    const summaries = await this.listWorkspaceSessions(this.cwd);
    const live = this.liveSessionSummary();
    if (live && !summaries.some((summary) => summary.path === live.path)) {
      summaries.unshift(live);
    }
    return summaries;
  }

  /**
   * One-off completion against the active model, without touching the agent
   * transcript. Used for background tasks such as memory extraction.
   */
  async completeText(input: { systemPrompt: string; prompt: string; maxTokens?: number }): Promise<string> {
    await this.waitForSession();
    const session = this.requireSession();
    const model = session.model;
    if (!model) throw new Error("No active model");
    const message = await session.modelRuntime.complete(
      model,
      {
        systemPrompt: input.systemPrompt,
        messages: [{ role: "user", content: input.prompt, timestamp: Date.now() }],
      },
      input.maxTokens ? { maxTokens: input.maxTokens } : undefined,
    );
    return message.content
      .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
  }

  /**
   * A brand-new session is only flushed once its turn ends; the sidebar still
   * wants it as soon as the first prompt is recorded so the thread is not MIA.
   */
  liveSessionSummary(): SessionSummary | undefined {
    const live = this.session;
    const firstPrompt = this.transcript.find(
      (item): item is Extract<ChatItem, { kind: "user" }> =>
        item.kind === "user" && !item.pending,
    );
    if (!live?.sessionFile || !firstPrompt) return undefined;
    return {
      id: live.sessionId,
      path: live.sessionFile,
      name: live.sessionName,
      // Stripped the same way the on-disk listing strips it. A live session showed
      // the raw turn — memory markup and all — until the file was written and the
      // other branch took over, so the same conversation could change its subtitle
      // a second after it ended.
      firstMessage: displayUserPrompt(firstPrompt.text),
      messageCount: this.transcript.length,
      // A live session has no session file header to read yet, so its own first
      // recorded turn is the start. Falling back to "now" would make it look like
      // the conversation was created the moment the sidebar refreshed.
      created: new Date(this.transcript[0]?.timestamp ?? firstPrompt.timestamp ?? Date.now()).toISOString(),
      modified: new Date().toISOString(),
      active: true,
    };
  }

  async listModels(): Promise<ActiveModel[]> {
    const runtime = this.session?.modelRuntime ?? (await this.ensureModelRuntime());
    if (this.modelsCache && Date.now() - this.modelsCache.at < 15000) {
      return this.modelsCache.models;
    }
    // A failure here is "I cannot answer yet", not "there are no models".
    //
    // The old code turned both into `[]` and then cached it for fifteen seconds,
    // so a lookup during startup — before the provider plugins have registered —
    // pinned an empty model list on screen long after the providers were ready.
    // That is what a person sees as "all my providers disappeared": the picker
    // shows `unknown`, nothing is selectable, and ten seconds later it is fine
    // again if you happen to reopen it.
    const available = await runtime.getAvailable().catch((error: unknown) => {
      console.warn("[workbench] could not list models yet", error);
      return null;
    });
    if (!available) return [];
    // Only what a configured provider actually offers. Falling back to Pi's
    // bundled catalog here listed 40 Amazon Bedrock models on a machine with no
    // providers at all — every one of them unselectable, and the first one
    // silently becoming the active model. "No providers" has to look like no
    // models, not like somebody else's models.
    const models = available.filter((model) => !isPlaceholderModel(model));
    const active = this.session?.model ?? this.restoredModel;
    const result: ActiveModel[] = models.map((model) => ({
      provider: model.provider,
      id: model.id,
      name: model.name ?? model.id,
      active: active?.provider === model.provider && active.id === model.id,
      input: model.input,
      reasoning: "reasoning" in model ? model.reasoning : undefined,
      contextWindow: "contextWindow" in model ? model.contextWindow : undefined,
      maxTokens: "maxTokens" in model ? model.maxTokens : undefined,
    }));
    if (
      active &&
      !isPlaceholderModel(active) &&
      !result.some((model) => model.provider === active.provider && model.id === active.id)
    ) {
      result.unshift({
        provider: active.provider,
        id: active.id,
        name: active.name ?? active.id,
        active: true,
        input: active.input,
        reasoning: active.reasoning,
        contextWindow: active.contextWindow,
        maxTokens: active.maxTokens,
      });
    }
    // Only cache a real answer. An empty list is almost always a lookup that ran
    // too early, and caching it is what made the gap outlast its cause.
    if (shouldCacheModels(result)) this.modelsCache = { at: Date.now(), models: result };
    return result;
  }

  /**
   * One-shot completion for a plugin.
   *
   * Deliberately not a turn: no tools, no transcript, no thinking, no
   * streaming, and nothing is written to the session. The plugin gets text
   * back and the call is bounded by a timeout, a token budget and a per-plugin
   * rolling call budget, because it spends the user's provider quota.
   */
  async complete(
    pluginId: string,
    request: PluginCompletionRequest,
  ): Promise<PluginCompletionResult> {
    const normalized = normalizeCompletionRequest(request);
    this.completionBudget.take(pluginId);
    const runtime = this.session?.modelRuntime ?? (await this.ensureModelRuntime());
    const target = normalized.model ?? this.session?.model ?? this.restoredModel;
    if (!target) throw new Error("no model available: configure a provider first");
    const model = runtime.getModel(target.provider, target.id);
    if (!model) throw new Error(`unknown model ${target.provider}/${target.id}`);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), COMPLETION_LIMITS.timeoutMs);
    try {
      const message = await runtime.complete(
        model,
        {
          ...(normalized.system ? { systemPrompt: normalized.system } : {}),
          messages: toPiMessages(normalized.messages, model),
        },
        {
          maxTokens: normalized.maxTokens,
          ...(normalized.temperature === undefined
            ? {}
            : { temperature: normalized.temperature }),
          signal: controller.signal,
        },
      );
      return completionResult(message, { provider: model.provider, id: model.id });
    } finally {
      clearTimeout(timer);
    }
  }

  async setModel(provider: string, id: string): Promise<void> {
    await this.waitForSession();
    const session = this.requireSession();
    const model = session.modelRuntime.getModel(provider, id);
    if (!model) throw new Error(`Unknown model: ${provider}/${id}`);
    await session.setModel(model);
    this.preferredModel = { provider, id };
    // The settings page re-reads the catalog right after switching; a cached
    // snapshot would still flag the previous model as active.
    this.modelsCache = undefined;
    this.callbacks.onModelChanged({
      provider,
      id,
      name: model.name ?? model.id,
      input: model.input,
      reasoning: model.reasoning,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
    });
    this.emitState();
  }

  async syncPluginContributions(): Promise<void> {
    if (!this.session) return;
    if (this.session.isStreaming) {
      this.reloadQueued = true;
      return;
    }
    this.syncProvidersImmediately();
    this.syncPluginMcpServers();
    try {
      if (!this.manager) return;
      await this.createSession(this.manager);
      this.modelsCache = undefined;
      this.emitState();
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.apply({ type: "notice", text: `Plugin reload failed: ${this.error}`, tone: "error" });
      this.emitState();
    }
  }

  /**
   * The processes package speaks an in-process EventBus protocol. Requests are
   * fire-and-reply with a timeout so a disabled or missing extension surfaces
   * as "unavailable" instead of hanging the panel.
   */
  private async processRequest<T>(
    channel: string,
    payload: Record<string, unknown>,
    pick: (...args: any[]) => T,
    timeoutMs = 1500,
  ): Promise<T | undefined> {
    const bus = this.eventBus;
    if (!bus) return undefined;
    return new Promise<T | undefined>((resolveRequest) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolveRequest(undefined);
      }, timeoutMs);
      const reply = (...args: any[]) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolveRequest(pick(...args));
      };
      try {
        bus.emit(channel, { ...payload, reply });
      } catch {
        settled = true;
        clearTimeout(timer);
        resolveRequest(undefined);
      }
    });
  }

  async listProcesses(): Promise<ProcessInfoSummary[]> {
    const result = await this.processRequest<ProcessInfoSummary[]>(
      "processes:request:list",
      {},
      (entries) => entries,
    );
    return result ?? [];
  }

  async processOutput(id: string, tailLines = 400): Promise<ProcessOutputLine[]> {
    const result = await this.processRequest<ProcessOutputLine[]>(
      "processes:request:combined_output",
      { id, tailLines },
      (lines) => lines ?? [],
    );
    return result ?? [];
  }

  async startProcess(name: string, command: string, cwd?: string): Promise<ProcessCommandResult> {
    const result = await this.processRequest<ProcessCommandResult>(
      "processes:command:start",
      { name, command, cwd },
      (value) =>
        value?.ok
          ? { ok: true, id: value.process?.id }
          : { ok: false, error: value?.error ?? "Processes extension is not available" },
    );
    return result ?? { ok: false, error: "Processes extension is not available" };
  }

  async killProcess(id: string): Promise<ProcessCommandResult> {
    const result = await this.processRequest<ProcessCommandResult>(
      "processes:command:kill",
      { id },
      (value) => (value?.ok ? { ok: true } : { ok: false, error: value?.reason ?? "Kill failed" }),
      8000,
    );
    return result ?? { ok: false, error: "Processes extension is not available" };
  }

  async clearProcesses(): Promise<number> {
    const result = await this.processRequest<number>(
      "processes:command:clear",
      {},
      (count) => count ?? 0,
    );
    return result ?? 0;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.disposeSession();
    if (this.runtimeLease) {
      releaseModelRuntime(this.runtimeLease);
      this.runtimeLease = undefined;
    }
  }

  /** Tears down the Pi session but keeps the shared profile runtime alive. */
  private async disposeSession(): Promise<void> {
    this.cancelPendingDialogs();
    for (const off of this.subagentOff) off();
    this.subagentOff = [];
    if (this.subagentTimer) {
      clearTimeout(this.subagentTimer);
      this.subagentTimer = undefined;
    }
    this.questionnaire = undefined;
    this.dialogQuestions.clear();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.session?.dispose();
    this.session = undefined;
    this.breakdownCache = undefined;
    this.bridgePi = undefined;
    this.pluginMcp.clear();
    this.eventBus = undefined;
  }

  private async ensureModelRuntime(): Promise<ModelRuntime> {
    if (!this.runtimeLease) this.runtimeLease = await acquireModelRuntime(this.profileDir);
    return this.runtimeLease.runtime;
  }

  /**
   * A lazy restore still needs the slash-command surface (skills, prompts and
   * themes) before the first prompt. Package and extension discovery is the
   * expensive part, so this preview loader deliberately skips both.
   */
  private async createPreviewLoader(): Promise<DefaultResourceLoader> {
    const settingsManager = SettingsManager.inMemory({}, { projectTrusted: true });
    const pluginSkills = this.pluginHost.getAgentContributions().skillPaths;
    const bundledRoots = this.bundledSkillRoots();
    const loader = new DefaultResourceLoader({
      cwd: this.cwd,
      agentDir: this.profileDir,
      settingsManager,
      noExtensions: true,
      additionalSkillPaths: [...new Set([...this.native.skillPaths, ...pluginSkills])],
      additionalPromptTemplatePaths: this.native.promptPaths,
      additionalThemePaths: this.native.themePaths,
      skillsOverride: (base) => {
        this.allSkills = base.skills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          baseDir: skill.baseDir,
          source: skill.sourceInfo?.source ?? "local",
          origin: skillOriginOf(skill.baseDir, {
            cwd: this.cwd,
            profileDir: this.profileDir,
            pluginRoots: [...pluginSkills, ...this.harnessRoots],
          }),
          bundled: this.isBundledSkill(skill.baseDir, bundledRoots),
          enabled: !this.disabledSkillDirs.has(resolve(skill.baseDir)),
        }));
        return {
          ...base,
          skills: base.skills.filter(
            (skill) => !this.disabledSkillDirs.has(resolve(skill.baseDir)),
          ),
        };
      },
    });
    await loader.reload();
    return loader;
  }

  private async createSettingsManager(): Promise<SettingsManager> {
    const packages = await enabledHarnessSources(this.profileDir);
    this.harnessRoots = packages;
    return SettingsManager.inMemory(
      { ...this.native.settings, packages },
      { projectTrusted: true },
    );
  }

  /** Answers an inline select/confirm/input requested by a loaded extension. */
  respondToUiRequest(id: string, value: string | boolean | undefined): boolean {
    const resolve = this.pendingDialogs.get(id);
    if (!resolve) return false;
    this.pendingDialogs.delete(id);
    const pending = this.dialogQuestions.get(id);
    this.dialogQuestions.delete(id);
    if (pending && this.questionnaire) {
      if (value === undefined) {
        // Escaped in the composer cancels the whole questionnaire.
        this.questionnaire = undefined;
      } else {
        this.questionnaire.answers.push({
          question: pending.question.question,
          answer: describeAnswer(pending.question, value),
        });
        this.questionnaire.index += 1;
      }
    }
    resolve(value);
    this.callbacks.onExtensionDialogResolved?.(id);
    return true;
  }

  private openDialog(request: WorkbenchDialogRequest): Promise<string | boolean | undefined> {
    const id = `ext-ui-${Date.now()}-${++this.dialogSeq}`;
    const withQuestionnaire = this.attachQuestionnaire(request);
    const attached =
      withQuestionnaire.kind === "select" || withQuestionnaire.kind === "input"
        ? withQuestionnaire.questionnaire
        : undefined;
    const question = attached
      ? this.questionnaire?.questions[this.questionnaire.index]
      : undefined;
    if (question) {
      this.dialogQuestions.set(id, {
        question,
        multiSelect: question.multiSelect,
      });
    }
    // AbortSignal is not structured-cloneable, so it must never reach the
    // renderer through webContents.send. Keep it on the main-process side and
    // forward only the plain dialog fields.
    const { signal, ...payload } = withQuestionnaire;
    // A dialog nobody answers used to block the turn forever: the promise only
    // settled on an answer, an abort, or a session switch. In an end-to-end run
    // that is a hang with no output at all.
    const fallback = dialogTimeoutAnswer(withQuestionnaire);
    return new Promise((resolve) => {
      // Guarded by a flag rather than the map: `respondToUiRequest` removes the
      // entry before calling the resolver, so a delete-based check here would
      // silently drop every real answer.
      let settled = false;
      const finish = (value: string | boolean | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.pendingDialogs.delete(id);
        this.dialogQuestions.delete(id);
        resolve(value);
        this.callbacks.onExtensionDialogResolved?.(id);
      };
      const timer = setTimeout(() => {
        if (!this.pendingDialogs.has(id)) return;
        this.callbacks.onDialogTimedOut?.(id, fallback);
        finish(fallback);
      }, DIALOG_TIMEOUT_MS);
      // Older callers still hold a resolver; route it through `finish` so the
      // timer is always cleared.
      this.pendingDialogs.set(id, (value) => finish(value));
      this.callbacks.onExtensionDialog?.({ ...payload, id });
      signal?.addEventListener(
        "abort",
        () => {
          finish(undefined);
        },
        { once: true },
      );
    });
  }

  /**
   * Attaches the full questionnaire to the walker's current select/input so
   * the renderer can show every question in one card. Ordinary dialogs pass
   * through untouched.
   */
  private attachQuestionnaire(request: WorkbenchDialogRequest): WorkbenchDialogRequest {
    if (request.kind !== "select" && request.kind !== "input") return request;
    const running = findRunningQuestionnaire(this.transcript);
    if (!running) return request;
    const state = questionnaireForDialog(this.questionnaire, running, request.title);
    if (!state) return request;
    this.questionnaire = state;
    return {
      ...request,
      questionnaire: {
        toolCallId: state.toolCallId,
        questions: state.questions,
        index: state.index,
        answers: state.answers,
      },
    };
  }

  private createUiContext() {
    return createWorkbenchUiContext({
      dialog: (request) => this.openDialog(request),
      notify: (message, type) =>
        this.apply({
          type: "notice",
          text: message,
          tone: type === "error" ? "error" : type === "warning" ? "warning" : "info",
        }),
      status: () => {},
    });
  }

  cancelPendingDialogs(): void {
    this.questionnaire = undefined;
    this.dialogQuestions.clear();
    for (const [id, resolve] of this.pendingDialogs) {
      resolve(undefined);
      this.callbacks.onExtensionDialogResolved?.(id);
    }
    this.pendingDialogs.clear();
  }

  private async createSession(manager: SessionManager): Promise<void> {
    if (this.disposed) return;
    this.queue.clear();
    await this.disposeSession();
    /*
     * 清空上一轮的工具门控声明。
     *
     * 它按当前插件状态重建（下面的 extension factory 会重新赋值）。留着旧的
     * 会让一次「插件变了 + 会话重建」之后应用到已经不存在的工具名。
     */
    this.gatedTools = [];
    this.status = "booting";
    this.pendingEdits.clear();
    this.baselines.clear();
    this.toolStartedAt.clear();
    this.subagents = [];
    this.subagentSignature = "";
    this.emitState();

    const modelRuntime = await this.ensureModelRuntime();
    const settingsManager = await this.createSettingsManager();
    const pluginSkills = this.pluginHost.getAgentContributions().skillPaths;
    const bundledRoots = this.bundledSkillRoots();
    const loader = new DefaultResourceLoader({
      cwd: this.cwd,
      agentDir: this.profileDir,
      settingsManager,
      additionalExtensionPaths: this.native.extensionPaths,
      additionalSkillPaths: [...new Set([...this.native.skillPaths, ...pluginSkills])],
      additionalPromptTemplatePaths: this.native.promptPaths,
      additionalThemePaths: this.native.themePaths,
      skillsOverride: (base) => {
        this.allSkills = base.skills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          baseDir: skill.baseDir,
          source: skill.sourceInfo?.source ?? "local",
          origin: skillOriginOf(skill.baseDir, {
            cwd: this.cwd,
            profileDir: this.profileDir,
            pluginRoots: [...pluginSkills, ...this.harnessRoots],
          }),
          bundled: this.isBundledSkill(skill.baseDir, bundledRoots),
          enabled: !this.disabledSkillDirs.has(resolve(skill.baseDir)),
        }));
        return {
          ...base,
          skills: base.skills.filter(
            (skill) => !this.disabledSkillDirs.has(resolve(skill.baseDir)),
          ),
        };
      },
      extensionFactories: [
        this.createBridgeFactory(),
        createCodemodeExtension(),
        createToolSearchExtension(),
        createMcpExtension(),
      ],
    });
    await loader.reload();

    const { session } = await createAgentSession({
      cwd: this.cwd,
      agentDir: this.profileDir,
      modelRuntime,
      resourceLoader: loader,
      sessionManager: manager,
      settingsManager,
      // `createCodemodeExtension()` registers the tool inactive; the workbench
      // ships scripting on by default so models can batch tool calls in one
      // QuickJS sandbox run. A bare `+name` entry extends the default loadout
      // instead of replacing it.
      tools: ["+codemode"],
    });
    if (this.disposed) {
      session.dispose();
      return;
    }
    this.loader = loader;
    this.session = session;
    this.manager = manager;
    this.breakdownCache = undefined;
    this.mapper = createPiEventMapper(this.cwd, (toolName) =>
      this.pluginHost.list().some(
        (plugin) =>
          plugin.status === "active" &&
          plugin.enabled &&
          plugin.contributions.chatBlocks.some(
            (block) => block.streamArgs && block.tools?.includes(toolName),
          ),
      ),
    );
    await session.bindExtensions({ mode: "rpc", uiContext: this.createUiContext() });

    /*
     * 现在才应用「哪些工作台工具可见」。
     *
     * 必须在 bindExtensions **之后** —— 之后 provider 才真正注册进 runtime。
     * 在 extension factory 里提前调 `setActiveTools` 会让 provider 注册失效：
     * 模型列表变空、`setModel` 报 Unknown model。实测过。
     */
    this.applyToolkits?.(this.sessionToolkits);

    await this.loadCheckpoints(session.sessionId);
    this.transcript = this.decorateTranscript(
      transcriptFromBranch(manager.getBranch(), this.cwd, {
        sessionPath: manager.getSessionFile(),
        lazyImages: true,
      }),
    );
    this.rebuildChanges();
    this.callbacks.onChanges?.(this.listChanges());
    this.unsubscribe = session.subscribe((event) => {
      const mapped = this.mapper?.map(event) ?? [];
      for (const uiEvent of mapped) {
        if (uiEvent.type === "status") {
          this.status = uiEvent.status;
        }
        this.apply(uiEvent);
      }
      // Compaction entries do not record why they ran. Persist the reason next
      // to the boundary so a reopened session can still label it.
      if (event.type === "compaction_end" && !event.aborted && !event.errorMessage) {
        session.sessionManager.appendCustomEntry("workbench-compaction", {
          reason: event.reason,
          tokensBefore: event.result?.tokensBefore,
        });
      }
      if (event.type === "agent_end") {
        // Nothing else closes a tool card whose result never arrived: a turn that
        // is aborted mid-tool leaves `status: "running"` on that row forever, and
        // the spinner keeps turning through every later turn.
        // `agent_end` carries no abort flag; the last message's stopReason is the
        // signal the mapper already uses (see the "aborted" case above).
        const last = event.messages.at(-1) as { stopReason?: string } | undefined;
        this.settleTools(last?.stopReason === "aborted");
        this.emitState();
        void this.nameSessionIfNeeded();
        if (this.reloadQueued) {
          this.reloadQueued = false;
          void this.syncPluginContributions();
        }
      }
      if (event.type === "auto_retry_start") {
        this.status = "running";
        this.emitState();
      }
    });

    try {
      await this.selectModel();
    } catch (error) {
      this.apply({
        type: "notice",
        text: `Model unavailable: ${error instanceof Error ? error.message : String(error)}. Configure a provider to start.`,
        tone: "warning",
      });
    }
    if (this.restoredThinking) {
      try {
        session.setThinkingLevel(
          this.restoredThinking as Parameters<AgentSession["setThinkingLevel"]>[0],
        );
      } catch {
        // The restored model may not support that level; keep its default.
      }
      this.restoredThinking = undefined;
    }
    this.pendingManager = undefined;
    this.modelsCache = undefined;
    this.status = "idle";
    this.error = undefined;
    this.callbacks.onSessionsChanged();
    this.emitState();
  }

  private createBridgeFactory(): ExtensionFactory {
    return (pi) => {
      this.bridgePi = pi;
      this.eventBus = pi.events;
      this.syncPluginMcpServers();
      this.watchSubagents(pi.events);
      // Reply language lives in the system prompt, not the user message, so a
      // switch never rewrites the transcript and the cached prefix stays put.
      pi.on("before_agent_start", (event) => {
        // Runtime facts are computed once: the environment cannot change while
        // the process runs, and `which` on every turn would be wasted work.
        this.runtimeSection ??= runtimePrompt(probeRuntimeFacts());
        // Debug hook: WANDERPILOT_DUMP_PROMPT=<file> writes the built prompt so
        // a smoke test can assert on it without exposing it through IPC.
        const dump = process.env.WANDERPILOT_DUMP_PROMPT;
        if (dump && !this.promptDumped) {
          this.promptDumped = true;
          try {
            writeFileSync(dump, `${event.systemPrompt}\n\n${this.runtimeSection}`);
          } catch {
            // A failed debug write must never break a turn.
          }
        }
        let prompt = `${event.systemPrompt}\n\n${this.runtimeSection}`;
        if (this.replyLanguage) prompt = withReplyLanguage(prompt, this.replyLanguage);
        return { systemPrompt: prompt };
      });
      pi.on("context", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "context")) return;
        const appended = await collectContextInjections(hooks, {
          messages: summarizeContextMessages(event.messages),
          model: this.hookModelRef(),
        });
        if (appended.length === 0) return;
        return {
          messages: [
            ...event.messages,
            ...appended.map((item) => ({
              role: "user" as const,
              content: item.text,
              timestamp: Date.now(),
            })),
          ],
        };
      });
      pi.on("before_provider_request", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "beforeProviderRequest")) return;
        return await rewriteProviderPayload(hooks, {
          payload: event.payload,
          model: this.hookModelRef(),
        });
      });
      pi.on("before_provider_headers", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "beforeProviderHeaders")) return;
        const merged = await collectProviderHeaders(hooks, event.headers);
        for (const key of Object.keys(event.headers)) delete event.headers[key];
        Object.assign(event.headers, merged);
      });
      pi.on("after_provider_response", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "afterProviderResponse")) return;
        await runHookObservers(hooks, "afterProviderResponse", {
          status: event.status,
          headers: event.headers,
        });
      });
      pi.on("session_before_compact", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "sessionBeforeCompact")) return;
        return await runBeforeCompactHooks(hooks, {
          reason: event.reason,
          willRetry: event.willRetry,
          tokensBefore: event.preparation.tokensBefore,
          customInstructions: event.customInstructions,
        });
      });
      pi.on("session_compact", async (event) => {
        const hooks = this.pluginHost.getAgentContributions().hooks;
        if (!hasHook(hooks, "sessionCompact")) return;
        await runHookObservers(hooks, "sessionCompact", {
          reason: event.reason,
          willRetry: event.willRetry,
          tokensBefore: event.compactionEntry.tokensBefore,
        });
      });
      pi.on("tool_call", async (event) => {
        this.toolStartedAt.set(event.toolCallId, Date.now());
        const middleware = this.pluginHost.getAgentContributions().toolMiddleware;
        if (middleware.length === 0) return;
        const decision = await runToolMiddlewareBefore(middleware, {
          id: event.toolCallId,
          name: event.toolName,
          args: { ...(event.input as Record<string, unknown>) },
          cwd: this.cwd,
        });
        if (!decision) return;
        if (decision.block) {
          this.toolStartedAt.delete(event.toolCallId);
          return {
            block: true,
            reason: decision.reason,
            terminate: decision.terminate,
          };
        }
        if (decision.args) {
          // Pi exposes argument rewriting as an in-place mutation; later
          // handlers (including the dangerous-command guard) see the result.
          const target = event.input as Record<string, unknown>;
          for (const key of Object.keys(target)) delete target[key];
          Object.assign(target, decision.args);
        }
      });
      pi.on("tool_call", async (event, ctx) => {
        if (!isToolCallEventType("bash", event)) return;
        if (ctx.signal?.aborted) return { block: true, reason: "Cancelled" };
        const command = String(event.input?.command ?? "");
        const match = approvalFor(command, this.sessionAllowedRules);
        if (!match) return;

        const request: ApprovalRequest = {
          id: event.toolCallId,
          toolName: "bash",
          command,
          rule: match.rule,
          title: match.title,
          reason: match.reason,
          timestamp: Date.now(),
        };
        this.apply({ type: "approval-request", request });
        let decision: ApprovalDecision = "deny";
        try {
          decision = this.callbacks.onApprovalRequest
            ? await this.callbacks.onApprovalRequest(request, ctx.signal)
            : "deny";
        } catch (error) {
          console.error("[workbench] approval request failed", error);
        }
        this.apply({
          type: "approval-resolved",
          requestId: request.id,
          decision,
          timestamp: Date.now(),
        });
        const resolution = resolveApproval(decision, match);
        if (resolution.remember) this.sessionAllowedRules.add(match.rule);
        return resolution.block;
      });
      pi.on("tool_call", (event) => {
        const target = editTarget(event.toolName, event.input);
        if (!target) return;
        const absolute = resolve(this.cwd, target);
        const relativePath = relative(this.cwd, absolute);
        if (relativePath.startsWith("..") || isAbsolute(relativePath)) return;
        let before: string | undefined;
        try {
          if (existsSync(absolute)) {
            const info = statSync(absolute);
            if (!info.isFile() || info.size > MAX_SNAPSHOT_BYTES) return;
            before = readFileSync(absolute, "utf8");
          }
        } catch {
          return;
        }
        this.pendingEdits.set(event.toolCallId, { path: absolute, relativePath, before });
      });
      pi.on("tool_result", async (event) => {
        const started = this.toolStartedAt.get(event.toolCallId);
        this.toolStartedAt.delete(event.toolCallId);
        const middleware = this.pluginHost.getAgentContributions().toolMiddleware;
        if (middleware.length === 0) return;
        const text = event.content
          .filter((block) => block.type === "text")
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("\n");
        const patch = await runToolMiddlewareAfter(middleware, {
          id: event.toolCallId,
          name: event.toolName,
          args: { ...event.input },
          cwd: this.cwd,
          text,
          details: event.details,
          isError: event.isError,
          durationMs: started ? Date.now() - started : 0,
        });
        if (!patch) return;
        const result: {
          content?: typeof event.content;
          details?: unknown;
          isError?: boolean;
        } = {};
        if (patch.text !== undefined) result.content = [{ type: "text", text: patch.text }];
        if (patch.details !== undefined) result.details = patch.details;
        if (patch.isError !== undefined) result.isError = patch.isError;
        return result;
      });
      pi.on("tool_result", (event) => {
        const pending = this.pendingEdits.get(event.toolCallId);
        if (!pending) return;
        this.pendingEdits.delete(event.toolCallId);
        if (event.isError) return;

        let after: string | undefined;
        try {
          if (existsSync(pending.path)) {
            const info = statSync(pending.path);
            if (info.isFile() && info.size <= MAX_SNAPSHOT_BYTES) {
              after = readFileSync(pending.path, "utf8");
            }
          }
        } catch {
          return;
        }

        const draft = this.currentTurnId
          ? this.turnDrafts.get(this.currentTurnId)
          : undefined;
        if (draft) {
          recordTurnFile(
            draft,
            pending.path,
            pending.relativePath,
            pending.before,
            after,
          );
        }

        const baseline = this.baselines.get(pending.path);
        if (!baseline) {
          this.baselines.set(pending.path, {
            relativePath: pending.relativePath,
            before: pending.before,
          });
        }
        const sessionBefore = baseline ? baseline.before : pending.before;
        const diff = createFileDiff(pending.relativePath, sessionBefore, after);
        if (diff) {
          this.changes.set(pending.path, {
            path: pending.path,
            relativePath: pending.relativePath,
            status: diff.status,
            additions: diff.additions,
            deletions: diff.deletions,
            updatedAt: Date.now(),
            diff,
          });
        } else {
          // The turn restored the file to its session baseline.
          this.changes.delete(pending.path);
        }
        this.callbacks.onChanges?.(this.listChanges());

        const details =
          typeof event.details === "object" && event.details !== null && !Array.isArray(event.details)
            ? (event.details as Record<string, unknown>)
            : {};
        return diff ? { details: { ...details, workbenchDiff: diff } } : undefined;
      });
      pi.on("resources_discover", () => ({
        skillPaths: this.pluginHost.getAgentContributions().skillPaths,
      }));
      const contributions = this.pluginHost.getAgentContributions();
      const cwd = resolve(this.cwd);

      /*
       * 哪些工具要「按会话挂载」。
       *
       * 带 `toolkit` 的插件工具默认**不激活** —— 模型看不到它们，直到这个
       * 会话明确接入了那个工作台（`setActiveTools` 在下面统一设一次）。
       *
       * 不这样做的话，装了 GIS 插件就等于每个会话都带着 8 个 GIS 工具的描述
       * 和参数 schema：用户开新会话说「帮我改个 CSS」，模型先要读完一堆
       * `gis_sql` / `gis_layer` 的说明才能开始。装的东西越多，这个税越重。
       *
       * `defaultActive: false` 只对**带 toolkit 的**生效；文件读写、插件管理
       * 这类谁都用得上的工具照旧默认激活。
       */
      const gated: Array<{ name: string; toolkit: string }> = [];
      for (const { pluginId, tool } of contributions.tools) {
        if (tool.toolkit) gated.push({ name: tool.name, toolkit: tool.toolkit });
        pi.registerTool({
          name: tool.name,
          label: tool.label,
          description: tool.description,
          parameters: Type.Unsafe(tool.parameters),
          ...(tool.toolkit ? { defaultActive: false } : {}),
          execute: async (_toolCallId, params, signal, onUpdate) => {
            const result = await tool.execute(params as Record<string, unknown>, {
              cwd,
              signal,
              pluginId,
              onUpdate: (text) => {
                onUpdate?.({ content: [{ type: "text", text }], details: {} });
              },
            });
            // A plugin tool's return value goes straight into the transcript, and
            // pi's token estimator reads `block.text.length` on every request
            // afterwards (estimate.js). A block without `text` therefore does not
            // fail once — it fails every subsequent turn, and the session can only
            // be recovered by editing its jsonl. The documented shape was
            // `{ content }` while this read `{ text }`, so any plugin written
            // against the docs produced exactly that.
            //
            // Accept both, and never emit a block without a string.
            const text = coerceToolText(result);
            if (!text) console.warn(`[workbench] plugin tool ${tool.name} returned no text`);
            return {
              content: [{ type: "text", text }],
              details: result?.details ?? {},
            };
          },
        });
      }
      for (const { provider } of contributions.providers) {
        this.registerProvider(pi, provider);
      }
      // Plugin management, so the agent can close its own development loop:
      // write, install, reload, read the error, fix. Without these the loop
      // needs a human to click "Add plugin" and to paste errors back.
      for (const tool of createPluginTools(this.pluginHost)) {
        pi.registerTool({
          name: tool.name,
          label: tool.label,
          description: tool.description,
          parameters: Type.Unsafe(tool.parameters),
          execute: async (_toolCallId, params) => {
            const result = await tool.execute((params ?? {}) as Record<string, unknown>);
            return {
              content: [{ type: "text" as const, text: result.text }],
              details: result.isError ? { isError: true } : {},
            };
          },
        });
      }

      /*
       * 记下哪些工具要按会话挂载，**不在这里应用**。
       *
       * 这个 extension factory 跑在 `bindExtensions` 之前。那时候调用
       * `setActiveToolsByName` 会让 provider 注册一起失效：模型列表变空、
       * `setModel` 报 `Unknown model`。
       *
       * 实测对比过 —— 同一份 provider 配置，禁用那次调用 `models=1`，
       * 启用就 `models=0`。所以应用必须挪到 bind 之后（`createSession` 里）。
       */
      this.gatedTools = gated;
    };
  }

  /**
   * 这个会话接入了哪些工作台。
   *
   * 由宿主在建/开 session 时写进来（`setSessionToolkits`）。空数组 = 不接任何
   * 工作台，模型只看得到通用工具。
   */
  private sessionToolkits?: string[];
  /**
   * 需要按会话挂载的工具（`{ name, toolkit }`）。
   *
   * 在 extension factory 里只记录、不应用 —— 见那里的说明。
   */
  private gatedTools: Array<{ name: string; toolkit: string }> = [];

  /** 按 `sessionToolkits` 重新算「哪些工具可见」并应用到 live session。 */
  private applyToolkits(toolkits: string[] | undefined = this.sessionToolkits): void {
    const live = this.session;
    if (!live || this.gatedTools.length === 0) return;
    const enabled = new Set(toolkits ?? []);
    const blocked = new Set(
      this.gatedTools.filter((entry) => !enabled.has(entry.toolkit)).map((entry) => entry.name),
    );
    const next = live.getActiveToolNames().filter((name) => !blocked.has(name));
    for (const entry of this.gatedTools) {
      if (enabled.has(entry.toolkit) && !next.includes(entry.name)) next.push(entry.name);
    }
    try {
      live.setActiveToolsByName(next);
    } catch (error) {
      // 应用失败不该把开关卡住 —— 值已经记在 `sessionToolkits` 里，
      // 下一次会话重建会重新应用。
      console.warn("[workbench] applying toolkits failed", error);
    }
  }

  /**
   * 设置当前会话接入了哪些工作台，并**立即生效**。
   *
   * 不需要重建 session —— pi 的 `setActiveToolsByName` 改的是「声明给模型的
   * 工具集」，不动已注册的工具。所以中途从「不接」切到「接」只需要一次调用，
   * 用户下一句话就能用上新工具，对话历史一点不丢。
   */
  setSessionToolkits(toolkits: string[]): void {
    this.sessionToolkits = toolkits;
    this.applyToolkits(toolkits);
    this.emitState();
  }

  getSessionToolkits(): string[] {
    return this.sessionToolkits ?? [];
  }

  private registerProvider(
    pi: ExtensionAPI,
    provider: ReturnType<PluginHost["getAgentContributions"]>["providers"][number]["provider"],
  ): void {
    this.applyProvider(pi, provider);
    this.runtimeLease?.providers.add(provider.id);
  }

  private hookModelRef(): { provider: string; id: string } | undefined {
    const model = this.session?.model;
    return model ? { provider: model.provider, id: model.id } : undefined;
  }

  /**
   * Mirrors the bundled pi-subagents fleet from its public event channels.
   * Emissions are throttled: a long run reports usage per assistant message,
   * and the strip only needs a steady snapshot.
   */
  private watchSubagents(events: ExtensionAPI["events"]): void {
    for (const off of this.subagentOff) off();
    this.subagentOff = [];
    this.subagentSignature = subagentSignature(this.subagents);
    const channels = [
      "subagents:created",
      "subagents:started",
      "subagents:usage",
      "subagents:completed",
      "subagents:failed",
    ];
    for (const channel of channels) {
      this.subagentOff.push(
        events.on(channel, (payload) => {
          this.subagents = reduceSubagentEvent(this.subagents, channel, payload);
          const next = subagentSignature(this.subagents);
          if (next === this.subagentSignature) return;
          this.subagentSignature = next;
          this.scheduleSubagentEmit();
        }),
      );
    }
  }

  private scheduleSubagentEmit(): void {
    if (this.subagentTimer) return;
    this.subagentTimer = setTimeout(() => {
      this.subagentTimer = undefined;
      this.emitState();
    }, 250);
    this.subagentTimer.unref?.();
  }

  /** Registers plugin providers without touching the parent's bookkeeping. */
  private applyProvider(
    pi: ExtensionAPI,
    provider: ReturnType<PluginHost["getAgentContributions"]>["providers"][number]["provider"],
  ): void {
    const runtime = this.runtimeLease?.runtime;
    pi.registerProvider(provider.id, {
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey ?? "$OPENAI_API_KEY",
      api: (provider.api ?? "openai-completions") as never,
      models: provider.models.map((model) => {
        // A contribution only overrides what it actually declares: a model the
        // runtime already knows (same provider + id) keeps its own window,
        // output cap and capabilities instead of inheriting our 128k default.
        const known = runtime?.getModel(provider.id, model.id);
        return {
          id: model.id,
          name: model.name,
          reasoning: model.reasoning ?? known?.reasoning ?? false,
          input: model.input ?? known?.input ?? ["text"],
          cost: model.cost ?? known?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: model.contextWindow ?? known?.contextWindow ?? 128000,
          maxTokens: model.maxTokens ?? known?.maxTokens ?? 8192,
        };
      }),
    });
  }

  private createProviderOnlyFactory(): ExtensionFactory {
    return (pi) => {
      for (const { provider } of this.pluginHost.getAgentContributions().providers) {
        this.applyProvider(pi, provider);
      }
    };
  }

  /**
   * Registers the manifest-declared MCP servers of every enabled plugin.
   *
   * Pi connects a server on register and closes it on unregister, so this is a
   * diff: unchanged servers keep their connection, changed ones reconnect, and
   * servers of a disabled plugin disappear. Nothing here touches the user's
   * `mcp.json` — Pi already gives that file precedence over registered servers
   * of the same name, so a user-configured server always wins.
   */
  private syncPluginMcpServers(): void {
    if (!this.bridgePi) return;
    const desired = this.pluginHost
      .getAgentContributions()
      .mcpServers.map(pluginMcpConfig);
    const plan = planMcpSync(this.pluginMcp, desired);
    for (const name of plan.unregister) {
      try {
        this.bridgePi.unregisterMcpServer(name);
        this.pluginMcp.delete(name);
      } catch {
        // A server that never connected is already gone from Pi's view.
      }
    }
    for (const entry of plan.register) {
      try {
        this.bridgePi.registerMcpServer(
          entry.name,
          entry.config as unknown as Parameters<ExtensionAPI["registerMcpServer"]>[1],
        );
        this.pluginMcp.set(entry.name, mcpSignature(entry));
      } catch {
        // A malformed entry must not take the whole engine down; the plugin's
        // manifest validation already rejected the shapes we can catch early.
      }
    }
  }

  /**
   * Brings the engine's provider table in line with what the plugins declare.
   *
   * Re-registers *every* declared provider, not just the new ones. `registered`
   * is a set of ids, and a provider keeps its id when its models change — so
   * "already registered" said nothing about whether the registration was still
   * current. Editing a gateway's model list, or fixing a context window, wrote to
   * the plugin store and then left the engine serving the old definitions: the
   * settings page showed the new numbers while the composer offered the old
   * models, and neither side had a reason to refresh.
   *
   * Unregistering first is what makes the replacement real. Pi merges into the
   * provider it already knows; without the removal, models that were deleted
   * would stay registered and keep appearing in the picker.
   */
  private syncProvidersImmediately(): void {
    if (!this.bridgePi || !this.runtimeLease) return;
    const registered = this.runtimeLease.providers;
    const desired = new Map(
      this.pluginHost
        .getAgentContributions()
        .providers.map(({ provider }) => [provider.id, provider] as const),
    );
    for (const id of Array.from(registered)) {
      this.bridgePi.unregisterProvider(id);
      registered.delete(id);
    }
    for (const provider of desired.values()) {
      this.registerProvider(this.bridgePi, provider);
    }
  }

  /**
   * 给会话挑一个模型，挑不到就稍后重试。
   *
   * ## 为什么需要重试
   *
   * `getAvailable()` 在 provider 注册完成之前返回空数组 —— 它分不清
   * 「provider 还没注册」和「provider 真的一个模型都没有」。而这个方法在
   * `createSession` 里被调用，那时插件 provider 才刚 bind。
   *
   * 原来只试一次：拿不到就 `return`，会话停在 Pi 的 `unknown/unknown`
   * 占位符上。表现就是**模型选择器显示 unknown、什么都选不了**，而
   * provider 一秒后就好了 —— 但没人再去看一眼。
   *
   * 「上游更新了模型列表」触发的正是这条链：`providers.save` →
   * `syncPluginContributions` → 重建 session → 这次查询跑在注册之前。
   * 用户看到的是「我改了个配置，模型就全没了」。
   *
   * 所以：有偏好却解析不到时，等一会儿再试，最多 `MODEL_RETRY_DELAYS`。
   * 每一次都重新查 `getAvailable()` —— provider 是异步注册的，缓存住
   * 空结果才是真正的问题。
   */
  private async selectModel(): Promise<void> {
    for (const [attempt, delay] of MODEL_RETRY_DELAYS.entries()) {
      const settled = await this.trySelectModel();
      if (settled) return;
      // 最后一次尝试失败后不再等 —— 没有下一次了。
      if (attempt === MODEL_RETRY_DELAYS.length - 1) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      // 等待期间换了会话、或者引擎被销毁了：这次重试属于上一个会话。
      if (!this.session) return;
    }
  }

  /**
   * 挑一次模型。返回 `true` 表示定下来了（不管挑中哪个），`false` 表示
   * 现在什么都挑不到、值得再试一次。
   */
  private async trySelectModel(): Promise<boolean> {
    if (!this.session) return true;
    const available = await this.session.modelRuntime.getAvailable().catch(() => []);
    // 空列表一定是「还没准备好」：没有任何 provider 的引擎不是可用的引擎。
    if (available.length === 0) return false;

    const current = this.session.model;
    /*
     * `current` **不进偏好列表**。
     *
     * 它看起来像个合理的「第三顺位」，其实是个陷阱：新建 session 时 Pi 会
     * 自己挑一个模型填进 `current`（打包的目录里第一个，通常是另一个
     * provider），而 `selectModel` 正是来纠正这个选择的。把被纠正的对象
     * 当成依据，就变成「Pi 挑了谁，就继续用谁」——纠正永远不会发生。
     *
     * 实测到的完整链路：上游把 `deepseek-v4.1-flash-1017` 改名之后，
     * `defaultModel` 指向的 id 解析不到，`current` 已经是
     * `alibaba-token-plan/qwen3.7-max`，于是「同 provider 兜底」兜到了
     * alibaba —— 用户从没选过它，提示词已经往那儿发了。
     */
    const target = pickStartupModel(available, [this.preferredModel, this.defaultModel]);

    /*
     * 挑不到，要先分清是哪一种「挑不到」。
     *
     *   provider 在、模型不在   → 上游改名了。等也没用，`pickStartupModel`
     *                             已经在同一 provider 内兜底过，到这里说明
     *                             那个 provider 一个模型都没有。定下来。
     *   provider 都不在        → 插件 provider 还没注册完。等一会儿它就会
     *                             出现，现在放弃就会停在 Pi 自己挑的那个上。
     *                             **这是必须重试的那一种。**
     */
    if (!target) {
      const preferenceProviders = [this.preferredModel, this.defaultModel]
        .filter((item): item is { provider: string; id: string } => Boolean(item))
        .map((item) => item.provider);
      return preferenceProviders.some((provider) =>
        available.some((model) => model.provider === provider),
      );
    }

    if (current && current.provider === target.provider && current.id === target.id) return true;
    const model = this.session.modelRuntime.getModel(target.provider, target.id);
    if (!model) return false;
    await this.session.setModel(model);
    return true;
  }

  /**
   * Closes tool cards left running by a turn that ended without their result.
   *
   * `event.aborted` decides the wording, not whether this runs: a provider that
   * drops the stream has the same problem and no abort flag.
   */
  private settleTools(aborted: boolean): void {
    const hadRunning = this.transcript.some(
      (item) => item.kind === "tool" && item.status === "running",
    );
    const settled = settleRunningTools(
      this.transcript,
      aborted ? "Stopped before this finished." : "The turn ended before this finished.",
    );
    if (settled === this.transcript) return;

    // Leave a line in the transcript. A toast is easy to miss and disappears; a run
    // that stops on its own — or on a stray keystroke — should be readable later.
    //
    // The text is an i18n key, not prose: this lives in the main process, which has
    // no locale. The renderer translates it like any other label.
    const items: typeof settled = aborted
      ? [
          ...settled,
          {
            kind: "notice",
            id: `turn-aborted-${Date.now()}`,
            text: hadRunning ? "chat.stoppedWithTool" : "chat.stopped",
            tone: "info",
            timestamp: Date.now(),
          },
        ]
      : settled;

    this.transcript = items;
    // A `reset` carries the whole transcript, which is exactly what changed here.
    this.callbacks.onUiEvent({ type: "reset", items });
  }


  private apply(event: PiUiEvent): void {
    this.transcript = applyUiEvent(this.transcript, event);
    if (
      event.type === "tool-end" &&
      this.questionnaire &&
      this.questionnaire.toolCallId === `tool-${event.callId}`
    ) {
      this.questionnaire = undefined;
    }
    this.callbacks.onUiEvent(event);
  }

  private async refreshChangeAfterRestore(path: string, relativePath: string): Promise<void> {
    const baseline = this.baselines.get(path);
    let current: string | undefined;
    try {
      current = await readFile(path, "utf8");
    } catch {
      current = undefined;
    }
    const diff = baseline
      ? createFileDiff(relativePath, baseline.before, current)
      : undefined;
    if (!diff) {
      this.changes.delete(path);
      return;
    }
    this.changes.set(path, {
      path,
      relativePath,
      status: diff.status,
      additions: diff.additions,
      deletions: diff.deletions,
      updatedAt: Date.now(),
      diff,
    });
  }

  private decorateTranscript(items: ChatItem[]): ChatItem[] {
    return attachCheckpoints(items, [...this.turnCheckpoints.values()]);
  }

  private checkpointPath(sessionId: string): string {
    const safe = sessionId.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
    return join(this.checkpointDir, `${safe}.json`);
  }

  private async loadCheckpoints(sessionId?: string): Promise<void> {
    this.turnCheckpoints.clear();
    if (!sessionId) return;
    const data = await readJsonFile(this.checkpointPath(sessionId));
    const entries = Array.isArray(data?.checkpoints) ? data.checkpoints : [];
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      if (
        typeof entry.id !== "string" ||
        typeof entry.text !== "string" ||
        typeof entry.createdAt !== "number" ||
        !Array.isArray(entry.files)
      ) {
        continue;
      }
      const files: TurnFileSnapshot[] = [];
      for (const file of entry.files) {
        if (!isRecord(file) || typeof file.relativePath !== "string") continue;
        if (file.status !== "created" && file.status !== "modified" && file.status !== "deleted") {
          continue;
        }
        files.push({
          path:
            typeof file.path === "string"
              ? file.path
              : resolve(this.cwd, file.relativePath),
          relativePath: file.relativePath,
          before: typeof file.before === "string" ? file.before : undefined,
          after: typeof file.after === "string" ? file.after : undefined,
          status: file.status,
          additions: typeof file.additions === "number" ? file.additions : 0,
          deletions: typeof file.deletions === "number" ? file.deletions : 0,
        });
      }
      if (files.length === 0) continue;
      this.turnCheckpoints.set(entry.id, {
        id: entry.id,
        text: entry.text,
        createdAt: entry.createdAt,
        files,
      });
    }
  }

  private pruneCheckpoints(): void {
    if (this.turnCheckpoints.size <= MAX_TURN_CHECKPOINTS) return;
    const ordered = [...this.turnCheckpoints.values()].sort(
      (left, right) => left.createdAt - right.createdAt,
    );
    for (const checkpoint of ordered.slice(0, ordered.length - MAX_TURN_CHECKPOINTS)) {
      this.turnCheckpoints.delete(checkpoint.id);
    }
  }

  private async saveCheckpoints(): Promise<void> {
    const sessionId = this.session?.sessionId;
    if (!sessionId) return;
    const checkpoints = [...this.turnCheckpoints.values()].sort(
      (left, right) => left.createdAt - right.createdAt,
    );
    const path = this.checkpointPath(sessionId);
    try {
      await mkdir(this.checkpointDir, { recursive: true });
      const temp = `${path}.tmp`;
      await writeFile(temp, `${JSON.stringify({ checkpoints }, null, 2)}\n`, "utf8");
      await rename(temp, path);
    } catch (error) {
      console.error("[workbench] failed to persist turn checkpoints", error);
    }
  }

  private rebuildChanges(): void {
    this.changes.clear();
    this.baselines.clear();
    const latest = new Map<
      string,
      {
        relativePath: string;
        after?: string;
        updatedAt: number;
        truncated?: boolean;
        diff: FileDiff;
      }
    >();
    for (const item of this.transcript) {
      if (item.kind !== "tool") continue;
      if (typeof item.details !== "object" || item.details === null) continue;
      const diff = (item.details as { workbenchDiff?: FileDiff }).workbenchDiff;
      if (!diff || typeof diff.relativePath !== "string") continue;
      const absolute = resolve(this.cwd, diff.relativePath);
      if (!this.baselines.has(absolute)) {
        this.baselines.set(absolute, {
          relativePath: diff.relativePath,
          before: diff.before,
        });
      }
      latest.set(absolute, {
        relativePath: diff.relativePath,
        after: diff.after,
        updatedAt: item.timestamp,
        truncated: diff.truncated,
        diff,
      });
    }
    for (const [absolute, entry] of latest) {
      const baseline = this.baselines.get(absolute);
      const diff =
        (entry.truncated
          ? undefined
          : createFileDiff(entry.relativePath, baseline?.before, entry.after)) ?? entry.diff;
      if (!diff) continue;
      this.changes.set(absolute, {
        path: absolute,
        relativePath: entry.relativePath,
        status: diff.status,
        additions: diff.additions,
        deletions: diff.deletions,
        updatedAt: entry.updatedAt,
        diff,
      });
    }
  }

  private afterBranchChange(session: AgentSession): void {
    this.transcript = this.decorateTranscript(
      transcriptFromBranch(session.sessionManager.getBranch(), this.cwd, {
        sessionPath: session.sessionManager.getSessionFile(),
        lazyImages: true,
      }),
    );
    this.apply({ type: "reset", items: this.transcript });
    this.rebuildChanges();
    this.callbacks.onChanges?.(this.listChanges());
    this.status = "idle";
    this.error = undefined;
    this.callbacks.onSessionsChanged();
    this.emitState();
  }

  private async writeMcpConfig(path: string, config: Record<string, unknown>): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.tmp`;
    await writeFile(temp, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    await rename(temp, path);
  }

  private emitState(): void {
    this.callbacks.onState(this.getState());
  }

  private requireSession(): AgentSession {
    if (!this.session) throw new Error("Pi session is not ready");
    return this.session;
  }

  /** A restored engine paints first; the first prompt waits for its boot. */
  private async waitForSession(): Promise<void> {
    if (!this.session && !this.bootPromise && this.pendingManager) {
      const manager = this.pendingManager;
      this.pendingManager = undefined;
      this.bootPromise = this.createSession(manager)
        .catch((error) => {
          this.error = error instanceof Error ? error.message : String(error);
          this.status = "error";
          this.emitState();
          throw error;
        })
        .finally(() => {
          this.bootPromise = undefined;
        });
    }
    if (!this.session && this.bootPromise) await this.bootPromise;
  }

  private async storedModel(manager: SessionManager): Promise<ActiveModel | undefined> {
    const change = manager.getEntries().findLast((entry) => entry.type === "model_change");
    const preferred =
      change && change.type === "model_change"
        ? { provider: change.provider, id: change.modelId }
        : this.defaultModel;
    if (!preferred) return undefined;
    const runtime = await this.ensureModelRuntime();
    const model = runtime.getModel(preferred.provider, preferred.id);
    return {
      provider: preferred.provider,
      id: preferred.id,
      name: model?.name ?? preferred.id,
      input: model?.input,
      reasoning: model?.reasoning,
      contextWindow: model?.contextWindow,
      maxTokens: model?.maxTokens,
    };
  }

  get piVersion(): string {
    return VERSION;
  }
}

const MAX_SNAPSHOT_BYTES = 400_000;
const MAX_TURN_CHECKPOINTS = 10;
const MAX_DELEGATE_STEPS = 40;

/**
 * 挑模型失败后隔多久再试，以及试几次。
 *
 * 总共约 1.5 秒。provider 注册是**同步的**（`bindExtensions` 返回前就完成），
 * 所以真正要等的是异步加载的插件 provider —— 通常几十毫秒。给到 1.5 秒是
 * 留余量，不是常态。
 *
 * 再长就不好了：等待期间界面显示 unknown，等得越久越像「坏了」。宁可
 * 1.5 秒后放弃、让用户看到一个「配置一个提供商」的提示，也不要让选择器
 * 空转三秒。
 */
const MODEL_RETRY_DELAYS = [100, 250, 400, 700];

function progressTarget(args: unknown): string {
  if (!isRecord(args)) return "";
  const path = args.path ?? args.file_path ?? args.filePath;
  if (typeof path === "string") return path;
  const command = args.command ?? args.cmd;
  if (typeof command === "string") {
    return command.split("\n")[0].slice(0, 120);
  }
  const pattern = args.pattern ?? args.query;
  if (typeof pattern === "string") return pattern.slice(0, 120);
  const serialized = JSON.stringify(args);
  return serialized.length > 100 ? `${serialized.slice(0, 100)}…` : serialized;
}

function editTarget(toolName: string, input: unknown): string | undefined {
  if (toolName !== "write" && toolName !== "edit") return undefined;
  if (typeof input !== "object" || input === null) return undefined;
  const path = (input as { path?: unknown }).path;
  return typeof path === "string" && path.length > 0 ? path : undefined;
}

async function readJsonFile(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps only string-valued entries, which is what env/headers must hold. */
function stringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mcpTransport(entry: Record<string, unknown>): McpServerDetail["transport"] {
  const declared = typeof entry.type === "string" ? entry.type.toLowerCase() : "";
  if (declared === "sse" || declared === "http" || declared === "stdio") return declared;
  if (declared === "streamable-http") return "http";
  if (typeof entry.url === "string") return entry.url.startsWith("http") ? "http" : "unknown";
  if (typeof entry.command === "string") return "stdio";
  return "unknown";
}
