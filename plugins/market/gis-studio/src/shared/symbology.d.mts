import type { LayerStyle } from "./types";

export const RAMPS: Record<string, string[]>;
export const LEGACY_RAMP_ALIAS: Record<string, string>;
export const RAMP_KIND: Record<string, "sequential" | "diverging" | "categorical">;
export const SYMBOLOGY_MODES: Array<LayerStyle["mode"]>;

export function rampColors(name: string | undefined): string[];
export function rampsFor(mode: LayerStyle["mode"]): string[];
export function defaultStyle(color: string): LayerStyle;
export function colorExpression(style: LayerStyle): unknown;
export function toNumberArray(rows: Array<Record<string, unknown>>, field: string): number[];
export function categorize(
  rows: Array<Record<string, unknown>>,
  field: string,
  limit?: number,
  rampName?: string,
): Array<{ value: string; count: number; color: string }>;
export function computeBreaks(
  values: number[],
  classes: number,
  method?: "quantile" | "equal" | "jenks",
): number[] | null;

export function sizeExpression(style: LayerStyle): unknown;
