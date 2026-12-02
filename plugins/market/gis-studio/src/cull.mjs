/**
 * 瓦片要素剔除。
 *
 * ## 问题
 *
 * z9 的一张瓦片里有 7 万条路。不剔除是 941 KB —— 画不动、传不动。
 * 但剔除方式直接决定「看着是否舒服」，而且**点和线不能用同一套**。
 *
 * ## 点要素：空间格网 + 确定性散列
 *
 * 一个 POI 是「一个位置」，剔掉它就少一个圆点，不会影响别人。所以可以
 * 按空间摊薄：先按 8×8 格网分桶，每桶单独限流。这样稠密区和稀疏区各自
 * 按比例保留，不会出现「一半瓦片全空」。
 *
 * 分数用 `hash(质心, bbox)`：
 *
 * - **确定性** —— 只由要素自身决定，跟 zoom、跟请求顺序无关。滚动时不跳。
 * - **跨级连续** —— 分数固定，z12 留下的在 z13 里仍是靠前那批。放大时
 *   旧要素不会突然消失。
 *
 * 实测选型（z9 一张瓦片 7 万条）：
 *
 *     md5(geometry::VARCHAR)     250 ms   ← 几何转字符串太贵
 *     hash(bbox)                 184 ms
 *     hash(centroid)              89 ms   ← 跟纯 count 一样，等于免费
 *     hash(centroid, bbox)       106 ms   ← 选它（质心本来就要算）
 *
 * 只用质心会碰撞（中心同一点、形状不同 → 同分 → 永远绑在一起），
 * 加 bbox 只多 17 ms。
 *
 * ## 线 / 面要素：按长度 / 面积排序，**不做空间格网**
 *
 * 这是关键区别，也是我第一版翻车的地方。
 *
 * 线按质心分格剔除会**整条整条地消失** —— 一条横跨三格的路只属于一格，
 * 那格名额用完，整条路就没了。结果是一条条断开的线段，路网看着像碎玻璃。
 * 实测那种做法保留 17% 里程，但视觉上完全不连续。
 *
 * 改成「长路优先」之后：剔掉 83% 的**要素数**，但保留了 **57% 的总里程**
 * —— 骨架完整，只是支路变稀。这是路网该有的样子：缩小时看的是主干，
 * 不是每一条巷子。
 *
 * 用 `ST_Perimeter` 给面、`ST_Length` 给线。排序仍然确定性，所以跨级
 * 行为一样稳定。
 */

/**
 * 一张瓦片最多带多少要素进 MVT。
 *
 * 实测（北京路网，z9 一张瓦片）：
 *
 *   12000 条 → 145 KB   ← 第一版，用户说「简化的太厉害了」
 *   20000 条 → 约 230 KB
 *   无限   → 941 KB     ← 画不动
 *
 * 12000 对点够用（一个瓦片 1.2 万个圆点已经很密），但对**路网**太狠 ——
 * 路是骨架，少了就断。提到 20000，配上「长路优先」的排序，视觉上才连续。
 */
export const MAX_FEATURES_PER_TILE = 20_000;

/**
 * 格网边长（单位：瓦片，0..1）。只用于点。
 *
 * 0.125 = 8×8 = 64 格。太少起不到均匀作用，太多会把稀疏区切得更稀。
 */
const GRID = 8;

/**
 * 几何类型 → 剔除策略。
 *
 * `point` / `multipoint` 走格网摊薄；`line` / `polygon` 走「大的优先」。
 * 判定用几何的实际类型而不是图层声明 —— 一条 `GEOMETRY` 列里可能混着
 * 各种类型。
 */
export function cullStrategyFor(geomType) {
  const t = String(geomType ?? "").toUpperCase();
  if (t.includes("POINT")) return "spread";
  return "priority";
}

/**
 * @param {object} options
 * @param {string} options.geom       几何列（已 quote）
 * @param {string} [options.geomType] `ST_GeometryType` 的结果
 * @param {number} options.z
 * @param {number} options.x
 * @param {number} options.y
 * @param {number} [options.max]
 * @returns {{ strategy: "spread"|"priority", cte: string, where: string, limit: number }}
 */
export function cullPlan({ geom, geomType, z, x, y, classColumn, max = MAX_FEATURES_PER_TILE }) {
  const strategy = cullStrategyFor(geomType);

  if (strategy === "priority") {
    /*
     * 线 / 面：**按道路等级分层，层内按长度降序**。
     *
     * 一开始只按长度排，结果不成样 —— 一条长的高速和一条绕来绕去的
     * `residential` 长度可能差不多，于是巷子挤掉了主干。实际分布是：
     *
     *     residential 43203 · tertiary 28946 · service 20093
     *     secondary 14518 · primary 11158 · trunk 4035 · motorway 2632
     *
     * 主干预算下来只占 7%，把它们全留下也不到两千条 —— 所以「等级优先」
     * 几乎不花代价，却保住了整个骨架。剩下的名额给次级路，层内再按长度
     * 排（长的先留，视觉上更连续）。
     *
     * 面没有 `road_class`，第一档会是 null → 全部落在同一层，退化成纯按
     * 尺寸排，行为跟之前一样。
     *
     * 等级表按 OSM / Overture 的常见值排，认不出的一律归到最末层（先被剔）。
     */
    const size = `CASE WHEN ST_GeometryType(${geom})::VARCHAR LIKE '%POLYGON%'
      THEN ST_Perimeter(${geom}) ELSE ST_Length(${geom}) END`;
    /*
     * 道路等级字段。图层没这个列（比如建筑、街区）时给 NULL —— 所有要素
     * 落到同一档，退化成纯按尺寸排。
     */
    const lc = classColumn ? `${classColumn}::VARCHAR` : "NULL";
    const tier = `CASE
      WHEN ${lc} IN ('motorway', 'motorway_link', 'trunk', 'trunk_link') THEN 0
      WHEN ${lc} IN ('primary', 'primary_link') THEN 1
      WHEN ${lc} IN ('secondary', 'secondary_link') THEN 2
      WHEN ${lc} IN ('tertiary', 'tertiary_link') THEN 3
      WHEN ${lc} IN ('residential', 'unclassified', 'living_street') THEN 4
      ELSE 5 END`;
    return {
      strategy,
      cte: "",
      where: `_rank <= ${max}`,
      /*
       * 分组键用一个「排名」而不是等级值本身 —— 见 tileSql 里怎么把
       * `road_class` 传进来。取不到字段时 `lc` 是 null，全部落到最后一档。
       */
      rank: `row_number() OVER (ORDER BY (${tier}), ${size} DESC)`,
      max,
    };
  }

  /*
   * 点：8×8 格网分桶。
   *
   * 格网坐标把质心投影到瓦片内的 0..1，再乘 8 取整。用 `ST_Centroid`
   * 而不是几何本身：一个多点要素如果按整体 bbox 分格，配额就失去意义。
   */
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
    strategy,
    cte: "",
    where: `_rank <= ${perCell}`,
    rank: `row_number() OVER (PARTITION BY ${cellX}, ${cellY} ORDER BY ${score})`,
    max,
  };
}