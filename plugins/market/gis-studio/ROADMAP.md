# gis-studio — 现在能做什么，还差什么

对照 QGIS、Kepler.gl 这类专业工作台。**前四轮迭代都已完成**，下面是实际状态。

---

## 一、已经能用的

### 数据

- 导入 GeoJSON / Shapefile / GeoPackage / KML / GPX / FlatGeobuf / GeoParquet，
  以及带 `lon`/`lat` 的 CSV
- 导入时自动转 3857、建空间索引、算行数和列名
- 每张表带 `_gid` 主键，选中/导出靠它回查
- **导出 GeoPackage / GeoJSON / Shapefile / KML / FlatGeobuf / GeoParquet**
  （Shapefile 自动处理 10 字符字段名和 `.prj`）
- 内置北京示例数据（Overture `2026-11-18.0`，7.1 MB，加载约 0.4 秒）

### 看

- 符号化：单色 / 分级（quantile / equal / 手动）/ 连续渐变 / 分类
- 按字段定尺寸、按字段定透明度
- 标注：字段值作 label
- 渲染方式：点、线、面、**热力图**、**3D 拉伸**
- zoom 简化（低 zoom 抽稀，高 zoom 细节）
- 图例（与着色共用同一份 breaks，不会画得跟地图不一致）
- 悬停 Tooltip（窄面板边缘自动翻转方向）

### 管

- 属性表：排序（三态）/ 筛选 / 全文搜索 / 分页 / 数值统计
- **点表格一行 → 地图飞过去并高亮它**（反向联动）
- 要素点选（Shift/Cmd 加选）、**框选**（拖矩形选范围内的）
- 选中高亮走 `feature-state`，不重新请求瓦片
- 选中集可存成新表
- 图层显隐、颜色、透明度、重命名、**上下挪顺序**
- **图层属性过滤**：字段 / 关系 / 值，作用在渲染上（不重出瓦片），
  候选值可点选
- **光标经纬度**跟随鼠标显示
- **在图上量距离和面积**：点几个点，双击或 Esc 结束。球面公式
  （3857 平面上算会把面积放大 1.7 倍）

### 算

- SQL 面板：原生 textarea + 表名补全，结果可直接存成表并成图层
- 12 个空间分析操作，结果落新图层：
  buffer / centroid / convexhull / simplify / intersect / union / clip /
  dissolve / clusters / grid / measure / **spatialjoin**
- spatialjoin 支持 intersects / within / contains / nearest

### Agent

8 个工具，全部注册成功（可用 `tools.status` RPC 查）：

| 工具 | 做什么 |
| --- | --- |
| `gis_sql` | 跑任意 SQL，建表改表直接执行 |
| `gis_import` | 导入文件 |
| `gis_layer` | 增删改图层（显隐、样式、标注、改名） |
| `gis_view` | 移地图到指定位置 |
| `gis_publish` | 导出 GeoParquet |
| `gis_selection` | 读当前选中集 |
| `gis_analyze` | 跑空间分析 |
| **`gis_code`** | **写一段 JS 直接操作整个工作台** |

Agent 和界面共享同一份状态：Agent 建了表，图层列表立刻出现；用户在界面上选的要素，
Agent 能读。

### 代码模式（`gis_code`）

多步任务不用来回问。脚本里能查数据、做分析、控地图：

```js
const rows = await gis.sql(`
  SELECT name_1 d, count(*) n FROM demo_places_spatialjoin
  WHERE category='coffee_shop' GROUP BY 1 ORDER BY 2 DESC LIMIT 3`);

for (const r of rows) {
  const c = await gis.sqlOne(
    `SELECT ST_X(g) x, ST_Y(g) y FROM (SELECT ST_Transform(ST_Centroid(geometry),
       'EPSG:3857','EPSG:4326') g FROM demo_districts WHERE name='${r.d}')`);
  await gis.map.jumpTo(c.x, c.y, 13);
}
return rows;
```

实测一句「查出咖啡店最多的 3 个街区，逐个飞过去看」跑完 **8 次工具调用、17 秒**，
Agent 还自己多算了面积和密度（朝阳区 154 家但密度只有 0.19，首都功能核心区 68 家
密度 0.43），并指出「首都功能核心区」是规划区、和东城区有包含关系会重复计数。

**地图 API 是 RPC 代理**：MapLibre 在面板进程里，脚本在插件 main 里。所以
`gis.map.*` 实际是发指令给面板、执行完再回传。面板没开时会明确报
「地图面板没有打开」，不会静默挂住。

---

## 二、还差的

按「用户能立刻感知到的价值」排。

### 值得做

- **时间轴过滤 / 播放**：Kepler 的 playback。**demo 数据里没有任何时间字段**，
  所以这条要先有带时间的数据才能做 —— 现在做出来只是个没有内容的滑杆
- **分屏对比**：两个地图实例联动缩放。MapView 现在是 1150 行的单体组件，
  要做到两个实例共享状态得先拆分，收益（317px 宽的面板里一分为二）也有限

### 做完的（这轮）

- ~~属性表 ↔ 地图反向联动~~ → 点表格一行，地图飞过去、选中、该行高亮
- ~~坐标显示~~ → 光标经纬度显示在 HUD 上
- ~~分析链~~ → 跑完结果自动成为下一次分析的输入，面板不关
- ~~图层排序~~ → 悬停出现上下箭头

### 已经稳的（容易被当成还差的）

### 已经稳的（容易被当成还差的）

- **表名重命名**：走真正的 `ALTER TABLE RENAME`，不是只改目录字段。有依赖的表
  DuckDB 会自己拒绝（`Cannot alter entry "x" because there are entries that depend
  on it`）—— 视图、空间连接结果都算依赖，所以「被引用过就不能改名」这条不需要
  自己实现，数据库已经保证了。

### 明确不做

- **地图排版出图**（QGIS 的 print layout）—— 另一个产品
- **栅格处理**（DEM、影像）—— DuckDB spatial 不支持 raster
- **拓扑编辑**—— 需要编辑会话和约束引擎，工作量是现在整个插件的数倍
- **手绘要素**—— 考虑过 terra-draw / geoman，但它们是「画新几何」，
  而工作台现在没有造数据的需求
- **WMS / WFS 服务**—— 先把文件这条路走扎实
- **多用户协作**—— 本地工作台，不是 Web 平台

### 已知限制

- **面板宽度 317px**：这是应用的布局设置，不该由插件改
- **`fetch` 读不到插件资源**：用 `import` / `XHR` / `new Worker`（详见
  `docs/plugin-api.md` 的「Workers, WASM and other assets」）
- **底图要联网**：断网时不出底图，只画数据

---

## 三、踩过的坑

见 `DESIGN.md` 第 7 节，33 条。都是「代码看起来对、图上什么都没有」那一类，
每条都记了症状和修法。