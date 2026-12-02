import type { LayerStyle } from "./types";

export function formatBins(value: number | null | undefined): string;
export function swatches(style: LayerStyle | undefined): Array<{ color: string; label: string }>;
