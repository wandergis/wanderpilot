/**
 * 图例。
 *
 * 没有图例的分级着色等于一堆漂亮的颜色 —— 你看不出深蓝是「人口多」还是
 * 「人口少」。所以它和着色用**同一份** breaks 和色带，不是另画一个示意图。
 */
import { useState } from "react";
import type { Layer, LayerStyle } from "./types";
import { RAMPS } from "./symbology.mjs";

/** 从样式里取出「每一档对应什么颜色」—— 和 colorExpression 的分档逻辑一致。 */
function swatches(style: LayerStyle): Array<{ color: string; label: string }> {
  const ramp = (RAMPS as Record<string, string[]>)[style.ramp ?? "sequential"] ?? RAMPS.sequential;

  if (style.mode === "categorized") {
    return (style.categories ?? []).slice(0, 8).map((cat) => ({
      color: cat.color,
      label: cat.value,
    }));
  }

  const breaks = style.breaks ?? [];
  if (breaks.length === 0) return [{ color: style.color, label: "全部" }];

  if (style.mode === "ramp") {
    // 连续渐变只给两端和一个中点，中间是插值出来的，列全了反而误导。
    const last = Math.max(breaks.length - 1, 1);
    const pick = (i: number) => ramp[Math.round((i / last) * (ramp.length - 1))];
    return [
      { color: pick(0), label: formatNum(breaks[0]) },
      { color: pick(Math.floor(last / 2)), label: formatNum(breaks[Math.floor(breaks.length / 2)]) },
      { color: pick(last), label: formatNum(breaks[breaks.length - 1]) },
    ];
  }

  // 分级：每档一个色块，标签是「下限 – 上限」。
  const last = Math.max(breaks.length - 1, 1);
  return breaks.map((value, index) => {
    const next = breaks[index + 1];
    return {
      color: ramp[Math.round((index / last) * (ramp.length - 1))],
      label: next === undefined ? `≥ ${formatNum(value)}` : `${formatNum(value)} – ${formatNum(next)}`,
    };
  });
}

export function Legend({ layers, hasDrawer = false }: { layers: Layer[]; hasDrawer?: boolean }) {
  const [open, setOpen] = useState(true);
  // 单色图层不进图例 —— 「蓝色代表这个图层」不需要说明。
  const shown = layers.filter(
    (layer) =>
      layer.visible &&
      layer.style &&
      layer.style.mode !== "single" &&
      (layer.style.breaks?.length || layer.style.categories?.length),
  );

  if (shown.length === 0) return null;

  return (
    <div
      className={`gis-legend${open ? "" : " is-collapsed"}${hasDrawer ? " has-drawer" : ""}`}
    >
      <button type="button" className="gis-legend-head" onClick={() => setOpen((v) => !v)}>
        <span>图例</span>
        <span className="gis-legend-caret">{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <div className="gis-legend-body">
          {shown.map((layer) => (
            <div key={layer.id} className="gis-legend-group">
              <div className="gis-legend-title">
                {layer.label}
                {layer.style.field ? <span className="gis-legend-field">{layer.style.field}</span> : null}
              </div>
              <ul className="gis-legend-list">
                {swatches(layer.style).map((item, index) => (
                  <li key={index} className="gis-legend-item">
                    <span className="gis-legend-swatch" style={{ background: item.color }} />
                    <span className="gis-legend-label">{item.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </div>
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