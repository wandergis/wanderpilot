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
import { DuckDbProcess, StaleTileError, resolveDuckdb, workspaceDbPath } from "./src/server/duckdb.mjs";
import { tileSql, tileBinarySql, decodeTile, TileCache, quoteIdent } from "./src/server/tiles.mjs";
import {
  readTables,
  mergeCatalog,
  importFile,
  exportGeoParquet,
  exportVector,
  EXPORT_FORMATS,
  describeTable,
  pickColor,
} from "./src/server/catalog.mjs";
import { computeBreaks, categorize, toNumberArray, defaultStyle } from "./src/shared/symbology.mjs";
import { OPERATIONS, analyzeSql, resultTable } from "./src/server/analysis.mjs";
import { runScript, CODEMODE_API } from "./src/server/codemode.mjs";
import { buildSources, reattachExtraLayers, layersOfSource, nextLayerId } from "./src/server/sources.mjs";

/** 运行时状态。不写进 store —— 库文件才是数据的家。 */
let db = null;

/**
 * 当前底图的 URL。
 *
 * 模块级，不放 activate 里 —— `pushState` 也要读它。底图变了必须跟着全量
 * 状态一起推下去，否则面板收不到：`state` 事件推的是 `buildState()` 的结果，
 * 而 basemap 不在里面，界面永远显示旧的那个（切了没反应）。
 */
let currentBasemap = "";

/**
 * 可选的底图。
 *
 * 全部来自 OpenFreeMap（免 key、免注册、和插件一样走公开端点）。四套风格覆盖
 * 了实际会遇到的场景：
 *
 *   liberty   默认。齐全（路网、建筑、POI 图标、中英文标注），适合看数据分布
 *   bright    色彩饱和，路网更粗 —— 演示和截图好看，长时间看会累
 *   positron  近白，把地图压到背景 —— **主题是数据本身时用它**，橙色 POI 在
 *             上面最清楚
 *   dark      深色 —— 夜间看，或者要荧光色系的点
 *
 * 没有加卫星图：OpenFreeMap 不提供，换别家又要 key，而这个插件的前提是
 * 装完就能用。
 */
const BASEMAP_PRESETS = [
  {
    id: "liberty",
    label: "标准",
    hint: "路网、建筑、标注都齐",
    url: "https://tiles.openfreemap.org/styles/liberty",
  },
  {
    id: "bright",
    label: "鲜明",
    hint: "色彩饱和，适合演示和截图",
    url: "https://tiles.openfreemap.org/styles/bright",
  },
  {
    id: "positron",
    label: "浅灰",
    hint: "地图退到背景，数据最突出",
    url: "https://tiles.openfreemap.org/styles/positron",
  },
  {
    id: "dark",
    label: "深色",
    hint: "夜间，或者配亮色数据",
    url: "https://tiles.openfreemap.org/styles/dark",
  },
];
/**
 * 图层目录。
 *
 * 每条是「某个数据源 + 一套样式」—— 它管的是**怎么画**。
 *
 * 早先这里一条记录的 `id` 和 `table` 是同一个值，于是一份数据只能有一个图层，
 * 删图层和删数据是同一件事。现在拆开了：`sourceId` 指向数据源，`id` 是图层
 * 自己的标识，所以同一份数据可以同时挂「按分类着色」和「热力图」两个图层。
 */
let catalog = [];

/**
 * 数据源。一份数据一个，key 是表名。
 *
 * 它管的是**有哪些底料**：上传、查看、删除、元信息（行数 / 字段 / 从哪来）。
 * 图层只是它的展现方式之一，删掉图层不该动它。
 *
 * 现在还没引入「一个数据源对应库里多个物理表」这种情况，所以 source 和 table
 * 一一对应；结构上留了 `table` 字段，将来要把一份 CSV 拆成主表 + 索引表时不用
 * 再改一遍契约。
 */
let sources = new Map();

/**
 * 数据源的出处：原始文件名、导入时间。key 是表名。
 *
 * 存插件自己的 store（`ctx.store`），不存库 —— 库是数据本身的家，出处是
 * 「这份数据怎么来的」，它不该占一张表。重启之后读回来，数据源列表上就能
 * 显示「demo_places.parquet · 3 天前导入」。
 *
 * **`ctx.store.set` 是整体替换不是合并**，所以每次写都要整份写回去。
 */
let sourceMeta = new Map();

/**
 * 被删掉的主图层（`id === table` 的那条）。
 *
 * 为什么需要记这个：`mergeCatalog` 是**按库里的表**推导图层的 —— 只要表还在，
 * 它就会重新产出一条主图层。于是「删掉主图层」下一次 `buildState` 就复活了，
 * 界面上看起来像按钮没生效。
 *
 * 所以删主图层要在这里落一笔，建目录时跳过它。数据不动 —— 数据面板里还在，
 * 也能「新建图层」重新挂一个（那条 id 是 `表名-2`，不受这份名单影响）。
 */
let removedPrimary = new Set();

/**
 * 视口。
 *
 * 声明要在 `loadStore` 之前 —— 它在恢复时被赋值，而函数体在定义时就绑定了
 * 这个变量。放到文件后半段会撞上 TDZ（`Cannot access before initialization`）。
 */
let viewport = { center: [116.4, 39.9], zoom: 3.5, pitch: 0, bearing: 0 };
/** 上次退出时存的图层状态，等目录建出来之后套上去。 */
let savedLayers = [];
/** 上次用的底图。 */
let restoredBasemap = null;
/** 上次的视口是否恢复成功 —— 决定要不要自动 fit。 */
let restoredViewport = false;
/**
 * 有没有收到过「真实」的视口推送。
 *
 * 面板挂载时会推一次初始视口（那还是恢复之前的默认值），要挡掉它，
 * 否则恢复出来的位置立刻被覆盖。
 */
let viewportAccepted = false;
/** 插件启动时刻，用来划「首帧视口」的时间窗。 */
const startedAt = Date.now();

/**
 * 把插件的 store 写回去。
 *
 * **`store.set` 是整体替换不是合并**，所以不管改的是哪一块，都要整份写 ——
 * 否则写「出处」时会把「删过的图层」冲掉，反过来也一样。
 */
async function persistStore() {
  try {
    await ctxRef?.store?.set?.({
      sources: [...sourceMeta.entries()],
      removedPrimary: [...removedPrimary],
      /*
       * 图层和视口也要存 —— 这是「工程恢复」的全部内容。
       *
       * 以前只存数据源出处，所以关掉应用再打开：数据还在（它在库里），但
       * **所有图层样式、可见性、视口位置全丢**，回到开机默认。人做了一小时
       * 的分类着色、筛选、3D 拉伸，重开就没了 —— 那不叫工作台。
       *
       * 只存「用户可能改过、且不能从库里推导出来」的部分：
       *
       * - `id / table`：用来对上库里的表
       * - `style`：这一步的核心
       * - `visible`：故意隐藏的层不能又冒出来
       * - `label / color`：改过名的、挑过颜色的
       *
       * 不存 `rowCount / columns / geomType` —— 那些每次从库里读，比存下来准。
       */
      layers: catalog.map((layer) => ({
        id: layer.id,
        table: layer.table,
        label: layer.label,
        color: layer.color,
        visible: layer.visible,
        style: layer.style,
        version: layer.version ?? 1,
      })),
      viewport,
      basemap: currentBasemap,
    });
  } catch (error) {
    log("warn", `保存插件状态失败: ${error.message}`);
  }
}

/** 启动时把 store 读回来。 */
async function loadStore() {
  try {
    const saved = (await ctxRef?.store?.get?.()) ?? {};
    const entries = Array.isArray(saved.sources) ? saved.sources : [];
    sourceMeta = new Map(entries.filter((entry) => Array.isArray(entry) && entry.length === 2));
    removedPrimary = new Set(
      (Array.isArray(saved.removedPrimary) ? saved.removedPrimary : []).filter(
        (name) => typeof name === "string" && name,
      ),
    );
    /*
     * 恢复图层和视口。
     *
     * `savedLayers` 在这里只读出来存着，真正套到图层上发生在 `mergeCatalog`
     * 之后 —— 那时候才有「库里的表」和「上次存的样式」可以对上。
     */
    savedLayers = Array.isArray(saved.layers) ? saved.layers : [];
    if (saved.viewport && typeof saved.viewport.zoom === "number") {
      const { center, zoom, pitch, bearing } = saved.viewport;
      if (Array.isArray(center) && center.length === 2 && center.every(Number.isFinite)) {
        viewport = { center, zoom, pitch: pitch ?? 0, bearing: bearing ?? 0 };
        restoredViewport = true;
      }
    }
    if (typeof saved.basemap === "string" && saved.basemap) {
      restoredBasemap = saved.basemap;
    }
  } catch (error) {
    log("warn", `读取插件状态失败: ${error.message}`);
    sourceMeta = new Map();
    removedPrimary = new Set();
    savedLayers = [];
  }
}

/**
 * 把上次存的图层状态套到刚建出来的目录上。
 *
 * 按 `id` 对，不是按 `table` —— 一份数据可以有多个图层（分类着色一个、
 * 热力图一个），按表对会把它们混成一个。
 *
 * `rowCount / columns / geomType` 一律用新读的，不信存下来的：库里的表可能
 * 换过、重新导过。
 */
function applySavedLayers(layers) {
  if (!savedLayers.length) return layers;
  const byId = new Map(savedLayers.map((entry) => [entry.id, entry]));
  return layers.map((layer) => {
    const saved = byId.get(layer.id);
    if (!saved) return layer;
    return {
      ...layer,
      label: saved.label ?? layer.label,
      color: saved.color ?? layer.color,
      visible: saved.visible ?? layer.visible,
      style: saved.style ?? layer.style,
      version: saved.version ?? layer.version,
    };
  });
}

/**
 * 去掉用户删过的主图层。
 *
 * 只认主图层（`id === table`）：附加图层不在「按表推导」的范围里，删了就是
 * 从 `catalog` 里摘掉，不需要记名单。
 */
function dropRemoved(layers) {
  if (removedPrimary.size === 0) return layers;
  return layers.filter((layer) => !(layer.id === layer.table && removedPrimary.has(layer.table)));
}
let selection = null;
let ctxRef = null;
let tileGeneration = 0;
/**
 * 每个工具注册成没成。
 *
 * 注册是异步的，失败时只在插件 worker 的日志里留一行 —— 人和 Agent 都看不见。
 * 存下来让 `tools.status` 能回答「Agent 到底有没有这些工具」，而不是靠猜。
 */
const toolState = new Map();

/**
 * 正在等面板回话的地图指令。
 *
 * MapLibre 跑在面板进程里，脚本跑在这个进程里（见 `src/codemode.mjs` 顶部的说明）。
 * 所以 `gis.map.flyTo(...)` 实际是：发一条 `map.call` 事件给面板 → 面板执行 →
 * 用 `map.result` 回传 → 这里按 callId 唤醒等待的 Promise。
 *
 * 没有超时是不行的：面板没开、崩了、或者 MapLibre 抛错没回，脚本会永远挂着，
 * Agent 那边看到的是一次永不结束的工具调用。
 */
const mapCalls = new Map();
let mapCallSeq = 0;
const MAP_CALL_TIMEOUT_MS = 15_000;

function callMap(action, args) {
  const map = ctxRef?.rpc?.emit;
  if (typeof map !== "function") return Promise.reject(new Error("宿主没有暴露 rpc.emit"));
  // 面板没挂载时没人会回话，早点报错比等 15 秒好。
  if (!mapSubscribed) return Promise.reject(new Error("地图面板没有打开 —— 先让用户切到 GIS 面板"));

  const callId = `mc${++mapCallSeq}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      mapCalls.delete(callId);
      reject(new Error(`地图指令超时（${action}）—— 面板可能没有响应`));
    }, MAP_CALL_TIMEOUT_MS);
    mapCalls.set(callId, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    ctxRef.rpc.emit("map.call", { callId, action, args: args ?? {} });
  });
}

/**
 * 面板在不在。
 *
 * 面板挂载时调 `panel.hello`，卸载时调 `panel.bye`。用这个而不是「有没有收到过
 * 消息」来判断，因为地图指令是异步的 —— 发出去的时候没人接，就永远不会有回音。
 */
let mapSubscribed = false;
const tiles = new TileCache(512);

const log = (level, message) => {
  ctxRef?.log?.[level]?.(`gis: ${message}`);
};

/** 每次状态变化推一次全量快照。渲染进程永远拿整份，不做增量合并。 */
async function pushState(reason) {
  const snapshot = await buildState();
  // 底图跟着全量状态一起推 —— 它变了要立刻生效，不能等下次别的操作。
  ctxRef?.rpc?.emit?.("state", { ...snapshot, basemap: currentBasemap, reason });
  /*
   * 顺手落盘（防抖）。
   *
   * `pushState` 的调用点很密：拖滑块、改颜色、缩放都可能连着触发十几次。
   * 每次都写会打满磁盘（`store.set` 是整份写）。250ms 的合并窗口足够让
   * 「连续调参」只落一笔，又短到用户不会觉得「改完立刻关掉会丢」。
   */
  schedulePersist();
}

let persistTimer = null;

/** 合并短时间内的多次状态变化，只落一次盘。 */
function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistStore();
  }, 250);
}

async function buildState() {
  if (!db?.ready) {
    return {
      ready: false,
      error: db === null ? null : "数据库未就绪",
      layers: [],
      sources: [],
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
  /*
   * 只在库里的表和目录对不上时才重建。
   *
   * 每次都重建的话，`mergeCatalog` 会按「表名 → 目录项」重新生成，而它只认识
   * 表本身就有的东西。于是刚导入时设的显示名（「中国城市」）会被下一次
   * buildState 冲掉，变回表名 `cities` —— 表现是「导进去的名字一会儿就没了」。
   * 行数这类会变的字段单独同步。
   */
  /*
   * 删过的主图层也算「已经登记过」—— 否则每一次 buildState 都会因为
   * 「库里有这张表、目录里没有」而重建一遍目录。
   */
  const known = new Set([
    ...catalog.map((layer) => layer.table),
    ...removedPrimary,
  ]);
  const missing = tables.some((table) => !known.has(table.name));
  const gone = catalog.some((layer) => !tables.some((table) => table.name === layer.table));
  if (missing || gone) {
    // 重建时把同源的附加图层接回去 —— 一个表可以有多个图层。
    catalog = reattachExtraLayers(dropRemoved(mergeCatalog(tables, catalog)), catalog);
  } else {
    for (const layer of catalog) {
      const table = tables.find((candidate) => candidate.name === layer.table);
      if (table) layer.rowCount = table.rowCount;
    }
  }

  // 数据源跟着库里的表走，显示名这类库里查不到的东西从上一份 state 带过来。
  sources = buildSources(tables, sources, catalog, sourceMeta);

  return {
    ready: true,
    layers: catalog,
    sources: [...sources.values()],
    viewport,
    selection,
    tiles: tiles.stats(),
  };
}

/**
 * 缩放跨过整数级就敲一次 fence。
 *
 * 为什么按整数而不是「只要变了就敲」：
 *   MapLibre 的缩放是连续的，滚一下 14.2 → 14.9，期间同一层的瓦片都还有效
 *   （只是中心挪了一点）。每次都作废等于把已经算完的结果扔掉重算。
 *
 * 为什么无论如何都必须敲 —— 这是之前漏掉的一条：
 *   `focus`（点表格一行、点数据的「定位」、Agent 调 gis_view）也会改 zoom，
 *   但它当时**没走这条路**。于是 zoom 变了而 fence 没动，队列里排着的旧层级
 *   请求照样在跑，新层级的请求排在后面 —— 测得 z10 → z12.2 一直是 779 个
 *   要素不动，跳到 12.4 才刷新成 1249。
 *
 *   凡是改 `viewport.zoom` 的地方都要走这里，不能各写各的。
 */
function applyZoomFence(fromZoom, toZoom) {
  const crossed = Math.floor(Number(toZoom)) !== Math.floor(Number(fromZoom));
  if (!crossed) return false;
  tileGeneration = db?.bumpGeneration?.() ?? tileGeneration + 1;
  return true;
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
  /*
   * `_gid` 永远进瓦片。
   *
   * 点选和框选都靠它回查具体是哪一行 —— 用属性组合会撞车（实测 106 个选中
   * 导出成 514 行）。它只有 4-8 字节，带上是值得的。
   */
  wanted.add("_gid");
  if (style?.field) wanted.add(style.field);
  if (style?.sizeBy?.field) wanted.add(style.sizeBy.field);
  if (style?.labelField) wanted.add(style.labelField);
  // 类别着色要把值带过来比对
  if (style?.mode === "categorized" && style.field) wanted.add(style.field);
  /*
   * 过滤字段也必须在瓦片里 —— `["get", field]` 拿到 null 的要素会被 filter
   * 判为不匹配，于是整层什么都不显示，而 `getStyle()` 看起来一切正常。
   * 这种「条件对、数据没带」的静默失败这个项目踩过好几次了。
   */
  if (layer.filter?.field) wanted.add(layer.filter.field);

  /*
   * 没有任何样式字段时，仍然带前几列。
   *
   * 只带「着色用的列」会让单色图层的瓦片完全没有属性 —— 悬停提示是空的、
   * 点选只能得到一个空对象、Agent 也读不到。而单色恰恰是最常见的状态。
   *
   * 取前 6 列是个折中：够让人认出「这是什么」，又不至于把宽表塞满每个瓦片。
   *
   * **判断条件不能是 `wanted.size === 0`。** `_gid` 上面已经加进去了，size
   * 至少是 1，于是这段从来不会执行 —— 表现是悬停提示里只有一行
   * `_gid 8510`，看不出这个要素是什么。要问的是「除了 `_gid` 还有别的吗」。
   */
  const hasStyleColumns = [...wanted].some((column) => column !== "_gid");
  if (!hasStyleColumns) {
    for (const column of (layer.columns ?? []).slice(0, 6)) {
      if (column === layer.geomColumn) continue;
      wanted.add(column);
    }
  }
  return [...wanted].filter(Boolean);
}

/**
 * 给分析参数补上目标图层的几何列名。
 *
 * 空间连接要引用另一个图层的几何列，而那个列名不一定是 `geom` —— Overture
 * 导出的就叫 `geometry`。SQL 里查不到元数据，所以在进 SQL 之前从目录里查出来。
 */
function withOtherGeom(params, outTable) {
  const other = params?.other ? catalog.find((layer) => layer.table === params.other) : null;
  return { ...(params ?? {}), otherGeom: other?.geomColumn ?? "geom", outTable };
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
      toolkit: "gis",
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
      toolkit: "gis",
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
            geomType: result.geomType,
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
      label: "Read or style a layer",
      toolkit: "gis",
      description: [
        "读或改图层。**不传 id 就返回当前所有图层和用户选中的要素** —— 想知道现在是什么状态，先调这个。",
        "改单个属性：传 id + label / color / opacity / visible / remove。",
        "按字段上色：传 id + field + mode（graduated 分级 / categorized 分类 / ramp 渐变），会自动算分级或取分类值；ramp 可选 blue/green/orange/purple/teal/gray 或 redBlue/purpleGreen/orangePurple（发散），分类用 vivid/pastel/dark/earth。",
        "不要自己算颜色写 style —— 这里已经做了，而且会按色板限制分类数量。",
      ].join(" "),
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "图层 id（等于表名）。省略则只读不写。" },
          label: { type: "string" },
          color: { type: "string", description: "十六进制颜色，例如 #2f7ed8" },
          opacity: { type: "number" },
          visible: { type: "boolean" },
          remove: { type: "boolean", description: "从界面上移除，数据留着" },
          field: { type: "string", description: "按这个字段上色" },
          mode: {
            type: "string",
            enum: ["graduated", "categorized", "ramp", "single"],
            description: "上色方式。single 回到单色。",
          },
          classes: { type: "number", description: "分级档数，默认 5" },
          method: {
            type: "string",
            enum: ["quantile", "equal"],
            description: "分级方法，默认分位数（偏态数据更准）",
          },
          ramp: { type: "string", description: "色带名，见 description" },
        },
        required: [],
      },
      execute: withPush(async ({ id, label, color, opacity, visible, remove, field, mode, classes, method, ramp }) => {
        /*
         * 不传 id = 纯读。
         *
         * 这是 Agent 最缺的一项：它以前只能写、不能读，所以每次都得先猜
         * 「现在有几层、叫什么、用户选中了什么」。让人说「把选中的导出」时它
         * 只能反问，因为它手里没有这个信息。
         */
        if (!id) {
          return { text: describeCurrentState(), details: { layers: catalog.length } };
        }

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

        /*
         * 按字段上色。
         *
         * 这一段以前不存在 —— Agent 想「按 category 分类着色」只能去写
         * `gis code`，用几十行 JS 手搓色板（实测跑 16 步、46 秒，还把 462 个
         * 类别全塞进去）。内置能力就该覆盖这种最常见的诉求。
         *
         * 断点和分类都交给库里算，跟界面走的是同一套 —— 免得两边算出不同的档。
         */
        if (field && mode && mode !== "single") {
          if (mode === "categorized") {
            const rows = await db.query(
              `SELECT ${quoteIdent(field)} AS v, count(*) AS n FROM ${quoteIdent(layer.table)} GROUP BY 1 ORDER BY n DESC LIMIT 12`,
            );
            const categories = categorize(rows.map((r) => ({ v: r.v })), "v", 12, ramp);
            layer.style = {
              ...(layer.style ?? defaultStyle(color ?? layer.color)),
              mode: "categorized",
              field,
              categories: capCategories(categories),
              ramp: ramp ?? "vivid",
            };
          } else {
            const result = await computeStyleBreaks(layer.table, field, classes ?? 5, method ?? "quantile");
            layer.style = {
              ...(layer.style ?? defaultStyle(color ?? layer.color)),
              mode,
              field,
              breaks: result.breaks,
              ramp: ramp ?? "blue",
            };
          }
          tiles.invalidateLayer(layer.id);
          const how =
            mode === "categorized"
              ? `分类着色（${(layer.style.categories ?? []).length} 类）`
              : `${mode === "ramp" ? "连续渐变" : `分级 ${(layer.style.breaks ?? []).length} 档`}`;
          return {
            text: `已把 ${id} 按 ${field} ${how}`,
            details: { mode, field, ramp: layer.style.ramp },
          };
        }
        if (mode === "single") {
          layer.style = { ...(layer.style ?? defaultStyle(layer.color)), mode: "single", field: null };
          tiles.invalidateLayer(layer.id);
          return { text: `已把 ${id} 改回单色` };
        }

        return { text: `已更新图层 ${id}` };
      }),
    },
    {
      name: "gis_view",
      label: "Move the map",
      toolkit: "gis",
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
      toolkit: "gis",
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
  {
      name: "gis_selection",
      label: "Read or clear the selection",
      toolkit: "gis",
      description:
        "读当前选中的要素，或者清空。人在界面上点选/框选的东西会出现在这里 —— " +
        "「对选中的这些做点什么」时先调它拿属性。op 默认 read。",
      parameters: {
        type: "object",
        properties: {
          op: { type: "string", description: "read | clear" },
        },
      },
      execute: async ({ op }) => {
        if (op === "clear") {
          selection = null;
          await pushState("selection");
          return { text: "已清空选中" };
        }
        if (!selection?.total) return { text: "当前没有选中的要素" };
        const lines = [`共选中 ${selection.total} 个要素：`];
        for (const [layerId, entry] of Object.entries(selection.layers)) {
          const layer = catalog.find((candidate) => candidate.id === layerId);
          lines.push(`\n${layer?.label ?? layerId}（${entry.count} 个）：`);
          for (const feature of entry.features.slice(0, 10)) {
            lines.push(`- ${JSON.stringify(feature)}`);
          }
          if (entry.count > 10) lines.push(`  …还有 ${entry.count - 10} 个`);
        }
        return { text: lines.join("\n"), details: selection };
      },
    },
    {
      name: "gis_analyze",
      label: "Spatial analysis",
      toolkit: "gis",
      description: [
        "对图层做空间分析，结果会变成一张新表和一个新图层，原始数据不动。",
        `可用操作：${OPERATIONS.map((op) => `${op.id}(${op.hint})`).join("；")}。`,
        "intersect 和 clip 需要 other 参数（另一个图层的表名）；dissolve 需要 field；",
        "buffer 和 clusters 需要 distance（米）；grid 需要 zoom。",
      ].join(""),
      parameters: {
        type: "object",
        properties: {
          table: { type: "string", description: "源图层的表名" },
          op: { type: "string", description: OPERATIONS.map((o) => o.id).join(" | ") },
          params: {
            type: "object",
            description: "操作参数，例如 { distance: 1000 } 或 { other: 'zones' }",
          },
        },
        required: ["table", "op"],
      },
      execute: withPush(async ({ table, op, params }) => {
        if (!db?.ready) return { text: "数据库未就绪" };
        const layer = catalog.find((l) => l.table === table);
        if (!layer?.geomColumn) return { text: `${table} 没有几何列，做不了空间分析` };
        const definition = OPERATIONS.find((candidate) => candidate.id === op);
        if (!definition) {
          return { text: `未知操作 ${op}。可用：${OPERATIONS.map((o) => o.id).join(", ")}` };
        }
        const outTable = resultTable(table, op);
        await db.query(
          analyzeSql(op, { table, geomColumn: layer.geomColumn }, withOtherGeom(params, outTable)),
        );
        const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(outTable)}`);
        const rowCount = Number(counted[0]?.n ?? 0);
        if (rowCount === 0) {
          await db.query(`DROP TABLE IF EXISTS ${quoteIdent(outTable)}`);
          return { text: "分析结果为空 —— 检查参数或图层范围" };
        }
        const label = `${layer.label} · ${definition.label}`;
        const existing = catalog.find((l) => l.table === outTable);
        if (existing) {
          existing.rowCount = rowCount;
          existing.label = label;
          invalidateLayer(existing.id);
        } else {
          catalog.push({
            id: outTable,
            table: outTable,
            label,
            geomColumn: layer.geomColumn,
            visible: true,
            color: pickColor(catalog.length),
            opacity: 1,
            version: 1,
            style: defaultStyle(pickColor(catalog.length)),
          });
        }
        return {
          text: `${definition.label}完成，生成 ${rowCount} 行，表名 ${outTable}，已加到图层列表`,
          details: { table: outTable, rowCount, op },
        };
      }),
    },
    {
      name: "gis_code",
      label: "Run GIS script",
      toolkit: "gis",
      description: [
        "跑一段 JavaScript 直接操作整个工作台 —— 查数据、做分析、控地图。",
        "",
        "**什么时候用它而不是别的工具**：任务需要多步、中间有循环、或者要拿中间结果再算。",
        "比如「找出咖啡店最多的 5 个街区，逐个飞过去看一眼」—— 走 gis_sql / gis_view",
        "要来回五六轮，这里一段脚本就完事，中间结果也不用搬回对话。",
        "单步任务（就查一个数、就看一眼某处）用对应的单步工具更直接。",
        "",
        "脚本是 async 的，直接 await。可用对象：",
        "- `gis.sql(text)` → 行数组；`gis.sqlOne(text)` → 第一行",
        "- `gis.tables()` / `gis.count(table?)` / `gis.snapshot()`",
        "- `gis.analyze(table, op, params)` → 结果表名（op 见 gis_analyze）",
        "- `gis.toTable(name, sql)` → 把查询结果存成表",
        "- `gis.map.flyTo(lng, lat, zoom)` / `jumpTo` / `fitBounds([w,s,e,n])` / `view()`",
        "- `gis.map.setVisible(layerId, bool)` / `setStyle(layerId, patch)` / `screenshot()`",
        "- `gis.log(...)` → 输出随结果返回给你",
        "",
        "`return` 的值会原样回来。例：",
        "```js",
        "const rows = await gis.sql(`SELECT name_1 d, count(*) n FROM demo_places_spatialjoin",
        "  WHERE category='coffee_shop' GROUP BY 1 ORDER BY 2 DESC LIMIT 5`);",
        "for (const r of rows) {",
        "  const pt = await gis.sqlOne(`SELECT ST_X(g) x, ST_Y(g) y FROM (SELECT ST_Centroid(geometry) g",
        "    FROM demo_districts WHERE name='${r.d}')`);",
        "  if (pt) await gis.map.flyTo(pt.x, pt.y, 13);",
        "}",
        "return rows;",
        "```",
      ].join("\n"),
      parameters: {
        type: "object",
        properties: {
          source: { type: "string", description: "脚本正文。可以 await，可以 return。" },
        },
        required: ["source"],
      },
      execute: withPush(async ({ source }) => {
        if (!db?.ready) return { text: "数据库未就绪" };
        const result = await runScript(source, {
          query: (sql) => db.query(sql),
          state: () => buildState(),
          map: (action, args) => callMap(action, args),
          exportTable: async ({ sql, table }) => {
            const name = String(table).trim();
            if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("表名只能用小写字母、数字和下划线");
            await db.query(`CREATE OR REPLACE TABLE ${quoteIdent(name)} AS ${sql}`);
            const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
            return { table: name, rowCount: Number(counted[0]?.n ?? 0) };
          },
          runAnalysis: async ({ table, op, params }) => {
            const layer = catalog.find((l) => l.table === table);
            if (!layer?.geomColumn) throw new Error(`表 ${table} 没有几何列`);
            const definition = OPERATIONS.find((candidate) => candidate.id === op);
            if (!definition) throw new Error(`未知的操作: ${op}`);
            const outTable = resultTable(table, op);
            await db.query(analyzeSql(op, { table, geomColumn: layer.geomColumn }, withOtherGeom(params, outTable)));
            const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(outTable)}`);
            return { table: outTable, rowCount: Number(counted[0]?.n ?? 0) };
          },
          importFile: async ({ path, table, label }) => {
            const result = await importFile(db, { path, table, label });
            return { table, rowCount: result.rowCount };
          },
        });
        if (!result.ok) {
          return { text: `脚本出错：\n${result.error}`, details: { logs: result.logs } };
        }
        const lines = [];
        if (result.logs.length) lines.push(...result.logs);
        if (result.value !== null && result.value !== undefined) {
          lines.push(`返回：${JSON.stringify(result.value).slice(0, 2000)}`);
        }
        return {
          text: lines.join("\n") || "执行完成（没有输出）",
          details: { value: result.value, logs: result.logs },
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

/* ---------------------------------------------------------------- 示例数据 */

/**
 * 随包分发的示例数据。
 *
 * 从 Overture Maps 取的北京一块（116.10–116.75E / 39.65–40.15N，
 * release 2026-11-18.0），转成 GeoParquet。
 *
 * **第一次打开这个面板看到的应该是一张有内容的地图。** 「数据进来之后长什么样」
 * 是这个插件最想让人看见的东西，而把它藏在「导入一个 GeoJSON」之后，等于把最强
 * 的第一印象收起来了。空状态里写再多引导，也不如直接摆一份能点的数据。
 *
 * 每份都配好一个「一眼能看懂」的样式，不是扔进去一堆同色几何。
 */
const DEMO_DATASETS = [
  {
    table: "demo_places",
    file: "places.parquet",
    label: "北京 · 兴趣点",
    style: (color) => ({
      ...defaultStyle(color),
      // 洋红和建筑的紫色太近，换成暖橙 —— 在浅色底图和紫色建筑上都跳得出来
      color: "#e8590c",
      render: "auto",
      /*
       * 1.2 万个点：透明度要压得够低。
       *
       * 0.42 在城区还是叠成实心 —— 一个像素上落十几个点，叠几层就满了，
       * 于是整片橙色，看不出哪里密哪里疏。0.3 加上 zoom 12.4，能看出
       * 「这儿一片、那儿空着」的分布形状。
       */
      opacity: 0.3,
    }),
  },
  {
    table: "demo_roads",
    file: "roads.parquet",
    label: "北京 · 路网",
    /*
     * 默认隐藏。
     *
     * 14.5 万条线在 zoom 9 铺满整个画面，把 POI 全盖住 —— 第一眼看到的是
     * 一张深灰色的网，看不出「这里有 1.2 万个兴趣点」。路网是分析用的底料，
     * 不是第一眼该看的东西。
     */
    visible: false,
    /*
       * 路网的默认观感。
       *
       * 颜色别太深、透明度别太高 —— 2 万条线铺在底图上，深色会糊成一片，
       * 把底图自己的水路、绿地、地名全压掉。要的是「叠加上去还能看见底下的
       * 城市」，不是「一层铁板盖住地图」。
       *
       * 等级区分由 MapLibre 的 line-width 表达式负责（见 MapView），这里只管
       * 整体色调。
       */
      style: (color) => ({ ...defaultStyle(color), color: "#5b6570", opacity: 0.6 }),
  },
  {
    table: "demo_buildings",
    file: "buildings.parquet",
    label: "北京 · 建筑",
    // 同上：3 万个面在低 zoom 连成一片，先藏起来。
    visible: false,
    style: (color) => ({
      ...defaultStyle(color),
      color: "#8a6bd1",
      opacity: 0.85,
      render: "extrude",
      heightBy: "height",
      heightScale: 1,
    }),
  },
  {
    table: "demo_districts",
    file: "districts.parquet",
    label: "北京 · 街区",
    style: (color) => ({ ...defaultStyle(color), color: "#2aa3b8", opacity: 0.5 }),
  },
];

/**
 * 把示例数据导进库并接成图层。
 *
 * 幂等：目录里已经有这张表且行数已知就跳过。启动时自动走这条路径，而人可能
 * 已经在这张表上跑过分析、改过样式、甚至改过名 —— 重新导入会把表覆盖掉，
 * 目录还指着旧 id，图层就静默变空了。
 *
 * `ctx` 参数化是为了能在 activate 之外复用（`demo.load` 这个 RPC 也走它）。
 */
async function loadDemoData(ctx) {
  if (!db?.ready) throw new Error("数据库未就绪");
  const dir = join(ctx.dir, "demo");
  const loaded = [];

  for (const dataset of DEMO_DATASETS) {
    const path = join(dir, dataset.file);
    if (!existsSync(path)) {
      log("warn", `示例数据缺失: ${path}`);
      continue;
    }

    const existing = catalog.find((l) => l.table === dataset.table);
    if (existing?.rowCount) {
      /* 已经导过 —— 把预设补回去（label / 样式 / 颜色），见 applyDemoPresets。 */
      applyDemoPresets([existing]);
      loaded.push({ table: dataset.table, rowCount: existing.rowCount, skipped: true });
      continue;
    }

    try {
      const result = await importFile(db, { path, table: dataset.table, label: dataset.label });
      /*
       * 颜色以**预设样式**为准，不是调色板。
       *
       * 以前这里先 `pickColor()` 取一个（路网拿到橙色），再传给
       * `dataset.style(color)` —— 但预设里把颜色硬编码成灰蓝，于是
       * `layer.style.color` 是灰蓝、`layer.color` 是橙色，列表里的色块和
       * 图上画的对不上。现在只认预设给的那个。
       */
      const demoStyle = dataset.style(pickColor(catalog.length));
      const color = demoStyle.color;
      if (existing) {
        Object.assign(existing, {
          rowCount: result.rowCount,
          geomColumn: result.geomColumn,
          geomType: result.geomType,
          columns: result.columns ?? existing.columns,
        });
        invalidateLayer(existing.id);
      } else {
        catalog.push({
          id: dataset.table,
          table: dataset.table,
          sourceId: dataset.table,
          label: dataset.label,
          geomColumn: result.geomColumn,
          geomType: result.geomType,
          columns: result.columns ?? [],
          // 每份数据自己说该不该一开始就显示（路网和建筑默认收起）。
          visible: dataset.visible !== false,
          color,
          opacity: 1,
          version: 1,
          style: demoStyle,
        });
      }
      /*
       * 示例数据的出处写清楚。
       *
       * 它是随插件分发的一份固定数据，不是用户导入的 —— 列表里写
       * 「示例 · Overture 2026-11-18.0」比写个文件名有用。
       */
      sourceMeta.set(dataset.table, {
        origin: `示例 · ${dataset.file}`,
        importedAt: new Date().toISOString(),
      });
      loaded.push({ table: dataset.table, rowCount: result.rowCount });
    } catch (error) {
      log("warn", `导入 ${dataset.file} 失败: ${error.message}`);
    }
  }

  if (loaded.some((item) => !item.skipped)) await persistStore();

  /*
   * 把人送到数据跟前。
   *
   * 示例数据是北京一块，而默认视口是 zoom 3.5 的全球视角 —— 加载完还停在
   * 那里，看到的是「中国地图上一小撮点」，等于数据白铺了。
   *
   * 只在**真的新导入了一份**时才动视口：用户主动点「加载示例数据」时他在看
   * 什么不一定，强行挪走视野不太好；但启动时自动铺数据这种情况，他还没看过
   * 任何东西，直接落在北京是最合理的起点。
   */
  const imported = loaded.filter((item) => !item.skipped);
  if (imported.length > 0) {
    /*
     * zoom 11.2 是「整个北京都在画面里」，1.2 万个点铺进去就是一片橙雾。
     * 12.4 稍微近一点，能看出路网和几个商圈的形状，又不至于只剩几个点。
     */
    viewport = { center: [116.4, 39.92], zoom: 12.4, pitch: 0, bearing: 0 };
  }

  await pushState("demo");
  return { loaded };
}

/**
 * 启动时把视口对准数据。
 *
 * 库里已经有表、但视口还是默认的 zoom 3.5 —— 那是全球视角，数据再多也只是一小撮，
 * 看着像「什么都没加载出来」。用过一次之后重开，应该直接看到自己的数据。
 *
 * 只在**视口还是默认值**时动。判断方式是 `viewport.center` 还是那个初始的
 * [116.4, 39.9] 且 zoom 还是 3.5 —— 用户挪过地图就把真实值同步回来了，
 * 那时不该再动，否则「我上次明明在看这一片」会被强行拉走。
 *
 * 用 `ST_Extent` 拿所有可见图层的合并外框，再换算成 MapLibre 的
 * center + zoom。
 */
async function fitViewportToData() {
  if (!db?.ready || !viewportIsUntouched(viewport)) return;

  /*
   * 用**点图层**的范围当基准。
   *
   * 所有图层的并集不行：街区面会伸到 117.25E（比 POI 的 116.74 多出半个经度），
   * 把范围撑大之后 fit 出来是 zoom 8.4 —— 那个距离上路网糊成一片深色块，
   * 1.2 万个点也挤成一坨，什么结构都看不出。
   *
   * 点和线才是「数据在哪」的可靠信号，面往往有自己的行政边界延伸。
   * 没有点图层时再退回全部。
   */
  const visible = catalog.filter((layer) => layer.visible && layer.geomColumn);
  if (visible.length === 0) return;

  /*
   * 按几何类型分组，点优先、其次线、最后面。查 `ST_GeometryType` 而不是靠
   * label 猜 —— label 是用户可改的显示名，不是数据事实。
   */
  const byKind = { POINT: [], LINESTRING: [], POLYGON: [] };
  for (const layer of visible) {
    try {
      const rows = await db.query(
        `SELECT DISTINCT ST_GeometryType(${quoteIdent(layer.geomColumn)}) AS kind
         FROM ${quoteIdent(layer.table)} LIMIT 8`,
      );
      for (const row of rows) {
        const kind = String(row.kind ?? "").toUpperCase();
        const bucket = kind.startsWith("POINT") || kind.startsWith("MULTIPOINT")
          ? "POINT"
          : kind.startsWith("LINE") || kind.startsWith("MULTILINE")
            ? "LINESTRING"
            : "POLYGON";
        byKind[bucket]?.push(layer);
        break; // 一张表只归一类，看第一个就够了
      }
    } catch {
      /* 查不到类型就跳过这张表 */
    }
  }
  const targets =
    byKind.POINT.length > 0 ? byKind.POINT : byKind.LINESTRING.length > 0 ? byKind.LINESTRING : byKind.POLYGON;
  if (targets.length === 0) return;

  let box = null;
  for (const layer of targets) {
    try {
      /*
       * 用 min/max 而不是 `ST_Extent`。
       *
       * 这个版本的 `ST_Extent` **不是聚合函数** —— 它对每一行返回一个 bbox，
       * 于是 12680 行的表返回 12680 行结果，全部涌进 stdout 解析器，
       * 直接把栈撑爆（`RangeError: Maximum call stack size exceeded`，
       * 而且整个插件变成 error 状态）。
       */
      const rows = await db.query(
        `SELECT min(ST_XMin(g)) AS x0, min(ST_YMin(g)) AS y0,
                max(ST_XMax(g)) AS x1, max(ST_YMax(g)) AS y1
         FROM (SELECT ST_Transform(${quoteIdent(layer.geomColumn)}, 'EPSG:3857', 'EPSG:4326') AS g
               FROM ${quoteIdent(layer.table)})`,
      );
      const row = rows[0];
      if (!row || row.x0 === null) continue;
      box = box
        ? [
            Math.min(box[0], row.x0),
            Math.min(box[1], row.y0),
            Math.max(box[2], row.x1),
            Math.max(box[3], row.y1),
          ]
        : [row.x0, row.y0, row.x1, row.y1];
    } catch (error) {
      log("warn", `算 ${layer.table} 外框失败: ${error.message}`);
    }
  }
  if (!box) return;

  /*
   * 外框 → center + zoom。
   *
   * MapLibre 的 zoom 是「256px 瓦片铺满世界」的对数刻度：zoom 0 整个世界 256px。
   * 想让宽 lonSpan 度、高 latSpan 度都装进 PANEL_W×PANEL_H，取两个方向里
   * 更受限的那个。面板只有 ~317×834，所以横向通常才是瓶颈。
   */
  const [x0, y0, x1, y1] = box;
  const center = [(x0 + x1) / 2, (y0 + y1) / 2];
  const lonSpan = Math.max(x1 - x0, 1e-6);
  const latSpan = Math.max(y1 - y0, 1e-6);
  // 面板尺寸按实际给一个保守值 —— 只是开机第一眼，不用精确到像素。
  const PANEL_W = 300;
  const PANEL_H = 620;
  const zoomX = Math.log2((360 / lonSpan) * (PANEL_W / 256));
  const zoomY =
    Math.log2(
      (360 / latSpan) *
        (PANEL_H / 256) *
        Math.cos((center[1] * Math.PI) / 180),
    ) - 0.15;
  /*
   * 下限 8.6。
   *
   * 全 bbox fit 出来常是 8.4 左右（街区面会伸出去到 117.25E，把范围撑得很大），
   * 那个距离上 1.2 万个点已经糊成一片，看不出任何结构。
   * 宁可裁掉最外圈一点，也要让人第一眼看到「这些点是有分布的」。
   */
  const zoom = Math.max(8.6, Math.min(16, Math.min(zoomX, zoomY)));

  viewport = { center, zoom, pitch: 0, bearing: 0 };
  log("info", `视口对准数据: [${center.map((n) => n.toFixed(4)).join(", ")}] zoom ${zoom.toFixed(2)}`);
}

/**
 * 按示例数据的预设顺序重排图层。
 *
 * 数组顺序就是绘制顺序（后面的盖前面的），而 `readTables` 给的是表名字母序。
 * 于是重开之后建筑面（`demo_buildings`）排到了 POI（`demo_places`）前面 ——
 * 整块洋红，什么都看不见。
 *
 * 只调整「在预设列表里、且位置就该如此」的那些；用户自己导入的表按原相对
 * 位置保留在末尾，不被打乱。
 */
function sortByPreset(layers) {
  const rank = new Map(DEMO_DATASETS.map((dataset, index) => [dataset.table, index]));
  return [...layers].sort((a, b) => {
    const ra = rank.get(a.table);
    const rb = rank.get(b.table);
    // 两个都是示例表：按预设排。只有一个：示例表在前。都不是：保持原顺序。
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return 0;
  });
}

/**
 * 把示例数据的预设补回图层上。
 *
 * `activate` 先跑 `mergeCatalog(readTables(db), catalog)`，而那时内存里的
 * catalog 是空的（刚启动）—— `saved.label`、`saved.style` 全拿不到，
 * 于是 label 回落到表名、样式回落到单色、颜色回落到调色板第一个。
 * 表现是重开之后图层面板里写着 `demo_places` 而不是「北京 · 兴趣点」，
 * 地图上四个图层一色。
 *
 * 只在用户没改过的时候补。判据：
 * - label 还是表名 → 没改过
 * - style.mode === "single" → 没改过（预设里 POI 是 auto、建筑是 extrude）
 *
 * ---
 *
 * 分类着色的数量上限。
 *
 * 色板有 10 个颜色，超过 10 类就开始循环 —— 两个毫不相干的类别拿到同一个
 * 颜色，人看了会以为它们是一类。**分类超过 10 个就该换个字段，或者用分级。**
 *
 * 但用户（尤其是 Agent）不一定知道这一点，会直接把 462 个类别塞进来。
 * 所以这里兜住：保留频次最高的 N 个，其余合并成「其他」。
 *
 * 阈值 12 而不是 10：留两个余量，让「第 11、12 类」还能有自己的颜色，
 * 而不是一到 11 就突然出现一大块「其他」。
 *
 * 原来的数据不动 —— `count` 是频次，用来排序；合并后的「其他」把它们的
 * 频次加起来，图例里能看出它占多少。
 *
 * ---
 *
 * 算某个字段的分级断点。
 *
 * 界面（`style.breaks` RPC）和 Agent 工具（`gis_layer` 传 field+mode）共用
 * 这一份 —— 两边各算一遍迟早会算出不同的档，而人看到的和 Agent 说的不一致
 * 是最难查的那种不一致。
 *
 * 取 5 万个样本而不是全表：断点是统计量，5 万足够稳，而 1.4 万行的路网全扫
 * 一次要几十毫秒，攒起来很可观。
 */
async function computeStyleBreaks(table, field, classes = 5, method = "quantile") {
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
}

/**
 * 一句话说清「现在是什么状态」—— 给 Agent 的只读入口。
 *
 * Agent 以前只能写、不能读，所以每次都得先猜「现在有几层、哪层开着、用户
 * 选中了什么」。人说「把选中的这些导出」，它只能反问。
 *
 * 写成人能读的样子，不是 JSON：模型读文字比读嵌套对象准得多，而且这段也
 * 会进上下文窗口，省一个 token 是一个。
 */
function describeCurrentState() {
  if (catalog.length === 0) return "当前没有任何图层。";

  const lines = [`当前有 ${catalog.length} 个图层：`];
  for (const layer of catalog) {
    const style = layer.style ?? {};
    const how =
      style.mode === "categorized"
        ? `分类着色 · ${style.field ?? "?"}（${(style.categories ?? []).length} 类）`
        : style.mode === "graduated"
          ? `分级 · ${style.field ?? "?"}（${(style.breaks ?? []).length} 档）`
          : style.mode === "ramp"
            ? `渐变 · ${style.field ?? "?"}`
            : style.render === "heatmap"
              ? "热力图"
              : style.render === "extrude"
                ? `3D 拉伸 · ${style.heightBy ?? "统一高度"}`
                : "单色";
    lines.push(
      `- ${layer.id}（${layer.label}）· ${layer.table} · ${layer.rowCount ?? 0} 行 · ${how}${layer.visible ? "" : " · 当前隐藏"}`,
    );
  }

  const [lon, lat] = viewport.center ?? [0, 0];
  lines.push(`视口：${lon.toFixed(4)}, ${lat.toFixed(4)} · 缩放 ${viewport.zoom.toFixed(2)}`);

  if (selection?.total > 0) {
    const groups = Object.entries(selection.layers ?? {})
      .filter(([, group]) => (group?.ids?.length ?? 0) > 0)
      .map(([layerId, group]) => {
        const layer = catalog.find((l) => l.id === layerId);
        return `${layer?.label ?? layerId}（表 ${layer?.table ?? layerId}）${group.ids.length} 个`;
      });
    lines.push(`用户选中了 ${selection.total} 个要素：${groups.join("；")}`);
  } else {
    lines.push("用户当前没有选中要素。");
  }
  return lines.join("\n");
}

function capCategories(categories) {
  const MAX = 12;
  if (categories.length <= MAX) return categories;

  // 按频次降序（调用方可能没排）。
  const sorted = [...categories].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const kept = sorted.slice(0, MAX - 1);
  const rest = sorted.slice(MAX - 1);
  const restCount = rest.reduce((sum, cat) => sum + (cat.count ?? 0), 0);

  return [
    ...kept,
    {
      // 「其他」用一个中性灰 —— 它不是一个真实类别，不该抢注意力。
      value: `其他（${rest.length} 类）`,
      count: restCount,
      color: "#8b95a1",
      // 标记成合并项，图例可以据此不显示为正常类别。
      merged: true,
    },
  ];
}

function applyDemoPresets(layers) {
  for (const layer of layers) {
    const preset = DEMO_DATASETS.find((dataset) => dataset.table === layer.table);
    if (!preset) continue;
    if (!layer.label || layer.label === layer.table) layer.label = preset.label;
    /*
     * 可见性只在「样式也没动过」时补 —— 说明这个图层从来没被调过。
     * 用户手动开过路网（`visible: true`），下次启动不该又给关回去。
     */
    if (preset.visible === false && (!layer.style || layer.style.mode === "single")) {
      layer.visible = false;
    }
    if (!layer.style || layer.style.mode === "single") {
      const style = preset.style(layer.color ?? pickColor(0));
      /*
       * 预设的色调优先。
       *
       * 但**用户自己选过颜色**时要让位 —— 判据是「颜色跟当初自动给的不一样」。
       * `applyDemoPresets` 每条路径都会走到这里，如果每次都用预设覆盖，
       * 用户改的颜色下次启动就没了。
       *
       * 这里用 `style.color` 兜底：预设说该是什么色就是什么色（路网灰蓝、
       * 建筑紫）。想改的人去样式面板改，那会把 `style.mode` 变成 non-single
       * 或者改写的 `layer.color` —— 那时会被上面的 `mode === "single"` 挡住。
       */
      layer.style = style;
      layer.color = style.color;
    }
  }
  return layers;
}

/** 视口还是开机时那个全球视角吗（用户没动过）。 */
function viewportIsUntouched(current) {
  return (
    current.zoom <= 3.6 &&
    Math.abs(current.center[0] - 116.4) < 0.5 &&
    Math.abs(current.center[1] - 39.9) < 0.5
  );
}

/* ---------------------------------------------------------------- 生命周期 */

export async function activate(ctx) {
  ctxRef = ctx;

  // `settings.get()` 返回整份配置对象，不是 get(key)。
  const settings = (await ctx.settings?.get?.().catch(() => ({}))) ?? {};
  /*
   * 底图。
   *
   * 原来只从 settings 读一次，界面上没有任何入口 —— 想换个底图只能去改配置。
   * 而底图恰好是「同一份数据好看难看」的最大变量：深色底图上看橙色 POI 很跳，
   * 浅灰底图上就糊成一片。专业平台都让人随时切。
   *
   * 状态放这里（不是每次从 settings 读），因为切换之后要立刻生效并记住。
   */
  currentBasemap = settings.basemap || BASEMAP_PRESETS[0].url;
  const maxTiles = Number(settings.maxTiles ?? 512);
  tiles.max = Number.isFinite(maxTiles) && maxTiles > 0 ? maxTiles : 512;

  // 出处（原始文件、导入时间）先从 store 读回来，下面组装数据源时要用。
  await loadStore();
  /*
   * store 里记的底图优先于 settings。
   *
   * settings 是插件的**配置**（用户选的默认值），store 是**上一次会话的
   * 实际状态**。切过底图之后，重开应该回到上次那个，而不是配置里的默认 ——
   * 否则「我明明切成深色了，一重开又变回来」。
   */
  if (restoredBasemap) currentBasemap = restoredBasemap;

  const dbPath = workspaceDbPath(ctx.cwd ?? process.cwd());
  db = new DuckDbProcess({ dbPath, log: (level, message) => log(level, message) });
  try {
    await db.start();
  } catch (error) {
    log("error", `启动失败: ${error.message}`);
    db = null;
  }

  /*
   * 首次进入：把库里已有的表接成图层，不用用户重新登记。
   * 库里一张表都没有时，直接把示例数据导进去 —— 见下面。
   */
  if (db?.ready) {
    let existingTables = [];
    try {
      existingTables = await readTables(db);
      catalog = dropRemoved(mergeCatalog(existingTables, catalog));
    } catch (error) {
      log("warn", `初次读目录失败: ${error.message}`);
    }

    /*
     * 空工作区自动铺示例数据。
     *
     * 判据是「库里没有任何表」，不是 `catalog.length === 0` —— catalog 是
     * 内存里的图层目录，别处清空过也会是 0，那时不该再往里灌数据。
     * `readTables` 查的才是库里的真实表。
     */
    if (existingTables.length === 0) {
      try {
        const result = await loadDemoData(ctx);
        if (result.loaded.length > 0) {
          log("info", `已自动加载示例数据: ${result.loaded.map((d) => d.table).join(", ")}`);
        }
      } catch (error) {
        // 加载失败不该让插件起不来 —— 用户还能自己导入。
        log("warn", `自动加载示例数据失败: ${error.message}`);
      }
    } else {
      /*
       * 顺序也补回来。
       *
       * `readTables` 按表名字母序返回，`mergeCatalog` 就照那个顺序建目录 ——
       * 于是重开之后图层顺序变成 buildings / districts / places / roads，
       * 建筑面压在最上面，把 POI 全盖住。
       *
       * 层级是有道理的：面在底、线在中、点在顶。预设里写的那个顺序就是它。
       */
      catalog = applyDemoPresets(sortByPreset(catalog));
      /*
       * 先把上次的图层状态套上。
       *
       * 顺序很重要：`applyDemoPresets` 会按预设重置样式（「没改过」的图层
       * 给回默认色），所以恢复必须发生在它**之后** —— 否则用户做的分类
       * 着色会被预设冲回单色。
       */
      catalog = applySavedLayers(catalog);
      /*
       * 只有在**没有恢复视口**时才自动 fit。
       *
       * `fitViewportToData()` 会把视口拉到「所有数据的外框」，那是首次打开
       * 该做的事。但如果上次退出时用户停在某个地方，那才是他要的视图 ——
       * 重开又跳回去等于每次都在重置他。
       */
      if (restoredViewport) {
        log("info", `恢复上次视口 zoom ${viewport.zoom.toFixed(2)}`);
      } else {
        await fitViewportToData();
      }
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
            () => {
              toolState.set(tool.name, { ok: true });
              log("info", `工具已注册: ${tool.name}`);
            },
            (error) => {
              toolState.set(tool.name, { ok: false, error: String(error?.message ?? error) });
              log("error", `注册工具 ${tool.name} 失败: ${error?.message ?? error}`);
            },
          );
        } else {
          toolState.set(tool.name, { ok: true });
          log("info", `工具已注册: ${tool.name}`);
        }
      } catch (error) {
        toolState.set(tool.name, { ok: false, error: error.message });
        log("error", `注册工具 ${tool.name} 失败: ${error.message}`);
      }
    }
  } else {
    /*
     * 记下来，而不是只写日志。
     *
     * 日志在插件 worker 里，用户和 Agent 都看不到。没有这条，症状是「插件看起来
     * 正常、地图也能用，但 Agent 说它没法调 GIS 工具」，而且无从查起。
     * `tools.status` 这个 RPC 就是给人和 Agent 查这件事的。
     */
    for (const tool of toolResults()) {
      toolState.set(tool.name, { ok: false, error: "宿主没有暴露 registerTool" });
    }
    log("warn", "宿主没有暴露 registerTool，Agent 暂时用不了这些工具");
  }

  /* ------------------------------------------------------------- rpc */

  ctx.rpc.handle("state", async () => ({ ...(await buildState()), basemap: currentBasemap }));

  /** 能选哪些底图。界面拿它渲染菜单，不要自己硬编码 URL。 */
  ctx.rpc.handle("basemap.presets", () => ({
    presets: BASEMAP_PRESETS.map(({ id, label, hint }) => ({ id, label, hint })),
    current: BASEMAP_PRESETS.find((preset) => preset.url === currentBasemap)?.id ?? null,
  }));

  /**
   * 换底图。
   *
   * 立刻推一次全量状态 —— `basemap` 在 state 里，面板那个「basemap 变了就
   * setStyle」的 effect 会重载样式。图层的 source / layer 会在新样式加载完后
   * 由那个 `styledata` 监听重新挂上去，所以这里不用管。
   */
  ctx.rpc.handle("basemap.set", async ({ id }) => {
    const preset = BASEMAP_PRESETS.find((candidate) => candidate.id === id);
    if (!preset) throw new Error(`没有这个底图: ${id}`);
    currentBasemap = preset.url;
    await pushState("basemap");
    return { id: preset.id };
  });

  /* ------------------------------------------------- 代码模式的地图通道 */

  ctx.rpc.handle("panel.hello", () => {
    mapSubscribed = true;
    return { ok: true, api: CODEMODE_API };
  });

  ctx.rpc.handle("panel.bye", () => {
    mapSubscribed = false;
    // 面板走了，正在等它的指令永远等不到 —— 全部拒掉，别让脚本挂死。
    for (const [callId, pending] of mapCalls) {
      pending.reject(new Error("地图面板已关闭"));
      mapCalls.delete(callId);
    }
    return { ok: true };
  });

  ctx.rpc.handle("map.result", ({ callId, value, error }) => {
    const pending = mapCalls.get(callId);
    if (!pending) return { ok: false, reason: "这条指令已经超时了" };
    mapCalls.delete(callId);
    if (error) pending.reject(new Error(String(error)));
    else pending.resolve(value);
    return { ok: true };
  });

  /**
   * 跑一段脚本。
   *
   * 信任级别和 `gis_sql` 相同 —— 能跑任意 SQL 的人本来就能做任何事，
   * 所以这里不假装沙箱。但**中间结果留在脚本里**，不用在对话里来回搬，
   * 这是它和「一堆单步工具调用」之间真正的差别。
   */
  ctx.rpc.handle("code.run", async ({ source }) => {
    if (!db?.ready) return { ok: false, error: "数据库未就绪", logs: [] };
    const result = await runScript(source, {
      query: (sql) => db.query(sql),
      state: () => buildState(),
      map: (action, args) => callMap(action, args),
      exportTable: async ({ sql, table }) => {
        const name = String(table).trim();
        if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("表名只能用小写字母、数字和下划线");
        await db.query(`CREATE OR REPLACE TABLE ${quoteIdent(name)} AS ${sql}`);
        const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
        const rowCount = Number(counted[0]?.n ?? 0);
        const existing = catalog.find((l) => l.table === name);
        if (existing) {
          existing.rowCount = rowCount;
          invalidateLayer(existing.id);
        } else {
          catalog.push({
            id: name,
            table: name,
            label: name,
            // 结果表可能是纯属性表（比如聚合成一张统计表），没有几何就不当空间图层用。
            geomColumn: (await db.query(
              `SELECT column_name FROM duckdb_columns() WHERE schema_name='main' AND table_name='${name.replace(/'/g, "''")}' AND data_type LIKE 'GEOMETRY%' LIMIT 1`,
            ))[0]?.column_name ?? null,
            visible: true,
            color: pickColor(catalog.length),
            opacity: 1,
            version: 1,
          });
        }
        await pushState("code");
        return { table: name, rowCount };
      },
      runAnalysis: async ({ table, op, params }) => {
        const layer = catalog.find((l) => l.table === table);
        if (!layer?.geomColumn) throw new Error(`表 ${table} 没有几何列`);
        const definition = OPERATIONS.find((candidate) => candidate.id === op);
        if (!definition) throw new Error(`未知的操作: ${op}`);
        const outTable = resultTable(table, op);
        const sql = analyzeSql(op, { table, geomColumn: layer.geomColumn }, withOtherGeom(params, outTable));
        await db.query(sql);
        const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(outTable)}`);
        const rowCount = Number(counted[0]?.n ?? 0);
        if (rowCount === 0) {
          await db.query(`DROP TABLE IF EXISTS ${quoteIdent(outTable)}`);
          throw new Error("分析结果是空的");
        }
        const label = `${layer.label} · ${definition.label}`;
        const existing = catalog.find((l) => l.table === outTable);
        if (existing) {
          existing.rowCount = rowCount;
          existing.label = label;
          invalidateLayer(existing.id);
        } else {
          catalog.push({
            id: outTable,
            table: outTable,
            label,
            geomColumn: layer.geomColumn,
            visible: false,
            color: pickColor(catalog.length),
            opacity: 1,
            version: 1,
            style: defaultStyle(pickColor(catalog.length)),
          });
        }
        await pushState("code");
        return { table: outTable, rowCount };
      },
      importFile: async ({ path, table, label }) => {
        const result = await importFile(db, { path, table, label });
        const existing = catalog.find((l) => l.table === table);
        if (existing) {
          existing.geomColumn = result.geomColumn ?? existing.geomColumn;
          existing.rowCount = result.rowCount;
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
        await pushState("code");
        return { table, rowCount: result.rowCount };
      },
    });
    await pushState("code");
    return result;
  });

  /** 代码模式的能力清单 —— 面板用它渲染帮助。 */
  ctx.rpc.handle("code.api", () => ({ api: CODEMODE_API }));

  /**
   * Agent 到底有没有这些工具。
   *
   * 注册是异步的，而且可能失败（宿主没暴露、名字不合法、Promise 被拒）。
   * 失败时插件照样 active、地图照样能用，只有 Agent 那边悄悄少了几个工具 ——
   * 从界面上完全看不出来。这个端点让「Agent 说它调不了 GIS」有据可查。
   */
  ctx.rpc.handle("tools.status", () => ({
    tools: toolResults().map((tool) => ({
      name: tool.name,
      ...(toolState.get(tool.name) ?? { ok: false, error: "还没有结果（注册可能仍在进行）" }),
    })),
  }));

  ctx.rpc.handle("tile", async ({ layerId, z, x, y }) => {
    if (!db?.ready) return null;
    const layer = catalog.find((l) => l.id === layerId);
    if (!layer?.geomColumn) return null;

    /*
     * z / x / y 必须是整数。
     *
     * `ST_TileEnvelope` 只接整数 —— 给它一个 `12.4` 会抛
     * `Binder Error: No function matches … ST_TileEnvelope(DECIMAL(3,1), …)`，
     * 而那一条失败就是整块瓦片没了。前端正常情况下传的是整数（URL 里
     * `{z}` 由 MapLibre 填），但一次手动调用或将来某个新调用方传了小数，
     * 表现就是「这一级整片空白」，而且错误只在插件日志里。
     *
     * 取整而不是拒绝：`floor` 跟 MapLibre 自己的语义一致（它按整数级取瓦片，
     * 小数部分靠放大显示）。宁可给一张粗一点的瓦片，也不要给空。
     */
    const tz = Math.floor(Number(z));
    const tx = Math.floor(Number(x));
    const ty = Math.floor(Number(y));
    if (!Number.isFinite(tz) || !Number.isFinite(tx) || !Number.isFinite(ty)) {
      log("warn", `瓦片坐标非法: ${layerId}/${z}/${x}/${y}`);
      return null;
    }
    z = tz;
    x = tx;
    y = ty;

    const key = tiles.key(layer.id, layer.version ?? 1, z, x, y);
    const cached = tiles.get(key);
    if (cached) return cached.toString("base64");

    try {
      const rows = await db.query(
        tileBinarySql(
          tileSql({
            table: layer.table,
            geomColumn: layer.geomColumn,
            geomType: layer.geomType,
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
        {
          generation: tileGeneration,
          /*
           * 瓦片用短超时，不是 120 秒。
           *
           * 一条瓦片查询卡住的话，`#drain` 是串行的 —— 排在后面的几十个瓦片
           * 全要等它两分钟。表现就是「放大之后图层不加载」，而地图本身还能动。
           *
           * 8 秒没出来就认输：宁可这一块瓦片空着（下次滚回来会重试），
           * 也不要让整张地图等着。
           *
           * `killOnTimeout: false` —— 瓦片是高频短查询，杀掉进程的代价
           * （打断用户 SQL、重读库、重放 WAL）远大于收益。让它跑完、结果丢掉。
           */
          timeoutMs: 8_000,
          killOnTimeout: false,
        },
      );
      const bytes = decodeTile(rows);
      if (bytes) tiles.set(key, bytes);
      return bytes ? bytes.toString("base64") : null;
    } catch (error) {
      /*
       * 作废要**明确告诉面板**，不能跟「这块真没数据」混成同一个 `null`。
       *
       * 之前两种都返回 `null`，面板一律翻成 0 字节的瓦片交给 MapLibre ——
       * 那等于说「这块就长这样」，它不会重试，那块地方就一直空着。
       *
       * 返回 `{ stale: true }` 让它抛错重试；真出错也一样重试（网络抖动、
       * 数据库临时占用都该重试，而不是画成空白骗人）。
       */
      if (error instanceof StaleTileError) return { stale: true };
      log("warn", `出瓦片失败 ${layerId}/${z}/${x}/${y}: ${error.message}`);
      throw error;
    }
  });

  /**
   * 把视口移到某个位置，或者某块范围。
   *
   * 跟 `viewport` 的区别：那个是「视口变成这样」（谁改都行），这个是
   * 「去这里看看」—— 界面点表格一行、点数据的「定位」时用。
   *
   * 两种调用方式：
   *   `{ lng, lat, zoom }`        移到一点
   *   `{ bounds: [w, s, e, n] }`  装下一块范围
   *
   * bounds 这条是给「缩放到这份数据」用的 —— 刚导入的数据不知道在哪，
   * 第一件事就是看它在哪。换算放在这里而不是界面：主进程手里有 viewport，
   * 而面板的可用尺寸它不知道，所以按一个保守的面板尺寸算，宁可稍微远一点。
   */
  ctx.rpc.handle("focus", async ({ lng, lat, zoom, bounds }) => {
    const previousZoom = viewport.zoom;
    if (Array.isArray(bounds) && bounds.length === 4) {
      const [west, south, east, north] = bounds.map(Number);
      const center = [(west + east) / 2, (south + north) / 2];
      const lonSpan = Math.max(east - west, 1e-6);
      const latSpan = Math.max(north - south, 1e-6);
      // 面板约 317×834，留一些边距。
      const zoomX = Math.log2((360 / lonSpan) * (300 / 256));
      const zoomY = Math.log2((360 / latSpan) * (700 / 256) * Math.cos((center[1] * Math.PI) / 180));
      viewport = {
        ...viewport,
        center,
        zoom: Math.max(1.4, Math.min(18, Math.min(zoomX, zoomY) - 0.1)),
      };
    } else {
      viewport = {
        ...viewport,
        center: [Number(lng), Number(lat)],
        zoom: Number(zoom) > 0 ? Number(zoom) : Math.max(viewport.zoom, 14),
      };
    }
    applyZoomFence(previousZoom, viewport.zoom);
    await pushState("focus");
    return viewport;
  });

  /**
   * 视口变化。
   *
   * 缩放跨整数级时敲一次 fence：generation +1，排队中的旧瓦片全部作废。
   * 只靠客户端 abort 不够 —— abort 只丢响应，计算还在跑，新 zoom 的请求
   * 排在后面越拖越慢。
   *
   * **平移不敲**：同一层级的瓦片挪一下中心还是有效的，作废等于白算。
   */
  ctx.rpc.handle("viewport", async (next) => {
    if (!next) return viewport;
    /*
     * 恢复期间不接受前端的「首帧视口」。
     *
     * 面板挂载时 MapView 会按初始 `viewport` 推一次 —— 那是**恢复之前**的
     * 默认值（3.5）。如果不挡住，它会把刚读回来的 11.3 覆盖掉，然后
     * schedulePersist 又把 3.5 写回 store，下次重开还是 3.5。
     *
     */
    /*
     * 恢复之后、地图就位之前，挡住前端的首帧视口。
     *
     * 面板挂载时 MapView 会推一次建图用的初始值（通常是默认的 3.5）。那是
     * **恢复之前**的值 —— 接受它会把刚读回来的位置覆盖掉，然后落盘，下次
     * 重开还是 3.5。
     *
     * 挡 3 秒：够 MapView 收到 state 然后 flyTo（600ms）飞完。之后正常接受。
     * 用时间窗而不是「只挡一次」—— 前端可能连推几次（moveend + zoomend），
     * 挡一次不够。
     */
    if (restoredViewport && next.from === "ui" && Date.now() - startedAt < 3000) {
      void pushState("viewport-restore");
      return viewport;
    }
    viewportAccepted = true;

    const previousZoom = viewport.zoom;
    viewport = { ...viewport, ...next };
    applyZoomFence(previousZoom, viewport.zoom);
    /*
     * `from` 区分谁在动：
     *   "ui"   用户自己滚地图 —— main 只记下来，不回推，否则飞过去又被自己的
     *          事件拉回；但**要推一次轻量的 zoom 通知**，否则面板上的比例尺
     *          一直显示打开时那个值。
     *   "tool" Agent 调了 gis_view —— 推全量，界面要跟着动。
     */
    if (next.from === "ui") {
      ctx.rpc.emit("viewport", viewport);
      /*
       * 用户滚地图也要落盘。
       *
       * 这条分支以前只 emit、不 pushState —— 所以「滚到一个地方 → 关掉应用
       * → 重开」会回到原来的位置。而「我停在哪」正是恢复时最该记住的东西。
       *
       * 走同一个防抖，拖地图时不会每帧写一次。
       */
      schedulePersist();
    } else {
      await pushState("viewport.moved");
    }
    return viewport;
  });

  /**
   * 选中集。
   *
   * 结构：`{ layers: { [layerId]: { count, ids, features } }, total }`。
   *
   * `ids` 是 `_gid` 数组 —— 判定「选的是哪几行」的唯一依据。
   * `features` 是属性快照（最多 200 条）—— 只给人看和 Agent 读，不用来回查。
   *
   * 为什么不用属性组合当键：实测框选 106 个 POI，导出成 514 行。快餐店那类
   * 属性完全相同的行很多，一条 WHERE 会全命中。`_gid` 才是唯一的。
   */
  ctx.rpc.handle("selection.set", async ({ layerId, ids, features, replace }) => {
    const next = { layers: { ...(selection?.layers ?? {}) }, total: 0 };
    const idList = Array.isArray(ids) ? ids : [];
    const featureList = Array.isArray(features) ? features : [];
    if (replace) next.layers = {};
    if (idList.length === 0) {
      delete next.layers[layerId];
    } else {
      /*
       * 除了「选了几个」，还要回答「它们是哪份数据里的」。
       *
       * 数据和图层拆开之后，一个图层名（`demo_places-2`）不指向任何数据，
       * 而人点完要素想知道的恰恰是「这是哪份数据」。这里把数据源的名字和
       * 表名一起带上，选中面板就不用再猜。
       */
      const layer = catalog.find((candidate) => candidate.id === layerId);
      const source = layer ? sources.get(layer.sourceId ?? layer.table) : null;
      next.layers[layerId] = {
        count: idList.length,
        ids: idList,
        features: featureList.slice(0, 200),
        sourceId: source?.id ?? layer?.sourceId ?? null,
        sourceLabel: source?.label ?? null,
        sourceTable: source?.table ?? layer?.table ?? null,
      };
    }
    next.total = Object.values(next.layers).reduce((sum, entry) => sum + entry.count, 0);
    selection = next.total > 0 ? next : null;
    await pushState("selection");
    return selection;
  });

  ctx.rpc.handle("selection.clear", async () => {
    selection = null;
    await pushState("selection");
    return null;
  });

  /** 把选中集导成一张表 —— 「选中了这些，然后呢」。 */
  ctx.rpc.handle("selection.export", async ({ tableName }) => {
    if (!selection?.total) throw new Error("没有选中的要素");
    const name = String(tableName ?? "selection").trim();
    if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("表名只能用小写字母、数字和下划线");

    /*
     * 按 `_gid` 回查 —— 一行一个，不会多也不会少。
     *
     * 按**表**聚合，不是按图层。
     *
     * 同一份数据可以挂多个图层；两个图层各选了同一行的话，直接拼两条
     * `UNION ALL` 会出重复行。先按表名把 `_gid` 并成一个集合，再一条
     * `WHERE _gid IN (...)` —— 一行最多出现一次。
     */
    const byTable = new Map();
    for (const [layerId, entry] of Object.entries(selection.layers ?? {})) {
      const layer = catalog.find((candidate) => candidate.id === layerId);
      if (!layer?.geomColumn) continue;
      const bucket = byTable.get(layer.table) ?? new Set();
      for (const id of entry.ids ?? []) {
        const n = Number(id);
        if (Number.isFinite(n)) bucket.add(n);
      }
      if (bucket.size > 0) byTable.set(layer.table, bucket);
    }

    const clauses = [];
    for (const [table, ids] of byTable) {
      if (ids.size === 0) continue;
      clauses.push(`SELECT * FROM ${quoteIdent(table)} WHERE _gid IN (${[...ids].join(",")})`);
    }
    if (clauses.length === 0) throw new Error("选中的要素没有可用的主键");

    await db.query(`CREATE OR REPLACE TABLE ${quoteIdent(name)} AS ${clauses.join(" UNION ALL ")}`);
    const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
    await pushState("selection.export");
    return { table: name, rowCount: Number(counted[0]?.n ?? 0) };
  });

  /**
   * 调整图层顺序。
   *
   * `catalog` 的数组顺序就是绘制顺序（前面的先画、被后面的盖住）。所以排序
   * 只动数组，不需要额外的字段 —— 少一个状态就少一处不一致。
   *
   * 用「把这一层挪到那一层前面/后面」的语义，而不是「挪到第 N 位」：
   * 界面拿到的是两个 id，用它算下标才不会在拖动过程中错位。
   */
  ctx.rpc.handle("layer.move", async ({ id, before, after }) => {
    const from = catalog.findIndex((layer) => layer.id === id);
    if (from < 0) throw new Error(`没有图层 ${id}`);
    const [moved] = catalog.splice(from, 1);
    const anchor = before ?? after;
    const at = anchor ? catalog.findIndex((layer) => layer.id === anchor) : -1;
    if (at < 0) {
      // 找不到锚点就放到末尾 —— 比丢掉这一层安全。
      catalog.push(moved);
    } else {
      // `before` 是「排到它前面」，`after` 是「排到它后面」。splice 已经把自己
      // 摘掉了，所以 `after` 不用再 +1。
      catalog.splice(before ? at : at + 1, 0, moved);
    }
    await pushState("layer.move");
    return buildState();
  });

  /**
   * 删图层。
   *
   * **只删这一层，不动数据。** 数据和图层拆开之后这是两件事 —— 一个图层
   * 删掉了，它的数据源还在数据面板里，随时可以再挂一个新图层。
   *
   * 主图层（`id === table`）要额外记一笔：`mergeCatalog` 是按库里的表推导
   * 图层的，不记的话下一次 buildState 就把它复活了 —— 用户看到的是
   * 「按了删除，它又回来了」。记的名字放 `removedPrimary`，见上面的注释。
   */
  ctx.rpc.handle("layer.remove", async ({ id }) => {
    const layer = catalog.find((l) => l.id === id);
    if (!layer) return buildState();

    // 先停瓦片，再摘目录 —— 瓦片会按 layerId 去查表，不留残骸。
    tiles.invalidateLayer(layer.id);
    catalog = catalog.filter((l) => l.id !== layer.id);

    if (layer.id === layer.table && !removedPrimary.has(layer.table)) {
      removedPrimary.add(layer.table);
      await persistStore();
    }

    // 选中集里这一层的那份也清掉。
    if (selection?.layers?.[layer.id]) {
      delete selection.layers[layer.id];
      selection.total = Object.values(selection.layers).reduce(
        (sum, group) => sum + (group.ids?.length ?? 0),
        0,
      );
      if (selection.total === 0) selection = null;
    }

    await pushState("layer.remove");
    return buildState();
  });

  ctx.rpc.handle("layer.update", async ({ id, patch }) => {
    const layer = catalog.find((l) => l.id === id);

    /*
     * 分类数量保护。
     *
     * 实测过一次灾难：让 Agent「按 category 分类着色」，它老老实实把
     * **462 个类别**全塞进 style.categories。色板只有 10 个颜色，于是
     * 462 类循环取色 —— 汉堡店和酒店同色，图上一片彩色噪点，比单色还糟。
     *
     * 分类着色的意义是「看得出类别」，超过色板的颜色数就没有意义了。
     * 所以在这里兜住：**保留频次最高的 N 个，其余的合并成「其他」**。
     * 这个判断不该指望调用方（Agent 或界面）记得做。
     */
    if (patch?.style?.mode === "categorized" && Array.isArray(patch.style.categories)) {
      patch = {
        ...patch,
        style: {
          ...patch.style,
          categories: capCategories(patch.style.categories),
        },
      };
    }

    if (layer && patch) {
      /** 改之前的过滤字段，用来判断要不要重出瓦片。 */
      const beforeFilterField = layer.filter?.field ?? null;
      /* 改名是数据源的事，走 `source.rename`。图层这边只认样式、显隐、过滤。 */
      const { table: _ignored, ...rest } = patch;
      /*
       * 只要有 style 或可见性变化就让瓦片失效。
       *
       * 只比「列有没有变」不够：从单色切到分级时字段可能已经在了，但瓦片里
       * 并没有那一列的值 —— 而 `["get", field]` 拿到 null 会静默落到第一档，
       * 表现是「改了样式但颜色没变」。宁可多重算一次，也不要这种静默失败。
       */
      const styleChanged = patch.style !== undefined;
      /*
       * 过滤**字段**变了才要重出瓦片。
       *
       * 新字段可能不在旧瓦片里（`tileColumns` 是按当前的 filter 算的），
       * 那样 `["get", field]` 拿到 null，整层静默变空。
       * 但只是**改值或改关系**不用重出 —— filter 作用在渲染上，瓦片里那些列
       * 本来就在。人的操作多半是反复试值，每次都重出瓦片会让人放弃用它。
       */
      const filterFieldChanged =
        patch.filter !== undefined && (patch.filter?.field ?? null) !== (beforeFilterField ?? null);
      Object.assign(layer, rest);
      if (styleChanged || filterFieldChanged || patch.sql || patch.geomColumn) {
        invalidateLayer(layer.id);
      }
    }
    await pushState("layer");
    return buildState();
  });

  /* ------------------------------------------------------------ 数据源管理 */

  /**
 * 改数据源的名字。
 *
 * 真的 `ALTER TABLE RENAME`，不是只改显示名 —— 显示名和表名分开会让
 * 「跟 Agent 说『看下 cities』」和「界面上它叫『中国城市』」变成两件事，
 * 而 SQL 里只能写前者。
 *
 * 改名牵连所有图层：它们的 `table` / `sourceId` 都要跟着换，否则下一次
 * `buildState` 会发现目录指着不存在的表，把整组图层当幽灵丢掉。
 */
  ctx.rpc.handle("source.rename", async ({ id, name }) => {
  if (!db?.ready) throw new Error("数据库未就绪");
  const source = sources.get(id);
  if (!source) throw new Error(`没有这份数据: ${id}`);

  const next = String(name ?? "").trim();
  if (!/^[a-z_][a-z0-9_]*$/.test(next)) throw new Error("表名只能用小写字母、数字和下划线");
  if (next === id) return buildState();
  if (sources.has(next)) throw new Error(`已经有数据叫 ${next}`);

  await db.query(`ALTER TABLE ${quoteIdent(id)} RENAME TO ${quoteIdent(next)}`);

  // 图层跟着走。主图层的 id 也要换（约定 `id === table`），附加图层的
  // id 保留（`demo_places-2` 那种），只改它们指向哪张表。
  for (const layer of catalog) {
    if (layer.table !== id) continue;
    layer.table = next;
    layer.sourceId = next;
    if (layer.id === id) layer.id = next;
    // 表名进了图层 label 的，也顺手换掉 —— 否则面板里还写着旧名
    if (layer.label === id) layer.label = next;
  }

  const saved = sources.get(id);
  sources.delete(id);
  sources.set(next, { ...saved, id: next, table: next, label: saved?.label ?? next });

  // 出处跟着表名走，否则重启之后新名字上没有「从哪来」。
  if (sourceMeta.has(id)) {
    sourceMeta.set(next, sourceMeta.get(id));
    sourceMeta.delete(id);
    await persistStore();
  }

  await pushState("source.rename");
  return buildState();
  });

  /**
 * 删数据源。
 *
 * **连带它的所有图层一起删** —— 图层指向一张不存在的表时，地图上什么都不会
 * 出现，也不报错，人只会觉得「这里坏了」。
 *
 * 调用方要先确认过（界面弹对话框说清楚还有几个图层在用）。
 */
  ctx.rpc.handle("source.drop", async ({ id }) => {
  if (!db?.ready) throw new Error("数据库未就绪");
  if (!sources.has(id)) throw new Error(`没有这份数据: ${id}`);

  const doomed = layersOfSource(catalog, id);
  // 先停瓦片再删表：瓦片会按 layerId 去查表，表先没了就是一堆报错。
  for (const layerId of doomed) tiles.invalidateLayer(layerId);
  catalog = catalog.filter((layer) => !doomed.includes(layer.id));

  await db.query(`DROP TABLE IF EXISTS ${quoteIdent(id)}`);
  sources.delete(id);
  if (sourceMeta.delete(id)) await persistStore();

  // 选中集里可能还有这张表的要素，一并清掉。
  if (selection?.layers?.[id]) {
    delete selection.layers[id];
    selection.total = Object.values(selection.layers).reduce((sum, g) => sum + (g.ids?.length ?? 0), 0);
  }

  await pushState("source.drop");
  return buildState();
  });

  /**
 * 给一份数据新建图层。
 *
 * 同一份数据可以有多个图层 —— 一个按分类着色看构成、一个热力图看密度。
 * 新图层默认隐藏：拷贝盖住原图层是人最容易误会成「数据变了」的情形。
 */
  ctx.rpc.handle("source.layer.add", async ({ id, label }) => {
  const source = sources.get(id);
  if (!source) throw new Error(`没有这份数据: ${id}`);
  if (!source.geomColumn) throw new Error("这份数据没有几何列，不能画在地图上");

  const layerId = nextLayerId(catalog, id);
  /*
   * 主图层被删过的话，这里正好把它「重新挂」回来 —— `nextLayerId` 找不到
   * `id === sourceId` 会把这个 id 还回来。那就得把删除记录清掉，否则下一次
   * buildState 又按名单把它过滤掉，表现是「新建了但看不到」。
   */
  if (removedPrimary.delete(id)) await persistStore();
  const color = pickColor(catalog.length);
  const base = catalog.find((layer) => layer.id === id)?.style;

  catalog.push({
    id: layerId,
    table: id,
    sourceId: id,
    label: label ?? `${source.label} · 副本`,
    geomColumn: source.geomColumn,
    visible: false,
    color,
    opacity: 1,
    rowCount: source.rowCount,
    columns: source.columns,
    style: base ? { ...base, color } : defaultStyle(color),
    version: 1,
  });

  await pushState("source.layer.add");
  return { ...buildState(), layerId };
  });

  /**
   * 算出某个字段的分级断点。
   *
   * 放在 Node 侧而不是 SQL 侧：同一个字段可能被反复试不同档数，每次都查一遍
   * 库没必要。这里一次取样本、在内存里算完，前端点档数时直接重算。
   */
  ctx.rpc.handle("style.breaks", async ({ table, field, classes = 5, method = "quantile" }) =>
    computeStyleBreaks(table, field, classes, method),
  );

  /** 分类字段：出现过的值 + 各自的颜色。 */
  ctx.rpc.handle("style.categories", async ({ table, field, ramp }) => {
    if (!db?.ready) return { categories: [] };
    /*
     * 只取前 12 个。
     *
     * 以前是 50 —— 分类着色的意义是「看得出类别」，超过色板颜色数（10）就
     * 开始循环，两类别同色。给多了没法用，只会让人以为图坏了。
     *
     * 频次最高的 12 个覆盖了绝大多数场景（POI 的 category 里「其他」有
     * 四百多个但加起来不到一成）。
     */
    const rows = await db.query(
      `SELECT ${quoteIdent(field)} AS v, count(*) AS n FROM ${quoteIdent(table)} GROUP BY 1 ORDER BY n DESC LIMIT 12`,
    );
    return { categories: categorize(rows.map((r) => ({ v: r.v })), "v", 12, ramp) };
  });

  ctx.rpc.handle("import", async ({ path, table, label }) => {
    const result = await importFile(db, { path, table, label });
    const existing = catalog.find((l) => l.table === table);
    if (existing) {
      existing.geomColumn = result.geomColumn ?? existing.geomColumn;
      existing.columns = result.columns ?? existing.columns;
      invalidateLayer(existing.id);
    } else {
      const color = pickColor(catalog.length);
      catalog.push({
        id: table,
        table,
        sourceId: table,
        label: result.label ?? label ?? table,
        geomColumn: result.geomColumn,
        columns: result.columns ?? [],
        visible: true,
        color,
        opacity: 1,
        version: 1,
        style: defaultStyle(color),
      });
    }

    /*
     * 记下出处。
     *
     * 原始文件名和时间是数据源身份的一部分 —— 没有它，「这份数据是什么」
     * 只能靠表名猜。覆盖导入时也更新：那是最近一次的事实。
     */
    if (path) {
      sourceMeta.set(table, {
        origin: path.split("/").pop() ?? path,
        importedAt: new Date().toISOString(),
      });
      await persistStore();
    }

    await pushState("import");
    return buildState();
  });

  /**
   * 属性表数据。
   *
   * 支持排序、按列筛选和分页 —— 专业工作台的属性表就是靠这三样才有用：
   * 「按人口从大到小」「只看广东省」「翻到第 12 页」。
   *
   * `where` 是用户输入的表达式，直接拼进 SQL。这里是本地单用户工作区，
   * 和 Agent 用 `gis_sql` 跑任意语句是同一个信任级别 —— 不为它另造一套
   * 表达式解析器，那只会让「界面能筛的」和「SQL 能查的」变成两套语义。
   */
  ctx.rpc.handle("table.preview", async ({ table, limit = 100, offset = 0, orderBy, where, search }) => {
    if (!db?.ready) return { rows: [], total: 0 };
    const layer = catalog.find((l) => l.table === table);
    const geom = layer?.geomColumn;
    const take = Math.min(Math.max(Number(limit) || 100, 1), 1000);
    const skip = Math.max(Number(offset) || 0, 0);

    // 几何列不进表格：WKB 在表格里没有可读性，点开属性面板看才对。
    const projection = geom ? `* EXCLUDE (${quoteIdent(geom)})` : "*";
    const conditions = [];
    if (where && String(where).trim()) conditions.push(`(${where})`);
    if (search && String(search).trim()) {
      // 全列模糊匹配：不知道在哪一列时才用，所以拼一个 OR 链。
      const columns = (layer?.columns ?? []).filter((c) => c !== geom);
      if (columns.length) {
        const needle = String(search).replace(/'/g, "''");
        conditions.push(`(${columns.map((c) => `CAST(${quoteIdent(c)} AS VARCHAR) ILIKE '%${needle}%'`).join(" OR ")})`);
      }
    }
    const filter = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";

    let order = "";
    if (orderBy?.column) {
      const dir = String(orderBy.dir).toUpperCase() === "DESC" ? "DESC" : "ASC";
      order = ` ORDER BY ${quoteIdent(orderBy.column)} ${dir} NULLS LAST`;
    }

    const rows = await db.query(
      `SELECT ${projection} FROM ${quoteIdent(table)}${filter}${order} LIMIT ${take} OFFSET ${skip}`,
    );
    const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(table)}${filter}`);

    // 列的排序/筛选状态也记下来，切回来时还是原样。
    const key = layer?.id ?? table;
    if (layer) {
      layer.view = {
        orderBy: orderBy?.column ? { column: orderBy.column, dir: orderBy.dir === "DESC" ? "DESC" : "ASC" } : null,
        where: where ?? null,
        search: search ?? null,
        offset: skip,
      };
    }
    return { rows, total: Number(counted[0]?.n ?? 0), offset: skip, key };
  });

  /** 表结构：字段名、类型、是否几何。 */
  ctx.rpc.handle("table.schema", async ({ table }) => {
    if (!db?.ready) return { columns: [] };
    const rows = await db.query(`
      SELECT column_name, data_type, column_index FROM duckdb_columns()
      WHERE schema_name = 'main' AND table_name = '${String(table).replace(/'/g, "''")}'
      ORDER BY column_index`);
    return {
      columns: rows.map((row) => ({
        name: row.column_name,
        type: row.data_type,
        geometry: String(row.data_type ?? "").startsWith("GEOMETRY"),
      })),
    };
  });

  /**
   * 数值列统计 —— 属性表里那些「列头显示均值」的地方靠它。
   *
   * 一次算完所有数值列，而不是按列来回查：表格就那么多列，一次扫表比 N 次
   * 单列查询快得多。
   */
  ctx.rpc.handle("table.stats", async ({ table }) => {
    if (!db?.ready) return { stats: {} };
    const schema = await db.query(`
      SELECT column_name, data_type FROM duckdb_columns()
      WHERE schema_name = 'main' AND table_name = '${String(table).replace(/'/g, "''")}'`);
    const numeric = schema.filter((row) => /^(BIGINT|INTEGER|DOUBLE|DECIMAL|FLOAT|REAL|SMALLINT|HUGEINT|NUMERIC|UBIGINT|UINTEGER)/i.test(String(row.data_type)));
    if (numeric.length === 0) return { stats: {} };

    const exprs = numeric
      .map((row) => {
        const c = quoteIdent(row.column_name);
        return `min(${c}) AS "${row.column_name}__min", max(${c}) AS "${row.column_name}__max", avg(${c}) AS "${row.column_name}__avg", median(${c}) AS "${row.column_name}__med", stddev_pop(${c}) AS "${row.column_name}__sd", count(${c}) AS "${row.column_name}__n"`;
      })
      .join(", ");
    const rows = await db.query(`SELECT ${exprs} FROM ${quoteIdent(table)}`);
    const flat = rows[0] ?? {};
    const stats = {};
    for (const row of numeric) {
      const key = row.column_name;
      stats[key] = {
        min: flat[`${key}__min`],
        max: flat[`${key}__max`],
        avg: flat[`${key}__avg`],
        median: flat[`${key}__med`],
        stddev: flat[`${key}__sd`],
        count: flat[`${key}__n`],
      };
    }
    return { stats };
  });

  /**
   * 取一行要素。
   *
   * 优先用 `_gid`：`OFFSET` 在翻页、排序、筛选之后指向的是另一个行 ——
   * 表格里点第 3 行，拿到的可能是全表的第 3 行，而不是筛完之后的第 3 行。
   * 只有老表没有 `_gid` 时才退回 OFFSET。
   *
   * 顺带算一个**地图能直接用的中心点**：几何是 3857（米），MapLibre 要经纬度，
   * 所以在这里转好，界面拿到 `center` 就能 `flyTo`，不用再懂坐标系。
   */
  ctx.rpc.handle("feature.get", async ({ table, gid, rowid }) => {
    if (!db?.ready) return null;
    const layer = catalog.find((l) => l.table === table);
    if (!layer) return null;
    const geom = layer.geomColumn;
    const where =
      gid !== undefined && gid !== null
        ? `WHERE _gid = ${Number(gid)}`
        : `LIMIT 1 OFFSET ${Number(rowid) || 0}`;
    const rows = await db.query(
      `SELECT ${geom ? `ST_AsGeoJSON(${quoteIdent(geom)}) AS __geojson, ` : ""}* EXCLUDE (${geom ? quoteIdent(geom) : "__none__"}) FROM ${quoteIdent(table)} ${where}`,
    );
    const row = rows[0];
    if (!row) return null;
    if (geom) {
      /*
       * 单独查中心点，别拼进上面那条 `* EXCLUDE (geom)` ——
       * 外层已经把几何列排除掉了，子查询里再引用它会报
       * `Referenced column "geometry" not found`。
       */
      const center = await db.query(
        `SELECT ST_X(g) AS lng, ST_Y(g) AS lat
           FROM (
             SELECT ST_Transform(
               CASE WHEN ST_GeometryType(${quoteIdent(geom)}) IN ('POINT','MULTIPOINT')
                    THEN ${quoteIdent(geom)}
                    ELSE ST_Centroid(${quoteIdent(geom)}) END,
               'EPSG:3857', 'EPSG:4326') AS g
             FROM ${quoteIdent(table)} ${where}
           )`,
      );
      if (center[0]) row.__center = { lng: center[0].lng, lat: center[0].lat };
    }
    return row;
  });

  ctx.rpc.handle("table.describe", async ({ table }) => {
    const layer = catalog.find((l) => l.table === table);
    return describeTable(db, table, layer?.geomColumn ?? "geom", 5);
  });

  /**
   * 在界面上跑 SQL。
   *
   * 和 `gis_sql` 工具的区别：这里可以把结果**直接变成图层**，不用再手动导入。
   * Foursquare Studio 的 SQL workbook 就是这个形态 —— 查询结果内联成地图，
   * 少一步「先查、再导出、再导入」。
   *
   * 为了让结果能当图层用，`AS TABLE` 时会在原语句外套一层 CTAS：
   * `CREATE OR REPLACE TABLE x AS <你的查询>`。
   */
  ctx.rpc.handle("sql.run", async ({ sql, asTable, tableName, label }) => {
    if (!db?.ready) throw new Error("数据库未就绪");
    const text = String(sql ?? "").trim();
    if (!text) throw new Error("SQL 是空的");

    if (asTable) {
      const name = String(tableName ?? "").trim();
      if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
        throw new Error("表名只能用小写字母、数字和下划线，且不能以数字开头");
      }
      await db.query(`CREATE OR REPLACE TABLE ${quoteIdent(name)} AS ${text}`);

      // 有几何列就自动成图层，没有就只当表存在。
      const geom = await db.query(`
        SELECT column_name FROM duckdb_columns()
        WHERE schema_name = 'main' AND table_name = '${name}' AND data_type LIKE 'GEOMETRY%' LIMIT 1`);
      const geomColumn = geom[0]?.column_name ?? null;
      const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(name)}`);
      const rowCount = Number(counted[0]?.n ?? 0);

      if (geomColumn) {
        const existing = catalog.find((l) => l.table === name);
        if (existing) {
          existing.geomColumn = geomColumn;
          existing.rowCount = rowCount;
          if (label) existing.label = label;
          invalidateLayer(existing.id);
        } else {
          const color = pickColor(catalog.length);
          catalog.push({
            id: name,
            table: name,
            label: label || name,
            geomColumn,
            visible: true,
            color,
            opacity: 1,
            version: 1,
            style: defaultStyle(color),
          });
        }
      }
      await pushState("sql");
      return { rows: [{ table: name, rowCount, geomColumn }], becameLayer: Boolean(geomColumn) };
    }

    const rows = await db.query(text);
    return { rows: rows.slice(0, 500), truncated: rows.length > 500 };
  });

  /** 补全用：所有表和它们的字段。 */
  ctx.rpc.handle("sql.schema", async () => {
    if (!db?.ready) return { tables: [] };
    const tables = await db.query(`SELECT table_name FROM duckdb_tables() WHERE schema_name = 'main' ORDER BY 1`);
    const out = [];
    for (const row of tables) {
      const columns = await db.query(`
        SELECT column_name, data_type FROM duckdb_columns()
        WHERE schema_name = 'main' AND table_name = '${String(row.table_name).replace(/'/g, "''")}'
        ORDER BY column_index`);
      out.push({
        name: row.table_name,
        columns: columns.map((c) => ({
          name: c.column_name,
          type: c.data_type,
          geometry: String(c.data_type ?? "").startsWith("GEOMETRY"),
        })),
      });
    }
    return { tables: out };
  });

  ctx.rpc.handle("demo.load", async () => loadDemoData(ctx));

  /** 有没有示例数据可加载 —— 界面据此决定要不要显示按钮。 */
  ctx.rpc.handle("demo.available", () => {
    const dir = join(ctx.dir, "demo");
    return {
      available: ["places.parquet", "roads.parquet", "buildings.parquet", "districts.parquet"].every(
        (file) => existsSync(join(dir, file)),
      ),
    };
  });

  /** 可用的分析操作 —— UI 按这个渲染表单，Agent 按这个选操作。 */
  ctx.rpc.handle("analysis.operations", () => ({ operations: OPERATIONS }));

  /**
   * 跑一次空间分析。
   *
   * 结果落成一张新表并自动加为图层，原始数据不动 —— 探索时回退比什么都重要。
   * 同名操作重跑会覆盖上一次的结果，不堆一堆 `cities_buffer_2`。
   */
  ctx.rpc.handle("analysis.run", async ({ table, op, params }) => {
    if (!db?.ready) throw new Error("数据库未就绪");
    const layer = catalog.find((l) => l.table === table);
    if (!layer?.geomColumn) throw new Error("这个图层没有几何列");

    const definition = OPERATIONS.find((candidate) => candidate.id === op);
    if (!definition) throw new Error(`未知的操作: ${op}`);

    const outTable = resultTable(table, op);
    const sql = analyzeSql(op, { table, geomColumn: layer.geomColumn }, withOtherGeom(params, outTable));
    await db.query(sql);

    const counted = await db.query(`SELECT count(*) AS n FROM ${quoteIdent(outTable)}`);
    const rowCount = Number(counted[0]?.n ?? 0);
    if (rowCount === 0) {
      // 空结果也要报出来，但不要留一张空表让人以为成功了。
      await db.query(`DROP TABLE IF EXISTS ${quoteIdent(outTable)}`);
      throw new Error("分析结果是空的 —— 检查一下参数或者图层范围");
    }

    const label = `${layer.label} · ${definition.label}`;
    const existing = catalog.find((l) => l.table === outTable);
    if (existing) {
      existing.rowCount = rowCount;
      existing.label = label;
      invalidateLayer(existing.id);
    } else {
      catalog.push({
        id: outTable,
        table: outTable,
        label,
        geomColumn: layer.geomColumn,
        /*
         * 默认不显示。
         *
         * 分析结果是副产品，不该抢主视角 —— 空间连接出来的通常是源图层的一份
         * 拷贝（同样的点、同样的位置），一显示就把源图层整个盖住了，看起来像
         * 「原来的数据变了」。在图层列表里亮着但不勾选，要用的时候一点就开。
         */
        visible: false,
        color: pickColor(catalog.length),
        opacity: 1,
        version: 1,
        style: defaultStyle(pickColor(catalog.length)),
      });
    }
    await pushState("analysis");
    return { table: outTable, rowCount, label };
  });

  /**
   * 导出成别的格式。
   *
   * `format` 是扩展名（gpkg / geojson / shp / kml / fgb / parquet）。
   * `outPath` 给了就写到那里，不给就落到工作区的 `exports/` 下。
   */
  ctx.rpc.handle("publish", async ({ table, format, outPath }) => {
    const layer = catalog.find((l) => l.table === table);
    if (!layer?.geomColumn) throw new Error("这张表没有几何列");

    /*
     * 路径怎么定。
     *
     * 插件 main 拿不到「保存到哪」的对话框（那是渲染进程的 `api.ui`），
     * 而 `saveTextFile` 在内容为空时**连对话框都不弹**就返回 undefined ——
     * 没法借它只选路径。
     *
     * 所以默认写到工作区的 `exports/` 下，文件名带上表名和时间戳，导出完
     * 由界面调 `files.reveal` 直接在 Finder 里定位。少一个对话框，但路径可预期、
     * 也方便再导出时覆盖。
     */
    let target = outPath;
    if (!target) {
      const ext = String(format ?? "gpkg").toLowerCase();
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      target = join(ctx.cwd, "exports", `${table}-${stamp}.${ext}`);
    }
    const ext = String(target).split(".").pop()?.toLowerCase() ?? "";
    const mkdir = (await import("node:fs")).mkdirSync;
    mkdir(join(ctx.cwd, "exports"), { recursive: true });

    if (ext === "parquet") {
      const result = await exportGeoParquet(db, { table, geomColumn: layer.geomColumn, outPath: target });
      return { ...result, path: target };
    }
    const result = await exportVector(db, { table, geomColumn: layer.geomColumn, outPath: target, ext });
    return { ...result, path: target };
  });

  /** 能导出的格式 —— 界面据此渲染「导出」菜单。 */
  ctx.rpc.handle("publish.formats", () => ({ formats: EXPORT_FORMATS }));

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