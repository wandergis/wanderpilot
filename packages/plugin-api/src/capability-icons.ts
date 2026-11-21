// The runtime half is plain ESM so plugin UI bundles and the renderer can load
// it without a transformation step. This file is the typed public surface.
// @ts-expect-error - the ESM module has no separate declaration.
import * as runtime from "./capability-icons.mjs";

export type CapabilityIconName = "vision" | "reasoning";

export interface CapabilityIcon {
  label: string;
  viewBox: string;
  /** Optical normalization: the glyph is scaled and recentered before rendering. */
  scale: number;
  strokeWidth: number;
  inkCenter: [number, number];
  body: string;
}

export const CAPABILITY_ICONS = runtime.CAPABILITY_ICONS as Record<
  CapabilityIconName,
  CapabilityIcon
>;

export const CAPABILITY_ICON_SIZE = runtime.CAPABILITY_ICON_SIZE as number;

export function capabilityIconSvg(
  name: CapabilityIconName | string,
  size = CAPABILITY_ICON_SIZE,
): string {
  return runtime.capabilityIconSvg(name, size) as string;
}