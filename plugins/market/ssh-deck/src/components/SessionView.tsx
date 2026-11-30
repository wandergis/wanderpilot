import { useCallback, useState } from "react";
import type { Host, PanelApi, Session, Tunnel } from "../types";
import { call } from "../lib/util";
import { Icon } from "./icons";
import { TerminalPane } from "./TerminalPane";
import { FilesPanel } from "./FilesPanel";
import { InfoPanel } from "./InfoPanel";

type Tab = "terminal" | "files" | "info";

const TABS: Array<{ id: Tab; label: string; icon: "terminal" | "folder" | "server" }> = [
  { id: "terminal", label: "终端", icon: "terminal" },
  { id: "files", label: "文件", icon: "folder" },
  { id: "info", label: "信息", icon: "server" },
];

export function SessionView({
  api,
  session,
  host,
  tunnels,
  onBack,
  onRefresh,
  onToast,
  onEditHost,
  fontFamily,
  fontSize,
}: {
  api: PanelApi;
  session: Session;
  host?: Host;
  fontFamily: string;
  fontSize: number;
  tunnels: Tunnel[];
  onBack: () => void;
  onRefresh: () => Promise<unknown>;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  onEditHost: (host: Host) => void;
}) {
  const [tab, setTab] = useState<Tab>("terminal");
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set<Tab>(["terminal"]));
  const [termStatus, setTermStatus] = useState("正在打开…");
  const [disconnecting, setDisconnecting] = useState(false);

  const select = useCallback((next: Tab) => {
    setTab(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set([...prev, next])));
  }, []);

  const disconnect = useCallback(async () => {
    setDisconnecting(true);
    try {
      await call(api, "disconnect", { sessionId: session.id });
      onToast(`已断开 ${session.alias}`, "info");
      onBack();
    } catch (error) {
      onToast((error as Error).message, "error");
    } finally {
      setDisconnecting(false);
    }
  }, [api, onBack, onToast, session.alias, session.id]);

  return (
    <div className="sd-session">
      <header className="sd-session-head">
        <button type="button" className="sd-icon-btn" title="返回主机列表" onClick={onBack}>
          <Icon name="back" size={14} />
        </button>
        <div className="sd-session-title">
          <span className="sd-session-alias" title={session.alias}>
            {session.alias}
          </span>
          <span className="sd-session-sub" title={`${session.user}@${session.hostname}:${session.port}`}>
            {session.user}@{session.hostname}
            {session.port !== 22 ? `:${session.port}` : ""}
          </span>
        </div>
        <span className="sd-session-state" title={`握手 ${session.latencyMs} ms`}>
          <i className="sd-live" />
          {session.latencyMs}
          <small>ms</small>
        </span>
        <button
          type="button"
          className="sd-icon-btn danger"
          title="断开连接"
          disabled={disconnecting}
          onClick={() => void disconnect()}
        >
          <Icon name="power" size={14} />
        </button>
      </header>

      <nav className="sd-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className="sd-tab"
            data-active={tab === item.id || undefined}
            onClick={() => select(item.id)}
          >
            <Icon name={item.icon} size={12} />
            {item.label}
            {item.id === "info" && tunnels.length > 0 && <span className="sd-tab-badge">{tunnels.length}</span>}
          </button>
        ))}
        <span className="sd-tabs-fill" />
        <span className="sd-tabs-note">{tab === "terminal" ? termStatus : ""}</span>
      </nav>

      <div className="sd-session-body">
        <div className="sd-pane" hidden={tab !== "terminal"}>
          <TerminalPane
            api={api}
            sessionId={session.id}
            fontFamily={fontFamily}
            fontSize={fontSize}
            onStatus={setTermStatus}
            onOpenFiles={() => select("files")}
          />
        </div>
        {visited.has("files") && (
          <div className="sd-pane" hidden={tab !== "files"}>
            <FilesPanel api={api} sessionId={session.id} onToast={onToast} />
          </div>
        )}
        {visited.has("info") && (
          <div className="sd-pane" hidden={tab !== "info"}>
            <InfoPanel
              api={api}
              session={session}
              host={host}
              tunnels={tunnels}
              onToast={onToast}
              onRefresh={onRefresh}
              onEditHost={onEditHost}
            />
          </div>
        )}
      </div>
    </div>
  );
}