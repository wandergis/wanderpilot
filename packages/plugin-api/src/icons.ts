// The runtime half is plain ESM so plugin UI bundles can load it without a
// transformation step. This file is the typed public surface.
import type { IconNode } from "lucide";

// @ts-expect-error - the ESM module has no separate declaration.
import * as runtime from "./icons.mjs";

export interface IconSvgOptions {
  /** Rendered width and height. 13–18 px is the house range. */
  size?: number;
  /** Defaults to 1.6, the house stroke. */
  strokeWidth?: number;
}

export function iconSvg(node: IconNode, options: IconSvgOptions = {}): string {
  return runtime.iconSvg(node, options) as string;
}
