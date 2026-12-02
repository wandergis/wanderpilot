/**
 * 图层与表的目录。
 *
 * 权威来源是 duckdb 自己：表在库里就在目录里，不在就不在。这一层只存**表之外**
 * 的东西 —— 显示名、样式、顺序、几何列、是否可见。把这些和表结构混在一起存，
 * 会让「Agent 建了一张表」和「人加了一个图层」变成两套需要同步的状态。
 *
 * 约定：一张表最多对应一个图层。表是数据，图层是它的呈现方式。
 */
import { quoteIdent } from ".//tiles.mjs";
import { rampColors, defaultStyle } from "../shared/symbology.mjs";

/** 从 duckdb 读出所有用户表，以及每张表里的几何列。 */
export async function readTables(db) {
  // 排除 spatial 扩展自己建的、以及 duckdb 内部的表。
  const tables = await db.query(`
    SELECT table_name FROM duckdb_tables()
    WHERE schema_name = 'main' ORDER BY table_name`);

  const result = [];
  for (const row of tables) {
    const name = row.table_name;
    // 一张表可能有多列几何，取第一个当默认 —— 多于一个的情况少见，真遇到时
    // 用户在图层设置里改。
    /*
     * 用 duckdb_columns()，不是 information_schema.columns。
     *
     * `CREATE TABLE x AS SELECT * FROM read_csv_auto(…)` 建出来的表，
     * information_schema.columns 里查不到它的列 —— 空数组，而且不报错。同一个
     * 库用 DESCRIBE 或 duckdb_columns() 就正常。这个差异不写下来，下次还会踩。
     *
     * `data_type` 也不是裸的 "GEOMETRY"，而是 "GEOMETRY('EPSG:4326')"，精确比较
     * 永远不成立，几何列会全部漏掉。
     */
    const columns = await db.query(`
      SELECT column_name FROM duckdb_columns()
      WHERE schema_name = 'main' AND table_name = '${escapeLiteral(name)}'
      ORDER BY column_index`);
    const geom = await db.query(`
      SELECT column_name FROM duckdb_columns()
      WHERE schema_name = 'main' AND table_name = '${escapeLiteral(name)}'
        AND data_type LIKE 'GEOMETRY%' LIMIT 1`);
    const count = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
    const geomColumn = geom[0]?.column_name ?? null;

    /*
     * 几何类型。
     *
     * 瓦片剔除要按类型分流：点走空间摊薄，线/面走「大的优先」。拿得到类型
     * 就不用猜 —— 一条 `GEOMETRY` 列里可能混着各种形状，但一个图层通常只有
     * 一种，取第一行的 `ST_GeometryType` 就够。
     *
     * 拿不到（空表、几何全 null）时留 null，剔除逻辑会按线/面处理 ——
     * 宁可多留也不要切碎。
     */
    let geomType = null;
    if (geomColumn) {
      try {
        const row = await db.query(
          `SELECT ST_GeometryType(${quoteIdent(geomColumn)}) AS t FROM ${quoteIdent(name)}
           WHERE ${quoteIdent(geomColumn)} IS NOT NULL LIMIT 1`,
        );
        geomType = row[0]?.t ? String(row[0].t) : null;
      } catch {
        // 拿不到就算了，剔除逻辑有默认值。
      }
    }

    /*
     * 坐标系和空间范围。
     *
     * 每张表都算一次 bbox 会拖慢启动 —— 14.5 万行的路网要扫一遍。但这两样
     * 是「这份数据在哪」的唯一答案，没有它就没法「缩放到数据」。
     *
     * 用 `min/max` 而不是 `ST_Extent`：这个版本的 ST_Extent 不是聚合函数，
     * 逐行返回 bbox，大表会把 stdout 撑爆。
     *
     * 包在 try 里 —— 一张表算不出来不该让整个目录读失败。
     */
    let crs = null;
    let bbox = null;
    if (geomColumn) {
      /*
       * 两条查询，不能合并。
       *
       * `ST_CRS(g)` 是逐行函数不是聚合 —— 跟 `min()` / `max()` 放进同一条
       * `SELECT` 会报 `column "g" must appear in the GROUP BY clause`。
       * （这个版本里 spatial 的很多函数都不是聚合，`ST_Extent` 也一样。）
       */
      try {
        /*
         * 转回 4326 再算。
         *
         * 库里存的是 3857（米），直接算出来的 bbox 是米制坐标 —— 界面拿它去
         * 「定位」会飞到一个莫名其妙的地方（或者直接报纬度超范围）。
         * 跟所有别的坐标出口一样，出去之前一律转经纬度。
         */
        const meta = await db.query(`
          SELECT min(ST_XMin(t.g)) AS x0, min(ST_YMin(t.g)) AS y0,
                 max(ST_XMax(t.g)) AS x1, max(ST_YMax(t.g)) AS y1
          FROM (
            SELECT ST_Transform(${quoteIdent(geomColumn)}, 'EPSG:3857', 'EPSG:4326') AS g
            FROM ${quoteIdent(name)} WHERE ${quoteIdent(geomColumn)} IS NOT NULL
          ) t`);
        const row = meta[0];
        if (row && row.x0 !== null && row.x0 !== undefined) {
          bbox = [Number(row.x0), Number(row.y0), Number(row.x1), Number(row.y1)];
        }
      } catch {
        /* 算不出来就算了，元信息不该拦住目录 */
      }
      try {
        const one = await db.query(
          `SELECT ST_CRS(${quoteIdent(geomColumn)}) AS crs FROM ${quoteIdent(name)}
           WHERE ${quoteIdent(geomColumn)} IS NOT NULL LIMIT 1`,
        );
        crs = one[0]?.crs ?? null;
      } catch {
        /* 同上 */
      }
    }

    result.push({
      name,
      rowCount: Number(count[0]?.n ?? 0),
      columns: columns.map((c) => c.column_name),
      geomColumn,
      geomType,
      crs,
      bbox,
    });
  }
  return result;
}

/**
 * 合并「库里有什么」和「界面上怎么显示」。
 *
 * 表在库里但没有目录项 → 给它一个默认项（Agent 建表后不需要人再登记一遍）。
 * 目录项在但表没了 → 丢掉（表被 DROP 了，图层就不该还在）。
 */
export function mergeCatalog(tables, catalog) {
  /*
   * 按 `table` 索引已有的图层，但**同名只留第一个**。
   *
   * 一份数据可以挂多个图层（同一个表，一个按分类着色、一个热力图）。重建
   * 目录时不能按表名把它们合并成一条 —— 那正是旧结构的问题。这里只把
   * 「表名相同、且是主图层（id === table）」那条当模板，其余图层由调用方
   * 自己保留。
   */
  const byName = new Map();
  for (const entry of catalog ?? []) {
    if (!byName.has(entry.table)) byName.set(entry.table, entry);
  }

  const layers = [];
  for (const table of tables) {
    const saved = byName.get(table.name) ?? {};
    const color = saved.color ?? saved.style?.color ?? pickColor(layers.length);
    layers.push({
      /*
       * `id` 和 `table` 分开。
       *
       * 以前两者是同一个值，于是一份数据只能有一个图层。现在 `id` 是图层
       * 自己的标识（`demo_places` / `demo_places-2`…），`table` 才指向数据。
       */
      id: saved.id ?? table.name,
      table: table.name,
      /** 指向数据源的 id。现在等于表名，将来拆表时才需要分开。 */
      sourceId: saved.sourceId ?? table.name,
      label: saved.label ?? table.name,
      geomColumn: saved.geomColumn ?? table.geomColumn,
      /*
       * 几何类型跟着数据走，不该被保存的图层覆盖。
       *
       * `saved.geomType` 只在数据源换了之后才可能过期 —— 那种情况下表名也
       * 换了，会走不到这条。所以直接用 table 的。
       */
      geomType: table.geomType ?? saved.geomType ?? null,
      visible: saved.visible ?? true,
      color,
      opacity: saved.opacity ?? 1,
      rowCount: table.rowCount,
      columns: table.columns,
      /**
       * 符号化。老图层（没有 style 字段）在这里补一个默认的，所以升级插件之后
       * 已有的图层不会变成没有颜色的裸几何。
       */
      style: saved.style ?? defaultStyle(color),
      /** 内容版本：改一次 SQL 或重新导入就 +1，让瓦片缓存失效。 */
      version: saved.version ?? 1,
    });
  }
  return layers;
}

/**
 * 稳定取色。
 *
 * 不随机 —— 同一个图层每次打开应该是同一个颜色，否则人会以为数据变了。
 * 调色板本身来自 symbology.mjs，两处各定义一份迟早会分叉。
 */
export function pickColor(index) {
  /*
   * 用分类色带里的 `vivid`。
   *
   * 以前这里写 `RAMPS.categorical` —— 扩色带库时那个名字变成了 `vivid`，
   * 而这一行没跟着改，于是 `palette` 是 undefined，`palette.length` 直接抛
   * `Cannot read properties of undefined`，整个插件起不来（面板一片空白，
   * 日志里什么都没有）。
   *
   * 走 `rampColors()` 而不是直接下标：它有别名表和兜底，以后再改名也不会
   * 崩 —— 最多是颜色变了。
   */
  const palette = rampColors("vivid");
  return palette[index % palette.length];
}

/**
 * 导入一个文件成表。
 *
 * 格式由扩展名决定，全部走 duckdb 的读取器 —— 不为每种格式写一遍导入逻辑。
 * 坐标系统一转 3857：MapLibre 只认这一个，转一次比每次出瓦片都转划算。
 */
export async function importFile(db, { path, table, label }) {
  const ext = path.toLowerCase().split(".").pop();
  const q = (value) => `'${String(value).replace(/'/g, "''")}'`;

  let source;
  if (ext === "geojson" || ext === "json") {
    source = `ST_Read(${q(path)})`;
  } else if (ext === "parquet") {
    source = `read_parquet(${q(path)})`;
  } else if (ext === "csv") {
    // CSV 没有几何列，要求 lon/lat；没有就只当普通表导入。
    source = `read_csv_auto(${q(path)})`;
  } else {
    // shapefile / gpkg / kml / gpx / flatgeobuf / dxf … 都归 ST_Read
    source = `ST_Read(${q(path)})`;
  }

  /*
   * 加一列 `_gid` 当稳定主键。
   *
   * 不能靠 `rowid`：它是物理行号，`CREATE OR REPLACE` 之后会变，而且压缩/整理
   * 也会重排。也不能靠「属性组合」—— 实测框选 106 个 POI 导出成 514 行，
   * 因为同类的快餐店有很多行属性完全相同，一条 WHERE 全命中了。
   *
   * `row_number()` 在建表这一刻定下来，之后跟着数据走，是最省事又不会错的键。
   */
  await db.query(`
    CREATE OR REPLACE TABLE ${quoteIdent(table)} AS
    SELECT row_number() OVER () AS _gid, * FROM ${source}`);

  // 找出几何列并转 3857。CSV 没有就用 lon/lat 造一个。
  // 同 readTables：data_type 带 SRID 后缀，只能 LIKE。
  const geomRows = await db.query(`
    SELECT column_name, data_type FROM duckdb_columns()
    WHERE schema_name = 'main' AND table_name = '${escapeLiteral(table)}'
      AND data_type LIKE 'GEOMETRY%' LIMIT 1`);
  let geomColumn = geomRows[0]?.column_name;

  if (geomColumn) {
    /*
     * 这一版的 spatial 用的是 ST_CRS / ST_SetCRS，**没有 ST_SRID**。
     * ST_CRS 返回 'EPSG:4326' 这样的字符串，没有 CRS 时返回 null。
     *
     * 顺序不能反：先补上缺失的 CRS（GeoJSON/Shapefile 常常不带），再按实际 CRS
     * 转到 3857。直接把「没有 CRS」的几何丢给 ST_Transform 会报错。
     */
    const crsRow = await db.query(
      `SELECT ST_CRS(any_value(${quoteIdent(geomColumn)})) AS crs FROM ${quoteIdent(table)}`,
    );
    const raw = crsRow[0]?.crs;
    if (!raw) {
      await db.query(
        `UPDATE ${quoteIdent(table)} SET ${quoteIdent(geomColumn)} = ST_SetCRS(${quoteIdent(geomColumn)}, 'EPSG:4326')`,
      );
    }
    const crs = raw || "EPSG:4326";
    if (crs.toUpperCase() !== "EPSG:3857") {
      await db.query(`ALTER TABLE ${quoteIdent(table)} ALTER COLUMN ${quoteIdent(geomColumn)} TYPE GEOMETRY USING
        ST_Transform(${quoteIdent(geomColumn)}, '${escapeLiteral(crs)}', 'EPSG:3857')`);
      /*
       * `ALTER COLUMN … TYPE GEOMETRY USING ST_Transform(…)` **会把 CRS 抹掉**。
       *
       * 转换前是 `GEOMETRY('OGC:CRS84')`，转换后列类型退化成裸 `GEOMETRY`，
       * `ST_CRS()` 返回 null。后果链很长，而且每一环都不报错：
       *   瓦片 SQL 里 `ST_Intersects(geom, ST_TileEnvelope(…))` 直接抛
       *   "Source geometry must have a coordinate reference system"
       *   → 出瓦片失败 → 返回空瓦片 → 地图上什么都没有，
       *   但库里表在、行数对、目录正常。
       *
       * 补法只有这一种管用：把**列类型**声明成带 CRS 的。`UPDATE … SET
       * geom = ST_SetCRS(geom, …)` 是无效的 —— 值上的 CRS 会被裸 `GEOMETRY`
       * 这个类型声明吞掉，实测改完 `ST_CRS()` 仍然是 null。
       */
      await db.query(`ALTER TABLE ${quoteIdent(table)} ALTER COLUMN ${quoteIdent(geomColumn)} TYPE GEOMETRY('EPSG:3857')`);
    }
  } else {
    // CSV 之类：有 lon/lat 就造几何。
    const cols = await db.query(`
      SELECT lower(column_name) AS c, column_name AS original FROM duckdb_columns()
      WHERE schema_name = 'main' AND table_name = '${escapeLiteral(table)}'`);
    const names = new Set(cols.map((c) => c.c));
    const lon = ["lon", "lng", "longitude", "x"].find((c) => names.has(c));
    const lat = ["lat", "latitude", "y"].find((c) => names.has(c));
    if (lon && lat) {
      // 用 original，不是小写化的 c —— 表里可能真是 "Lon"，小写名拼回去会找不到列。
      const realLon = cols.find((c) => c.c === lon).original;
      const realLat = cols.find((c) => c.c === lat).original;
      /*
       * 列一建出来就带 CRS。
       *
       * 不能先建裸 `GEOMETRY` 再用 `UPDATE … ST_SetCRS(…)` 补 —— 那个 CRS 会被
       * 裸类型声明吞掉，`ST_CRS()` 仍是 null，瓦片照样是空的。
       */
      await db.query(`ALTER TABLE ${quoteIdent(table)} ADD COLUMN geom GEOMETRY('EPSG:3857')`);
      await db.query(`UPDATE ${quoteIdent(table)} SET geom = ST_Transform(
        ST_SetCRS(ST_Point(${quoteIdent(realLon)}, ${quoteIdent(realLat)}), 'EPSG:4326'),
        'EPSG:4326', 'EPSG:3857')`);
      geomColumn = "geom";
    }
  }

  // 空间索引：出瓦片时的 bbox 过滤靠它。
  if (geomColumn) {
    await db.query(`CREATE INDEX IF NOT EXISTS idx_${table}_geom ON ${quoteIdent(table)} USING RTREE (${quoteIdent(geomColumn)})`);
  }

  const count = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(table)}`);
  /*
   * 带上列名。
   *
   * 目录里不存列名的话，`tileColumns` 就没法决定「单色图层该带哪几列进瓦片」，
   * 结果瓦片只有几何、没有属性 —— 悬停提示是空的、点选拿到空对象。这个字段
   * 之前漏了，只有走 readTables 那条路的图层才有。
   */
  const columnRows = await db.query(`
    SELECT column_name FROM duckdb_columns()
    WHERE schema_name = 'main' AND table_name = '${escapeLiteral(table)}'
    ORDER BY column_index`);

  /*
   * 几何类型一并返回。
   *
   * 调用方（示例数据加载、导入）要把这个传给图层，瓦片剔除才能分流：
   * 点走空间摊薄、线/面走「大的优先」。查一次很便宜（LIMIT 1），
   * 而猜错的代价是路网被切成碎片。
   */
  let geomType = null;
  if (geomColumn) {
    try {
      const row = await db.query(
        `SELECT ST_GeometryType(${quoteIdent(geomColumn)}) AS t FROM ${quoteIdent(table)}
         WHERE ${quoteIdent(geomColumn)} IS NOT NULL LIMIT 1`,
      );
      geomType = row[0]?.t ?? null;
    } catch {
      // 空表或者几何全 null —— 留给剔除逻辑用默认值。
    }
  }

  return {
    table,
    geomColumn,
    geomType,
    rowCount: Number(count[0]?.n ?? 0),
    label: label ?? table,
    columns: columnRows.map((row) => row.column_name),
  };
}

/** 导出成标准 GeoParquet。 */
export async function exportGeoParquet(db, { table, geomColumn, outPath }) {
  const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
  // 转回 4326 再导出：GeoParquet 的事实标准是 WGS84，别人拿去用才不意外。
  /*
   * 转完要 `CAST` 回带 CRS 的类型。
   *
   * `ST_Transform` 的返回值本身不带 CRS 声明，直接 COPY 出去的话 GeoParquet 的
   * `geo` 元数据里就没有 CRS 字段 —— 读的人得靠猜。CAST 成
   * `GEOMETRY('OGC:CRS84')` 才会写进去。
   */
  await db.query(`
    COPY (
      SELECT * EXCLUDE (${quoteIdent(geomColumn)}),
             CAST(ST_Transform(${quoteIdent(geomColumn)}, 'EPSG:3857', 'EPSG:4326') AS GEOMETRY('OGC:CRS84'))
               AS ${quoteIdent(geomColumn)}
      FROM ${quoteIdent(table)}
    ) TO ${q(outPath)} (FORMAT PARQUET)`);
  return { path: outPath };
}

/**
 * 导出成别的格式。
 *
 * 工作台里算得再准，交付不出去就没有价值。测绘交 Shapefile、规划交 GeoPackage、
 * 网页用 GeoJSON —— 这三样占了大半。
 *
 * 统一走 GDAL（`FORMAT GDAL`），所以以后要加 KML / GML / FlatGeobuf 只要加一行
 * 驱动名，不用改结构。
 */
const VECTOR_DRIVERS = {
  gpkg: { driver: "GPKG", label: "GeoPackage" },
  geojson: { driver: "GeoJSON", label: "GeoJSON" },
  shp: { driver: "ESRI Shapefile", label: "Shapefile" },
  kml: { driver: "KML", label: "KML" },
  fgb: { driver: "FlatGeobuf", label: "FlatGeobuf" },
};

export const EXPORT_FORMATS = Object.entries(VECTOR_DRIVERS).map(([ext, info]) => ({
  ext,
  label: info.label,
}));

/**
 * Shapefile 的字段名上限是 10 个字符。
 *
 * 超了 GDAL 会**静默截断**，于是导出后列名对不上，人在 QGIS 里打开才发现。
 * 自己截，并把冲突的加序号 —— 比让 GDAL 撞名后覆盖掉一列好。
 */
function shapefileSafeColumns(columns) {
  const used = new Set();
  const map = new Map();
  for (const name of columns) {
    let safe = String(name).slice(0, 10);
    let n = 1;
    while (used.has(safe.toLowerCase())) {
      const suffix = String(n++);
      safe = `${String(name).slice(0, 10 - suffix.length)}${suffix}`;
    }
    used.add(safe.toLowerCase());
    map.set(name, safe);
  }
  return map;
}

export async function exportVector(db, { table, geomColumn, outPath, ext }) {
  const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const format = VECTOR_DRIVERS[String(ext).toLowerCase()];
  if (!format) throw new Error(`不支持的导出格式：${ext}`);

  /*
   * 统一转回 4326 再写。
   *
   * 3857 是米，别人拿去用会当成经纬度 —— 数据看着"有值"但位置全错，这种错
   * 很难在对方那边发现。
   */
  const columns = await db.query(`
    SELECT column_name FROM duckdb_columns()
    WHERE schema_name = 'main' AND table_name = '${escapeLiteral(table)}' ORDER BY column_index`);
  const attrColumns = columns.map((c) => c.column_name).filter((c) => c !== geomColumn);

  const isShapefile = format.driver === "ESRI Shapefile";
  const rename = isShapefile ? shapefileSafeColumns(attrColumns) : null;
  const projection = attrColumns
    .map((column) => {
      const target = rename ? rename.get(column) : column;
      if (target === column) return quoteIdent(column);
      return `${quoteIdent(column)} AS ${quoteIdent(target)}`;
    })
    .join(", ");

  /*
   * `ST_SetCRS` 包一层，不能只 `ST_Transform`。
   *
   * `ST_Transform` 的返回值不带 CRS 声明。对 GeoJSON 无所谓（格式本身就规定
   * 是 WGS84），但 **Shapefile 要靠这个写 `.prj` 文件** —— 少了它导出的 shp
   * 没有坐标系定义，别人在 QGIS 里打开会不知道这是经纬度还是别的什么。
   *
   * 实测：不加这一层，导出目录里根本没有 `.prj`。
   */
  const geometry = `ST_SetCRS(ST_Transform(${quoteIdent(geomColumn)}, 'EPSG:3857', 'EPSG:4326'), 'EPSG:4326') AS ${quoteIdent(geomColumn)}`;

  await db.query(`
    COPY (
      SELECT ${projection ? `${projection}, ` : ""}${geometry}
      FROM ${quoteIdent(table)}
    ) TO ${q(outPath)} WITH (FORMAT GDAL, DRIVER ${q(format.driver)})`);

  return {
    path: outPath,
    format: format.label,
    // Shapefile 名被截断过就告诉调用方，别让人自己发现。
    renamed: rename
      ? [...rename.entries()].filter(([from, to]) => from !== to).map(([from, to]) => `${from} → ${to}`)
      : [],
  };
}

/** 一张表的概览：给 `@gis:layer` 和属性面板用。 */
export async function describeTable(db, table, geomColumn, limit = 5) {
  const sample = await db.query(`SELECT * EXCLUDE (${quoteIdent(geomColumn)}) FROM ${quoteIdent(table)} LIMIT ${limit}`);
  return { table, sample };
}

function escapeLiteral(value) {
  return String(value).replace(/'/g, "''");
}