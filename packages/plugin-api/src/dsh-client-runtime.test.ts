import { describe, expect, it, vi } from "vitest";
import {
  applyDshClient,
  createDshContext,
  createDshEffectService,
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
    expect((service.getTheme as () => { colorScheme: string })().colorScheme).toBe("dark");
  });
});
