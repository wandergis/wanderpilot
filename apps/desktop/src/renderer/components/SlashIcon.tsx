import type { PiCommandSource } from "@pi-workbench/plugin-api";
import { Box, Command, FileText, Plug, Sparkle, Terminal } from "lucide-react";
import type { SlashKind } from "../slash";

/**
 * One glyph per slash source, shared by the menu, the composer chip and the
 * sent message chip. Skills reuse the rail's sparkle so the same concept does
 * not get a second icon; extensions keep the plug and MCP/others stay distinct.
 */
export function SlashIcon({
  kind,
  size = 13,
}: {
  kind?: SlashKind | PiCommandSource;
  size?: number;
}) {
  if (kind === "workbench") return <Terminal size={size} />;
  if (kind === "builtin") return <Command size={size} />;
  if (kind === "skill") return <Sparkle size={size} />;
  if (kind === "prompt") return <FileText size={size} />;
  if (kind === "extension") return <Plug size={size} />;
  return <Box size={size} />;
}
