import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const parentPort = process.parentPort;
if (!parentPort) throw new Error("plugin-worker must run inside an Electron utilityProcess");

let module;
let disposer;
let current;
const commands = new Map();
const tools = new Map();
const toolMiddleware = new Map();
const hooks = new Map();
const activeTools = new Map();
const pending = new Map();
const rpcHandlers = new Map();
const rpcListeners = new Map();
const progressControllers = new Map();
const watchers = new Set();
const HOOK_NAMES = [
  "context",
  "beforeProviderRequest",
  "beforeProviderHeaders",
  "afterProviderResponse",
  "sessionBeforeCompact",
  "sessionCompact",
];

const send = (message) => {
  try {
    parentPort.postMessage(message);
  } catch (error) {
    console.error("[plugin-worker] postMessage failed", error);
  }
};

const errorText = (error) =>
  error instanceof Error ? error.stack ?? error.message : String(error);

const respond = (requestId, ok, value, error) => {
  send({
    type: "result",
    requestId,
    ok,
    ...(ok ? { value } : { error: errorText(error) }),
  });
};

const call = (path, args) =>
  new Promise((resolveCall, rejectCall) => {
    const callId = randomUUID();
    pending.set(callId, { resolve: resolveCall, reject: rejectCall });
    send({ type: "call", callId, path, args });
  });

const globToRegex = (pattern) => {
  const normalized = String(pattern).replaceAll("\\", "/").replace(/^\.\//, "");
  if (!normalized.includes("*") && !normalized.includes("?")) {
    const escaped = normalized
      .replace(/\/+$/, "")
      .replace(/[.+^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|/)${escaped}(/|$)`);
  }
  let source = "";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === "*") {
      if (normalized[index + 1] === "*") {
        index += 1;
        if (normalized[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
};

const logAt = (level) => (message, detail) => send({ type: "log", level, message, detail });
const log = logAt("info");
log.info = logAt("info");
log.debug = logAt("debug");
log.warn = logAt("warn");
log.error = logAt("error");

const scopeTranslator = (messages, key, params) => {
  const locale = current?.locale ?? "en";
  const template =
    messages?.[locale]?.[key] ??
    messages?.en?.[key] ??
    current?.catalogs?.[locale]?.[key] ??
    current?.catalogs?.en?.[key] ??
    key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    name in params ? String(params[name]) : match,
  );
};

const serviceProxy = (path) =>
  new Proxy(function proxy() {}, {
    get(_target, property) {
      if (typeof property !== "string" || property === "then" || property === "toJSON") {
        return undefined;
      }
      return serviceProxy([...path, property]);
    },
    apply(_target, _thisArg, args) {
      return call(path, args);
    },
  });

const ctx = {
  get plugin() {
    return current.manifest;
  },
  get dir() {
    return current.dir;
  },
  get cwd() {
    return current.cwd;
  },
  i18n: {
    get locale() {
      return current?.locale ?? "en";
    },
    scope: (messages) => (key, params) => scopeTranslator(messages, key, params),
  },
  get data() {
    return current.data;
  },
  setData: (next) => call(["setData"], [next]),
  store: {
    get: () => call(["store", "get"], []),
    set: (next) => call(["store", "set"], [next]),
  },
  secrets: {
    get: (key) => call(["secrets", "get"], [key]),
    set: (key, value) => call(["secrets", "set"], [key, value]),
    delete: (key) => call(["secrets", "delete"], [key]),
    keys: () => call(["secrets", "keys"], []),
  },
  settings: {
    get: () => call(["settings", "get"], []),
    set: (patch) => call(["settings", "set"], [patch]),
  },
  rpc: {
    handle: (channel, handler) => {
      rpcHandlers.set(channel, handler);
      return call(["rpc", "handle"], [channel]);
    },
    invoke: (pluginId, channel, payload) =>
      call(["rpc", "invoke"], [pluginId, channel, payload]),
    emit: (event, payload) => call(["rpc", "emit"], [event, payload]),
    on: (event, listener) => {
      const set = rpcListeners.get(event) ?? new Set();
      set.add(listener);
      rpcListeners.set(event, set);
      return () => set.delete(listener);
    },
  },
  exports: {
    provide: (id, value) => call(["exports", "provide"], [id, value]),
    consume: (pluginId, id) => call(["exports", "consume"], [pluginId, id]),
  },
  log,
  output: {
    createChannel: (name) => ({
      name,
      append: (text) => call(["output", "append"], [name, String(text).replace(/\n$/, "")]),
      appendLine: (text) => call(["output", "append"], [name, String(text)]),
      clear: () => call(["output", "clear"], [name]),
      show: () => call(["ui", "showOverlay"], ["plugins"]),
      dispose: () => {},
    }),
    log: (level, message, detail) => send({ type: "log", level, message, detail }),
    entries: () => call(["output", "entries"], []),
    clear: () => call(["output", "clear"], []),
  },
  watch: (patterns, listener) => {
    const list = Array.isArray(patterns) ? patterns : [patterns];
    const matchers = list.map((pattern) => globToRegex(pattern));
    const watcher = watch(current.cwd, { recursive: true }, (event, filename) => {
      if (!filename) return;
      const rel = String(filename).replaceAll("\\", "/");
      if (!matchers.some((matcher) => matcher.test(rel))) return;
      try {
        listener({ event: event === "rename" ? "rename" : "change", path: rel });
      } catch (error) {
        log.error("watch listener failed", error);
      }
    });
    watcher.on("error", (error) => log.warn("watch failed", error));
    const close = () => {
      watchers.delete(close);
      try {
        watcher.close();
      } catch {
        // Already closed.
      }
    };
    watchers.add(close);
    return close;
  },
  notify: (message, tone) => call(["notify"], [message, tone]),
  commands: {
    handle: (id, handler) => commands.set(id, handler),
  },
  agent: {
    registerTool: (tool) => {
      tools.set(tool.name, tool);
      const { execute: _execute, ...meta } = tool;
      return call(["agent", "registerTool"], [meta]);
    },
    registerProvider: (provider) => call(["agent", "registerProvider"], [provider]),
    unregisterProvider: (id) => call(["agent", "unregisterProvider"], [id]),
    refreshProviders: () => call(["agent", "refreshProviders"], []),
    hooks: {
      on: (name, handler) => {
        const key = String(name ?? "");
        if (!HOOK_NAMES.includes(key)) throw new Error(`Unknown agent hook: ${key}`);
        if (typeof handler !== "function") {
          throw new Error(`Agent hook ${key} needs a function`);
        }
        hooks.set(key, handler);
        void call(["agent", "hookRegister"], [key]).catch((error) =>
          log.warn(`agent hook ${key} registration failed`, error),
        );
        return () => {
          hooks.delete(key);
          void call(["agent", "hookUnregister"], [key]).catch(() => {});
        };
      },
    },
  },
  tools: {
    intercept: (middleware) => {
      const id = String(middleware?.id ?? "");
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) {
        throw new Error(`Invalid tool middleware id: ${id}`);
      }
      toolMiddleware.set(id, middleware);
      void call(["tools", "intercept"], [
        {
          id,
          order: typeof middleware.order === "number" ? middleware.order : 100,
          tools: Array.isArray(middleware.tools) ? middleware.tools : undefined,
        },
      ]).catch((error) => log.warn("tool middleware registration failed", error));
      return () => {
        toolMiddleware.delete(id);
        void call(["tools", "unintercept"], [id]).catch(() => {});
      };
    },
  },
  ui: {
    showOverlay: (id, section) => call(["ui", "showOverlay"], [id, section]),
    closeOverlay: () => call(["ui", "closeOverlay"], []),
    emit: (name, payload) => call(["ui", "emit"], [name, payload]),
    pick: (items, options) => call(["ui", "pick"], [items, options]),
    input: (options) => call(["ui", "input"], [options]),
    confirm: (options) => call(["ui", "confirm"], [options]),
    clipboard: {
      writeText: (text) => call(["ui", "clipboardWrite"], [text]),
      readText: () => call(["ui", "clipboardRead"], []),
    },
    progress: async (options, task) => {
      const id = await call(["progress", "open"], [options]);
      const controller = new AbortController();
      progressControllers.set(id, controller);
      try {
        return await task({
          report: (message, percent) => call(["progress", "report"], [id, message, percent]),
          signal: controller.signal,
        });
      } finally {
        progressControllers.delete(id);
        await call(["progress", "close"], [id]).catch(() => {});
      }
    },
  },
  services: serviceProxy(["services"]),
};

const executeTool = async (message) => {
  const tool = tools.get(message.name);
  if (!tool) throw new Error(`Tool ${message.name} is not registered`);
  const controller = new AbortController();
  activeTools.set(message.callId, controller);
  try {
    return await tool.execute(message.input, {
      cwd: message.cwd,
      signal: controller.signal,
      pluginId: current.manifest.id,
      onUpdate: (text) => send({ type: "tool:update", callId: message.callId, text }),
    });
  } finally {
    activeTools.delete(message.callId);
  }
};

const activate = async (payload) => {
  current = payload;
  const root = resolve(payload.dir);
  const mainPath = resolve(root, payload.manifest.main);
  const inside = relative(root, mainPath);
  if (inside.startsWith("..")) {
    throw new Error(`main module escapes plugin directory: ${payload.manifest.main}`);
  }
  // A plugin with only UI contributions has no main module, and that is allowed:
  // the manifest defaults `main` to "main.mjs" and the in-process path skips a
  // missing file. This worker used to import it unconditionally and fail with
  // ERR_MODULE_NOT_FOUND, so the same plugin worked or broke depending on which
  // process loaded it.
  if (existsSync(mainPath)) {
    module = await import(`${pathToFileURL(mainPath).href}?v=${Date.now()}`);
    disposer = await module.activate?.(ctx);
  }
};

const deactivate = async () => {
  try {
    await module?.deactivate?.();
    await disposer?.();
  } finally {
    module = undefined;
    disposer = undefined;
    commands.clear();
    tools.clear();
    toolMiddleware.clear();
    hooks.clear();
    rpcHandlers.clear();
    rpcListeners.clear();
    for (const controller of activeTools.values()) controller.abort();
    activeTools.clear();
    for (const controller of progressControllers.values()) controller.abort();
    progressControllers.clear();
    for (const close of watchers) close();
    watchers.clear();
  }
};

parentPort.on("message", (event) => {
  const message = event?.data ?? event;
  if (!message || typeof message !== "object") return;
  if (message.type === "call:result") {
    const entry = pending.get(message.callId);
    if (!entry) return;
    pending.delete(message.callId);
    if (message.ok) entry.resolve(message.value);
    else entry.reject(new Error(message.error ?? "Plugin host call failed"));
    return;
  }
  if (message.type === "tool:abort") {
    activeTools.get(message.callId)?.abort();
    return;
  }
  if (message.type === "progress:cancel") {
    progressControllers.get(message.id)?.abort();
    return;
  }
  if (message.type === "locale") {
    if (current) {
      current = {
        ...current,
        locale: message.locale,
        manifest: message.manifest ?? current.manifest,
      };
    }
    return;
  }
  if (message.type === "shutdown") {
    void deactivate().finally(() => process.exit(0));
    return;
  }
  if (message.type === "activate") {
    activate(message.payload)
      .then(() => respond(message.requestId, true))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "deactivate") {
    deactivate()
      .then(() => respond(message.requestId, true))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "command") {
    const handler = commands.get(message.id);
    if (!handler) {
      respond(message.requestId, false, undefined, new Error(`Command ${message.id} has no handler`));
      return;
    }
    Promise.resolve(handler({ args: message.args }))
      .then((value) => respond(message.requestId, true, value))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "tool") {
    executeTool(message)
      .then((value) => respond(message.requestId, true, value))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "tool:middleware") {
    const middleware = toolMiddleware.get(message.id);
    if (!middleware) {
      respond(
        message.requestId,
        false,
        undefined,
        new Error(`Tool middleware ${message.id} is not registered`),
      );
      return;
    }
    const handler = message.phase === "before" ? middleware.before : middleware.after;
    if (typeof handler !== "function") {
      respond(message.requestId, true, null);
      return;
    }
    Promise.resolve(handler(message.payload))
      .then((value) => respond(message.requestId, true, value ?? null))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "hook") {
    const handler = hooks.get(message.name);
    if (typeof handler !== "function") {
      respond(message.requestId, true, null);
      return;
    }
    Promise.resolve(handler(message.payload))
      .then((value) => respond(message.requestId, true, value ?? null))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "rpc") {
    const handler = rpcHandlers.get(message.channel);
    if (!handler) {
      respond(
        message.requestId,
        false,
        undefined,
        new Error(`No RPC handler for ${message.channel}`),
      );
      return;
    }
    Promise.resolve(handler(message.payload, { caller: message.caller }))
      .then((value) => respond(message.requestId, true, value))
      .catch((error) => respond(message.requestId, false, undefined, error));
    return;
  }
  if (message.type === "rpc:event") {
    for (const listener of rpcListeners.get(message.event) ?? []) {
      try {
        listener(message.payload);
      } catch (error) {
        console.error("[plugin-worker] rpc listener failed", error);
      }
    }
  }
});

process.on("uncaughtException", (error) => {
  send({ type: "fatal", error: errorText(error) });
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  send({ type: "fatal", error: errorText(error) });
  process.exit(1);
});
