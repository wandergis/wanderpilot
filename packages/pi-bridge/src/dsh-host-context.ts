/**
 * The `ctx` a dsh host plugin receives, assembled from the services we provide.
 *
 * Why a separate context
 * ----------------------
 * WanderPilot's own plugins get `PluginMainContext` — `commands`, `ui`, `themes`,
 * `i18n`. A dsh host plugin expects a different word for the same idea:
 * `export const inject = ['webServer']` then `apply(ctx)` reading
 * `ctx.webServer.register(...)`. Those two shapes cannot be the same object
 * without one of them lying.
 *
 * So this builds the dsh shape. The rule for every service below is the same:
 * provide it if we can answer it honestly, omit it if we cannot. A plugin guards
 * with `typeof ctx.webServer?.register === 'function'`; giving it a stub that
 * answers nothing would make it take the success path and then do nothing, which
 * is worse than the miss it already handles.
 *
 * What is deliberately absent
 * ---------------------------
 * `sessions`, `workspaceRegistry`, `sessionPersistence`, `jobs`, `loader` — these
 * are dsh's agent model. Our sessions are Pi's, our jobs are Pi's, and a shim
 * that pretends would give a plugin a plausible object with the wrong data
 * inside. Plugins needing them stay inert, which is the honest outcome.
 */

import type { DshWebServer } from "./dsh-host-server";
import type {
  DshCredentialsService,
  DshSettingsService,
  DshSystemPromptService,
} from "./dsh-host-services";

/** What one host plugin's apply() sees. Only the services we really provide. */
export interface DshHostContext {
  webServer?: DshWebServer;
  settings?: DshSettingsService;
  credentials?: DshCredentialsService;
  systemPrompt?: DshSystemPromptService;
  /** Fires when the plugin should tear down; plugin code calls ctx.on('dispose'). */
  on: (event: "dispose", listener: () => void) => () => void;
  /** Scoped disposer collector, so `ctx.effect` calls are cleaned up together. */
  effect: (body: () => unknown, label?: string) => unknown;
  /** Service lookup; returns undefined for anything we do not provide. */
  get: (name: string) => unknown;
  /** Present for plugins that probe it, but nothing is loaded through it. */
  get config(): undefined;
}

export interface DshHostContextOptions {
  webServer?: DshWebServer;
  settings?: DshSettingsService;
  credentials?: DshCredentialsService;
  systemPrompt?: DshSystemPromptService;
}

export interface DshHostContextBundle {
  ctx: DshHostContext;
  /** Runs every registered effect disposer, newest first. */
  dispose: () => void;
  /** Which services this context actually offers, for the diagnostics line. */
  provided: () => string[];
}

/**
 * Builds one context per host plugin.
 *
 * Per-plugin rather than shared, because `effect` needs to know which disposers
 * belong to which plugin: unloading one plugin must not run another's cleanup.
 */
export function createDshHostContext(options: DshHostContextOptions): DshHostContextBundle {
  const effectDisposers: Array<{ label: string; dispose: () => void }> = [];
  const disposeListeners = new Set<() => void>();

  const noteEffect = (result: unknown, label: string) => {
    // `ctx.effect` in dsh accepts either a disposer function or an object with a
    // `dispose` method, and both forms appear in the market sample.
    if (typeof result === "function") {
      effectDisposers.push({ label, dispose: result as () => void });
      return result;
    }
    if (result && typeof result === "object" && "dispose" in result) {
      const candidate = (result as { dispose?: unknown }).dispose;
      if (typeof candidate === "function") {
        effectDisposers.push({ label, dispose: () => (candidate as () => void)() });
      }
    }
    return result;
  };

  const services: Record<string, unknown> = {};
  if (options.webServer) services.webServer = options.webServer;
  if (options.settings) services.settings = options.settings;
  if (options.credentials) services.credentials = options.credentials;
  if (options.systemPrompt) services.systemPrompt = options.systemPrompt;

  const ctx: DshHostContext = {
    webServer: options.webServer,
    settings: options.settings,
    credentials: options.credentials,
    systemPrompt: options.systemPrompt,
    config: undefined,
    on: (event, listener) => {
      if (event !== "dispose") return () => {};
      disposeListeners.add(listener);
      return () => {
        disposeListeners.delete(listener);
      };
    },
    effect: (body, label) => noteEffect(body(), label ?? "effect"),
    get: (name) => services[name],
  };

  return {
    ctx,
    dispose: () => {
      for (const listener of Array.from(disposeListeners)) {
        try {
          listener();
        } catch {
          // One plugin's failing teardown must not strand the others.
        }
      }
      disposeListeners.clear();
      for (const entry of Array.from(effectDisposers).reverse()) {
        try {
          entry.dispose();
        } catch {
          // Same reasoning: cleanup failures are reported by the caller, not
          // raised through the unload path.
        }
      }
      effectDisposers.length = 0;
    },
    provided: () => Object.keys(services),
  };
}