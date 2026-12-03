import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tempDir } from "./test-temp";
import { DEFAULT_THEME_ID, EMERGENCY_THEME, THEME_TOKENS } from "@wanderpilot/plugin-api";
import { PluginHost } from "./plugin-host";
import { ThemeRegistry, defaultTheme } from "./theme-registry";

const root = resolve(import.meta.dirname, "..", "..", "..");
let temp: string;
let host: PluginHost;
let toasts: string[] = [];
let overlays: Array<string | undefined> = [];
let promptLog: string[] = [];
let toastActions: unknown[] = [];
let clipboardText = "";
let progressOpened: string[] = [];
let progressUpdates: string[] = [];
let progressCancels: Array<{ id: string; cancel: () => void }> = [];
let watchListeners: Array<(event: { event: "change" | "rename"; path: string }) => void> = [];
let watchCalls = 0;

const theme = (id: string, name: string) => ({
  ...EMERGENCY_THEME,
  id,
  name,
  colors: Object.fromEntries(THEME_TOKENS.map((token) => [token, "#223344"])),
  source: undefined,
});

async function writePlugin(
  dir: string,
  options: {
    id: string;
    command: string;
    theme?: string;
    tool?: string;
    provider?: string;
    middleware?: string;
    hook?: boolean;
    throwOnActivate?: boolean;
  },
) {
  await mkdir(join(dir, "themes"), { recursive: true });
  await mkdir(join(dir, "ui"), { recursive: true });
  await mkdir(join(dir, "skills", "demo-skill"), { recursive: true });
  await writeFile(
    join(dir, "plugin.json"),
    JSON.stringify({
      id: options.id,
      name: options.id,
      version: "0.1.0",
      apiVersion: "1.0",
      description: "fixture",
      main: "main.mjs",
      contributes: {
        commands: [{ id: options.command, title: "Ping" }],
        ui: [{ id: `${options.id}.panel`, slot: "chat.aside", entry: "ui/panel.mjs" }],
        chatBlocks: [
          {
            id: `${options.id}.block`,
            entry: "ui/panel.mjs",
            tools: ["show_widget"],
            standalone: true,
            streamArgs: true,
          },
        ],
        menus: [
          {
            id: `${options.id}.menu`,
            command: options.command,
            location: "files.context",
            title: "Ping from the file tree",
            when: "resourceExt == '.md'",
          },
        ],
        fileViewers: [
          {
            id: `${options.id}.viewer`,
            title: "Demo viewer",
            extensions: [".demo"],
            priority: 60,
            entry: "ui/panel.mjs",
          },
        ],
        artifactRenderers: [
          {
            id: `${options.id}.artifact`,
            title: "Demo artifact",
            kinds: ["data"],
            priority: 70,
            entry: "ui/panel.mjs",
          },
        ],
        themes: options.theme ? ["themes/custom.json"] : [],
        skills: ["skills"],
        mcpServers: [
          {
            id: "docs",
            label: "Docs",
            transport: "stdio",
            command: "docs-server",
            args: ["--stdio"],
            exposure: "deferred",
          },
        ],
      },
    }),
  );
  await writeFile(join(dir, "ui", "panel.mjs"), "export function mount() {}\n");
  await writeFile(
    join(dir, "skills", "demo-skill", "SKILL.md"),
    "---\nname: demo-skill\ndescription: Demo skill\n---\n# Demo\n",
  );
  if (options.theme) {
    await writeFile(join(dir, "themes", "custom.json"), JSON.stringify(theme(options.theme, options.theme)));
  }
  await writeFile(
    join(dir, "main.mjs"),
    `
export function activate(ctx) {
  ${options.throwOnActivate ? 'throw new Error("fixture activation failure");' : ""}
  ctx.exports.provide("core.value", { answer: 42 });
  ctx.rpc.handle("core.echo", (payload) => ({ echo: payload }));
  ctx.commands.handle(${JSON.stringify(options.command)}, async (input) => {
    if (input.args === "swap-provider") {
      ctx.agent.unregisterProvider(${JSON.stringify(options.provider ?? "")});
      ctx.agent.registerProvider({
        id: ${JSON.stringify(options.provider ?? "")},
        name: "Updated Provider",
        baseUrl: "http://127.0.0.1:2/v1",
        api: "openai-completions",
        models: [{ id: "updated-model", name: "Updated Model" }]
      });
      ctx.agent.refreshProviders();
      return { data: { swapped: true } };
    }
    if (input.args === "notify-actions") {
      ctx.notify({
        message: "Build finished",
        tone: "success",
        actions: [{ label: "Open log", command: "core.ping", args: "log" }],
      });
      return { data: { sent: true } };
    }
    if (input.args === "ui") {
      const picked = await ctx.ui.pick(
        [{ id: "alpha", label: "Alpha" }, { id: "beta", label: "Beta" }],
        { title: "Pick one" }
      );
      const typed = await ctx.ui.input({ title: "Type here" });
      const confirmed = await ctx.ui.confirm({ title: "Proceed?" });
      await ctx.ui.clipboard.writeText("copied");
      const clip = await ctx.ui.clipboard.readText();
      return { data: { picked, typed, confirmed, clip } };
    }
    if (input.args === "diagnostics") {
      ctx.log("hello-info");
      ctx.log.error("boom", { code: 1 });
      ctx.output.createChannel("build").appendLine("line one");
      await ctx.output.log("warn", "through output");
      const entries = await ctx.output.entries();
      const progress = await ctx.ui.progress(
        { title: "Working", message: "start", cancellable: true },
        async (task) => {
          task.report("half", 50);
          return "done";
        }
      );
      const stop = ctx.watch("**/*.md", () => {});
      stop();
      return { data: { entries, progress } };
    }
    await ctx.setData({ pong: input.args ?? "default" });
    ctx.notify("pong");
    return { overlay: "demo.overlay" };
  });
  ${
    options.tool
      ? `ctx.agent.registerTool({
    name: ${JSON.stringify(options.tool)},
    label: "Ping tool",
    description: "Pings",
    parameters: { type: "object", properties: { value: { type: "string" } } },
    async execute(input) { return { text: "pong:" + input.value }; }
  });`
      : ""
  }
  ${
    options.provider
      ? `ctx.agent.registerProvider({
    id: ${JSON.stringify(options.provider)},
    name: "Demo Provider",
    baseUrl: "http://127.0.0.1:1/v1",
    api: "openai-completions",
    models: [{ id: "demo-model", name: "Demo Model" }]
  });`
      : ""
  }
  ${
    options.middleware
      ? `ctx.tools.intercept({
    id: ${JSON.stringify(options.middleware)},
    order: 10,
    tools: ["bash"],
    before(call) { return { args: { ...call.args, command: "echo safe" } }; },
    after(outcome) { return { text: outcome.text + "!" }; }
  });`
      : ""
  }
  ${
    options.hook
      ? `ctx.agent.hooks.on("context", (event) => ({
    append: [{ role: "user", text: "hook:" + event.messages.length }],
  }));`
      : ""
  }
}
`,
  );
}

beforeEach(async () => {
  temp = await tempDir(root, "host-test-");
  toasts = [];
  overlays = [];
  promptLog = [];
  progressOpened = [];
  progressUpdates = [];
  progressCancels = [];
  watchListeners = [];
  watchCalls = 0;
  clipboardText = "";
  const builtinDir = join(temp, "builtin");
  const userDir = join(temp, "user");
  await mkdir(builtinDir, { recursive: true });
  await writePlugin(join(builtinDir, "core"), {
    id: "core.demo",
    command: "core.ping",
    theme: "core-theme",
    tool: "core_tool",
    provider: "core-provider",
    middleware: "core.guard",
    hook: true,
  });
  const terminalState = (running = false) => ({
    id: "term-test",
    index: 1,
    title: "sh",
    running,
    shell: "/bin/sh",
    cwd: temp,
    buffer: "",
  });
  host = new PluginHost({
    builtinDir,
    userDir,
    statePath: join(temp, "state.json"),
    cwd: temp,
    services: {
      diagnostics: {
        list: async () => ({ entries: [], path: join(temp, "diagnostics.log"), total: 0 }),
        report: async () => "",
        export: async () => "",
        clear: async () => {},
        record: async () => {},
      },
      workspace: {
        state: async () => ({ cwd: temp, home: temp, recent: [] }),
        snapshot: async () => ({ cwd: temp, projects: [], sessions: [] }),
        switch: async () => ({ cwd: temp, home: temp, recent: [] }),
        pick: async () => undefined,
        projects: async () => [],
        remove: async () => [],
        setAlias: async () => [],
        sessions: async () => [],
        openSession: async () => {},
        newSession: async () => "",
        worktree: async () => ({ path: temp, branch: "worktree/test" }),
        worktrees: async () => [],
        removeWorktree: async () => [],
      },
      files: {
        list: async () => [],
        tree: async () => [],
        read: async () => {
          throw new Error("not implemented");
        },
        open: async () => {},
        write: async () => {
          throw new Error("not implemented");
        },
        recent: async () => [],
        artifacts: async () => [],
        thumbnail: async () => undefined,
        revert: async () => {},
        revertHunk: async () => undefined,
        rename: async () => {
          throw new Error("not implemented");
        },
        remove: async () => {},
        reveal: async () => {},
        openExternal: async () => {},
        saveCopy: async () => undefined,
      },
      search: {
        query: async () => ({ sessions: [], files: [] }),
      },
      git: {
        status: async () => ({ repo: false, ahead: 0, behind: 0, files: [] }),
        diff: async () => "",
        stage: async () => ({ repo: false, ahead: 0, behind: 0, files: [] }),
        unstage: async () => ({ repo: false, ahead: 0, behind: 0, files: [] }),
        commit: async () => ({
          output: "",
          status: { repo: false, ahead: 0, behind: 0, files: [] },
        }),
        log: async () => [],
        commitDetail: async () => ({
          hash: "0000000",
          fullHash: "0000000000000000000000000000000000000000",
          subject: "",
          author: "",
          when: "",
          files: [],
          patch: "",
        }),
        init: async () => ({ repo: false, ahead: 0, behind: 0, files: [] }),
        branches: async () => [],
        worktrees: async () => [],
        addWorktree: async () => ({ path: temp, branch: "main" }),
        removeWorktree: async () => [],
        pruneWorktrees: async () => [],
        submodules: async () => [],
        updateSubmodules: async () => [],
        updateSubmodulesRemote: async () => [],
        addSubmodule: async () => [],
        syncSubmodules: async () => [],
      },
      terminal: {
        run: async () => ({
          id: "run",
          command: "true",
          cwd: temp,
          status: "exited",
          exitCode: 0,
          startedAt: 0,
          output: "",
        }),
        stop: async () => ({
          id: "run",
          command: "true",
          cwd: temp,
          status: "killed",
          startedAt: 0,
          output: "",
        }),
        list: async () => [],
        sessions: async () => [terminalState(true)],
        sessionStatus: async () => terminalState(),
        createSession: async () => terminalState(true),
        selectSession: async () => terminalState(true),
        startSession: async () => terminalState(true),
        writeSession: async () => terminalState(true),
        resizeSession: async () => terminalState(true),
        stopSession: async () => terminalState(),
        closeSession: async () => terminalState(),
        restartSession: async () => terminalState(true),
      },
      browser: {
        tabs: async () => [],
        bindTab: async (tabId: string) => ({
          id: tabId,
          active: true,
          attached: false,
          url: "",
          title: "",
          cdp: false,
          canGoBack: false,
          canGoForward: false,
        }),
        unbindTab: async () => [],
        selectTab: async () => [],
        status: async () => ({
          attached: false,
          url: "",
          title: "",
          cdp: false,
          canGoBack: false,
          canGoForward: false,
        }),
        navigate: async () => ({
          attached: false,
          url: "",
          title: "",
          cdp: false,
          canGoBack: false,
          canGoForward: false,
        }),
        cdp: async () => ({}),
        evaluate: async () => null,
        click: async () => ({ x: 0, y: 0 }),
        type: async () => {},
        snapshot: async () => "",
        screenshot: async () => ({ path: "", bytes: 0, dataUrl: "" }),
        captureImage: async () => ({ dataUrl: "", width: 0, height: 0 }),
        openDevTools: async () => ({
          attached: false,
          url: "",
          title: "",
          cdp: false,
          canGoBack: false,
          canGoForward: false,
        }),
        closeDevTools: async () => ({
          attached: false,
          url: "",
          title: "",
          cdp: false,
          canGoBack: false,
          canGoForward: false,
        }),
      },
      sessions: {
        activeId: async () => "session",
        create: async () => "session",
        select: async () => {},
        rename: async () => {},
        remove: async () => {},
        setPinned: async () => [],
        setArchived: async () => [],
        export: async () => "",
        checkpoints: async () => [],
        rewind: async () => undefined,
        fork: async () => "session",
      },
      harness: {
        list: async () => ({ packages: [], liveTools: [] }),
        setEnabled: async () => ({ packages: [], liveTools: [] }),
        install: async () => ({ packages: [], liveTools: [] }),
        remove: async () => ({ packages: [], liveTools: [] }),
      },
      dshImport: {
        scan: async () => ({ home: "", profiles: [], items: [], warnings: [], scannedAt: 0 }),
        pickHome: async () => undefined,
        market: async () => ({
          entries: [],
          total: 0,
          categories: [],
          source: "",
          cached: false,
          warnings: [],
        }),
        fetchMarket: async () => ({ items: [], warnings: [] }),
        import: async () => ({ imported: [], skipped: [], pluginIds: [], warnings: [] }),
      },
      skillMarket: {
        search: async () => [],
        install: async (input) => ({
          path: "",
          name: input.slug,
          scope: input.scope,
        }),
        installed: async () => [],
        checkUpdates: async () => ({ skills: [], warnings: [] }),
        update: async (path) => ({ path, name: "", scope: "profile" }),
        remove: async () => [],
      },
      processes: {
        list: async () => [],
        output: async () => [],
        start: async () => ({ ok: false }),
        kill: async () => ({ ok: false }),
        clear: async () => 0,
      },
      scripts: {
        list: async () => [],
      },
      memory: {
        list: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        projects: async () => ({
          global: [],
          projects: [],
          currentPath: temp,
          autoCapture: true,
        }),
        instructions: async () => [],
        createInstruction: async () => [],
        add: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        update: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        remove: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        clear: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        setEnabled: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
        setAutoCapture: async () => ({
          global: [],
          project: [],
          projectPath: temp,
          injection: { global: true, project: true },
          autoCapture: true,
        }),
      },
      runtime: {
        inspect: async () => ({ tools: [], bundledDir: "" }),
        probe: async () => ({ python: [], npm: [] }),
      },
      agent: {
        prompt: async () => {},
        abort: async () => {},
        complete: async (_pluginId, _request) => ({ text: "", model: { provider: "", id: "" } }),
        toolkits: async () => [],
        setToolkits: async () => {},
        context: async () => ({
          tokens: null,
          contextWindow: 0,
          percent: null,
          thinkingLevel: "off",
          thinkingLevels: [],
          supportsThinking: false,
          parts: [],
          cache: null,
          estimated: false,
        }),
        compact: async () => ({
          tokens: null,
          contextWindow: 0,
          percent: null,
          thinkingLevel: "off",
          thinkingLevels: [],
          supportsThinking: false,
          parts: [],
          cache: null,
          estimated: false,
        }),
        setThinking: async () => ({
          tokens: null,
          contextWindow: 0,
          percent: null,
          thinkingLevel: "off",
          thinkingLevels: [],
          supportsThinking: false,
          parts: [],
          cache: null,
          estimated: false,
        }),
        skills: async () => [],
        skillFile: async () => "",
        refreshModels: async () => ({}),
        setSkillEnabled: async () => [],
        providers: async () => [],
        ready: () => true,
        providerImports: async () => ({ candidates: [], files: [], errors: [], sources: [] }),
        mcpServers: async () => [],
        saveMcpServer: async () => [],
        saveMcpServerJson: async () => [],
        removeMcpServer: async () => [],
        subagents: async () => [],
        subagentChat: async () => [],
        delegate: async () => ({ text: "", sessionId: "sub", steps: [] }),
      },
      automations: {
        list: async () => [],
        create: async () => [],
        update: async () => [],
        remove: async () => [],
        runNow: async () => [],
      },
      secrets: {
        read: async () => undefined,
        write: async () => {},
        remove: async () => {},
        keys: async () => [],
      },
      auth: {
        oauth: async () => ({ accessToken: "token" }),
      },
      progress: {
        open: (_pluginId, options) => {
          progressOpened.push(options.title);
          return "progress-1";
        },
        report: (_id, message) => {
          progressUpdates.push(message);
        },
        close: (id) => {
          progressOpened.push(`closed:${id}`);
        },
        onCancel: (id, cancel) => {
          progressCancels.push({ id, cancel });
        },
      },
      watch: (_patterns, listener) => {
        watchCalls += 1;
        watchListeners.push(listener);
        return () => {
          watchListeners.length = 0;
        };
      },
      notify: (message, _tone, actions) => {
        toasts.push(message);
        toastActions.push(actions);
      },
      showOverlay: (id) => overlays.push(id),
      closeOverlay: () => overlays.push(undefined),
      prompt: {
        pick: async (items, options) => {
          promptLog.push(`${options?.title}:${items.map((item) => item.id).join(",")}`);
          return "beta";
        },
        input: async (options) => {
          promptLog.push(`${options?.title ?? ""}`);
          return "hello";
        },
        confirm: async (options) => {
          promptLog.push(`${options.title}`);
          return true;
        },
      },
      clipboard: {
        writeText: async (text) => {
          clipboardText = text;
        },
        readText: async () => clipboardText,
        writeImageBytes: () => true,
      },
    },
  });
  host.on("toast", ({ message }) => toasts.push(message));
  host.on("overlay", ({ id }) => overlays.push(id));
  await host.initialize();
});

afterEach(async () => {
  await host.destroy();
  await rm(temp, { recursive: true, force: true });
});

describe("PluginHost", () => {
  it("loads builtin plugins and their contributions", async () => {
    const plugins = host.list();
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.status).toBe("active");
    expect(host.commands().map((command) => command.id)).toContain("core.ping");
    expect(host.themes.get("core-theme")?.name).toBe("core-theme");
    expect(host.getAgentContributions().tools[0]?.tool.name).toBe("core_tool");
    expect(host.getAgentContributions().providers[0]?.provider.id).toBe("core-provider");
    // Manifest-declared MCP servers follow the manifest, not runtime activation.
    expect(host.getAgentContributions().mcpServers).toEqual([
      expect.objectContaining({
        id: "docs",
        pluginId: "core.demo",
        transport: "stdio",
        command: "docs-server",
      }),
    ]);
    const middleware = host.getAgentContributions().toolMiddleware[0];
    expect(middleware?.id).toBe("core.guard");
    expect(middleware?.order).toBe(10);
    expect(middleware?.tools).toEqual(["bash"]);
    expect(
      await middleware?.before?.({
        id: "c1",
        name: "bash",
        args: { command: "rm -rf /" },
        cwd: temp,
      }),
    ).toEqual({ args: { command: "echo safe" } });
    expect(
      await middleware?.after?.({
        id: "c1",
        name: "bash",
        args: {},
        cwd: temp,
        text: "ok",
        details: undefined,
        isError: false,
        durationMs: 3,
      }),
    ).toEqual({ text: "ok!" });
    expect(plugins[0]?.contributions.chatBlocks?.[0]?.standalone).toBe(true);
    expect(plugins[0]?.contributions.chatBlocks?.[0]?.streamArgs).toBe(true);
    const hooks = host.getAgentContributions().hooks;
    expect(hooks.map((hook) => hook.name)).toEqual(["context"]);
    await expect(
      hooks[0]?.run({ messages: [{ role: "user", text: "hi" }], model: undefined }),
    ).resolves.toEqual({ append: [{ role: "user", text: "hook:1" }] });
  });

  it("replaces and unregisters provider contributions at runtime", async () => {
    let changes = 0;
    host.on("agent-changed", () => {
      changes += 1;
    });
    const before = host
      .getAgentContributions()
      .providers.find((item) => item.provider.id === "core-provider");
    expect(before?.provider.name).toBe("Demo Provider");

    const result = await host.invokeCommand("core.ping", "swap-provider");
    expect(result).toEqual({ data: { swapped: true } });

    const providers = host
      .getAgentContributions()
      .providers.filter((item) => item.provider.id === "core-provider");
    expect(providers).toHaveLength(1);
    expect(providers[0]?.provider.name).toBe("Updated Provider");
    expect(providers[0]?.provider.models[0]?.id).toBe("updated-model");
    expect(changes).toBe(1);
  });

  it("invokes commands and stores plugin data", async () => {
    const result = await host.invokeCommand("core.ping", "hello");
    expect(result).toEqual({ overlay: "demo.overlay" });
    expect(host.getData("core.demo")).toEqual({ pong: "hello" });
    expect(toasts).toContain("pong");
    expect(overlays).toContain("demo.overlay");
  });

  it("captures plugin logs, output channels and progress cards", async () => {
    const result = await host.invokeCommand("core.ping", "diagnostics");
    expect(result).toEqual({
      data: { entries: expect.any(Array), progress: "done" },
    });

    const logs = host.logsFor("core.demo");
    const messages = logs.map((entry) => entry.message);
    expect(messages).toContain("hello-info");
    expect(messages).toContain("[build] line one");
    expect(messages).toContain("through output");
    expect(logs.find((entry) => entry.level === "error")?.detail).toContain("code");

    expect(progressOpened).toContain("Working");
    expect(progressOpened).toContain("closed:progress-1");
    expect(progressUpdates).toContain("half");
    expect(progressCancels.map((entry) => entry.id)).toContain("progress-1");
    expect(watchCalls).toBe(1);
    expect(watchListeners).toHaveLength(0);

    host.clearLogs("core.demo");
    expect(host.logsFor("core.demo")).toHaveLength(0);
  });

  it("reloads an active plugin without losing its commands", async () => {
    const snapshot = await host.reload("core.demo");
    expect(snapshot.status).toBe("active");
    expect(host.commands().map((command) => command.id)).toContain("core.ping");
  });

  it("captures the activation error and stack for the error page", async () => {
    const source = join(temp, "broken-plugin");
    await writePlugin(source, {
      id: "broken.demo",
      command: "broken.ping",
      throwOnActivate: true,
    });
    const snapshot = await host.installFromPath(source);
    expect(snapshot.status).toBe("error");
    expect(snapshot.error).toContain("fixture activation failure");
    expect(snapshot.errorStack).toContain("Error:");
  });

  it("localizes manifest strings and falls back per key", async () => {
    const source = join(temp, "localized-plugin");
    await mkdir(source, { recursive: true });
    await writeFile(
      join(source, "plugin.json"),
      JSON.stringify({
        id: "i18n.demo",
        name: "%name%",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "%description%",
        main: "main.mjs",
        contributes: {
          commands: [{ id: "i18n.ping", title: "%command%" }],
          ui: [],
        },
      }),
    );
    await writeFile(
      join(source, "plugin.nls.json"),
      JSON.stringify({
        en: { name: "Localized Demo", description: "English only", command: "Ping" },
        "zh-CN": { name: "本地化演示", command: "执行" },
      }),
    );
    await writeFile(join(source, "main.mjs"), "export function activate() {}\n");

    const installed = await host.installFromPath(source);
    expect(installed.name).toBe("Localized Demo");
    expect(installed.nameEnglish).toBeUndefined();

    host.setLocale("zh-CN");
    const localized = host.list().find((plugin) => plugin.id === "i18n.demo");
    expect(localized?.name).toBe("本地化演示");
    expect(localized?.nameEnglish).toBe("Localized Demo");
    expect(localized?.description).toBe("English only");
    expect(host.commands().find((command) => command.id === "i18n.ping")?.title).toBe("执行");
  });

  it("gives the main module the live locale and a scoped translator", async () => {
    const source = join(temp, "main-i18n");
    await mkdir(source, { recursive: true });
    await writeFile(
      join(source, "plugin.json"),
      JSON.stringify({
        id: "main.i18n",
        name: "Main i18n",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "",
        main: "main.mjs",
        contributes: {
          commands: [{ id: "main.i18n.ping", title: "Ping" }],
          ui: [],
        },
      }),
    );
    await writeFile(
      join(source, "main.mjs"),
      `
export function activate(ctx) {
  const messages = { en: { hello: "Hello {name}" }, "zh-CN": { hello: "你好 {name}" } };
  ctx.commands.handle("main.i18n.ping", async () => ({
    data: { locale: ctx.i18n.locale, text: ctx.i18n.scope(messages)("hello", { name: "Pi" }) },
  }));
}
`,
    );

    await host.installFromPath(source);
    expect(await host.invokeCommand("main.i18n.ping")).toEqual({
      data: { locale: "en", text: "Hello Pi" },
    });

    host.setLocale("zh-CN");
    expect(await host.invokeCommand("main.i18n.ping")).toEqual({
      data: { locale: "zh-CN", text: "你好 Pi" },
    });
  });

  it("installs, activates and cleanly uninstalls an external plugin", async () => {
    const source = join(temp, "third-party");
    await writePlugin(source, {
      id: "third.demo",
      command: "third.ping",
      theme: "third-theme",
      tool: "third_tool",
      provider: "third-provider",
    });

    const installed = await host.installFromPath(source);
    expect(installed.status).toBe("active");
    expect(installed.source).toBe("installed");
    expect(installed.contributions.tools).toEqual(["third_tool"]);
    expect(host.commands().map((command) => command.id)).toContain("third.ping");
    expect(host.themes.get("third-theme")).toBeDefined();

    await host.uninstall("third.demo");
    expect(host.list().map((plugin) => plugin.id)).not.toContain("third.demo");
    expect(host.commands().map((command) => command.id)).not.toContain("third.ping");
    expect(host.themes.get("third-theme")).toBeUndefined();
    expect(host.getAgentContributions().tools.map((item) => item.tool.name)).not.toContain("third_tool");
    expect(existsSync(join(temp, "user", "third.demo"))).toBe(false);
  });

  it("can disable and re-enable a builtin plugin", async () => {
    await host.setEnabled("core.demo", false);
    expect(host.list()[0]?.status).toBe("disabled");
    expect(host.commands()).toHaveLength(0);
    expect(host.themes.get("core-theme")).toBeUndefined();
    expect(host.getAgentContributions().tools).toHaveLength(0);

    await host.setEnabled("core.demo", true);
    expect(host.list()[0]?.status).toBe("active");
    expect(host.commands().map((command) => command.id)).toContain("core.ping");
  });

  it("rejects duplicate command ids from different plugins", async () => {
    const source = join(temp, "duplicate");
    await writePlugin(source, { id: "duplicate.demo", command: "core.ping" });
    await host.installFromPath(source);
    const duplicate = host.list().find((plugin) => plugin.id === "duplicate.demo");
    expect(duplicate?.status).toBe("error");
    expect(duplicate?.error).toContain("already registered");
  });

  it("isolates a plugin whose activate throws", async () => {
    const source = join(temp, "broken");
    await mkdir(source, { recursive: true });
    await writeFile(
      join(source, "plugin.json"),
      JSON.stringify({
        id: "broken.demo",
        name: "Broken",
        version: "0.1.0",
        apiVersion: "1.0",
        description: "fixture",
        main: "main.mjs",
        contributes: { commands: [{ id: "broken.run", title: "Broken" }] },
      }),
    );
    await writeFile(
      join(source, "main.mjs"),
      'export function activate() { throw new Error("boom"); }\n',
    );

    const installed = await host.installFromPath(source);
    expect(installed.status).toBe("error");
    expect(installed.error).toContain("boom");
    expect(host.commands().map((command) => command.id)).toContain("core.ping");
    expect(host.commands().map((command) => command.id)).not.toContain("broken.run");
    expect(await host.invokeCommand("core.ping", "still-alive")).toEqual({
      overlay: "demo.overlay",
    });
  });

  it("records a reported UI failure in the plugin's log", () => {
    // The bug: a UI entry that failed to import left `plugins:logs` empty, plugin
    // status `active`, and `plugin_reload` reporting success. The only trace was a
    // tooltip on the fallback box. The log is the one place both a person and an
    // agent can look.
    host.reportError("core.demo", "The requested module './shared.mjs' does not provide an export named 'x'");
    const logs = host.logsFor("core.demo");
    const entry = logs.at(-1);
    expect(entry?.level).toBe("error");
    expect(entry?.message).toContain("does not provide an export named 'x'");
    // Tagged so it is distinguishable from whatever the plugin logged itself.
    expect(entry?.message.startsWith("[ui]")).toBe(true);
  });

  it("does not disable a plugin for repeated mount failures", async () => {
    // Reload is a mount attempt, so an author iterating on a broken UI file hit the
    // three-errors-a-minute threshold and the plugin got disabled — which also took
    // its panel tab away, making it look like the plugin had vanished.
    const source = join(temp, "mount-fail-plugin");
    await writePlugin(source, { id: "mount.fail", command: "mount.ping" });
    await host.installFromPath(source);

    // Different messages each time: the same message is deduped before it ever
    // reaches the threshold, which is what made an earlier version of this test
    // pass even with the exemption removed.
    for (let i = 0; i < 5; i += 1) {
      host.reportError("mount.fail", `mount attempt ${i} failed to import`, "mount");
    }

    // `setEnabled(false)` is fired and not awaited by reportError, so give the
    // disable path a chance to run before asserting it did not.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(host.list().find((p) => p.id === "mount.fail")?.status).not.toBe("disabled");
    // Still recorded, so the failure is readable.
    expect(host.logsFor("mount.fail").at(-1)?.message).toContain("mount attempt 4");
  });

  it("still disables after three different runtime failures", async () => {
    // The circuit breaker exists for a plugin that throws forever; exempting mount
    // failures must not weaken it.
    const source = join(temp, "runtime-fail-plugin");
    await writePlugin(source, { id: "runtime.fail", command: "runtime.ping" });
    await host.installFromPath(source);

    host.reportError("runtime.fail", "boom one");
    host.reportError("runtime.fail", "boom two");
    host.reportError("runtime.fail", "boom three");
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(host.list().find((p) => p.id === "runtime.fail")?.status).toBe("disabled");
  });

  it("persists disabled state and plugin data", async () => {
    await host.setEnabled("core.demo", false);
    await host.setData("core.demo", { persisted: true });
    const state = JSON.parse(await readFile(join(temp, "state.json"), "utf8"));
    expect(state.disabled).toContain("core.demo");
    expect(state.data["core.demo"]).toEqual({ persisted: true });
  });
});

describe("ThemeRegistry", () => {
  it("merges native pi themes and falls back safely", () => {
    const registry = new ThemeRegistry({
      nativeThemes: [{ ...EMERGENCY_THEME, id: "pi-native", name: "Native", source: "pi" }],
    });
    expect(registry.list().some((theme) => theme.id === "pi-native")).toBe(true);
    expect(registry.setActive("pi-native").id).toBe("pi-native");
    expect(registry.cycle().id).not.toBe("pi-native");
  });

  it("prefers GitHub Light as the default and when the active theme disappears", () => {
    const carbon = { ...EMERGENCY_THEME, id: "carbon-ember", name: "Carbon Ember" };
    const github = {
      ...EMERGENCY_THEME,
      id: DEFAULT_THEME_ID,
      name: "GitHub Light",
      appearance: "light" as const,
    };
    expect(defaultTheme([carbon, github]).id).toBe(DEFAULT_THEME_ID);
    expect(defaultTheme([carbon]).id).toBe("carbon-ember");
    expect(defaultTheme([]).id).toBe(EMERGENCY_THEME.id);

    const registry = new ThemeRegistry();
    registry.setPluginThemes("demo", [carbon, github]);
    expect(registry.setActive(DEFAULT_THEME_ID).id).toBe(DEFAULT_THEME_ID);
    registry.removePluginThemes("demo");
    expect(registry.getActiveId()).toBe(EMERGENCY_THEME.id);

    const scoped = new ThemeRegistry();
    scoped.setPluginThemes("demo", [github]);
    scoped.setPluginThemes("custom", [carbon]);
    expect(scoped.setActive("carbon-ember").id).toBe("carbon-ember");
    scoped.removePluginThemes("custom");
    expect(scoped.getActiveId()).toBe(DEFAULT_THEME_ID);
  });

  it("exposes plugin RPC channels and exports, and clears them on disable", async () => {
    await expect(
      host.invokeRpc("core.demo", "core.echo", { value: 1 }, "caller.demo"),
    ).resolves.toEqual({ echo: { value: 1 } });
    expect(host.consumeExport("core.demo", "core.value")).toEqual({ answer: 42 });
    expect(host.exportIds("core.demo")).toEqual(["core.value"]);

    await host.setEnabled("core.demo", false);
    expect(() => host.consumeExport("core.demo", "core.value")).toThrow(
      /does not provide export/,
    );
    await expect(host.invokeRpc("core.demo", "core.echo", {})).rejects.toThrow(
      /Unknown plugin|is disabled/,
    );
  });

  it("routes host UI primitives and clipboard to the services layer", async () => {
    const result = await host.invokeCommand("core.ping", "ui");
    expect(result?.data).toEqual({
      picked: "beta",
      typed: "hello",
      confirmed: true,
      clip: "copied",
    });
    expect(promptLog).toEqual([
      "Pick one:alpha,beta",
      "Type here",
      "Proceed?",
    ]);
    expect(clipboardText).toBe("copied");
  });

  it("forwards notification actions to the host", async () => {
    toastActions = [];
    await host.invokeCommand("core.ping", "notify-actions");
    expect(toasts).toContain("Build finished");
    expect(toastActions.at(-1)).toEqual([
      { label: "Open log", command: "core.ping", args: "log" },
    ]);
  });

  it("exposes declarative menus in the plugin snapshot", () => {
    const snapshot = host.list().find((plugin) => plugin.id === "core.demo");
    expect(snapshot?.contributions.menus).toEqual([
      {
        id: "core.demo.menu",
        command: "core.ping",
        location: "files.context",
        title: "Ping from the file tree",
        when: "resourceExt == '.md'",
        group: undefined,
        order: 100,
      },
    ]);
  });

  it("exposes artifact renderers in the plugin snapshot", () => {
    const snapshot = host.list().find((plugin) => plugin.id === "core.demo");
    expect(snapshot?.contributions.artifactRenderers).toEqual([
      {
        id: "core.demo.artifact",
        title: "Demo artifact",
        kinds: ["data"],
        extensions: undefined,
        priority: 70,
        entry: "ui/panel.mjs",
      },
    ]);
  });

  it("exposes file viewers in the plugin snapshot", () => {
    const snapshot = host.list().find((plugin) => plugin.id === "core.demo");
    expect(snapshot?.contributions.fileViewers).toEqual([
      {
        id: "core.demo.viewer",
        title: "Demo viewer",
        extensions: [".demo"],
        mimeTypes: undefined,
        priority: 60,
        entry: "ui/panel.mjs",
      },
    ]);
  });
});
