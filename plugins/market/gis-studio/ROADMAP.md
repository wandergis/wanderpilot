# gis-studio — 能力差距与迭代计划

对照 QGIS、Kepler.gl 这类专业工作台，看现在缺什么、哪些能靠 DuckDB 现成做掉。

现状：能导入、能出瓦片、能看、能跑 SQL、Agent 能操作。**算得出，但看不出，也管不起来。**

---

## 一、专业工作台的能力盘点

### QGIS（桌面 GIS 的基准）

| 能力 | 现在我们有没有 |
| --- | --- |
| 图层栈：拖拽排序、分组、透明度、混合模式 | 有列表，无排序、无分组 |
| 符号化：单值、分级、分类、按字段驱动 | **只有固定颜色** |
| 标注：字段作标签、避让、优先级 | **完全没有** |
| 属性表：排序、筛选、字段计算、统计 | 只读预览 100 行 |
| 选择集：点选、框选、按表达式选 | **完全没有** |
| 空间分析：缓冲、求交、联合、简化 | DuckDB 全有，**但没有入口** |
| 坐标系统：显示、转换、投影 | 内部统一 3857，**用户看不到** |
| 图层来源：文件、数据库、WMS、XYZ | 只有文件 |

### Kepler.gl（可视化侧最成熟）

| 能力 | 现在我们有没有 |
| --- | --- |
| 图层类型：点/线/面/弧/六边形/热力/格网/3D | **只有点/线/面三种** |
| 按字段着色（渐变、分位、分级） | **没有** |
| 按字段定半径 / 高度 / 描边 | **没有** |
| 3D 拉伸（extrude） | **没有** |
| 时间轴过滤 | **没有** |
| 数据过滤面板 | **没有** |
| 图层内交互（tooltip、点击高亮） | **没有** |

---

## 二、DuckDB 能直接支撑的（已实测）

这一节是底气所在 —— 下面这些全部实测通过，不需要另写算法：

| 函数 | 用途 |
| --- | --- |
| `ST_Buffer` / `ST_Intersection` / `ST_Union` / `ST_MemUnion_Agg` | 缓冲区、求交、合并 |
| `ST_Centroid` / `ST_ConvexHull` / `ST_MakeValid` | 中心点、凸包、修几何 |
| `ST_Simplify` / `ST_SimplifyPreserveTopology` / `ST_CoverageSimplify` | 简化（出瓦片时按 zoom） |
| `ST_Area` / `ST_Area_Spheroid` / `ST_Length` / `ST_Length_Spheroid` | 面积长度，椭球版更准 |
| `ST_DWithin` / `ST_DWithin_Spheroid` / `ST_Distance_Spheroid` | 邻近查询 |
| `ST_Contains` / `ST_Within` / `ST_Overlaps` / `ST_Touches` | 空间谓词（全 DE-9IM） |
| `ST_ClusterDBSCAN` / `ST_ClusterKMeans` | **聚类**（窗口函数） |
| `ST_AsGrid` / `ST_QuadKey` | **网格聚合**（hexbin / 格网的基础） |
| `ST_Extent` / `ST_Extent_Agg` | 范围统计 |

SQL 侧还能白拿：`quantile_cont` / `median` / `stddev` / `corr` / `regr_*` —— 属性表统计和分级着色需要的分位数全都有。

**没有的**：H3 索引、真正的六边形网格（`ST_Hexagon` 不存在，但 `ST_AsGrid` 的方形格网够用）。

---

## 三、迭代计划

按「用户能立刻感知到的价值」排序，不是按技术难度。

### P0 — 让地图看得懂（符号化 + 标注）

没有这两样，再多数据也只是一堆同色圆点。

- **按字段着色**：单色 / 分级（`step` 表达式）/ 连续渐变（`interpolate`）/ 分类（`match`）
- **按字段定尺寸**：点半径、线宽
- **标注**：字段值作 label，带避让和优先级
- **样式面板**：在图层抽屉里展开每个图层的样式，改完立刻生效

技术要点：MapLibre 表达式已经支持 `get` / `step` / `interpolate` / `match`，只要把图层的样式描述翻译成 `paint` 值。

### P1 — 让数据管得起来（属性表 + 选择集）

- **属性表**：排序、按列筛选、列宽拖拽、虚拟滚动（十万行不卡）
- **统计面板**：数值列的 min/max/mean/median/stddev，直方图
- **选择集**：点选、框选、按表达式选、反选、清除
- **选中高亮**：`feature-state`（不重新请求瓦片）
- **选中后操作**：导出选中、按选中过滤、统计选中

### P2 — 让分析跑得起来（空间分析面板）

把 DuckDB 那些函数变成可点的一步操作：

| 操作 | 落到的 SQL |
| --- | --- |
| 缓冲区 | `ST_Buffer(geom, r)` |
| 求交 / 联合 / 差集 | `ST_Intersection` / `ST_Union` / `ST_Difference` |
| 中心点 / 凸包 | `ST_Centroid` / `ST_ConvexHull` |
| 简化 | `ST_Simplify(geom, tol)` |
| 聚类 | `ST_ClusterDBSCAN(...) OVER ()` |
| 网格聚合 | `ST_AsGrid` + `GROUP BY` |
| 邻近统计 | `ST_DWithin` + 计数 |
| 距离/面积计算 | `ST_Distance_Spheroid` / `ST_Area_Spheroid` |

每个都产出**新表 + 新图层**，原始数据不动。

### P3 — 更多可视化类型（Kepler 那套）

- 热力图（MapLibre `heatmap` 图层，直接支持）
- 聚类（Vec<Feature> 聚成圆，带计数）
- 六边形/格网聚合
- 3D 拉伸（`fill-extrusion`，按字段定高度）
- 弧线（起点终点连线，适合 OD 数据）

### P4 — 交互与打磨

- 要素点选 → 属性面板
- Tooltip（悬停显示字段）
- 时间轴过滤
- 底图切换（在几个 OpenFreeMap 样式间选）
- 图层分组与排序

---

## 四、不做的

明确划出去，免得摊子铺太大：

- **地图排版出图**（QGIS 的 print layout）—— 这是另一个产品
- **栅格处理**（DEM、影像）—— DuckDB spatial 不支持 raster
- **拓扑编辑**—— 需要编辑会话、约束引擎，工作量是现在整个插件的数倍
- **WMS / WFS 服务**—— 先把文件这条路走扎实
- **多用户协作**—— 本地工作台，不是 Web 平台

---

## 五、下一步先做哪块

**先做 P0 的符号化。** 理由：

1. 现在所有图层都是一色圆点，数据再多也读不出信息
2. DuckDB 已经能算分位数，分级着色只差把结果翻译成 MapLibre 表达式
3. 它立刻改变观感 —— 同样的数据，一眼能看出分布

做完 P0 再做 P1，因为选择集要落在属性表上才有用。