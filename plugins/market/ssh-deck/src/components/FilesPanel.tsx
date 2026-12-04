import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelApi, RemoteFile } from "../types";
import { call, formatBytes, formatTime, joinPath, parentPath } from "../lib/util";
import { Icon, Spinner } from "./icons";

export function FilesPanel({
  api,
  sessionId,
  onToast,
}: {
  api: PanelApi;
  sessionId: string;
  onToast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
}) {
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<RemoteFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [editing, setEditing] = useState<{ path: string; text: string; dirty: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [pathEdit, setPathEdit] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const load = useCallback(
    async (target: string) => {
      setLoading(true);
      setError(null);
      try {
        const result = await call<{ path: string; files: RemoteFile[] }>(api, "sftp.list", { sessionId, path: target });
        setPath(result.path);
        setEntries(result.files);
      } catch (failure) {
        setError(kindOfFailure((failure as Error).message));
        setEntries([]);
      } finally {
        setLoading(false);
      }
    },
    [api, sessionId],
  );

  useEffect(() => {
    void load("");
  }, [load]);

  const openFile = useCallback(
    async (file: RemoteFile) => {
      const target = joinPath(path, file.name);
      try {
        const result = await call<{ content: string }>(api, "sftp.read", { sessionId, path: target });
        setEditing({ path: target, text: result.content, dirty: false });
      } catch (failure) {
        onToast(`${file.name}：${(failure as Error).message}`, "error");
      }
    },
    [api, onToast, path, sessionId],
  );

  const saveFile = useCallback(async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await call(api, "sftp.write", { sessionId, path: editing.path, content: editing.text });
      setEditing({ ...editing, dirty: false });
      onToast("已保存到远端", "success");
      void load(path);
    } catch (failure) {
      onToast((failure as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }, [api, editing, load, onToast, path, sessionId]);

  const download = useCallback(
    async (file: RemoteFile) => {
      try {
        onToast(`正在下载 ${file.name}…`, "info");
        const result = await call<{ name: string; data: string; size: number }>(api, "sftp.download", {
          sessionId,
          path: joinPath(path, file.name),
        });
        // Written by the main process, not by a Blob URL on an `<a download>`.
        // That route looks like it works — the click fires, nothing throws — and
        // no file appears, because Electron hands the navigation to a download
        // manager that has no will-download handler here and drops it. The toast
        // then claims a file was saved that is not on disk.
        const saved = await api.ui.saveBinaryFile({
          title: `保存 ${result.name}`,
          defaultName: result.name,
          data: result.data,
        });
        if (!saved) return;
        onToast(`已保存 ${result.name}（${formatBytes(result.size)}）`, "success");
      } catch (failure) {
        onToast((failure as Error).message, "error");
      }
    },
    [api, onToast, path, sessionId],
  );

  const upload = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      for (const file of list) {
        if (file.size > 32 * 1024 * 1024) {
          onToast(`${file.name} 超过 32MB，请用 scp 上传`, "warning");
          continue;
        }
        try {
          const buffer = new Uint8Array(await file.arrayBuffer());
          let binary = "";
          for (let i = 0; i < buffer.length; i += 0x8000) {
            binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
          }
          await call(api, "sftp.upload", { sessionId, dir: path, name: file.name, data: btoa(binary) });
          onToast(`已上传 ${file.name}`, "success");
        } catch (failure) {
          onToast(`${file.name}：${(failure as Error).message}`, "error");
        }
      }
      void load(path);
    },
    [api, load, onToast, path, sessionId],
  );

  const remove = useCallback(
    async (file: RemoteFile) => {
      const confirmed = await api.ui.confirm({
        title: `删除 ${file.name}？`,
        message: file.dir ? "只能删除空目录。" : "远端文件会被立即删除，不进回收站。",
        confirmLabel: "删除",
        cancelLabel: "取消",
      });
      if (!confirmed) return;
      try {
        await call(api, "sftp.remove", { sessionId, path: joinPath(path, file.name), dir: file.dir });
        onToast(`已删除 ${file.name}`, "success");
        void load(path);
      } catch (failure) {
        onToast((failure as Error).message, "error");
      }
    },
    [api, load, onToast, path, sessionId],
  );

  const ask = useCallback(
    async (kind: "mkdir" | "rename", file?: RemoteFile) => {
      const value = await api.ui.input({
        title: kind === "mkdir" ? "新建目录" : "重命名",
        message: kind === "mkdir" ? `在 ${path} 下创建` : `把 ${file?.name} 改名为`,
        value: kind === "rename" ? file?.name : "",
        placeholder: kind === "mkdir" ? "目录名" : "新名字",
      });
      if (!value) return;
      try {
        if (kind === "mkdir") await call(api, "sftp.mkdir", { sessionId, path: joinPath(path, value) });
        else await call(api, "sftp.rename", { sessionId, from: joinPath(path, file!.name), to: joinPath(path, value) });
        void load(path);
      } catch (failure) {
        onToast((failure as Error).message, "error");
      }
    },
    [api, load, onToast, path, sessionId],
  );

  if (editing) {
    return (
      <div className="sd-files sd-editor">
        <div className="sd-files-bar">
          <button type="button" className="sd-mini-btn" title="返回目录" onClick={() => setEditing(null)}>
            <Icon name="back" size={12} />
          </button>
          <span className="sd-editor-path" title={editing.path}>
            {editing.path}
          </span>
          {editing.dirty && <span className="sd-dirty" />}
          <button
            type="button"
            className="sd-btn tiny primary"
            disabled={!editing.dirty || saving}
            onClick={() => void saveFile()}
          >
            {saving ? <Spinner /> : null} 保存
          </button>
        </div>
        <textarea
          className="sd-editor-area"
          spellCheck={false}
          value={editing.text}
          onChange={(event) => setEditing({ ...editing, text: event.target.value, dirty: true })}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "s") {
              event.preventDefault();
              void saveFile();
            }
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="sd-files"
      data-dropping={dropping || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDropping(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        void upload(event.dataTransfer.files);
      }}
    >
      <div className="sd-files-bar">
        {pathEdit === null ? (
          <button type="button" className="sd-path" title="点击输入路径" onClick={() => setPathEdit(path)}>
            {path || "…"}
          </button>
        ) : (
          <form
            className="sd-path-form"
            onSubmit={(event) => {
              event.preventDefault();
              void load(pathEdit ?? path);
              setPathEdit(null);
            }}
          >
            <input
              autoFocus
              value={pathEdit}
              spellCheck={false}
              onChange={(event) => setPathEdit(event.target.value)}
              onBlur={() => setPathEdit(null)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setPathEdit(null);
              }}
            />
          </form>
        )}
        <button
          type="button"
          className="sd-mini-btn"
          title="上一级"
          aria-label="上一级"
          disabled={path === "/" || !path}
          onClick={() => void load(parentPath(path))}
        >
          <Icon name="arrowUp" size={13} />
        </button>
        <button type="button" className="sd-mini-btn" title="刷新" onClick={() => void load(path)}>
          <Icon name="refresh" size={12} />
        </button>
        <button type="button" className="sd-mini-btn" title="新建目录" onClick={() => void ask("mkdir")}>
          <Icon name="plus" size={12} />
        </button>
        <button type="button" className="sd-mini-btn" title="上传文件" onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={12} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) void upload(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {/*
        The same band the terminal uses, in the same place: directly under the
        toolbar, above the content. One pane saying "this host cannot do X" is
        the same statement as the other's, so it gets the same shape and the same
        spot — a red rounded card in this pane and an amber band in that one was
        two answers to one question.
      */}
      {error && (
        <div className="sd-fail" role="status">
          <strong>打不开 {path || "/"}</strong>
          <p>{error}</p>
          <button type="button" className="sd-btn tiny" onClick={() => void load(path || "/")}>
            重试
          </button>
        </div>
      )}

      {loading && !entries && (
        <div className="sd-files-list">
          <div className="sd-skeleton-row" />
          <div className="sd-skeleton-row" />
          <div className="sd-skeleton-row wide" />
        </div>
      )}

      <div className="sd-files-list" role="list">
        {entries?.length === 0 && !loading && !error && (
          <div className="sd-files-empty">
            <p>这个目录是空的</p>
            <span>拖文件进来，或按 ↑ 上传。</span>
          </div>
        )}
        {entries?.map((file) => (
          <div
            key={file.name}
            role="listitem"
            className="sd-file"
            tabIndex={0}
            data-dir={file.dir || undefined}
            onClick={() => (file.dir ? void load(joinPath(path, file.name)) : void openFile(file))}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (file.dir) void load(joinPath(path, file.name));
                else void openFile(file);
              }
            }}
          >
            <span className="sd-file-icon">
              <Icon name={file.dir ? "folder" : file.link ? "link" : "file"} size={13} />
            </span>
            <span className="sd-file-name" title={file.name}>
              {file.name}
              {file.link && <em> →</em>}
            </span>
            <span className="sd-file-size">{file.dir ? "" : formatBytes(file.size)}</span>
            <span className="sd-file-time">{formatTime(file.mtime)}</span>
            <span className="sd-file-tools">
              {!file.dir && (
                <button
                  type="button"
                  className="sd-mini-btn"
                  title="下载到本机下载目录"
                  onClick={(event) => {
                    event.stopPropagation();
                    void download(file);
                  }}
                >
                  <Icon name="download" size={12} />
                </button>
              )}
              <button
                type="button"
                className="sd-mini-btn"
                title="重命名"
                onClick={(event) => {
                  event.stopPropagation();
                  void ask("rename", file);
                }}
              >
                <Icon name="edit" size={12} />
              </button>
              <button
                type="button"
                className="sd-mini-btn danger"
                title="删除"
                onClick={(event) => {
                  event.stopPropagation();
                  void remove(file);
                }}
              >
                <Icon name="trash" size={12} />
              </button>
            </span>
          </div>
        ))}
      </div>

      {dropping && (
        <div className="sd-drop-hint">
          <Icon name="upload" size={16} />
          松手即上传到 {path || "/"}
        </div>
      )}
    </div>
  );
}
/** ssh2's raw text names no remedy; say what the user can actually do next. */
function kindOfFailure(message: string): string {
  // Two wordings for one condition: the transport's own ("subsystem: sftp") when
  // the server answers at all, and ours when it never answers and the deadline
  // fires. One message for the reader, both inputs.
  if (/subsystem: sftp|没有 SFTP|no-sftp/i.test(message)) {
    return "这台主机没有开放 SFTP 子系统（git 服务器、路由器和部分设备会关掉它），文件标签用不了，终端仍然可用。";
  }
  if (/no-session|会话已断开/i.test(message)) return "会话已断开，返回列表重连一次。";
  if (/No such file|ENOENT/i.test(message)) return "目录不存在，点上面的路径自己输一个。";
  if (/Permission denied|EACCES/i.test(message)) return `权限不足，换一个有权限的目录：${message}`;
  return message;
}
