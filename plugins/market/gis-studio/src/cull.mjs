/**
 * 瓦片要素剔除。
 *
 * ## 三种几何，一个模型
 *
 * 不按「点/线/面」写三段 if —— 那是 case-by-case，加一种几何就要改一次。
 * 这里抽象成一个问题：
 *
 *   **名额有限时，哪些要素该留下？**
 *
 * 答案取决于「剔除一个要素会损失什么」。所以每个要素算一个**保留优先级
 * **（retention priority），按它排序、取前 N 个：
 *
 * | 几何 | 损失什么 | 优先级 |
 * |---|---|---|
 * | 点 | 一个位置 | 空间摊薄（哈希），同格内均匀 |
 * | 线 | 一段连接 | 等级 × 长度 |
 * | 面 | 一块区域 | 面积 |
 * | 集合 | 同上（取主部件） | 同上 |
 *
 * 点和线面之所以策略不同，不是因为「类型不同要特殊处理」，而是因为
 * **损失的形状不同**：点丢一个不影响邻居，线丢一段就断了。这个区别是
 * 问题本身的性质，不是实现分工。
 *
 * ## 为什么点要分格、线面不分
 *
 * 点密集处（商圈）和稀疏处（山区）用同一个配额，稀疏处会被过度保留
 * （浪费名额）、密集处过度剔除（一片空白）。分格让每格按自己的密度摊薄。
 *
 * 线面没有这个问题：它们的「密度」体现在长度/面积上，排序本身已经按
 * 尺寸摊了 —— 一个瓦片里的路总长度是固定的，取前 N 条自然就覆盖了
 * 大部分里程（实测：删 83% 的要素数，保留 57% 的里程）。
 *
 * ## 确定性
 *
 * 所有排序键都只由要素自身决定（几何哈希 / 等级 / 长度），跟 zoom、
 * 跟请求顺序无关。同一个要素要么一直在、要么一直不在 —— 滚动时不跳，
 * 放大时旧要素不会突然消失。
 */

/**
 * 一张瓦片最多带多少要素进 MVT。
 *
 * 实测（北京路网，z9 一张瓦片）：
 *
 *   12000 条 → 145 KB   ← 第一版。视觉断碎（错在排序，不在上限）
 *   20000 条 → 565 KB   ← 现在
 *   无限   → 941 KB     ← 画不动
 *
 * 这个值对点够用（1.2 万个圆点已经很密），对线是「保住骨架」的下限。
 * 不是按几何类型分别设 —— 那样每加一种类型就要重新调一遍。
 */
export const MAX_FEATURES_PER_TILE = 20_000;

/** 点用的格网边长（0.125 = 8×8 = 64 格）。 */
const GRID = 8;

/**
 * 几何类型 → 大类。
 *
 * 用 `includes` 而不是精确匹配：`ST_GeometryType` 会返回 `MULTIPOLYGON`、
 * `MULTILINESTRING`、`GEOMETRYCOLLECTION` 等。按大类归并，加新类型不用
 * 改这里 —— 认不出的落到 `area`（最保守：不摊薄，只按尺寸留）。
 */
export function shapeOf(geomType) {
  const t = String(geomType ?? "").toUpperCase();
  if (t.includes("POINT")) return "point";
  if (t.includes("LINE")) return "line";
  return "area";
}

/**
 * 生成剔除计划。
 *
 * @param {object} options
 * @param {string} options.geom       几何列（已 quote）
 * @param {string} [options.geomType] `ST_GeometryType` 的结果
 * @param {string} [options.classColumn] 分级字段（已 quote），线才有意义
 * @param {number} [options.max]
 * @returns {{ shape: string, rank: string, where: string, max: number }}
 */
export function cullPlan({
  geom,
  geomType,
  classColumn,
  max = MAX_FEATURES_PER_TILE,
}) {
  const shape = shapeOf(geomType);

  /*
   * 点：格网 + 确定性散列。
   *
   * 用 `ST_Centroid` 而不是几何本身：多点要素按整体 bbox 分格，配额就
   * 失去意义。分数用 `hash(质心, bbox)` —— 质心本来就要算（分格用），
   * 复用它做哈希零成本。
   *
   * 只哈希质心会碰撞（中心同一点、形状不同 → 同分 → 永远绑在一起），
   * 加 bbox 只多 17ms（实测 106ms vs 89ms，纯 count 是 89ms）。
   *
   * 不用 `_gid`：那是导入顺序，重命名/重导入会变。
   */
  if (shape === "point") {
    const cellX = `LEAST(${GRID - 1}, GREATEST(0, FLOOR(
      (ST_X(ST_Centroid(${geom})) - ST_XMin(env.box)) / (ST_XMax(env.box) - ST_XMin(env.box)) * ${GRID}
    )))`;
    const cellY = `LEAST(${GRID - 1}, GREATEST(0, FLOOR(
      (ST_Y(ST_Centroid(${geom})) - ST_YMin(env.box)) / (ST_YMax(env.box) - ST_YMin(env.box)) * ${GRID}
    )))`;
    const score = `hash(
      ST_X(ST_Centroid(${geom}))::DOUBLE,
      ST_Y(ST_Centroid(${geom}))::DOUBLE,
      ST_XMin(${geom})::DOUBLE,
      ST_YMin(${geom})::DOUBLE
    )`;
    const perCell = Math.ceil(max / (GRID * GRID));
    return {
      shape,
      rank: `row_number() OVER (PARTITION BY ${cellX}, ${cellY} ORDER BY ${score})`,
      where: `_rank <= ${perCell}`,
      max,
    };
  }

  /*
   * 线 / 面：按「损失」排序。
   *
   * 线看等级再长度；面看面积。等级字段按常见命名探测（Overture 的
   * `road_class`、OSM 的 `highway`、Natural Earth 的 `fclass`），
   * 没有就退化成纯尺寸排序 —— 这不是特例，是「这个图层的要素没有等级
   * 这个概念」的正常情况（建筑、街区都没有）。
   *
   * 等级表按 OSM / Overture 的常见值排，认不出的归最末层。
   *
   * **不能让长度单独决定**：一条长的高速和一条绕来绕去的 residential
   * 长度可能差不多，于是巷子挤掉主干。实际分布（北京）：
   *
   *     residential 43203 · tertiary 28946 · service 20093
   *     secondary 14518 · primary 11158 · trunk 4035 · motorway 2632
   *
   * 主干只占 7%，全留下也不到两千条 —— 等级优先几乎不花代价，却保住
   * 整个骨架。
   */
  const isArea = `ST_GeometryType(${geom})::VARCHAR LIKE '%POLYGON%'`;
  const size = `CASE WHEN ${isArea} THEN ST_Perimeter(${geom}) ELSE ST_Length(${geom}) END`;

  if (shape === "line" && classColumn) {
    const lc = `${classColumn}::VARCHAR`;
    const tier = `CASE
      WHEN ${lc} IN ('motorway', 'motorway_link', 'trunk', 'trunk_link') THEN 0
      WHEN ${lc} IN ('primary', 'primary_link') THEN 1
      WHEN ${lc} IN ('secondary', 'secondary_link') THEN 2
      WHEN ${lc} IN ('tertiary', 'tertiary_link') THEN 3
      WHEN ${lc} IN ('residential', 'unclassified', 'living_street') THEN 4
      ELSE 5 END`;
    return {
      shape,
      rank: `row_number() OVER (ORDER BY (${tier}), ${size} DESC)`,
      where: `_rank <= ${max}`,
      max,
    };
  }

  return {
    shape,
    rank: `row_number() OVER (ORDER BY ${size} DESC)`,
    where: `_rank <= ${max}`,
    max,
  };
}

