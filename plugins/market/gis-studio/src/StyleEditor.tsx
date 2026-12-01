/**
 * 样式编辑器。
 *
 * 四种模式（单色 / 分级 / 渐变 / 分类），选字段之后自动算断点并给一个默认配色 ——
 * 多数时候用户只想「按人口上色」，不该要求他先想清楚分几档。
 *
 * 断点在后端算：DuckDB 里一次取样本比前端翻页查快得多，而且和后端 SQL 用的是
 * 同一套 quantile 定义。
 */
import { useEffect, useMemo, useState } from "react";
import type { Layer, LayerStyle, PanelApi } from "./types";

const MODES: Array<{ id: LayerStyle["mode"]; label: string }> = [
  { id: "single", label: "单色" },
  { id: "graduated", label: "分级" },
  { id: "ramp", label: "渐变" },
  { id: "categorized", label: "分类" },
];

const RAMP_NAMES: Array<{ id: NonNullable<LayerStyle["ramp"]>; label: string }> = [
  { id: "sequential", label: "顺序" },
  { id: "diverging", label: "双向" },
  { id: "categorical", label: "多样" },
];

const SWATCHES = [
  "#2f7ed8", "#e8763a", "#3fae6a", "#c0468c", "#8a6bd1",
  "#d9a72b", "#2aa3b8", "#c9524b", "#5f7a3c", "#7c5c47",
];

export function StyleEditor({
  api,
  layer,
  onChange,
}: {
  api: PanelApi;
  layer: Layer;
  onChange: (patch: Partial<LayerStyle>) => void;
}) {
  const style = layer.style;
  const [busy, setBusy] = useState(false);

  /** 能当数值用的列 —— 有类型信息就用，没有就都列出来让用户选。 */
  const fields = useMemo(() => (layer.columns ?? []).filter((c) => c !== layer.geomColumn), [layer]);

  /*
   * 切换到分级/渐变但还没有断点时，自动算一次。
   *
   * 不自动的话，用户选了「分级」看到的还是一片同色 —— 那不像「功能没生效」，
   * 更像「这个功能坏了」。
   */
  useEffect(() => {
    if (style.mode !== "graduated" && style.mode !== "ramp") return;
    if (!style.field || style.breaks?.length) return;
    void refreshBreaks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style.mode, style.field]);

  async function refreshBreaks(classes = style.classes ?? 5, method = style.method ?? "quantile") {
    if (!style.field) return;
    setBusy(true);
    try {
      const result = (await api.rpc.invoke("style.breaks", {
        table: layer.table,
        field: style.field,
        classes,
        method,
      })) as { breaks: number[] };
      onChange({ breaks: result.breaks, classes, method });
    } finally {
      setBusy(false);
    }
  }

  async function refreshCategories() {
    if (!style.field) return;
    setBusy(true);
    try {
      const result = (await api.rpc.invoke("style.categories", {
        table: layer.table,
        field: style.field,
      })) as { categories: Array<{ value: string; count: number; color: string }> };
      onChange({ categories: result.categories });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gis-style">
      <div className="gis-style-row">
        <span className="gis-style-label">方式</span>
        <div className="gis-seg">
          {MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={`gis-seg-btn${style.mode === mode.id ? " is-on" : ""}`}
              onClick={() => onChange({ mode: mode.id })}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {style.mode === "single" ? (
        <div className="gis-style-row">
          <span className="gis-style-label">颜色</span>
          <div className="gis-swatches">
            {SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                className={`gis-dot${style.color === color ? " is-on" : ""}`}
                style={{ background: color }}
                onClick={() => onChange({ color })}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="gis-style-row">
            <span className="gis-style-label">字段</span>
            <select
              className="gis-select"
              value={style.field ?? ""}
              onChange={(event) =>
                // 换字段要清掉旧断点，否则颜色对应的是上一个字段的分级
                onChange({ field: event.currentTarget.value || null, breaks: null, categories: null })
              }
            >
              <option value="">选择字段…</option>
              {fields.map((field) => (
                <option key={field} value={field}>
                  {field}
                </option>
              ))}
            </select>
          </div>

          <div className="gis-style-row">
            <span className="gis-style-label">配色</span>
            <div className="gis-seg">
              {RAMP_NAMES.map((ramp) => (
                <button
                  key={ramp.id}
                  type="button"
                  className={`gis-seg-btn${style.ramp === ramp.id ? " is-on" : ""}`}
                  onClick={() => onChange({ ramp: ramp.id })}
                >
                  {ramp.label}
                </button>
              ))}
            </div>
          </div>

          {style.mode === "categorized" ? (
            <CategoryList
              api={api}
              layer={layer}
              style={style}
              busy={busy}
              onRefresh={refreshCategories}
              onChange={onChange}
            />
          ) : (
            <GraduatedControls
              style={style}
              busy={busy}
              onClasses={(classes) => void refreshBreaks(classes, style.method)}
              onMethod={(method) => void refreshBreaks(style.classes, method)}
            />
          )}
        </>
      )}

      <div className="gis-style-row">
        <span className="gis-style-label">不透明</span>
        <input
          className="gis-range"
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={style.opacity ?? 1}
          onChange={(event) => onChange({ opacity: Number(event.currentTarget.value) })}
        />
        <span className="gis-style-val">{Math.round((style.opacity ?? 1) * 100)}%</span>
      </div>

      <div className="gis-style-row">
        <span className="gis-style-label">渲染</span>
        <div className="gis-seg">
          {(
            [
              { id: "auto", label: "常规" },
              { id: "heatmap", label: "热力" },
              { id: "extrude", label: "3D" },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              className={`gis-seg-btn${(style.render ?? "auto") === option.id ? " is-on" : ""}`}
              onClick={() => onChange({ render: option.id })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {style.render === "extrude" ? (
        <div className="gis-style-row">
          <span className="gis-style-label">高度</span>
          <select
            className="gis-select"
            value={style.heightBy ?? ""}
            onChange={(event) => onChange({ heightBy: event.currentTarget.value || null })}
          >
            <option value="">固定高度</option>
            {fields.map((field) => (
              <option key={field} value={field}>
                {field}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="gis-style-row">
        <span className="gis-style-label">标注</span>
        <select
          className="gis-select"
          value={style.labelField ?? ""}
          onChange={(event) => onChange({ labelField: event.currentTarget.value || null })}
        >
          <option value="">不显示</option>
          {fields.map((field) => (
            <option key={field} value={field}>
              {field}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function GraduatedControls({
  style,
  busy,
  onClasses,
  onMethod,
}: {
  style: LayerStyle;
  busy: boolean;
  onClasses: (n: number) => void;
  onMethod: (m: "quantile" | "equal") => void;
}) {
  return (
    <>
      <div className="gis-style-row">
        <span className="gis-style-label">档数</span>
        <div className="gis-seg">
          {[3, 5, 7].map((n) => (
            <button
              key={n}
              type="button"
              className={`gis-seg-btn${(style.classes ?? 5) === n ? " is-on" : ""}`}
              onClick={() => onClasses(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <button type="button" className="gis-seg-btn" onClick={() => onMethod("equal")}>
          等距
        </button>
      </div>
      {style.breaks?.length ? (
        <div className="gis-style-breaks">
          {style.breaks.map((b, i) => (
            <span key={i} className="gis-break">
              {formatNum(b)}
            </span>
          ))}
          {busy ? <span className="gis-break is-busy">计算中…</span> : null}
        </div>
      ) : null}
    </>
  );
}

function CategoryList({
  api,
  layer,
  style,
  busy,
  onRefresh,
  onChange,
}: {
  api: PanelApi;
  layer: Layer;
  style: LayerStyle;
  busy: boolean;
  onRefresh: () => void;
  onChange: (patch: Partial<LayerStyle>) => void;
}) {
  const categories = style.categories ?? [];
  return (
    <>
      <div className="gis-style-row">
        <span className="gis-style-label" />
        <button type="button" className="gis-seg-btn" disabled={busy} onClick={onRefresh}>
          {busy ? "读取中…" : categories.length ? "重新统计" : "统计取值"}
        </button>
      </div>
      {categories.length ? (
        <ul className="gis-cats">
          {categories.slice(0, 10).map((cat) => (
            <li key={cat.value} className="gis-cat">
              <span className="gis-cat-dot" style={{ background: cat.color }} />
              <span className="gis-cat-name" title={cat.value}>
                {cat.value}
              </span>
              <span className="gis-cat-count">{cat.count}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function formatNum(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1000) return `${(value / 1000).toFixed(1)}k`;
  if (abs >= 10) return value.toFixed(0);
  return value.toFixed(2).replace(/\.?0+$/, "");
}

