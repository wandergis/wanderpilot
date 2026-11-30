/**
 * MapLibre 画布。
 *
 * 数据不走 GeoJSON source，走自定义协议 `gis://<layerId>/{z}/{x}/{y}` —— 瓦片由
 * 插件 main 侧的 duckdb 现算。这样十万行数据和一百行数据的打开速度一样：屏幕上
 * 只有当前视口那几十个瓦片。
 *
 * 视口变化时通知 main，它会 +1 generation，让排队中的旧瓦片作废。**光靠客户端
 * abort 不够** —— abort 只是丢掉响应，duckdb 还在算，新 zoom 排在后面越拖越慢。
 */
import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import type { Layer, PanelApi, Viewport } from "./types";

const PROTOCOL = "gis";

/** 断网时用这个极简样式：灰底 + 不请求任何远程资源。 */
const OFFLINE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#e8e6e1" } }],
} as maplibregl.StyleSpecification;

export function MapView({
  api,
  basemap,
  layers,
  viewport,
}: {
  api: PanelApi;
  basemap: string;
  layers: Layer[];
  viewport: Viewport;
}) {
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);
  const registered = useRef(false);
  /** 正在由我们驱动视口时不要再把事件回传给 main，否则会自己推自己。 */
  const quiet = useRef(false);

  /* 初始化一次。 */
  useEffect(() => {
    if (!holder.current || map.current) return;

    if (!registered.current) {
      registered.current = true;
      maplibregl.addProtocol(PROTOCOL, async (params) => {
        /*
         * `gis://cities/6/52/24`。
         *
         * 不能用 `params.url.split("/")` 取段 —— 拆出来是
         * ["gis:", "", "cities", "6", "52", "24"]，只要协议名后面多一个斜杠
         * 就整体错位。用 URL 解析：protocol 去掉冒号，host 是图层，pathname
         * 是 z/x/y。
         */
        const url = new URL(params.url);
        const layerId = url.hostname;
        const [z, x, y] = url.pathname.split("/").filter(Boolean).map(Number);
        try {
          const b64 = (await api.rpc.invoke("tile", { layerId, z, x, y })) as string | null;
          if (!b64) return { data: new ArrayBuffer(0) };
          return { data: base64ToBuffer(b64) };
        } catch {
          return { data: new ArrayBuffer(0) };
        }
      });
    }

    const instance = new maplibregl.Map({
      container: holder.current,
      style: basemap,
      center: viewport.center,
      zoom: viewport.zoom,
      pitch: viewport.pitch,
      attributionControl: { compact: true },
      // 底图拿不到就退回本地灰底，不显示「样式加载失败」的红色提示块。
      failIfMajorPerformanceCaveat: false,
    });
    map.current = instance;
    /*
     * 暴露给调试用。
     *
     * MapLibre 的 source 状态（tile 有没有回、为什么没画）只能从实例上问，DOM 里
     * 看不见。没有这个，出问题时只剩「地图上有东西吗」一个观测点。
     */
    (window as unknown as { __gisMap?: MlMap }).__gisMap = instance;

    instance.on("error", (event) => {
      const message = String((event as { error?: Error }).error?.message ?? "");
      if (message.includes("style") || message.includes("Failed to fetch")) {
        instance.setStyle(OFFLINE_STYLE);
      }
    });

    const syncViewport = () => {
      if (quiet.current) return;
      const center = instance.getCenter();
      void api.rpc.invoke("viewport", {
        center: [round(center.lng), round(center.lat)],
        zoom: round(instance.getZoom(), 2),
        pitch: round(instance.getPitch(), 1),
        // 标上来源：main 看到 "ui" 就不再推状态回来，否则会自己拉自己。
        from: "ui",
      });
    };
    instance.on("moveend", syncViewport);
    instance.on("zoomend", syncViewport);

    return () => {
      instance.remove();
      map.current = null;
    };
    // 只初始化一次；basemap 变化走下面的 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* main 侧改了视口（例如 Agent 调了 gis_view）就飞过去。 */
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const center = instance.getCenter();
    const same =
      Math.abs(center.lng - viewport.center[0]) < 1e-6 &&
      Math.abs(center.lat - viewport.center[1]) < 1e-6 &&
      Math.abs(instance.getZoom() - viewport.zoom) < 1e-3;
    if (same) return;
    quiet.current = true;
    instance.flyTo({
      center: viewport.center,
      zoom: viewport.zoom,
      pitch: viewport.pitch,
      duration: 600,
      essential: true,
    });
    window.setTimeout(() => {
      quiet.current = false;
    }, 800);
  }, [viewport.center, viewport.zoom, viewport.pitch]);

  /* 图层增删改。 */
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;

    const apply = () => {
      const wanted = new Set(layers.map((l) => l.id));
      // 删掉已经不在状态里的
      for (const styleLayer of instance.getStyle()?.layers ?? []) {
        if (!styleLayer.id.startsWith("gis-")) continue;
        const layerId = styleLayer.id.slice(4).replace(/-(fill|line|point|hit)$/, "");
        if (!wanted.has(layerId)) {
          if (instance.getLayer(styleLayer.id)) instance.removeLayer(styleLayer.id);
          if (instance.getSource(`gis-${layerId}`)) instance.removeSource(`gis-${layerId}`);
        }
      }
      for (const layer of layers) {
        upsertLayer(instance, layer);
      }
    };

    if (instance.isStyleLoaded()) apply();
    else instance.once("load", apply);
  }, [layers]);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !basemap) return;
    let cancelled = false;
    fetch(basemap, { method: "HEAD" })
      .then((response) => {
        if (!cancelled && !response.ok) instance.setStyle(OFFLINE_STYLE);
      })
      .catch(() => {
        if (!cancelled) instance.setStyle(OFFLINE_STYLE);
      });
    return () => {
      cancelled = true;
    };
  }, [basemap]);

  return <div className="gis-map" ref={holder} />;
}

function upsertLayer(instance: MlMap, layer: Layer) {
  if (!layer.geomColumn) return;
  const sourceId = `gis-${layer.id}`;
  const url = `${PROTOCOL}://${layer.id}/{z}/{x}/{y}`;

  if (!instance.getSource(sourceId)) {
    instance.addSource(sourceId, { type: "vector", tiles: [url], minzoom: 0, maxzoom: 16 });
  }
  const hidden = !layer.visible;
  const paintVisibility = hidden ? "none" : "visible";

  // 三种几何一起给：点用圆、线用描边、面用填充。MapLibre 会按 feature 的几何类型
  // 各取所需，不匹配的那几层什么也不画。
  const specs: Array<[string, maplibregl.LayerSpecification]> = [
    [
      `${sourceId}-fill`,
      {
        id: `${sourceId}-fill`,
        type: "fill",
        source: sourceId,
        "source-layer": layer.table,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": layer.color, "fill-opacity": 0.28 * layer.opacity },
        layout: { visibility: paintVisibility },
      } as maplibregl.LayerSpecification,
    ],
    [
      `${sourceId}-line`,
      {
        id: `${sourceId}-line`,
        type: "line",
        source: sourceId,
        "source-layer": layer.table,
        filter: ["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]],
        paint: { "line-color": layer.color, "line-width": 1.2, "line-opacity": layer.opacity },
        layout: { visibility: paintVisibility },
      } as maplibregl.LayerSpecification,
    ],
    [
      `${sourceId}-point`,
      {
        id: `${sourceId}-point`,
        type: "circle",
        source: sourceId,
        "source-layer": layer.table,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 4,
          "circle-color": layer.color,
          "circle-opacity": layer.opacity,
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-opacity": layer.opacity,
        },
        layout: { visibility: paintVisibility },
      } as maplibregl.LayerSpecification,
    ],
  ];

  for (const [id, spec] of specs) {
    if (instance.getLayer(id)) {
      instance.removeLayer(id);
    }
    instance.addLayer(spec);
  }
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}