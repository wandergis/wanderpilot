import { randomUUID } from "node:crypto";
import { utilityProcess, type UtilityProcess } from "electron";
import {
  EN_MESSAGES,
  ZH_CN_MESSAGES,
  type AgentToolResult,
  type CommandResult,
  type Locale,
  type PluginManifest,
} from "@wanderpilot/plugin-api";
import type { PluginWorker, PluginWorkerFactoryOptions } from "@wanderpilot/plugin-host";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

interface WorkerResult {
  type: "result";
  requestId: string;
  ok: boolean;
  value?: unknown;
  error?: string;
}

interface WorkerCall {
  type: "call";
  callId: string;
  path: string[];
  args: unknown[];
}

interface WorkerMessage {
  type: string;
  [key: string]: unknown;
}

export interface UtilityPluginWorkerOptions extends PluginWorkerFactoryOptions {
  workerPath: string;
}

/**
 * How long one plugin tool call may take.
 *
 * Without a bound a tool that never replies holds its turn open for ever: the
 * pending request is never settled, `agent_end` never fires, and the reload queued
 * behind it (which would have replaced the broken tool) never runs. Ten minutes is
 * well past any honest tool — a plugin doing real work reports progress, and one
 * that is stuck should fail loudly rather than look like a hung app.
 */
const TOOL_TIMEOUT_MS = positiveFromEnv("WANDERPILOT_PLUGIN_TOOL_TIMEOUT_MS", 10 * 60_000);

function positiveFromEnv(name: string, fallback: number): number {
  const raw = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

const CORE_CATALOGS: Record<Locale, Record<string, string>> = {
  en: EN_MESSAGES,
  "zh-CN": ZH_CN_MESSAGES,
};

/**
 * Runs one installed plugin main module in an Electron utility process. The
 * child keeps full Node privileges; the process boundary only prevents a crash,
 * unhandled rejection or synchronous hang from taking the workbench down.
 */
class UtilityPluginWorker implements PluginWorker {
  private readonly child: UtilityProcess;
  private readonly options: UtilityPluginWorkerOptions;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly toolUpdates = new Map<string, (text: string) => void>();
  private stopping = false;
  private exited = false;
  private fatal?: string;

  constructor(options: UtilityPluginWorkerOptions) {
    this.options = options;
    this.child = utilityProcess.fork(options.workerPath, [], {
      env: { ...process.env } as Record<string, string>,
      serviceName: `wanderpilot-plugin-${options.plugin.id}`,
      stdio: "pipe",
    });
    this.child.stdout?.on("data", (chunk: Buffer) => {
      process.stdout.write(`[plugin:${options.plugin.id}] ${chunk.toString()}`);
    });
    this.child.stderr?.on("data", (chunk: Buffer) => {
      process.stderr.write(`[plugin:${options.plugin.id}] ${chunk.toString()}`);
    });
    this.child.on("message", (message: unknown) => this.handle(message));
    this.child.on("exit", (code: number) => this.handleExit(code));
  }

  async activate(): Promise<void> {
    await this.request(
      {
        type: "activate",
        payload: {
          id: this.options.plugin.id,
          dir: this.options.plugin.dir,
          cwd: this.options.cwd,
          locale: this.options.locale,
          catalogs: CORE_CATALOGS,
          manifest: this.options.plugin.manifest,
          data: this.options.data,
        },
      },
      30_000,
    );
  }

  setLocale(locale: Locale, manifest: PluginManifest): void {
    try {
      this.child.postMessage({ type: "locale", locale, manifest });
    } catch {
      // The worker may already be gone; the host will report the exit.
    }
  }

  async invokeCommand(id: string, args?: string): Promise<CommandResult> {
    return (await this.request({ type: "command", id, args })) as CommandResult;
  }

  async invokeTool(
    name: string,
    input: Record<string, unknown>,
    context: { cwd: string; signal?: AbortSignal; onUpdate?: (text: string) => void },
  ): Promise<AgentToolResult> {
    const callId = randomUUID();
    if (context.onUpdate) this.toolUpdates.set(callId, context.onUpdate);
    const abort = () => {
      try {
        this.child.postMessage({ type: "tool:abort", callId });
      } catch {
        // The child may already be gone; the request below will reject.
      }
    };
    // Aborting used to only tell the worker; the pending request stayed open, so the
    // stop button did not end the turn. This rejects it from the main side too.
    const abortSignal = context.signal;
    const onAbort = () => {
      const pending = this.pending.get(callId);
      if (!pending) return;
      this.pending.delete(callId);
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new Error("Tool call aborted"));
    };
    abortSignal?.addEventListener("abort", abort, { once: true });
    abortSignal?.addEventListener("abort", onAbort, { once: true });
    try {
      return (await this.request(
        {
          type: "tool",
          callId,
          name,
          input,
          cwd: context.cwd,
        },
        TOOL_TIMEOUT_MS,
      )) as AgentToolResult;
    } finally {
      this.toolUpdates.delete(callId);
      abortSignal?.removeEventListener("abort", abort);
      abortSignal?.removeEventListener("abort", onAbort);
    }
  }

  async deactivate(): Promise<void> {
    await this.request({ type: "deactivate" }, 2000);
  }

  async invokeToolMiddleware(
    phase: "before" | "after",
    id: string,
    payload: unknown,
    timeoutMs?: number,
  ): Promise<unknown> {
    return await this.request({ type: "tool:middleware", phase, id, payload }, timeoutMs);
  }

  async invokeHook(name: string, payload: unknown, timeoutMs?: number): Promise<unknown> {
    return await this.request({ type: "hook", name, payload }, timeoutMs);
  }

  async invokeRpc(channel: string, payload?: unknown, caller?: string): Promise<unknown> {
    return await this.request({ type: "rpc", channel, payload, caller });
  }

  async emitRpc(event: string, payload?: unknown): Promise<void> {
    try {
      this.child.postMessage({ type: "rpc:event", event, payload });
    } catch {
      // The child may already be gone; dropping the event is fine.
    }
  }

  cancelProgress(id: string): void {
    try {
      this.child.postMessage({ type: "progress:cancel", id });
    } catch {
      // The child may already be gone.
    }
  }

  async stop(): Promise<void> {
    if (this.exited) return;
    this.stopping = true;
    try {
      this.child.postMessage({ type: "shutdown" });
    } catch {
      // Already gone.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      this.child.kill();
    } catch {
      // Already gone.
    }
    this.rejectAll(new Error("Plugin worker stopped"));
  }

  private request(message: WorkerMessage, timeoutMs = 0): Promise<unknown> {
    // A request queued after the worker died would sit in `pending` for ever:
    // `rejectAll` only runs once, at exit, and knows nothing about promises created
    // later. That is how a tool call could hang an entire turn — the tool never
    // settled, so `agent_end` never fired, and the reload queued behind it never
    // ran either.
    if (this.exited) {
      return Promise.reject(new Error(this.fatal ?? "Plugin worker is not running"));
    }
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(requestId);
              reject(new Error(`Plugin worker request timed out after ${timeoutMs}ms`));
            }, timeoutMs)
          : undefined;
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        this.child.postMessage({ ...message, requestId });
      } catch (error) {
        this.pending.delete(requestId);
        if (timer) clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private handle(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const message = raw as WorkerMessage;
    if (message.type === "result") {
      const result = message as unknown as WorkerResult;
      const pending = this.pending.get(result.requestId);
      if (!pending) return;
      this.pending.delete(result.requestId);
      if (pending.timer) clearTimeout(pending.timer);
      if (result.ok) {
        pending.resolve(result.value);
      } else {
        // The worker sends `stack ?? message`; keep the first line as the
        // message and the whole text as the stack for the error page.
        const text = result.error ?? "Plugin worker request failed";
        const error = new Error(text.split("\n")[0] || text);
        if (text.includes("\n")) error.stack = text;
        pending.reject(error);
      }
      return;
    }
    if (message.type === "call") {
      const call = message as unknown as WorkerCall;
      void this.forwardCall(call);
      return;
    }
    if (message.type === "log") {
      const level = (message.level as "debug" | "info" | "warn" | "error" | undefined) ?? "info";
      if (this.options.onLog) {
        this.options.onLog(level, String(message.message ?? ""), message.detail);
      } else {
        console.log(`[plugin:${this.options.plugin.id}] ${String(message.message ?? "")}`, message.detail ?? "");
      }
      return;
    }
    if (message.type === "tool:update") {
      const callId = String(message.callId ?? "");
      this.toolUpdates.get(callId)?.(String(message.text ?? ""));
      return;
    }
    if (message.type === "fatal") {
      this.fatal = String(message.error ?? "Plugin worker crashed");
    }
  }

  private async forwardCall(call: WorkerCall): Promise<void> {
    let value: unknown;
    try {
      value = await this.options.bridge.call(call.path, call.args);
    } catch (error) {
      this.child.postMessage({
        type: "call:result",
        callId: call.callId,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    try {
      this.child.postMessage({ type: "call:result", callId: call.callId, ok: true, value });
    } catch (error) {
      this.child.postMessage({
        type: "call:result",
        callId: call.callId,
        ok: false,
        error: `Plugin host result is not cloneable: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    }
  }

  private handleExit(code: number): void {
    if (this.exited) return;
    this.exited = true;
    this.rejectAll(
      new Error(this.fatal ?? `Plugin worker exited with code ${code}`),
    );
    if (!this.stopping) {
      this.options.onExit(
        new Error(this.fatal ?? `Plugin worker exited with code ${code}`),
      );
    }
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

export function createUtilityPluginWorker(
  options: UtilityPluginWorkerOptions,
): PluginWorker {
  return new UtilityPluginWorker(options);
}
