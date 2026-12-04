/** Host, session and RPC payload shapes. Owned by this plugin, not the host. */

export interface Host {
  id: string;
  alias: string;
  hostname: string;
  user: string;
  port: number;
  identityFile?: string;
  proxyJump?: string;
  source: "config" | "manual";
  favorite: boolean;
  tags: string[];
  note: string;
  group: string;
  auth: "key" | "password" | "agent";
  lastUsedAt?: number;
  hasPassword: boolean;
  hasPassphrase: boolean;
}

export interface Session {
  id: string;
  hostId: string;
  alias: string;
  hostname: string;
  user: string;
  port: number;
  status: "connected" | "closed";
  connectedAt: number;
  latencyMs: number;
  fingerprint?: string;
  proxyJump?: string;
  jumpSessionId?: string;
  hasShell: boolean;
}

export interface Tunnel {
  id: string;
  sessionId: string;
  alias: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  connections: number;
  startedAt: number;
}

export interface Snapshot {
  hosts: Host[];
  sessions: Session[];
  tunnels: Tunnel[];
  settings: { strictHostKey?: boolean; [key: string]: unknown };
  home: string;
  platform: string;
  intent?: Intent | null;
}

export interface Intent {
  seq: number;
  action: "pick-host" | "new-host";
  hostId?: string;
  at: number;
}

export interface Metrics {
  os?: string;
  kernel?: string;
  hostname?: string;
  user?: string;
  uptime?: string;
  load?: string;
  cpus?: number;
  shell?: string;
  memory?: { total: number; used: number };
  disk?: { total: number; used: number; avail: number; mount?: string };
}

export interface RemoteFile {
  name: string;
  dir: boolean;
  link: boolean;
  size: number;
  mtime: number;
  mode: number;
}

export interface LocalKey {
  file: string;
  name: string;
  key: string;
  type: string;
}

/** Result envelope every main-module handler returns. */
export type Reply<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; detail?: { fingerprint?: string; hostname?: string } };

export interface PanelApi {
  plugin: { id: string; name: string };
  rpc: {
    invoke: (channel: string, payload?: unknown) => Promise<unknown>;
    on: (event: string, listener: (payload: unknown) => void) => () => void;
  };
  events: { on: (name: string, listener: (payload: unknown) => void) => () => void };
  ui: {
    toast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
    clipboard: { writeText: (text: string) => Promise<void> };
    confirm: (options: { title: string; message?: string; confirmLabel?: string; cancelLabel?: string }) => Promise<boolean>;
    input: (options?: { title?: string; message?: string; placeholder?: string; value?: string }) => Promise<string | undefined>;
    /** Base64 bytes to a file chosen in the native save dialog. */
    saveBinaryFile: (input: {
      title?: string;
      defaultName: string;
      data: string;
      buttonLabel?: string;
    }) => Promise<string | undefined>;
  };
  services: { commands: { invoke: (id: string, args?: string) => Promise<unknown> } };
  i18n: { locale: string };
  store: { get: () => Promise<unknown>; set: (value: unknown) => Promise<void> };
}