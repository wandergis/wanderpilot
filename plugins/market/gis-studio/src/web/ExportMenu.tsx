/**
 * 导出菜单。
 *
 * 工作台里算得再准，交付不出去就没有价值。测绘交 Shapefile、规划交
 * GeoPackage、网页用 GeoJSON —— 这三样占了大半。
 *
 * 路径不弹对话框：插件 main 拿不到保存对话框（那是渲染进程的 `api.ui`），
 * 而 `saveTextFile` 在内容为空时连对话框都不弹就返回 undefined，借它只选路径
 * 这条路走不通。所以固定写到工作区的 `exports/`，导出完直接在 Finder 里定位 ——
 * 路径可预期，再导出也能覆盖。
 */
import { useEffect, useRef, useState } from "react";
import type { PanelApi } from "../shared/types";

interface Format {
  ext: string;
  label: string;
}

export function ExportMenu({ api, table }: { api: PanelApi; table: string | null }) {
  const [open, setOpen] = useState(false);
  const [formats, setFormats] = useState<Format[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ path: string; label: string; renamed?: string[] } | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void api.rpc
      .invoke("publish.formats")
      .then((result) => setFormats((result as { formats?: Format[] }).formats ?? []))
      .catch(() => setFormats([]));
  }, [api]);

  /*
   * 点外面收起来。
   *
   * 用 `pointerdown` 不用 `click`：click 要等 mouseup，而菜单项的点击也会冒泡
   * 到这里 —— 顺序处理不好会把刚点开的菜单立刻关掉。
   */
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const run = async (format: Format) => {
    if (!table || busy) return;
    setBusy(format.ext);
    setDone(null);
    try {
      // 先让 main 写在工作的 exports/ 下 —— 它拿不到保存对话框。
      const result = (await api.rpc.invoke("publish", { table, format: format.ext })) as {
        path?: string;
        renamed?: string[];
      };
      if (!result?.path) return;
      // 再搬到用户选的位置。取消时什么都不做，临时文件留在 exports/ 里无所谓。
      const saved = await api.services.files.saveCopy(result.path);
      if (saved) {
        setDone({ path: saved, label: format.label, renamed: result.renamed });
        api.ui.toast(`已导出 ${format.label}`, "success");
      }
    } catch (error) {
      api.ui.toast((error as Error).message, "warning");
    } finally {
      setBusy(null);
      setOpen(false);
    }
  };

  return (
    <div className="gis-export" ref={menu}>
      <button
        type="button"
        className={`gis-chip-mini${open ? " is-on" : ""}`}
        onClick={() => setOpen((v) => !v)}
        disabled={!table}
        title="导出成文件"
      >
        导出
      </button>

      {open ? (
        <div className="gis-export-menu">
          {formats.map((format) => (
            <button
              key={format.ext}
              type="button"
              className="gis-export-item"
              onClick={() => void run(format)}
              disabled={busy !== null}
            >
              <span>{format.label}</span>
              <span className="gis-export-ext">{busy === format.ext ? "…" : `.${format.ext}`}</span>
            </button>
          ))}
        </div>
      ) : null}

      {done ? (
        <div className="gis-export-done">
          <span className="gis-export-path" title={done.path}>
            {done.path.split("/").slice(-2).join("/")}
          </span>
          <button
            type="button"
            className="gis-chip-mini"
            onClick={() => void api.services.files.reveal(done.path)}
          >
            定位
          </button>
          {done.renamed?.length ? (
            <span className="gis-export-note" title={done.renamed.join("\n")}>
              {done.renamed.length} 个字段名被截断
            </span>
          ) : null}
          <button type="button" className="gis-chip-mini" onClick={() => setDone(null)}>
            ✕
          </button>
        </div>
      ) : null}
    </div>
  );
}