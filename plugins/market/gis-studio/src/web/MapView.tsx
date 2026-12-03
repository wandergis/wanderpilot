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
import { useEffect, useRef, useState } from "react";
/*
 * maplibre 6 没有默认导出了（6.0 的破坏性变更）。
 *
 * 命名空间导入同时给出类型（`maplibregl.StyleSpecification`）和运行时值
 * （`maplibregl.Map`），所以下面所有引用都不用改。
 */
import * as maplibregl from "maplibre-gl";
import type { Map as MlMap } from "maplibre-gl";
import type { Layer, PanelApi, Viewport } from "../shared/types";
import { colorExpression, sizeExpression } from "../shared/symbology.mjs";
import { layerFilter } from "../shared/filter.mjs";
import { pathMeters, polygonArea, formatDistance, formatArea } from "../shared/measure.mjs";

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
  boxMode,
  onBoxDone,
  onCursor,
  measureMode,
  onMeasureDone,
}: {
  api: PanelApi;
  basemap: string;
  layers: Layer[];
  viewport: Viewport;
  /** 框选模式：地图拖拽让位给画框。 */
  boxMode?: boolean;
  /**
   * 鼠标位置（经纬度），移出地图时传 null。
   *
   * 坐标只有 MapLibre 知道，所以从这里抛出去让 HUD 显示 —— 解密的活交给地图，
   * 外面不用再算一遍投影。
   */
  onCursor?: (position: { lng: number; lat: number } | null) => void;
  /**
   * 测量模式：`line` 量距离，`area` 量面积，`null` 不测。
   *
   * 跟框选一样是「一次性工具」—— 点了开始、量完自己退出。常驻会让人忘了
   * 自己在测量模式，点地图时以为程序坏了。
   */
  measureMode?: "line" | "area" | null;
  /** 量完（按 Esc / 双击结束）回调，把结果交给 HUD 显示。 */
  onMeasureDone?: () => void;
  onBoxDone?: () => void;
}) {
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<MlMap | null>(null);
  /** 合并连续 resize —— 面板从 329 → 0 → 1480 会连着触发好几次。 */
  const resizeTimer = useRef<number | null>(null);
  /** 松手后的落定补帧 —— 保证停下来那一刻尺寸是准的。 */
  const settleTimer = useRef<number | null>(null);
  /**
   * 上一次真正应用到地图上的底图 URL。
   *
   * 用来跳过首帧：建地图时 `style` 已经是这个 basemap，再 setStyle 一次
   * 等于把刚建好的样式扔掉重建。
   */
  const appliedBasemap = useRef<string | undefined>(undefined);
  const registered = useRef(false);
  /** 正在由我们驱动视口时不要再把事件回传给 main，否则会自己推自己。 */
  const quiet = useRef(false);
  /** 每个图层上次画的是哪个内容版本 —— 变了就要重建 source。 */
  const appliedVersion = useRef(new Map<string, number>());
  /**
   * 最新图层的引用。
   *
   * 初始化 effect 只在挂载时跑一次，闭包里拿不到后来的 layers —— 但 mousemove
   * 又要用它把 sourceId 翻成显示名。用 ref 让回调永远读到最新值。
   */
  const layersRef = useRef<Layer[]>(layers);
  layersRef.current = layers;
  /**
   * 悬停提示。
   *
   * 只在有要素命中时为非 null。`rows` 是一组 [字段名, 值] —— 用数组而不是对象，
   * 因为顺序要跟样式里声明的一致，而不是 JSON 的键顺序。
   */
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    layer: string;
    rows: Array<Array<[string, string]>>;
    /** 靠近右/下边缘时翻到光标另一侧，否则提示会跑出可视区。 */
    flipX: boolean;
    flipY: boolean;
  } | null>(null);

  /**
   * 选中集：layerId → 属性签名的集合。
   *
   * 用属性签名而不是要素 id，理由和 main 侧一样 —— MVT 的 id 是瓦片内序号，
   * 缩放一变就对不上。
   */
  const [selected, setSelected] = useState<Map<string, Set<string>>>(new Map());
  /** 给 click 回调读，避免闭包拿到旧值。 */
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  /**
   * 框选的实时矩形（屏幕坐标）。
   *
   * 用一块覆盖在画布上的 div 画，而不是往地图里加一个图层 —— 加图层要走
   * source/paint 更新，拖动时每帧都改会很卡，而这块只是「正在画的东西」，
   * 不该进地图的数据模型。
   */
  /**
   * 地图建成没有。
   *
   * 地图在另一个 effect 里创建，而这个组件的其它 effect 依赖 `map.current`
   * —— ref 变化**不会**触发重渲染，所以「basemap 变了就 setStyle」那个
   * effect 在首帧时 `map.current` 还是 null，直接 return 掉了，之后
   * basemap 变的时候也不会重跑（依赖里只有 basemap）。
   *
   * 用 state 记一下，让依赖能感知到「地图好了」。
   */
  const [mapReady, setMapReady] = useState(false);
  const [dragBox, setDragBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  /**
   * 测量点（经纬度）。点一下加一个点，双击/Esc 结束。
   *
   * 存经纬度而不是屏幕坐标：地图缩放、平移之后屏坐标全废了，而这条测量线
   * 应该跟着地面走。
   */
  const [measurePoints, setMeasurePoints] = useState<Array<[number, number]>>([]);
  const measureModeRef = useRef(measureMode);
  measureModeRef.current = measureMode;
  const onMeasureDoneRef = useRef(onMeasureDone);
  onMeasureDoneRef.current = onMeasureDone;
  const boxModeRef = useRef(boxMode);
  boxModeRef.current = boxMode;
  const onBoxDoneRef = useRef(onBoxDone);
  onBoxDoneRef.current = onBoxDone;
  /** 同上：地图事件里读，避免拿到旧的闭包。 */
  const onCursorRef = useRef(onCursor);
  onCursorRef.current = onCursor;
  /** 上一次框选结束的时间戳 —— 用来压掉 MapLibre 随后补发的那次 click。 */
  const lastBoxAt = useRef(0);


  /* 初始化一次。 */
  useEffect(() => {
    if (!holder.current || map.current) return;

    if (!registered.current) {
      registered.current = true;
      /*
       * worker 必须显式指路。
       *
       * maplibre 6 自己推导 worker 地址的逻辑是：
       *
       *     let e = import.meta.url;
       *     if (!/^https?:/.test(e)) return ``;        // 只认 http(s)
       *     new URL("./maplibre-gl-worker.mjs", e);
       *
       * 而面板模块的 `import.meta.url` 是
       * `wander-plugin://gis-studio/r3/dist/panel.mjs?v=…` —— 不是 http(s)，
       * 于是它返回空串。`new Worker("")` 不抛异常，只是永远不发消息回来。
       *
       * 表现极具误导性：`getStyle()` 正常、图层列表正常、一个错误都不报，
       * 但所有瓦片永远停在 `state: "loading"`，地图全白。
       *
       * 对照实验（很值得记）：去掉这一行，瓦片请求 0 次、渲染 0 个要素；
       * 加上，88 次请求、1525 个要素。
       *
       * 这**不是协议的问题**。`wander-plugin://` 下 `new Worker(url, {type:"module"})`
       * 实测能正常加载，`?worker` 这种标准 Vite 写法也完全可用（试过，worker 正常
       * 回传）。缺的是 **maplibre 自己那套 `/^https?:/` 判断** —— 换到 `app://`、
       * `chrome-extension://` 一样挂，跟我们的协议无关。
       *
       * 所以这里是「配合一个第三方库的配置点」，不是「学一套插件专用 API」。
       * 别的资源（wasm、图片、自己写的 worker）都照常写就行。
       *
       * worker 文件由 vite.config.mjs 的 `copyMapWorker` 拷进 dist，跟 panel.mjs
       * 同目录，所以按 `import.meta.url` 相对定位就行。
       */
      try {
        // `./` 不能省 —— 省了读起来像个包名，而它其实是同目录的文件。
        maplibregl.setWorkerUrl(new URL("./maplibre-gl-worker.mjs", import.meta.url).href);
      } catch {
        // 拿不到就算了，底图会退回离线灰底，至少不崩。
      }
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
        /*
         * 取整。
         *
         * MapLibre 自己填 `{z}` 时给的是整数，但 URL 模板被谁用过一次
         * （手动调试、将来别的地方拼这个地址），小数就会一路传到后端 ——
         * 而 `ST_TileEnvelope` 只接整数，抛错就是整块瓦片没了。
         * 在这里取整，等于把错误挡在最外面。
         */
        const [z, x, y] = url.pathname
          .split("/")
          .filter(Boolean)
          .map((part) => Math.floor(Number(part)));

        /*
         * 调试用：记录瓦片请求。
         *
         * 「地图一片空白但什么都正常」是这个插件最难查的一类问题 —— 瓦片请求
         * 到底发没发，只能从这里看。只留最近 200 条，不占内存。
         */
        const w = window as unknown as { __gisTiles?: string[] };
        (w.__gisTiles ??= []).push(`${layerId}/${z}/${x}/${y}`);
        if (w.__gisTiles.length > 200) w.__gisTiles.shift();

        /*
         * 「没有数据」有三种，必须分开处理：
         *
         *   1. 真的空瓦片（这块范围里没有要素）
         *      → 返回 0 字节是**对**的。地图上就该是空的，别再问。
         *
         *   2. 被 fence 作废的瓦片（`{ stale: true }`）
         *      → **不能返回空**。返回空等于告诉 MapLibre「这块就长这样」，
         *        它不会重试，那个位置会一直空着，直到平移出视野再滚回来。
         *        这正是「缩放中间会有空白」的成因。抛错，让它重试。
         *
         *   3. 网络或数据库出错
         *      → 同上。静默画成空只会让人以为数据没了。
         */
        try {
          const result = (await api.rpc.invoke("tile", { layerId, z, x, y })) as
            | string
            | null
            | { stale: true };

          if (result && typeof result === "object" && "stale" in result) {
            throw new Error("tile superseded");
          }
          if (!result) return { data: new ArrayBuffer(0) };
          return { data: base64ToBuffer(result as string) };
        } catch (error) {
          // 抛出去，不要吞成空瓦片 —— 吞了那块地方就永久留白。
          console.warn(
            `[gis] 瓦片取用失败 ${layerId}/${z}/${x}/${y}:`,
            (error as Error).message,
          );
          throw error;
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
      /*
       * WebGL 上下文参数从 5.x 起挪进了 `canvasContextAttributes`。
       * 原来直接写在 MapOptions 上，类型里早就没有了 —— 报错是 TS2353。
       */
      canvasContextAttributes: {
        // 底图拿不到就退回本地灰底，不显示「样式加载失败」的红色提示块。
        failIfMajorPerformanceCaveat: false,
      },
    });
    map.current = instance;
    // 建图时 `style` 用的就是这个 basemap，记下来 —— 底图那个 effect 靠它
    // 跳过首帧，不用把刚建好的样式扔掉重建一遍。
    // 让依赖 basemap 的 effect 在这次渲染之后能跑起来（ref 赋值不触发渲染）。
    setMapReady(true);
    appliedBasemap.current = basemap;
    /*
     * 暴露给调试用。
     *
     * MapLibre 的 source 状态（tile 有没有回、为什么没画）只能从实例上问，DOM 里
     * 看不见。没有这个，出问题时只剩「地图上有东西吗」一个观测点。
     */
    (window as unknown as { __gisMap?: MlMap }).__gisMap = instance;

    /*
     * 容器尺寸变了就 `resize()`。
     *
     * MapLibre 在创建时把 canvas 的像素尺寸**写死**成当时容器的大小。之后
     * 容器变宽（最典型的是「全屏面板」：329px → 1480px），CSS 会把 canvas
     * 拉伸，但地图内部仍按 329px 计算视口和瓦片 —— 表现是**地图只画左边
     * 那一块，右边一片空白**，而且看起来像是瓦片没加载。
     *
     * 不用 `window.onresize`：面板宽度变化时窗口本身没变，那个事件不触发。
     * 所以用 ResizeObserver，并且只在**真的有尺寸**时 resize。
     *
     * 面板切换的那一帧容器宽度是 0（`hidden` 掉或者还没布局），这时代
     * `resize()` 会让 MapLibre 按 0×0 重算视口 —— 它会把 zoom 归到最小、
     * 中心跑到世界的某个角，然后再也回不来（我实测到 zoom 从 12.4 掉到
     * 3.5，地图跳到了北欧）。
     *
     * 一连串 resize（329→0→1480）合并到下一帧，免得中间态被当成真正的变化。
     */
    /*
     * 尺寸变化 → `resize()`。
     *
     * ## 三套机制换来一次闪烁
     *
     * 原来同时挂了 ResizeObserver（观察两个元素）、150ms 轮询、以及 load
     * 后补一次。每一套都会调 `instance.resize()`，而拖拽面板时它们互相
     * 打架：一帧里 resize 两三次，每次都重建渲染缓冲和瓦片索引 —— 视觉上
     * 就是地图不停闪。
     *
     * ## 现在的做法
     *
     * - **只观察一个元素**：`.gis-map` 自己。它的尺寸跟着父级走，父级变它
     *   就变 —— 观察两个等于每次变化处理两遍。
     * - **合并到一帧**：拖拽时浏览器每帧都可能报一次尺寸，用 rAF 收口，
     *   一帧最多 resize 一次。
     * - **宽高真变了才调**：`ResizeObserver` 会在「同一尺寸但位置变了」时也
     *   触发（比如抽屉开关），那种情况 `resize()` 是纯粹的重排浪费。
     * - **丢掉轮询**：它当初是为了绕开「绝对定位元素收不到通知」，但真正的
     *   问题是我们观察错了元素。盯着尺寸变化本身，比每 150ms 问一次更准也
     *   更便宜。
     */
    let lastW = 0;
    let lastH = 0;
    const applySize = () => {
      const box = holder.current?.getBoundingClientRect();
      if (!box || box.width < 32 || box.height < 32) return;
      // 宽高都没变就不用动 —— `resize()` 会重建 canvas 和瓦片索引。
      if (Math.abs(box.width - lastW) < 1 && Math.abs(box.height - lastH) < 1) return;
      lastW = box.width;
      lastH = box.height;
      instance.resize();
    };
    /*
     * 拖拽时节流到 ~90ms，不是每帧。
     *
     * 一帧一次还是太多：实测拖 60 帧触发了 76 次 `resize()`，每一次都重建
     * canvas 渲染缓冲，视觉上就是闪。而人眼在拖动时并不需要像素级跟随 ——
     * 90ms 一档（约 11fps）已经看不出跳跃，但调用次数降到 1/6。
     *
     * 松手后补一次「最终尺寸」，所以停下来的那一刻一定是准的。
     */
    /*
     * 真正的节流：**在上次执行之后至少隔 MIN_GAP 才允许下一次。**
     *
     * 上一版是「有排队的就不排」，但 `ResizeObserver` 拖拽时每帧都触发，
     * 而定时器一执行完就清空 —— 于是下一帧又能排队，实测 1.2 秒 38 次
     * （32ms 一次）。要的是「不管触发多密，两次 resize 之间至少 90ms」。
     */
    let lastAt = 0;
    const MIN_GAP = 90;
    const scheduleResize = () => {
      if (resizeTimer.current || settleTimer.current) return;
      const wait = Math.max(0, MIN_GAP - (performance.now() - lastAt));
      resizeTimer.current = window.setTimeout(() => {
        resizeTimer.current = null;
        lastAt = performance.now();
        applySize();
        // 尾部补一次，捕捉「停下来之后」的最终尺寸。
        settleTimer.current = window.setTimeout(() => {
          settleTimer.current = null;
          applySize();
        }, MIN_GAP);
      }, wait);
    };

    const resizeObserver = new ResizeObserver(scheduleResize);
    if (holder.current) resizeObserver.observe(holder.current);

    // 建图时容器可能还没最终布局，load 之后补一次。
    instance.once("load", scheduleResize);

    instance.on("error", (event) => {
      /*
       * 6.0 起事件是真正的类，`error` 的类型变成 `ErrorLike`（只保证有 message），
       * 不是 `Error`。之前直接断言成 Error 现在过不了类型检查。
       */
      const message = String((event as { error?: { message?: string } }).error?.message ?? "");
      if (message.includes("style") || message.includes("Failed to fetch")) {
        instance.setStyle(OFFLINE_STYLE);
      }
    });

    /*
     * 建图后的 `moveend` 不算用户操作。
     *
     * MapLibre 创建实例后会自己触发一次 `moveend`（初始位置落定）。那一次
     * 推上去的是**建图时用的初始视口**，而面板首帧的 state 可能还是 null、
     * 用的是 `DEFAULT_VIEWPORT`（3.5）—— 于是这次推送会把 main 里刚恢复的
     * 位置覆盖成 3.5，然后落盘。表现是「改过的视口重开就没了」。
     *
     * 挡 1.2 秒：比一次 flyTo（600ms）长，比人真正拖动地图早。
     */
    const created = performance.now();
    const syncViewport = () => {
      if (quiet.current) return;
      if (performance.now() - created < 1200) return;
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

    /*
     * 悬停查要素。
     *
     * 用 `queryRenderedFeatures` 而不是自己算 bbox —— 只有真正画在屏幕上的要
     * 素才算命中，被遮挡或缩小到不可见的都不该弹提示。
     *
     * 节流靠 requestAnimationFrame：mousemove 每秒几十次，每次都查要素会拖慢
     * 拖动。一帧查一次，够跟手。
     */
    let frame = 0;
    const onMove = (event: maplibregl.MapMouseEvent) => {
      // 坐标跟光标走，不受 tooltip 那层节流影响 —— 慢半拍会显得黏。
      onCursorRef.current?.({ lng: event.lngLat.lng, lat: event.lngLat.lat });
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const hits = instance.queryRenderedFeatures(event.point, {
          layers: (instance.getStyle()?.layers ?? [])
            .map((layer) => layer.id)
            .filter((id) => id.startsWith("gis-") && id.endsWith("-point")),
        });
        if (hits.length === 0) {
          setHover(null);
          return;
        }
        const feature = hits[0];
        const sourceId = String(feature.layer?.id ?? "").replace(/^gis-/, "").replace(/-point$/, "");
        const props = feature.properties ?? {};
        /*
         * 名字类字段排最前。
         *
         * MVT 里的属性顺序不是建表顺序（实测 `pop` 会跑到 `name` 前面），而提示
         * 的第一行是读的人最先看到的 —— 那里应该是「这是谁」，不是「它多大」。
         */
        const NAME_LIKE = /^(name|title|label|名称|名字)$/i;
        const pairs = Object.entries(props)
          /*
           * 内部主键不进提示。
           *
           * `_gid` 是我们自己加的行主键，只用来回查具体是哪一行。人不认识它、
           * 也不需要它 —— 提示里最显眼的位置应该留给「这是谁」。
           */
          .filter(([key]) => !/^(_gid|OGC_FID|geom)$/i.test(key))
          .sort(([a], [b]) => Number(NAME_LIKE.test(b)) - Number(NAME_LIKE.test(a)))
          .slice(0, 6)
          .map(([key, value]) => [key, String(value ?? "")] as [string, string]);
        const box = instance.getContainer().getBoundingClientRect();
        setHover({
          x: event.point.x,
          y: event.point.y,
          layer: layersRef.current.find((l) => l.id === sourceId)?.label ?? sourceId,
          rows: [pairs],
          // 右边缘 220px 内、下边缘 140px 内就翻到另一侧（提示的估计尺寸）。
          flipX: event.point.x > box.width - 220,
          flipY: event.point.y > box.height - 140,
        });
      });
    };
    instance.on("mousemove", onMove);
    instance.on("mouseout", () => {
      setHover(null);
      onCursorRef.current?.(null);
    });

    /*
     * 双击结束测量。
     *
     * 双击在地图上本来是放大 —— 测量模式下要挡住，否则量完一段顺手双击
     * 就突然缩放了，而人是想"量到这儿为止"。
     */
    instance.on("dblclick", (event: maplibregl.MapMouseEvent) => {
      if (!measureModeRef.current) return;
      event.preventDefault();
      onMeasureDoneRef.current?.();
    });

    /*
     * 点选。
     *
     * 三件事：
     *   1. 把命中的要素属性存进选中集（跨图层）
     *   2. 用 feature-state 把它标亮 —— 不需要重新请求瓦片
     *   3. 按住 Shift / Cmd 时追加，否则替换
     *
     * feature-state 需要要素有 id。MVT 的 id 是瓦片内序号，所以这里用
     * `promoteId` 让 MapLibre 用某个属性当 id —— 见 addSource 的配置。
     */
    instance.on("click", (event: maplibregl.MapMouseEvent) => {
      /*
       * 测量模式：点一下落一个点，不选中任何要素。
       *
       * 放在最前面 —— 测量时点到要素上也不该触发选中，那两个动作抢同一份
       * 注意力，会让人不知道自己在量还是在选。
       */
      if (measureModeRef.current) {
        setMeasurePoints((current) => [...current, [event.lngLat.lng, event.lngLat.lat]]);
        return;
      }
      /*
       * 框选模式下不处理点击。
       *
       * 拖完一个框之后 MapLibre 仍会补发一次 `click`（按下和松开在同一个
       * 画布里就算一次点击）。不挡住的话，框选刚写好的选中集会被这个 click
       * 立刻清空 —— 表现是「框出来了，但一个都没选上」，而且看不出任何报错。
       */
      if (boxModeRef.current) return;
      // 框完那一刻 `boxMode` 已经被置回 false，所以还要看「刚刚框过」。
      if (Date.now() - lastBoxAt.current < 400) return;
      /*
       * 只让**看得见的**图层参与命中。
       *
       * 隐藏的图层还在样式里，`queryRenderedFeatures` 照样能命中它们 ——
       * 表现是「点了一个地方，选中的是另一张看不见的表里的要素」。
       */
      const interactiveLayers = (instance.getStyle()?.layers ?? [])
        .filter((styleLayer) => styleLayer.id.startsWith("gis-") && /-(point|line|fill)$/.test(styleLayer.id))
        .filter((styleLayer) => (styleLayer.layout as { visibility?: string } | undefined)?.visibility !== "none")
        .map((styleLayer) => styleLayer.id);
      const hits = instance.queryRenderedFeatures(event.point, { layers: interactiveLayers });
      if (hits.length === 0) {
        if (!event.originalEvent.shiftKey && !event.originalEvent.metaKey) {
          setSelected(new Map());
          void api.rpc.invoke("selection.clear");
        }
        return;
      }

      /*
       * 点优先于线、线优先于面。
       *
       * `queryRenderedFeatures` 按绘制顺序返回，最上面那个先 —— 而一个 POI
       * 图标下面往往压着建筑轮廓、街区边界好几层，于是「点这家银行」选中的
       * 是它脚下的建筑面（实测 926 个命中、第一个是 `demo_buildings-line`）。
       *
       * 点要素是标注性质的东西，最符合「我点的就是这个」的直觉；面是底衬。
       * 同类里仍然保持绘制顺序，所以叠在一起的多个 POI 还是取最上面那个。
       */
      const rank = (layerId: string) =>
        layerId.endsWith("-point") ? 0 : layerId.endsWith("-line") ? 1 : 2;
      const ordered = [...hits].sort((a, b) => rank(a.layer?.id ?? "") - rank(b.layer?.id ?? ""));
      const feature = ordered[0];
      const sourceId = String(feature.layer?.id ?? "")
        .replace(/^gis-/, "")
        .replace(/-(point|line|fill)$/, "");
      const props = { ...(feature.properties ?? {}) };
      // `_gid` 先取出来再删：它是回查主键，属性快照里不显示，但上报时必须带。
      const pickedGid = props._gid;
      delete props._gid;
      // 几何列不进快照 —— 回查时用不上，还占地方。
      for (const key of Object.keys(props)) {
        if (/^(geom|geometry|OGC_FID)$/i.test(key)) delete props[key];
      }

      /*
       * 记下「属性签名 → 要素 id」。高亮要 id，业务要属性，两边都得存。
       *
       * 要素 id 只在这个 source 的生命周期内稳定 —— 重建 source（改样式、
       * 换版本）之后旧 id 就失效了，所以重建时要把这份映射清掉。
       */
      const signature = JSON.stringify(props);
      const identity = feature.id;
      if (identity !== undefined) {
        selectionIds(instance).set(`${sourceId}|${signature}`, identity);
      }

      const additive = event.originalEvent.shiftKey || event.originalEvent.metaKey;
      const next = additive ? new Map(selectedRef.current) : new Map<string, Set<string>>();
      const bucket = next.get(sourceId) ?? new Set<string>();
      if (additive && bucket.has(signature)) bucket.delete(signature);
      else bucket.add(signature);
      if (bucket.size === 0) next.delete(sourceId);
      else next.set(sourceId, bucket);

      setSelected(next);
      applyHighlight(instance, next);

      /*
       * 上报给 main：`_gid` 决定选了哪几行，属性快照只给人看。
       *
       * 点选一次只命中一个要素，所以 `ids` 只有它自己。加选时 `replace: false`，
       * main 侧按图层合并；不加选就整体替换。
       */
      void api.rpc.invoke("selection.set", {
        layerId: sourceId,
        ids: pickedGid === undefined ? [] : [pickedGid],
        features: [...bucket].map((text) => JSON.parse(text)),
        replace: !additive,
      });
    });

    return () => {
      resizeObserver.disconnect();
      if (resizeTimer.current) clearTimeout(resizeTimer.current);
      if (settleTimer.current) clearTimeout(settleTimer.current);
      instance.remove();
      map.current = null;
    };
    // 只初始化一次；basemap 变化走下面的 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * 框选。
   *
   * 开着框选模式时禁掉 dragPan，否则拖拽会被地图拿走变成平移。用
   * `canvas.style.cursor` 而不是覆盖 div 拦截事件 —— 拦事件会让地图收不到
   * 点击，框完还得手动补一次。
   */
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (boxMode) {
      instance.dragPan.disable();
      instance.getCanvas().style.cursor = "crosshair";
    } else {
      instance.dragPan.enable();
      instance.getCanvas().style.cursor = "";
      setDragBox(null);
    }
  }, [boxMode]);

  /*
   * 测量模式的进入 / 退出。
   *
   * 进入时清空上一次的点 —— 量完一段再量另一段，不该接着上一段的尾巴。
   * 退出时也清，否则结果会一直挂在地图上，而人已经去做别的事了。
   */
  useEffect(() => {
    const instance = map.current;
    setMeasurePoints([]);
    if (!measureMode) return;
    if (instance) {
      instance.dragPan.disable();
      instance.getCanvas().style.cursor = "crosshair";
      // 双击结束测量，所以要挡住它原本的放大。
      instance.doubleClickZoom.disable();
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      onMeasureDoneRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (instance) {
        instance.dragPan.enable();
        instance.doubleClickZoom.enable();
        instance.getCanvas().style.cursor = "";
      }
    };
  }, [measureMode]);

  useEffect(() => {
    const instance = map.current;
    const container = holder.current;
    if (!instance || !container) return;

    let start: { x: number; y: number } | null = null;

    const local = (event: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onDown = (event: MouseEvent) => {
      if (!boxModeRef.current) return;
      // 只认左键，右键留给上下文菜单。
      if (event.button !== 0) return;
      start = local(event);
      setDragBox({ x1: start.x, y1: start.y, x2: start.x, y2: start.y });
    };

    const onDrag = (event: MouseEvent) => {
      if (!start) return;
      const point = local(event);
      setDragBox({ x1: start.x, y1: start.y, x2: point.x, y2: point.y });
    };

    const onUp = (event: MouseEvent) => {
      if (!start) return;
      const end = local(event);
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      start = null;
      lastBoxAt.current = Date.now();
      setDragBox(null);

      // 小于 4px 当成误点，不做框选。
      if (right - left < 4 || bottom - top < 4) {
        onBoxDoneRef.current?.();
        return;
      }

      const interactiveLayers = (instance.getStyle()?.layers ?? [])
        .map((styleLayer) => styleLayer.id)
        .filter((id) => id.startsWith("gis-") && /-(point|line|fill)$/.test(id));

      /*
       * 用 `queryRenderedFeatures` 的 bbox 形式，而不是遍历全部要素算坐标。
       *
       * 它只返回当前视口里真正画出来的东西 —— 正好是框选该有的语义
       * （屏幕上框住的），而且走的是渲染器已有的索引，比我们自己在 JS 里
       * 逐个投影快几个数量级。
       */
      const hits = instance.queryRenderedFeatures(
        [
          [left, top],
          [right, bottom],
        ],
        { layers: interactiveLayers },
      );

      const next = event.shiftKey || event.metaKey
        ? new Map(selectedRef.current)
        : new Map<string, Set<string>>();
      const perLayer = new Map<string, Array<Record<string, unknown>>>();
      /** 每个图层命中的 `_gid` —— 跟属性快照分开收集，判断「选了哪几行」靠它。 */
      const gids = new Map<string, Array<number | string>>();
      const mapping = selectionIds(instance);

      for (const feature of hits) {
        const sourceId = String(feature.layer?.id ?? "")
          .replace(/^gis-/, "")
          .replace(/-(point|line|fill)$/, "");
        const props: Record<string, unknown> = { ...(feature.properties ?? {}) };
        /*
         * `_gid` 先取出来再删。
         *
         * 它不进属性快照（它是内部主键，显示出来只是噪音），但上报时必须带着 ——
         * 主进程靠它回查具体是哪一行。之前在删除之后又去读，于是 ids 永远是空数组，
         * 表现是「框出一堆要素，导出 0 行」，而且完全不报错。
         */
        const gid = props._gid;
        delete props._gid;
        for (const key of Object.keys(props)) {
          if (/^(geom|geometry|OGC_FID)$/i.test(key)) delete props[key];
        }
        const signature = JSON.stringify(props);
        if (feature.id !== undefined) {
          mapping.set(`${sourceId}|${signature}`, feature.id);
        }
        const bucket = next.get(sourceId) ?? new Set<string>();
        bucket.add(signature);
        next.set(sourceId, bucket);
        if (gid !== undefined) {
          const idList = gids.get(sourceId) ?? [];
          idList.push(gid as number | string);
          gids.set(sourceId, idList);
        }
        const propList = perLayer.get(sourceId) ?? [];
        propList.push(props);
        perLayer.set(sourceId, propList);
      }

      setSelected(next);
      applyHighlight(instance, next);

      // 每个图层一次上报，避免几十次 RPC。
      for (const [sourceId] of perLayer) {
        const signatures = [...(next.get(sourceId) ?? [])];
        void api.rpc.invoke("selection.set", {
          layerId: sourceId,
          ids: gids.get(sourceId) ?? [],
          features: signatures.map((text) => JSON.parse(text)),
          replace: !event.shiftKey && !event.metaKey,
        });
      }
      onBoxDoneRef.current?.();
    };

    container.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onDrag);
    window.addEventListener("mouseup", onUp);
    return () => {
      container.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onDrag);
      window.removeEventListener("mouseup", onUp);
    };
  }, [api]);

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
        const layerId = styleLayer.id.slice(4).replace(/-(fill|line|point|label|heat|3d|hit)$/, "");
        if (!wanted.has(layerId)) {
          if (instance.getLayer(styleLayer.id)) instance.removeLayer(styleLayer.id);
          if (instance.getSource(`gis-${layerId}`)) instance.removeSource(`gis-${layerId}`);
          appliedVersion.current.delete(layerId);
        }
      }
      /*
       * 3D 图层放到最后画。
       *
       * MapLibre 按 addLayer 的顺序叠：后加的在上。建筑的 fill-extrusion 有
       * 体积，被点盖住就完全看不见了 —— 实测 3 万个建筑被 1.2 万个 POI 压得
       * 一片模糊。先画点线面，再把有高度的图层提上来。
       */
      const ordered = [
        ...layers.filter((layer) => layer.style?.render !== "extrude"),
        ...layers.filter((layer) => layer.style?.render === "extrude"),
      ];
      for (const layer of ordered) {
        /*
         * 内容版本变了就把 source 拆了重建。
         *
         * 主进程让瓦片失效只是清掉它自己的缓存，MapLibre 这边早就把旧瓦片解码
         * 进内存了 —— 不重建 source 的话，改完样式地图上一点变化都没有，而
         * paint 表达式明明是新的。表现极具迷惑性：属性检查都对，就是没变。
         */
        const previous = appliedVersion.current.get(layer.id);
        if (previous !== undefined && previous !== layer.version) {
          for (const suffix of ["fill", "line", "point", "label", "heat", "3d"]) {
            const id = `gis-${layer.id}-${suffix}`;
            if (instance.getLayer(id)) instance.removeLayer(id);
          }
          if (instance.getSource(`gis-${layer.id}`)) instance.removeSource(`gis-${layer.id}`);
        }
        appliedVersion.current.set(layer.id, layer.version);
        upsertLayer(instance, layer);
      }
    };

    /*
     * 判「style 结构在不在」，不判「底图瓦片拉完没有」。
     *
     * `isStyleLoaded()` 要等**所有** source 的瓦片都到齐 —— 包括 OpenFreeMap
     * 的底图。断网、代理没通、或者只是底图慢的时候它一直是 false，于是
     * `addSource`/`addLayer` 一次都没跑过。表现极具误导性：库里有表、目录里
     * 有图层、`getStyle()` 也拿得到对象，就是地图上一个要素都没有。
     *
     * 我们的图层用的是自己的协议，跟底图能不能下来毫无关系，不该被它连坐。
     * `getStyle()` 只要有 `layers` 数组就说明样式已经解析完了，够 addLayer 用。
     *
     * 顺带修另一个 bug：原来写的是 `once("load", apply)` —— 一次性，且捕获的是
     * **这一次**的闭包。底图慢时真实顺序是「数据先到 → 挂 once → load 触发时跑
     * 旧闭包」，之后再加图层就全丢了。改成听 `styledata` 并每次取最新闭包。
     */
    const styleReady = () => (instance.getStyle()?.layers?.length ?? 0) > 0;
    if (styleReady()) {
      apply();
      return;
    }
    const onStyle = () => {
      if (styleReady()) apply();
    };
    instance.on("styledata", onStyle);
    return () => {
      instance.off("styledata", onStyle);
    };
  }, [layers]);

  /*
   * 底图切换。
   *
   * **必须真的 `setStyle`。** 这一段原来只做 HEAD 探测：通就什么都不做、
   * 不通退回离线灰底。于是切底图时 main 侧记下了新 URL，地图却还停在旧样式上
   * —— 两边不一致，而且地图卡在那里不动（`loaded()` 永远 false，瓦片请求
   * 排在被丢弃的样式后面）。
   *
   * 图层不用手动重挂：上面那个 `styledata` 监听会在新样式解析完之后把
   * source / layer 重新加回去。
   *
   * 先用 HEAD 探一下，不通就用离线灰底 —— 断网时切底图不该得到一张空白。
   */
  useEffect(() => {
    const instance = map.current;
    if (!instance || !basemap) return;
    let cancelled = false;

    /*
     * 只在真的换了的时候 setStyle。
     *
     * 判断用「ref 里记的和当前不一样」，**不要**给 ref 设一个 undefined 的
     * 特殊初值 —— 那个分支在 StrictMode 双跑、panel 先挂载后收 state 这些
     * 时序下会误吞掉真正的那次切换（试过，切底图毫无反应，而 main 侧记的
     * 已经是新的 URL）。
     *
     * 建图时用 `style: basemap` 初始化，同时把 ref 设成同一个值（在下面
     * 创建地图的地方），所以首帧这里天然相等、不会重复 setStyle。
     */
    if (appliedBasemap.current === basemap) return;
    appliedBasemap.current = basemap;

    fetch(basemap, { method: "HEAD" })
      .then((response) => {
        if (cancelled) return;
        instance.setStyle(response.ok ? basemap : OFFLINE_STYLE);
      })
      .catch(() => {
        if (!cancelled) instance.setStyle(OFFLINE_STYLE);
      });

    return () => {
      cancelled = true;
    };
  }, [basemap, mapReady]);

  /*
   * 代码模式的地图通道。
   *
   * main 侧的脚本调 `gis.map.flyTo(...)` 时，实际发的是 `map.call` 事件。
   * MapLibre 只在这个进程里，所以这里执行，再用 `map.result` 把结果送回去。
   *
   * **一定要回传，包括出错的时候。** main 那边每条指令都带超时，不回就报
   * 「面板没有响应」—— 而真实原因是某个 action 抛了异常。把错误原样送回去，
   * 脚本里 `await gis.map.x()` 才会在正确的地方炸。
   */
  useEffect(() => {
    const off = api.rpc.on("map.call", (payload) => {
      const { callId, action, args } = payload as {
        callId: string;
        action: string;
        args: Record<string, unknown>;
      };
      const instance = map.current;
      const reply = (value: unknown, error?: string) => {
        void api.rpc.invoke("map.result", { callId, value, error }).catch(() => undefined);
      };
      if (!instance) {
        reply(null, "地图还没初始化好");
        return;
      }
      try {
        switch (action) {
          case "flyTo":
          case "jumpTo": {
            const center = (args.center ?? []) as [number, number];
            const options: maplibregl.JumpToOptions = { center };
            if (typeof args.zoom === "number") options.zoom = args.zoom;
            quiet.current = true;
            if (action === "flyTo") instance.flyTo(options);
            else instance.jumpTo(options);
            /*
             * 挪完必须**把新视口推给 main**，不能只是「不回推」。
             *
             * main 里的 `viewport` 还是旧值，`pushState` 之后 React 拿旧视口重渲染，
             * 那个「main 改了视口就飞过去」的 effect 会把地图拉回原处 ——
             * 实测 `jumpTo` 当场读到 zoom 13，同一帧内又被拉回 3.5，
             * 而脚本那边返回的是 13，看着像成功了。
             *
             * 所以这里主动同步一次，让两边说的是同一件事。
             */
            const sync = () => {
              quiet.current = false;
              const view = getView(instance);
              void api.rpc.invoke("viewport", { ...view, from: "ui" }).catch(() => undefined);
            };
            if (action === "flyTo") instance.once("moveend", sync);
            else setTimeout(sync, 0);
            reply(getView(instance));
            return;
          }
          case "fitBounds": {
            const bounds = (args.bounds ?? []) as [number, number, number, number];
            quiet.current = true;
            instance.fitBounds(
              [
                [bounds[0], bounds[1]],
                [bounds[2], bounds[3]],
              ],
              { padding: Number(args.padding ?? 24), duration: 0 },
            );
            setTimeout(() => {
              quiet.current = false;
              // 同 flyTo / jumpTo：新视口要同步给 main，否则会被旧值拉回去。
              void api.rpc.invoke("viewport", { ...getView(instance), from: "ui" }).catch(() => undefined);
            }, 0);
            reply(getView(instance));
            return;
          }
          case "getViewport":
            reply(getView(instance));
            return;
          case "setVisible": {
            const layerId = String(args.layerId ?? "");
            const visible = args.visible !== false;
            for (const suffix of ["fill", "line", "point", "label", "heat", "3d", "selected"]) {
              const id = `gis-${layerId}-${suffix}`;
              if (instance.getLayer(id)) instance.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
            }
            void api.rpc.invoke("layer.update", { id: layerId, patch: { visible } }).catch(() => undefined);
            reply({ layerId, visible });
            return;
          }
          case "setStyle": {
            const layerId = String(args.layerId ?? "");
            void api.rpc
              .invoke("layer.update", { id: layerId, patch: { style: args.patch } })
              .catch(() => undefined);
            reply({ layerId, patched: true });
            return;
          }
          case "screenshot": {
            /*
             * `canvas.toDataURL` 要求 preserveDrawingBuffer，而 MapLibre 默认关着
             * （省内存）。所以走它自己的 `getCanvas().toDataURL` 是拿不到内容的 ——
             * 必须先 `triggerRepaint` 再在同一帧里读，这里用两帧等待来保证。
             */
            instance.triggerRepaint();
            setTimeout(() => {
              try {
                reply({ dataUrl: instance.getCanvas().toDataURL("image/png") });
              } catch (error) {
                reply(null, `截图失败：${(error as Error).message}`);
              }
            }, 60);
            return;
          }
          default:
            reply(null, `未知的地图指令：${action}`);
        }
      } catch (error) {
        reply(null, (error as Error).message);
      }
    });
    return () => {
      off?.();
    };
  }, [api]);

  /*
   * 测量线的屏幕坐标。每次渲染现算 —— 地图一动就变，没有稳定的中间状态
   * 可以缓存。
   *
   * `project` 在图表还没 ready 时会抛，这里吞掉：宁可这一帧不画，也不要
   * 整个面板崩掉。
   */
  const measureScreen: Array<[number, number]> = [];
  if (measurePoints.length > 0 && map.current) {
    for (const point of measurePoints) {
      try {
        const projected = map.current.project(point);
        measureScreen.push([projected.x, projected.y]);
      } catch {
        /* 地图还没准备好 */
      }
    }
  }
  const measureLength = measurePoints.length >= 2 ? pathMeters(measurePoints) : 0;
  const measureArea = measureMode === "area" && measurePoints.length >= 3 ? polygonArea(measurePoints) : 0;
  const lastPoint = measureScreen[measureScreen.length - 1];

  return (
    <div
      className={`gis-map${boxMode ? " is-boxing" : ""}${measureMode ? " is-measuring" : ""}`}
      ref={holder}
    >
      {measureScreen.length > 0 ? (
        <svg className="gis-measure" aria-hidden="true">
          {measureMode === "area" && measureScreen.length >= 3 ? (
            <polygon
              points={measureScreen.map(([x, y]) => `${x},${y}`).join(" ")}
              className="gis-measure-area"
            />
          ) : null}
          {measureScreen.length >= 2 ? (
            <polyline
              points={measureScreen.map(([x, y]) => `${x},${y}`).join(" ")}
              className="gis-measure-line"
            />
          ) : null}
          {measureScreen.map(([x, y], index) => (
            <circle key={index} cx={x} cy={y} r={index === 0 ? 4 : 3} className="gis-measure-node" />
          ))}
        </svg>
      ) : null}

      {measureMode && lastPoint ? (
        <div className="gis-measure-label" style={{ left: lastPoint[0], top: lastPoint[1] }}>
          {measureMode === "area" && measureArea > 0
            ? `${formatArea(measureArea)} · 周长 ${formatDistance(measureLength)}`
            : formatDistance(measureLength)}
        </div>
      ) : null}

      {dragBox ? (
        <div
          className="gis-dragbox"
          style={{
            left: Math.min(dragBox.x1, dragBox.x2),
            top: Math.min(dragBox.y1, dragBox.y2),
            width: Math.abs(dragBox.x2 - dragBox.x1),
            height: Math.abs(dragBox.y2 - dragBox.y1),
          }}
        />
      ) : null}

      {hover ? (
        <div
          className="gis-tooltip"
          /*
           * 靠近右边缘/下边缘时翻到另一侧。
           *
           * 面板只有 317px 宽，光标停在右边缘的要素上时，往右下偏移的提示会
           * 整个跑出可视区 —— 看起来就是「悬停了没反应」。
           */
          style={{
            left: hover.x,
            top: hover.y,
            transform: `translate(${hover.flipX ? "calc(-100% - 12px)" : "12px"}, ${
              hover.flipY ? "calc(-100% - 12px)" : "12px"
            })`,
          }}
        >
          <div className="gis-tooltip-head">{hover.layer}</div>
          {hover.rows.map((row, index) => (
            <div key={index} className="gis-tooltip-row">
              {row.map(([key, value]) => (
                <span key={key} className="gis-tooltip-field">
                  <b>{key}</b>
                  <em>{value}</em>
                </span>
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function upsertLayer(instance: MlMap, layer: Layer) {
  if (!layer.geomColumn) return;
  const sourceId = `gis-${layer.id}`;
  /*
   * 版本号编进 URL，而不是只放在 source 的 key 上。
   *
   * MapLibre 对「同一个 URL 的同一个瓦片」有自己的缓存，重建 source 之后它仍
   * 可能拿内存里那份旧瓦片 —— 而旧瓦片里没有新加的字段，`["get", field]` 拿到
   * null，颜色就静默退化成第一档。URL 变了它才当成另一份数据。
   */
  const url = `${PROTOCOL}://${layer.id}/{z}/{x}/{y}?v=${layer.version ?? 1}`;

  if (!instance.getSource(sourceId)) {
    instance.addSource(sourceId, {
      type: "vector",
      tiles: [url],
      minzoom: 0,
      /*
       * 18，不是 16。
       *
       * `maxzoom` 是「**瓦片**能到这个层级」，超过之后 MapLibre 不再请求新瓦片，
       * 而是把最后一层的瓦片放大 —— 第 16 级的瓦片里有几个点，放大四倍还是
       * 那几个点。实测 zoom 16 只剩 9 个要素、zoom 18 直接 0 个，看着像
       * 「放大之后图层不加载」。
       *
       * 后端各级都只要 3-5ms（连 z19 都是），没有任何理由卡在 16。
       */
      maxzoom: 18,
      /*
       * `feature-state` 靠 feature id 定位要素，而 **`generateId` 只对
       * GeoJSONSource 有效** —— 这是 MapLibre 的限制，写在 `VectorSource`
       * 上会被静默忽略。
       *
       * 实测过：配了 `generateId: true` 之后 `querySourceFeatures()` 返回的
       * 要素 `id` 仍然是 `undefined`，于是 `setFeatureState` 全部失效 ——
       * 表现就是「框选了几十个要素，地图上一片安静，没有任何高亮」。
       *
       * 用 `promoteId` 指定 `_gid`：它每张表都有（导入时自动加的主键），
       * 而且**跨缩放稳定** —— 这点很重要，MVT 自带的 id 是瓦片内序号，
       * 换个 zoom 就指向另一个要素了。
       */
      promoteId: "_gid",
    } as maplibregl.VectorSourceSpecification);
  }

  const style = layer.style;
  const opacity = style?.opacity ?? layer.opacity ?? 1;
  // 按字段着色时 color 是表达式，不是字符串 —— 两种都要能直接塞进 paint。
  const color = colorExpression(style as never) as unknown as string;
  const radius = sizeExpression(style as never) ?? 4;
  const visibility = layer.visible ? "visible" : "none";
  const labelField = style?.labelField;
  /*
   * 属性过滤 → MapLibre filter。
   *
   * 每一层本来就有「只看某种几何」的 filter，属性条件要跟它**合并**，不能覆盖 ——
   * 覆盖了的话点图层会把面也画出来（点线面共用一份样式表达式，靠 filter 分流）。
   */
  const attrFilter = layerFilter(layer.filter);
  /*
   * 用 MapLibre 自己的 `FilterSpecification` 而不是 `unknown[]` ——
   * 后者的赋值给 `filter` 时类型对不上（`unknown[]` 不兼容那个巨大的联合类型），
   * 而这句话的意思就是"一个合法的 filter 表达式"，用它的类型最诚实。
   */
  const withAttr = (base: maplibregl.FilterSpecification): maplibregl.FilterSpecification =>
    attrFilter
      ? (["all", base, attrFilter] as unknown as maplibregl.FilterSpecification)
      : base;

  /*
   * 画三层叠起来，再加一层标注。
   *
   * 三种几何用同一份样式表达式：MapLibre 会按 feature 的几何类型各取所需，
   * 不匹配的那层什么都不画。所以一份样式能同时服务点、线、面，不需要让用户
   * 先选「这是点图层还是面图层」。
   */
  const specs: Array<[string, maplibregl.LayerSpecification]> = [
    [
      `${sourceId}-fill`,
      {
        id: `${sourceId}-fill`,
        type: "fill",
        source: sourceId,
        "source-layer": layer.table,
        filter: withAttr(["==", ["geometry-type"], "Polygon"]),
        paint: { "fill-color": color, "fill-opacity": 0.32 * opacity },
        layout: { visibility },
      } as maplibregl.LayerSpecification,
    ],
    [
      `${sourceId}-line`,
      {
        id: `${sourceId}-line`,
        type: "line",
        source: sourceId,
        "source-layer": layer.table,
        filter: withAttr(["in", ["geometry-type"], ["literal", ["LineString", "Polygon"]]]),
        /*
         * 线宽按路网等级。
         *
         * 原来所有线都是 1.2px —— 高速和巷子一个粗细。几万条挤在一起就是
         * 一片均匀的糊，看不出哪里是主干、哪里有支路，更谈不上「城市结构」。
         *
         * 分级之后：motorway 3.2 → trunk 2.6 → primary 2.0 → secondary 1.5
         * → tertiary 1.0 → residential 0.7。低 zoom 下主干的线宽占优势，
         * 自然浮出骨架；支路变成底纹。
         *
         * 用 `match` 而不是分类样式：这个字段几乎每份路网数据都有（Overture
         * 的 `road_class`、OSM 的 `highway`），硬编码比让用户先配一遍好。
         * 认不出等级就用中间值，不会突然变粗或消失。
         */
        paint: {
          "line-color": color,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            [
              "match",
              ["get", "road_class"],
              ["motorway", "trunk"], 1.6,
              ["primary", "secondary"], 1.1,
              0.5,
            ],
            14,
            [
              "match",
              ["get", "road_class"],
              ["motorway", "trunk"], 3.0,
              ["primary"], 2.2,
              ["secondary"], 1.6,
              ["tertiary"], 1.1,
              ["residential", "living_street"], 0.65,
              0.5,
            ],
          ],
          "line-opacity": opacity,
        },
        layout: { visibility },
      } as maplibregl.LayerSpecification,
    ],
    [
      `${sourceId}-point`,
      {
        id: `${sourceId}-point`,
        type: "circle",
        source: sourceId,
        "source-layer": layer.table,
        filter: withAttr(["==", ["geometry-type"], "Point"]),
        paint: {
          /*
           * 半径随 zoom 放大，起点很小。
           *
           * 固定 4px 在 z4 看着刚好（几个城市点），但 1.2 万个 POI 在 z11 就会
           * 糊成一片、把底图和其他图层全盖住 —— 实测就是这样。低 zoom 下点本来
           * 就该是「分布的感觉」，放大之后才需要能点中。
           */
          "circle-radius": (style?.sizeBy?.field
            ? radius
            : ["interpolate", ["linear"], ["zoom"], 3, 1, 8, 1.8, 12, 2.6, 16, 4.5]) as number,
          "circle-color": color,
          "circle-opacity": opacity,
          /*
           * 描边用半透明黑而不是白。
           *
           * 白描边在浅色底图上和背景糊成一片，最低那档的浅色点会变成一个
           * 看不出边界的空洞。深色描边给每个点一个轮廓，五档都能数得清。
           */
          "circle-stroke-width": 0.8,
          "circle-stroke-color": "rgba(0,0,0,0.35)",
          "circle-stroke-opacity": opacity,
        },
        /*
         * 热力图模式下把点藏起来。
         *
         * 两者叠在一起会互相干扰：热力图本来就表达密度，再压一圈实心点，
         * 就变成了「一堆点上面糊了一层蓝」。hidePoint 在这里算完 render 才能
         * 确定，所以放在这一层单独判断。
         */
        layout: { visibility: style?.render === "heatmap" ? "none" : visibility },
      } as maplibregl.LayerSpecification,
    ],
  ];

  /*
   * 热力图：用点密度代替一个个圆点。
   *
   * MapLibre 的 heatmap 类型直接从矢量瓦片采样，不需要另存一份聚合结果。
   * 权重默认取 1 —— 有数值字段时用它当权重更有意义（比如人口加权的密度）。
   */
  const render = style?.render ?? "auto";
  if (render === "heatmap") {
    specs.push([
      `${sourceId}-heat`,
      {
        id: `${sourceId}-heat`,
        type: "heatmap",
        source: sourceId,
        "source-layer": layer.table,
        paint: {
          "heatmap-weight": style?.field
            ? ["interpolate", ["linear"], ["to-number", ["get", style.field]], 0, 0, 1, 1]
            : 1,
          /*
           * 强度随 zoom **下降**，不是上升。
           *
           * 放大之后每个像素里的点变少，但 MapLibre 的密度是逐瓦片归一化的 ——
           * 实测 3000 个点在高 zoom 下整片糊成深蓝，层次全丢。把 intensity 从
           * 0.6 降到 0.25、radius 收敛，才能看出「哪里最密」。
           */
          /*
           * 强度随 zoom **下降**。
           *
           * 第一版写的是上升，3000 个点在 z9 整片深蓝 —— 因为 zoom 越小、
           * 同样的点数挤在越少的像素里，密度本来就高。再乘一个上升的系数，
           * 整片顶到满档，密度的差异就看不出来了。
           */
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.18, 8, 0.2, 11, 0.22, 14, 0.3, 17, 0.5],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 10, 10, 22, 14, 34],
          "heatmap-opacity": opacity,
          /*
           * 冷到暖的渐变，不是一个色阶的深浅。
           *
           * 原来只有蓝色由浅到深 —— 在浅色底图上看起来像"整片被水淹了"，
           * 因为蓝色本身就是底图（水系、绿地）的主色，密度高低只靠深浅区分，
           * 眼睛很难判断。加进黄和红之后，「热点在哪」是颜色相位的差异，
           * 不是明度差异，一眼就能看出来。
           */
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0, "rgba(0,0,0,0)",
            0.15, "rgba(64,152,214,0.55)",
            0.35, "rgba(88,190,140,0.75)",
            0.55, "rgba(232,200,70,0.88)",
            0.75, "rgba(238,130,45,0.94)",
            1, "rgba(200,40,40,1)",
          ],
        },
        layout: { visibility },
      } as maplibregl.LayerSpecification,
    ]);
  }

  /*
   * 3D 拉伸：把面拉起来。
   *
   * 高度取 `heightBy` 字段 × 比例，没有字段就给一个固定高度 —— 后者也有用：
   * 把所有建筑拉到同一高度，一眼能看出「这里密、那里空」。
   * 需要地图有 pitch（倾斜角），否则俯视看不出高度。
   */
  if (render === "extrude") {
    const height = style?.heightBy
      ? ["*", ["to-number", ["get", style.heightBy]], Number(style.heightScale ?? 1)]
      : 60;
    specs.push([
      `${sourceId}-3d`,
      {
        id: `${sourceId}-3d`,
        type: "fill-extrusion",
        source: sourceId,
        "source-layer": layer.table,
        filter: withAttr(["==", ["geometry-type"], "Polygon"]),
        paint: {
          "fill-extrusion-color": color,
          "fill-extrusion-height": height as number,
          "fill-extrusion-opacity": opacity,
          "fill-extrusion-base": 0,
        },
        layout: { visibility },
      } as maplibregl.LayerSpecification,
    ]);
  }

  /*
   * 选中高亮。**点、线、面都要有。**
   *
   * 用 `feature-state` 的 `selected` 而不是加一个独立图层 —— 加图层要重新
   * 请求数据，而 feature-state 只改绘制，点一下是即时的。
   *
   * 三种几何各用一种「一眼看出这个词被选中了」的表达：
   *
   *   点  → 外面加一圈黄环（原来的做法，保留）
   *   线  → 底下垫一条更粗的黄线，原线不变
   *   面  → 加一圈黄色描边
   *
   * 一开始只做了点，理由是「线和面需要三套 paint 属性，收益不如点明显」。
   * 但框选一框几十个要素时，线面图层**完全看不出选中了哪些** —— 那个理由
   * 站不住：看不出来就是没做。
   */
  specs.push([
    `${sourceId}-selected`,
    {
      id: `${sourceId}-selected`,
      type: "circle",
      source: sourceId,
      "source-layer": layer.table,
      filter: withAttr(["==", ["geometry-type"], "Point"]),
      paint: {
        "circle-radius": ["+", 6, ["*", 2, ["to-number", ["coalesce", ["feature-state", "selected"], 0]]]],
        "circle-color": "rgba(0,0,0,0)",
        "circle-stroke-width": ["case", ["boolean", ["feature-state", "selected"], false], 0, 2.5],
        "circle-stroke-color": "#ffd43b",
        "circle-stroke-opacity": 1,
      },
    } as maplibregl.LayerSpecification,
  ]);

  /*
   * 线的选中态：**在下面垫一条更粗的黄线**。
   *
   * 不是改原线的颜色 —— 原线可能按等级分了宽度和颜色（主干 3px 深灰、
   * 巷子 0.65px 浅灰），改色会让"这条路是什么等级"这件事看不出来。
   * 垫在底下等于给它描了个黄边，原有信息一点不动。
   *
   * 线宽比原线宽一点，保证描边露得出来。`line-gap-width` 也能做这个，但它
   * 是在线**中间**挖空，配合 `line-width` 需要二次计算原宽 —— 而这里的原宽
   * 是 data-driven 的表达式，写在两处一定会分叉。
   */
  specs.push([
    `${sourceId}-selected-line`,
    {
      id: `${sourceId}-selected-line`,
      type: "line",
      source: sourceId,
      "source-layer": layer.table,
      filter: withAttr(["==", ["geometry-type"], "LineString"]),
      paint: {
        "line-color": "#ffd43b",
        /*
         * 宽度 = 基础 4px + 选中时再 +2.4。
         *
         * 不按 `road_class` 分级：那个字段只有路网数据有，别的线图层（河流、
         * 边界）拿不到，`["get"]` 会返回 null → 落到默认档，看起来像 bug。
         * 统一 4px 就够 —— 黄边的作用是「这条被选中了」，不是「这条多宽」。
         */
        /*
         * 选中时 **8px** 的粗黄线，不是 4+2.4。
         *
         * 4px 在 317px 宽的面板里只有两三个像素可见，而底图自己的道路是青色
         * 细线叠在上面 —— 实测根本看不出哪条被选中了。8px 才压得住底图。
         *
         * 用 `case` 直接切 0/8 而不是「基础宽度 + 选中增量」：后者在不选中时
         * 还留 4px 的透明线，虽然看不见，但 `queryRenderedFeatures` 会把它
         * 算进命中，给「点选优先」那套逻辑制造噪音。
         */
        "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 0, 8],
        /*
         * 选中才不透明。
         *
         * `case` 的匹配项是 `["boolean", ["feature-state","selected"], false]`
         * —— 意思是「selected 等于 false 时」，返回 **0**（不画）。
         * 我之前写反了：false → 0.95，于是**没选中的路全都画成黄色**，而真正
         * 选中的那些是透明的。截图里看不到高亮就是这个原因。
         */
        "line-opacity": ["case", ["boolean", ["feature-state", "selected"], false], 0, 0.95],
      },
    } as maplibregl.LayerSpecification,
  ]);

  /*
   * 面的选中态：黄色描边。
   *
   * 面的填充色可能承载信息（分类着色），所以不改填充，只加边。
   * 描边宽度用 `feature-state` 直接切 0 / 2.5 —— 不选中的面不能有边，
   * 否则每个建筑都描一圈黄，整个图就糊了。
   */
  specs.push([
    `${sourceId}-selected-fill`,
    {
      id: `${sourceId}-selected-fill`,
      type: "line",
      source: sourceId,
      "source-layer": layer.table,
      filter: withAttr(["==", ["geometry-type"], "Polygon"]),
      paint: {
        "line-color": "#ffd43b",
        /*
         * 同样：选中才有描边宽度。
         *
         * `case` 是「selected 为 false → 0」，不是「为 false 时 2.5」。
         */
        "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 0, 2.5],
        "line-opacity": 0.95,
      },
    } as maplibregl.LayerSpecification,
  ]);

  if (labelField) {
    specs.push([
      `${sourceId}-label`,
      {
        id: `${sourceId}-label`,
        type: "symbol",
        source: sourceId,
        "source-layer": layer.table,
        // 只有点才标 —— 面要素标一次会把整个面糊满重复文字。
        filter: withAttr(["==", ["geometry-type"], "Point"]),
        layout: {
          visibility,
          "text-field": ["to-string", ["get", labelField]],
          "text-size": 10,
          "text-font": ["Noto Sans Regular"],
          "text-offset": [0, 1.1],
          "text-anchor": "top",
          // 允许重叠一部分，但优先标靠前的：全禁止会让小比例尺下一个都标不出来。
          "text-allow-overlap": false,
          "text-ignore-placement": false,
          "symbol-sort-key": ["to-number", ["get", labelField]],
        },
        paint: {
          "text-color": "#1a1a1a",
          "text-halo-color": "rgba(255,255,255,0.85)",
          "text-halo-width": 1.2,
        },
      } as maplibregl.LayerSpecification,
    ]);
  }

  for (const [id, spec] of specs) {
    if (instance.getLayer(id)) instance.removeLayer(id);
    instance.addLayer(spec);
  }
  // 删掉这次不再需要的（例如取消标注后残留的那个 label 层）
  for (const existing of instance.getStyle()?.layers ?? []) {
    if (!existing.id.startsWith(`${sourceId}-`)) continue;
    if (specs.some(([id]) => id === existing.id)) continue;
    if (instance.getLayer(existing.id)) instance.removeLayer(existing.id);
  }
}

/**
 * 把选中集同步到 MapLibre 的 feature-state。
 *
 * 先清掉所有旧的 `selected` 再设新的 —— `feature-state` 是增量接口，漏清一个
 * 就会留下一个永远亮着的点。
 */
function applyHighlight(instance: MlMap, selected: Map<string, Set<string>>) {
  const mapping = selectionIds(instance);

  /*
   * 清掉不在选中集里的图层。
   *
   * 遍历的是**已有映射**而不是 `selected` —— 一个图层从「有选中」变成
   * 「没选中」时要清，而那时它已经不在 `selected` 里了，按 `selected`
   * 遍历会漏掉它。
   */
  const touched = new Set<string>();
  for (const [key, id] of mapping) {
    const [layerId] = key.split("|");
    if (selected.has(layerId)) continue;
    instance.removeFeatureState({ source: `gis-${layerId}`, id });
  }

  for (const [layerId, entries] of selected) {
    for (const entry of entries) {
      /*
       * 两种来源，两种落点：
       *
       * - **点击选中**存的是属性签名（JSON），要靠映射反查要素 id —— 因为
       *   用户点的是「这条数据」，而同一个签名可能对应多个几何。
       * - **框选 / API 选中**存的就是 `_gid`。`promoteId: "_gid"` 之后
       *   要素 id 就是它本身，不需要反查。
       *
       * 一开始只有第一条路 —— 于是框选几十个要素之后地图上什么高亮都没有，
       * 面板却显示「选中 30 个」。`_gid` 是纯数字字符串，用正则区分。
       */
      const direct = /^\d+$/.test(entry) ? Number(entry) : undefined;
      const id = direct ?? mapping.get(`${layerId}|${entry}`);
      if (id === undefined) continue;
      instance.setFeatureState({ source: `gis-${layerId}`, id }, { selected: true });
      touched.add(`${layerId}|${String(id)}`);
    }
  }
  void touched;
}

/**
 * feature.id 映射按 Map 实例挂在组件外面。
 *
 * 放在组件 state 里会引发「改状态 → 重渲染 → 重建图层」的循环，而这个映射只
 * 是给高亮用的缓存。WeakMap 让它在 map.remove() 之后自然被回收。
 */
const FEATURE_IDS = new WeakMap<MlMap, Map<string, string | number>>();
function selectionIds(instance: MlMap) {
  let mapping = FEATURE_IDS.get(instance);
  if (!mapping) {
    mapping = new Map();
    FEATURE_IDS.set(instance, mapping);
  }
  return mapping;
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

/** 当前视口，代码模式里 `gis.map.view()` 的返回值。 */
function getView(instance: MlMap) {
  const center = instance.getCenter();
  return {
    center: [round(center.lng, 6), round(center.lat, 6)],
    zoom: round(instance.getZoom(), 3),
    pitch: round(instance.getPitch(), 2),
    bearing: round(instance.getBearing(), 2),
  };
}