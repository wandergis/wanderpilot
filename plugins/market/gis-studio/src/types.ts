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