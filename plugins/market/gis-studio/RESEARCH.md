# 三家产品的能力调研

Kepler.gl、CARTO、Foursquare Studio。看它们各自解决什么问题，我们能拿走什么。

调研于 2026-12-01。来源都是官方文档和产品页。

---

## 一、先理清关系

**Foursquare Studio 就是原来的 Unfolded Studio**，而 Unfolded 的创始团队是
**kepler.gl、deck.gl、H3 的作者**。Foursquare 2023 年收购了它。

所以这三家不是三个独立参照，是两条线：

```
kepler.gl ──┐
deck.gl    ──┼──→ Unfolded Studio ──被收购──→ Foursquare Studio
H3         ──┘

CARTO ── 完全独立的一条线，云原生数仓路线
```

这解释了为什么 Kepler 和 FSQ Studio 的能力高度重合 —— 同一个血脉。真正不同的
是 CARTO 那条。

---

## 二、Kepler.gl：可视化交互的基准

定位是「浏览器里的地理数据探索工具」，重交互、轻数据管理。

### 图层类型（14 种）

Point / Arc / Line / Hexbin / Heatmap / Cluster / Icon / Grid / GeoJSON /
H3 / S2 / Trip / Vector Tile / Raster Tile / WMS / Flow / 3D Tile

每种有自己的属性：Color Based On、Opacity、Radius Based On、Height、Stroke、
Coverage、Extruded…

### 交互（这是我们最缺的一块）

| 交互 | 作用 |
| --- | --- |
| **Tooltip** | 悬停显示指标，可配字段、可含图片和超链接，可点击 pin 住 |
| **Brushing** | 刷选高亮 —— 打开后全图变暗，只有光标处的区域亮着 |
| **坐标显示** | 跟随鼠标显示经纬度 |
| **时间轴播放** | 按时间字段播放，可调速、可换 Y 轴成时间序列 |
| **分屏对比** | 同一区域并排显示不同图层，缩放联动 |
| **图例** | 按图层的颜色刻度自动生成 |
| **滤镜面板** | 按字段过滤，作用于所有图层 |

### 其它

3D 视图、球面视图、光效/后期（Ink/Blur/Sepia）、导出图片/数据/地图 JSON/视频。

### 我们能立刻拿的

- **Tooltip** —— 悬停看属性，这是最基本的「数据可读」
- **Brushing** —— 我们已经有 MapLibre，刷选高亮用图层透明度切换就能做
- **坐标显示** —— 一行代码的事
- **图例** —— 分级着色的刻度，必须有，否则颜色没有含义
- **热力图** —— MapLibre 原生 `heatmap` 类型
- **3D 拉伸** —— 原生 `fill-extrusion`
- **分屏对比** —— 两个 Map 实例联动，工作量中等

### 不打算拿的

- 视频导出、后期特效 —— 这是「做演示」的需求，不是分析
- S2 / Trip 图层 —— H3 和 QuadKey 已经够用

---

## 三、CARTO：云原生空间分析的基准

定位完全不同：**把空间分析下推到云端数据仓库（BigQuery/Snowflake/Databricks）**。

### 核心能力

| 能力 | 说明 |
| --- | --- |
| **Analytics Toolbox** | 100+ 空间函数，跑在数仓里 |
| **Workflows** | 可视化拖拽的多步分析编排，编译成原生 SQL 下推执行 |
| **Builder** | 把 SQL 查询变成交互地图和看板 |
| **Dynamic Tiling** | 按需生成瓦片，成本优化 |
| **Pre-generated Tilesets** | 超大数据预先切片 |
| **H3 / Quadbin 空间索引** | 大数据聚合的基础 |
| **Data Observatory** | 上千个现成数据集（人口、基建、天气、遥感） |
| **CARTO for Agents** | 自然语言建地图、配 Workflow、生成应用 |

### 关键洞察：他们也在做 Agentic GIS

CARTO Q2 2026 的发布里明确写了：

> Users describe the outcome they need in plain language. AI agents alongside
> analysts, advise and help build advanced maps, workflows, and analysis.

而且他们走的是 **MCP Tools** 路线 —— 让外部的 coding agent 来驱动 CARTO。

**这对我们有参考价值**：我们的 Agent 已经在插件内部，不需要 MCP 那一层，
起点比他们近。

### 我们能立刻拿的

- **Workflows 的思路** —— 但我们不做拖拽画布。我们做「分析链」：每一步产出一张表，
  下一步可以选上一张。这比拖拽简单，而且和 Agent 的对话天然契合（Agent 说
  「先缓冲再求交」就是链式两步）。
- **Dynamic Tiling** —— 我们已经是了（按需出瓦片）。CARTO 的独特之处是
  「瓦片代表真实数据」的优化，我们暂时不需要。
- **Data Observatory 的思路** —— 内置数据集清单。我们可以给一个「示例数据」
  入口，比空工作区友好。

### 不打算拿的

- 云端数仓下推 —— 我们是本地的，duckdb 就是数仓
- 预生成瓦片集 —— 数据量没到那个级别
- 看板/分享 —— 本地工作台，不是协作平台

---

## 四、Foursquare Studio：大规模 + 数据目录的基准

### 核心能力

| 能力 | 说明 |
| --- | --- |
| **Hex Tiles** | 基于 H3 的下一代切片，大数据交互速度 |
| **SQL Workbook** | 交互式 notebook，结果自动内联成地图 |
| **数据连接器** | 多个数据库直连 |
| **图层类型** | Flow / 3D / Vector / Raster Tile 等 |
| **动画** | 1440p 视频导出，可配轨迹 |
| **数据目录** | 人口、基建、高程、天气、遥感等精选数据集 |
| **空间操作** | expression / extract / group-by / **spatial join** / union |

### 我们能立刻拿的

- **SQL workbook 的形态** —— 我们缺一个 SQL 编辑器。FSQ 的做法是「查询结果
  自动内联成地图」，这比「先查再手动加图层」少一步。
- **spatial join** —— 我们目前只有 `intersect`，没有真正的属性连接。
  「把人口数据连到行政区」是最高频的操作之一。
- **动画/时间** —— 时间轴过滤，看数据随时间变化

### 不打算拿的

- H3 Hex Tiles —— 我们没有 H3 扩展（只有 QuadKey）。如果将来要做，得先确认
  duckdb spatial 是否能装 H3。
- 视频导出、数据目录商业化

---

## 五、三家的共同点（这才是重点）

三家都在做的事，说明这是「专业工作台」的底线，不是加分项：

1. **多层图层栈** + 每层的样式独立配置
2. **按字段驱动可视化**（颜色、尺寸、高度）
3. **属性表**，能排序筛选
4. **空间分析**，结果落成新图层
5. **Tooltip / 悬停看数据**
6. **图例**，让颜色有含义
7. **导出**（图片、数据、配置）

我们前四项有了，**后三项全缺**。

---

## 六、我们的差异化

三家都是**「人操作工具，AI 是附加项」**。CARTO 的 Agent 是「让外部 agent 来调
CARTO 的 MCP」。

我们的起点不同：**Agent 和人在同一个进程里，共享同一份状态**。所以能做到他们
做不到的：

- Agent 改完样式，你立刻看见（不需要重新加载）
- 你在看哪个范围，Agent 知道（`@` 上下文）
- Agent 说「放大到结果」，镜头真的会过去

**这是我们的核心，不该为了对标而丢掉。**

---

## 七、下一步（按「用户能立刻感知」排序）

### P0 — 让颜色有含义（图例 + Tooltip）

现在分级着色做出来了，但**没人知道深蓝代表什么**。图例是必需品不是装饰。

- 图例：按图层的 breaks 生成刻度条，贴在抽屉底部或地图角落
- Tooltip：悬停显示该要素的属性，可配显示哪些字段

### P1 — SQL 编辑器

FSQ 的形态值得抄：查询结果自动变成图层，不用手动加。

- 编辑器带表名/字段补全
- 结果表默认加为图层
- 保留查询历史

### P2 — 空间连接（spatial join）

「把人口数据连到行政区」是最高频的空间操作，我们只有 intersect 没有 join。

- 按「在内部 / 最近 / 相交」三种关系连属性
- 结果带上两边的字段

### P3 — 更多可视化类型

- 热力图（MapLibre 原生）
- 3D 拉伸（`fill-extrusion`）
- 刷选高亮（Brushing）
- 坐标显示

### P4 — 分析链

不是拖拽画布，是「上一步的结果可以作为下一步的输入」。Agent 说「先缓冲再求交」
就是链式两步。

---

## 八、明确不做

- **云端数仓下推** —— 我们是本地 duckdb
- **看板 / 分享 / 协作** —— 本地工作台
- **视频导出 / 后期特效** —— 演示需求，不是分析
- **数据目录商业化** —— 但可以给 2-3 个示例数据集
- **拖拽式 Workflow 画布** —— 分析链用「对话 + 上一步结果」代替，更简单