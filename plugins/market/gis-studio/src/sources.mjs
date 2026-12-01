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

/** 一份数据源在界面上需要的东西。 */
function describeSource(table) {
  return {
    /** 数据源 id。现在等于库里的表名，将来拆表时再换。 */
    id: table.name,
    table: table.name,
    /** 显示名。默认就是表名，人改过就跟着改。 */
    label: table.label ?? table.name,
    rowCount: table.rowCount ?? 0,
    columns: table.columns ?? [],
    geomColumn: table.geomColumn ?? null,
    /** 字段数单独给一下，列表里要显示「12 个字段」。 */
    columnCount: (table.columns ?? []).length,
  };
}

/**
 * 从库里的表 + 已有的元信息组装数据源列表。
 *
 * `known` 是上一次的 Map，用来保住「人改过的显示名 / 备注」这类库里查不到的东西。
 */
export function buildSources(tables, known, catalog) {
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

  const next = new Map();
  for (const table of tables) {
    const saved = known?.get(table.name);
    next.set(
      table.name,
      describeSource({
        ...table,
        label: labelOf.get(table.name) ?? saved?.label ?? table.name,
      }),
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