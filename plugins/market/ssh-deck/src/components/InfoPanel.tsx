import { useCallback, useEffect, useState } from "react";
import type { Host, LocalKey, Metrics, PanelApi, Session, Tunnel } from "../types";
import { call, formatBytes, formatTime, percent, round, sshCommand } from "../lib/util";
import { Icon, Spinner } from "./icons";

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="sd-section">
      <header className="sd-section-head">
        <span>{title}</span>
        {action}
      </header>
      <div className="sd-section-body">{children}</div>
    </section>
  );
}

function Meter({ label, used, total, note }: { label: string; used?: number; total?: number; note?: string }) {
  const value = percent(used, total);
  return (
    <div className="sd-meter">
      <div className="sd-meter-head">
        <span>{label}</span>
        <span className="sd-meter-value">
          {used ? formatBytes(used) : "—"}
          <em> / {total ? formatBytes(total) : "—"}</em>
        </span>
      </div>
      <div className="sd-meter-track">
        <i style={{ width: `${value}%` }} data-tone={value > 88 ? "danger" : value > 70 ? "warning" : "ok"} />
      </div>
      {note && <div className="sd-meter-note">{note}</div>}
    </div>
  );
}

export function InfoPanel({
  api,
  session,
  host,
  tunnels,
  onToast,
  onRefresh,
  onEditHost,
}: {
  api: PanelApi;
  session: Session;
  host?: Host;
  tunnels: Tunnel[];
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  onRefresh: () => Promise<unknown>;
  onEditHost: (host: Host) => void;
}) {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [keys, setKeys] = useState<LocalKey[] | null>(null);
  const [deploying, setDeploying] = useState<string | null>(null);
  const [deployed, setDeployed] = useState<Record<string, boolean>>({});
  const [tunnelForm, setTunnelForm] = useState({ local: "", host: "127.0.0.1", remote: "" });
  const [addingTunnel, setAddingTunnel] = useState(false);
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{ text: string; code: number } | null>(null);

  const loadMetrics = useCallback(async () => {
    setMetricsError(null);
    try {
      setMetrics(await call<Metrics>(api, "metrics", { sessionId: session.id }));
    } catch (error) {
      const message = (error as Error).message;
      setMetricsError(
        /exec|not a tty|shell/i.test(message)
          ? "拿不到系统信息：这台主机不让执行命令（git 服务器会这样），连接和端口转发仍然可用。"
          : message,
      );
    }
  }, [api, session.id]);

  useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  useEffect(() => {
    call<{ keys: LocalKey[] }>(api, "keys.local")
      .then((result) => setKeys(result.keys))
      .catch(() => setKeys([]));
  }, [api]);

  const copy = useCallback(
    async (text: string, label: string) => {
      try {
        await api.ui.clipboard.writeText(text);
        onToast(`已复制${label}`, "success");
      } catch (error) {
        onToast((error as Error).message, "error");
      }
    },
    [api, onToast],
  );

  const runCommand = useCallback(async () => {
    if (!command.trim()) return;
    setRunning(true);
    setOutput(null);
    try {
      const result = await call<{ stdout: string; stderr: string; code: number }>(api, "exec", {
        sessionId: session.id,
        command,
      });
      setOutput({ text: [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n") || "(无输出)", code: result.code });
    } catch (error) {
      setOutput({ text: (error as Error).message, code: -1 });
    } finally {
      setRunning(false);
    }
  }, [api, command, session.id]);

  return (
    <div className="sd-info">
      <Section
        title="系统"
        action={
          <button type="button" className="sd-mini-btn" title="刷新" onClick={() => void loadMetrics()}>
            <Icon name="refresh" size={11} />
          </button>
        }
      >
        {metricsError && <div className="sd-warn">{metricsError}</div>}
        {!metrics && !metricsError && <div className="sd-skeleton-row" />}
        {metrics && (
          <>
            <div className="sd-kv">
              <span>发行版</span>
              <b>{metrics.os ?? "—"}</b>
            </div>
            <div className="sd-kv">
              <span>内核</span>
              <b className="mono">{metrics.kernel ?? "—"}</b>
            </div>
            <div className="sd-kv">
              <span>CPU</span>
              <b>
                {metrics.cpus ? `${metrics.cpus} 核` : "—"}
                {metrics.load ? <em> · 负载 {metrics.load}</em> : null}
              </b>
            </div>
            <div className="sd-kv">
              <span>运行</span>
              <b>{metrics.uptime ?? "—"}</b>
            </div>
            {metrics.memory && <Meter label="内存" used={metrics.memory.used} total={metrics.memory.total} />}
            {metrics.disk && (
              <Meter
                label="磁盘 /"
                used={metrics.disk.total - (metrics.disk.avail ?? 0)}
                total={metrics.disk.total}
                note={metrics.disk.avail ? `剩余 ${formatBytes(metrics.disk.avail)}` : undefined}
              />
            )}
          </>
        )}
      </Section>

      <Section title="连接">
        <div className="sd-kv">
          <span>目标</span>
          <b className="mono">
            {session.user}@{session.hostname}:{session.port}
          </b>
        </div>
        <div className="sd-kv">
          <span>握手</span>
          <b>
            {session.latencyMs} ms <em>· {formatTime(session.connectedAt)}</em>
          </b>
        </div>
        {host?.identityFile && (
          <div className="sd-kv">
            <span>私钥</span>
            <b className="mono trunc" title={host.identityFile}>
              {host.identityFile}
            </b>
          </div>
        )}
        {session.proxyJump && (
          <div className="sd-kv">
            <span>跳板</span>
            <b className="mono trunc" title={`经 ${session.proxyJump} 转发`}>
              {session.proxyJump}
            </b>
          </div>
        )}
        {session.fingerprint && (
          <div className="sd-fp">
            <span>主机指纹</span>
            <button type="button" className="sd-fp-value" title="点击复制指纹" onClick={() => void copy(session.fingerprint!, "指纹")}>
              <code>{session.fingerprint}</code>
              <Icon name="copy" size={10} />
            </button>
          </div>
        )}
        <div className="sd-inline-actions">
          <button
            type="button"
            className="sd-btn tiny"
            onClick={() => void copy(sshCommand(host ?? { ...session }), " ssh 命令")}
          >
            <Icon name="copy" size={11} /> ssh 命令
          </button>
          {host && (
            <button type="button" className="sd-btn tiny" onClick={() => onEditHost(host)}>
              <Icon name="edit" size={11} /> 编辑主机
            </button>
          )}
        </div>
      </Section>

      <Section title="端口转发">
        {tunnels.length === 0 && <div className="sd-hint-line">还没有转发规则。把远端服务映射到本机端口，浏览器就能直连。</div>}
        {tunnels.map((tunnel) => (
          <div className="sd-tunnel" key={tunnel.id}>
            <span className="sd-tunnel-route">
              <b>127.0.0.1:{tunnel.localPort}</b>
              <i>→</i>
              <span>
                {tunnel.remoteHost}:{tunnel.remotePort}
              </span>
            </span>
            <span className="sd-tunnel-meta">{tunnel.connections} 次连接</span>
            <button
              type="button"
              className="sd-mini-btn"
              title="停止转发"
              onClick={() => {
                call(api, "tunnel.remove", { id: tunnel.id })
                  .then(() => {
                    onToast("已停止转发", "info");
                    return onRefresh();
                  })
                  .catch((error: Error) => onToast(error.message, "error"));
              }}
            >
              <Icon name="close" size={11} />
            </button>
          </div>
        ))}
        <form
          className="sd-tunnel-form"
          onSubmit={(event) => {
            event.preventDefault();
            setAddingTunnel(true);
            call(api, "tunnel.add", {
              sessionId: session.id,
              localPort: Number(tunnelForm.local),
              remoteHost: tunnelForm.host,
              remotePort: Number(tunnelForm.remote),
            })
              .then(() => {
                setTunnelForm({ local: "", host: "127.0.0.1", remote: "" });
                onToast("转发已启动", "success");
                return onRefresh();
              })
              .catch((error: Error) => onToast(error.message, "error"))
              .finally(() => setAddingTunnel(false));
          }}
        >
          <label className="sd-tunnel-field">
            <span>本机端口</span>
            <input
              value={tunnelForm.local}
              inputMode="numeric"
              placeholder="8080"
              onChange={(event) => setTunnelForm({ ...tunnelForm, local: event.target.value })}
            />
          </label>
          <label className="sd-tunnel-field grow">
            <span>目标主机</span>
            <input
              value={tunnelForm.host}
              placeholder="127.0.0.1"
              spellCheck={false}
              onChange={(event) => setTunnelForm({ ...tunnelForm, host: event.target.value })}
            />
          </label>
          <label className="sd-tunnel-field">
            <span>目标端口</span>
            <input
              value={tunnelForm.remote}
              inputMode="numeric"
              placeholder="5432"
              onChange={(event) => setTunnelForm({ ...tunnelForm, remote: event.target.value })}
            />
          </label>
          <button
            type="submit"
            className="sd-btn tiny"
            disabled={addingTunnel || !tunnelForm.local || !tunnelForm.remote}
          >
            {addingTunnel ? <Spinner /> : <Icon name="plus" size={11} />} 添加
          </button>
        </form>
      </Section>

      <Section title="公钥登录">
        {keys === null && <div className="sd-skeleton-row" />}
        {keys?.length === 0 && <div className="sd-hint-line">本机 ~/.ssh 里没有公钥。用 ssh-keygen 生成一个再回来。</div>}
        {keys?.map((key) => (
          <div className="sd-key" key={key.file}>
            <span className="sd-key-name">
              <Icon name="key" size={12} /> {key.name}
              <em>{key.type}</em>
            </span>
            <button
              type="button"
              className="sd-btn tiny"
              disabled={deploying === key.file || deployed[key.name]}
              onClick={() => {
                setDeploying(key.file);
                call(api, "keys.deploy", { sessionId: session.id, publicKey: key.key })
                  .then(() => {
                    setDeployed({ ...deployed, [key.name]: true });
                    onToast(`${key.name} 已追加到远端 authorized_keys`, "success");
                  })
                  .catch((error: Error) => onToast(error.message, "error"))
                  .finally(() => setDeploying(null));
              }}
            >
              {deploying === key.file ? <Spinner /> : null}
              {deployed[key.name] ? "已部署" : "部署"}
            </button>
          </div>
        ))}
      </Section>

      <Section title="临时命令">
        <form
          className="sd-exec"
          onSubmit={(event) => {
            event.preventDefault();
            void runCommand();
          }}
        >
          <input
            value={command}
            placeholder="非交互执行，例如 df -h"
            spellCheck={false}
            onChange={(event) => setCommand(event.target.value)}
          />
          <button type="submit" className="sd-btn tiny" disabled={running || !command.trim()}>
            {running ? <Spinner /> : "运行"}
          </button>
        </form>
        {output && (
          <>
            <pre className="sd-exec-out" data-fail={output.code !== 0 || undefined}>
              {output.text}
            </pre>
            <div className="sd-exec-code">exit {output.code}</div>
          </>
        )}
      </Section>

      <div className="sd-info-foot">
        <span>
          {metrics?.hostname ? `${metrics.hostname}` : session.alias}
          {metrics?.shell ? ` · ${metrics.shell}` : ""}
        </span>
        <span>会话 {round((Date.now() - session.connectedAt) / 60000, 0)} 分钟</span>
      </div>
    </div>
  );
}