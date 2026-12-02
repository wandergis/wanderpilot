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

/**
 * 色带库。
 *
 * `kind` 决定这个色带能用在哪些模式：
 *
 *   sequential   顺序 —— 数值有大小之分（人口、产值）。浅 → 深。
 *   diverging    发散 —— 数值有中心（变化率、差值）。两端深、中间浅。
 *   categorical  分类 —— 没有大小之分（类型、等级）。等亮度、互不冲突。
 *
 * 只给「顺序」和「发散」两个色带是不够的：全是蓝色系的话，同一张图上两个
 * 分级图层根本分不开。也不能让用户随便选 —— 拿发散色带去配分级数值，中间
 * 那档会变成最浅的灰白，看起来像「没有数据」。
 *
 * 所以 `rampKind()` 会按模式过滤可选项：分级/渐变只给顺序和发散，分类只给
 * 分类色板。
 *
 * 全部来自 ColorBrewer，但**抬高起点**：ColorBrewer 的浅端（`#f7fcf0`、
 * `#ffffcc`）画在浅色底图上和背景几乎同色，最低那档会变成一个个空洞。
 * 实测过（人口最少的几个城市完全消失），所以每个顺序色带的第一档都加深了。
 */
export const RAMPS = {
  // ---- 顺序 ----
  blue: ["#c6dbef", "#9ecae1", "#6baed6", "#4292c6", "#2171b5", "#08519c", "#08306b"],
  green: ["#c7e9c0", "#a1d99b", "#74c476", "#41ab5d", "#238b45", "#006d2c", "#00441b"],
  orange: ["#fdd0a2", "#fdae6b", "#fd8d3c", "#f16913", "#d94801", "#a63603", "#7f2704"],
  purple: ["#dadaeb", "#bcbddc", "#9e9ac8", "#807dba", "#6a51a3", "#54278f", "#3f007d"],
  teal: ["#c7eae5", "#a6dbd6", "#7fcdbb", "#41b6c4", "#1d91c0", "#225ea8", "#0c2c84"],
  gray: ["#d9d9d9", "#bdbdbd", "#969696", "#737373", "#525252", "#252525"],

  // ---- 发散 ----
  redBlue: ["#8c510a", "#bf812d", "#dfc27d", "#f6e8c3", "#f5f5f5", "#c7eae5", "#80cdc1", "#35978f", "#01665e"],
  purpleGreen: ["#762a83", "#9970ab", "#c2a5cf", "#e7d4e8", "#f7f7f7", "#d9f0d3", "#a6dba0", "#5aae61", "#1b7837"],
  orangePurple: ["#b35806", "#e08214", "#fdb863", "#fee0b6", "#f7f7f7", "#d8daeb", "#b2abd2", "#8073ac", "#542788"],

  // ---- 分类 ----
  vivid: ["#2f7ed8", "#e8763a", "#3fae6a", "#c0468c", "#8a6bd1", "#d9a72b", "#2aa3b8", "#c9524b", "#5f7a3c", "#7c5c47"],
  pastel: ["#8dd3c7", "#ffffb3", "#bebada", "#fb8072", "#80b1d3", "#fdb462", "#b3de69", "#fccde5", "#d9d9d9", "#bc80bd"],
  dark: ["#1f78b4", "#33a02c", "#e31a1c", "#ff7f00", "#6a3d9a", "#b15928", "#a6cee3", "#b2df8a", "#fb9a99", "#fdbf6f"],
  earth: ["#8c6d31", "#5f7a3c", "#a05a2c", "#43657a", "#7c5c47", "#2aa3b8", "#c9a227", "#6b4e71"],
};

/**
 * 旧名字的别名。
 *
 * `sequential` / `diverging` / `categorical` 是之前存进 `localStorage` 和
 * 图层数据里的值。老图层读出来要还能显示，不能变成「未知色带」→ 退回默认。
 */
export const LEGACY_RAMP_ALIAS = {
  sequential: "blue",
  diverging: "redBlue",
  categorical: "vivid",
};

/** 解析色带名 → 颜色数组。认不出就用蓝。 */
export function rampColors(name) {
  const key = RAMPS[name] ? name : LEGACY_RAMP_ALIAS[name] ?? "blue";
  return RAMPS[key] ?? RAMPS.blue;
}

/** 每个色带的类别，给界面过滤用。 */
export const RAMP_KIND = Object.fromEntries(
  Object.keys(RAMPS).map((key) => [
    key,
    key === "vivid" || key === "pastel" || key === "dark" || key === "earth"
      ? "categorical"
      : key === "redBlue" || key === "purpleGreen" || key === "orangePurple"
        ? "diverging"
        : "sequential",
  ]),
);

/**
 * 某个样式模式下能选哪些色带。
 *
 * 分类模式只给分类色板 —— 拿顺序色带做分类，类别之间会有明暗差，人会以为
 * 「深的那类数值大」。反过来，分级数值配分类色板，邻档颜色毫无关系，看不出
 * 高低。
 */
export function rampsFor(mode) {
  const want = mode === "categorized" ? "categorical" : "numeric";
  return Object.keys(RAMPS).filter((key) => {
    const kind = RAMP_KIND[key];
    return want === "categorical" ? kind === "categorical" : kind !== "categorical";
  });
}

export const SYMBOLOGY_MODES = ["single", "graduated", "ramp", "categorized"];

/** 默认样式。图层建出来时用它，所以「加了一层」和「它长什么样」是同一件事。 */
export function defaultStyle(color) {
  return {
    mode: "single",
    color,
    // 新值。老图层里存的 "sequential" 由 rampColors() 的别名表兜住。
    ramp: "blue",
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

  const ramp = rampColors(style.ramp);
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
export function categorize(rows, field, limit = 12, rampName = "vivid") {
  const counts = new Map();
  for (const row of rows) {
    const raw = row[field];
    if (raw === null || raw === undefined) continue;
    const key = String(raw);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
  /*
   * 用**当前选的**分类色带，不是写死的那一个。
   *
   * 用户选了「柔和」就该看到柔和的颜色 —— 以前这里固定 `RAMPS.categorical`，
   * 色带选择器对分类模式完全无效。
   */
  const palette = rampColors(rampName);
  return sorted.map(([value, count], index) => ({
    value,
    count,
    color: palette[index % palette.length],
  }));
}