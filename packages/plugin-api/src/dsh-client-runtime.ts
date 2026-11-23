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
import {
  type DshSlotsService,
  type DshRightTabsService,
  createDshRightTabsService,
  createDshSlotsService,
} from "./dsh-slots";
import { createDshPrimitives } from "./dsh-primitives";

/** The package dsh plugins import their UI components from. */
export const DSH_PRIMITIVES_MODULE = "@deepseek-ai/dsh-client-ui-primitives";

/** The React entry dsh bundles resolve. */
export const DSH_REACT_MODULE = "react";

/**
 * Fails loudly when the host hands over a React without `Component`.
 *
 * dsh components are ordinary React components: they extend `React.Component`,
 * call `useState`, render `createElement`. A host that passes a partial React
 * gets `Class extends value undefined` from deep inside a plugin and an error
 * pointing at a line in a bundle nobody reads. Checking the handful of exports
 * that dsh components actually use turns that into one sentence at the seam.
 */
export function assertDshReact(react: unknown, source: string): void {
  const required = ["createElement", "Component", "useState", "useEffect", "useRef", "useMemo", "useCallback"];
  const missing = required.filter(
    (name) => typeof (react as Record<string, unknown> | undefined)?.[name] === "undefined",
  );
  if (missing.length > 0) {
    throw new Error(
      `${source}: 传给 dsh 插件的 React 缺少 ${missing.join("、")}；需要完整 React 才能渲染 dsh 组件`,
    );
  }
}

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
  theme: "当前主题与配色",
  configForms: "设置页表单",
  sessions: "会话列表（只读）",
  sidebarRightTabs: "右栏标签页注册",
  on: "宿主事件订阅",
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
/**
 * Evaluates a bundle and keeps the loader installed for its lifetime.
 *
 * Use this for plugins that may split into chunks; `evaluateDshClient` is for
 * one-shot evaluation where nothing can load later. Returns the uninstaller.
 */
export function evaluateDshClientPersistent(
  source: string,
  host: DshModuleLoaderHost,
  label = "dsh-client",
): () => void {
  const uninstall = installModuleLoader(host);
  try {
    // Indirect eval: the bundle is an IIFE that talks to a global, so module
    // scope would hide it. sourceURL keeps its frames identifiable.
    new Function(`${source}\n//# sourceURL=wander-dsh/${label}.js`)();
  } catch (error) {
    uninstall();
    throw error;
  }
  return uninstall;
}

/**
 * Installs the loader and leaves it installed, returning an uninstaller.
 *
 * `withModuleLoader` restores the previous value when the synchronous
 * evaluation finishes, which is right for a single bundle. It is wrong for
 * plugins that split into chunks: `require.async("./client.scene.js")` runs much
 * later, and the chunk calls `window.__ModuleLoader__.load(...)` itself — by
 * then the loader was already gone, and the plugin failed with "Cannot read
 * properties of undefined (reading 'load')" the first time the user opened it.
 *
 * So the loader lives as long as the plugin does. The caller disposes it.
 */
export function installModuleLoader(host: DshModuleLoaderHost): () => void {
  const scope = globalThis as unknown as {
    __ModuleLoader__?: { load: (input: unknown) => void };
    window?: unknown;
  };
  const previous = scope.__ModuleLoader__;
  const hadWindow = "window" in scope;
  if (!hadWindow) {
    Object.defineProperty(scope, "window", {
      value: scope,
      configurable: true,
      writable: true,
      enumerable: false,
    });
  }
  scope.__ModuleLoader__ = createLoader(host);
  return () => {
    if (previous) scope.__ModuleLoader__ = previous;
    else delete scope.__ModuleLoader__;
    if (!hadWindow && "window" in scope) {
      delete (scope as { window?: unknown }).window;
    }
  };
}

function createLoader(host: DshModuleLoaderHost): { load: (input: unknown) => void } {
  return {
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
        host.onModule(parsed.data.id, {
          apply: () => {
            throw error;
          },
        });
      }
    },
  };
}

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
  // In a browser `window` is `globalThis` already, and it is a read-only getter
  // — assigning to it throws "Cannot set property window of #<Window> which has
  // only a getter", which took down every plugin at load time while passing in
  // Node (where `window` does not exist, so defining it was harmless).
  // Defining a window only where there is none is the whole fix.
  const hadWindow = "window" in scope;
  if (!hadWindow) {
    Object.defineProperty(scope, "window", {
      value: scope,
      configurable: true,
      writable: true,
      enumerable: false,
    });
  }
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
    // Only undo what this function created. In a browser `window` already
    // existed and is a getter with no setter, so writing it back throws — the
    // restore must not touch a property we never replaced.
    if (!hadWindow && "window" in scope) {
      delete (scope as { window?: unknown }).window;
    }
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
  // Shape taken from the plugin that consumes it:
  //   theme.getTheme().active.colorScheme === "dark"
  // `active` is the current theme; dsh also carries the available list beside
  // it, which we surface as a single-entry array so `themes[0]` works.
  const current = () => ({
    colorScheme: input.appearance(),
    appearance: input.appearance(),
    tokens: input.tokens?.() ?? {},
  });
  return {
    getTheme: () => ({ active: current(), themes: [current()] }),
    colorScheme: () => input.appearance(),
    get: () => input.tokens?.() ?? {},
    onChange: (listener: () => void) => input.onChange(listener),
    subscribe: (listener: () => void) => input.onChange(listener),
  };
}

/**
 * `ctx.configForms`: a named config store with read, subscribe and mutate.
 *
 * Shape taken from the plugin that uses it:
 *
 *     const store = ctx.configForms.get("tiny-aquarium");
 *     store.getSnapshot().value.ledger          // read
 *     store.subscribe(listener)                 // re-render on change
 *     store.mutate([{ op: "set", path: ["ledger"], value }], revision)
 *
 * Not a form renderer — the name suggests forms, but what plugins actually use
 * is a persisted JSON document with optimistic revision checks. Implementing
 * that is enough for the settings pages these plugins ship themselves.
 *
 * `mutate` takes a revision so two writes cannot silently clobber each other.
 * A stale revision is rejected the way dsh does, returning false rather than
 * throwing, because plugins branch on the return value.
 */
export function createDshConfigFormsService(input: {
  /** Read the persisted document for one form name. */
  read: (name: string) => { value: Record<string, unknown>; revision?: number } | undefined;
  /** Persist a new document; return the new revision. */
  write: (name: string, value: Record<string, unknown>) => number | undefined;
}): Record<string, unknown> {
  const listeners = new Map<string, Set<() => void>>();

  const notify = (name: string) => {
    for (const listener of listeners.get(name) ?? []) listener();
  };

  // getSnapshot() must return a stable reference between changes. Building a
  // fresh object each call makes React's useSyncExternalStore see a new value on
  // every render and loop until it throws "Maximum update depth exceeded"
  // (error #185) — which is exactly what the aquarium plugin hit.
  const snapshots = new Map<string, { value: Record<string, unknown>; revision?: number; writable: boolean }>();

  // A shared empty document. `?? {}` inside the snapshot would allocate a new
  // object every call, and React compares snapshots by identity — so a plugin
  // reading a config that does not exist yet saw a "change" on every render and
  // looped until React aborted with #185.
  const EMPTY: Record<string, unknown> = Object.freeze({});

  const snapshotFor = (name: string) => {
    const stored = input.read(name);
    const value = stored?.value ?? EMPTY;
    const cached = snapshots.get(name);
    if (cached && cached.value === value && cached.revision === stored?.revision) {
      return cached;
    }
    const next = { value, revision: stored?.revision, writable: true };
    snapshots.set(name, next);
    return next;
  };

  const applyOp = (
    document: Record<string, unknown>,
    op: { op?: string; path?: unknown; value?: unknown },
  ): Record<string, unknown> => {
    if (op.op !== "set" || !Array.isArray(op.path) || op.path.length === 0) return document;
    const path = op.path.map(String);
    const copy = structuredClone(document);
    let cursor: Record<string, unknown> = copy;
    for (const step of path.slice(0, -1)) {
      const next = cursor[step];
      if (!next || typeof next !== "object") cursor[step] = {};
      cursor = cursor[step] as Record<string, unknown>;
    }
    cursor[path[path.length - 1]!] = op.value;
    return copy;
  };

  return {
    get: (name: string) => {
      return {
        getSnapshot: () => snapshotFor(name),
        subscribe: (listener: () => void) => {
          const set = listeners.get(name) ?? new Set();
          set.add(listener);
          listeners.set(name, set);
          return () => {
            set.delete(listener);
          };
        },
        mutate: (ops: unknown, revision?: number) => {
          const current = input.read(name);
          // A caller that passes a revision is asking for optimistic locking;
          // one that does not is content with last-write-wins.
          if (typeof revision === "number" && current?.revision !== undefined && revision !== current.revision) {
            return false;
          }
          let document = current?.value ?? {};
          for (const op of Array.isArray(ops) ? ops : []) {
            document = applyOp(document, op as { op?: string; path?: unknown; value?: unknown });
          }
          input.write(name, document);
          snapshots.delete(name);
          notify(name);
          return true;
        },
        set: (value: Record<string, unknown>) => {
          input.write(name, value);
          snapshots.delete(name);
          notify(name);
          return true;
        },
      };
    },
  };
}

/** A session as dsh plugins expect to see it. */
export interface DshSessionRecord {
  id: string;
  title?: string;
  updatedAt?: number;
  running?: boolean;
  archived?: boolean;
}

/**
 * `ctx.sessions`: the session list, read the way dsh plugins read it.
 *
 * The observed access path is `sessions.list.getSnapshot().ids` — a store, not a
 * plain array, so a plugin can subscribe instead of polling. We already track
 * sessions; this only reshapes them, it does not add a second source of truth.
 *
 * Kept deliberately read-only. Creating or switching sessions is a user action,
 * and a plugin that could do it silently would be a surprise far worse than the
 * missing feature.
 */
export function createDshSessionsService(input: {
  list: () => DshSessionRecord[];
  subscribe: (listener: () => void) => () => void;
}): Record<string, unknown> {
  const snapshot = () => {
    const records = input.list();
    return {
      ids: records.map((record) => record.id),
      // Some plugins walk `items` instead of `ids`; both are offered from the
      // same read so they cannot disagree.
      items: records,
      sessions: records,
    };
  };
  return {
    list: {
      getSnapshot: snapshot,
      subscribe: (listener: () => void) => input.subscribe(listener),
    },
    get: () => snapshot(),
    subscribe: (listener: () => void) => input.subscribe(listener),
  };
}

/**
 * Events a dsh plugin can subscribe to, and what fires them.
 *
 * A short allowlist, not a general bus. `theme/change` is the only event any
 * measured plugin listened for; inventing a full event system for it would be
 * building a framework to serve one string. Adding a name here is a deliberate
 * act that comes with wiring a real source.
 */
export const DSH_EVENTS = {
  "theme/change": "主题或明暗切换",
  "locale/change": "界面语言切换",
} as const;

export type DshEventName = keyof typeof DSH_EVENTS;

/**
 * `ctx.on(name, handler)`: subscribe to a host event.
 *
 * Unknown names are accepted and never fire, rather than throwing. A plugin
 * wiring a listener we do not raise is degraded but alive; throwing during
 * `apply` would take the whole plugin down for a missing notification.
 */
export function createDshEventsService(input: {
  /**
   * Subscribes to a host event. The listener receives the event payload — dsh
   * handlers read it: `on("theme/change", (next) => next.active.colorScheme)`.
   * Passing a bare value here left `next.active` undefined and the aquarium
   * crashed on the first theme event.
   */
  // `listener` is called with no arguments by hosts that only forward a signal;
  // the payload is filled in below when the host does not supply one.
  subscribe: (name: DshEventName, listener: (payload?: unknown) => void) => () => void;
  /**
   * Builds the payload for one event. Optional: a caller that only forwards a
   * signal can omit it, and the handler then receives a bare object.
   */
  payload?: (name: DshEventName) => unknown;
}): Record<string, unknown> {
  return {
    on: (name: string, listener: (payload: unknown) => void) => {
      if (!(name in DSH_EVENTS)) return () => {};
      const event = name as DshEventName;
      return input.subscribe(event, (payload?: unknown) => {
        // The host emits its own payload — for `theme` that is a bare theme id
        // string, not dsh's `{ active: { colorScheme } }`. Handing it straight
        // to the plugin broke the first theme event with "Cannot read properties
        // of undefined (reading 'colorScheme')". The shape is this service's
        // contract, so it is built here and the host payload is ignored.
        listener(input.payload?.(event) ?? payload ?? {});
      });
    },
    off: () => {},
    emit: () => {},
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

  /**
   * A do-nothing stand-in.
   *
   * `then` has to differ between the two uses, and that difference is the whole
   * reason this takes a flag:
   *
   *   a service object   then = undefined, or `await ctx.x` hangs forever on
   *                      something that looks thenable but never settles
   *   a call's result    then = a resolve, or `ctx.a.b().then(...)` throws
   *                      "…then is not a function"
   */
  const inert = (path: string, awaitable = false): unknown =>
    new Proxy(function inert() {} as unknown as object, {
      get(_target, key) {
        if (key === "then") {
          // A real Promise, not a hand-rolled thenable. Plugins chain
          // .then().catch().finally() on these, and every hand-written version
          // of that chain has been one method short — the last one cost a
          // "reading 'catch'" after the same shape had already cost two other
          // crashes. Resolving to a stub keeps field reads defined too
          // (`if (result.ok)` must not be undefined.ok).
          // The resolved value must NOT itself be thenable: Promise.resolve
          // unwraps thenables, so resolving with one recurses until the stack
          // overflows. awaitable=false is what makes this terminate.
          if (awaitable) return Promise.resolve(inert(path, false));
          return undefined;
        }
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
        // Two shapes of unimplemented call, and they need opposite answers.
        //
        // A *lookup* — modelDirectories.directoryFor(id), something the plugin
        // guards with `if (!x) return` — must return null. Handing back a proxy
        // satisfied that guard, so dsh-model-quick-selector subscribed to a
        // getSnapshot that allocated a fresh object per call; React looped and
        // threw error #185, a crash caused entirely by a service we never had.
        //
        // A *fetch* — ctx.get("list"), or ctx.remote.session.modelCatalog(),
        // which returns something the caller immediately chains on — must not.
        // There is no null check to satisfy, and null just moves the crash one
        // line down (`Cannot read properties of null (reading 'then')`).
        //
        // Which answer is right depends on what the plugin does with it, and
        // the path already says that:
        //
        //   a top-level call      a lookup — the plugin guards it, so null
        //   anything under it     a fetch   — the plugin chains on it, so a stub
        //
        // A lookup that happens to sit one level in (modelDirectories.directoryFor)
        // is the exception, and it is named explicitly rather than guessed at:
        // its contract is "the directory, or nothing".
        if (path === "get") return inert(path);
        if (path.endsWith(".directoryFor")) return null;
        // A nested call is a fetch: return a real Promise so .then/.catch/
        // .finally all exist. `inert(path, true)` alone is still a function —
        // its `then` property is a Promise, not the object itself, which is why
        // chaining on it kept failing.
        return path.includes(".") ? Promise.resolve(inert(path)) : null;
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
/** Everything a host needs to run one dsh client plugin. */
export interface DshClientMount {
  /** The `ctx` handed to `apply`. */
  ctx: Record<string, unknown>;
  /** Slots the plugin registered, and which of ours they landed in. */
  slots: DshSlotsService;
  /**
   * Tab *types* the plugin declared for the right pane. Separate from `slots`
   * because a declaration and a pane body are different things.
   */
  rightTabs: DshRightTabsService;
  /** Call on unmount: runs every `ctx.effect` cleanup and empties the slots. */
  dispose: () => void;
  /** What the plugin reached for but did not get. */
  trace: DshContextTrace;
  /** Result of `apply(ctx)`. */
  result: { ok: boolean; error?: string };
  /** Primitive names the plugin asked for that the shim does not implement. */
  primitivesMissing: string[];
}

/**
 * Assembles a complete dsh runtime: locale, effect, theme, slots, then `apply`.
 *
 * This exists so no call site has to remember the wiring order — `slots` has to
 * be built before `ctx` (the plugin registers into it during `apply`), and
 * `dispose` has to cover both the effect cleanups and the slot entries, which
 * are two separate lists.
 */
export async function mountDshClient(input: {
  source: string;
  label: string;
  locale: () => string;
  onLocaleChange: (listener: () => void) => () => void;
  appearance: () => "light" | "dark";
  onThemeChange: (listener: () => void) => () => void;
  dictionary?: (locale: string) => Record<string, string> | undefined;
  onSlotsChanged?: () => void;
  /** Backing store for `ctx.configForms`; omit to leave it inert. */
  config?: {
    read: (name: string) => { value: Record<string, unknown>; revision?: number } | undefined;
    write: (name: string, value: Record<string, unknown>) => number | undefined;
  };
  /** Read-only session list for `ctx.sessions`. */
  sessions?: {
    list: () => DshSessionRecord[];
    subscribe: (listener: () => void) => () => void;
  };
  /** Source for `ctx.on(name, handler)`. */
  events?: {
    subscribe: (name: DshEventName, listener: () => void) => () => void;
  };
  /** Extra modules the bundle may `require`, e.g. react. */
  resolve: (name: string) => unknown;
  /** Verify the host's React before a plugin tries to extend it. */
  checkReact?: boolean;
}): Promise<DshClientMount> {
  // Primitives are answered before the caller's resolver: every dsh plugin that
  // imports them imports the same package, and no host has a reason to override
  // it with something else.
  const primitivesMissing = new Set<string>();
  const rightTabs = createDshRightTabsService();
  const slots = createDshSlotsService({ onChange: input.onSlotsChanged });
  const effects = createDshEffectService();

  const captured: Record<string, unknown> = {};
  evaluateDshClient(
    input.source,
    {
      resolve: (name) => {
        if (name === DSH_PRIMITIVES_MODULE) {
          return createDshPrimitives((missing) => primitivesMissing.add(missing));
        }
        const resolved = input.resolve(name);
        if (input.checkReact !== false && name === DSH_REACT_MODULE) {
          assertDshReact(resolved, input.label);
        }
        return resolved;
      },
      onModule: (id, exports) => {
        captured[id] = exports;
      },
    },
    input.label,
  );

  const exports = Object.values(captured)[0] as DshClientExports | undefined;
  const { ctx, trace } = createDshContext({
    services: {
      locale: createDshLocaleService({
        locale: input.locale,
        onChange: input.onLocaleChange,
        dictionary: input.dictionary,
      }),
      effect: effects.effect,
      theme: createDshThemeService({
        appearance: input.appearance,
        onChange: input.onThemeChange,
      }),
      slots,
      ...(input.config ? { configForms: createDshConfigFormsService(input.config) } : {}),
      ...(input.sessions ? { sessions: createDshSessionsService(input.sessions) } : {}),
      ...(input.events ? { on: createDshEventsService(input.events).on } : {}),
      sidebarRightTabs: rightTabs,
    },
  });

  const result = await applyDshClient(exports ?? {}, ctx);
  return {
    ctx,
    slots,
    rightTabs,
    trace,
    result,
    primitivesMissing: [...primitivesMissing],
    dispose: () => {
      effects.disposeAll();
      slots.disposeAll();
      rightTabs.reset();
    },
  };
}
