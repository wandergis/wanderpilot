import { describe, expect, it, vi } from "vitest";
import { createDshHostContext } from "./dsh-host-context";

describe("host context", () => {
  it("omits a service it was not given instead of faking one", () => {
    // The whole point: a plugin guards with `typeof ctx.webServer?.register`.
    // A stub here makes it take the success path and silently do nothing.
    const { ctx } = createDshHostContext({});
    expect(ctx.webServer).toBeUndefined();
    expect(ctx.get("webServer")).toBeUndefined();
  });

  it("reports which services it actually provides", () => {
    const { provided } = createDshHostContext({
      webServer: {
        register: () => () => {},
        port: () => 0,
        baseUrl: () => "",
        close: async () => {},
        routes: () => [],
      },
    });
    expect(provided()).toEqual(["webServer"]);
  });

  it("runs effect disposers newest first", () => {
    // Cleanup order matters when one effect built on another; dsh runs them in
    // reverse registration order and plugins rely on that.
    const { ctx, dispose } = createDshHostContext({});
    const order: string[] = [];
    ctx.effect(() => () => order.push("first"));
    ctx.effect(() => () => order.push("second"));
    dispose();
    expect(order).toEqual(["second", "first"]);
  });

  it("accepts an object with a dispose method as an effect result", () => {
    const { ctx, dispose } = createDshHostContext({});
    const spy = vi.fn();
    ctx.effect(() => ({ dispose: spy }));
    dispose();
    expect(spy).toHaveBeenCalledOnce();
  });

  it("returns the effect body's value unchanged", () => {
    // Some plugins do `const store = ctx.effect(() => createStore())`.
    const { ctx } = createDshHostContext({});
    expect(ctx.effect(() => 42 as unknown)).toBe(42);
  });

  it("fires dispose listeners before effect disposers", () => {
    // A plugin that registered a route *and* a dispose listener expects the
    // listener to run while its routes still exist.
    const { ctx, dispose } = createDshHostContext({});
    const order: string[] = [];
    ctx.on("dispose", () => order.push("listener"));
    ctx.effect(() => () => order.push("effect"));
    dispose();
    expect(order).toEqual(["listener", "effect"]);
  });

  it("keeps going when one plugin's teardown throws", () => {
    const { ctx, dispose } = createDshHostContext({});
    const reached: string[] = [];
    ctx.on("dispose", () => {
      throw new Error("teardown exploded");
    });
    ctx.on("dispose", () => reached.push("second listener"));
    expect(() => dispose()).not.toThrow();
    expect(reached).toEqual(["second listener"]);
  });

  it("ignores an event other than dispose", () => {
    const { ctx } = createDshHostContext({});
    const unsubscribe = ctx.on("something" as "dispose", () => {});
    expect(typeof unsubscribe).toBe("function");
  });
});