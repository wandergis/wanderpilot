# gis-studio — 设计

一个把 DuckDB 的地理能力接到对话里的工作台插件。人和 Agent 读写同一份状态，谁先动手都算数。

状态：**设计定稿，实现进行中**。文末「已实测」一节列了实现依赖的每一条结论和它的出处。

---

## 1. 它要解决什么

GIS 软件和编码代理之间有一道缝：数据在 QGIS 里，对话在别处。你想让模型帮你算个东西，
得先描述「我的图层长什么样」，然后把 SQL 贴回来，再手动导回软件。

这个插件不留这道缝。数据、SQL、地图在同一个界面上，Agent 能读也能写，你也能。

三条硬要求，来自产品侧：

1. **Agent 能直接读写数据** —— 不是「导出给模型看」，是它能建表、能查、能算出新图层
2. **人和 Agent 共同操作同一个工作台** —— 你拖动地图它知道，它加了个图层你立刻看见
3. **对话即交互** —— 你说「把这两个图层求交」，它做完，地图上是结果

---

## 2. 三个关键决定

### 2.1 不用 MCP，用 `registerTool()`

插件系统两条路都支持。这里选后者，理由是状态：

MCP 服务器是独立进程，它和插件界面不共享内存。而这个插件的核心正是共享一份状态 ——
Agent 建了一张表，界面要立刻能画出来。走 MCP，两个方向都得额外造管道；走 `registerTool()`，
两边同一个进程，`rpc.emit` 就够了。

MCP 的价值是「让别的客户端也能用你的工具」，不是「让你的界面跟着工具动」。这里要的是后者。

（如果将来要把 GIS 能力开放给别的 MCP 客户端，再加一层 MCP 转发即可，不影响这个决定。）

### 2.2 状态放在插件 main，界面是投影

```
        ┌─────────────────────────────────────┐
        │   Workspace（插件 main，主进程）      │
        │                                      │
        │   duckdb 连接（常驻）                 │
        │   layers[]  tables[]  selection      │
        │   viewport  lastQuery                │
        └─────────────────────────────────────┘
                 ↑                    ↓
          rpc.invoke            rpc.emit("state")
                 ↑                    ↓
        ┌─────────────────────────────────────┐
        │   MapLibre 画布（渲染进程）           │
        │   纯投影：不持有真相，只画            │
        └─────────────────────────────────────┘
```

**界面不许有自己的状态副本。** 所有改动走 `rpc.invoke`，结果由 `rpc.emit("state")` 推回来。
这条如果破了，人和 Agent 各改一份，就会打架 —— 这是这类插件最常见的死法。

放在 main 侧还有三个附带好处：duckdb 在那边跑；界面关掉再打开状态还在；
`registerTool().execute` 和状态同侧，不用跨进程同步。

### 2.3 本地是真相，OSS 是发布

GeoParquet 是不可变格式，所以「存哪」有两种语义。选这种：

```
导入 → 本地 duckdb（可读写、可反复改）
  ↓ 用户/Agent 主动发布
GeoParquet 1.0.0 → OSS / S3 / 本地目录
```

反过来（OSS 为真相、本地为缓存）不行：GIS 分析是探索性的，你会反复加字段、算新几何，
每改一次就传一个新版本会被烦死。而且断网就不能分析了。

发布出去的 GeoParquet 是**标准格式**，QGIS、GeoPandas、任何工具都能直接读，不锁死。

---

## 3. 架构

### 3.1 进程与文件

```
plugins/market/gis-studio/
  plugin.json          contributes: ui, commands, context, configuration
  main.mjs             状态、工具、SQL 执行、瓦片队列
  package.json         依赖（maplibre-gl 打包进 ui）
  ui/
    map.mjs            MapLibre 画布 + 自定义瓦片协议
    layers.mjs         图层列表、样式、显隐
    tables.mjs         数据管理（表、字段、行数、发布）
    sql.mjs            SQL 编辑器 + 结果表
    inspector.mjs      当前选中要素的属性
    locales.mjs        en / zh-CN
  src/
    duckdb.mjs         常驻进程管理、查询队列、fence
    catalog.mjs        图层/表元数据
    tiles.mjs          MVT 生成 + LRU 缓存
    parquet.mjs        GeoParquet 导入导出
```

### 3.2 常驻 duckdb

一次启动，之后喂 SQL。实测数据说明了为什么必须常驻：

| 场景 | 耗时 |
| --- | --- |
| 冷启动出 1 个瓦片 | 260 ms |
| 常驻进程出 8 个瓦片 | 440 ms（55 ms/个） |

一个视口 20–40 个瓦片，冷启动是 5–10 秒，不可用。

进程由插件 main 管理，插件停用就 kill —— 插件本来就是数据的拥有者，进程跟着拥有者走。

启动参数：

```
duckdb -json -no-stdin <db-file>
```

`-json` 让结果直接可解析，`-no-stdin` 避免它读 tty 卡住。查询走 stdin，一行一条。

### 3.3 初始化必须做的事

```sql
LOAD spatial;
SET geometry_always_xy = true;   -- 不设就错
SET threads = 8;
```

**`geometry_always_xy` 不是可选项。** DuckDB v2.0 里 `ST_Transform` 默认按源 CRS 声明的轴序
解读（EPSG:4326 是纬度、经度），不设这个，经纬度会反。v2.1 才会默认开。

第二次踩的坑：`ST_TileEnvelope` 返回的是 **Web Mercator（3857）**，不是经纬度。数据是 4326
又不转换，`ST_Intersects` 永远为假，瓦片会生成出来但是空的（16 字节）。

### 3.4 瓦片链路

```
MapLibre 请求 (z,x,y,layerId)
  → addProtocol handler
  → rpc.invoke("tile", {z,x,y,layerId})
  → 队列（带 generation fence）
  → duckdb: ST_AsMVTGeom + ST_AsMVT
  → ArrayBuffer 回渲染进程
```

生成 SQL 的骨架：

```sql
WITH env AS (SELECT ST_Extent(ST_TileEnvelope($z, $x, $y)) AS box)
SELECT ST_AsMVT(g, $layer) FROM (
  SELECT *, ST_AsMVTGeom(geom, env.box, 4096, 256, true) AS geom
  FROM $table, env
  WHERE ST_Intersects(geom, ST_TileEnvelope($z, $x, $y))
) g
```

注意 `ST_AsMVT` 收的是**行对象**，不能写成 `ST_AsMVT(列, ...)`；`ST_AsMVTGeom` 的第二参要
`BOX_2D`，所以用 `ST_Extent()` 包一下。

### 3.5 zoom fence

只说「客户端 abort」不够。abort 只丢响应，计算照跑，旧 zoom 的瓦片还排在队列里，
新 zoom 的排后面 —— 越缩越卡。

fence 加在队列里：

```
viewport 变化 → generation++
入队任务带 generation
执行前检查：不匹配就直接丢弃
```

这样旧 zoom 的瓦片根本不进入计算。配合 LRU 缓存（来回拖动会重复请求同样的瓦片）。

### 3.6 Agent 工具

| 工具 | 作用 |
| --- | --- |
| `gis_sql` | 跑一条 SQL，返回紧凑表格 |
| `gis_import` | 导入文件 → 建表 → 加图层 |
| `gis_layer` | 加/删/改图层样式、显隐、改名 |
| `gis_view` | 设置视口 —— 让 Agent 能把镜头带过去 |
| `gis_publish` | 导出 GeoParquet 并给出路径 |
| `gis_selection` | 读当前选中集 |
| `gis_analyze` | 跑空间分析，结果落新图层 |
| `gis_code` | 写一段 JS 直接操作整个工作台 |

每次工具执行完都 `rpc.emit("state")`，界面自己更新。注册成功与否存在 `toolState` 里，
由 `tools.status` 暴露 —— 注册失败只在 worker 日志里留一行，人和 Agent 都看不见。

**写操作的边界**：CREATE / INSERT / ALTER 直接放行（探索需要），DROP / DELETE 走
`api.ui.confirm()`。每次 Agent 调用包在事务里，出错回滚。

#### 代码模式（`gis_code`）

一句话概括：**把「一次一问」变成「一次写完」。**

7 个单步工具在简单任务上很好用，但真实的 GIS 问题往往带循环和中间判断 ——
「找出前 5 个街区，逐个飞过去看，挑一个放大」。走工具要五六轮，每轮都重带一遍
全部工具描述。

脚本在**插件 main 进程**里用 `new Function` 包成 async 函数跑（`src/codemode.mjs`）。
不用 `vm`：它在这个进程里也拦不住 `process.exit`，而代价是 `import()` 和现代语法全废。
**信任级别和 `gis_sql` 相同** —— 能跑任意 SQL 的脚本本来就能做任何事，不假装隔离。

关键约束：**MapLibre 在面板进程里，脚本在 main 里。** 所以 `gis.map.*` 是一组 RPC
代理：

```
脚本 await gis.map.jumpTo(...)
  → main 发 map.call（带 callId，15 秒超时）
  → 面板 MapView 执行，map.result 回传
  → main 按 callId 唤醒 Promise
```

三个必须处理的点：

1. **面板可能没开。** main 用 `mapSubscribed` 判断（面板挂载时调 `panel.hello`）。
   没开就立刻报「地图面板没有打开」，而不是等 15 秒超时。
2. **`panel.hello` 会失败。** 面板在渲染进程、main 在 worker 里异步激活，第一次调
   多半是 `No RPC handler for panel.hello`。要**重试**（250ms 一次，上限 20 次）。
3. **挪完地图要主动同步视口。** 只「不回推」不够 —— main 里的 `viewport` 还是旧值，
   `pushState` 之后 React 拿旧视口重渲染，那个「main 改了视口就飞过去」的 effect
   会把地图拉回原处。实测 `jumpTo` 当场读到 zoom 13、同一帧被拉回 3.5，
   而脚本返回的是 13，看着像成功了。所以执行完要 `rpc.invoke("viewport", {…, from:"ui"})`。

### 3.7 `@` 上下文

一个 context provider，把「当前视口和选中状态」带给模型：

```
@gis:viewport   →  "当前视口：bbox=[…]，zoom=9，图层：roads(12,483 行)、poi(3,201 行)"
@gis:layer      →  某一层的 schema + 前 N 行的样本
```

这样它不用问「你在看哪儿」。

---

## 4. 视觉

工具类界面的通病是"能用但难看"。这里定了三条：

1. **地图是主角，其余都退让。** 控制面板半透明浮在地图上，不用实心侧栏切割画布。
2. **字号阶梯跟应用一致。** 复用 `--panel-*` token，不另造一套。
3. **数字用等宽、右对齐。** 行数、坐标、耗时都是数，参差不齐很难扫。

配色跟随应用主题（`--color-*`），深色浅色都要看。

---

## 5. 里程碑

| # | 内容 | 验收 |
| --- | --- | --- |
| M1 | 插件骨架 + MapLibre 出图 + 常驻 duckdb | 打开面板能看到球面地图 |
| M2 | 导入 GeoJSON/Shapefile/GeoParquet → 表 → 图层 | 拖一个文件进去，地图上出现要素 |
| M3 | MVT 瓦片 + fence + LRU | 10 万点拖动不卡；快速缩放无堆积 |
| M4 | Agent 工具 + `@` 上下文 | 说「导入这个并放大到它」，地图动了 |
| M5 | 数据管理界面 + SQL 编辑器 + 发布 GeoParquet | 界面上改表名、跑 SQL、导出文件 |
| M6 | 打磨：样式编辑、要素选中、属性面板、i18n | 截图能进 README |

---

## 6. 已实测

以下每一条都在本机跑过，不是查文档得来的。

| 结论 | 出处 |
| --- | --- |
| `duckdb` v2.0.1 随应用分发 | `resources/runtime/bin/duckdb --version` |
| `spatial` / `httpfs` 已内置 | `resources/runtime/duckdb-ext/v2.0.1/osx_amd64/*.duckdb_extension` |
| `parquet` 静态链接，无需扩展 | `duckdb_extensions()` → `STATICALLY_LINKED` |
| GDAL 驱动全量（Shapefile/GPKG/KML/GPX/MVT/DXF/FlatGeobuf/GML…） | `SELECT * FROM st_drivers()` |
| `ST_Read('a.geojson')` 读中文属性正常 | 实测 |
| `COPY ... DRIVER 'GPKG'` / `'ESRI Shapefile'` 写入成功 | 实测 |
| `ST_AsMVT` / `ST_AsMVTGeom` / `ST_TileEnvelope` 存在且可用 | `duckdb_functions()` + 实测出瓦片 |
| GeoParquet 是标准 1.0.0（含 `geo` metadata、`bbox`、`geometry_types`） | `parquet_kv_metadata()` |
| 1M 点建表 0.6 s；单瓦片冷启动 260 ms；常驻 55 ms/瓦片 | `/usr/bin/time -p` |
| `duckdb` 在 `process.env.PATH` 首位 | `apps/desktop/src/main/runtime.ts:131` |
| 插件 main 是主进程里的 ESM，可用 Node API | `packages/plugin-host/src/plugin-host.ts:1299` |
| main ↔ UI 双向 RPC（`handle/invoke/emit/on`） | `packages/plugin-api/src/types.ts:1681` |
| `@` 上下文 provider 返回 `{search, resolve}` | `plugins/builtin/files/ui/context.mjs` |
| MapLibre GL 最新 v6.20.0，球面投影自 v4 | `npm view maplibre-gl` |

---

## 7. 实现时踩到的坑

每一条都是实测出来的，都写进了对应文件的注释。留在这里是因为它们会再咬人。

| # | 现象 | 原因 |
| --- | --- | --- |
| 1 | 写进 stdin 的语句被完全忽略，还不报错 | `-no-stdin` 的意思是**不读标准输入**，加了就是彻底不理 stdin |
| 2 | 查询「超时」，其实没超时 | duckdb CLI 按**分号**切语句。少了分号，`LOAD spatial` 会把下一行当续行，拼成语法错误 |
| 3 | 分不清语句成功还是失败 | 成功时 stdout 空、失败时 stdout 也空（错误在 stderr）。加哨兵查询把「结束」变成可观测事件 |
| 4 | 瓦片字节是乱码 | `-json` 下 BLOB 是 `\x` 转义**字符串**，不是二进制。SQL 侧 `base64()` |
| 5 | 表在库里、能查，但目录永远空 | `-json` 的输出是多行美化数组，按行 parse 两个半截都失败，被当成「无输出」吞掉。按括号深度切 |
| 6 | 库打不开，报 `st_transform is not in the catalog` | WAL 回放发生在扩展 LOAD **之前**。异常退出留下的 WAL 里有 spatial 调用，回放时扩展还不在 |
| 7 | `information_schema.columns` 查不到列 | `CREATE TABLE AS SELECT` 建的表不在该视图里。用 `duckdb_columns()` |
| 8 | `ST_SRID` 不存在 | 这版 spatial 用 `ST_CRS` / `ST_SetCRS` |
| 9 | 几何列全部漏掉 | `data_type` 是 `GEOMETRY('EPSG:4326')`，不是裸的 `GEOMETRY` |
| 10 | 插件 active 但工具是 0 | `registerTool` 在 `ctx.agent` 下，不是 `ctx` 顶层。而且它返回 Promise，不接住的话失败是静默的 |
| 11 | 打包后插件起不来 | `src/` 不进 zip。main 要先 bundle 成 `dist/main.mjs` |
| 12 | 地图不动，但 Agent 说视口改了 | `viewport` RPC 没推状态，界面不知道。要区分 `from: "ui"`（不回推）和工具调用（回推） |
| 13 | 面板上的 zoom 一直停在打开时的值 | 用户滚地图时 main 只存不推。补一个轻量 `viewport` 事件 |
| 14 | `-json` 输出被按行切碎，目录永远空 | 输出是多行美化数组，必须按括号深度切完整 JSON |
| 15 | MapLibre 重建 source 后仍用旧瓦片 | 它有自己的内存缓存，版本号要编进 URL（`?v=N`） |
| 16 | 改了样式但颜色没变 | 瓦片里没带那个字段，`["get",field]` 拿到 null 落第一档 |
| 17 | ColorBrewer Greens 起点在浅底图上看不见 | `#f7fcf0` 近乎白色，换蓝系并抬高起点 |
| 18 | `ST_Area_Spheroid` 返回 0 | 它要求经纬度输入，喂 3857 会静默返回 0 |
| 19 | `ST_AsGrid` 报「不支持点」 | 点聚合改用 `ST_QuadKey` |
| 20 | `<->` KNN 运算符不存在 | 这版 spatial 没有，nearest 连接用 `ST_Distance` 排序 |
| 21 | duckdb httpfs 读 HTTP 路径不支持 `*` glob | `allow_asterisks_in_http_paths` 也救不了，仍 404；要用 S3 list API 拿清单 |
| 22 | 密集数据下点糊住整张图 | 半径固定 4px 不行，要随 zoom 插值 |
| 23 | 3D 建筑被点压住 | MapLibre 按 addLayer 顺序叠，extrude 要最后加 |
| 24 | 空间连接报 `Referenced table "o" not found` | 硬编码了 `o.geom`，而 Overture 的列叫 `geometry`。要查真实列名 |
| 25 | 升级到 maplibre 6 后 `import maplibregl from "maplibre-gl"` 直接构建失败 | 6.0 取消了默认导出，改 `import * as maplibregl` |
| 26 | 地图全白，但 `getStyle()` 正常、图层都在、`queryRenderedFeatures` 返回 0 | **maplibre 6 的 worker 起不来**。它用 `import.meta.url` 拼 `./maplibre-gl-worker.mjs`，且只认 `http(s)`；面板模块的 `import.meta.url` 是 `wander-plugin://<id>/r<n>/dist/panel.mjs`，直接返回空串。必须 `setWorkerUrl()` 指过去，worker 文件要随包分发（见 `vite.config.mjs` 的 `copyMapWorker`）。**协议本身没问题** —— `wander-plugin://` 下 `new Worker(url, {type:"module"})` 实测能加载，缺的只是「自己算地址」 |
| 27 | 同上，排查时以为瓦片是空的 | worker 挂了的表现是**瓦片永远停在 `loading`**，`queryRenderedFeatures` 和 `querySourceFeatures` 都返回 0，且**不报错**。判断依据是 `style.tileManagers[id]._inViewTiles._tiles` 里的 `state` |
| 28 | `ALTER COLUMN … TYPE GEOMETRY USING ST_Transform(…)` 之后瓦片全空 | **它会把 CRS 抹掉**，`ST_CRS()` 变 null，`ST_Intersects` 抛 "Source geometry must have a coordinate reference system"。要再 `ALTER COLUMN … TYPE GEOMETRY('EPSG:3857')` 补回来 |
| 29 | 用 `UPDATE … SET geom = ST_SetCRS(geom, …)` 补 CRS 无效 | 值上的 CRS 会被**裸 `GEOMETRY` 类型声明**吞掉。只有改列类型才管用 |
| 30 | 框选 106 个要素导出成 514 行 | 按「属性组合」回查会撞车（同类快餐店属性完全相同）。每张表加 `_gid`（`row_number()`），选中集存 id 不存属性 |
| 31 | 框选框出来了但一个都没选上 | MapLibre 拖完框会**补发一次 `click`**，把刚写好的选中集清空。框选模式下要挡住 click |
| 32 | `_gid` 取不到，`ids` 永远是空数组 | 先把它从属性里 `delete` 了，后面又去读。要先存局部变量再删 |
| 33 | 底图拉不下来时数据图层也画不出来 | 判 `isStyleLoaded()` 等于把数据图层绑在底图网络上。改判 `getStyle()?.layers?.length > 0`，并听 `styledata` 而不是一次性的 `once("load")` |
| 34 | 加了 `useRef` 但没加进 import，整个面板白屏 | `useRef is not defined` 在运行时才炸，构建期不报。React 面板白屏且插件状态还是 `active` |
| 35 | `panel.hello` 报 `No RPC handler` | 面板在渲染进程先挂载，插件 main 在 worker 里异步激活。要重试（250ms × 20 次） |
| 36 | 代码模式 `jumpTo` 报成功但地图没动 | main 里的 `viewport` 还是旧值，`pushState` 后 React 用旧视口重渲染把它拉回去。挪完要主动 `rpc.invoke("viewport", {…, from:"ui"})` |
| 37 | 「改名」之后刷新就变回去了 | 原来只 `Object.assign(layer, {table})`，库里表还是旧名，`readTables` 发现目录项不存在就当幽灵扔掉。要 `ALTER TABLE … RENAME TO …` |
| 38 | 有依赖的表改名报 `Cannot alter entry … because there are entries that depend on it` | 这不是 bug，是 DuckDB 的真实依赖图在保护 —— 比「SQL 里提没提过」那种启发式强得多。不用自己实现「被引用就不能改名」 |
| 39 | 脚本里 `ST_Centroid` 的坐标喂给 `map.jumpTo` 报 latitude 越界 | 数据是 3857（米）。要 `ST_Transform(…, 'EPSG:3857', 'EPSG:4326')` 再传给地图 |
| 40 | 表格里点第 3 行，拿到的却是全表第 3 行 | `feature.get` 原来用 `LIMIT 1 OFFSET n`，而表格是筛过/排过序的。改成按 `_gid` 查 |
| 41 | `feature.get` 报 `Referenced column "geometry" not found` | 中心点那条 SQL 拼进了 `* EXCLUDE (geom)` 的外层查询，外层已经没这列了。要单独查 |
| 42 | 一条慢查询超时之后，整个工作台像死了 | 超时只 `reject`，查询还在 duckdb 里跑、`busy` 还是 true，后面全排队。要强杀进程 + 下次查询自动拉起 |
| 43 | 强杀之后所有查询回「数据库未就绪」 | `ready` 表示「工作区可用」而不是「此刻有进程」。置 false 会让 17 处守卫全挡掉。进程在不在看 `this.child` |
| 44 | 强杀之后整张表消失（WAL 变 `wal.broken-*`） | SIGKILL 让 WAL 里未合并的改动变成回放失败（WAL 可能带 `ST_Transform`，而回放早于 spatial LOAD），整个库打不开。**写操作落地就 CHECKPOINT**（100 万行 4ms），按语句类型在 `#drain` 里自动做 |
| 45 | 分析跑一步就把面板关掉，多步分析做不下去 | `onDone` 里 `setDrawer("layers")` 等于每步都关面板。改成留在分析面板，`setActiveTable` 让结果直接成为下一步输入 |
| 46 | 打开分析面板看到「先选一个图层」，而图层名在另一个面板里 | `activeTable` 从 null 起步。改成默认用第一个可见图层 |
| 47 | 图层面板列表首项其实是最底层（被后面所有图层盖住） | 数组顺序就是绘制顺序。用户按 QGIS/PS 的习惯读会反。挪层用「把它挪到某一层前/后面」的语义，别用下标 |
| 48 | 设了图层过滤，整层静默变空 | 过滤字段不在瓦片里 → `["get", field]` 拿到 null → 全部判为不匹配。`tileColumns` 要把 `filter.field` 也算进去 |
| 49 | 改过滤条件每次都重出全部瓦片 | 只有**字段**变了才需要失效瓦片（新列不在旧瓦片里）。改值/改关系只影响渲染，不该重出 —— 人是反复试值的 |
| 50 | 导出的 Shapefile 没有 `.prj`，别人打开不知道坐标系 | `ST_Transform` 的返回值不带 CRS 声明，写不出 `.prj`。要 `ST_SetCRS(ST_Transform(…), 'EPSG:4326')` 包一层 |
| 51 | Shapefile 字段名被 GDAL 静默截断到 10 字符 | 自己截并给冲突的加序号，再把改名清单报给用户 —— 别让人在 QGIS 里才发现列名对不上 |
| 52 | 想在插件 main 里弹「保存到哪」的对话框 | 拿不到：`api.ui` 只在渲染进程，而 `saveTextFile` 在内容为空时连对话框都不弹就返回 undefined。改成固定落到工作区 `exports/` + 界面调 `files.reveal` |
| 53 | 面积算出来在高纬度偏大 1.7 倍 | 3857 是等角投影，面积不是等积的。要么先转经纬度用球面公式，要么 `ST_Area_Spheroid` —— 用平面公式会错得很安静 |
| 54 | 顶栏按钮挤成两行、竖着排 | 7 个文字按钮 + 坐标 + 缩放，实测在 301px 里溢出 12px。**改字号治不了根** —— 问题是按钮数量的宽度总和。四个面板开关改 13px 图标（26→24px 一个），省出 100px |
| 55 | 「测量」被压成上下两个字 | 中文没有词边界，flex 一收缩就从两个汉字之间断。`white-space: nowrap` + `flex: none` |
| 56 | 面板再窄一点又溢出，但已经不能删按钮了 | `@container` 在 `.gis-root` 上做锚点（宽度由应用侧栏决定，插件预知不了），240px 以内把最后一个文字按钮也换成图标。220/240/280/317 全部 0 溢出 |
| 57 | 右下角坐标被抽屉盖住 | 抽屉在 317px 面板里几乎占满整宽、z-index 更高。**要抬它的 `bottom` 而不是缩 `max-height`** —— 抽屉高度是内容决定的，内容少时缩 max-height 完全没效果 |
| 58 | `svg` 用 `inset: 0` 只覆盖了左上角 300×150 | SVG 有默认固有尺寸，`inset` 对替换元素只定偏移不定尺寸。要显式 `width/height: 100%` |
| 59 | 热力图整片一个颜色，看不出热点 | 只有一个色阶的深浅变化没用 —— 蓝色本来就是底图水系/绿地的主色。要蓝→绿→黄→红的**相位差**，不是明度差 |
| 60 | 悬停提示只有 `_gid 8510` | 加了 `_gid` 之后，`if (wanted.size === 0)` 永远不成立，「没有样式字段就带前几列」那段从没执行过。**加一个「永远存在」的元素会让所有「集合空不空」的判断失效** |
| 61 | 点 POI 却选中了它脚下的建筑面 | `queryRenderedFeatures` 按绘制顺序返回，POI 图标下面压着建筑轮廓、街区边界。按几何类型排序：点 < 线 < 面。同时要过滤掉 `visibility: none` 的图层（隐藏图层照样能命中） |
| 62 | 表格的「筛选条件」左边莫名多出 30px 缩进 | `.gis-filter` 类名被表格筛选条和图层属性筛选同时使用，后定义的覆盖前面的。两套东西必须两套类名 |
| 63 | SQL 报错显示 `Error invoking remote method… Error: Error: Catalog Error:` | Electron RPC 包装 + 自己的 rethrow + DuckDB 异常类名，三层前缀挤在一行，317px 里真正有用的半句被挤出屏幕。要剥掉前缀 |
| 64 | 选中条压在 SQL 报错上读不全 | 选中条 z-index 7 高于抽屉的 6。调 z-index 解决不了（两者都要能读能点），也不能靠 `bottom: calc(抽屉高 + 10px)`（抽屉高度是内容决定的，CSS 拿不到）。改成抽屉打开时选中条贴右上角 |
| 65 | 选中条明明只有两行却占 160px 高 | `top` 和 `bottom` 同时有值时，绝对定位元素会被拉满。要 `bottom: auto` |
| 66 | 空状态里按钮插进句子中间，一句话劈成两半 | 容器没有 `display: flex`，`<span>`（inline）和 `<button>`（inline-block）在同一行流动。**文字和控件放进同一个流式容器一定会被拆开** —— 这个项目里这是第三次（前两次是「重置可以回到预设列表」和 `pe-foot`） |
| 67 | 「加载示例数据」按钮从来不出现 | `demo.available` 探测没重试。面板先挂载、插件 main 异步激活，第一次必然 `No RPC handler`。**跟 `panel.hello` 完全相同的时序问题，修一个的时候要想想还有没有别处也在启动期调 RPC** |

## 8. 还没定的事

这些不阻塞开工，但要在对应里程碑之前想清楚：

- **表名重命名。** Agent 引用的表名是 SQL 标识符，人在界面上改名后它就找不到了。
  规则应该是「被引用过就不能改名，要改就是复制成新表 + 旧名留视图」。M5 之前要落地。
- **大数据分片。** 现在不做 GeoParquet 分区，靠 row group 的 min/max 统计做裁剪。
  真的卡了再说。
- **离线底图。** 现在断网就不显示底图，只画数据。本地瓦片是后续的事。
- **多工作区。** 目前一个工作区一个 duckdb 文件。