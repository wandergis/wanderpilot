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
}

/** 符号化。字段含义见 src/symbology.mjs。 */
export interface LayerStyle {
  mode: "single" | "graduated" | "ramp" | "categorized";
  color: string;
  ramp?: "sequential" | "diverging" | "categorical";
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
  id: string;
  table: string;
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
  layers: Record<string, { count: number; ids: number[]; features: Array<Record<string, unknown>> }>;
}

export interface GisState {
  ready: boolean;
  error?: string | null;
  layers: Layer[];
  viewport: Viewport;
  selection: Selection | null;
  tiles: TilesStats;
  basemap?: string;
  reason?: string;
}

export interface TablePreview {
  rows: Record<string, unknown>[];
}