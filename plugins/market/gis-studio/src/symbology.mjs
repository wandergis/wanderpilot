/**
 * 符号化：把「按这个字段上色」翻译成 MapLibre 的表达式。
 *
 * 这里只做翻译，不碰 DOM、不碰 duckdb —— 所以 Node 侧能算分类区间，浏览器侧
 * 能拼表达式，同一个模块两边跑。
 *
 * 四种模式，覆盖了 QGIS / Kepler 里 90% 的实际用法：
 *
 *   single      单一颜色
 *   graduated   分级（按分位数或等距切成 N 档）—— 人口、产值这类偏态分布用它
 *   ramp        连续渐变（线性插值）—— 密度、温度这类连续量用它
 *   categorized 分类（按字符串值给不同颜色）—— 类型、等级这类离散量用它
 *
 * 为什么默认分位数而不是等距：真实数据几乎都是偏态。等距切分会让 90% 的值挤在
 * 第一档，图上一片同色。分位数保证每档要素数接近。
 */

/** 结果落在哪一档 —— 也是 ColorBrewer 那套经得起看的配色。 */
export const RAMPS = {
  /*
   * 顺序色带：从浅蓝到深藏青。
   *
   * 不能用 ColorBrewer 的 Greens —— 它的起点 `#f7fcf0` 几乎是白色，画在浅色
   * 底图上最低那档根本看不见（实测：人口最少的几个城市变成一个个空洞）。这里
   * 改用蓝系并抬高起点，浅色底图和深色底图上都能读出五档。
   */
  sequential: [
    "#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5",
    "#08519c", "#08306b",
  ],
  diverging: [
    "#8c510a", "#bf812d", "#dfc27d", "#f6e8c3", "#f5f5f5",
    "#c7eae5", "#80cdc1", "#35978f", "#01665e",
  ],
  categorical: [
    "#2f7ed8", "#e8763a", "#3fae6a", "#c0468c", "#8a6bd1",
    "#d9a72b", "#2aa3b8", "#c9524b", "#5f7a3c", "#7c5c47",
  ],
};

export const SYMBOLOGY_MODES = ["single", "graduated", "ramp", "categorized"];

/** 默认样式。图层建出来时用它，所以「加了一层」和「它长什么样」是同一件事。 */
export function defaultStyle(color) {
  return {
    mode: "single",
    color,
    ramp: "sequential",
    field: null,
    classes: 5,
    method: "quantile",
    breaks: null,
    categories: null,
    // 点的半径、线的宽度都可以按字段放大，后面单独扩。
    sizeBy: null,
    labelField: null,
    /*
     * 渲染方式。几何本身决定「能怎么画」，这里决定「实际怎么画」：
     *   auto    按几何自动（点用圆、线用描边、面用填充）—— 默认
     *   heatmap 热力图（只有点有意义，密度一目了然）
     *   extrude 3D 拉伸（只有面有意义，用字段定高度）
     */
    render: "auto",
    /** 3D 拉伸的高度字段和倍数。 */
    heightBy: null,
    heightScale: 1,
  };
}

/**
 * 从一组数值算出分级断点。
 *
 * @param {number[]} values 已排序
 * @param {number} classes
 * @param {"quantile"|"equal"} method
 */
export function computeBreaks(values, classes = 5, method = "quantile") {
  const nums = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return [];
  const min = nums[0];
  const max = nums[nums.length - 1];
  if (min === max) return [min];

  if (method === "equal") {
    const step = (max - min) / classes;
    return Array.from({ length: classes }, (_, i) => min + step * i);
  }
  // 分位数。用线性插值取位置，和 SQL 的 quantile_cont 对齐。
  return Array.from({ length: classes }, (_, i) => {
    const pos = (i / classes) * (nums.length - 1);
    const low = Math.floor(pos);
    const high = Math.min(low + 1, nums.length - 1);
    const frac = pos - low;
    return nums[low] + (nums[high] - nums[low]) * frac;
  });
}

/**
 * 把样式翻成 MapLibre 的 paint 表达式。
 *
 * 返回 `{ "circle-color": …, "fill-color": …, "line-color": … }` 这样的片段，
 * 由调用方合进各自的图层定义 —— 点和面的属性名不同，但取值逻辑一致。
 *
 * `["get", field]` 里的字段是从 MVT 带过来的属性，所以 tile SQL 必须把
 * 参与着色的列一起选进去（见 tiles.mjs 的 columns 参数）。
 */
export function colorExpression(style) {
  const mode = style?.mode ?? "single";
  if (mode === "single" || !style.field) return style?.color ?? "#2f7ed8";

  const field = style.field;

  if (mode === "categorized") {
    const categories = style.categories ?? [];
    if (categories.length === 0) return style.color ?? "#2f7ed8";
    // match 的语法：["match", input, v1, out1, v2, out2, …, fallback]
    const args = ["match", ["to-string", ["get", field]]];
    for (const item of categories) {
      args.push(item.value, item.color);
    }
    args.push(style.color ?? "#7c5c47");
    return args;
  }

  const ramp = RAMPS[style.ramp] ?? RAMPS.sequential;
  const breaks = style.breaks ?? [];
  if (breaks.length === 0) return style.color ?? "#2f7ed8";

  if (mode === "ramp") {
    // 连续：interpolate 在两档之间插值，过渡是平滑的。
    const args = ["interpolate", ["linear"], ["to-number", ["get", field]]];
    const last = Math.max(breaks.length - 1, 1);
    breaks.forEach((value, index) => {
      args.push(value, ramp[Math.round((index / last) * (ramp.length - 1))]);
    });
    return args;
  }

  // 分级：step 在断点处硬切，每一档一个颜色 —— 读起来是「离散的等级」而不是
  // 「连续的深浅」，这才是 classified 该有的样子。
  const args = ["step", ["to-number", ["get", field]], ramp[0]];
  const last = Math.max(breaks.length - 1, 1);
  breaks.slice(1).forEach((value, index) => {
    args.push(value, ramp[Math.round(((index + 1) / last) * (ramp.length - 1))]);
  });
  return args;
}

/**
 * 点半径 / 线宽按字段缩放。
 *
 * 用 sqrt 而不是线性：视觉面积和人眼感知的重量成正比，线性缩放会让大值看起来
 * 比实际夸张得多。
 */
export function sizeExpression(style, { min = 3, max = 18 } = {}) {
  const by = style?.sizeBy;
  if (!by?.field || !by.breaks?.length) return null;
  const lo = by.breaks[0];
  const hi = by.breaks[by.breaks.length - 1];
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  // MapLibre 没有 sqrt 的一元形式，用 pow(x, 0.5)。
  const t = [
    "/",
    ["-", ["to-number", ["get", by.field]], lo],
    hi - lo,
  ];
  const shaped = ["^", ["max", 0, t], 0.5];
  return ["+", min, ["*", max - min, shaped]];
}

/** 从表里取一列的数值样本，用于算断点。 */
export function toNumberArray(rows, field) {
  return rows
    .map((row) => {
      const raw = row[field];
      const value = typeof raw === "string" ? Number(raw) : raw;
      return Number.isFinite(value) ? value : NaN;
    })
    .filter((v) => Number.isFinite(v));
}

/** 分类字段：取出现过的值，按频次排序，给每个值一个颜色。 */
export function categorize(rows, field, limit = 12) {
  const counts = new Map();
  for (const row of rows) {
    const raw = row[field];
    if (raw === null || raw === undefined) continue;
    const key = String(raw);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  return sorted.map(([value, count], index) => ({
    value,
    count,
    color: RAMPS.categorical[index % RAMPS.categorical.length],
  }));
}