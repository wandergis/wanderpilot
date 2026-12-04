/** Standalone preview harness: mounts the real panel against a fake main module. */
import { createRoot } from "react-dom/client";
import { App } from "../src/App";
import type { Host, LocalKey, Metrics, PanelApi, RemoteFile, Session, Snapshot, Tunnel } from "../src/types";

const b64 = (text: string) => btoa(unescape(encodeURIComponent(text)));

/** ?state=empty|loading|error and ?intent=pick-host|new-host drive the non-happy paths. */
const params = new URLSearchParams(location.search);
const stateMode = params.get("state") ?? "ready";
const intentMode = params.get("intent");

const hosts: Host[] = [
  {
    id: "c_prod-web-1",
    alias: "prod-web-1",
    hostname: "10.0.3.11",
    user: "deploy",
    port: 22,
    source: "config",
    favorite: true,
    tags: ["prod", "web"],
    note: "生产 · 只读",
    group: "",
    auth: "key",
    identityFile: "~/.ssh/id_ed25519",
    hasPassword: false,
    hasPassphrase: false,
    lastUsedAt: Date.now() - 1000 * 60 * 26,
  },
  {
    id: "c_staging",
    alias: "staging",
    hostname: "staging.internal",
    user: "ubuntu",
    port: 22,
    source: "config",
    favorite: true,
    tags: ["staging"],
    note: "",
    group: "",
    auth: "key",
    hasPassword: false,
    hasPassphrase: false,
    lastUsedAt: Date.now() - 1000 * 60 * 60 * 5,
  },
  {
    id: "c_bastion",
    alias: "bastion",
    hostname: "13.229.88.4",
    user: "ops",
    port: 22,
    source: "config",
    favorite: false,
    tags: ["jump"],
    note: "",
    group: "",
    auth: "agent",
    hasPassword: false,
    hasPassphrase: false,
  },
  {
    id: "c_db-primary",
    alias: "db-primary",
    hostname: "10.0.3.21",
    user: "root",
    port: 2222,
    source: "config",
    favorite: false,
    tags: ["prod", "db"],
    note: "Postgres 16",
    group: "",
    auth: "password",
    hasPassword: true,
    hasPassphrase: false,
  },
  {
    id: "c_build",
    alias: "build-runner",
    hostname: "10.0.4.9",
    user: "ci",
    port: 22,
    source: "config",
    favorite: false,
    tags: [],
    note: "",
    group: "",
    auth: "key",
    hasPassword: false,
    hasPassphrase: false,
  },
  {
    id: "m_edge-hk",
    alias: "edge-hk",
    hostname: "edge.hk.example.net",
    user: "root",
    port: 22,
    source: "manual",
    favorite: false,
    tags: ["edge"],
    note: "临时借用",
    group: "",
    auth: "password",
    hasPassword: true,
    hasPassphrase: false,
  },
  {
    id: "c_nas",
    alias: "nas",
    hostname: "192.168.1.20",
    user: "wander",
    port: 22,
    source: "config",
    favorite: false,
    tags: [],
    note: "",
    group: "",
    auth: "key",
    hasPassword: false,
    hasPassphrase: false,
  },
];

const sessions: Session[] = [];
const tunnels: Tunnel[] = [];

const listing = (path: string): RemoteFile[] => {
  const mkFile = (name: string, size: number, mtime: number, dir = false): RemoteFile => ({
    name,
    dir,
    link: false,
    size,
    mtime,
    mode: 0o644,
  });
  if (path === "/home/deploy" || path === "") {
    return [
      mkFile("apps", 4096, 1732031111, true),
      mkFile("logs", 4096, 1732040000, true),
      mkFile("releases", 4096, 1732039000, true),
      mkFile("deploy.sh", 2841, 1732037000),
      mkFile("docker-compose.yml", 1904, 1732036500),
      mkFile("nginx.conf", 4210, 1732035200),
      mkFile("README.md", 8120, 1732033000),
      mkFile(".bashrc", 3771, 1732000000),
    ].sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  }
  if (path === "/home/deploy/apps") {
    return [mkFile("api", 4096, 1732031100, true), mkFile("worker", 4096, 1732031000, true), mkFile("web", 4096, 1732030900, true)];
  }
  return [];
};

const metrics: Metrics = {
  os: "Ubuntu 24.04.1 LTS",
  kernel: "6.8.0-45-generic",
  hostname: "prod-web-1",
  user: "deploy",
  uptime: "23 天 4 小时",
  load: "0.42 0.36 0.29",
  cpus: 8,
  shell: "/bin/bash",
  memory: { total: 16_911_106_048, used: 9_073_246_208 },
  disk: { total: 269_485_883_392, used: 138_512_236_544, avail: 130_973_646_848, mount: "/" },
};

const keys: LocalKey[] = [
  {
    file: "/Users/wander/.ssh/id_ed25519.pub",
    name: "id_ed25519",
    type: "ED25519",
    key: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyMaterialHere wander@laptop",
  },
  {
    file: "/Users/wander/.ssh/id_rsa.pub",
    name: "id_rsa",
    type: "RSA",
    key: "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQExample wander@laptop",
  },
];

function makeApi(label: string): PanelApi {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (event: string, payload: unknown) => {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  };
  const shellListeners = (event: string) => listeners.get(event) ?? new Set();

  const fakeShellOutput = (text: string) => {
    const session = sessions[0];
    if (!session) return;
    setTimeout(() => emit("shell:data", { sessionId: session.id, data: b64(text) }), 40);
  };

  const handlers: Record<string, (payload: any) => unknown> = {
    state: (): Snapshot => ({
      hosts: stateMode === "empty" ? [] : hosts,
      sessions,
      tunnels,
      settings: { strictHostKey: true },
      home: "/home/deploy",
      platform: "darwin",
      intent: intentMode ? { seq: 1, action: intentMode as "pick-host" | "new-host" } : null,
    }),
    "hosts.refresh": () => ({ count: hosts.length }),
    "hosts.favorite": (payload) => {
      const host = hosts.find((item) => item.id === payload.hostId);
      if (host) host.favorite = payload.favorite;
      setTimeout(() => emit("state", null), 10);
      return {};
    },
    "hosts.save": (payload) => ({ id: payload.host.id ?? `m_${payload.host.alias}` }),
    "hosts.remove": () => ({}),
    "credentials.save": () => ({}),
    "credentials.clear": () => ({}),
    connect: (payload: any) => {
      const host = hosts.find((item) => item.id === payload.hostId)!;
      const session: Session = {
        id: `s_${++seqCounter}`,
        hostId: host.id,
        alias: host.alias,
        hostname: host.hostname,
        user: host.user,
        port: host.port,
        status: "connected",
        connectedAt: Date.now(),
        latencyMs: 38,
        fingerprint: "SHA256:Zxk3N1Q0Y2YwZTBhYjM3NmY4ZDE0NDU3",
        hasShell: true,
      };
      sessions.push(session);
      setTimeout(() => emit("state", null), 10);
      return { sessionId: session.id };
    },
    disconnect: (payload: any) => {
      const index = sessions.findIndex((item) => item.id === payload.sessionId);
      if (index >= 0) sessions.splice(index, 1);
      setTimeout(() => emit("state", null), 10);
      return {};
    },
    "shell.open": () => {
      fakeShellOutput(
        "\u001b[38;5;245mWelcome to Ubuntu 24.04.1 LTS (GNU/Linux 6.8.0-45-generic x86_64)\u001b[0m\r\n\r\n" +
          "  System load:  0.42              Processes:             148\r\n" +
          "  Usage of /:   51.4% of 251.00GB Memory usage:          54%\r\n\r\n" +
          "\u001b[38;5;245mLast login: Tue Nov 19 09:12:44 from 10.0.0.7\u001b[0m\r\n" +
          "\u001b[38;5;114mdeploy@prod-web-1\u001b[0m:\u001b[38;5;110m~/apps\u001b[0m$ ",
      );
      return { shellId: "sh_1", buffer: "" };
    },
    "shell.write": (payload: any) => {
      const text = decodeURIComponent(escape(atob(payload.data)));
      if (text === "\r") fakeShellOutput("\r\n\u001b[38;5;114mdeploy@prod-web-1\u001b[0m:\u001b[38;5;110m~/apps\u001b[0m$ ");
      else fakeShellOutput(text);
      return {};
    },
    "shell.resize": () => ({}),
    "shell.close": () => ({}),
    metrics: () => metrics,
    "keys.local": () => ({ keys }),
    "keys.deploy": () => ({ deployed: true }),
    exec: () => ({
      stdout: "Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda1       251G  129G  122G  52% /\n",
      stderr: "",
      code: 0,
    }),
    "sftp.list": (payload: any) => {
      const path = payload.path || "/home/deploy";
      return { path, files: listing(path) };
    },
    "sftp.read": (payload: any) => ({
      content:
        "# deploy.sh — start the web tier\nset -euo pipefail\n\ncd \"$(dirname \"$0\")\"\ngit pull --ff-only\ndocker compose up -d --remove-orphans\ndocker compose ps\n",
    }),
    "sftp.write": () => ({ bytes: 0 }),
    "sftp.mkdir": () => ({}),
    "sftp.rename": () => ({}),
    "sftp.remove": () => ({}),
    "sftp.upload": () => ({}),
    "sftp.download": () => ({ name: "README.md", data: b64("# readme\n"), size: 8 }),
    "tunnel.add": (payload: any) => {
      tunnels.push({
        id: `t_${tunnels.length + 1}`,
        sessionId: payload.sessionId,
        alias: "prod-web-1",
        localPort: payload.localPort,
        remoteHost: payload.remoteHost,
        remotePort: payload.remotePort,
        connections: 0,
        startedAt: Date.now(),
      });
      setTimeout(() => emit("state", null), 10);
      return {};
    },
    "tunnel.remove": () => ({}),
    trustHostKey: () => ({}),
    "hosts.check": () => ({ reachable: true }),
  };

  return {
    plugin: { id: `ssh-deck-${label}`, name: "SSH Deck" },
    rpc: {
      invoke: async (channel, payload) => {
        if (stateMode === "loading" && channel === "state") return new Promise(() => {});
        if (stateMode === "error" && channel === "state") {
          return { ok: false, error: "无法读取 ~/.ssh/config（权限不足）", code: "config-unreadable" };
        }
        const handler = handlers[channel];
        if (!handler) throw new Error(`mock: no handler for ${channel}`);
        try {
          return { ok: true, data: handler(payload) };
        } catch (error) {
          return { ok: false, error: (error as Error).message, code: "mock" };
        }
      },
      on: (event, listener) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(listener);
        return () => listeners.get(event)?.delete(listener);
      },
    },
    events: { on: () => () => {} },
    ui: {
      toast: (message) => console.log("toast:", message),
      clipboard: { writeText: async () => {} },
      confirm: async () => true,
      input: async () => "new-folder",
    },
    services: { commands: { invoke: async () => ({}) } },
    i18n: { locale: "zh-CN" },
    store: { get: async () => ({}), set: async () => {} },
  } as PanelApi;
}

let seqCounter = 0;

createRoot(document.getElementById("frame")!).render(<App api={makeApi("preview")} />);

// Expose a way to pretend a command asked for the host picker.
Object.assign(window, {
  previewIntent: (action: "pick-host" | "new-host") => {
    console.log("intent", action);
  },
});