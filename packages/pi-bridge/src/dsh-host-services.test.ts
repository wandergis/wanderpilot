import { describe, expect, it } from "vitest";
import {
  createDshCredentialsService,
  createDshSettingsService,
  createDshSystemPromptService,
} from "./dsh-host-services";

describe("settings service", () => {
  const store = () => {
    const data: Record<string, Record<string, unknown>> = {};
    const service = createDshSettingsService({
      read: () => data,
      write: (namespace, values) => {
        data[namespace] = values;
      },
    });
    return { data, service };
  };

  it("returns schema defaults before anything is saved", () => {
    // A plugin reads its settings during apply, before the user has opened the
    // settings page. Getting undefined there makes it write its own defaults
    // back over whatever was saved.
    const { service } = store();
    const settings = service.register("demo", {
      toJSON: () => ({ dict: { interval: 30, sound: true } }),
    });
    expect(settings.get()).toEqual({ interval: 30, sound: true });
  });

  it("lets a saved value win over the default", () => {
    const { data, service } = store();
    data.demo = { interval: 5 };
    const settings = service.register("demo", {
      toJSON: () => ({ dict: { interval: 30, sound: true } }),
    });
    expect(settings.get()).toEqual({ interval: 5, sound: true });
  });

  it("persists a write and tells subscribers", () => {
    const { data, service } = store();
    const settings = service.register("demo");
    let heard = 0;
    settings.subscribe(() => {
      heard += 1;
    });
    settings.set("interval", 12);
    expect(data.demo).toEqual({ interval: 12 });
    expect(heard).toBe(1);
  });

  it("keeps two plugins' settings apart", () => {
    // Both registering "config" must not see each other's values.
    const { service } = store();
    const a = service.register("plugin-a");
    const b = service.register("plugin-b");
    a.set("value", "from-a");
    expect(b.get()).toEqual({});
  });

  it("reads fresh values instead of a cached copy", () => {
    // The settings page and the plugin both write here; a cache would show the
    // second writer a stale document.
    const { data, service } = store();
    const settings = service.register("demo");
    settings.set("a", 1);
    data.demo = { a: 1, b: 2 };
    expect(settings.get()).toEqual({ a: 1, b: 2 });
  });

  it("survives a schema it cannot read defaults from", () => {
    const { service } = store();
    const settings = service.register("demo", {
      toJSON: () => {
        throw new Error("not a schema");
      },
    });
    expect(settings.get()).toEqual({});
  });
});

describe("credentials service", () => {
  it("resolves a name from the environment", async () => {
    const service = createDshCredentialsService({ env: { GITHUB_TOKEN: "abc" } });
    expect(await service.resolve("GITHUB_TOKEN")).toEqual({
      value: "abc",
      source: "environment",
    });
  });

  it("returns undefined for a name that is not set", async () => {
    const service = createDshCredentialsService({ env: {} });
    expect(await service.resolve("GITHUB_TOKEN")).toBeUndefined();
  });

  it("does not reach the workbench's own provider keys", async () => {
    // The distinction this service exists to keep: a plugin may read its own
    // token from the environment, and must not read the user's model API key.
    const service = createDshCredentialsService({ env: { SOME_OTHER: "x" } });
    expect(await service.resolve("BUILTIN_MODELS_API_KEY")).toBeUndefined();
    expect(await service.readRecord("builtin.models")).toBeUndefined();
  });

  it("ignores an empty or malformed name", async () => {
    const service = createDshCredentialsService({ env: { "": "x" } });
    expect(await service.resolve("")).toBeUndefined();
    expect(await service.resolve(undefined as unknown as string)).toBeUndefined();
  });
});

describe("systemPrompt service", () => {
  it("collects contributions in registration order", () => {
    const service = createDshSystemPromptService();
    service.register({ id: "a", text: () => "first" });
    service.register({ id: "b", text: () => "second" });
    expect(service.collect()).toEqual(["first", "second"]);
  });

  it("drops a contribution when its disposer runs", () => {
    const service = createDshSystemPromptService();
    const dispose = service.register({ id: "a", text: () => "gone soon" });
    dispose();
    expect(service.collect()).toEqual([]);
  });

  it("skips a contribution that throws instead of failing the turn", () => {
    const service = createDshSystemPromptService();
    service.register({
      id: "bad",
      text: () => {
        throw new Error("boom");
      },
    });
    service.register({ id: "good", text: () => "kept" });
    expect(service.collect()).toEqual(["kept"]);
  });

  it("skips an empty contribution", () => {
    const service = createDshSystemPromptService();
    service.register({ id: "blank", text: () => "   " });
    expect(service.collect()).toEqual([]);
  });
});