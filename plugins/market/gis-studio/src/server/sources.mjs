/**
 * 数据源管理。
 *
 * 和「图层」的关系：**数据是底料，图层是它的画法。**
 *
 * 一份数据（一张表）可以挂多个图层 —— 同一个 POI 表，一个图层按分类着色，
 * 另一个图层做热力图，两者同时显示、各自调样式。反过来，删掉一个图层不该
 * 动数据本身；而删掉数据源，它的所有图层都得跟着走（否则图层指向一张不
 * 存在的表，地图上什么都不会出现，也不报错）。
 *
 * 这里只放**跟数据本身有关**的动作：增删、改名、元信息、预览。样式、显隐、
 * 排序都在图层那边。
 */

/**
 * 一份数据源在界面上需要的东西。
 *
 * 除了「现在长什么样」（行数、字段），还带**出处**：从哪个文件来的、
 * 什么时候进来的、什么坐标系。这三样是专业平台里数据源的基本身份 ——
 * 没有它，「这份数据是什么」只能靠表名猜。
 *
 * 出处不存库：它在导入那一刻就定了，之后不会变，所以放 `ctx.store` 里。
 * 坐标系反过来要现查 —— CRS 可能被 `ST_SetCRS` 改过，存下来就过期了。
 */
function describeSource(table, meta) {
  return {
    /** 数据源 id。现在等于库里的表名，将来拆表时再换。 */
    id: table.name,
    table: table.name,
    /** 显示名。默认就是表名，人改过就跟着改。 */
    label: table.label ?? table.name,
    rowCount: table.rowCount ?? 0,
    columns: table.columns ?? [],
    geomColumn: table.geomColumn ?? null,
    /** POINT / LINESTRING / POLYGON —— 瓦片剔除按类型分流。 */
    geomType: table.geomType ?? null,
    /** 字段数单独给一下，列表里要显示「12 个字段」。 */
    columnCount: (table.columns ?? []).length,

    /* ---- 出处 ---- */
    /** 原始文件名。示例数据没有文件名，给 null。 */
    origin: meta?.origin ?? null,
    /** 导入时间（ISO 字符串）。老数据没有这个字段，就是 null。 */
    importedAt: meta?.importedAt ?? null,
    /** 数据自己声明的坐标系，例如 `EPSG:4326`。 */
    crs: table.crs ?? null,
    /** 空间范围 `[west, south, east, north]`。没有几何就是 null。 */
    bbox: table.bbox ?? null,
  };
}

/**
 * 从库里的表 + 已有的元信息组装数据源列表。
 *
 * `known` 是上一次的 Map，用来保住「人改过的显示名」这类库里查不到的东西。
 * `meta` 是出处（原始文件 / 导入时间），key 是表名 —— 见 `main.mjs` 的 `sourceMeta`。
 */
export function buildSources(tables, known, catalog, meta) {
  /*
   * 显示名从哪儿来。
   *
   * 库里只存表名，而「北京 · 兴趣点」这种名字是导入时人给的 —— 它挂在**图层**
   * 上（每个图层有自己的 label）。所以取主图层（`id === table`）的那个，
   * 没有就退回数据源自己记的，再退回表名。
   */
  const labelOf = new Map(
    (catalog ?? []).filter((layer) => layer.id === layer.table).map((layer) => [layer.table, layer.label]),
  );

  /*
   * 出处（原始文件、导入时间）存在 `meta` 里，key 是表名。
   *
   * 它跟 `known`（上一份 state 的 Map）分开：`known` 是每次重算的，
   * 而出处是导入那一刻写下的、之后不再变的事实。
   */
  const next = new Map();
  for (const table of tables) {
    const saved = known?.get(table.name);
    next.set(
      table.name,
      describeSource(
        { ...table, label: labelOf.get(table.name) ?? saved?.label ?? table.name },
        meta?.get(table.name),
      ),
    );
  }
  return next;
}

/**
 * 把「主图层」之外的同源图层接回去。
 *
 * `mergeCatalog` 每个表只产出一条（那是「新建数据时给一个默认图层」的语义），
 * 但一份数据可能挂了多个图层 —— 主图层之外的那些必须原样保留，否则每跑一次
 * `buildState` 它们就消失一次。
 *
 * 顺序也保住：主图层按 mergeCatalog 的位置，附加图层插在它后面。
 */
export function reattachExtraLayers(merged, previous) {
  const extras = new Map();
  for (const layer of previous ?? []) {
    // `id === table` 的是主图层，mergeCatalog 已经产出了；其余是附加的。
    if (layer.id === layer.table) continue;
    const bucket = extras.get(layer.table) ?? [];
    bucket.push(layer);
    extras.set(layer.table, bucket);
  }
  if (extras.size === 0) return merged;

  const result = [];
  for (const layer of merged) {
    result.push(layer);
    for (const extra of extras.get(layer.table) ?? []) result.push(extra);
  }
  return result;
}

/**
 * 数据源被删掉时，它的图层怎么处理。
 *
 * 返回要删掉的图层 id。**不在这里做删除** —— 调用方按自己的顺序来
 * （先停瓦片、再改目录），这个函数只回答「哪些牵连到了」。
 */
export function layersOfSource(catalog, sourceId) {
  return catalog.filter((layer) => layer.sourceId === sourceId).map((layer) => layer.id);
}

/**
 * 给一份数据新建图层时，下一个可用的 id。
 *
 * 同一份数据可以有 `demo_places`（主图层）、`demo_places-2`、`demo_places-3`…
 * 不用 UUID：图层 id 会出现在瓦片的 URL 里，可读的 id 排查起来省事得多。
 */
export function nextLayerId(catalog, sourceId) {
  if (!catalog.some((layer) => layer.id === sourceId)) return sourceId;
  let index = 2;
  while (catalog.some((layer) => layer.id === `${sourceId}-${index}`)) index += 1;
  return `${sourceId}-${index}`;
}

/**
 * 一份数据能怎么画，取决于几何类型。
 *
 * 「热力图」对线面没有意义，而人不会想知道这件事 —— 直接不给那个选项。
 */
export function renderOptionsFor(geomColumn) {
  // 没有几何列 = 纯属性表，根本不该出现在地图上。
  if (!geomColumn) return [];
  return ["auto", "heatmap", "extrude"];
}