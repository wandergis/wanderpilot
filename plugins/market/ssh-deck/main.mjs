/**
 * SSH Deck — Node half.
 *
 * Everything that touches a socket, a private key or the local filesystem lives
 * here: connection pool, interactive PTY channels, exec, SFTP, tunnels, key
 * deployment. The renderer only draws what these handlers return.
 */
import ssh2 from "ssh2";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const { Client } = ssh2;
const execFileP = promisify(execFile);

const HOME = homedir();
const DEFAULT_KEYS = ["id_ed25519", "id_ecdsa", "id_rsa"];

/** Runtime-only state. Sockets are never written to the store. */
const sessions = new Map();
const shells = new Map();
const tunnels = new Map();
let seq = 0;
let hooks = { emit: () => {}, log: console };

const uid = (prefix) => `${prefix}_${Date.now().toString(36)}_${(seq++).toString(36)}`;

/* ------------------------------------------------------------------ store */

const readStore = async (ctx) => (await ctx.store.get()) ?? {};

async function patchStore(ctx, patch) {
  const prev = (await ctx.store.get()) ?? {};
  await ctx.store.set({ ...prev, ...patch });
}

/* --------------------------------------------------------------- ssh config */

const expandHome = (p) => (p?.startsWith("~/") ? join(HOME, p.slice(2)) : p);

function parseSshConfig(text) {
  const blocks = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(\S+)(?:\s*=\s*|\s+)(.*)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === "host") {
      current = { patterns: value.split(/\s+/).filter(Boolean), sets: {} };
      blocks.push(current);
      continue;
    }
    if (!current) continue;
    if (key === "hostname") current.sets.hostname = value;
    else if (key === "user") current.sets.user = value;
    else if (key === "port") current.sets.port = Number(value) || undefined;
    else if (key === "identityfile") current.sets.identityFile = expandHome(value);
    else if (key === "proxyjump") current.sets.proxyJump = value;
  }

  // Later wildcard blocks are OpenSSH's defaults; take the last matching `Host *`.
  const defaults = {};
  for (const block of blocks) {
    if (block.patterns.some((p) => p === "*")) Object.assign(defaults, block.sets);
  }

  const hosts = [];
  for (const block of blocks) {
    for (const pattern of block.patterns) {
      if (/[*?!]/.test(pattern)) continue;
      const sets = block.sets;
      hosts.push({
        alias: pattern,
        hostname: sets.hostname ?? pattern,
        user: sets.user ?? defaults.user ?? process.env.USER ?? "root",
        port: sets.port ?? defaults.port ?? 22,
        identityFile: sets.identityFile ?? defaults.identityFile,
        proxyJump: sets.proxyJump ?? defaults.proxyJump,
        source: "config",
        raw: pattern,
      });
    }
  }
  const seen = new Set();
  return hosts.filter((h) => (seen.has(h.alias) ? false : seen.add(h.alias)));
}

async function readConfigHosts() {
  const path = join(HOME, ".ssh", "config");
  try {
    return parseSshConfig(await readFile(path, "utf8"));
  } catch {
    return [];
  }
}

/** Config hosts merged with the ones saved in the plugin store. */
async function listHosts(ctx) {
  const store = await readStore(ctx);
  const custom = Array.isArray(store.hosts) ? store.hosts : [];
  const config = await readConfigHosts();
  const secretKeys = await ctx.secrets.keys();
  const has = (kind, id) => secretKeys.includes(`${kind}:${id}`);

  const merged = [];
  const overrides = new Map();
  // `hidden` is how a host from `~/.ssh/config` is removed without editing a file
  // we do not own. It stays in the store so the decision survives a restart and
  // so `hosts.restore` has something to flip back.
  const hidden = new Set();
  for (const host of custom) {
    const id = host.id ?? `m_${host.alias}`;
    if (host.hidden) hidden.add(host.alias);
    overrides.set(host.alias, { ...host, id });
  }

  for (const host of config) {
    if (hidden.has(host.alias)) {
      overrides.delete(host.alias);
      continue;
    }
    const id = `c_${host.alias}`;
    const extra = overrides.get(host.alias);
    if (extra) overrides.delete(host.alias);
    merged.push({
      ...host,
      id,
      hostname: extra?.hostname || host.hostname,
      user: extra?.user || host.user,
      port: extra?.port || host.port,
      identityFile: extra?.identityFile || host.identityFile,
      favorite: Boolean(extra?.favorite),
      tags: extra?.tags ?? [],
      note: extra?.note ?? "",
      group: extra?.group ?? "",
      auth: extra?.auth ?? (host.identityFile ? "key" : "agent"),
      lastUsedAt: extra?.lastUsedAt,
      hasPassword: has("pwd", id),
      hasPassphrase: has("pass", id),
      overridden: Boolean(extra),
    });
  }

  for (const extra of overrides.values()) {
    if (extra.hidden) continue;
    const id = extra.id ?? `m_${extra.alias}`;
    merged.push({
      id,
      alias: extra.alias,
      hostname: extra.hostname || extra.alias,
      user: extra.user || process.env.USER || "root",
      port: extra.port || 22,
      identityFile: extra.identityFile,
      proxyJump: extra.proxyJump,
      source: "manual",
      favorite: Boolean(extra.favorite),
      tags: extra.tags ?? [],
      note: extra.note ?? "",
      group: extra.group ?? "",
      auth: extra.auth ?? (extra.identityFile ? "key" : "agent"),
      lastUsedAt: extra.lastUsedAt,
      hasPassword: has("pwd", id),
      hasPassphrase: has("pass", id),
    });
  }

  merged.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return a.alias.localeCompare(b.alias);
  });
  return merged;
}

async function findHost(ctx, hostId) {
  const hosts = await listHosts(ctx);
  const host = hosts.find((h) => h.id === hostId);
  if (!host) throw Object.assign(new Error("主机不存在，可能已从未知配置中移除"), { code: "no-host" });
  return host;
}

/* ---------------------------------------------------------------- known host */

const fingerprint = (key) => `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

async function knownHostKeys(hostname, port) {
  const target = port === 22 ? hostname : `[${hostname}]:${port}`;
  try {
    const { stdout } = await execFileP("ssh-keygen", ["-F", target], { timeout: 5000 });
    return stdout
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => line.trim().split(/\s+/).pop())
      .filter(Boolean);
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ connect */

/**
 * Every credential worth trying, in order. A key that fails to authenticate must
 * not stop a stored password — or ssh-agent — from being tried next.
 */
async function authStrategies(host, password, passphrase) {
  const explicit = host.identityFile ? expandHome(host.identityFile) : undefined;
  const discovered = DEFAULT_KEYS.map((name) => join(HOME, ".ssh", name)).find((path) => existsSync(path));
  const keyPath = explicit ?? discovered;

  const keys = [];
  if (keyPath) {
    try {
      const privateKey = await readFile(keyPath);
      keys.push({ kind: "key", label: keyPath, options: passphrase ? { privateKey, passphrase } : { privateKey } });
    } catch (error) {
      if (explicit) {
        throw Object.assign(new Error(`读取私钥失败：${explicit}（${error.message}）`), { code: "key-unreadable" });
      }
    }
  }

  const passwords = password ? [{ kind: "password", label: "密码", options: { password } }] : [];
  const agents = process.env.SSH_AUTH_SOCK
    ? [{ kind: "agent", label: "ssh-agent", options: { agent: process.env.SSH_AUTH_SOCK } }]
    : [];

  return host.auth === "password"
    ? [...passwords, ...keys, ...agents]
    : [...keys, ...passwords, ...agents];
}

/** Failures that no other credential can fix — retrying would only add latency. */
const FATAL_CONNECT = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|ENOTFOUND|getaddrinfo|Timed out while waiting|Client-timeout/i;

/**
 * Turns a transport error into something the reader can act on.
 *
 * ssh2 reports what its own state machine saw, which is precise and useless from
 * the outside: "Connection lost before handshake" says nothing about whether the
 * host is down, the port is wrong, or something in between hung up. The raw
 * string still goes to the log — that is what a bug report needs.
 *
 * Falls through to the original for anything unrecognised rather than claiming a
 * cause it cannot know.
 */
function describeConnectError(message) {
  if (/ECONNREFUSED/i.test(message)) return "端口没开：对方拒绝了这个端口的连接，检查 Port 和 sshd 是否在跑";
  if (/EHOSTUNREACH|ENETUNREACH/i.test(message)) return "网络到不了那台主机，检查地址或 VPN";
  if (/ENOTFOUND|getaddrinfo|EAI_AGAIN/i.test(message)) return "域名解析失败：HostName 拼写错了，或本机 DNS 有问题";
  if (/ETIMEDOUT|Timed out while waiting|Client-timeout/i.test(message)) return "连上了但一直没有回话，对方可能卡住或被防火墙静默丢弃";
  if (/before handshake/i.test(message)) return "连接被对方中断了：端口是通的，但还没来得及协商就断开了";
  return message;
}

/**
 * A `ProxyJump` host has no route from this machine, so the socket has to come
 * from a channel opened on the jump host. `user@host:port` is the OpenSSH form;
 * a comma list means several hops and only the last one dials the target.
 */
async function openJump(ctx, host, depth) {
  const spec = host.proxyJump?.split(",").pop()?.trim();
  if (!spec) return undefined;
  if (depth > 2) {
    throw Object.assign(new Error("ProxyJump 嵌套超过 2 跳"), { code: "jump-too-deep" });
  }
  const parsed = spec.match(/^(?:([^@]+)@)?(?:\[([^\]]+)\]|([^:]+))(?::(\d+))?$/);
  if (!parsed) {
    throw Object.assign(new Error(`无法解析 ProxyJump：${spec}`), { code: "jump-invalid" });
  }
  const [, jumpUser, bracketed, plain, jumpPort] = parsed;
  const name = bracketed ?? plain;

  // Reuse the config entry when the jump host is one too, so its key and user
  // apply — that is what `ProxyJump bastion` means in a ~/.ssh/config.
  const known = (await listHosts(ctx)).find((item) => item.alias === name || item.hostname === name);
  const jumpHost = known ?? {
    id: `jump:${name}`,
    alias: name,
    hostname: name,
    user: jumpUser ?? process.env.USER ?? "root",
    port: Number(jumpPort) || 22,
    source: "config",
    auth: "agent",
  };

  const session = await connectHost(ctx, jumpHost, {}, depth + 1);
  const stream = await new Promise((resolve, reject) => {
    session.client.forwardOut("127.0.0.1", 0, host.hostname, host.port, (error, channel) => {
      if (error) {
        reject(
          Object.assign(new Error(`经由 ${session.alias} 打开通道失败：${error.message}`), {
            code: "jump-failed",
          }),
        );
        return;
      }
      resolve(channel);
    });
  });
  return { stream, session };
}

async function connectHost(ctx, host, input = {}, depth = 0) {
  const settings = await ctx.settings.get();
  const strict = settings.strictHostKey !== false;
  const store = await readStore(ctx);
  const trusted = { ...(store.trusted ?? {}) };

  const password = input.password ?? (await ctx.secrets.get(`pwd:${host.id}`));
  const passphrase = input.passphrase ?? (await ctx.secrets.get(`pass:${host.id}`));
  const strategies = await authStrategies(host, password, passphrase);
  const known = strict ? await knownHostKeys(host.hostname, host.port) : [];
  const jump = host.proxyJump ? await openJump(ctx, host, depth) : undefined;
  const started = Date.now();

  let client = null;
  let verifiedFingerprint;
  let failure = { code: "auth-failed", message: "没有可用的认证方式，请为这台主机补充密码或私钥", label: null };
  let sawPassphrase = false;

  for (const strategy of strategies) {
    const candidate = new Client();
    let rejected;
    verifiedFingerprint = undefined;

    const config = {
      host: host.hostname,
      port: host.port,
      username: host.user,
      ...(jump ? { sock: jump.stream } : {}),
      readyTimeout: 20_000,
      keepaliveInterval: 15_000,
      keepaliveCountMax: 4,
      hostVerifier: (key) => {
        const fp = fingerprint(key);
        verifiedFingerprint = fp;
        if (!strict || trusted[host.hostname] === fp) return true;
        rejected = fp;
        return false;
      },
      ...strategy.options,
    };

    try {
      await new Promise((resolve, reject) => {
        candidate.on("ready", resolve).on("error", reject).connect(config);
      });
      client = candidate;
      break;
    } catch (error) {
      candidate.end();
      const message = String(error?.message ?? error);

      if (rejected) {
        if (await knownKeysMatch(host, rejected, known)) {
          // OpenSSH already trusts this key; remember it here and start over.
          trusted[host.hostname] = rejected;
          await patchStore(ctx, { trusted });
          return connectHost(ctx, host, { ...input, password, passphrase });
        }
        throw Object.assign(new Error("未知的主机密钥，需要你确认指纹"), {
          code: "unknown-host-key",
          fingerprint: rejected,
          hostname: host.hostname,
        });
      }

      if (FATAL_CONNECT.test(message)) {
        throw Object.assign(new Error(describeConnectError(message)), {
          code: "connect-failed",
          raw: message,
        });
      }
      if (/passphrase|Encrypted/i.test(message)) {
        sawPassphrase = true;
        failure = { code: "passphrase-required", message, label: strategy.label };
        continue;
      }
      if (/authentication methods failed|All configured authentication|Permission denied|Too many authentication/i.test(message)) {
        if (!sawPassphrase) failure = { code: "auth-failed", message, label: strategy.label };
        continue;
      }
      // Not a credential problem and not a dial failure: the handshake broke.
      throw Object.assign(new Error(describeConnectError(message)), {
        code: "connect-failed",
        raw: message,
      });
    }
  }

  if (!client) {
    jump?.stream.destroy();
    throw Object.assign(new Error(failure.message), { code: failure.code, method: failure.label });
  }

  const session = {
    id: uid("s"),
    hostId: host.id,
    alias: host.alias,
    hostname: host.hostname,
    user: host.user,
    port: host.port,
    client,
    connectedAt: Date.now(),
    latencyMs: Date.now() - started,
    status: "connected",
    fingerprint: verifiedFingerprint,
    jumpSessionId: jump?.session.id,
    proxyJump: host.proxyJump,
    sftpPromise: null,
    shell: null,
  };
  sessions.set(session.id, session);

  client.on("close", () => {
    session.status = "closed";
    closeShellsOf(session);
    for (const [id, tunnel] of tunnels) {
      if (tunnel.sessionId === session.id) stopTunnel(id);
    }
    // A host reached through this one loses its transport with it: leaving the
    // entry in the list would only advertise a dead session.
    for (const [id, other] of [...sessions]) {
      if (other.jumpSessionId === session.id) other.client.end();
      if (other.jumpSessionId === session.id) sessions.delete(id);
    }
    sessions.delete(session.id);
    emit("state", null);
  });
  client.on("error", (error) => {
    hooks.log?.warn?.(`会话 ${session.alias} 断开：${error.message}`);
  });

  await patchStoreHost(ctx, host.id, { lastUsedAt: Date.now() });
  emit("state", null);
  return session;
}

async function knownKeysMatch(host, fingerprintValue, keys) {
  const { createHash: hash } = await import("node:crypto");
  const digest = fingerprintValue.replace("SHA256:", "");
  return keys.some((b64) => {
    const raw = Buffer.from(b64, "base64");
    return hash("sha256").update(raw).digest("base64").replace(/=+$/, "") === digest;
  });
}

async function patchStoreHost(ctx, hostId, patch) {
  const store = await readStore(ctx);
  const hosts = Array.isArray(store.hosts) ? store.hosts : [];
  const index = hosts.findIndex((h) => (h.id ?? `m_${h.alias}`) === hostId || `c_${h.alias}` === hostId);
  if (index >= 0) hosts[index] = { ...hosts[index], ...patch, id: hostId };
  else hosts.push({ id: hostId, alias: hostId.replace(/^[cm]_/, ""), ...patch });
  await patchStore(ctx, { hosts });
}

/* -------------------------------------------------------------- rpc events */

let emitTarget;
function emit(event, payload) {
  try {
    emitTarget?.(event, payload);
  } catch {
    /* renderer gone — nothing to do */
  }
}

const publicSession = (s) => ({
  id: s.id,
  hostId: s.hostId,
  alias: s.alias,
  hostname: s.hostname,
  user: s.user,
  port: s.port,
  status: s.status,
  connectedAt: s.connectedAt,
  latencyMs: s.latencyMs,
  fingerprint: s.fingerprint,
  proxyJump: s.proxyJump,
  jumpSessionId: s.jumpSessionId,
  hasShell: Boolean(s.shell),
});

async function snapshot(ctx) {
  const store = await readStore(ctx);
  const hidden = (Array.isArray(store.hosts) ? store.hosts : []).filter((h) => h.hidden);
  return {
    hosts: await listHosts(ctx),
    // Counted, not listed: the point is to tell the person their removal can be
    // undone, not to show them what they removed. One button restores all.
    hiddenCount: hidden.length,
    sessions: [...sessions.values()].map(publicSession),
    tunnels: [...tunnels.values()].map(({ server, ...rest }) => rest),
    settings: await ctx.settings.get(),
    home: HOME,
    platform: process.platform,
  };
}

/* ------------------------------------------------------------------- shells */

function closeShellsOf(session) {
  for (const [id, shell] of shells) {
    if (shell.session.id === session.id) {
      shells.delete(id);
      try {
        shell.stream.close();
      } catch {
        /* already gone */
      }
    }
  }
  session.shell = null;
}

function bufferAppend(shell, chunk) {
  // Raw bytes, not base64: base64 chunks only concatenate when each one is a
  // multiple of three bytes, so joining them corrupts the replay.
  shell.chunks.push(chunk);
  shell.size += chunk.length;
  while (shell.size > 400_000 && shell.chunks.length > 1) {
    shell.size -= shell.chunks.shift().length;
  }
}

function shellBuffer(shell) {
  return Buffer.concat(shell.chunks).toString("base64");
}

async function openShell(session, cols = 100, rows = 30) {
  if (session.shell) return session.shell;
  const stream = await new Promise((resolve, reject) => {
    session.client.shell({ term: "xterm-256color", cols, rows }, (error, value) => {
      if (error) reject(error);
      else resolve(value);
    });
  });
  const shell = { id: uid("sh"), session, stream, chunks: [], size: 0 };
  shells.set(shell.id, shell);
  session.shell = shell;

  stream.on("data", (chunk) => {
    bufferAppend(shell, chunk);
    emit("shell:data", { shellId: shell.id, sessionId: session.id, data: chunk.toString("base64") });
  });
  stream.stderr?.on("data", (chunk) => {
    bufferAppend(shell, chunk);
    emit("shell:data", { shellId: shell.id, sessionId: session.id, data: chunk.toString("base64") });
  });
  stream.on("close", () => {
    shells.delete(shell.id);
    if (session.shell === shell) session.shell = null;
    emit("shell:exit", { shellId: shell.id, sessionId: session.id });
  });
  return shell;
}

/* --------------------------------------------------------------------- exec */

function execCommand(client, command, timeoutMs = 60_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Object.assign(new Error(`命令超时（${Math.round(timeoutMs / 1000)}s）`), { code: "timeout" }));
    }, timeoutMs);

    client.exec(command, { env: { LANG: "C.UTF-8" } }, (error, stream) => {
      if (error) {
        clearTimeout(timer);
        return reject(error);
      }
      let stdout = "";
      let stderr = "";
      let code = 0;
      stream.on("data", (chunk) => {
        stdout += chunk;
        if (stdout.length > 2_000_000) stdout = stdout.slice(-1_500_000);
      });
      stream.stderr.on("data", (chunk) => {
        stderr += chunk;
        if (stderr.length > 400_000) stderr = stderr.slice(-300_000);
      });
      stream.on("exit", (exitCode) => {
        code = exitCode ?? 0;
      });
      stream.on("close", () => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code });
      });
      stream.on("error", (streamError) => {
        clearTimeout(timer);
        reject(streamError);
      });
    });
  });
}

/* --------------------------------------------------------------------- sftp */

/**
 * The SFTP channel for a session, opened once.
 *
 * Bounded on purpose. A host can accept the SSH connection and then ignore the
 * `sftp` subsystem request — GitHub and most git servers do exactly that —
 * leaving ssh2's callback with nothing to answer. Without a deadline the Files
 * tab sits on an empty list forever and looks like a bug in the panel, which is
 * the least useful of the available outcomes.
 */
function sftpOf(session, timeoutMs = 10_000) {
  if (!session.sftpPromise) {
    session.sftpPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          Object.assign(
            new Error("这台主机没有 SFTP：它接受 SSH，但没有 sftp 子系统（git 服务器常见）"),
            { code: "no-sftp" },
          ),
        );
      }, timeoutMs);
      session.client.sftp((error, sftp) => {
        clearTimeout(timer);
        if (error) {
          reject(
            Object.assign(
              new Error("这台主机没有 SFTP：它接受 SSH，但没有 sftp 子系统（git 服务器常见）"),
              { code: "no-sftp", raw: String(error?.message ?? error) },
            ),
          );
          return;
        }
        resolve(sftp);
      });
    });
    // A rejected promise is cached, so the next attempt answers immediately
    // instead of waiting out the deadline again.
    session.sftpPromise.catch(() => {});
  }
  return session.sftpPromise;
}

const sftpCall = (sftp, method, ...args) =>
  new Promise((resolve, reject) => {
    sftp[method](...args, (error, value) => (error ? reject(error) : resolve(value)));
  });

const MODE_DIR = 0o040000;
const MODE_LINK = 0o120000;

async function sftpList(session, path) {
  const sftp = await sftpOf(session);
  const target = path || (await sftpCall(sftp, "realpath", "."));
  const entries = await sftpCall(sftp, "readdir", target);
  const files = entries.map((entry) => {
    const mode = entry.attrs.mode ?? 0;
    return {
      name: entry.filename,
      dir: (mode & MODE_DIR) === MODE_DIR,
      link: (mode & MODE_LINK) === MODE_LINK,
      size: entry.attrs.size ?? 0,
      mtime: (entry.attrs.mtime ?? 0) * 1000,
      mode: mode & 0o777,
    };
  });
  files.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  return { path: target, files };
}

async function sftpRead(session, path, limit = 1_500_000) {
  const sftp = await sftpOf(session);
  const stats = await sftpCall(sftp, "stat", path);
  if ((stats.size ?? 0) > limit) {
    throw Object.assign(new Error("文件太大，不适合在面板里打开"), { code: "too-large", size: stats.size });
  }
  const buffer = await sftpCall(sftp, "readFile", path);
  return buffer.toString("utf8");
}

async function sftpDownload(session, path, limit = 64 * 1024 * 1024) {
  const sftp = await sftpOf(session);
  const stats = await sftpCall(sftp, "stat", path);
  if ((stats.size ?? 0) > limit) {
    throw Object.assign(new Error("文件超过 64MB，请用 scp 传输"), { code: "too-large", size: stats.size });
  }
  const buffer = await sftpCall(sftp, "readFile", path);
  return { name: path.split("/").pop(), data: buffer.toString("base64"), size: buffer.length };
}

/* ------------------------------------------------------------------ tunnels */

async function startTunnel(session, spec) {
  const id = uid("t");
  const server = createServer((socket) => {
    session.client.forwardOut("127.0.0.1", 0, spec.remoteHost, spec.remotePort, (error, stream) => {
      const tunnel = tunnels.get(id);
      if (tunnel) tunnel.connections += 1;
      if (error) {
        socket.destroy();
        return;
      }
      socket.pipe(stream).pipe(socket);
      socket.on("error", () => stream.destroy());
      stream.on("error", () => socket.destroy());
      stream.on("close", () => socket.destroy());
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(spec.localPort, "127.0.0.1", resolve);
  });
  tunnels.set(id, {
    id,
    sessionId: session.id,
    alias: session.alias,
    localPort: spec.localPort,
    remoteHost: spec.remoteHost,
    remotePort: spec.remotePort,
    connections: 0,
    startedAt: Date.now(),
    server,
  });
  emit("state", null);
  return id;
}

function stopTunnel(id) {
  const tunnel = tunnels.get(id);
  if (!tunnel) return false;
  try {
    tunnel.server.close();
  } catch {
    /* already closed */
  }
  tunnels.delete(id);
  emit("state", null);
  return true;
}

/* --------------------------------------------------------------- metrics */

const METRIC_SCRIPT = [
  'echo "§os"; (grep -m1 PRETTY_NAME /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d \'"\') || uname -s',
  'echo "§kernel"; uname -srm',
  'echo "§hostname"; hostname 2>/dev/null',
  'echo "§who"; whoami 2>/dev/null',
  'echo "§uptime"; (uptime -p 2>/dev/null || uptime 2>/dev/null)',
  'echo "§load"; (cut -d" " -f1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d "{}")',
  'echo "§cpu"; (nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 1)',
  'echo "§mem"; (free -k 2>/dev/null | sed -n "2p")',
  'echo "§disk"; (df -kP / 2>/dev/null | tail -1)',
  'echo "§shell"; echo $SHELL',
  'echo "§end"',
].join("\n");

function parseMetrics(text) {
  const sections = {};
  let current = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("§")) {
      current = line.slice(1).trim();
      sections[current] = [];
    } else if (current) sections[current].push(line);
  }
  const first = (key) => (sections[key] ?? []).join(" ").trim() || undefined;
  const result = {
    os: first("os"),
    kernel: first("kernel"),
    hostname: first("hostname"),
    user: first("who"),
    uptime: first("uptime"),
    load: first("load"),
    cpus: Number(first("cpu")) || undefined,
    shell: first("shell"),
  };
  const mem = (first("mem") ?? "").split(/\s+/).filter(Boolean);
  if (mem.length >= 3) result.memory = { total: Number(mem[1]) * 1024, used: Number(mem[2]) * 1024 };
  const disk = (first("disk") ?? "").split(/\s+/).filter(Boolean);
  if (disk.length >= 4) {
    result.disk = { total: Number(disk[1]) * 1024, used: Number(disk[2]) * 1024, avail: Number(disk[3]) * 1024, mount: disk[5] };
  }
  return result;
}

/* ------------------------------------------------------------ local keys */

async function localPublicKeys() {
  const found = [];
  for (const name of [...DEFAULT_KEYS, "id_ecdsa_sk", "id_ed25519_sk"]) {
    const file = join(HOME, ".ssh", `${name}.pub`);
    if (!existsSync(file)) continue;
    try {
      const text = (await readFile(file, "utf8")).trim();
      found.push({ file, name, key: text, type: text.split(/\s+/)[0] });
    } catch {
      /* unreadable */
    }
  }
  return found;
}

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");

async function deployKey(session, publicKey) {
  const encoded = b64(publicKey.trim());
  const script = [
    "set -e",
    'mkdir -p "$HOME/.ssh"',
    'chmod 700 "$HOME/.ssh"',
    'touch "$HOME/.ssh/authorized_keys"',
    'chmod 600 "$HOME/.ssh/authorized_keys"',
    `KEY=$(printf '%s' '${encoded}' | base64 -d)`,
    'grep -qxF "$KEY" "$HOME/.ssh/authorized_keys" || printf "%s\\n" "$KEY" >> "$HOME/.ssh/authorized_keys"',
    'echo ok',
  ].join("\n");
  const result = await execCommand(session.client, script, 20_000);
  if (result.code !== 0) throw new Error(result.stderr.trim() || "写入 authorized_keys 失败");
  return true;
}
/* ------------------------------------------------------------------ intent */

let intentSeq = 0;
let lastIntent = null;

function pushIntent(action, hostId) {
  lastIntent = { seq: ++intentSeq, action, hostId, at: Date.now() };
  emit("intent", lastIntent);
}

/* ------------------------------------------------------------------- plugin */

const ok = (data) => ({ ok: true, data });
const fail = (error) => ({
  ok: false,
  error: String(error?.message ?? error),
  code: error?.code,
  detail: error?.fingerprint ? { fingerprint: error.fingerprint, hostname: error.hostname } : undefined,
});

const wrap = (fn) => async (payload) => {
  try {
    return ok(await fn(payload ?? {}));
  } catch (error) {
    // Log the transport's own wording when there is one. `message` is what the
    // reader sees, and it is a translation — a bug report needs the original.
    hooks.log?.warn?.(`ssh: ${error?.raw ?? error?.message ?? error}`);
    return fail(error);
  }
};

const getSession = (sessionId) => {
  const session = sessions.get(sessionId);
  if (!session) throw Object.assign(new Error("会话已断开"), { code: "no-session" });
  return session;
};

export async function activate(ctx) {
  hooks = { emit: (event, payload) => ctx.rpc.emit(event, payload), log: ctx.log };
  emitTarget = (event, payload) => ctx.rpc.emit(event, payload);

  // A fresh snapshot on every mutation keeps the renderer dumb and stateless.
  ctx.rpc.on?.("state:push", () => emit("state", null));

  const sendState = async () => emit("state", await snapshot(ctx).catch(() => null));
  sendState();

  /* ------------------------------------------------------------- hosts */

  ctx.rpc.handle("state", wrap(async () => ({ ...(await snapshot(ctx)), intent: lastIntent })));
  ctx.rpc.handle("hosts.refresh", wrap(async () => ({ ...(await snapshot(ctx)), intent: lastIntent })));

  /**
   * Undo every removal in one step.
   *
   * Removal is not deletion — a `~/.ssh/config` host is only marked hidden — but
   * from the panel a hidden row is indistinguishable from a deleted one. Without
   * this, a mistaken removal had no way back short of editing the plugin store.
   */
  ctx.rpc.handle(
    "hosts.restore",
    wrap(async () => {
      const store = await readStore(ctx);
      const hosts = (Array.isArray(store.hosts) ? store.hosts : []).map((h) =>
        h.hidden ? { ...h, hidden: false } : h,
      );
      await patchStore(ctx, { hosts });
      await sendState();
      return true;
    }),
  );

  ctx.rpc.handle(
    "hosts.save",
    wrap(async ({ host }) => {
      if (!host?.alias) throw new Error("别名不能为空");
      const store = await readStore(ctx);
      const hosts = Array.isArray(store.hosts) ? [...store.hosts] : [];
      const id = host.id ?? `m_${host.alias.trim()}`;
      const index = hosts.findIndex((h) => (h.id ?? `m_${h.alias}`) === id);
      const record = {
        id,
        alias: host.alias.trim(),
        hostname: host.hostname?.trim() || host.alias.trim(),
        user: host.user?.trim() || process.env.USER || "root",
        port: Number(host.port) || 22,
        identityFile: host.identityFile?.trim() || undefined,
        auth: host.auth ?? "agent",
        favorite: Boolean(host.favorite),
        tags: host.tags ?? [],
        note: host.note ?? "",
        group: host.group ?? "",
        updatedAt: Date.now(),
        // Editing a host you had removed from the list means you want it back.
        // Without this the save would succeed and the row would stay invisible,
        // which reads as "saving is broken".
        hidden: false,
      };
      if (index >= 0) hosts[index] = { ...hosts[index], ...record };
      else hosts.push(record);
      await patchStore(ctx, { hosts });
      await sendState();
      return { id };
    }),
  );

  ctx.rpc.handle(
    "hosts.remove",
    wrap(async ({ hostId }) => {
      // A live session owns the host entry it was opened from. Removing the row
      // out from under it would leave a connected session pointing at nothing
      // and, worse, make the next connect to that alias look like a fresh one.
      const live = [...sessions.values()].find((s) => s.hostId === hostId);
      if (live) {
        throw Object.assign(new Error(`${live.alias} 还连着，先断开再移除`), { code: "host-busy" });
      }

      const store = await readStore(ctx);
      const hosts = Array.isArray(store.hosts) ? [...store.hosts] : [];
      // Match the way `listHosts` builds ids. A host from `~/.ssh/config` is
      // `c_<alias>`; a stored one is its own id or `m_<alias>`. The old filter
      // only compared the stored id, so removing a config host found nothing,
      // reported success, and the row reappeared on the next refresh — the file
      // was never the thing being deleted.
      const alias = hostId.replace(/^[cm]_/, "");
      const index = hosts.findIndex(
        (h) => (h.id ?? `m_${h.alias}`) === hostId || `c_${h.alias}` === hostId || h.alias === alias,
      );

      if (hostId.startsWith("c_")) {
        // That alias lives in a file we do not own. Hide it here instead of
        // editing someone's ssh config behind their back; the row disappears
        // from this panel and the entry in the file is untouched.
        const entry = index >= 0 ? hosts[index] : { id: hostId, alias };
        const next = { ...entry, id: hostId, alias, hidden: true };
        if (index >= 0) hosts[index] = next;
        else hosts.push(next);
      } else if (index >= 0) {
        hosts.splice(index, 1);
      }

      await patchStore(ctx, { hosts });
      for (const kind of ["pwd", "pass"]) {
        await ctx.secrets.delete(`${kind}:${hostId}`).catch(() => {});
        // The password may have been saved under the alias-derived id instead.
        await ctx.secrets.delete(`${kind}:m_${alias}`).catch(() => {});
        await ctx.secrets.delete(`${kind}:c_${alias}`).catch(() => {});
      }
      await sendState();
      return true;
    }),
  );

  ctx.rpc.handle(
    "hosts.favorite",
    wrap(async ({ hostId, favorite }) => {
      await patchStoreHost(ctx, hostId, { favorite });
      await sendState();
      return true;
    }),
  );

  ctx.rpc.handle(
    "hosts.check",
    wrap(async ({ hostId }) => {
      const host = await findHost(ctx, hostId);
      const started = Date.now();
      await knownHostKeys(host.hostname, host.port);
      return { reachable: existsSync(join(HOME, ".ssh")), ms: Date.now() - started };
    }),
  );

  /* -------------------------------------------------------- credentials */

  ctx.rpc.handle(
    "credentials.save",
    wrap(async ({ hostId, password, passphrase }) => {
      if (password) await ctx.secrets.set(`pwd:${hostId}`, password);
      if (passphrase) await ctx.secrets.set(`pass:${hostId}`, passphrase);
      await sendState();
      return true;
    }),
  );

  ctx.rpc.handle(
    "credentials.clear",
    wrap(async ({ hostId, kind }) => {
      await ctx.secrets.delete(kind === "password" ? `pwd:${hostId}` : `pass:${hostId}`);
      await sendState();
      return true;
    }),
  );

  ctx.rpc.handle(
    "trustHostKey",
    wrap(async ({ hostname, fingerprint: fp }) => {
      const store = await readStore(ctx);
      await patchStore(ctx, { trusted: { ...(store.trusted ?? {}), [hostname]: fp } });
      return true;
    }),
  );

  /* ------------------------------------------------------------ sessions */

  ctx.rpc.handle(
    "connect",
    wrap(async ({ hostId, password, passphrase, persist = true }) => {
      const host = await findHost(ctx, hostId);
      const existing = [...sessions.values()].find((s) => s.hostId === hostId);
      if (existing) return { sessionId: existing.id };
      if (password && persist !== false) await ctx.secrets.set(`pwd:${hostId}`, password).catch(() => {});
      if (passphrase && persist !== false) await ctx.secrets.set(`pass:${hostId}`, passphrase).catch(() => {});
      const session = await connectHost(ctx, host, { password, passphrase });
      // No PTY here on purpose: some hosts (git servers, appliances) refuse one,
      // and the Files / Info tabs must stay usable. The terminal asks for it.
      return { sessionId: session.id };
    }),
  );

  ctx.rpc.handle(
    "disconnect",
    wrap(async ({ sessionId }) => {
      const session = sessions.get(sessionId);
      if (!session) return true;
      closeShellsOf(session);
      session.client.end();
      sessions.delete(sessionId);
      emit("state", null);
      return true;
    }),
  );

  /* -------------------------------------------------------------- shells */

  ctx.rpc.handle(
    "shell.open",
    wrap(async ({ sessionId, cols, rows }) => {
      const session = getSession(sessionId);
      const shell = await openShell(session, cols, rows);
      return { shellId: shell.id, buffer: shellBuffer(shell) };
    }),
  );

  ctx.rpc.handle(
    "shell.write",
    wrap(async ({ shellId, data }) => {
      const shell = shells.get(shellId);
      if (!shell) return false;
      shell.stream.write(Buffer.from(data, "base64"));
      return true;
    }),
  );

  ctx.rpc.handle(
    "shell.resize",
    wrap(async ({ shellId, cols, rows }) => {
      const shell = shells.get(shellId);
      if (!shell) return false;
      shell.stream.setWindow(rows, cols, 0, 0);
      return true;
    }),
  );

  ctx.rpc.handle("shell.close", wrap(async ({ shellId }) => {
    const shell = shells.get(shellId);
    if (!shell) return false;
    shells.delete(shellId);
    if (shell.session.shell === shell) shell.session.shell = null;
    shell.stream.close();
    return true;
  }));

  /* ---------------------------------------------------------------- exec */

  ctx.rpc.handle(
    "exec",
    wrap(async ({ sessionId, command, timeoutMs }) => {
      const session = getSession(sessionId);
      if (!command?.trim()) throw new Error("命令为空");
      return execCommand(session.client, command, Math.min(timeoutMs ?? 60_000, 300_000));
    }),
  );

  /* ---------------------------------------------------------------- sftp */

  ctx.rpc.handle("sftp.list", wrap(async ({ sessionId, path }) => sftpList(getSession(sessionId), path)));
  ctx.rpc.handle("sftp.read", wrap(async ({ sessionId, path }) => ({ content: await sftpRead(getSession(sessionId), path) })));
  ctx.rpc.handle(
    "sftp.write",
    wrap(async ({ sessionId, path, content }) => {
      const session = getSession(sessionId);
      const sftp = await sftpOf(session);
      await sftpCall(sftp, "writeFile", path, Buffer.from(content, "utf8"));
      return true;
    }),
  );
  ctx.rpc.handle("sftp.download", wrap(async ({ sessionId, path }) => sftpDownload(getSession(sessionId), path)));
  ctx.rpc.handle(
    "sftp.upload",
    wrap(async ({ sessionId, dir, name, data }) => {
      const session = getSession(sessionId);
      const sftp = await sftpOf(session);
      const buffer = Buffer.from(data, "base64");
      await sftpCall(sftp, "writeFile", `${dir.replace(/\/$/, "")}/${name}`, buffer);
      return { size: buffer.length };
    }),
  );
  ctx.rpc.handle(
    "sftp.mkdir",
    wrap(async ({ sessionId, path }) => {
      const sftp = await sftpOf(getSession(sessionId));
      await sftpCall(sftp, "mkdir", path);
      return true;
    }),
  );
  ctx.rpc.handle(
    "sftp.rename",
    wrap(async ({ sessionId, from, to }) => {
      const sftp = await sftpOf(getSession(sessionId));
      await sftpCall(sftp, "rename", from, to);
      return true;
    }),
  );
  ctx.rpc.handle(
    "sftp.remove",
    wrap(async ({ sessionId, path, dir }) => {
      const sftp = await sftpOf(getSession(sessionId));
      await sftpCall(sftp, dir ? "rmdir" : "unlink", path);
      return true;
    }),
  );
  ctx.rpc.handle(
    "sftp.chmod",
    wrap(async ({ sessionId, path, mode }) => {
      const sftp = await sftpOf(getSession(sessionId));
      await sftpCall(sftp, "chmod", path, Number(mode));
      return true;
    }),
  );

  /* ------------------------------------------------------------- tunnels */

  ctx.rpc.handle(
    "tunnel.add",
    wrap(async ({ sessionId, localPort, remoteHost, remotePort }) => {
      const session = getSession(sessionId);
      const port = Number(localPort);
      if (!port || port < 1 || port > 65535) throw new Error("本地端口需在 1–65535 之间");
      if (!remoteHost?.trim()) throw new Error("目标主机不能为空");
      const id = await startTunnel(session, {
        localPort: port,
        remoteHost: remoteHost.trim(),
        remotePort: Number(remotePort) || port,
      });
      await sendState();
      return { id };
    }),
  );
  ctx.rpc.handle(
    "tunnel.remove",
    wrap(async ({ id }) => {
      stopTunnel(id);
      await sendState();
      return true;
    }),
  );

  /* ------------------------------------------------------------- metrics */

  ctx.rpc.handle(
    "metrics",
    wrap(async ({ sessionId }) => {
      const session = getSession(sessionId);
      const result = await execCommand(session.client, METRIC_SCRIPT, 20_000);
      return parseMetrics(result.stdout);
    }),
  );

  /* ---------------------------------------------------------------- keys */

  ctx.rpc.handle("keys.local", wrap(async () => ({ keys: await localPublicKeys() })));
  ctx.rpc.handle(
    "keys.deploy",
    wrap(async ({ sessionId, publicKey }) => {
      const session = getSession(sessionId);
      await deployKey(session, publicKey);
      return true;
    }),
  );

  /* ------------------------------------------------------------ commands */

  const withPanelHint = (notifyText) => (ctx) => {
    // The right-hand panel is always mounted; a toast nudges the user there.
    if (notifyText) ctx.notify(notifyText, "info");
  };

  ctx.commands.handle("ssh.refresh", async () => {
    await sendState();
    ctx.notify("已重新扫描 ~/.ssh/config", "success");
    return { refresh: true, data: { hosts: (await listHosts(ctx)).length } };
  });

  ctx.commands.handle("ssh.connect", async () => {
    pushIntent("pick-host");
    return { refresh: true, data: { ok: true } };
  });

  ctx.commands.handle("ssh.new-host", async () => {
    pushIntent("new-host");
    return { refresh: true, data: { ok: true } };
  });

  /* -------------------------------------------------------------- tools */

  ctx.agent.registerTool({
    name: "ssh_hosts",
    label: "SSH hosts",
    description: "列出已配置的 SSH 主机（来自 ~/.ssh/config 与 SSH Deck 里手工添加的条目）。",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      const hosts = await listHosts(ctx);
      if (hosts.length === 0) return { text: "没有找到任何 SSH 主机（~/.ssh/config 为空）。", details: { hosts: [] } };
      const lines = hosts.map(
        (h) => `${h.alias}\t${h.user}@${h.hostname}:${h.port}${h.favorite ? "\t收藏" : ""}${h.note ? `\t${h.note}` : ""}`,
      );
      return { text: lines.join("\n"), details: { hosts } };
    },
  });

  ctx.agent.registerTool({
    name: "ssh_exec",
    label: "SSH exec",
    description:
      "在一台已配置的 SSH 主机上执行命令并返回 stdout/stderr。会复用 SSH Deck 面板里建立的连接；主机密钥未确认时需要在面板里点一次“信任”。",
    parameters: {
      type: "object",
      properties: {
        host: { type: "string", description: "主机别名（如 prod-web）或 host id" },
        command: { type: "string", description: "要执行的 shell 命令" },
        timeoutMs: { type: "number", description: "超时毫秒数，默认 60000" },
      },
      required: ["host", "command"],
      additionalProperties: false,
    },
    async execute(input, runtime) {
      const hosts = await listHosts(ctx);
      const host = hosts.find((h) => h.alias === input.host || h.id === input.host);
      if (!host) {
        return { text: `未找到主机 ${input.host}。已有：${hosts.map((h) => h.alias).join(", ") || "（无）"}`, details: { error: "no-host" } };
      }
      let session = [...sessions.values()].find((s) => s.hostId === host.id);
      if (!session) {
        try {
          runtime.onUpdate?.(`正在连接 ${host.alias}…`);
          session = await connectHost(ctx, host);
        } catch (error) {
          const hint = error?.code === "unknown-host-key"
            ? `主机密钥未确认（${error.fingerprint}）。请在 SSH Deck 面板里连接一次并信任该指纹。`
            : String(error?.message ?? error);
          return { text: `连接 ${host.alias} 失败：${hint}`, details: { error: error?.code ?? "connect-failed" } };
        }
      }
      try {
        const result = await execCommand(session.client, input.command, Math.min(input.timeoutMs ?? 60_000, 300_000));
        const text = [
          `$ ${input.command}`,
          result.stdout.trim(),
          result.stderr.trim() ? `stderr:\n${result.stderr.trim()}` : "",
          `exit ${result.code}`,
        ]
          .filter(Boolean)
          .join("\n");
        return { text, details: { code: result.code, host: host.alias, stderr: result.stderr } };
      } catch (error) {
        return { text: `执行失败：${String(error?.message ?? error)}`, details: { error: "exec-failed" } };
      }
    },
  });

  // Backstop for callers that never await sendState.
  void withPanelHint;

  return () => {
    for (const id of [...tunnels.keys()]) stopTunnel(id);
    for (const session of sessions.values()) {
      closeShellsOf(session);
      try {
        session.client.end();
      } catch {
        /* already gone */
      }
    }
    sessions.clear();
    shells.clear();
    emitTarget = undefined;
  };
}

export function deactivate() {
  for (const id of [...tunnels.keys()]) stopTunnel(id);
  for (const session of sessions.values()) {
    try {
      session.client.end();
    } catch {
      /* already gone */
    }
  }
  sessions.clear();
  shells.clear();
}
