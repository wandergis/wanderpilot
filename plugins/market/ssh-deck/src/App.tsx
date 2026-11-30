import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Host, Intent, PanelApi, Session, Snapshot } from "./types";
import { call, errorCode, errorDetail, sshCommand, terminalFontStack } from "./lib/util";
import { Icon, Spinner } from "./components/icons";
import { SessionView } from "./components/SessionView";
import { Dialogs, type DialogState } from "./components/Dialogs";
import "./styles.css";

export function App({ api }: { api: PanelApi }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busyHostId, setBusyHostId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const intentSeen = useRef(0);

  const toast = useCallback(
    (message: string, tone: "info" | "success" | "warning" | "error" = "info") => {
      api.ui.toast(message, tone);
    },
    [api],
  );

  const refresh = useCallback(async () => {
    const next = await call<Snapshot>(api, "state");
    setSnap(next);
    setLoadError(null);
    return next;
  }, [api]);

  const connect = useCallback(
    async (host: Host, credentials?: { password?: string; passphrase?: string }, persist = true) => {
      setBusyHostId(host.id);
      setDialog(null);
      try {
        const result = await call<{ sessionId: string }>(api, "connect", { hostId: host.id, ...credentials, persist });
        setActiveId(result.sessionId);
        await refresh();
      } catch (error) {
        const code = errorCode(error);
        if (code === "unknown-host-key") {
          setDialog({ type: "hostkey", host, fingerprint: errorDetail(error)?.fingerprint ?? "" });
        } else if (code === "passphrase-required") {
          setDialog({ type: "secret", host, kind: "passphrase" });
        } else if (code === "auth-failed") {
          setDialog({ type: "secret", host, kind: "password" });
        } else {
          toast(`${host.alias}：${(error as Error).message}`, "error");
        }
      } finally {
        setBusyHostId(null);
      }
    },
    [api, refresh, toast],
  );

  useEffect(() => {
    let alive = true;
    refresh().catch((error: Error) => {
      if (alive) setLoadError(error.message);
    });
    const offState = api.rpc.on("state", () => {
      refresh().catch(() => {});
    });
    const offIntent = api.rpc.on("intent", (payload) => {
      const intent = payload as Intent;
      if (!intent || intent.seq <= intentSeen.current) return;
      intentSeen.current = intent.seq;
      if (intent.action === "new-host") setDialog({ type: "host" });
      if (intent.action === "pick-host") setDialog({ type: "pick" });
    });
    return () => {
      alive = false;
      offState();
      offIntent();
    };
  }, [api, refresh]);

  // First snapshot carries the intent if the panel mounted after the command ran.
  useEffect(() => {
    const intent = snap?.intent;
    if (!intent || intent.seq <= intentSeen.current) return;
    intentSeen.current = intent.seq;
    if (intent.action === "new-host") setDialog({ type: "host" });
    if (intent.action === "pick-host") setDialog({ type: "pick" });
  }, [snap?.intent]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape" && typing) (target as HTMLInputElement).blur();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sessions = snap?.sessions ?? [];
  const hiddenCount = snap?.hiddenCount ?? 0;
  const hosts = snap?.hosts ?? [];
  const activeSession = sessions.find((session) => session.id === activeId) ?? null;
  const sessionOf = useCallback(
    (hostId: string) => sessions.find((session) => session.hostId === hostId),
    [sessions],
  );

  const grouped = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const match = (host: Host) =>
      !needle ||
      [host.alias, host.hostname, host.user, host.group, host.note, ...(host.tags ?? [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    const visible = hosts.filter(match);
    return {
      favorites: visible.filter((host) => host.favorite),
      rest: visible.filter((host) => !host.favorite),
      total: visible.length,
    };
  }, [hosts, filter]);

  const removeHost = useCallback(
    async (host: Host) => {
      // A connected host cannot be removed: the session holds its id, and the
      // next connect would look like a first one against a fresh entry.
      const live = sessions.some((session) => session.hostId === host.id);
      if (live) {
        toast(`${host.alias} 还连着，先断开再移除`, "warning");
        return;
      }
      const confirmed = await api.ui.confirm({
        title: `移除 ${host.alias}？`,
        message:
          host.source === "config"
            ? "这条在 ~/.ssh/config 里。移除只会让它从这个面板消失，配置文件不动，已保存的密码一并清掉。"
            : "同时会删除已保存的密码与口令。",
        confirmLabel: "移除",
        cancelLabel: "取消",
      });
      if (!confirmed) return;
      try {
        await call(api, "hosts.remove", { hostId: host.id });
        toast(`已移除 ${host.alias}`, "success");
        await refresh();
      } catch (error) {
        toast((error as Error).message, "error");
      }
    },
    [api, refresh, toast, sessions],
  );

  if (loadError) {
    return (
      <div className="sd-root sd-fatal">
        <div className="sd-fatal-body">
          <span className="sd-fatal-mark" aria-hidden="true">
            <Icon name="alert" size={18} />
          </span>
          <strong>读不到主机列表</strong>
          <p>{loadError}</p>
          <p className="sd-fatal-hint">
            检查 ~/.ssh/config 是否可读（通常需要 600 权限），修好后点重试。
          </p>
          <button
            type="button"
            className="sd-btn"
            onClick={() =>
              refresh().catch((error: Error) => {
                setLoadError(error.message);
              })
            }
          >
            重新加载
          </button>
        </div>
      </div>
    );
  }

  if (!snap) {
    return (
      <div className="sd-root" aria-busy="true" aria-label="正在读取 ~/.ssh/config">
        <div className="sd-head">
          <div className="sd-skel sd-skel-mark" />
          <div className="sd-skel sd-skel-word" />
          <div className="sd-head-actions">
            <div className="sd-skel sd-skel-btn" />
            <div className="sd-skel sd-skel-btn" />
          </div>
        </div>
        <div className="sd-skel-search">
          <div className="sd-skel sd-skel-bar" />
        </div>
        <div className="sd-skeleton">
          <div className="sd-skel sd-skel-group" />
          {[0, 1, 2, 3, 4].map((index) => (
            <div className="sd-skel-row" key={index}>
              <div className="sd-skel sd-skel-dot" />
              <div className="sd-skel-lines">
                <div className="sd-skel sd-skel-line" style={{ width: `${64 - index * 6}%` }} />
                <div className="sd-skel sd-skel-line faint" style={{ width: `${44 + index * 5}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="sd-skel sd-skel-footer" />
      </div>
    );
  }

  if (activeSession) {
    const host = hosts.find((item) => item.id === activeSession.hostId);
    return (
      <div className="sd-root">
        <SessionView
          api={api}
          session={activeSession}
          host={host}
          fontFamily={terminalFontStack((snap.settings as { terminal?: { fontFamily?: unknown } })?.terminal?.fontFamily)}
          fontSize={Math.max(9, Math.min(24, Number((snap.settings as { terminal?: { fontSize?: unknown } })?.terminal?.fontSize) || 12))}
          tunnels={snap.tunnels.filter((tunnel) => tunnel.sessionId === activeSession.id)}
          onBack={() => setActiveId(null)}
          onRefresh={refresh}
          onToast={toast}
          onEditHost={(target) => setDialog({ type: "host", host: target })}
        />
        <Dialogs api={api} state={dialog} onClose={() => setDialog(null)} onConnect={connect} onToast={toast} onRefresh={refresh} />
      </div>
    );
  }

  const connectedCount = sessions.length;

  return (
    <div className="sd-root">
      <header className="sd-head">
        <div className="sd-brand">
          <span className="sd-brand-mark">
            <Icon name="terminal" size={13} />
          </span>
          <span className="sd-brand-name">SSH</span>
          <span className="sd-count" title={`${hosts.length} 台主机`}>
            {hosts.length}
          </span>
        </div>
        <div className="sd-head-actions">
          <button
            type="button"
            className="sd-icon-btn"
            title="重新扫描 ~/.ssh/config"
            onClick={() => {
              call(api, "hosts.refresh")
                .then(() => refresh())
                .then(() => toast("已重新扫描 ~/.ssh/config", "success"))
                .catch((error: Error) => toast(error.message, "error"));
            }}
          >
            <Icon name="refresh" />
          </button>
          <button
            type="button"
            className="sd-icon-btn"
            title="新建主机"
            onClick={() => setDialog({ type: "host" })}
          >
            <Icon name="plus" />
          </button>
        </div>
      </header>

      <label className="sd-search">
        <Icon name="search" size={13} />
        <input
          ref={searchRef}
          value={filter}
          spellCheck={false}
          placeholder="搜索主机、用户、标签"
          onChange={(event) => setFilter(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setFilter("");
          }}
        />
        {filter ? (
          <button type="button" className="sd-search-clear" onClick={() => setFilter("")} title="清除">
            <Icon name="close" size={11} />
          </button>
        ) : (
          <kbd className="sd-kbd">/</kbd>
        )}
      </label>

      <div className="sd-list" role="list">
        {grouped.total === 0 && (
          <div className="sd-empty">
            {hosts.length === 0 ? (
              <>
                <span className="sd-empty-mark">
                  <Icon name="server" size={16} />
                </span>
                <p className="sd-empty-title">还没有主机</p>
                <p className="sd-empty-hint">
                  {hiddenCount > 0 ? (
                    <>
                      有 {hiddenCount} 条主机被移除了，它们还在 <code>~/.ssh/config</code> 里。
                    </>
                  ) : (
                    <>
                      SSH Deck 会读 <code>~/.ssh/config</code>。现在文件里没有可用的 Host 段，也可以手动添加一台。
                    </>
                  )}
                </p>
                <div className="sd-empty-actions">
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      className="sd-btn"
                      onClick={() => {
                        call(api, "hosts.restore")
                          .then(() => refresh())
                          .then(() => toast("已恢复移除的主机", "success"))
                          .catch((error: Error) => toast(error.message, "error"));
                      }}
                    >
                      <Icon name="refresh" size={12} /> 恢复 {hiddenCount} 条
                    </button>
                  )}
                  <button type="button" className="sd-btn primary" onClick={() => setDialog({ type: "host" })}>
                    <Icon name="plus" size={12} /> 新建主机
                  </button>
                  <button
                    type="button"
                    className="sd-btn"
                    onClick={() => {
                      call(api, "hosts.refresh")
                        .then(() => refresh())
                        .catch((error: Error) => toast(error.message, "error"));
                    }}
                  >
                    <Icon name="refresh" size={12} /> 重新扫描
                  </button>
                </div>
              </>
            ) : (
              <>
                <span className="sd-empty-mark">
                  <Icon name="search" size={16} />
                </span>
                <p className="sd-empty-title">没有匹配的主机</p>
                <p className="sd-empty-hint">
                  换个关键词，或清掉筛选看全部 {hosts.length} 台。
                </p>
              </>
            )}
          </div>
        )}

        {grouped.favorites.length > 0 && (
          <>
            <div className="sd-group">
              <span>收藏</span>
              <i />
            </div>
            {grouped.favorites.map((host) => (
              <HostRow
                key={host.id}
                host={host}
                session={sessionOf(host.id)}
                busy={busyHostId === host.id}
                onConnect={connect}
                onEdit={(target) => setDialog({ type: "host", host: target })}
                onFavorite={(target) => {
                  call(api, "hosts.favorite", { hostId: target.id, favorite: !target.favorite })
                    .then(() => refresh())
                    .catch((error: Error) => toast(error.message, "error"));
                }}
              />
            ))}
          </>
        )}

        {grouped.rest.length > 0 && (
          <>
            <div className="sd-group">
              <span>{grouped.favorites.length > 0 ? "其他主机" : "全部主机"}</span>
              <i />
            </div>
            {grouped.rest.map((host) => (
              <HostRow
                key={host.id}
                host={host}
                session={sessionOf(host.id)}
                busy={busyHostId === host.id}
                onConnect={connect}
                onEdit={(target) => setDialog({ type: "host", host: target })}
                onFavorite={(target) => {
                  call(api, "hosts.favorite", { hostId: target.id, favorite: !target.favorite })
                    .then(() => refresh())
                    .catch((error: Error) => toast(error.message, "error"));
                }}
              />
            ))}
          </>
        )}
      </div>

      <footer className="sd-foot">
        <span className="sd-foot-stat">
          <i className={connectedCount > 0 ? "sd-live" : "sd-idle"} />
          {connectedCount > 0 ? `${connectedCount} 个连接` : "未连接"}
        </span>
        <span className="sd-foot-hint">
          {snap.settings.strictHostKey === false ? "主机密钥校验已关闭" : "点击主机即可连接"}
        </span>
        {hiddenCount > 0 && (
          <button
            type="button"
            className="sd-foot-restore"
            title={`${hiddenCount} 条主机被移除了，点此恢复`}
            onClick={() => {
              call(api, "hosts.restore")
                .then(() => refresh())
                .then(() => toast("已恢复移除的主机", "success"))
                .catch((error: Error) => toast(error.message, "error"));
            }}
          >
            恢复 {hiddenCount} 条
          </button>
        )}
      </footer>

      <Dialogs
        api={api}
        state={dialog}
        hosts={hosts}
        onClose={() => setDialog(null)}
        onConnect={connect}
        onRemove={removeHost}
        onToast={toast}
        onRefresh={refresh}
      />
    </div>
  );
}

function HostRow({
  host,
  session,
  busy,
  onConnect,
  onEdit,
  onFavorite,
}: {
  host: Host;
  session?: Session;
  busy: boolean;
  onConnect: (host: Host) => void;
  onEdit: (host: Host) => void;
  onFavorite: (host: Host) => void;
}) {
  const port = host.port && host.port !== 22 ? `:${host.port}` : "";
  const credential = host.auth === "password" ? "lock" : host.identityFile ? "key" : null;
  return (
    <div
      role="listitem"
      className="sd-row"
      tabIndex={0}
      data-connected={session ? true : undefined}
      data-busy={busy || undefined}
      title={host.note || sshCommand(host)}
      onClick={() => onConnect(host)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onConnect(host);
        }
      }}
    >
      <span className="sd-row-dot" data-live={session ? true : undefined} />
      <span className="sd-row-text">
        <span className="sd-row-alias">
          {host.alias}
          {host.source === "manual" && <span className="sd-chip">手动</span>}
        </span>
        <span className="sd-row-sub">
          {host.user}@{host.hostname}
          {port}
        </span>
      </span>
      <span className="sd-row-meta">
        {busy ? (
          <Spinner />
        ) : (
          <>
            {session && (
              <span className="sd-latency">
                {session.latencyMs}
                <small>ms</small>
              </span>
            )}
            <span className="sd-row-icons">
              {host.proxyJump && (
                <span className="sd-row-jump" title={`经由 ${host.proxyJump} 跳转`}>
                  <Icon name="link" size={11} />
                </span>
              )}
              {credential && <Icon name={credential} size={12} />}
              {host.note && <span className="sd-row-note">{host.note}</span>}
            </span>
          </>
        )}
      </span>
      <span className="sd-row-tools">
        <button
          type="button"
          className="sd-mini-btn"
          data-on={host.favorite || undefined}
          title={host.favorite ? "取消收藏" : "收藏"}
          onClick={(event) => {
            event.stopPropagation();
            onFavorite(host);
          }}
        >
          <Icon name="star" size={12} />
        </button>
        <button
          type="button"
          className="sd-mini-btn"
          title="编辑"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(host);
          }}
        >
          <Icon name="edit" size={12} />
        </button>
      </span>
    </div>
  );
}