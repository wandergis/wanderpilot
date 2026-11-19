import type {
  AgentToolDefinition,
  AgentToolResult,
  CommandResult,
  PluginMainContext,
  PluginManifest,
  ProviderContribution,
  Locale,
} from "@pi-workbench/plugin-api";

/** Tool metadata a worker can send without the non-cloneable execute function. */
export type PluginWorkerTool = Omit<AgentToolDefinition, "execute">;

/**
 * Host callbacks a worker uses while activating or serving requests. The host
 * keeps ownership of persisted state, services and registrations; the worker
 * only runs plugin code.
 */
export interface PluginWorkerBridge {
  call: (path: string[], args: unknown[]) => Promise<unknown> | unknown;
}

export interface PluginWorkerFactoryOptions {
  plugin: {
    id: string;
    dir: string;
    manifest: PluginManifest;
  };
  cwd: string;
  /** Active UI locale; workers resolve their own strings with it. */
  locale: Locale;
  data: unknown;
  bridge: PluginWorkerBridge;
  onExit: (error?: Error) => void;
  /** Bridges worker logs into the host ring buffer. */
  onLog?: (
    level: "debug" | "info" | "warn" | "error",
    message: string,
    detail?: unknown,
  ) => void;
  /** Cancels a progress card started by the worker. */
  onCancelProgress?: (id: string, cancel: () => void) => void;
}

export interface PluginWorkerToolContext {
  cwd: string;
  signal?: AbortSignal;
  onUpdate?: (text: string) => void;
}

/**
 * One isolated plugin main module. Builtins keep using the in-process context;
 * installed plugins can be backed by a utility process that still has full
 * Node privileges but cannot take the host down with a crash or a hang.
 */
export interface PluginWorker {
  activate: () => Promise<void>;
  /** Keeps `ctx.i18n` and `ctx.plugin` in sync after a language switch. */
  setLocale?: (locale: Locale, manifest: PluginManifest) => Promise<void> | void;
  invokeCommand: (id: string, args?: string) => Promise<CommandResult>;
  invokeTool: (
    name: string,
    input: Record<string, unknown>,
    context: PluginWorkerToolContext,
  ) => Promise<AgentToolResult>;
  /** Runs one registered tool middleware handler inside the worker. */
  invokeToolMiddleware?: (
    phase: "before" | "after",
    id: string,
    payload: unknown,
    timeoutMs?: number,
  ) => Promise<unknown>;
  /** Runs one agent hook handler registered inside the worker. */
  invokeHook?: (name: string, payload: unknown, timeoutMs?: number) => Promise<unknown>;
  /** Executes one channel registered by the worker's plugin. */
  invokeRpc: (channel: string, payload?: unknown, caller?: string) => Promise<unknown>;
  /** Delivers a plugin event to listeners registered inside the worker. */
  emitRpc: (event: string, payload?: unknown) => Promise<void>;
  /** Aborts a progress task started by `ctx.ui.progress` inside the worker. */
  cancelProgress?: (id: string) => void;
  deactivate: () => Promise<void>;
  stop: () => Promise<void>;
}

export type PluginWorkerFactory = (options: PluginWorkerFactoryOptions) => PluginWorker;

/** The bridge shape the host feeds into a worker. */
export type PluginWorkerServices = PluginMainContext["services"];

export type PluginWorkerRegistration =
  | { kind: "tool"; tool: PluginWorkerTool }
  | {
      kind: "toolMiddleware";
      middleware: { id: string; order: number; tools?: string[] };
    }
  | { kind: "provider"; provider: ProviderContribution };
