/**
 * 选中面板。
 *
 * 地图上点选了要素之后，这条浮在底部告诉你「选了什么、能做什么」。
 * 不做成抽屉：选中是个临时状态，看得见就够，不该占掉半屏地图。
 */
import { useState } from "react";
import type { PanelApi, Selection } from "../shared/types";

export function SelectionPanel({
  api,
  selection,
  layerLabel,
  hasDrawer = false,
}: {
  api: PanelApi;
  selection: Selection | null;
  layerLabel: (id: string) => string;
  /** 抽屉打开时选中条要上移 —— 两者在 317px 宽里必然重叠。 */
  hasDrawer?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  if (!selection?.total) return null;

  /*
   * 按**数据源**聚合，不按图层。
   *
   * 选中集在 main 里是按图层分的（一个图层一套样式，瓦片也按图层出）。
   * 但同一份数据挂两个图层时，人点了一堆要素看到的是两组「北京 · 兴趣点」——
   * 同一个标题出现两遍，还各自截断。他要的是「这些是我从这份数据里选的」，
   * 不是「这两个图层各选了几个」。
   *
   * 按 `sourceId` 合并；属性快照拼起来（各自最多 4 条，合起来还是 4 条）。
   */
  const bySource = new Map<
    string,
    { label: string; count: number; features: Array<Record<string, unknown>> }
  >();
  for (const [layerId, entry] of Object.entries(selection.layers)) {
    const key = entry.sourceId ?? layerId;
    const bucket = bySource.get(key) ?? {
      label: entry.sourceLabel ?? layerLabel(layerId),
      count: 0,
      features: [],
    };
    bucket.count += entry.count;
    bucket.features.push(...(entry.features ?? []));
    bySource.set(key, bucket);
  }
  const entries = [...bySource.entries()];

  const exportSelection = async () => {
    setBusy(true);
    try {
      const result = (await api.rpc.invoke("selection.export", {
        tableName: "selected",
      })) as { table: string; rowCount: number };
      api.ui.toast(`已导出 ${result.rowCount} 行到 ${result.table}`, "success");
    } catch (error) {
      api.ui.toast(`导出失败：${(error as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`gis-selection${collapsed ? " is-collapsed" : ""}${hasDrawer ? " has-drawer" : ""}`}
    >
      <div className="gis-selection-head">
        <span className="gis-selection-count">
          选中 <b>{selection.total}</b> 个
        </span>
        <div className="gis-selection-fill" />
        <button
          type="button"
          className="gis-chip-mini"
          disabled={busy}
          onClick={exportSelection}
          title="把选中的要素存成一张表"
        >
          存为表
        </button>
        <button
          type="button"
          className="gis-chip-mini"
          onClick={() => void api.rpc.invoke("selection.clear")}
          title="清空选中"
        >
          清空
        </button>
        <button
          type="button"
          className="gis-icon"
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? "▴" : "▾"}
        </button>
      </div>

      {collapsed ? null : (
        <div className="gis-selection-body">
          {entries.map(([sourceKey, entry]) => (
            <div key={sourceKey} className="gis-selection-group">
              {/*
                一行一份数据。同一份数据挂了几个图层时，它们在上面已经合并
                成一组了 —— 重复的标题既占地方又让人以为选了两次。
              */}
              <div className="gis-selection-layer">
                <span className="gis-selection-source">{entry.label}</span>
                <span className="gis-selection-n">{entry.count}</span>
              </div>
              <ul className="gis-selection-list">
                {entry.features.slice(0, 4).map((feature, index) => (
                  <li key={index} className="gis-selection-item">
                    {Object.entries(feature)
                      .slice(0, 3)
                      .map(([key, value]) => `${value ?? ""}`)
                      .filter(Boolean)
                      .join(" · ")}
                  </li>
                ))}
                {entry.count > 4 ? (
                  <li className="gis-selection-item is-more">…还有 {entry.count - 4} 个</li>
                ) : null}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}