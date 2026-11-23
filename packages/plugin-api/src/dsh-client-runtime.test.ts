import { describe, expect, it, vi } from "vitest";
import {
  applyDshClient,
  createDshConfigFormsService,
  createDshContext,
  createDshEffectService,
  createDshEventsService,
  createDshSessionsService,
  createDshLocaleService,
  createDshThemeService,
  evaluateDshClient,
  summarizeDshTrace,
  withModuleLoader,
} from "./dsh-client-runtime";

/** A bundle shaped exactly like the ones the community market ships. */
const bundle = (id: string, body: string) => `
window.__ModuleLoader__.load({
  id: "${id}",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    ${body}
    return module.exports;
  }
});`;

describe("dsh client runtime", () => {
  it("evaluates a loader-shaped bundle and returns its exports", () => {
    const modules: Record<string, unknown> = {};
    evaluateDshClient(
      bundle("demo", `exports.apply = (ctx) => { ctx.locale.getLocale(); };`),
      {
        resolve: () => ({}),
        onModule: (id, exports) => {
          modules[id] = exports;
        },
      },
    );
    // The whole point: a real dsh bundle runs without a Cordis container.
    expect(Object.keys(modules)).toEqual(["demo"]);
    expect(typeof (modules.demo as { apply?: unknown }).apply).toBe("function");
  });

  it("restores the previous loader afterwards", () => {
    const scope = globalThis as unknown as { __ModuleLoader__?: unknown };
    const marker = { load: () => {} };
    scope.__ModuleLoader__ = marker;
    evaluateDshClient(bundle("demo", ""), { resolve: () => ({}), onModule: () => {} });
    expect(scope.__ModuleLoader__).toBe(marker);
    delete scope.__ModuleLoader__;
  });

  it("survives a factory that throws", () => {
    // One broken plugin must not abort the mount of its neighbours.
    const seen: { id: string; error?: string }[] = [];
    evaluateDshClient(bundle("broken", `throw new Error("nope");`), {
      resolve: () => ({}),
      onModule: (id) => seen.push({ id }),
    });
    expect(seen.map((entry) => entry.id)).toEqual(["broken"]);
  });

  it("ignores a payload that is not the expected shape", () => {
    const onModule = vi.fn();
    withModuleLoader({ resolve: () => ({}), onModule }, () => {
      const scope = globalThis as unknown as { __ModuleLoader__: { load: (i: unknown) => void } };
      scope.__ModuleLoader__.load({ id: "", factory: "not a function" });
    });
    expect(onModule).not.toHaveBeenCalled();
  });

  it("gives unresolved requires a clear error instead of undefined", () => {
    let message = "";
    evaluateDshClient(
      bundle("demo", `require("@deepseek-ai/dsh-client-ui-primitives");`),
      {
        resolve: (name) => {
          throw new Error(`unresolved: ${name}`);
        },
        onModule: (_id, exports) => {
          try {
            (exports.apply as () => void)?.();
          } catch (error) {
            message = error instanceof Error ? error.message : String(error);
          }
        },
      },
    );
    expect(message).toContain("dsh-client-ui-primitives");
  });
});

describe("createDshContext", () => {
  it("answers a known service and records it as used", () => {
    const { ctx, trace } = createDshContext({
      services: { locale: { getLocale: () => "zh-CN" } },
    });
    const locale = ctx.locale as { getLocale: () => string };
    expect(locale.getLocale()).toBe("zh-CN");
    expect(trace.used).toContain("locale");
  });

  it("returns null from a call on an unmodelled service, not a proxy", () => {
    // Plugins guard with `if (!x) return` — a proxy satisfies that check, and
    // then the plugin subscribes to a store whose getSnapshot allocates a new
    // object each call. React loops and throws #185: a crash caused entirely by
    // a service we never had. Returning null lets the guard do its job.
    const { ctx, trace } = createDshContext({ services: {} });
    const directories = ctx.modelDirectories as { directoryFor: (id: string) => unknown };
    expect(directories.directoryFor("session-1")).toBeNull();
    expect(trace.stubbed).toContain("modelDirectories");
  });

  it("does not throw when a plugin reaches for a service we do not model", () => {
    // The alternative — throwing — aborts `apply` and leaves a half-mounted UI.
    const { ctx, trace } = createDshContext({ services: {} });
    expect(() => {
      const slots = ctx.slots as { inject: (name: string, cb: () => void) => void };
      slots.inject("settings.section", () => {});
    }).not.toThrow();
    expect(trace.stubbed).toContain("slots");
  });

  it("keeps `then` undefined so awaiting ctx does not hang", async () => {
    const { ctx } = createDshContext({ services: {} });
    const stub = ctx.unknownService as { then?: unknown };
    expect(stub.then).toBeUndefined();
    await expect(Promise.resolve(ctx.unknownService)).resolves.toBeDefined();
  });

  it("chains through nested stubs without throwing", () => {
    const { ctx, trace } = createDshContext({ services: {} });
    const get = ctx.get as (name: string) => { subscribe: () => void };
    expect(() => get("list").subscribe()).not.toThrow();
    expect(trace.stubbed.some((path) => path.startsWith("get"))).toBe(true);
  });
});

describe("applyDshClient", () => {
  it("awaits an async apply", async () => {
    const result = await applyDshClient({ apply: async () => {} }, {});
    expect(result.ok).toBe(true);
  });

  it("reports a rejecting apply without propagating", async () => {
    const result = await applyDshClient(
      {
        apply: async () => {
          throw new Error("locale.subscribe is not a function");
        },
      },
      {},
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("locale.subscribe");
  });

  it("reports a missing apply", async () => {
    const result = await applyDshClient({}, {});
    expect(result).toMatchObject({ ok: false });
  });
});

describe("summarizeDshTrace", () => {
  it("says nothing was stubbed when every service exists", () => {
    expect(summarizeDshTrace({ used: ["locale", "slots"], stubbed: [] })).toContain("都有实现");
  });

  it("names what fell through to a stub", () => {
    // This is the line that goes into the compatibility report, so it has to be
    // specific — "does not work" helps nobody port anything.
    const text = summarizeDshTrace({ used: ["locale", "slots", "configForms"], stubbed: ["slots", "configForms"] });
    expect(text).toContain("2 处");
    expect(text).toContain("slots");
  });
});
describe("locale service", () => {
  const make = (locale: string) =>
    createDshLocaleService({
      locale: () => locale,
      onChange: () => () => {},
      dictionary: (l) => (l === "zh-CN" ? { hello: "你好" } : { hello: "hello" }),
    });

  it("answers every spelling of the read the market uses", () => {
    // Plugins were written against different dsh versions and use
    // getLocale / locale() interchangeably.
    const service = make("zh-CN");
    expect((service.getLocale as () => string)()).toBe("zh-CN");
    expect((service.locale as () => string)()).toBe("zh-CN");
  });

  it("returns the dictionary entry and falls back to the key", () => {
    const service = make("zh-CN");
    expect((service.t as (k: string) => string)("hello")).toBe("你好");
    expect((service.t as (k: string) => string)("missing")).toBe("missing");
  });

  it("binds a translator to one locale", () => {
    const service = make("en");
    const bound = (service.bind as (l: string) => (k: string) => string)("zh-CN");
    expect(bound("hello")).toBe("你好");
  });
});

describe("effect service", () => {
  it("runs the effect and calls its cleanup on dispose", () => {
    const effects = createDshEffectService();
    const cleanup = vi.fn();
    effects.effect(() => cleanup);
    effects.disposeAll();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("survives an effect that throws", () => {
    // One failing registration must not abort the plugin's apply.
    const effects = createDshEffectService();
    expect(() => effects.effect(() => { throw new Error("boom"); })).not.toThrow();
  });

  it("disposes once, not twice", () => {
    const effects = createDshEffectService();
    const cleanup = vi.fn();
    effects.effect(() => cleanup);
    effects.disposeAll();
    effects.disposeAll();
    expect(cleanup).toHaveBeenCalledOnce();
  });
});

describe("theme service", () => {
  it("reports the active appearance", () => {
    const service = createDshThemeService({ appearance: () => "dark", onChange: () => () => {} });
    // Mirrors the real access path: getTheme().active.colorScheme.
    const theme = (service.getTheme as () => { active: { colorScheme: string } })();
    expect(theme.active.colorScheme).toBe("dark");
  });
});

describe("configForms service", () => {
  const makeStore = () => {
    const data = new Map<string, { value: Record<string, unknown>; revision: number }>();
    const service = createDshConfigFormsService({
      read: (name) => data.get(name),
      write: (name, value) => {
        const revision = (data.get(name)?.revision ?? 0) + 1;
        data.set(name, { value, revision });
        return revision;
      },
    });
    return { service, data };
  };

  it("reads an empty document before anything is written", () => {
    const { service } = makeStore();
    const store = (service.get as (n: string) => { getSnapshot: () => { value: object } })("demo");
    expect(store.getSnapshot().value).toEqual({});
  });

  it("applies a set operation at a path", () => {
    // Verbatim shape: mutate([{ op: "set", path: ["ledger"], value }])
    const { service, data } = makeStore();
    const store = (service.get as (n: string) => {
      mutate: (ops: unknown, rev?: number) => boolean;
      getSnapshot: () => { value: Record<string, unknown> };
    })("demo");
    expect(store.mutate([{ op: "set", path: ["ledger"], value: 42 }])).toBe(true);
    expect(data.get("demo")?.value).toEqual({ ledger: 42 });
  });

  it("writes into a nested path", () => {
    const { service, data } = makeStore();
    const store = (service.get as (n: string) => { mutate: (o: unknown) => boolean })("demo");
    store.mutate([{ op: "set", path: ["a", "b"], value: 1 }]);
    expect(data.get("demo")?.value).toEqual({ a: { b: 1 } });
  });

  it("rejects a stale revision instead of clobbering", () => {
    // Two writers must not silently overwrite each other; plugins branch on
    // the boolean, so it has to be false rather than a throw.
    const { service } = makeStore();
    const store = (service.get as (n: string) => {
      mutate: (o: unknown, rev?: number) => boolean;
    })("demo");
    store.mutate([{ op: "set", path: ["x"], value: 1 }]); // revision -> 1
    expect(store.mutate([{ op: "set", path: ["x"], value: 2 }], 99)).toBe(false);
    expect(store.mutate([{ op: "set", path: ["x"], value: 2 }], 1)).toBe(true);
  });

  it("notifies subscribers", () => {
    const { service } = makeStore();
    const store = (service.get as (n: string) => {
      subscribe: (fn: () => void) => () => void;
      mutate: (o: unknown) => boolean;
    })("demo");
    const listener = vi.fn();
    store.subscribe(listener);
    store.mutate([{ op: "set", path: ["x"], value: 1 }]);
    expect(listener).toHaveBeenCalled();
  });

  it("ignores an operation it does not understand", () => {
    const { service, data } = makeStore();
    const store = (service.get as (n: string) => { mutate: (o: unknown) => boolean })("demo");
    store.mutate([{ op: "delete", path: ["x"] }]);
    expect(data.get("demo")?.value).toEqual({});
  });
});

describe("sessions service", () => {
  const make = () =>
    createDshSessionsService({
      list: () => [
        { id: "s1", title: "一" },
        { id: "s2", title: "二", running: true },
      ],
      subscribe: () => () => {},
    });

  it("exposes ids the way plugins read them", () => {
    // Observed path: sessions.list.getSnapshot().ids
    const service = make();
    const list = service.list as { getSnapshot: () => { ids: string[] } };
    expect(list.getSnapshot().ids).toEqual(["s1", "s2"]);
  });

  it("gives items from the same read as ids", () => {
    // Two shapes are offered; they must not be able to disagree.
    const service = make();
    const list = service.list as {
      getSnapshot: () => { ids: string[]; items: { id: string }[] };
    };
    const snap = list.getSnapshot();
    expect(snap.items.map((item) => item.id)).toEqual(snap.ids);
  });

  it("is read-only", () => {
    // A plugin silently switching sessions would be a much worse surprise than
    // a missing feature, so no write path is exposed.
    const service = make();
    expect("create" in service).toBe(false);
    expect("setActive" in service).toBe(false);
  });
});

describe("events service", () => {
  it("accepts a name it knows", () => {
    const subscribe = vi.fn(() => () => {});
    const service = createDshEventsService({ subscribe });
    (service.on as (n: string, l: () => void) => void)("theme/change", () => {});
    expect(subscribe).toHaveBeenCalledWith("theme/change", expect.any(Function));
  });

  it("accepts an unknown name without throwing", () => {
    // A listener we never raise leaves the plugin degraded but alive; throwing
    // during apply would take the whole plugin down for a missing notification.
    const service = createDshEventsService({ subscribe: () => () => {} });
    expect(() =>
      (service.on as (n: string, l: () => void) => void)("something/else", () => {}),
    ).not.toThrow();
  });
});

describe("browser-shaped globals", () => {
  it("works when `window` is a getter with no setter", () => {
    // Exactly what a browser does: window === globalThis, exposed through a
    // non-configurable getter. Restoring it after the load used to assign to it
    // and throw "Cannot set property window of #<Window> which has only a
    // getter" — which killed every plugin at mount time while the Node tests
    // passed, because Node simply has no `window` to assign to.
    const scope = globalThis as unknown as { window?: unknown };
    const had = "window" in scope;
    const previous = scope.window;
    Object.defineProperty(globalThis, "window", {
      get: () => globalThis,
      configurable: true,
      enumerable: false,
    });
    try {
      const seen: string[] = [];
      expect(() =>
        evaluateDshClient(bundle("demo", `exports.apply = () => {};`), {
          resolve: () => ({}),
          onModule: (id) => seen.push(id),
        }),
      ).not.toThrow();
      expect(seen).toEqual(["demo"]);
    } finally {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- restoring the test harness
      delete (globalThis as any).window;
      if (had) scope.window = previous;
    }
  });
});

describe("configForms snapshot stability", () => {
  it("returns the same reference while nothing changes", () => {
    // React's useSyncExternalStore compares by identity: a fresh object per call
    // makes every render look like a change and loops until #185.
    const service = createDshConfigFormsService({
      read: () => undefined,
      write: () => 1,
    });
    const store = (service.get as (n: string) => { getSnapshot: () => unknown })("demo");
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("gives a new reference only after a write", () => {
    let stored: { value: Record<string, unknown>; revision: number } | undefined;
    const service = createDshConfigFormsService({
      read: () => stored,
      write: (_n, value) => {
        stored = { value, revision: (stored?.revision ?? 0) + 1 };
        return stored.revision;
      },
    });
    const store = (service.get as (n: string) => {
      getSnapshot: () => unknown;
      mutate: (ops: unknown) => boolean;
    })("demo");
    const before = store.getSnapshot();
    store.mutate([{ op: "set", path: ["x"], value: 1 }]);
    expect(store.getSnapshot()).not.toBe(before);
  });
});
