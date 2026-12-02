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
import type { Layer, LayerStyle, PanelApi } from "../shared/types";
import { StyleEditor } from ".//StyleEditor";
import { FilterEditor } from ".//FilterEditor";
import { swatches } from "../shared/swatches.mjs";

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
  /** 哪一个图层展开了筛选面板。跟样式面板互斥 —— 两个都展开会把行挤爆。 */
  const [filtering, setFiltering] = useState<string | null>(null);
  /** 有没有随插件分发的示例数据 —— 没有就不显示那个按钮。 */
  const [demoReady, setDemoReady] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  /*
   * 示例数据可不可用。
   *
   * 要重试。面板在渲染进程先挂载，插件 main 在 worker 里异步激活 —— 第一次
   * 调必然拿到 `No RPC handler for demo.available`，跟 `panel.hello` 是同
   * 一个时序问题。不重试的话「加载示例数据」按钮永远不出现，而空状态里那句
   * 「或者直接跟 Agent 说」就成了新用户唯一的出路。
   */
  useEffect(() => {
    let tries = 0;
    let timer = 0;
    let alive = true;
    const probe = () => {
      tries += 1;
      void api.rpc
        .invoke("demo.available")
        .then((result) => {
          if (alive) setDemoReady(Boolean((result as { available?: boolean }).available));
        })
        .catch(() => {
          if (!alive || tries >= 16) return;
          timer = window.setTimeout(probe, 250);
        });
    };
    probe();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api]);

  const update = (id: string, patch: Partial<Layer>) => {
    void api.rpc.invoke("layer.update", { id, patch });
  };

  /**
   * 上下挪一层。
   *
   * 用「和邻居交换」而不是拖动排序：面板只有 317px 宽，行高不到 30px，
   * 拖起来手指/鼠标稍微一偏就落到别处；而且地图本身要拖拽平移，两种拖拽
   * 在同一个面板里容易误触。
   *
   * 传 before/after 而不是下标 —— 主进程按 id 找位置，界面不用维护索引。
   */
  const move = (id: string, direction: -1 | 1, index: number) => {
    const neighbour = layers[index + direction];
    if (!neighbour) return;
    void api.rpc.invoke(
      "layer.move",
      direction < 0 ? { id, before: neighbour.id } : { id, after: neighbour.id },
    );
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
      {layers.map((layer, index) => {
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
                {/*
                  色带 + 一句「怎么画」。
                  行数是数据的事，在数据面板里；同一份数据挂两个图层时，
                  区别恰恰在这一行（一个分类着色、一个热力图）。
                  色带比文字快得多 —— 一眼就知道这一层是单色、分五档、还是分类。
                */}
                <span className="gis-layer-meta">
                  <SwatchBar style={layer.style} />
                  <span className="gis-layer-hint">{styleHint(layer.style) || "单色"}</span>
                  {layer.id !== layer.table ? (
                    <span className="gis-layer-source" title={`基于 ${layer.table}`}>
                      {layer.table}
                    </span>
                  ) : null}
                </span>
              </div>

              {/*
                上下挪。只在真的能挪的时候出现 —— 首行的「上移」按不出来
                比按了没反应更让人困惑。
                注意方向：列表靠下的图层在地图上盖住靠上的（绘制顺序就是数组
                顺序），所以「下移」是往上盖，「上移」是往下沉。图标按**列表**
                方向画，不按地图方向 —— 用户看的是列表。
              */}
              {index > 0 ? (
                <button
                  type="button"
                  className="gis-layer-move"
                  title="往下沉一层"
                  onClick={(event) => {
                    event.stopPropagation();
                    move(layer.id, -1, index);
                  }}
                >
                  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                    <path d="M8 3.5v9M8 12.5l-3.4-3.4M8 12.5l3.4-3.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </button>
              ) : null}
              {index < layers.length - 1 ? (
                <button
                  type="button"
                  className="gis-layer-move"
                  title="往上盖一层"
                  onClick={(event) => {
                    event.stopPropagation();
                    move(layer.id, 1, index);
                  }}
                >
                  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                    <path d="M8 12.5v-9M8 3.5L4.6 6.9M8 3.5l3.4 3.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                </button>
              ) : null}

              {/*
                筛选按钮。有生效中的条件时点亮 —— 否则「为什么这个图层少了东西」
                没有任何线索。
              */}
              <button
                type="button"
                className={`gis-layer-filter${filtering === layer.id ? " is-open" : ""}${
                  layer.filter?.field ? " is-on" : ""
                }`}
                title={layer.filter?.field ? `筛选：${layer.filter.field}` : "筛选"}
                onClick={(event) => {
                  event.stopPropagation();
                  setFiltering(filtering === layer.id ? null : layer.id);
                  setStyling(null);
                }}
              >
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path d="M2.5 4h11M4.8 8h6.4M6.8 12h2.4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>

              <button
                type="button"
                className={`gis-layer-style${open ? " is-open" : ""}`}
                title="样式"
                onClick={(event) => {
                  event.stopPropagation();
                  setStyling(open ? null : layer.id);
                  setFiltering(null);
                }}
              >
                {/* 三个叠起来的小方块，比一个调色盘更能读成「样式」 */}
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <circle cx="5" cy="5" r="2.6" fill="currentColor" opacity=".9" />
                  <circle cx="11" cy="5" r="2.6" fill="currentColor" opacity=".55" />
                  <circle cx="8" cy="10.6" r="2.6" fill="currentColor" opacity=".72" />
                </svg>
              </button>

              {/*
                删图层。**只删这一层，数据还在** —— 数据和图层拆开之后这是
                两件事，删掉的图层随时能从数据面板重新挂一个。

                主图层（`id === table`）删掉之后 `mergeCatalog` 会按数据把它
                重建回来 —— 也就是说删主图层等于「把样式恢复成默认」。
                真要删数据得去数据面板。这一点在 tooltip 里说清楚。
              */}
              <button
                type="button"
                className="gis-layer-remove"
                title={
                  layer.id === layer.table
                    ? "移除这一层（数据还在；下次会以默认样式重新出现）"
                    : "移除这个图层（数据还在）"
                }
                onClick={(event) => {
                  event.stopPropagation();
                  void api.rpc.invoke("layer.remove", { id: layer.id });
                }}
              >
                <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                  <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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

            {filtering === layer.id ? (
              <FilterEditor
                api={api}
                layer={layer}
                onChange={(next) => update(layer.id, { filter: next } as Partial<Layer>)}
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

/**
 * 图层的「画法」一句话。
 *
 * 数据源和图层拆开之后，行数属于数据，图层该说的是**怎么画**：
 * 单色 / 分级 / 分类 / 热力图 / 3D。这是图层面板存在的理由 ——
 * 同一份数据挂两个图层，区别就在这一行。
 */
/**
 * 图层行上的小色带。
 *
 * 单色时是一小段实色，分级/分类时是并排的几格。用 `swatches()` 算 ——
 * 跟图例和实际渲染是同一份算法，不会出现「列表说五档、地图画三档」。
 */
function SwatchBar({ style }: { style: LayerStyle | undefined }) {
  const items = swatches(style);
  if (items.length === 0) return null;

  // 分类可能到 8 类，行里放不下。超过 5 个就压成一条渐变 —— 细节在图例里看。
  const shown = items.length > 5 ? items.slice(0, 5) : items;
  return (
    <span className="gis-swatchbar" aria-hidden="true">
      {shown.map((item, index) => (
        <span key={index} className="gis-swatchbar-part" style={{ background: item.color }} />
      ))}
    </span>
  );
}

function styleHint(style: LayerStyle | undefined): string {
  if (!style) return "";

  // 渲染方式优先：热力图和 3D 一眼就能认出来，比「单色」信息量大。
  if (style.render === "heatmap") return "热力图";
  if (style.render === "extrude") return style.heightBy ? `3D · ${style.heightBy}` : "3D";

  if (style.mode === "single" || !style.field) return "";
  const mode = style.mode === "graduated" ? "分级" : style.mode === "ramp" ? "渐变" : "分类";
  return `${mode} · ${style.field}`;
}