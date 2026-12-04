/** Runs main.mjs against a stub ctx, so the Node half can be exercised without the app. */
import { activate } from "../main.mjs";

const rpcHandlers = new Map();
const store = { data: {} };
let state = {};

const ctx = {
  plugin: { id: "ssh-deck", name: "SSH Deck" },
  dir: new URL("..", import.meta.url).pathname,
  cwd: process.cwd(),
  data: "/tmp/ssh-deck-preview",
  setData() {},
  log: {
    info: (...args) => console.log("[info]", ...args),
    debug() {},
    warn: (...args) => console.log("[warn]", ...args),
    error: (...args) => console.log("[error]", ...args),
  },
  store: {
    get: async () => store.data,
    set: async (value) => {
      store.data = value ?? {};
    },
  },
  secrets: {
    get: async (key) => secrets.get(key),
    set: async (key, value) => secrets.set(key, value),
    delete: async (key) => secrets.delete(key),
    keys: async () => [...secrets.keys()],
  },
  settings: { get: async () => ({ strictHostKey: true }) },
  notify: (message, tone) => console.log("[notify]", tone ?? "info", message),
  rpc: {
    handle: (channel, handler) => rpcHandlers.set(channel, handler),
    invoke: async () => ({}),
    emit() {},
    on() {},
  },
  commands: { handle: (id, handler) => commands.set(id, handler) },
  agent: { registerTool: (tool) => tools.set(tool.name, tool) },
  exports: { provide() {}, consume() {} },
  ui: {
    pick: async () => undefined,
    input: async () => undefined,
    confirm: async () => false,
    clipboard: { writeText: async () => {} },
  },
  i18n: { locale: "zh-CN", scope: (dict) => dict["zh-CN"] ?? dict.en },
  output: { createChannel: () => ({ append() {}, appendLine() {}, clear() {}, show() {}, dispose() {} }) },
  watch() {
    return () => {};
  },
};

const secrets = new Map();
const commands = new Map();
const tools = new Map();

await activate(ctx);
const state0 = await rpcHandlers.get("state")({});
console.log("state.ok =", state0.ok);
console.log(
  "hosts:",
  state0.data?.hosts?.map((h) => `${h.alias} → ${h.user}@${h.hostname}:${h.port} [${h.auth}]${h.identityFile ? ` key=${h.identityFile}` : ""}`),
);
console.log("host count:", state0.data?.hosts?.length, "sessions:", state0.data?.sessions?.length);
console.log("keys.local:", JSON.stringify(await rpcHandlers.get("keys.local")({})).slice(0, 200));
console.log("tools:", [...tools.keys()], "commands:", [...commands.keys()]);
console.log("hosts.save:", JSON.stringify(await rpcHandlers.get("hosts.save")({ host: { alias: "preview-only", hostname: "example.com", user: "me", port: 2200 } })));
console.log("connect unknown:", JSON.stringify(await rpcHandlers.get("connect")({ hostId: "nope" })));
const after = await rpcHandlers.get("state")({});
console.log("after save hosts:", after.data.hosts.map((h) => h.alias).join(","));
console.log("remove:", JSON.stringify(await rpcHandlers.get("hosts.remove")({ hostId: "m_preview-only" })));
process.exit(0);