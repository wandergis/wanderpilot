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

export interface GisState {
  ready: boolean;
  error?: string | null;
  layers: Layer[];
  viewport: Viewport;
  selection: unknown;
  tiles: TilesStats;
  basemap?: string;
  reason?: string;
}

export interface TablePreview {
  rows: Record<string, unknown>[];
}