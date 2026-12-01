/**
 * 图层列表 + 符号化。
 *
 * 每一行是一个图层，点开才出现样式设置 —— 常驻会让列表变成一堵墙，而多数时候
 * 你只是想知道有哪些图层。
 *
 * 样式改动走 `layer.update` 带 `{ style: … }`，主进程会让这个图层的瓦片缓存
 * 失效并推新状态，所以改完立刻能看到效果。
 */
import { useEffect, useState } from "react";
import type { Layer, LayerStyle, PanelApi } from "./types";
import { StyleEditor } from "./StyleEditor";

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
  const [styling, setStyling] = useState<string | null>(null);
  /** 有没有随插件分发的示例数据 —— 没有就不显示那个按钮。 */
  const [demoReady, setDemoReady] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  useEffect(() => {
    void api.rpc
      .invoke("demo.available")
      .then((result) => setDemoReady(Boolean((result as { available?: boolean }).available)))
      .catch(() => setDemoReady(false));
  }, [api]);

  const update = (id: string, patch: Partial<Layer>) => {
    void api.rpc.invoke("layer.update", { id, patch });
  };

  const updateStyle = (layer: Layer, patch: Partial<LayerStyle>) => {
    update(layer.id, { style: { ...layer.style, ...patch } });
  };

  if (layers.length === 0) {
    return (
      <div className="gis-empty">
        <p>还没有图层</p>
        <span>导入一个 GeoJSON、Shapefile 或 GeoParquet，或者直接跟 Agent 说「把它导进来」</span>
        {demoReady ? (
          <button
            type="button"
            className="gis-run gis-demo-btn"
            disabled={loadingDemo}
            onClick={async () => {
              setLoadingDemo(true);
              try {
                const result = (await api.rpc.invoke("demo.load")) as { loaded: unknown[] };
                api.ui.toast(`已加载 ${result.loaded.length} 份示例数据`, "success");
              } catch (error) {
                api.ui.toast(`加载失败：${(error as Error).message}`, "error");
              } finally {
                setLoadingDemo(false);
              }
            }}
          >
            {loadingDemo ? "加载中…" : "加载示例数据"}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <ul className="gis-layers">
      {layers.map((layer) => {
        const open = styling === layer.id;
        return (
          <li
            key={layer.id}
            className={`gis-layer-item${activeTable === layer.table ? " is-active" : ""}`}
          >
            <div
              className={`gis-layer${layer.visible ? "" : " is-hidden"}${
                activeTable === layer.table ? " is-active" : ""
              }`}
              onClick={() => onPreview(layer.table)}
            >
              <button
                type="button"
                className="gis-swatch"
                title={layer.visible ? "隐藏" : "显示"}
                style={{ background: layer.style?.color ?? layer.color }}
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
                  {styleHint(layer.style) ? ` · ${styleHint(layer.style)}` : ""}
                </span>
              </div>

              <button
                type="button"
                className={`gis-layer-style${open ? " is-open" : ""}`}
                title="样式"
                onClick={(event) => {
                  event.stopPropagation();
                  setStyling(open ? null : layer.id);
                }}
              >
                {/* 三个叠起来的小方块，比一个调色盘更能读成「样式」 */}
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <circle cx="5" cy="5" r="2.6" fill="currentColor" opacity=".9" />
                  <circle cx="11" cy="5" r="2.6" fill="currentColor" opacity=".55" />
                  <circle cx="8" cy="10.6" r="2.6" fill="currentColor" opacity=".72" />
                </svg>
              </button>
            </div>

            {open ? (
              <StyleEditor
                api={api}
                layer={layer}
                onChange={(patch) => updateStyle(layer, patch)}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function formatCount(count: number | undefined): string {
  if (count === undefined) return "";
  if (count < 1000) return `${count} 行`;
  if (count < 1_000_000) return `${(count / 1000).toFixed(1)}k 行`;
  return `${(count / 1_000_000).toFixed(1)}M 行`;
}

/** 列表行上的一行提示，说明这层现在按什么上色。 */
function styleHint(style: LayerStyle | undefined): string {
  if (!style || style.mode === "single" || !style.field) return "";
  const mode =
    style.mode === "graduated" ? "分级" : style.mode === "ramp" ? "渐变" : "分类";
  return `${mode} · ${style.field}`;
}