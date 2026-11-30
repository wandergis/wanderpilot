/**
 * 图层列表。
 *
 * 悬停才露出操作按钮 —— 一行里塞满了眼睛、调色盘、透明度会让「哪个图层是哪个」
 * 这件事本身变难读。默认只显示颜色点、名字、要素数。
 */
import { useState } from "react";
import type { Layer, PanelApi } from "./types";

const PALETTE = [
  "#2f7ed8", "#e8763a", "#3fae6a", "#c0468c", "#8a6bd1",
  "#d9a72b", "#2aa3b8", "#c9524b", "#5f7a3c", "#7c5c47",
];

export function LayerList({
  api,
  layers,
  onPreview,
  activeTable,
}: {
  api: PanelApi;
  layers: Layer[];
  onPreview: (table: string) => void;
  activeTable: string | null;
}) {
  const [editing, setEditing] = useState<string | null>(null);

  const update = (id: string, patch: Partial<Layer>) => {
    void api.rpc.invoke("layer.update", { id, patch });
  };

  if (layers.length === 0) {
    return (
      <div className="gis-empty">
        <p>还没有图层</p>
        <span>导入一个 GeoJSON、Shapefile 或 GeoParquet，或者直接跟 Agent 说「把它导进来」</span>
      </div>
    );
  }

  return (
    <ul className="gis-layers">
      {layers.map((layer) => (
        <li
          key={layer.id}
          className={`gis-layer${layer.visible ? "" : " is-hidden"}${
            activeTable === layer.table ? " is-active" : ""
          }`}
          onClick={() => onPreview(layer.table)}
        >
          <button
            type="button"
            className="gis-swatch"
            title={layer.visible ? "隐藏" : "显示"}
            style={{ background: layer.color }}
            onClick={(event) => {
              event.stopPropagation();
              update(layer.id, { visible: !layer.visible });
            }}
          >
            {layer.visible ? null : <span className="gis-swatch-off" />}
          </button>

          <div className="gis-layer-body">
            {editing === layer.id ? (
              <input
                className="gis-rename"
                defaultValue={layer.label}
                autoFocus
                onClick={(event) => event.stopPropagation()}
                onBlur={(event) => {
                  const label = event.currentTarget.value.trim();
                  if (label && label !== layer.label) update(layer.id, { label });
                  setEditing(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <span
                className="gis-layer-name"
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  setEditing(layer.id);
                }}
              >
                {layer.label}
              </span>
            )}
            <span className="gis-layer-meta">
              {formatCount(layer.rowCount)}
              {layer.geomColumn ? "" : " · 无几何"}
            </span>
          </div>

          <div className="gis-layer-tools" onClick={(event) => event.stopPropagation()}>
            {PALETTE.slice(0, 5).map((color) => (
              <button
                key={color}
                type="button"
                className="gis-dot"
                style={{ background: color }}
                aria-label={`颜色 ${color}`}
                onClick={() => update(layer.id, { color })}
              />
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function formatCount(count: number | undefined): string {
  if (count === undefined) return "";
  if (count < 1000) return `${count} 行`;
  if (count < 1_000_000) return `${(count / 1000).toFixed(1)}k 行`;
  return `${(count / 1_000_000).toFixed(1)}M 行`;
}