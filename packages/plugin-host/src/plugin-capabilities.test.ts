import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PluginHost, type HostServices } from "./plugin-host";

const root = resolve(import.meta.dirname, "..", "..", "..");
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

async function setup() {
  const temp = await mkdtemp(join(root, ".workbench", "plugin-capabilities-"));
  const builtinDir = join(temp, "builtin");
  const userDir = join(temp, "user");
  const pluginDir = join(builtinDir, "lazy");
  await mkdir(pluginDir, { recursive: true });
  await writeFile(
    join(pluginDir, "plugin.json"),
    JSON.stringify({
      id: "lazy.demo",
      name: "Lazy demo",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "fixture",
      main: "main.mjs",
      capabilities: ["secrets", "agent"],
      activationEvents: ["onCommand:lazy.run", "workspaceContains:trigger.txt"],
      contributes: {
        commands: [{ id: "lazy.run", title: "Run lazy" }],
        configuration: {
          title: "Lazy",
          properties: {
            threshold: { type: "number", default: 3, minimum: 1, maximum: 10 },
            label: { type: "string", default: "hi" },
            mode: {
              type: "string",
              enum: ["a", "b"],
              default: "a",
              scope: "workspace",
            },
          },
        },
      },
    }),
  );
  await writeFile(
    join(pluginDir, "main.mjs"),
    `
export function activate(ctx) {
  ctx.commands.handle("lazy.run", async () => {
    await ctx.secrets.set("token", "s3cret");
    const token = await ctx.secrets.get("token");
    const keys = await ctx.secrets.keys();
    await ctx.settings.set({ threshold: 9 });
    const settings = await ctx.settings.get();
    return { data: { token, keys, settings } };
  });
}
`,
  );

  const secrets = new Map<string, string>();
  const host = new PluginHost({
    builtinDir,
    userDir,
    statePath: join(temp, "state.json"),
    cwd: temp,
    services: {
      notify: () => {},
      showOverlay: () => {},
      closeOverlay: () => {},
      secrets: {
        read: (pluginId: string, key: string) => secrets.get(`${pluginId}\0${key}`),
        write: (pluginId: string, key: string, value: string) => {
          secrets.set(`${pluginId}\0${key}`, value);
        },
        remove: (pluginId: string, key: string) => {
          secrets.delete(`${pluginId}\0${key}`);
        },
        keys: (pluginId: string) =>
          [...secrets.keys()]
            .filter((entry) => entry.startsWith(`${pluginId}\0`))
            .map((entry) => entry.split("\0")[1])
            .toSorted(),
      },
    } as unknown as HostServices,
  });
  await host.initialize();
  cleanups.push(async () => {
    await host.destroy();
    await rm(temp, { recursive: true, force: true });
  });
  return { host, temp, secrets };
}

describe("plugin activation events", () => {
  it("keeps a lazy plugin inactive until its command runs", async () => {
    const { host, secrets } = await setup();
    const before = host.list().find((plugin) => plugin.id === "lazy.demo");
    expect(before?.status).toBe("inactive");
    expect(before?.activationEvents).toEqual([
      "onCommand:lazy.run",
      "workspaceContains:trigger.txt",
    ]);
    expect(host.commands().map((command) => command.id)).toContain("lazy.run");

    const result = (await host.invokeCommand("lazy.run")) as {
      data: { token: string; keys: string[]; settings: Record<string, unknown> };
    };
    expect(result.data.token).toBe("s3cret");
    expect(result.data.keys).toEqual(["token"]);
    expect(result.data.settings.threshold).toBe(9);
    expect(host.list().find((plugin) => plugin.id === "lazy.demo")?.status).toBe("active");
    expect(secrets.get("lazy.demo\0token")).toBe("s3cret");
    expect(secrets.get("other\0token")).toBeUndefined();
  });

  it("activates a workspaceContains plugin when the workspace matches", async () => {
    const temp = await mkdtemp(join(root, ".workbench", "plugin-workspace-"));
    await writeFile(join(temp, "trigger.txt"), "go\n");
    const builtinDir = join(temp, "builtin");
    const pluginDir = join(builtinDir, "ws");
    await mkdir(pluginDir, { recursive: true });
    await writeFile(
      join(pluginDir, "plugin.json"),
      JSON.stringify({
        id: "ws.demo",
        name: "Workspace demo",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "fixture",
        main: "main.mjs",
        activationEvents: ["workspaceContains:trigger.txt"],
        contributes: { commands: [{ id: "ws.ping", title: "Ping" }] },
      }),
    );
    await writeFile(
      join(pluginDir, "main.mjs"),
      "export function activate(ctx) { ctx.commands.handle('ws.ping', () => ({ refresh: true })); }\n",
    );
    const host = new PluginHost({
      builtinDir,
      userDir: join(temp, "user"),
      statePath: join(temp, "state.json"),
      cwd: temp,
      services: {
        notify: () => {},
        showOverlay: () => {},
        closeOverlay: () => {},
        secrets: {
          read: () => undefined,
          write: () => {},
          remove: () => {},
          keys: () => [],
        },
      } as unknown as HostServices,
    });
    cleanups.push(async () => {
      await host.destroy();
      await rm(temp, { recursive: true, force: true });
    });
    await host.initialize();
    expect(host.list().find((plugin) => plugin.id === "ws.demo")?.status).toBe("active");
    expect(await host.invokeCommand("ws.ping")).toEqual({ refresh: true });
  });
});

describe("plugin configuration", () => {
  it("merges defaults, global values and workspace overrides", async () => {
    const { host, temp } = await setup();
    expect(host.getPluginSettings("lazy.demo")).toEqual({
      threshold: 3,
      label: "hi",
      mode: "a",
    });

    await host.setPluginSettings("lazy.demo", { threshold: 7, mode: "b" });
    expect(host.getPluginSettings("lazy.demo")).toEqual({
      threshold: 7,
      label: "hi",
      mode: "b",
    });

    host.setCwd(join(temp, "elsewhere"));
    expect(host.getPluginSettings("lazy.demo").mode).toBe("a");
    expect(host.getPluginSettings("lazy.demo").threshold).toBe(7);
  });

  it("rejects unknown keys and out-of-range values", async () => {
    const { host } = await setup();
    await expect(host.setPluginSettings("lazy.demo", { nope: true })).rejects.toThrow(
      /Unknown setting/,
    );
    await expect(host.setPluginSettings("lazy.demo", { threshold: 99 })).rejects.toThrow(
      /Invalid value/,
    );
  });
});

async function hostWith(
  plugins: Array<{ dir: string; manifest: Record<string, unknown>; main: string }>,
  options: { appVersion?: string } = {},
) {
  const temp = await mkdtemp(join(root, ".workbench", "plugin-contract-"));
  const builtinDir = join(temp, "builtin");
  for (const plugin of plugins) {
    const dir = join(builtinDir, plugin.dir);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "plugin.json"), JSON.stringify(plugin.manifest));
    await writeFile(join(dir, "main.mjs"), plugin.main);
  }
  const host = new PluginHost({
    builtinDir,
    userDir: join(temp, "user"),
    statePath: join(temp, "state.json"),
    cwd: temp,
    appVersion: options.appVersion,
    services: {
      notify: () => {},
      showOverlay: () => {},
      closeOverlay: () => {},
      secrets: {
        read: () => undefined,
        write: () => {},
        remove: () => {},
        keys: () => [],
      },
    } as unknown as HostServices,
  });
  cleanups.push(async () => {
    await host.destroy();
    await rm(temp, { recursive: true, force: true });
  });
  await host.initialize();
  return host;
}

describe("plugin contracts", () => {
  it("activates extension dependencies before the dependent plugin", async () => {
    const host = await hostWith([
      {
        dir: "base",
        manifest: {
          id: "base.demo",
          name: "Base",
          version: "0.1.0",
          apiVersion: "1.0",
          description: "base",
          main: "main.mjs",
          activationEvents: ["onStartup"],
          contributes: { commands: [] },
        },
        main:
          'export function activate(ctx) { ctx.exports.provide("base.value", { answer: 7 }); }\n',
      },
      {
        dir: "leaf",
        manifest: {
          id: "leaf.demo",
          name: "Leaf",
          version: "0.1.0",
          apiVersion: "1.0",
          description: "leaf",
          main: "main.mjs",
          activationEvents: ["onCommand:leaf.run"],
          extensionDependencies: ["base.demo"],
          contributes: { commands: [{ id: "leaf.run", title: "Leaf run" }] },
        },
        main: `export function activate(ctx) {
  ctx.commands.handle("leaf.run", () => ({
    data: ctx.exports.consume("base.demo", "base.value"),
  }));
}
`,
      },
    ]);
    expect(host.list().find((plugin) => plugin.id === "base.demo")?.status).toBe("active");
    expect(host.list().find((plugin) => plugin.id === "leaf.demo")?.status).toBe("inactive");
    await expect(host.invokeCommand("leaf.run")).resolves.toEqual({
      data: { answer: 7 },
    });
    expect(host.list().find((plugin) => plugin.id === "leaf.demo")?.status).toBe("active");
  });

  it("fails activation with a missing dependency", async () => {
    const host = await hostWith([
      {
        dir: "leaf",
        manifest: {
          id: "leaf.demo",
          name: "Leaf",
          version: "0.1.0",
          apiVersion: "1.0",
          description: "leaf",
          main: "main.mjs",
          extensionDependencies: ["missing.demo"],
          contributes: { commands: [] },
        },
        main: "export function activate() {}\n",
      },
    ]);
    const plugin = host.list().find((entry) => entry.id === "leaf.demo");
    expect(plugin?.status).toBe("error");
    expect(plugin?.error).toContain("Missing extension dependency");
  });

  it("rejects plugins whose engines range excludes the app version", async () => {
    const host = await hostWith(
      [
        {
          dir: "future",
          manifest: {
            id: "future.demo",
            name: "Future",
            version: "0.1.0",
            apiVersion: "1.0",
            description: "future",
            main: "main.mjs",
            engines: { workbench: "^9.0.0" },
            contributes: { commands: [] },
          },
          main: "export function activate() {}\n",
        },
      ],
      { appVersion: "1.4.0" },
    );
    const plugin = host.list().find((entry) => entry.id === "future.demo");
    expect(plugin?.status).toBe("error");
    expect(plugin?.error).toContain("Requires workbench ^9.0.0");
  });
});
