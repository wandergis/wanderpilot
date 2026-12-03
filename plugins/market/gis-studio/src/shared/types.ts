/** 面板拿到的 API，只用到这里面的一部分。 */
export interface PanelApi {
  rpc: {
    invoke: (channel: string, payload?: unknown) => Promise<unknown>;
    on: (event: string, listener: (payload: unknown) => void) => () => void;
  };
  i18n: {
    t: (key: string, params?: Record<string, string | number>) => string;
    locale?: string;
  };

  ui: {
    toast: (message: string, tone?: "info" | "success" | "warning" | "error") => void;
    pickFile?: (options?: { title?: string; extensions?: string[] }) => Promise<string | undefined>;
    saveFile?: (options?: { title?: string; defaultName?: string }) => Promise<string | undefined>;
  };
  services: {
    /**
     * 跟 Agent 的会话级联动。
     *
     * 在 `api.services.agent`，**不是** `api.agent` —— 所有宿主能力都挂在
     * `services` 下面。
     *
     * 只在宿主提供了这些能力时存在（老版本宿主没有 `toolkits`），所以要判空。
     */
    agent?: {
      /** 当前会话接入了哪些工作台。 */
      toolkits?: () => Promise<string[]>;
      /** 改接入状态。立即生效，不用新开会话。 */
      setToolkits?: (toolkits: string[]) => Promise<void>;
    };
    files: {
      /** 在 Finder / 资源管理器里定位这个文件。 */
      reveal: (path: string) => Promise<void>;
      /**
       * 弹保存对话框，把这个文件**复制**到用户选的位置。
       *
       * 用它而不是让插件 main 自己写：main 拿不到保存对话框（`api.ui` 只在
       * 渲染进程）。导出先落到工作区，再用这个搬到用户要的地方，两边各做
       * 自己会做的事。
       */
      saveCopy: (path: string) => Promise<string | undefined>;
    };
  };
}

/** 符号化。字段含义见 src/symbology.mjs。 */
export interface LayerStyle {
  mode: "single" | "graduated" | "ramp" | "categorized";
  color: string;
  /** 色带名，见 symbology.mjs 的 RAMPS。旧值 sequential/diverging/categorical 仍可读。 */
  ramp?: string;
  field: string | null;
  classes?: number;
  method?: "quantile" | "equal";
  breaks?: number[] | null;
  categories?: Array<{ value: string; count?: number; color: string }> | null;
  sizeBy?: { field: string; breaks: number[] } | null;
  labelField?: string | null;
  opacity?: number;
  render?: "auto" | "heatmap" | "extrude";
  heightBy?: string | null;
  heightScale?: number;
}

/**
 * 图层的属性过滤。
 *
 * 为什么不直接写一段 SQL：那样每次改条件都要重出全部瓦片，试一个值等一秒。
 * 这里存的是**条件**，界面把它翻成 MapLibre 的 `filter` 表达式 —— 改条件只
 * 影响渲染，瓦片不重建，滑杆拖动都是即时的。
 *
 * 代价是表达力有限：只支持「字段 关系 值」，不支持子查询、跨字段比较。
 * 复杂条件走 SQL 面板建新表 —— 那条路本来就在。
 */
export interface LayerFilter {
  /** 字段名。空表示没有过滤。 */
  field: string;
  op: "=" | "!=" | ">" | ">=" | "<" | "<=" | "contains" | "in";
  /** `in` 用逗号分隔的多个值，其余是单个值。 */
  value: string;
}

export interface Layer {
  /** 图层自己的标识。`demo_places` / `demo_places-2`… */
  id: string;
  table: string;
  /**
   * 指向数据源。同一份数据可以挂多个图层，它们 `sourceId` 相同而 `id` 不同 ——
   * 一个按分类着色看构成、一个热力图看密度，同时显示。
   */
  sourceId: string;
  label: string;
  geomColumn: string | null;
  visible: boolean;
  color: string;
  opacity: number;
  rowCount?: number;
  columns?: string[];
  version: number;
  style: LayerStyle;
  filter?: LayerFilter | null;
}

export interface Viewport {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing?: number;
}

export interface TilesStats {
  size: number;
  max: number;
  hits: number;
  misses: number;
}

/** 选中的要素。按图层分组，属性快照最多 200 条。 */
export interface Selection {
  total: number;
  layers: Record<
    string,
    {
      count: number;
      ids: number[];
      features: Array<Record<string, unknown>>;
      /**
       * 这些要素来自哪份**数据**。
       *
       * 选中是按图层分组的（一个图层一套样式），但人想知道的是「这是哪份
       * 数据」—— 数据和图层拆开之后，`demo_places-2` 这种图层名不指向任何
       * 数据，光看它等于没答案。
       */
      sourceId: string | null;
      sourceLabel: string | null;
      sourceTable: string | null;
    }
  >;
}

export interface GisState {
  ready: boolean;
  error?: string | null;
  layers: Layer[];
  /**
   * 数据源。一份数据可能对应多个图层 —— 图层是它的画法，它是底料。
   * 数据面板管的是这一份列表（上传 / 查看 / 删除），图层面板管怎么画。
   */
  sources: Source[];
  viewport: Viewport;
  selection: Selection | null;
  tiles: TilesStats;
  basemap?: string;
  reason?: string;
}

export interface Source {
  id: string;
  table: string;
  label: string;
  rowCount: number;
  columns: string[];
  columnCount: number;
  geomColumn: string | null;

  /* ---- 出处：数据源的身份 ---- */
  /** 原始文件名，例如 `districts.parquet`。示例数据是「示例 · xxx.parquet」。 */
  origin: string | null;
  /** 导入时间，ISO 字符串。 */
  importedAt: string | null;
  /** 数据声明的坐标系，例如 `EPSG:4326`。 */
  crs: string | null;
  /** 空间范围 `[west, south, east, north]`，没有几何就 null。 */
  bbox: [number, number, number, number] | null;
}

export interface TablePreview {
  rows: Record<string, unknown>[];
}