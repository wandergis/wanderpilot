/**
 * Plugin management as agent tools.
 *
 * The workbench could already install, reload, disable and read plugin logs —
 * but only from the Customize UI. That left the whole development loop pointing
 * at a human: write the plugin, tell the user the path, wait for them to click
 * Add plugin, then read the error out of a panel and paste it back.
 *
 * These tools close that loop. The agent writes a plugin, links it, reloads it,
 * reads the error if it failed, fixes it, and repeats — without asking anyone
 * to move a mouse.
 *
 * Design notes:
 *
 * - Every tool returns a compact, readable `text`. The caller is usually about to
 *   decide what to do next, so the message says what happened, not just "ok".
 * - `install` takes `mode`. `copy` is for something you are done with; `link`
 *   keeps the source authoritative so `reload` sees edits. Linking is the
 *   default because that is what a development loop needs.
 * - Failures come back as `isError` results with the real message. A plugin that
 *   loads with a syntax error is not an exception here — the host records it in
 *   the plugin's status, and `reload`/`inspect` surface it.
 */

import type { PluginSnapshot } from "@wanderpilot/plugin-api";

export interface PluginToolHost {
  installFromPath(path: string): Promise<PluginSnapshot>;
  /**
   * Brings a plugin's panel to the front, if it contributes one.
   *
   * Reloading a panel plugin and then saying "done" leaves the user looking at
   * whatever tab they had open — the change is invisible until they go find it. The
   * app already knows how to switch panels; this is the hook for it.
   *
   * Returns the panel it focused, or undefined when the plugin has no panel.
   * Optional so a headless host can omit it.
   */
  focusPanel?(pluginId: string): string | undefined;
  linkFromPath(path: string): Promise<PluginSnapshot>;
  reload(id: string): Promise<PluginSnapshot>;
  uninstall(id: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  list(): PluginSnapshot[];
  logsFor(id: string): Array<{ level?: string; message?: string; at?: string; detail?: string }>;
}

/** One tool as pi's registerTool wants it. */
export interface HostTool {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  execute(input: Record<string, unknown>): Promise<{ text: string; isError?: boolean }>;
}

/** Trims a stack to the frames that name the plugin, not node internals. */
export function trimStack(stack: string | undefined, limit = 6): string {
  if (!stack) return "";
  const lines = stack
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("at node:"));
  return lines.slice(0, limit).join("\n");
}

/** A one-line summary plus its failure detail, for any snapshot. */
export function describePlugin(snapshot: PluginSnapshot): string {
  const head = `${snapshot.id} — ${snapshot.status} (${snapshot.source}${snapshot.linked ? ", linked" : ""})`;
  if (snapshot.status !== "error") return head;
  const parts = [head];
  if (snapshot.error) parts.push(`error: ${snapshot.error}`);
  const stack = trimStack(snapshot.errorStack);
  if (stack) parts.push(stack);
  return parts.join("\n");
}

/** Formats recent log lines, newest last, capped so a loop cannot flood context. */
export function formatLogs(
  entries: Array<{ level?: string; message?: string; at?: string; detail?: string }>,
  limit = 40,
): string {
  const recent = entries.slice(-limit);
  if (recent.length === 0) return "(no log output)";
  return recent
    .map((entry) => {
      const level = (entry.level ?? "info").toUpperCase().padEnd(5);
      return `${level} ${entry.message ?? ""}`.trimEnd();
    })
    .join("\n");
}

/**
 * Builds the tool set against a host.
 *
 * Kept as a factory rather than a static list so tests can pass a stub, and so
 * the engine owns nothing but the registration.
 */
export function createPluginTools(host: PluginToolHost): HostTool[] {
  return [
    {
      name: "plugin_install",
      label: "Install plugin",
      description:
        "Install a plugin from a directory or a .zip archive (plugin.json at the root, " +
        "or inside a single top-level folder). Use mode=link while developing: the " +
        "plugin directory becomes a symlink to your source, so edits take effect on " +
        "reload without reinstalling. Use the default copy — or hand over a .zip — for " +
        "a finished plugin that should be independent of its source folder.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Directory containing plugin.json, or a .zip of it. Relative paths resolve from the workspace.",
          },
          mode: {
            type: "string",
            enum: ["link", "copy"],
            description: "link (default) keeps the source authoritative; copy snapshots it.",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
      async execute(input) {
        const path = String(input.path ?? "").trim();
        if (!path) return { text: "path is required", isError: true };
        const mode = input.mode === "copy" ? "copy" : "link";
        try {
          const snapshot =
            mode === "link" ? await host.linkFromPath(path) : await host.installFromPath(path);
          const lines = [describePlugin(snapshot)];
          if (snapshot.status === "active") {
            lines.push("Loaded. Call plugin_reload after editing source.");
          } else if (snapshot.status === "error") {
            lines.push("It failed to load. Fix the error above, then call plugin_reload.");
          }
          return { text: lines.join("\n") };
        } catch (error) {
          return { text: `install failed: ${message(error)}`, isError: true };
        }
      },
    },
    {
      name: "plugin_reload",
      label: "Reload plugin",
      description:
        "Reload a plugin after editing its source. This is the normal refresh: it re-imports " +
        "the main module and re-mounts the UI, keeps the plugin's data and its directory, and " +
        "needs no restart. Returns the new status, and on failure the error and the part of " +
        "the stack that points at the plugin. If the plugin contributes a right-hand panel, " +
        "that panel is brought to the front.",
      parameters: {
        type: "object",
        properties: { id: { type: "string", description: "Plugin id from plugin.json." } },
        required: ["id"],
        additionalProperties: false,
      },
      async execute(input) {
        const id = String(input.id ?? "").trim();
        if (!id) return { text: "id is required", isError: true };
        try {
          const startedAt = Date.now();
          const snapshot = await host.reload(id);
          if (snapshot.status === "error") {
            return { text: describePlugin(snapshot), isError: true };
          }
          const lines = [describePlugin(snapshot)];

          // A UI entry can fail to import while the plugin itself stays `active`:
          // the mount happens in the renderer, after activation, and the failure
          // never reaches plugin status. Reporting success here while the panel
          // shows an error is what made "reload worked" untrustworthy — so check
          // whether a UI error was recorded and pass it through.
          //
          // Only errors from *this* reload. The log is a ring buffer that survives
          // reloads, so "the last error" is usually a stale one from an earlier
          // attempt: a fixed plugin kept reporting its old failure forever, and a
          // broken one could report success if its error predated the reload.
          const uiError = host
            .logsFor(id)
            .filter((entry) => entry.level === "error" && Date.parse(entry.at ?? "") >= startedAt)
            .at(-1);
          if (uiError) {
            lines.push("");
            lines.push(`Its UI failed to mount: ${uiError.message}`);
            lines.push(
              "The plugin is still active, so its commands and tools work; only the panel is broken.",
            );
            return { text: lines.join("\n"), isError: true };
          }
          // Put the result in front of the user instead of leaving them on whatever
          // tab was open. Only after a successful reload — a broken plugin would
          // just flash an error panel.
          const focused = host.focusPanel?.(id);
          if (focused) lines.push(`Brought its panel "${focused}" to the front.`);
          return { text: lines.join("\n") };
        } catch (error) {
          return { text: `reload failed: ${message(error)}`, isError: true };
        }
      },
    },
    {
      name: "plugin_logs",
      label: "Plugin logs",
      description:
        "Read a plugin's recent log output. Use this after a reload when the status is fine " +
        "but the plugin is not doing what you expect.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          limit: { type: "number", description: "How many lines to return (default 40)." },
        },
        required: ["id"],
        additionalProperties: false,
      },
      async execute(input) {
        const id = String(input.id ?? "").trim();
        if (!id) return { text: "id is required", isError: true };
        try {
          const limit = Number.isFinite(input.limit) ? Math.max(1, Number(input.limit)) : 40;
          return { text: formatLogs(host.logsFor(id), limit) };
        } catch (error) {
          return { text: `could not read logs: ${message(error)}`, isError: true };
        }
      },
    },
    {
      name: "plugin_list",
      label: "List plugins",
      description:
        "List installed plugins with their status. Use it to find a plugin's id, or to see " +
        "which of your plugins failed to load.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async execute() {
        try {
          const plugins = host.list().filter((plugin) => plugin.source === "installed");
          if (plugins.length === 0) return { text: "No plugins installed." };
          return { text: plugins.map(describePlugin).join("\n") };
        } catch (error) {
          return { text: `could not list plugins: ${message(error)}`, isError: true };
        }
      },
    },
    {
      name: "plugin_uninstall",
      label: "Uninstall plugin",
      description:
        "Remove an installed plugin **and delete its stored data**. With a linked install only " +
        "the symlink is removed and the source folder is left alone; with a copied install the " +
        "plugin directory is deleted too.\n\n" +
        "Never use this to refresh a plugin — that is plugin_reload, which keeps both the data " +
        "and the directory. Reinstalling to clear a cache destroys whatever the plugin had " +
        "accumulated.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
      async execute(input) {
        const id = String(input.id ?? "").trim();
        if (!id) return { text: "id is required", isError: true };
        try {
          await host.uninstall(id);
          return { text: `Removed ${id}.` };
        } catch (error) {
          return { text: `uninstall failed: ${message(error)}`, isError: true };
        }
      },
    },
  ];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}