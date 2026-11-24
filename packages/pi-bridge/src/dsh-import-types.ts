/**
 * The shapes the dsh import modules pass around.
 *
 * Extracted so dsh-import, dsh-theme-extract and the shell generator can share
 * them without importing each other. Re-exported from dsh-import.ts so existing
 * call sites keep working.
 */

import type { WorkbenchTheme } from "@wanderpilot/plugin-api";

export type DshClassification = "auto" | "partial" | "port";
export type DshImportKind = "skill" | "theme" | "mcp" | "plugin";

export interface DshSkillAsset {
  /** Skill name from SKILL.md frontmatter, falling back to the folder name. */
  name: string;
  description: string;
  path: string;
  /** Package-root relative files/folders referenced from the skill body. */
  assets: string[];
}

export interface DshThemeAsset {
  theme: WorkbenchTheme;
  source: string;
}

export interface DshMcpAsset {
  name: string;
  entry: Record<string, unknown>;
  source: string;
}

export interface DshImportItem {
  /** Stable id: `<kind>:<profile>:<package>:<name>`. */
  id: string;
  kind: DshImportKind;
  classification: DshClassification;
  name: string;
  description: string;
  profile: string;
  packageName?: string;
  version?: string;
  path: string;
  /** Generated plugin id for skill/theme packs; absent for MCP entries. */
  pluginId?: string;
  /** Already installed in the workbench. */
  installed?: boolean;
  reasons: string[];
  contents: string[];
  skills?: DshSkillAsset[];
  themes?: DshThemeAsset[];
  mcp?: DshMcpAsset[];
  /** Absolute path to the dsh client bundle, when this is a client plugin. */
  clientBundle?: string;
  /** Workbench slot the shell hosts it in. */
  clientSlot?: string;
  /**
   * Absolute path to the dsh host bundle, when the package ships one.
   *
   * The host half is what answers HTTP for the client half. Roughly half the
   * market ships one; without it a plugin renders and every request fails, which
   * is why so many installed correctly and did nothing.
   */
  hostBundle?: string;
  /** Present when at least part of the plugin needs an LLM-assisted port. */
  portPrompt?: string;
  /**
   * What carries over and what does not, one line per capability.
   *
   * `reasons` is prose meant to be read once. This is meant to be scanned and
   * compared across packages: every entry names a capability, says whether it
   * transferred, and — when it did not — what it would take.
   */
  compatibility?: DshCompatibilityEntry[];
}

export interface DshCompatibilityEntry {
  /** The dsh capability, e.g. "dsh.client", "Cordis 工具注册". */
  capability: string;
  /** `native` works as-is, `partial` needs rewriting, `none` cannot transfer. */
  status: "native" | "partial" | "none";
  /** Where the original lives, so a port has something to read. */
  source?: string;
  /** What the workbench offers instead, or why there is nothing. */
  note?: string;
}

export interface DshScanReport {
  home: string;
  profiles: string[];
  items: DshImportItem[];
  warnings: string[];
  scannedAt: number;
}

export interface DshImportSelection {
  ids: string[];
  overwrite?: boolean;
}

export interface DshImportResult {
  imported: string[];
  skipped: Array<{ id: string; reason: string }>;
  pluginIds: string[];
  warnings: string[];
  /** Theme ids that landed on disk, in the order they were imported. */
  themeIds: string[];
}

export interface DshManifest {
  name?: string;
  version?: string;
  description?: string;
  main?: string;
  dependencies?: Record<string, string>;
  dsh?: {
    bundle?: { patch?: string };
    client?: { platform?: string; inject?: string[] };
    profile?: { bundles?: string[] };
  };
}

/**
 * Where a dsh client bundle may live. Measured, not invented: the market ships
 * `client.js`, `lib/client.js` and `client/client.js` in roughly equal numbers.
 */
