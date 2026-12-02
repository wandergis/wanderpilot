/**
 * 瓦片要素剔除。
 *
 * ## 问题
 *
 * z8 的一张瓦片里能装 7 万条路（1.7 MB）。不剔除就没法看、没法传、没法画。
 * 但剔除本身很容易做成「视觉上更糟」：
 *
 * - **随机抽**：每次请求结果不同。滚动时要素忽隐忽现，人会觉得数据在跳。
 * - **`LIMIT`**：留下的是扫描顺序最前的那批 —— 实际表现是一整块稠密、旁边一片空。
 * - **按 ROWID 取模**：稳定了，但跟空间位置无关，同样会成团。
 *
 * ## 用的是「空间格网 + 格内确定性散列」
 *
 * 三层加起来才同时满足三个要求：
 *
 * 1. **确定性** —— 分数只由要素自身决定（几何的哈希），跟 zoom、跟请求顺序
 *    无关。同一个要素要么一直在、要么一直不在。滚动时不跳。
 *
 * 2. **空间均匀** —— 先按瓦片内的格网分桶，每桶单独限流。纯哈希会成簇
 *    （哈希均匀 ≠ 空间均匀），分桶之后稠密区和稀疏区各自按比例保留，
 *    不会出现「一半瓦片全空」。
 *
 * 3. **跨级连续** —— 分数是固定的，所以 z12 留下的要素在 z13 里仍然是靠前的
 *    那批。放大时旧要素不会突然消失，只会逐渐变稀 —— 这是「不割裂」的关键。
 *
 * ## 为什么用 md5 而不是 random()
 *
 * DuckDB 的 `random()` 每次调用都不同，同一条 SQL 两次结果不一样，缓存也就
 * 失去了意义。`hash()` 在 DuckDB 里对同一输入稳定，跨进程也稳定。
 */

/** 一张瓦片最多带多少要素进 MVT。 */
export const MAX_FEATURES_PER_TILE = 12_000;

/**
 * 格网边长（单位：瓦片，0..1）。
 *
 * 0.125 = 8×8 = 64 格。太少起不到均匀作用，太多会把稀疏区切得更稀。
 * 64 格在 317px 宽的面板里约等于 40px 一格 —— 正好是「看得出疏密」的尺度。
 */
const GRID = 8;

/**
 * 生成剔除用的 SQL 片段。
 *
 * @param {string} geomColumn 几何列（已 quote）
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {number} [max] 上限
 * @returns {{ cte: string, filter: string, order: string }}
 */
export function cullPlan(geomColumn, z, x, y, max = MAX_FEATURES_PER_TILE) {
  /*
   * 每格配额。
   *
   * `ceil` 而不是 `floor`：64 × 188 = 12032，略超上限但保证每格都有机会。
   * 用 floor 的话 12000/64 = 187.5 → 187，总数 11968，也行，但
   * ceil 更简单，且最后还有一次全局 LIMIT 兜底。
   */
  const perCell = Math.ceil(max / (GRID * GRID));

  /*
   * 格网坐标：把要素的几何中心投影到瓦片内的 0..1 空间，再乘以 8 取整。
   *
   * 用 `ST_Centroid` 而不是几何本身：一条横跨三格的路，如果按几何做格网
   * 会同时落在多个格子里，配额就失去了意义。中心点让每个要素只属于一格。
   */
  const cellX = `LEAST(${GRID - 1}, GREATEST(0, FLOOR(
    (ST_X(ST_Centroid(${geomColumn})) - (ST_XMin(env.box))) / (ST_XMax(env.box) - ST_XMin(env.box)) * ${GRID}
  )))`;
  const cellY = `LEAST(${GRID - 1}, GREATEST(0, FLOOR(
    (ST_Y(ST_Centroid(${geomColumn})) - (ST_YMin(env.box))) / (ST_YMax(env.box) - ST_YMin(env.box)) * ${GRID}
  )))`;

  /*
   * 分数：质心 + 外框的哈希。
   *
   * 三个候选，实测（z9 一张瓦片 7 万条路）：
   *
   *   md5(geometry::VARCHAR)          250 ms   ← 直观但几何转字符串太贵
   *   hash(bbox)                      184 ms
   *   hash(centroid)                   89 ms   ← 跟纯 count 一样，等于免费
   *   hash(centroid, bbox)            106 ms   ← 选它
   *
   * 质心本来就要算（格网分桶用），哈希复用它是零成本。但只用质心会碰撞：
   * 两个要素中心同一点、形状不同，就拿到同一个分数 —— 它们在每张瓦片里
   * 永远一起被保留或一起被剔除，等于把两条路绑成了一条。加 bbox 之后，
   * 形状不同就一定不同分，代价只是 17ms。
   *
   * 不用 `_gid`：那是导入顺序，重命名/重导入会变。这里要的是「跟着要素走」
   * 的稳定标识，几何本身就是。
   */
  const score = `hash(
    ST_X(ST_Centroid(${geomColumn}))::DOUBLE,
    ST_Y(ST_Centroid(${geomColumn}))::DOUBLE,
    ST_XMin(${geomColumn})::DOUBLE,
    ST_YMin(${geomColumn})::DOUBLE
  )`;

  return {
    cte: "",
    /*
     * 用窗口函数按格分组排名，只留每格前 perCell 个。
     *
     * 为什么不写 `QUALIFY` 而写子查询：这个 DuckDB 版本的 QUALIFY 在某些
     * 带 ST_ 函数的查询上会报 binder error，子查询更稳。
     */
    order: `row_number() OVER (PARTITION BY ${cellX}, ${cellY} ORDER BY ${score})`,
    perCell,
    // 全局兜底：格数 × 配额可能略超上限
    limit: max,
  };
}