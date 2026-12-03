/**
 * GIS Studio 面板。
 *
 * 布局：地图占满，控制层浮在上面。不用实心侧栏切割画布 —— 地图是主角，其余都退让。
 * 下面那条是「数据/图层」抽屉，可以收起，收起后地图就是整块。
 */
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { MapView } from ".//MapView";
import { LayerList } from ".//LayerList";
import { TablePanel } from ".//TablePanel";
import { SourcePanel } from ".//SourcePanel";
import { BasemapMenu } from ".//BasemapMenu";
import { AnalysisPanel } from ".//AnalysisPanel";
import { Legend } from ".//Legend";
import {
  LayersIcon,
  TableIcon,
  AnalysisIcon,
  SqlIcon,
  ImportIcon,
  BoxSelectIcon,
  MeasureIcon,
} from ".//icons";
import { SqlPanel } from ".//SqlPanel";
import { SelectionPanel } from ".//SelectionPanel";
import type { GisState, Layer, PanelApi, Viewport } from "../shared/types";

const DEFAULT_VIEWPORT: Viewport = { center: [116.4, 39.9], zoom: 3.5, pitch: 0 };

class Boundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="gis-root gis-fatal">
          <div className="gis-fatal-body">
            <strong>地图面板出错了</strong>
            <p>{this.state.error}</p>
            <button type="button" className="gis-btn" onClick={() => this.setState({ error: null })}>
              重试
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function Panel({ api }: { api: PanelApi }) {
  const [state, setState] = useState<GisState | null>(null);
  const [activeTable, setActiveTable] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<"layers" | "data" | "analysis" | "sql" | null>("layers");
  /**
   * 框选模式。
   *
   * 不常驻：开着的时候地图拖不动（要拿来画框），所以只在按下去之后生效，
   * 框完自动退出。
   */
  const [boxMode, setBoxMode] = useState(false);
  /** 光标所在的经纬度，移出地图就是 null。 */
  const [cursor, setCursor] = useState<{ lng: number; lat: number } | null>(null);
  /** 测量模式：量距离 / 量面积 / 不测。跟框选一样是一次性的。 */
  const [measureMode, setMeasureMode] = useState<"line" | "area" | null>(null);

  useEffect(() => {
    let alive = true;
    api.rpc
      .invoke("state")
      .then((next) => {
        if (alive) setState(next as GisState);
      })
      .catch(() => {});

    const off = api.rpc.on("state", (payload) => {
      if (!alive) return;
      setState(payload as GisState);
    });
    // 用户自己滚地图时只推视口，不推全量 —— 够比例尺和「飞过去」用。
    const offViewport = api.rpc.on("viewport", (payload) => {
      if (!alive) return;
      const next = payload as Viewport;
      setState((current) => (current ? { ...current, viewport: next } : current));
    });
    return () => {
      alive = false;
      off?.();
      offViewport?.();
    };
  }, [api]);

  /*
   * 告诉 main「面板开着」。
   *
   * 代码模式里的 `gis.map.*` 是从 main 发指令过来、由这里执行完回传的
   * （MapLibre 只在这里）。main 得知道有没有人在接活 —— 否则指令会挂到超时，
   * 报「地图没有响应」，而真实原因是面板根本没打开。
   */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    /*
     * 报到要重试。
     *
     * 面板比插件 main 先挂载是常态 —— 面板模块在渲染进程，main 在 worker 里
     * 异步激活。第一次调 `panel.hello` 得到的可能还是
     * `No RPC handler for panel.hello`（handler 还没注册完），而这一次失败如果
     * 就这么算了，main 那边永远以为面板没开，代码模式里所有 `gis.map.*` 都会报
     * 「地图面板没有打开」。
     *
     * 重试到成功为止，但有上限 —— 插件真没装的话不该无限转。
     */
    let tries = 0;
    let helloTimer = 0;
    const hello = () => {
      tries += 1;
      void api.rpc.invoke("panel.hello").catch(() => {
        if (!alive.current || tries >= 20) return;
        helloTimer = window.setTimeout(hello, 250);
      });
    };
    hello();

    /*
     * 延迟再报「走了」。
     *
     * StrictMode 会把 effect 跑两遍（mount → cleanup → mount）。cleanup 里立刻
     * 发 `panel.bye` 的话，第二次 mount 的 `panel.hello` 有可能先到（两个 IPC
     * 的顺序不保证），最后 main 以为面板已经关了 —— 表现是「面板明明开着，
     * 地图指令却报『面板没有打开』」。
     */
    return () => {
      alive.current = false;
      window.clearTimeout(helloTimer);
      window.setTimeout(() => {
        if (!alive.current) void api.rpc.invoke("panel.bye").catch(() => undefined);
      }, 300);
    };
  }, [api]);

  const layers = useMemo<Layer[]>(() => state?.layers ?? [], [state]);

  /*
   * 没有选中的图层时，默认用第一个。
   *
   * 分析面板和属性表都以「当前图层」为输入，但那个状态是 null 起步的 ——
   * 用户点开「分析」看到的是「先选一个图层」，而那个图层名在上一个面板里，
   * 得先切过去点一下再回来。第一次用的人会以为功能坏了。
   *
   * 默认第一个图层，然后用户想换再换 —— 多一步点选比多一次困惑好。
   */
  useEffect(() => {
    if (activeTable) return;
    const first = layers.find((layer) => layer.visible) ?? layers[0];
    if (first) setActiveTable(first.table);
  }, [layers, activeTable]);
  const viewport = state?.viewport ?? DEFAULT_VIEWPORT;
  const basemap = state?.basemap ?? "https://tiles.openfreemap.org/styles/liberty";
  const layerLabel = (id: string) => layers.find((layer) => layer.id === id)?.label ?? id;

  const importFile = useCallback(async () => {
    if (!api.ui.pickFile) {
      api.ui.toast("这个版本不支持选择文件", "warning");
      return;
    }
    const path = await api.ui.pickFile({ title: "导入地理数据" });
    if (!path) return;
    const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "layer";
    const table = base.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^(\d)/, "t_$1");
    try {
      await api.rpc.invoke("import", { path, table, label: base });
      api.ui.toast(`已导入 ${base}`, "success");
      setActiveTable(table);
    } catch (error) {
      api.ui.toast(`导入失败：${(error as Error).message}`, "error");
    }
  }, [api]);

  if (state && !state.ready) {
    return (
      <div className="gis-root">
        <div className="gis-fatal-body">
          <strong>数据库没起来</strong>
          <p>{state.error ?? "内置的 DuckDB 没能启动。检查应用的运行环境是否完整。"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="gis-root">
      <MapView
        api={api}
        basemap={basemap}
        layers={layers}
        viewport={viewport}
        boxMode={boxMode}
        onBoxDone={() => setBoxMode(false)}
        onCursor={setCursor}
        measureMode={measureMode}
        onMeasureDone={() => setMeasureMode(null)}
      />

      {/*
        顶栏只放「开关」和「工具」，不放读数。
        面板 317px 宽，实测原来 7 个文字按钮 + 坐标 + 缩放溢出 12px，
        flex 把每个按钮压到最小内容宽度后换行 —— 「图层」竖成两行、
        「+ 导入」竖成三行。四个面板开关换成 13px 图标就省出 100px 左右，
        这是从根因上解决，不是把字号再调小。
      */}
      <div className="gis-hud gis-hud-top">
        <button
          type="button"
          className={`gis-icon-chip${drawer === "layers" ? " is-on" : ""}`}
          onClick={() => setDrawer(drawer === "layers" ? null : "layers")}
          title={`图层 ${layers.length} 个`}
          aria-label="图层"
        >
          <LayersIcon />
        </button>
        <button
          type="button"
          className={`gis-icon-chip${drawer === "data" ? " is-on" : ""}`}
          onClick={() => setDrawer(drawer === "data" ? null : "data")}
          title="数据"
          aria-label="数据"
        >
          <TableIcon />
        </button>
        <button
          type="button"
          className={`gis-icon-chip${drawer === "analysis" ? " is-on" : ""}`}
          onClick={() => setDrawer(drawer === "analysis" ? null : "analysis")}
          title="分析"
          aria-label="分析"
        >
          <AnalysisIcon />
        </button>
        <button
          type="button"
          className={`gis-icon-chip${drawer === "sql" ? " is-on" : ""}`}
          onClick={() => setDrawer(drawer === "sql" ? null : "sql")}
          title="SQL"
          aria-label="SQL"
        >
          <SqlIcon />
        </button>

        {/* 工具跟开关之间留一道，两组不是一类东西 */}
        <span className="gis-hud-sep" />

        <button
          type="button"
          className={`gis-icon-chip${boxMode ? " is-on" : ""}`}
          onClick={() => setBoxMode((value) => !value)}
          title="框选：拖一个矩形，选中范围内的要素"
          aria-label="框选"
        >
          <BoxSelectIcon />
        </button>
        {/*
          测量：一个按钮循环切换「关 → 量距 → 量面 → 关」。
          两个独立按钮会多占一格，而这两个动作本来就是一类的；
          下拉菜单则多一次点击和一层要收起的浮层。
        */}
        <button
          type="button"
          className={`gis-chip gis-chip-tight${measureMode ? " is-on" : ""}`}
          onClick={() =>
            setMeasureMode((current) =>
              current === null ? "line" : current === "line" ? "area" : null,
            )
          }
          title={
            measureMode === "line"
              ? "量距离中：点几个点，双击或 Esc 结束"
              : measureMode === "area"
                ? "量面积中：点几个点，双击或 Esc 结束"
                : "测量：点一下切到量距离，再点一下量面积"
          }
        >
          {/* 窄到 240px 以下时文字让位给图标，见 styles.css 的容器查询 */}
          <span className="gis-chip-icon">
            <MeasureIcon />
          </span>
          <span className="gis-chip-text">
            {measureMode === "line" ? "量距" : measureMode === "area" ? "量面" : "测量"}
          </span>
        </button>

        <div className="gis-hud-fill" />

        {/*
          「接入 Agent」开关。

          接上之后，**当前这个会话**的模型才能看到 `gis_*` 工具。断开之后
          看不见 —— 所以在另一个跟地图无关的会话说「帮我改个 CSS」时，它
          不会先被 8 个 GIS 工具的描述占掉注意力。

          会话级而不是全局：同一个应用里可以一个会话做地图、另一个写代码。
        */}
        <AgentLink api={api} />

        <BasemapMenu api={api} />

        <button
          type="button"
          className="gis-icon-chip"
          onClick={importFile}
          title="导入地理数据"
          aria-label="导入"
        >
          <ImportIcon />
        </button>
      </div>

      {/*
        读数和测量结果挪到右下角单独一行。
        坐标在鼠标划过时会不断变，放在按钮中间会让整排跟着抖；右下角是
        比例尺和坐标的常规位置，眼睛也知道往那儿看。
      */}
      <div className="gis-hud gis-hud-readout">
        {cursor ? (
          <span className="gis-cursor">
            {cursor.lng.toFixed(5)}, {cursor.lat.toFixed(5)}
          </span>
        ) : null}
        <span className="gis-scale">{formatZoom(viewport.zoom)}</span>
      </div>

      {/* 图例贴左上、按钮组下面：右上角是按钮，左下角是抽屉，那里会打架。 */}
      <Legend layers={layers} hasDrawer={drawer !== null} />

      <SelectionPanel
        api={api}
        selection={state?.selection ?? null}
        layerLabel={layerLabel}
        hasDrawer={drawer !== null}
      />

      {drawer ? (
        <div className="gis-drawer">
          <div className="gis-drawer-head">
            <span>
              {/*
                数据面板的标题是「数据」而不是表名。
                它管的是「有哪些底料」，不是「某张表长什么样」；表名会在
                每一条数据下面用等宽字体写出来，那里才对得上 SQL。
              */}
              {drawer === "layers"
                ? "图层"
                : drawer === "data"
                  ? "数据"
                  : drawer === "analysis"
                    ? "空间分析"
                    : drawer === "sql"
                      ? "SQL"
                      : activeTable ?? "属性表"}
            </span>
            <button type="button" className="gis-icon" onClick={() => setDrawer(null)}>
              ×
            </button>
          </div>
          <div className="gis-drawer-body">
            {drawer === "layers" ? (
              <LayerList
                api={api}
                layers={layers}
                activeTable={activeTable}
                onPreview={(table) => {
                  setActiveTable(table);
                  setDrawer("data");
                }}
              />
            ) : drawer === "sql" ? (
              <SqlPanel
                api={api}
                onLayer={(table) => {
                  setActiveTable(table);
                  setDrawer("layers");
                }}
              />
            ) : drawer === "analysis" ? (
              <AnalysisPanel
                api={api}
                layers={layers}
                activeTable={activeTable}
                onDone={(table) => {
                  /*
                   * 分析链：结果直接成为下一次分析的输入。
                   *
                   * `activeTable` 就是分析面板的输入源，所以设成结果表之后，
                   * 人可以直接选另一个操作接着跑 —— 不用先去图层列表切一遍。
                   * 这是「缓冲区 → 求交 → 算面积」这类多步分析能顺手做下去的前提。
                   */
                  setActiveTable(table);
                  /*
                   * 分析结果是默认不显示的（避免一份源图层的拷贝把它盖住），
                   * 但人刚跑完分析就是想看结果，所以这里替他把这一层打开。
                   */
                  void api.rpc.invoke("layer.update", { id: table, patch: { visible: true } });
                  /*
                   * 不回图层抽屉。
                   *
                   * 原来这里 `setDrawer("layers")`，等于每跑一步分析就把面板关掉，
                   * 想接着跑下一步得重新点开「分析」再选操作 —— 多步分析因此
                   * 变成「跑一步、切一次」，链就断了。
                   */
                }}
              />
            ) : drawer === "data" ? (
              <SourcePanel
                api={api}
                sources={state?.sources ?? []}
                layers={layers}
                onOpenTable={(table) => setActiveTable(table)}
                /*
                 * 点数据下面的图层行 → 切到图层面板打开它的样式。
                 * 两个面板仍然各管各的，但「数据 → 它怎么画的」只需要一次点击，
                 * 不用先切抽屉再找行。
                 */
                onOpenLayer={() => setDrawer("layers")}
                onUpload={importFile}
              />
            ) : (
              <TablePanel api={api} table={activeTable} />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 「让 Agent 操作本面板」开关。
 *
 * 不显示在工具条里看不清的话，至少状态要可见：接了是实心、没接是空心。
 *
 * 之所以需要这个开关：插件工具是全局注册的，但**用不用得上**是会话的属性。
 * 没有它，装了 GIS 插件就等于每个会话都背着 8 个工具的描述 —— 开个新会话
 * 说「帮我改个 CSS」，模型先要读完一堆 `gis_sql` 的说明。
 */
function AgentLink({ api }: { api: PanelApi }) {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  /* 读一次当前状态。宿主老版本没有这个方法，就整块不显示。 */
  useEffect(() => {
    if (!api.services.agent?.toolkits) return;
    let alive = true;
    void api.services.agent
      .toolkits()
      .then((list) => {
        if (alive) setLinked(list.includes("gis"));
      })
      .catch(() => {
        if (alive) setLinked(null);
      });
    return () => {
      alive = false;
    };
  }, [api]);

  if (linked === null) return null;

  const toggle = async () => {
    if (!api.services.agent?.toolkits || !api.services.agent.setToolkits) return;
    setBusy(true);
    try {
      const current = await api.services.agent.toolkits();
      const next = linked ? current.filter((k) => k !== "gis") : [...current, "gis"];
      await api.services.agent.setToolkits(next);
      setLinked(!linked);
      api.ui.toast(
        linked ? "已让 Agent 断开本面板" : "Agent 现在可以操作本面板了",
        linked ? "info" : "success",
      );
    } catch (error) {
      api.ui.toast(`切换失败：${(error as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={`gis-chip gis-chip-tight${linked ? " is-on" : ""}`}
      onClick={() => void toggle()}
      disabled={busy}
      title={
        linked
          ? "Agent 已接入本面板 —— 当前会话里它能读地图状态、改样式、跑 SQL"
          : "让 Agent 操作本面板。只影响当前会话"
      }
      aria-pressed={linked}
    >
      <span className="gis-chip-icon">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <circle cx="8" cy="8" r="2.2" fill="currentColor" />
          <path
            d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            fill="none"
          />
        </svg>
      </span>
      <span className="gis-chip-text">{linked ? "已接入" : "接入 Agent"}</span>
    </button>
  );
}

function formatZoom(zoom: number): string {
  return `z${zoom.toFixed(1)}`;
}

export function mount(root: HTMLElement, api: PanelApi) {
  const container = document.createElement("div");
  container.className = "gis-mount";
  root.appendChild(container);
  const reactRoot = createRoot(container);
  reactRoot.render(
    <Boundary>
      <Panel api={api} />
    </Boundary>,
  );
  return () => {
    reactRoot.unmount();
    container.remove();
  };
}