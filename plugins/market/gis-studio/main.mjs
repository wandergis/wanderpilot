/**
 * GIS Studio — Node 半边。
 *
 * 所有状态都在这里：duckdb 连接、图层目录、视口、选区。渲染进程只画它收到的东西，
 * 不持有自己的副本。人和 Agent 改的是同一份状态，所以「谁先动手」不会打架。
 *
 * 为什么不用 MCP：MCP 服务器是独立进程，拿不到这里的内存。而「Agent 建了一张表，
 * 地图上立刻出现」要求两边共享状态 —— 同进程的 rpc 就够了。
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DuckDbProcess, StaleTileError, resolveDuckdb, workspaceDbPath } from "./src/duckdb.mjs";
import { tileSql, tileBinarySql, decodeTile, TileCache, quoteIdent } from "./src/tiles.mjs";
import {
  readTables,
  mergeCatalog,
  importFile,
  exportGeoParquet,
  describeTable,
  pickColor,
} from "./src/catalog.mjs";
import { computeBreaks, categorize, toNumberArray, defaultStyle } from "./src/symbology.mjs";

/** 运行时状态。不写进 store —— 库文件才是数据的家。 */
let db = null;
let catalog = [];
let viewport = { center: [116.4, 39.9], zoom: 3.5, pitch: 0, bearing: 0 };
let selection = null;
let ctxRef = null;
let tileGeneration = 0;
const tiles = new TileCache(512);

const log = (level, message) => {
  ctxRef?.log?.[level]?.(`gis: ${message}`);
};

/** 每次状态变化推一次全量快照。渲染进程永远拿整份，不做增量合并。 */
async function pushState(reason) {
  const snapshot = await buildState();
  ctxRef?.rpc?.emit?.("state", { ...snapshot, reason });
}

async function buildState() {
  if (!db?.ready) {
    return {
      ready: false,
      error: db === null ? null : "数据库未就绪",
      layers: [],
      viewport,
      selection,
      tiles: tiles.stats(),
    };
  }
  let tables = [];
  try {
    tables = await readTables(db);
  } catch (error) {
    log("warn", `读取目录失败: ${error.message}`);
  }
  catalog = mergeCatalog(tables, catalog);
  return {
    ready: true,
    layers: catalog,
    viewport,
    selection,
    tiles: tiles.stats(),
  };
}

/** 让某个图层的瓦片缓存失效。内容变了就必须重新出片。 */
function invalidateLayer(layerId) {
  const layer = catalog.find((l) => l.id === layerId);
  if (layer) layer.version = (layer.version ?? 1) + 1;
  tiles.invalidateLayer(layerId);
}

/**
 * 一个图层的瓦片里要带哪些属性列。
 *
 * 只有样式和标注用得上的列才进瓦片 —— 宽表全塞进去会让每个瓦片膨胀几倍，
 * 而这些列在屏幕上根本不会被读到。改样式时 version 会变，瓦片缓存自然失效。
 */
function tileColumns(layer) {
  const style = layer.style;
  const wanted = new Set();
  if (style?.field) wanted.add(style.field);
  if (style?.sizeBy?.field) wanted.add(style.sizeBy.field);
  if (style?.labelField) wanted.add(style.labelField);
  // 类别着色要把值带过来比对
  if (style?.mode === "categorized" && style.field) wanted.add(style.field);
  // 点选要靠主键回查，没有主键时退化成「不带属性也能画」
  return [...wanted].filter(Boolean);
}

/* ---------------------------------------------------------------- 工具 */

/**
 * 工具执行完统一推状态。
 *
 * 不推的话，Agent 建了表界面上不出现 —— 那正是「共同操作」失败的样子。
 */
const withPush = (fn) => async (input) => {
  const result = await fn(input);
  await pushState("tool");
  return result;
};

function toolResults() {
  return [
    {
      name: "gis_sql",
      label: "Run SQL",
      description:
        "在本工作区的 DuckDB 上执行一条 SQL。表名用 duckdb_tables() 查。结果以紧凑表格返回。" +
        "建表、改表直接执行；DROP 和 DELETE 会被拦下来要求确认。",
      parameters: {
        type: "object",
        properties: {
          sql: { type: "string", description: "要执行的 SQL，单条" },
        },
        required: ["sql"],
      },
      execute: withPush(async ({ sql }) => {
        if (!db?.ready) return { text: "数据库未就绪" };
        if (/\b(drop|delete|truncate)\b/i.test(sql)) {
          return { text: "这条语句会删数据，需要在界面上确认后再执行。" };
        }
        const rows = await db.query(sql);
        if (!rows.length) return { text: "执行成功，没有返回行。", details: { rows: [] } };
        return { text: formatTable(rows), details: { rows: rows.slice(0, 50), count: rows.length } };
      }),
    },
    {
      name: "gis_import",
      label: "Import geodata",
      description:
        "导入一个地理数据文件成表并加为图层。支持 GeoJSON、Shapefile、GeoPackage、KML、GPX、" +
        "FlatGeobuf、Parquet(GeoParquet)，以及带 lon/lat 列的 CSV。坐标会自动转到 Web Mercator。",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "文件的绝对路径" },
          table: { type: "string", description: "表名，小写字母数字下划线" },
          label: { type: "string", description: "图层显示名，省略就用表名" },
        },
        required: ["path", "table"],
      },
      execute: withPush(async ({ path, table, label }) => {
        if (!db?.ready) return { text: "数据库未就绪" };
        const result = await importFile(db, { path, table, label });
        const existing = catalog.find((l) => l.table === table);
        if (existing) {
          existing.label = result.label ?? existing.label;
          existing.geomColumn = result.geomColumn ?? existing.geomColumn;
          invalidateLayer(existing.id);
        } else {
          catalog.push({
            id: table,
            table,
            label: result.label ?? table,
            geomColumn: result.geomColumn,
            visible: true,
            color: pickColor(catalog.length),
            opacity: 1,
            version: 1,
          });
        }
        const geomNote = result.geomColumn ? "" : "（没有几何列，只能当表格查）";
        return {
          text: `导入 ${result.rowCount} 行到表 ${table}${geomNote}`,
          details: { table, rowCount: result.rowCount, geomColumn: result.geomColumn },
        };
      }),
    },
    {
      name: "gis_layer",
      label: "Style or toggle a layer",
      description: "改图层的显示名、颜色、透明度、可见性，或者删掉这个图层（不删数据）。",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "图层 id（等于表名）" },
          label: { type: "string" },
          color: { type: "string", description: "十六进制颜色，例如 #2f7ed8" },
          opacity: { type: "number" },
          visible: { type: "boolean" },
          remove: { type: "boolean", description: "从界面上移除，数据留着" },
        },
        required: ["id"],
      },
      execute: withPush(async ({ id, label, color, opacity, visible, remove }) => {
        const index = catalog.findIndex((l) => l.id === id);
        if (index < 0) return { text: `没有这个图层: ${id}` };
        if (remove) {
          catalog.splice(index, 1);
          tiles.invalidateLayer(id);
          return { text: `已移除图层 ${id}（数据还在）` };
        }
        const layer = catalog[index];
        if (label !== undefined) layer.label = label;
        if (color !== undefined) layer.color = color;
        if (opacity !== undefined) layer.opacity = Math.max(0, Math.min(1, opacity));
        if (visible !== undefined) layer.visible = visible;
        return { text: `已更新图层 ${id}` };
      }),
    },
    {
      name: "gis_view",
      label: "Move the map",
      description:
        "把地图移到指定位置。center 是 [经度, 纬度]。可以先 gis_sql 查出数据的范围再调用它，" +
        "这样 Agent 能把镜头带到结果上。",
      parameters: {
        type: "object",
        properties: {
          center: { type: "array", items: { type: "number" }, description: "[lon, lat]" },
          zoom: { type: "number" },
          pitch: { type: "number" },
        },
      },
      execute: withPush(async ({ center, zoom, pitch }) => {
        if (Array.isArray(center) && center.length === 2) viewport.center = center;
        if (typeof zoom === "number") viewport.zoom = zoom;
        if (typeof pitch === "number") viewport.pitch = pitch;
        return {
          text: `视口移到 ${viewport.center.map((n) => n.toFixed(3)).join(", ")}，zoom ${viewport.zoom}`,
        };
      }),
    },
    {
      name: "gis_publish",
      label: "Publish GeoParquet",
      description:
        "把一张表导出成标准 GeoParquet（坐标转回 WGS84）。别人用 QGIS、GeoPandas 都能直接读，也可以上传到 OSS 之类的对象存储。",
      parameters: {
        type: "object",
        properties: {
          table: { type: "string" },
          outPath: { type: "string", description: "输出文件的绝对路径" },
        },
        required: ["table", "outPath"],
      },
      execute: withPush(async ({ table, outPath }) => {
        const layer = catalog.find((l) => l.table === table);
        if (!layer?.geomColumn) return { text: `${table} 没有几何列，导出成普通 Parquet 没有意义` };
        await exportGeoParquet(db, { table, geomColumn: layer.geomColumn, outPath });
        const rows = await db.query(`SELECT count(*) AS n FROM "${table}"`);
        return {
          text: `已导出 ${rows[0]?.n ?? 0} 行到 ${outPath}（GeoParquet，WGS84）`,
          details: { path: outPath, table },
        };
      }),
    },
  ];
}

/** 把行数组打成紧凑表格 —— 模型读这个比读 JSON 省 token。 */
function formatTable(rows) {
  const columns = Object.keys(rows[0] ?? {});
  if (!columns.length) return "（没有列）";
  const head = `| ${columns.join(" | ")} |`;
  const rule = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows
    .slice(0, 30)
    .map((row) => `| ${columns.map((c) => formatCell(row[c])).join(" | ")} |`)
    .join("\n");
  const more = rows.length > 30 ? `\n\n（共 ${rows.length} 行，只列了前 30 行）` : "";
  return `${head}\n${rule}\n${body}${more}`;
}

function formatCell(value) {
  if (value === null || value === undefined) return "";
  const text = String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

/* ---------------------------------------------------------------- 生命周期 */

export async function activate(ctx) {
  ctxRef = ctx;

  // `settings.get()` 返回整份配置对象，不是 get(key)。
  const settings = (await ctx.settings?.get?.().catch(() => ({}))) ?? {};
  const basemap = settings.basemap || "https://tiles.openfreemap.org/styles/liberty";
  const maxTiles = Number(settings.maxTiles ?? 512);
  tiles.max = Number.isFinite(maxTiles) && maxTiles > 0 ? maxTiles : 512;

  const dbPath = workspaceDbPath(ctx.cwd ?? process.cwd());
  db = new DuckDbProcess({ dbPath, log: (level, message) => log(level, message) });
  try {
    await db.start();
  } catch (error) {
    log("error", `启动失败: ${error.message}`);
    db = null;
  }

  // 首次进入：把库里已有的表接成图层，不用用户重新登记。
  if (db?.ready) {
    try {
      catalog = mergeCatalog(await readTables(db), catalog);
    } catch (error) {
      log("warn", `初次读目录失败: ${error.message}`);
    }
  }

  // registerTool 在 ctx.agent 下面，不是 ctx 顶层。名字必须是 ^[a-z][a-z0-9_]*$。
  const register = ctx.agent?.registerTool ?? ctx.registerTool;
  if (typeof register === "function") {
    for (const tool of toolResults()) {
      try {
        // worker 里的 registerTool 返回一个 Promise（它要跨进程通知宿主）。
        // 不接住的话，宿主那边拒绝时是静默的 —— 表现就是「插件 active 但工具是空的」。
        const result = register.call(ctx.agent ?? ctx, tool);
        if (result && typeof result.then === "function") {
          result.then(
            () => log("info", `工具已注册: ${tool.name}`),
            (error) => log("error", `注册工具 ${tool.name} 失败: ${error?.message ?? error}`),
          );
        } else {
          log("info", `工具已注册: ${tool.name}`);
        }
      } catch (error) {
        log("error", `注册工具 ${tool.name} 失败: ${error.message}`);
      }
    }
  } else {
    log("warn", "宿主没有暴露 registerTool，Agent 暂时用不了这些工具");
  }

  /* ------------------------------------------------------------- rpc */

  ctx.rpc.handle("state", async () => ({ ...(await buildState()), basemap }));

  ctx.rpc.handle("tile", async ({ layerId, z, x, y }) => {
    if (!db?.ready) return null;
    const layer = catalog.find((l) => l.id === layerId);
    if (!layer?.geomColumn) return null;

    const key = tiles.key(layer.id, layer.version ?? 1, z, x, y);
    const cached = tiles.get(key);
    if (cached) return cached.toString("base64");

    try {
      const rows = await db.query(
        tileBinarySql(
          tileSql({
            table: layer.table,
            geomColumn: layer.geomColumn,
            z,
            x,
            y,
            layerName: layer.table,
            /*
             * 只有参与着色和标注的列要进瓦片。
             *
             * 不传的话 `["get", field]` 永远拿到 null，按字段着色会静默退化成
             * 单一颜色 —— 看起来就是「改了样式但没反应」。全选又会把宽表塞满
             * 每个瓦片，所以按样式声明挑。
             */
            columns: tileColumns(layer),
          }),
        ),
        { generation: tileGeneration },
      );
      const bytes = decodeTile(rows);
      if (bytes) tiles.set(key, bytes);
      return bytes ? bytes.toString("base64") : null;
    } catch (error) {
      if (error instanceof StaleTileError) return null;
      log("warn", `出瓦片失败 ${layerId}/${z}/${x}/${y}: ${error.message}`);
      return null;
    }
  });

  /**
   * 视口变化。
   *
   * 这是 zoom fence 的入口：generation +1，排队中的旧瓦片全部作废。只靠客户端
   * abort 不够 —— abort 只丢响应，计算还在跑，新 zoom 的请求排在后面越拖越慢。
   */
  ctx.rpc.handle("viewport", async (next) => {
    if (!next) return viewport;
    viewport = { ...viewport, ...next };
    tileGeneration = db?.bumpGeneration?.() ?? tileGeneration + 1;
    /*
     * `from` 区分谁在动：
     *   "ui"   用户自己滚地图 —— main 只记下来，不回推，否则飞过去又被自己的
     *          事件拉回；但**要推一次轻量的 zoom 通知**，否则面板上的比例尺
     *          一直显示打开时那个值。
     *   "tool" Agent 调了 gis_view —— 推全量，界面要跟着动。
     */
    if (next.from === "ui") {
      ctx.rpc.emit("viewport", viewport);
    } else {
      await pushState("viewport.moved");
    }
    return viewport;
  });

  ctx.rpc.handle("selection", async (next) => {
    selection = next ?? null;
    await pushState("selection");
    return selection;
  });

  ctx.rpc.handle("layer.update", async ({ id, patch }) => {
    const layer = catalog.find((l) => l.id === id);
    if (layer && patch) {
      /*
       * 只要有 style 或可见性变化就让瓦片失效。
       *
       * 只比「列有没有变」不够：从单色切到分级时字段可能已经在了，但瓦片里
       * 并没有那一列的值 —— 而 `["get", field]` 拿到 null 会静默落到第一档，
       * 表现就是「改了样式但颜色没变」。宁可多重算一次，也不要这种静默失败。
       */
      const styleChanged = patch.style !== undefined;
      Object.assign(layer, patch);
      if (styleChanged || patch.table || patch.sql || patch.geomColumn) {
        invalidateLayer(id);
      }
    }
    await pushState("layer");
    return buildState();
  });

  /**
   * 算出某个字段的分级断点。
   *
   * 放在 Node 侧而不是 SQL 侧：同一个字段可能被反复试不同档数，每次都查一遍
   * 库没必要。这里一次取样本、在内存里算完，前端点档数时直接重算。
   */
  ctx.rpc.handle("style.breaks", async ({ table, field, classes = 5, method = "quantile" }) => {
    if (!db?.ready) return { breaks: [], min: null, max: null };
    const rows = await db.query(
      `SELECT ${quoteIdent(field)} AS v FROM ${quoteIdent(table)} WHERE ${quoteIdent(field)} IS NOT NULL LIMIT 50000`,
    );
    const values = toNumberArray(rows, "v");
    const breaks = computeBreaks(values, classes, method);
    return {
      breaks,
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
      count: values.length,
    };
  });

  /** 分类字段：出现过的值 + 各自的颜色。 */
  ctx.rpc.handle("style.categories", async ({ table, field }) => {
    if (!db?.ready) return { categories: [] };
    const rows = await db.query(
      `SELECT ${quoteIdent(field)} AS v, count(*) AS n FROM ${quoteIdent(table)} GROUP BY 1 ORDER BY n DESC LIMIT 50`,
    );
    return { categories: categorize(rows.map((r) => ({ v: r.v })), "v") };
  });

  ctx.rpc.handle("import", async ({ path, table, label }) => {
    const result = await importFile(db, { path, table, label });
    const existing = catalog.find((l) => l.table === table);
    if (existing) {
      existing.geomColumn = result.geomColumn ?? existing.geomColumn;
      invalidateLayer(existing.id);
    } else {
      catalog.push({
        id: table,
        table,
        label: result.label ?? table,
        geomColumn: result.geomColumn,
        visible: true,
        color: pickColor(catalog.length),
        opacity: 1,
        version: 1,
      });
    }
    await pushState("import");
    return buildState();
  });

  ctx.rpc.handle("table.preview", async ({ table, limit = 50 }) => {
    if (!db?.ready) return { rows: [] };
    const rows = await db.query(`SELECT * EXCLUDE (geom) FROM "${table}" LIMIT ${Number(limit) || 50}`);
    return { rows };
  });

  ctx.rpc.handle("table.describe", async ({ table }) => {
    const layer = catalog.find((l) => l.table === table);
    return describeTable(db, table, layer?.geomColumn ?? "geom", 5);
  });

  ctx.rpc.handle("publish", async ({ table, outPath }) => {
    const layer = catalog.find((l) => l.table === table);
    if (!layer?.geomColumn) throw new Error("这张表没有几何列");
    return exportGeoParquet(db, { table, geomColumn: layer.geomColumn, outPath });
  });

  ctx.rpc.handle("duckdb.path", () => ({ path: resolveDuckdb(), dbPath, exists: existsSync(dbPath) }));

  await pushState("activate");
  log("info", `激活完成，${catalog.length} 个图层`);
}

export async function deactivate() {
  await db?.stop?.();
  db = null;
  catalog = [];
  tiles.clear();
  ctxRef = null;
}