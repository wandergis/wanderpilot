/**
 * 选中面板。
 *
 * 地图上点选了要素之后，这条浮在底部告诉你「选了什么、能做什么」。
 * 不做成抽屉：选中是个临时状态，看得见就够，不该占掉半屏地图。
 */
import { useState } from "react";
import type { PanelApi, Selection } from "./types";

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

  const entries = Object.entries(selection.layers);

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
          {entries.map(([layerId, entry]) => (
            <div key={layerId} className="gis-selection-group">
              <div className="gis-selection-layer">
                {layerLabel(layerId)}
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