/**
 * Runs a dsh **client** plugin inside a workbench slot.
 *
 * Why this exists
 * ---------------
 * The importer used to classify every `dsh.client` package as "cannot run, here
 * is a prompt". That was wrong in an expensive way: a dsh client plugin is not a
 * framework, it is a file that calls
 *
 *     window.__ModuleLoader__.load({ id, factory: (require) => { … } })
 *
 * and exports `apply(ctx)`. The only module it resolves is `react` (measured
 * across the market: 653 KB bundles whose sole `require` is React, plus some
 * that also pull `@deepseek-ai/dsh-client-ui-primitives`). `apply` then touches a
 * small, enumerable set of `ctx.*` services. That is a boundary we can implement.
 *
 * What this is not
 * ----------------
 * Not a Cordis container. There is no dependency injection graph, no scoped
 * disposal, no patch layer, no hot reload. `ctx` here is a plain object that
 * answers the handful of names measured from real plugins (see `DshContextName`)
 * and hands back inert stubs for anything else, so a plugin that reaches for a
 * service we do not model degrades instead of throwing during load.
 *
 * The rule that keeps this from rotting: **this file never grows a feature our
 * own plugins need.** Anything a real plugin wants belongs in
 * `PluginUiServiceApi`, so both paths benefit. This is a compatibility shim, and
 * shims are allowed to be incomplete; they are not allowed to become the API.
 */

import { z } from "zod";

/**
 * The `ctx` members observed in the wild, with what each one is for.
 *
 * Kept as data so `describeDshContext()` can report coverage honestly instead of
 * claiming "Cordis compatible".
 */
export const DSH_CONTEXT_SERVICES = {
  locale: "语言与词典；插件用它跟随界面语言",
  slots: "往宿主界面插入内容；dsh 的扩展点",
  effect: "注册副作用与清理函数",
  get: "按名字取服务实例（list / pendingInteractions 等）",
  provide: "向容器注册一个服务",
  configForms: "设置页表单",
  modelDirectories: "模型目录",
  uiSession: "当前会话的 UI 状态",
} as const;

export type DshContextName = keyof typeof DSH_CONTEXT_SERVICES;

/** What a dsh client module exports. */
interface DshClientExports {
  apply?: (ctx: unknown) => unknown;
  inject?: string[];
  name?: string;
}

/** The host side of `window.__ModuleLoader__.load`. */
export interface DshModuleLoaderHost {
  /** Resolve an import the plugin asked for, or throw. */
  resolve: (name: string) => unknown;
  /** Called for every module the plugin registers. */
  onModule: (id: string, exports: DshClientExports) => void;
}

/**
 * Installs `window.__ModuleLoader__` for the duration of one evaluation.
 *
 * Scoped rather than global-by-convention: the loader is swapped in, the plugin
 * source is evaluated, and the previous value is restored. Two dsh plugins
 * mounting at once therefore cannot see each other's loader.
 */
export function withModuleLoader<T>(host: DshModuleLoaderHost, run: () => T): T {
  // The bundle calls `window.__ModuleLoader__`; under Node (tests, and any host
  // that is not a renderer) `window` does not exist, so the loader is installed
  // on `globalThis` too and aliased to `window` for the duration. Restoring both
  // afterwards keeps repeated mounts from leaving a loader behind.
  const scope = globalThis as unknown as {
    __ModuleLoader__?: { load: (input: unknown) => void };
    window?: unknown;
  };
  const previous = scope.__ModuleLoader__;
  const hadWindow = "window" in scope;
  const previousWindow = scope.window;
  if (!hadWindow) scope.window = scope;
  scope.__ModuleLoader__ = {
    load(input: unknown) {
      const parsed = z
        .object({
          id: z.string().min(1),
          factory: z.custom<(require: (name: string) => unknown) => unknown>(
            (value) => typeof value === "function",
          ),
        })
        .safeParse(input);
      if (!parsed.success) return;
      try {
        const exports = parsed.data.factory(host.resolve);
        if (exports && typeof exports === "object") {
          host.onModule(parsed.data.id, exports as DshClientExports);
        }
      } catch (error) {
        // A plugin that throws during factory time must not take the host down.
        host.onModule(parsed.data.id, {
          apply: () => {
            throw error;
          },
        });
      }
    },
  };
  try {
    return run();
  } finally {
    if (previous) scope.__ModuleLoader__ = previous;
    else delete scope.__ModuleLoader__;
    if (!hadWindow) delete scope.window;
    else scope.window = previousWindow;
  }
}

/**
 * Evaluates a dsh client bundle and returns what it registered.
 *
 * `Function` rather than `eval`: the bundle only needs *global* scope (it calls
 * `window.__ModuleLoader__.load`), and a Function body never sees the caller's
 * local scope — so a stray identifier in a third-party bundle cannot read this
 * module's variables. That is a strictly smaller surface than the indirect eval
 * it replaces. `sourceURL` is appended so stack traces still name the plugin.
 */
export function evaluateDshClient(source: string, host: DshModuleLoaderHost, label = "dsh-client"): void {
  const evaluable = `${source}\n//# sourceURL=wander-dsh/${label}.js`;
  withModuleLoader(host, () => {
    // eslint-disable-next-line no-new-func -- deliberate: see the comment above.
    new Function(evaluable)();
  });
}

/** What a stubbed context member did when the plugin touched it. */
export interface DshContextTrace {
  /** Names the plugin actually reached for. */
  used: string[];
  /** Names that were answered with the inert stub rather than a real service. */
  stubbed: string[];
}

/**
 * The two services every measured plugin touches, implemented for real.
 *
 * `locale` and `effect` appeared in all three community packages that were run
 * end to end. Leaving them as stubs means every plugin reports incompatibility
 * even when it works, which makes the report useless — so these two get real
 * implementations and everything else stays a stub until a plugin proves it
 * needs more.
 *
 * `effect` is the disposal contract: dsh plugins use it to register cleanup that
 * runs when the plugin unloads. Here it collects the disposers and the caller
 * invokes them on unmount, which is the same shape without the container.
 */
export function createDshLocaleService(input: {
  locale: () => string;
  onChange: (listener: () => void) => () => void;
  dictionary?: (locale: string) => Record<string, string> | undefined;
}): Record<string, unknown> {
  const dictionaryFor = (locale: string) => input.dictionary?.(locale) ?? {};
  const service = {
    getLocale: () => input.locale(),
    // dsh exposes both spellings across versions; plugins are written against
    // whichever their author saw.
    locale: () => input.locale(),
    get: (locale?: string) => dictionaryFor(locale ?? input.locale()),
    t: (key: string) => dictionaryFor(input.locale())[key] ?? key,
    onChange: (listener: () => void) => input.onChange(listener),
    subscribe: (listener: () => void) => input.onChange(listener),
    // `bind` hands back a translator bound to one dictionary; plugins use it to
    // avoid re-reading the locale on every string.
    bind: (locale?: string) => {
      const fixed = dictionaryFor(locale ?? input.locale());
      return (key: string) => fixed[key] ?? key;
    },
  };
  return service;
}

/**
 * `ctx.theme`: the active colour scheme, read through dsh's shape.
 *
 * This one has a real implementation because the workbench already has themes —
 * a plugin asking "is this dark?" should get the truth, not a stub. Only the
 * read side exists; setting a theme stays the user's decision, not a plugin's.
 */
export function createDshThemeService(input: {
  appearance: () => "light" | "dark";
  onChange: (listener: () => void) => () => void;
  tokens?: () => Record<string, string>;
}): Record<string, unknown> {
  return {
    getTheme: () => ({
      colorScheme: input.appearance(),
      appearance: input.appearance(),
      tokens: input.tokens?.() ?? {},
    }),
    colorScheme: () => input.appearance(),
    get: () => input.tokens?.() ?? {},
    onChange: (listener: () => void) => input.onChange(listener),
    subscribe: (listener: () => void) => input.onChange(listener),
  };
}

export function createDshEffectService(): {
  effect: (run: () => void | (() => void)) => () => void;
  disposeAll: () => void;
} {
  const disposers: Array<() => void> = [];
  return {
    effect: (run) => {
      let cleanup: (() => void) | undefined;
      try {
        const result = run();
        if (typeof result === "function") cleanup = result;
      } catch {
        // A failing effect must not abort the plugin's apply; the plugin simply
        // does not get its cleanup registered.
      }
      const dispose = () => {
        cleanup?.();
        cleanup = undefined;
      };
      disposers.push(dispose);
      return dispose;
    },
    disposeAll: () => {
      for (const dispose of disposers.splice(0)) dispose();
    },
  };
}

/**
 * Builds the `ctx` a dsh client plugin receives.
 *
 * Every member resolves to something callable and chainable, so a plugin probing
 * `ctx.foo.bar()` during load gets `undefined` back instead of a TypeError that
 * would abort `apply` and leave a half-mounted UI. Anything that was stubbed is
 * recorded, which is what makes the incompatibility report specific instead of
 * "does not work".
 */
export function createDshContext(input: {
  services: Partial<Record<DshContextName, unknown>>;
  /** Called with an explanatory message when a plugin threw or misbehaved. */
  onError?: (message: string) => void;
}): { ctx: Record<string, unknown>; trace: DshContextTrace } {
  const used = new Set<string>();
  const stubbed = new Set<string>();

  const inert = (path: string): unknown =>
    new Proxy(function inert() {} as unknown as object, {
      get(_target, key) {
        // `then` must stay undefined or every `await ctx.x` hangs on a thenable.
        if (key === "then") return undefined;
        if (typeof key === "symbol") {
          // Symbol.toPrimitive, valueOf, toString: a plugin sometimes compares or
          // concatenates a service it could not get. Returning another proxy here
          // throws "Cannot convert object to primitive value" and kills `apply`.
          return key === Symbol.toPrimitive
            ? (hint: string) => (hint === "string" ? path : 0)
            : () => path;
        }
        stubbed.add(`${path}.${String(key)}`);
        return inert(`${path}.${String(key)}`);
      },
      apply() {
        stubbed.add(path);
        return inert(path);
      },
    });

  const base: Record<string, unknown> = { ...input.services };

  // Getters, not a snapshot: the object is handed to plugin code that may use it
  // long after `createDshContext` returned, and a frozen copy would report "used
  // nothing" for every plugin — including the ones that worked.
  const trace: DshContextTrace = {
    get used() {
      return [...used];
    },
    get stubbed() {
      return [...stubbed];
    },
  } as DshContextTrace;

  const ctx = new Proxy(base, {
    get(target, key) {
      if (typeof key === "symbol") return undefined;
      const name = String(key);
      if (name in target) {
        used.add(name);
        return target[name];
      }
      used.add(name);
      stubbed.add(name);
      return inert(name);
    },
    has(target, key) {
      return typeof key === "string" && key in target;
    },
  }) as Record<string, unknown>;

  return { ctx, trace };
}

/**
 * Runs `apply(ctx)` and reports what happened.
 *
 * `apply` is allowed to be async (several plugins await their config load). A
 * rejection is caught rather than propagated: one broken plugin must not break
 * the slot it was mounted into, and the caller surfaces the message in the
 * incompatibility report.
 */
export async function applyDshClient(
  exports: DshClientExports,
  ctx: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string }> {
  if (typeof exports.apply !== "function") {
    return { ok: false, error: "模块没有导出 apply(ctx)" };
  }
  try {
    const result = exports.apply(ctx);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      await (result as Promise<unknown>);
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * A one-line summary of how much of the context a plugin actually needed.
 *
 * Used in the compatibility report so "stubbed: slots.inject" is visible before
 * a user installs, rather than surfacing as a silently dead settings page.
 */
export function summarizeDshTrace(trace: DshContextTrace): string {
  const real = trace.used.filter((name) => !trace.stubbed.includes(name));
  if (trace.stubbed.length === 0) {
    return real.length === 0 ? "没有用到 ctx" : `用到的服务都有实现：${real.join("、")}`;
  }
  return `有 ${trace.stubbed.length} 处落到了空实现：${trace.stubbed.slice(0, 6).join("、")}`;
}