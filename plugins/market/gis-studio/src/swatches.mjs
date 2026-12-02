/**
 * 「这个图层现在长什么样」—— 一组色块。
 *
 * 图层行和图例都要用同一份。分两个实现迟早会不一致：改了分级数，图例更新了
 * 而列表里的色带还是旧的，人就会怀疑哪个是真的。
 *
 * 跟 `colorExpression` 的分档逻辑必须一致（`symbology.mjs`），这里是它的
 * 显示版本。
 */
import { RAMPS } from "./symbology.mjs";

export function formatBins(value) {
  if (value === null || value === undefined) return "—";
  if (Math.abs(value) >= 1000) return String(Math.round(value));
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2);
}

/**
 * @param {import("./types").LayerStyle} style
 * @returns {Array<{ color: string; label: string }>}
 */
export function swatches(style) {
  if (!style) return [];

  // 热力图没有「分档」，给一条渐变带给个交代。
  if (style.render === "heatmap") {
    return [
      { color: "rgba(64,152,214,0.75)", label: "低" },
      { color: "rgba(88,190,140,0.85)", label: "" },
      { color: "rgba(232,200,70,0.9)", label: "" },
      { color: "rgba(238,130,45,0.95)", label: "" },
      { color: "rgba(200,40,40,1)", label: "高" },
    ];
  }

  // 3D 拉伸：高度不是颜色，给单色加一个「高度」说明就够了。
  if (style.render === "extrude") {
    return [{ color: style.color, label: style.heightBy ? `高度 ${style.heightBy}` : "统一高度" }];
  }

  const ramp = RAMPS[style.ramp ?? "sequential"] ?? RAMPS.sequential;

  if (style.mode === "categorized") {
    return (style.categories ?? []).slice(0, 8).map((cat) => ({
      color: cat.color,
      label: String(cat.value ?? ""),
    }));
  }

  const breaks = style.breaks ?? [];
  if (breaks.length === 0) return [{ color: style.color, label: "" }];

  if (style.mode === "ramp") {
    // 连续渐变只给两端和一个中点 —— 中间是插值出来的，列全了反而误导。
    const last = Math.max(breaks.length - 1, 1);
    const pick = (i) => ramp[Math.round((i / last) * (ramp.length - 1))];
    return [
      { color: pick(0), label: formatBins(breaks[0]) },
      { color: pick(Math.floor(last / 2)), label: formatBins(breaks[Math.floor(breaks.length / 2)]) },
      { color: pick(last), label: formatBins(breaks[breaks.length - 1]) },
    ];
  }

  // 分级：每档一个色块，标签是「下限 – 上限」。
  const last = Math.max(breaks.length - 1, 1);
  return breaks.map((value, index) => {
    const next = breaks[index + 1];
    return {
      color: ramp[Math.round((index / last) * (ramp.length - 1))],
      label: next === undefined ? `≥ ${formatBins(value)}` : `${formatBins(value)}–${formatBins(next)}`,
    };
  });
}