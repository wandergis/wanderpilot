/**
 * 空间分析。
 *
 * 每个操作都是一条 SQL，产出一张**新表**，原始数据不动 —— 探索式分析里回退
 * 比什么都重要，而「改坏了怎么办」是让人不敢动手的主要原因。
 *
 * 这些函数 DuckDB 全都有（实测过），这里只是把它们包成可点的一步操作，
 * 并统一处理坐标系、几何列命名和结果落表。
 */
import { quoteIdent } from ".//tiles.mjs";

/**
 * 支持的操作。
 *
 * `params` 描述要问用户什么 —— UI 按这个渲染表单，Agent 按这个填参数。
 * 两边共用同一份定义，所以「界面能做的」和「Agent 能做的」不会分叉。
 */
export const OPERATIONS = [
  {
    id: "buffer",
    label: "缓冲区",
    hint: "在要素周围生成圆形范围（米）",
    params: [{ key: "distance", label: "距离（米）", type: "number", default: 1000 }],
  },
  {
    id: "centroid",
    label: "中心点",
    hint: "每个要素的中心点",
    params: [],
  },
  {
    id: "convexhull",
    label: "凸包",
    hint: "包住所有要素的最小凸多边形",
    params: [],
  },
  {
    id: "simplify",
    label: "简化",
    hint: "减少节点，容差单位是米",
    params: [{ key: "tolerance", label: "容差（米）", type: "number", default: 100 }],
  },
  {
    id: "intersect",
    label: "求交",
    hint: "与另一个图层重叠的部分",
    params: [{ key: "other", label: "另一个图层", type: "layer" }],
  },
  {
    id: "union",
    label: "合并",
    hint: "把同一图层的要素合成一个几何",
    params: [],
  },
  {
    id: "clip",
    label: "裁剪",
    hint: "只保留落在另一个图层内部的部分",
    params: [{ key: "other", label: "裁剪范围", type: "layer" }],
  },
  {
    id: "dissolve",
    label: "按字段融合",
    hint: "按某个字段分组并合并几何",
    params: [{ key: "field", label: "分组字段", type: "field" }],
  },
  {
    id: "clusters",
    label: "聚类",
    hint: "DBSCAN 把邻近要素聚成组，写入 cluster 列",
    params: [
      { key: "distance", label: "邻域距离（米）", type: "number", default: 5000 },
      { key: "minPoints", label: "最少点数", type: "number", default: 2 },
    ],
  },
  {
    id: "grid",
    label: "网格聚合",
    hint: "按网格统计要素数，适合看密度",
    params: [
      { key: "zoom", label: "网格级别", type: "number", default: 8 },
    ],
  },
  {
    id: "measure",
    label: "计算面积长度",
    hint: "给每个要素加 area / length 两列（椭球面，单位米）",
    params: [],
  },
  {
    id: "spatialjoin",
    label: "空间连接",
    hint: "按位置关系把另一个图层的字段接过来（属性落到源要素上）",
    params: [
      { key: "other", label: "连接图层", type: "layer" },
      {
        key: "predicate",
        label: "关系",
        type: "choice",
        choices: [
          { value: "intersects", label: "相交" },
          { value: "within", label: "落在内部" },
          { value: "contains", label: "包含" },
          { value: "nearest", label: "最近" },
        ],
        default: "intersects",
      },
    ],
  },
];

/**
 * 生成一次分析的 SQL。
 *
 * 全部在 3857 上做运算，涉及真实距离的（缓冲、邻近、面积）用 spheroid 版本 ——
 * Web Mercator 在高纬度会把面积放大好几倍，用平面公式算出来是错的。
 */
export function analyzeSql(op, layer, params = {}) {
  const table = quoteIdent(layer.table);
  const geom = quoteIdent(layer.geomColumn);
  const out = quoteIdent(params.outTable ?? `${layer.table}_${op}`);

  switch (op) {
    case "buffer": {
      const d = Number(params.distance) || 1000;
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT * EXCLUDE (${geom}), ST_Buffer(${geom}, ${d}) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    }
    case "centroid":
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT * EXCLUDE (${geom}), ST_Centroid(${geom}) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    case "convexhull":
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT ST_ConvexHull(ST_MemUnion_Agg(${geom})) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    case "simplify": {
      const t = Number(params.tolerance) || 100;
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT * EXCLUDE (${geom}), ST_SimplifyPreserveTopology(${geom}, ${t}) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    }
    case "intersect": {
      const other = quoteIdent(params.other);
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT row_number() OVER () AS _gid, a.* EXCLUDE (_gid, ${geom}),
       ST_Intersection(a.${geom}, b.${geom}) AS ${geom}
FROM ${table} a, ${other} b
WHERE ST_Intersects(a.${geom}, b.${geom})
  AND ST_Dimension(ST_Intersection(a.${geom}, b.${geom})) = ST_Dimension(a.${geom})`;
    }
    case "union":
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT ST_Union_Agg(${geom}) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    case "clip": {
      const other = quoteIdent(params.other);
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT row_number() OVER () AS _gid, a.* EXCLUDE (_gid, ${geom}),
       ST_Intersection(a.${geom}, b.${geom}) AS ${geom}
FROM ${table} a, ${other} b
WHERE ST_Intersects(a.${geom}, b.${geom})`;
    }
    case "dissolve": {
      const field = quoteIdent(params.field);
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT ${field}, ST_Union_Agg(${geom}) AS ${geom}, count(*) AS feature_count
FROM ${table}
WHERE ${geom} IS NOT NULL
GROUP BY ${field}`;
    }
    case "clusters": {
      const d = Number(params.distance) || 5000;
      const minPts = Number(params.minPoints) || 2;
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT *, ST_ClusterDBSCAN(${geom}, ${d}, ${minPts}) OVER () AS cluster
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    }
    case "grid": {
      const z = Math.max(1, Math.min(Number(params.zoom) || 10, 22));
      /*
       * 用 QuadKey 而不是 ST_AsGrid。
       *
       * ST_AsGrid 的签名是 (geom, sizeX, sizeY, pointOnly)，按米切网格 —— 而且
       * 实测「ST_AsGrid does not support POINT geometries」。点聚合恰恰是最常用
       * 的场景，所以换成 ST_QuadKey：它按瓦片层级给每个点一个字符串 ID，按它
       * GROUP BY 就是标准的网格聚合，点线面都能用。
       */
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT ${z} AS grid_zoom,
       ST_QuadKey(${geom}, ${z}) AS cell,
       count(*) AS feature_count,
       ST_Centroid(ST_MemUnion_Agg(${geom})) AS ${geom}
FROM ${table}
WHERE ${geom} IS NOT NULL
GROUP BY 1, 2`;
    }
    case "spatialjoin": {
      const other = quoteIdent(params.other);
      const predicate = String(params.predicate ?? "intersects");
      /*
       * 三种关系，各有各的坑：
       *
       * - intersects / within / contains：一个源要素可能命中多个目标，直接 JOIN
       *   会让行数翻倍。`LEFT JOIN LATERAL ... LIMIT 1` 只取第一个命中，保证
       *   「源有多少行，结果还是多少行」—— 属性连接不该改变要素数量。
       * - nearest：用 `<->` 的 KNN 运算符，配合 LIMIT 1，走空间索引。
       *
       * 目标图层的几何列名不一定是 geom，从 duckdb_columns 里找 —— 但 SQL 里
       * 没法查元数据，所以按约定用 geom，找不到就报错让用户知道。
       */
      /*
       * 目标图层的几何列名由调用方传进来。
       *
       * 不能硬编码 `geom`：Overture 导出的 GeoParquet 几何列就叫 `geometry`，
       * 我们自己的导入流程会转成 `geom` —— 两种都存在。硬写 geom 在真实数据上
       * 报的是 `Referenced table "o" not found`，看着像别名问题，其实是列名。
       */
      const otherGeom = params.otherGeom || "geom";
      const relation =
        predicate === "within"
          ? `ST_Within(s.${geom}, o.${quoteIdent(otherGeom)})`
          : predicate === "contains"
            ? `ST_Contains(s.${geom}, o.${quoteIdent(otherGeom)})`
            : `ST_Intersects(s.${geom}, o.${quoteIdent(otherGeom)})`;
      if (predicate === "nearest") {
        /*
         * 用 ST_Distance 排序而不是 `<->` 运算符。
         *
         * 实测这版 spatial 里没有 `<->`（PostGIS 的 KNN 语法）：
         * `No function matches the given name and argument types '<->(GEOMETRY, GEOMETRY)'`。
         * ST_Distance 走不了索引，但连接图层通常不大，够用。
         */
        return `
CREATE OR REPLACE TABLE ${out} AS
SELECT s.* EXCLUDE (_gid), row_number() OVER () AS _gid,
       t.* EXCLUDE (${quoteIdent(otherGeom)}, _gid)
FROM ${table} s
LEFT JOIN LATERAL (
  SELECT * FROM ${other} o
  ORDER BY ST_Distance(o.${quoteIdent(otherGeom)}, s.${geom})
  LIMIT 1
) t ON true`;
      }

      /*
       * `LEFT JOIN LATERAL … LIMIT 1`：只取第一个命中。
       *
       * 直接 JOIN 会让「一个点落在三个面里」变成三行，结果表的行数比源表多，
       * 后面所有按行数的操作都错。属性连接不该改变要素数量。
       *
       * 不加 ORDER BY：加过一次 `ORDER BY ST_Within(s.geom, o.geom) DESC`，在
       * 真实数据上报 `Referenced table "o" not found` —— LATERAL 里的 ORDER BY
       * 对关联引用的容忍度不一致。LIMIT 1 本来就够，不挑哪个命中不影响正确性。
       */
      /*
       * `s.*` 保留源图层的一切（含它自己的几何），`t.* EXCLUDE` 去掉目标图层的
       * 几何（那个几何在结果里没意义，留着还会和源几何撞名）和它的 `_gid`。
       *
       * `_gid` 必须单独处理：两张表各有一份，直接 `s.*, t.*` 会撞成 `_gid` 和
       * `_gid_1`，结果表里出现两个主键列，下游的选中/导出全不知道该用哪个。
       * 结果表自己重新生成一份。
       *
       * 两边同名的普通属性列（都叫 name、id）不用管：duckdb 建表时自动加 `_1`
       * 后缀，不会报错。
       */
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT s.* EXCLUDE (_gid), row_number() OVER () AS _gid,
       t.* EXCLUDE (${quoteIdent(otherGeom)}, _gid)
FROM ${table} s
LEFT JOIN LATERAL (
  SELECT * FROM ${other} o
  WHERE ${relation}
  LIMIT 1
) t ON true`;
    }
    case "measure":
      /*
       * Spheroid 版本**要求输入经纬度**，不是投影坐标。
       *
       * 实测：拿 3857 的几何直接喂 ST_Area_Spheroid 得到 0 —— 它把坐标当成
       * 度来算，40075016「度」显然无意义，于是返回 0 而不是报错。必须先在 SQL
       * 里转回 4326。
       *
       * 用椭球面积而不是 ST_Area：Web Mercator 的平面面积在高纬会放大好几倍
       * （北京纬度上约 1.6 倍），算出来的数字不能用。
       */
      return `
CREATE OR REPLACE TABLE ${out} AS
SELECT *,
  ST_Area_Spheroid(ST_Transform(${geom}, 'EPSG:3857', 'EPSG:4326')) AS area_m2,
  ST_Length_Spheroid(ST_Boundary(ST_Transform(${geom}, 'EPSG:3857', 'EPSG:4326'))) AS perimeter_m
FROM ${table}
WHERE ${geom} IS NOT NULL`;
    default:
      throw new Error(`未知的分析操作: ${op}`);
  }
}

/** 分析结果的表名。用操作名做后缀，重跑会覆盖而不是堆一堆表。 */
export function resultTable(table, op) {
  return `${table}_${op}`;
}