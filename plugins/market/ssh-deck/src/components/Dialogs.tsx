import { useMemo, useState } from "react";
import type { Host, PanelApi } from "../types";
import { call, sshCommand } from "../lib/util";
import { Icon, Spinner } from "./icons";

export type ConnectFn = (
  host: Host,
  credentials?: { password?: string; passphrase?: string },
  persist?: boolean,
) => Promise<void>;

export type DialogState =
  | { type: "host"; host?: Host }
  | { type: "secret"; host: Host; kind: "password" | "passphrase" }
  | { type: "hostkey"; host: Host; fingerprint: string }
  | { type: "pick" }
  | null;

function Modal({
  title,
  subtitle,
  children,
  onClose,
  width = 300,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  width?: number;
}) {
  return (
    <div
      className="sd-modal"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div className="sd-modal-card" style={{ width }}>
        <header className="sd-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="sd-icon-btn" title="关闭" onClick={onClose}>
            <Icon name="close" size={13} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function Dialogs({
  api,
  state,
  hosts,
  onClose,
  onConnect,
  onRemove,
  onToast,
  onRefresh,
}: {
  api: PanelApi;
  state: DialogState;
  hosts?: Host[];
  onClose: () => void;
  onConnect: ConnectFn;
  onRemove?: (host: Host) => Promise<void>;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  onRefresh: () => Promise<unknown>;
}) {
  if (!state) return null;
  if (state.type === "host") return <HostForm api={api} host={state.host} onClose={onClose} onRemove={onRemove} onToast={onToast} onRefresh={onRefresh} />;
  if (state.type === "secret") return <SecretPrompt host={state.host} kind={state.kind} onClose={onClose} onConnect={onConnect} />;
  if (state.type === "hostkey") return <HostKeyPrompt api={api} host={state.host} fingerprint={state.fingerprint} onClose={onClose} onConnect={onConnect} onToast={onToast} onRefresh={onRefresh} />;
  return <HostPicker hosts={hosts ?? []} onClose={onClose} onConnect={onConnect} />;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="sd-field">
      <span className="sd-field-label">
        {label}
        {hint && <em>{hint}</em>}
      </span>
      {children}
    </label>
  );
}

function HostForm({
  api,
  host,
  onClose,
  onRemove,
  onToast,
  onRefresh,
}: {
  api: PanelApi;
  host?: Host;
  onClose: () => void;
  onRemove?: (host: Host) => Promise<void>;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  onRefresh: () => Promise<unknown>;
}) {
  const [form, setForm] = useState<{
    alias: string;
    hostname: string;
    user: string;
    port: string;
    auth: Host["auth"];
    identityFile: string;
    note: string;
    tags: string;
    favorite: boolean;
    password: string;
  }>({
    alias: host?.alias ?? "",
    hostname: host?.hostname ?? "",
    user: host?.user ?? "",
    port: String(host?.port ?? 22),
    auth: host?.auth === "agent" ? "key" : (host?.auth ?? "key"),
    identityFile: host?.identityFile ?? "",
    note: host?.note ?? "",
    tags: (host?.tags ?? []).join(", "),
    favorite: host?.favorite ?? false,
    password: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = (patch: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...patch }));
  const isPassword = form.auth === "password";

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.alias.trim() || !form.hostname.trim()) {
      setError("别名和主机地址都要填");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await call<{ id: string }>(api, "hosts.save", {
        host: {
          id: host?.id,
          alias: form.alias.trim(),
          hostname: form.hostname.trim(),
          user: form.user.trim() || undefined,
          port: Number(form.port) || 22,
          auth: form.auth,
          identityFile: form.identityFile.trim() || undefined,
          note: form.note.trim(),
          tags: form.tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
          favorite: form.favorite,
        },
      });
      if (form.password) {
        await call(api, "credentials.save", { hostId: saved.id, password: form.password });
      }
      onToast(host ? `已更新 ${form.alias}` : `已添加 ${form.alias}`, "success");
      await onRefresh();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={host ? `编辑 ${host.alias}` : "新建主机"} subtitle={host?.source === "config" ? "这条来自 ~/.ssh/config，保存会写到 SSH Deck 的覆盖项里" : undefined} onClose={onClose} width={320}>
      <form className="sd-form" onSubmit={(event) => void submit(event)}>
        <div className="sd-form-grid">
          <Field label="别名">
            <input
              value={form.alias}
              autoFocus
              spellCheck={false}
              placeholder="prod-web"
              onChange={(event) => update({ alias: event.target.value })}
            />
          </Field>
          <Field label="端口">
            <input
              value={form.port}
              inputMode="numeric"
              onChange={(event) => update({ port: event.target.value })}
            />
          </Field>
        </div>
        <Field label="主机地址">
          <input
            value={form.hostname}
            spellCheck={false}
            placeholder="10.0.0.4 或 example.com"
            onChange={(event) => update({ hostname: event.target.value })}
          />
        </Field>
        <Field label="用户">
          <input
            value={form.user}
            spellCheck={false}
            placeholder="root"
            onChange={(event) => update({ user: event.target.value })}
          />
        </Field>
        <Field label="认证方式">
          <div className="sd-segmented" role="radiogroup" aria-label="认证方式">
            {[
              { id: "key" as const, label: "密钥" },
              { id: "password" as const, label: "密码" },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isPassword === (option.id === "password")}
                data-active={isPassword === (option.id === "password") || undefined}
                onClick={() => update({ auth: option.id })}
              >
                {option.label}
              </button>
            ))}
          </div>
        </Field>
        {!isPassword && (
          <Field label="私钥" hint="留空则用 ~/.ssh 里的默认密钥或 ssh-agent">
            <input
              value={form.identityFile}
              spellCheck={false}
              placeholder="~/.ssh/id_ed25519"
              onChange={(event) => update({ identityFile: event.target.value })}
            />
          </Field>
        )}
        {isPassword && (
          <Field label="密码" hint={host?.hasPassword ? "已保存，留空则沿用" : "存进系统密钥库"}>
            <input
              type="password"
              value={form.password}
              placeholder={host?.hasPassword ? "••••••••" : "登录密码"}
              onChange={(event) => update({ password: event.target.value })}
            />
          </Field>
        )}
        <Field label="备注">
          <input value={form.note} placeholder="生产环境 · 只读" onChange={(event) => update({ note: event.target.value })} />
        </Field>
        <Field label="标签" hint="逗号分隔">
          <input value={form.tags} placeholder="prod, web" onChange={(event) => update({ tags: event.target.value })} />
        </Field>
        {error && <div className="sd-form-error">{error}</div>}
        <footer className="sd-modal-foot">
          {host && onRemove && host.source !== "config" && (
            <button
              type="button"
              className="sd-btn tiny danger"
              onClick={() => {
                onClose();
                void onRemove(host);
              }}
            >
              <Icon name="trash" size={11} /> 移除
            </button>
          )}
          {host?.source === "config" && (
            // No remove button at all: the entry is in a file this panel only
            // reads. The header already says where it comes from; what it cannot
            // say is that removal is impossible, so that is the only line here.
            <span className="sd-field-note">要移除得改 ~/.ssh/config</span>
          )}
          <span className="sd-modal-foot-fill" />
          <button type="button" className="sd-btn tiny" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="sd-btn tiny primary" disabled={saving}>
            {saving ? <Spinner /> : null} 保存
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function SecretPrompt({
  host,
  kind,
  onClose,
  onConnect,
}: {
  host: Host;
  kind: "password" | "passphrase";
  onClose: () => void;
  onConnect: ConnectFn;
}) {
  const [value, setValue] = useState("");
  const [remember, setRemember] = useState(true);
  const label = kind === "password" ? "登录密码" : "私钥口令";

  return (
    <Modal
      title={`${host.alias} 需要${kind === "password" ? "密码" : "私钥口令"}`}
      subtitle={`${host.user}@${host.hostname}:${host.port}`}
      onClose={onClose}
    >
      <form
        className="sd-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!value) return;
          void onConnect(host, { [kind]: value }, remember);
        }}
      >
        <Field label={label}>
          <input
            type="password"
            autoFocus
            value={value}
            placeholder="••••••••"
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
        <label className="sd-check">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          存进系统密钥库
        </label>
        <footer className="sd-modal-foot">
          <span className="sd-modal-foot-fill" />
          <button type="button" className="sd-btn tiny" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="sd-btn tiny primary" disabled={!value}>
            认证
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function HostKeyPrompt({
  api,
  host,
  fingerprint,
  onClose,
  onConnect,
  onToast,
  onRefresh,
}: {
  api: PanelApi;
  host: Host;
  fingerprint: string;
  onClose: () => void;
  onConnect: ConnectFn;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
  onRefresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="第一次连接这台主机" subtitle={`${host.user}@${host.hostname}:${host.port}`} onClose={onClose} width={330}>
      <div className="sd-form">
        <p className="sd-note">
          这台主机的密钥还没被信任。核对指纹和服务器管理员给的一致，再决定是否继续。
        </p>
        <div className="sd-fp big">
          <span>SHA256 指纹</span>
          <code>{fingerprint || "—"}</code>
        </div>
        <footer className="sd-modal-foot">
          <button type="button" className="sd-btn tiny" onClick={onClose}>
            取消
          </button>
          <span className="sd-modal-foot-fill" />
          <button
            type="button"
            className="sd-btn tiny primary"
            disabled={busy || !fingerprint}
            onClick={() => {
              setBusy(true);
              call(api, "trustHostKey", { hostname: host.hostname, fingerprint })
                .then(() => {
                  onToast(`${host.hostname} 的指纹已信任`, "success");
                  return onRefresh();
                })
                .then(() => onConnect(host))
                .catch((error: Error) => onToast(error.message, "error"))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? <Spinner /> : null} 信任并连接
          </button>
        </footer>
      </div>
    </Modal>
  );
}

function HostPicker({
  hosts,
  onClose,
  onConnect,
}: {
  hosts: Host[];
  onClose: () => void;
  onConnect: ConnectFn;
}) {
  const [filter, setFilter] = useState("");
  const [index, setIndex] = useState(0);
  const list = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return hosts;
    return hosts.filter((host) => `${host.alias} ${host.hostname} ${host.user}`.toLowerCase().includes(needle));
  }, [filter, hosts]);

  return (
    <Modal title="连接主机" subtitle="输入别名筛选，回车连接" onClose={onClose} width={320}>
      <div className="sd-picker">
        <input
          autoFocus
          className="sd-picker-input"
          value={filter}
          spellCheck={false}
          placeholder="筛选…"
          onChange={(event) => {
            setFilter(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setIndex((prev) => Math.min(prev + 1, list.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setIndex((prev) => Math.max(prev - 1, 0));
            } else if (event.key === "Enter" && list[index]) {
              event.preventDefault();
              void onConnect(list[index]);
            }
          }}
        />
        <div className="sd-picker-list">
          {list.length === 0 && <div className="sd-hint-line">没有匹配的主机</div>}
          {list.map((host, position) => (
            <button
              key={host.id}
              type="button"
              className="sd-picker-row"
              data-active={position === index || undefined}
              title={sshCommand(host)}
              onMouseEnter={() => setIndex(position)}
              onClick={() => void onConnect(host)}
            >
              <span className="sd-picker-alias">{host.alias}</span>
              <span className="sd-picker-sub">
                {host.user}@{host.hostname}
              </span>
            </button>
          ))}
        </div>
      </div>
    </Modal>
  );
}