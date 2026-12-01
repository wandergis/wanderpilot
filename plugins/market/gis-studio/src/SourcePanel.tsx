/**
 * 数据源面板。
 *
 * 跟图层面板的分工：**这里管「有哪些底料」，那里管「怎么画」。**
 *
 * 一份数据可以有多个图层（同一个 POI 表，一个按分类着色、一个热力图），
 * 所以这个面板的每一行是「数据」，不是「图层」。行上的数字是行数和字段数，
 * 不是样式。
 *
 * 原来数据面板放的是「当前图层的属性表」—— 那是图层的属性，不是数据的管理。
 * 表格本身没浪费，挪到图层那边去了（点某一行看它的内容）。
 */
import { useCallback, useEffect, useState } from "react";
import type { Layer, PanelApi, Source } from "./types";

export function SourcePanel({
  api,
  sources,
  layers,
  onOpenTable,
  onUpload,
}: {
  api: PanelApi;
  sources: Source[];
  layers: Layer[];
  /** 点「看数据」时切到属性表 —— 那是图层的属性，不是数据源管理。 */
  onOpenTable: (table: string) => void;
  onUpload: () => void;
}) {
  const [confirmDrop, setConfirmDrop] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);

  /** 这份数据上挂了几个图层。 */
  const layerCount = useCallback(
    (sourceId: string) => layers.filter((layer) => layer.sourceId === sourceId).length,
    [layers],
  );

  const drop = async (source: Source) => {
    setBusy(source.id);
    try {
      await api.rpc.invoke("source.drop", { id: source.id });
      api.ui.toast(`已删除 ${source.label}`, "success");
    } catch (error) {
      api.ui.toast(`删除失败：${(error as Error).message}`, "error");
    } finally {
      setBusy(null);
      setConfirmDrop(null);
    }
  };

  const rename = async (source: Source) => {
    const next = (renaming?.value ?? "").trim();
    if (!next || next === source.id) {
      setRenaming(null);
      return;
    }
    setBusy(source.id);
    try {
      await api.rpc.invoke("source.rename", { id: source.id, name: next });
      setRenaming(null);
    } catch (error) {
      api.ui.toast((error as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const addLayer = async (source: Source) => {
    setBusy(source.id);
    try {
      await api.rpc.invoke("source.layer.add", { id: source.id });
      api.ui.toast(`已为 ${source.label} 新建图层`, "success");
    } catch (error) {
      api.ui.toast((error as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  if (sources.length === 0) {
    return (
      <div className="gis-source-panel">
        <div className="gis-source-empty">
          <strong>还没有数据</strong>
          <span>上传一份 GeoJSON、Shapefile、GeoParquet，或者直接跟 Agent 说「把它导进来」</span>
          <button type="button" className="gis-run" onClick={onUpload}>
            上传数据
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="gis-source-panel">
      <div className="gis-source-bar">
        <span className="gis-source-count">{sources.length} 份数据</span>
        <button type="button" className="gis-chip-mini" onClick={onUpload}>
          + 上传
        </button>
      </div>

      <ul className="gis-source-list">
        {sources.map((source) => {
          const count = layerCount(source.id);
          const isConfirming = confirmDrop === source.id;
          const isRenaming = renaming?.id === source.id;

          return (
            <li key={source.id} className={`gis-source${busy === source.id ? " is-busy" : ""}`}>
              <div className="gis-source-main">
                {isRenaming ? (
                  <input
                    className="gis-input gis-source-rename"
                    value={renaming.value}
                    autoFocus
                    onChange={(event) => setRenaming({ id: source.id, value: event.currentTarget.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void rename(source);
                      if (event.key === "Escape") setRenaming(null);
                    }}
                    onBlur={() => void rename(source)}
                  />
                ) : (
                  <button
                    type="button"
                    className="gis-source-name"
                    title="双击改名"
                    onDoubleClick={() => setRenaming({ id: source.id, value: source.id })}
                  >
                    {source.label}
                  </button>
                )}
                <span className="gis-source-meta">
                  {formatRows(source.rowCount)} 行 · {source.columnCount} 字段
                  {source.geomColumn ? "" : " · 无几何"}
                </span>
              </div>

              <div className="gis-source-where">
                <code className="gis-source-table">{source.table}</code>
                {count > 0 ? (
                  <span className="gis-source-layers" title={`${count} 个图层在用这份数据`}>
                    {count} 图层
                  </span>
                ) : (
                  <span className="gis-source-unused">未上图层</span>
                )}
              </div>

              <div className="gis-source-actions">
                <button
                  type="button"
                  className="gis-chip-mini"
                  onClick={() => onOpenTable(source.table)}
                  title="查看属性表"
                >
                  查看
                </button>
                {source.geomColumn ? (
                  <button
                    type="button"
                    className="gis-chip-mini"
                    onClick={() => void addLayer(source)}
                    title="基于这份数据再建一个图层（不同样式）"
                  >
                    + 图层
                  </button>
                ) : null}
                <button
                  type="button"
                  className="gis-chip-mini is-danger"
                  onClick={() => setConfirmDrop(source.id)}
                  title="删除这份数据"
                >
                  删除
                </button>
              </div>

              {isConfirming ? (
                <div className="gis-source-confirm">
                  <p>
                    删除 <strong>{source.label}</strong>？
                    {count > 0 ? `它的 ${count} 个图层会一起删掉。` : "这份数据还没有图层。"}
                  </p>
                  <div className="gis-source-confirm-actions">
                    <button type="button" className="gis-chip-mini is-danger" onClick={() => void drop(source)}>
                      确认删除
                    </button>
                    <button type="button" className="gis-chip-mini" onClick={() => setConfirmDrop(null)}>
                      取消
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function formatRows(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 10_000) return `${(count / 1000).toFixed(1)}k`;
  return count.toLocaleString("zh-CN");
}