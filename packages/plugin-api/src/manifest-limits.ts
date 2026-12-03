/**
 * Every count the manifest enforces, in one place.
 *
 * `manifest.ts` builds its zod schema from these numbers and
 * `scripts/docs-manifest.ts` renders them into `docs/plugin-api.md`, so the
 * contract cannot drift away from the validator. Change a number here, run
 * `pnpm docs:manifest`, and both the schema and the table follow.
 */
export const CONTRIBUTION_LIMITS = {
  commands: 50,
  ui: 20,
  themes: 20,
  skills: 20,
  chatBlocks: 20,
  context: 10,
  menus: 40,
  fileViewers: 20,
  artifactRenderers: 20,
  mcpServers: 10,
  workbench: 1,
} as const;

/** One line of the generated table: which section documents the contribution. */
export const CONTRIBUTION_DOCS: Record<keyof typeof CONTRIBUTION_LIMITS, string> = {
  commands: "## Registry",
  ui: "## Slots",
  themes: "## Themes",
  skills: "## Agent Skills",
  chatBlocks: "## Chat Blocks",
  context: "## Context Providers",
  menus: "## Menus",
  fileViewers: "## File Viewers",
  artifactRenderers: "### Artifact renderers",
  mcpServers: "## MCP Servers",
  workbench: "## Workbench (composer launcher)",
};

export const MANIFEST_LIMITS = {
  extensionDependencies: 20,
  activationEvents: 20,
} as const;