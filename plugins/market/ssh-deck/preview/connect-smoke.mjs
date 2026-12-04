/** Live connect probes: unknown host key, refused port, real handshake. */
import { activate } from "../main.mjs";

const rpc = new Map();
const secrets = new Map();
const store = { data: {} };
const noop = () => {};

const ctx = {
  plugin: { id: "ssh-deck", name: "SSH Deck" },
  dir: process.cwd(),
  data: "/tmp/ssh-deck-preview",
  setData: noop,
  log: { info: noop, debug: noop, warn: (...a) => console.log("[warn]", ...a), error: (...a) => console.log("[error]", ...a) },
  store: { get: async () => store.data, set: async (v) => (store.data = v ?? {}) },
  secrets: {
    get: async (k) => secrets.get(k),
    set: async (k, v) => secrets.set(k, v),
    delete: async (k) => secrets.delete(k),
    keys: async () => [...secrets.keys()],
  },
  settings: { get: async () => ({}) },
  notify: noop,
  rpc: { handle: (c, h) => rpc.set(c, h), invoke: async () => ({}), emit: noop, on: noop },
  commands: { handle: noop },
  agent: { registerTool: noop },
  exports: { provide: noop, consume: noop },
  ui: { pick: async () => undefined, input: async () => undefined, confirm: async () => false, clipboard: { writeText: async () => {} } },
  i18n: { locale: "zh-CN", scope: (d) => d["zh-CN"] ?? d.en },
  output: { createChannel: () => ({ append: noop, appendLine: noop, clear: noop, show: noop, dispose: noop }) },
  watch: () => noop,
};

await activate(ctx);
const call = (channel, payload) => rpc.get(channel)(payload);

const probe = async (label, host) => {
  const saved = await call("hosts.save", { host });
  const started = Date.now();
  const result = await call("connect", { hostId: saved.data.id });
  console.log(
    label.padEnd(22),
    `${Date.now() - started}ms`.padStart(7),
    result.ok ? `OK session=${result.data.sessionId} buffer=${result.data.buffer?.length ?? 0}B` : `${result.code}: ${result.error}`,
  );
  if (result.ok) {
    const exec = await call("exec", { sessionId: result.data.sessionId, command: "echo $SHELL; uname -s" });
    console.log("  exec:", JSON.stringify(exec.data ?? exec));
    const list = await call("sftp.list", { sessionId: result.data.sessionId, path: "." });
    console.log("  sftp:", list.ok ? `${list.data.files.length} entries at ${list.data.path}` : list.error);
    await call("disconnect", { sessionId: result.data.sessionId });
  }
};

await probe("refused port", { alias: "probe-refused", hostname: "127.0.0.1", port: 2299, user: "nobody" });
await probe("unknown host key", { alias: "probe-prod", hostname: "10.0.0.5", port: 22, user: "deploy" });
await probe("real (github.com)", { alias: "probe-github", hostname: "github.com", port: 22, user: "git" });
process.exit(0);