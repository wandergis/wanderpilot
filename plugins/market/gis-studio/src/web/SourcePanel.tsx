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
import type { Layer, PanelApi, Source } from "../shared/types";

export function SourcePanel({
  api,
  sources,
  layers,
  onOpenTable,
  onOpenLayer,
  onUpload,
}: {
  api: PanelApi;
  sources: Source[];
  layers: Layer[];
  /** 点「看数据」时切到属性表 —— 那是图层的属性，不是数据源管理。 */
  onOpenTable: (table: string) => void;
  /** 点图层行时切到图层面板并展开它的样式。 */
  onOpenLayer?: (layerId: string) => void;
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

  /**
   * 把地图移到这份数据的范围。
   *
   * 走 `focus` 而不是自己算 zoom：面板知道自己的可用尺寸，主进程不知道。
   * 这里只把 bbox 递过去，怎么摆由面板决定。
   */
  const zoomTo = async (source: Source) => {
    if (!source.bbox) return;
    try {
      await api.rpc.invoke("focus", { bounds: source.bbox });
    } catch (error) {
      api.ui.toast((error as Error).message, "error");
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
          const layerItems = layers.filter((layer) => layer.sourceId === source.id);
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

              {/*
                出处：从哪来、什么时候、什么坐标系。
                这三样是数据源的身份 —— 没有它，「这份数据是什么」只能靠表名猜。
              */}
              {source.origin || source.crs ? (
                <div className="gis-source-origin" title={source.origin ?? ""}>
                  {source.origin ? <span className="gis-source-file">{shortOrigin(source.origin)}</span> : null}
                  {source.crs ? <span className="gis-source-crs">{prettyCrs(source.crs)}</span> : null}
                  {source.importedAt ? (
                    <span className="gis-source-when">{relativeTime(source.importedAt)}</span>
                  ) : null}
                </div>
              ) : null}

              <div className="gis-source-actions">
                <button
                  type="button"
                  className="gis-chip-mini"
                  onClick={() => onOpenTable(source.table)}
                  title="查看属性表"
                >
                  查看
                </button>
                {/*
                  「缩放到这份数据」是数据管理里最常用的动作 —— 刚导入一份
                  不知道在哪的数据，第一件事就是看它在哪。
                */}
                {source.bbox ? (
                  <button
                    type="button"
                    className="gis-chip-mini"
                    onClick={() => void zoomTo(source)}
                    title="把地图移到这份数据的范围"
                  >
                    定位
                  </button>
                ) : null}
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

              {/*
                这份数据挂了哪些图层，就地列出来。
                Kepler 的「数据在上、图层在下」就是让人在一屏里看到这个关系——
                以前要点「图层」抽屉才知道某份数据画成了几层、都长什么样，
                再点回来才能继续管数据，来回切一次丢一次上下文。
              */}
              {layerItems.length > 0 ? (
                <ul className="gis-source-layerlist">
                  {layerItems.map((layer) => (
                    <li key={layer.id} className="gis-source-layerrow">
                      <button
                        type="button"
                        className={`gis-source-eyedot${layer.visible ? " is-on" : ""}`}
                        title={layer.visible ? "隐藏这一层" : "显示这一层"}
                        onClick={() =>
                          void api.rpc.invoke("layer.update", {
                            id: layer.id,
                            patch: { visible: !layer.visible },
                          })
                        }
                      >
                        <span style={{ background: layer.style?.color ?? layer.color }} />
                      </button>
                      <button
                        type="button"
                        className="gis-source-layername"
                        title="打开图层样式"
                        onClick={() => onOpenLayer?.(layer.id)}
                      >
                        {layer.label}
                      </button>
                      <span className="gis-source-layerstyle">
                        {layer.style?.mode === "graduated"
                          ? `分级 ${layer.style.field ?? ""}`
                          : layer.style?.mode === "categorized"
                            ? `分类 ${layer.style.field ?? ""}`
                            : layer.style?.mode === "ramp"
                              ? `渐变 ${layer.style.field ?? ""}`
                              : layer.style?.render === "heatmap"
                                ? "热力图"
                                : layer.style?.render === "extrude"
                                  ? "3D"
                                  : "单色"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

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

/**
 * 出处太长就截短。
 *
 * 「示例 · districts.parquet」这种前缀是给列表读的，真正有用的是文件名；
 * 面板只有 300px 宽，全写出来会把 CRS 和时间挤出去。
 */
function shortOrigin(origin: string): string {
  const name = origin.split("/").pop() ?? origin;
  return name.length > 22 ? `${name.slice(0, 20)}…` : name;
}

/**
 * 坐标系只显示数字部分。
 *
 * `EPSG:4326` 写全了占地方，而人在这个上下文里认的就是 4326 / 3857。
 */
function prettyCrs(crs: string): string {
  const match = /(\d{4,6})/.exec(crs);
  return match ? `EPSG:${match[1]}` : crs;
}

/** 「3 分钟前 / 2 小时前 / 昨天 / 3 天前」。比绝对时间有用。 */
function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "昨天";
  if (days < 30) return `${days} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}