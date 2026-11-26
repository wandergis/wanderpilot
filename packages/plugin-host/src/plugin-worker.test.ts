import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { tempDir } from "./test-temp";
import { PluginHost, type HostServices } from "./plugin-host";
import type {
  PluginWorker,
  PluginWorkerFactoryOptions,
  PluginWorkerToolContext,
} from "./worker";
import type { AgentToolResult, CommandResult } from "@wanderpilot/plugin-api";

const root = resolve(import.meta.dirname, "..", "..", "..");
const cleanups: Array<() => Promise<void>> = [];

class FakeWorker implements PluginWorker {
  stopped = false;
  readonly rpcEvents: Array<{ event: string; payload: unknown }> = [];

  constructor(
    private readonly options: PluginWorkerFactoryOptions,
    private readonly deactivateImpl: () => Promise<void>,
  ) {}

  async activate(): Promise<void> {
    await this.options.bridge.call(["rpc", "handle"], ["demo.rpc"]);
    await this.options.bridge.call(["exports", "provide"], [
      "demo.value",
      { from: "worker" },
    ]);
    await this.options.bridge.call(["agent", "registerTool"], [
      {
        name: "worker_tool",
        label: "Worker tool",
        description: "Runs in a worker",
        parameters: { type: "object", properties: {} },
      },
    ]);
    await this.options.bridge.call(["agent", "registerProvider"], [
      {
        id: "worker-provider",
        name: "Worker provider",
        baseUrl: "http://127.0.0.1:1/v1",
        api: "openai-completions",
        models: [{ id: "worker-model", name: "Worker model" }],
      },
    ]);
  }

  async invokeCommand(id: string, args?: string): Promise<CommandResult> {
    return { data: { id, args } };
  }

  async invokeTool(
    name: string,
    input: Record<string, unknown>,
    _context: PluginWorkerToolContext,
  ): Promise<AgentToolResult> {
    return { text: `worker:${name}:${String(input.value ?? "")}` };
  }

  async deactivate(): Promise<void> {
    await this.deactivateImpl();
  }

  async stop(): Promise<void> {
    this.stopped = true;
  }

  async invokeRpc(channel: string, payload?: unknown, caller?: string): Promise<unknown> {
    const exported = await this.options.bridge.call(["exports", "consume"], [
      "core.demo",
      "core.value",
    ]);
    return { channel, payload, caller, exported };
  }

  async emitRpc(event: string, payload?: unknown): Promise<void> {
    this.rpcEvents.push({ event, payload });
  }

  call(path: string[], args: unknown[]): Promise<unknown> | unknown {
    return this.options.bridge.call(path, args);
  }
}

async function fixture() {
  const temp = await tempDir(root, "plugin-worker-test-");
  const builtinDir = join(temp, "builtin");
  const userDir = join(temp, "user");
  await mkdir(join(builtinDir, "core"), { recursive: true });
  await writeFile(
    join(builtinDir, "core", "plugin.json"),
    JSON.stringify({
      id: "core.demo",
      name: "Core",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "fixture",
      main: "main.mjs",
      contributes: { commands: [{ id: "core.ping", title: "Core ping" }] },
    }),
  );
  await writeFile(
    join(builtinDir, "core", "main.mjs"),
    'export function activate(ctx) { ctx.exports.provide("core.value", { from: "core" }); }\n',
  );

  await mkdir(join(userDir, "user"), { recursive: true });
  await writeFile(
    join(userDir, "user", "plugin.json"),
    JSON.stringify({
      id: "user.demo",
      name: "User",
      version: "0.1.0",
      apiVersion: "1.0",
      description: "fixture",
      main: "main.mjs",
      contributes: { commands: [{ id: "user.ping", title: "User ping" }] },
    }),
  );
  await writeFile(join(userDir, "user", "main.mjs"), "export function activate() {}\n");

  const toasts: string[] = [];
  const secrets = new Map<string, string>();
  let deactivateImpl = async () => {};
  let worker: FakeWorker | undefined;
  const host = new PluginHost({
    builtinDir,
    userDir,
    statePath: join(temp, "state.json"),
    cwd: temp,
    deactivateTimeoutMs: 30,
    createWorker: (options) => {
      worker = new FakeWorker(options, () => deactivateImpl());
      return worker;
    },
    services: {
      notify: (message: string) => toasts.push(message),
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
            .map((entry) => entry.split("\0")[1]),
      },
    } as unknown as HostServices,
  });
  host.on("toast", ({ message }) => toasts.push(message));
  await host.initialize();
  cleanups.push(async () => {
    await host.destroy();
    await rm(temp, { recursive: true, force: true });
  });
  return {
    host,
    toasts,
    secrets,
    get worker() {
      return worker;
    },
    setDeactivate(fn: () => Promise<void>) {
      deactivateImpl = fn;
    },
  };
}

afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

describe("PluginHost worker isolation", () => {
  it("routes installed plugin commands, tools and providers through the worker", async () => {
    const { host } = await fixture();
    const snapshot = host.list().find((plugin) => plugin.id === "user.demo");
    expect(snapshot?.status).toBe("active");
    expect(snapshot?.contributions.tools).toEqual(["worker_tool"]);
    expect(snapshot?.contributions.providers).toEqual(["worker-provider"]);

    await expect(host.invokeCommand("user.ping", "hello")).resolves.toEqual({
      data: { id: "user.ping", args: "hello" },
    });
    const tool = host
      .getAgentContributions()
      .tools.find((entry) => entry.pluginId === "user.demo")?.tool;
    await expect(tool?.execute({ value: "42" }, { cwd: "/tmp", pluginId: "user.demo" })).resolves.toEqual({
      text: "worker:worker_tool:42",
    });
  });

  /**
   * A tool captured before a reload must fail, not hang.
   *
   * The old `execute` closed over the worker from its own activation and checked
   * only for `undefined`, so after a reload it posted into a killed worker and the
   * promise never settled — the turn looked stuck and the stop button did nothing,
   * because the queued reload also waited for an `agent_end` that never came.
   */
  it("fails a tool that outlived its plugin reload", async () => {
    const { host } = await fixture();
    const stale = host
      .getAgentContributions()
      .tools.find((entry) => entry.pluginId === "user.demo")?.tool;
    expect(stale).toBeDefined();

    await host.reload("user.demo");

    await expect(
      stale!.execute({ value: "1" }, { cwd: "/tmp", pluginId: "user.demo" }),
    ).rejects.toThrow(/reloaded/);

    // And the plugin works again through its new tool.
    const fresh = host
      .getAgentContributions()
      .tools.find((entry) => entry.pluginId === "user.demo")?.tool;
    await expect(
      fresh!.execute({ value: "2" }, { cwd: "/tmp", pluginId: "user.demo" }),
    ).resolves.toEqual({ text: "worker:worker_tool:2" });
  });

  it("auto-disables an installed plugin after repeated UI failures", async () => {
    const { host, toasts } = await fixture();
    host.reportError("user.demo", "boom one");
    host.reportError("user.demo", "boom two");
    host.reportError("user.demo", "boom three");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(host.list().find((plugin) => plugin.id === "user.demo")?.status).toBe("disabled");
    expect(toasts.some((message) => message.includes("disabled after repeated errors"))).toBe(true);
  });

  it("does not auto-disable a builtin plugin from UI failures", async () => {
    const { host } = await fixture();
    host.reportError("core.demo", "boom one");
    host.reportError("core.demo", "boom two");
    host.reportError("core.demo", "boom three");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(host.list().find((plugin) => plugin.id === "core.demo")?.status).toBe("active");
  });

  it("times out a stuck deactivate and still drops the worker", async () => {
    const { host, setDeactivate, worker } = await fixture();
    setDeactivate(() => new Promise(() => {}));
    await host.setEnabled("user.demo", false);
    expect(worker?.stopped).toBe(true);
    expect(host.list().find((plugin) => plugin.id === "user.demo")?.status).toBe("disabled");
  });

  it("routes worker secret calls with the installed plugin namespace", async () => {
    const { worker, secrets } = await fixture();
    expect(worker).toBeDefined();
    await worker!.call(["secrets", "set"], ["token", "abc"]);
    expect(secrets.get("user.demo\0token")).toBe("abc");
    await expect(worker!.call(["secrets", "get"], ["token"])).resolves.toBe("abc");
    await expect(worker!.call(["secrets", "keys"], [])).resolves.toEqual(["token"]);
    await expect(worker!.call(["settings", "get"], [])).resolves.toEqual({});
    await expect(worker!.call(["settings", "set"], [{ nope: 1 }])).rejects.toThrow(
      /does not declare configuration/,
    );
  });

  it("routes worker RPC, events and exports", async () => {
    const { host, worker } = await fixture();
    await expect(
      host.invokeRpc("user.demo", "demo.rpc", { value: 1 }, "core.demo"),
    ).resolves.toEqual({
      channel: "demo.rpc",
      payload: { value: 1 },
      caller: "core.demo",
      exported: { from: "core" },
    });
    host.emitRpc("user.demo", "tick", { n: 2 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(worker?.rpcEvents).toEqual([{ event: "tick", payload: { n: 2 } }]);
    expect(host.consumeExport("user.demo", "demo.value")).toEqual({ from: "worker" });
    expect(host.exportIds("user.demo")).toEqual(["demo.value"]);
  });
});
