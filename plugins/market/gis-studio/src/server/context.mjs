/**
 * `@` 上下文：把「现在在看什么」带给模型。
 *
 * 没有这个，模型每次都要问「你有几层数据、叫什么、范围在哪」。有它，它能直接
 * 看当前视口和图层，说出「把视口里那两个图层求交」这种话。
 *
 * 两种引用：
 *   @gis:viewport  当前缩放、中心、范围，以及每层有多少要素
 *   @gis:layer     某一层的字段和前几行
 */
export function createProvider(api) {
  /** 缓一秒：`@` 每敲一个字都会调 search，每次都问主进程太重。 */
  let cached = null;
  let cachedAt = 0;

  const load = async () => {
    if (cached && Date.now() - cachedAt < 1000) return cached;
    cached = (await api.rpc.invoke("state")) ?? { layers: [], viewport: null };
    cachedAt = Date.now();
    return cached;
  };

  return {
    async search(query) {
      const state = await load();
      const layers = state.layers ?? [];
      const needle = String(query ?? "").trim().toLowerCase();

      const items = [
        {
          id: "viewport",
          label: "当前视口",
          detail: formatViewportDetail(state.viewport),
          kind: "gis",
        },
        ...layers.map((layer) => ({
          id: `layer:${layer.id}`,
          label: layer.label,
          detail: `${layer.rowCount ?? 0} 行${layer.geomColumn ? "" : " · 无几何"}`,
          kind: "gis",
        })),
      ];

      if (!needle) return items.slice(0, 8);
      return items
        .filter(
          (item) =>
            item.label.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle),
        )
        .slice(0, 8);
    },

    async resolve(id) {
      const state = await load();
      if (id === "viewport") {
        return { label: "当前视口", text: describeViewport(state) };
      }
      const layerId = String(id).replace(/^layer:/, "");
      const layer = (state.layers ?? []).find((l) => l.id === layerId);
      if (!layer) return { label: id, text: `（找不到图层 ${layerId}）` };
      let sample;
      try {
        sample = await api.rpc.invoke("table.describe", { table: layer.table });
      } catch {
        sample = null;
      }
      return { label: layer.label, text: describeLayer(layer, sample) };
    },
  };
}

function formatViewportDetail(viewport) {
  if (!viewport) return "无";
  const [lon, lat] = viewport.center ?? [0, 0];
  return `${lon.toFixed(2)}, ${lat.toFixed(2)} · z${Number(viewport.zoom ?? 0).toFixed(1)}`;
}

function describeViewport(state) {
  const viewport = state.viewport ?? {};
  const [lon, lat] = viewport.center ?? [0, 0];
  const lines = [
    `<gis-viewport zoom="${Number(viewport.zoom ?? 0).toFixed(2)}" center="${lon.toFixed(4)},${lat.toFixed(4)}">`,
    `当前视口：中心 ${lon.toFixed(4)}, ${lat.toFixed(4)}，缩放 ${Number(viewport.zoom ?? 0).toFixed(2)}`,
  ];
  const layers = state.layers ?? [];
  if (layers.length === 0) {
    lines.push("还没有图层。");
  } else {
    lines.push("图层：");
    for (const layer of layers) {
      const parts = [`- ${layer.table}`, `${layer.rowCount ?? 0} 行`];
      if (!layer.geomColumn) parts.push("没有几何列");
      if (!layer.visible) parts.push("当前隐藏");
      lines.push(parts.join(" · "));
    }
  }
  lines.push("</gis-viewport>");
  return lines.join("\n");
}

function describeLayer(layer, sample) {
  const lines = [
    `<gis-layer table="${layer.table}" geometry="${layer.geomColumn ?? "none"}">`,
    `表 ${layer.table}（显示名 ${layer.label}），${layer.rowCount ?? 0} 行。`,
  ];
  if (layer.columns?.length) lines.push(`字段：${layer.columns.join(", ")}`);
  const rows = sample?.sample ?? [];
  if (rows.length) {
    lines.push("样本：");
    for (const row of rows) {
      lines.push(`- ${JSON.stringify(row)}`);
    }
  }
  lines.push("</gis-layer>");
  return lines.join("\n");
}