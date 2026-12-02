/**
 * MVT 瓦片生成 + LRU 缓存。
 *
 * 两个容易踩的坑都在这里，注释写在对应的地方：
 *
 * 1. `ST_TileEnvelope` 返回的是 **Web Mercator（3857）**，不是经纬度。数据是
 *    4326 又不转换，`ST_Intersects` 永远为假 —— 瓦片照样生成，但是空的。
 * 2. `ST_AsMVT` 收的是**行对象**，不能写成 `ST_AsMVT(列, …)`；`ST_AsMVTGeom`
 *    的第二参要 `BOX_2D`，所以用 `ST_Extent()` 包一下。
 *
 * 缓存键带上图层版本号：Agent 改了一条 SQL 就等于换了一个图层，旧瓦片必须失效。
 */

import { cullPlan, MAX_FEATURES_PER_TILE } from "./cull.mjs";

const EXTENT = 4096;
const BUFFER = 256;

/**
 * 生成一个瓦片的 SQL。
 *
 * @param {object} options
 * @param {string} options.table     源表（已插值过，调用方负责校验）
 * @param {string} options.geomColumn 几何列名
 * @param {number} options.z
 * @param {number} options.x
 * @param {number} options.y
 * @param {string} options.layerName MVT 里的图层名，MapLibre 用它做 source-layer
 * @param {string[]} [options.columns] 要带进瓦片的属性列，省略表示全部
 * @param {string} [options.where] 额外过滤条件（样式过滤、时间筛选）
 * @param {string} [options.geomType] 几何类型（POINT / LINESTRING / POLYGON…），
 *   决定剔除策略。省略时按「线/面」处理 —— 宁可多留也不要断成碎片。
 */
export function tileSql({
  table,
  geomColumn = "geom",
  z,
  x,
  y,
  layerName,
  columns,
  where,
  simplify,
  geomType,
  maxFeatures = MAX_FEATURES_PER_TILE,
}) {
  const cols = columns?.length ? `${columns.map(quoteIdent).join(", ")}, ` : "";
  const filter = where ? ` AND (${where})` : "";
  /*
   * 按 zoom 简化几何。
   *
   * 一个 z4 的瓦片里有几万个点、几千条折线时，把每条折线的每个节点都塞进 MVT
   * 会让瓦片涨到几百 KB —— 传输和解码都卡。低 zoom 下细节本来也看不见。
   *
   * 容差取「一个瓦片像素」的量级：MVT 的 extent 是 4096，一像素就是
   * 地图宽度 / 4096。用 ST_Simplify 而不是 PreserveTopology —— 后者慢一个数量级，
   * 而 MVT 的 buffer 会把接缝补上。
   */
  const tol = simplify ?? defaultTolerance(z);
  const geom = tol > 0
    ? `ST_Simplify(${quoteIdent(geomColumn)}, ${tol})`
    : quoteIdent(geomColumn);

  /*
   * 剔除。
   *
   * z9 的一张瓦片里有 7 万条路、941 KB —— 不剔除既画不动也传不动。
   * 但**点和线要用不同的策略**，细节在 `cull.mjs` 里：
   *
   * - 点：空间格网摊薄（少一个圆点不影响别人）
   * - 线/面：按道路等级分层，层内按长度降序（骨架优先，断成线段就全毁了）
   *
   * 几何类型从图层声明来 —— 一条 GEOMETRY 列里可能混着各种类型，但一个
   * 图层通常只有一种，用声明值够准，也省掉一次 `ST_GeometryType` 扫描。
   *
   * 道路等级字段的候选名。
   *
   * Overture 叫 `road_class`，OSM 叫 `highway`，Natural Earth 叫 `fclass`。
   * 有就用，没有就传 null（剔除退化成「大的优先」）。
   */
  const classField = columns?.find(
    (c) => c === "road_class" || c === "highway" || c === "fclass",
  );

  const plan = cullPlan({
    geom: quoteIdent(geomColumn),
    geomType,
    classColumn: classField ? quoteIdent(classField) : null,
    z,
    x,
    y,
    max: maxFeatures,
  });

  return `
WITH env AS (SELECT ST_Extent(ST_TileEnvelope(${z}, ${x}, ${y})) AS box),
culled AS (
  SELECT * FROM (
    SELECT *,
      ${plan.rank} AS _rank
    FROM ${quoteIdent(table)}, env
    WHERE ST_Intersects(${quoteIdent(geomColumn)}, ST_TileEnvelope(${z}, ${x}, ${y}))${filter}
  ) ranked
  WHERE ${plan.where}
)
SELECT ST_AsMVT(g, '${escapeLiteral(layerName)}') AS tile
FROM (
  SELECT ${cols}ST_AsMVTGeom(${geom}, env.box, ${EXTENT}, ${BUFFER}, true) AS geom
  FROM culled, env
  LIMIT ${plan.max}
) g`;
}

/**
 * 某个 zoom 下的简化容差（Web Mercator 单位）。
 *
 * 3857 的整幅世界是 40075016 米宽，一个瓦片 256 像素，MVT extent 4096，
 * 所以一个 MVT 单位 = 40075016 / 2^z / 256 / 16 米。取 2 个单位当容差 ——
 * 肉眼看不出，但能砍掉大量冗余节点。
 *
 * z >= 14 不简化：那时候每个要素本来就只占几十个像素，简化反而会有明显的棱角。
 */
export function defaultTolerance(z) {
  if (z >= 14) return 0;
  const metersPerUnit = 40075016.686 / 2 ** z / 256 / 16;
  return metersPerUnit * 2;
}

/**
 * 把瓦片 SQL 包一层 base64。
 *
 * -json 模式下 BLOB 不是真二进制，而是一串反斜杠 x 形式的转义字符串。实测拿到
 * 的是 [{"tile":"\\x1A\\x13x\\x02…"}]，用 latin1 去转只会得到字节的字面表示，
 * 瓦片就废了。base64() 在 SQL 侧转一次、Node 侧解码，全程无歧义。
 */
export function tileBinarySql(sql) {
  return `SELECT base64(tile) AS b64 FROM (${sql}) t`;
}

export function decodeTile(rows) {
  const b64 = rows?.[0]?.b64;
  if (!b64) return null;
  return Buffer.from(b64, "base64");
}

/**
 * 最近最少使用缓存。
 *
 * 容量按瓦片数计，不按字节 —— 瓦片大小差异很大（几十字节到几百 KB），按字节
 * 淘汰会让命中率变得不可预测，而这个缓存的目的就是让来回拖动不重复计算。
 */
export class TileCache {
  constructor(max = 512) {
    this.max = max;
    this.map = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  key(layerId, version, z, x, y) {
    return `${layerId}@${version}/${z}/${x}/${y}`;
  }

  get(key) {
    const hit = this.map.get(key);
    if (!hit) {
      this.misses += 1;
      return undefined;
    }
    // Map 保持插入顺序：删了再塞回去，就挪到了队尾。
    this.map.delete(key);
    this.map.set(key, hit);
    this.hits += 1;
    return hit;
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }

  /** 图层内容变了：把这个图层的所有缩放级别都丢掉。 */
  invalidateLayer(layerId) {
    const prefix = `${layerId}@`;
    for (const key of [...this.map.keys()]) {
      if (key.startsWith(prefix)) this.map.delete(key);
    }
  }

  clear() {
    this.map.clear();
  }

  stats() {
    return { size: this.map.size, max: this.max, hits: this.hits, misses: this.misses };
  }
}

/**
 * 一个图层在某个缩放下大概需要多少瓦片。
 *
 * 用来决定「要不要预生成」和「一次请求多少个」。MapLibre 实际会请求视口内
 * 的瓦片，这里算的是同一量级的估计，不是精确值。
 */
export function tilesForViewport(bbox, zoom) {
  const [west, south, east, north] = bbox;
  const n = 2 ** Math.floor(zoom);
  const xt = (lon) => Math.floor(((lon + 180) / 360) * n);
  const lat2y = (lat) => {
    const rad = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  };
  const x0 = xt(west);
  const x1 = xt(east);
  const y0 = lat2y(north);
  const y1 = lat2y(south);
  return (Math.abs(x1 - x0) + 1) * (Math.abs(y1 - y0) + 1);
}

/** 标识符加引号。表名来自用户输入，必须挡住注入。 */
export function quoteIdent(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`不合法的标识符: ${name}`);
  }
  return `"${name}"`;
}

function escapeLiteral(value) {
  return String(value).replace(/'/g, "''");
}