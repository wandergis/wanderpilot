import type { CommandSnapshot, PiCommandInfo } from "@wanderpilot/plugin-api";

export interface SlashToken {
  query: string;
}

export type SlashKind = "workbench" | "builtin" | "skill" | "prompt" | "extension";

/**
 * Slash entries that carry a prompt body. Picking one parks it as a composer
 * chip instead of running immediately: the user still needs to type what the
 * skill / template should act on, and the chip is expanded on send.
 */
export function isComposerTokenKind(kind: SlashKind): boolean {
  return kind === "skill" || kind === "prompt" || kind === "extension";
}

const ACRONYMS = new Set(["ai", "api", "cli", "http", "id", "mcp", "pdf", "svg", "ui"]);

/**
 * A chip-friendly name for a command: `skill:claude-dataviz` reads as
 * "Claude Dataviz". The raw invocation stays available in the tooltip.
 */
export function slashLabel(name: string): string {
  const bare = name.startsWith("skill:") ? name.slice(6) : name;
  return bare
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) =>
      ACRONYMS.has(part.toLowerCase())
        ? part.toUpperCase()
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join(" ");
}

export interface UserCommand {
  name: string;
  body: string;
  kind?: PiCommandInfo["source"];
}

/**
 * Splits a sent message that starts with a slash command into chip + body.
 * Unknown bare paths such as `/usr/bin` stay plain text; a namespaced command
 * keeps its chip even when the catalog lags behind, and its kind drives the
 * same icon the composer used.
 */
export function splitUserCommand(
  text: string,
  commands: PiCommandInfo[],
): UserCommand | undefined {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  if (!match) return undefined;
  const name = match[1];
  const known = commands.find(
    (command) => command.name === name && command.source !== "builtin",
  );
  if (!name.includes(":") && !known) return undefined;
  return { name, body: match[2] ?? "", kind: known?.source };
}

type BuiltinLocalAction = "model" | "thinking" | "export" | "rename" | "session";

/** Pi built-ins that the workbench can actually execute. */
export const PI_BUILTIN_BINDINGS: Record<
  string,
  { commandId?: string; local?: BuiltinLocalAction }
> = {
  settings: { commandId: "settings.open" },
  model: { local: "model" },
  "scoped-models": { local: "model" },
  thinking: { local: "thinking" },
  export: { local: "export" },
  name: { local: "rename" },
  session: { local: "session" },
  login: { commandId: "providers.open" },
  logout: { commandId: "providers.open" },
  new: { commandId: "session.new" },
  compact: { commandId: "models.compact" },
  resume: { commandId: "session.history" },
};

export interface SlashItem {
  key: string;
  kind: SlashKind;
  /** Command name without the leading slash. */
  name: string;
  label: string;
  description?: string;
  detail?: string;
  commandId?: string;
  local?: BuiltinLocalAction;
}

/**
 * Finds the slash command token at the caret. The menu only opens while the
 * caret sits inside the first word of a message that starts with `/`, so
 * `/files.open src/app.ts` still resolves the command but the argument text
 * never re-triggers the menu.
 */
export function findSlash(value: string, caret: number): SlashToken | undefined {
  if (!value.startsWith("/")) return undefined;
  const head = value.slice(0, caret);
  if (/\s/.test(head)) return undefined;
  // A path is not a command. `/Users/me/notes.txt` starts with a slash and has no
  // whitespace, so it used to open the command menu with the whole path as the
  // query — and Enter then ran whichever command ranked first instead of sending
  // the path. No command name contains a separator; a path always does.
  if (head.slice(1).includes("/")) return undefined;
  return { query: head.slice(1) };
}

/** Splits `/command rest of the line` into the command token and its args. */
export function splitSlash(value: string): { command: string; args?: string } {
  const body = value.slice(1);
  const space = body.search(/\s/);
  if (space === -1) return { command: body };
  const args = body.slice(space + 1).trim();
  return { command: body.slice(0, space), args: args || undefined };
}

function score(name: string, haystack: string, query: string): number | undefined {
  if (!query) return 0;
  if (name.toLowerCase().startsWith(query)) return 0;
  const bare = name.startsWith("skill:") ? name.slice(6) : name;
  if (bare.toLowerCase().startsWith(query)) return 1;
  return haystack.toLowerCase().includes(query) ? 2 : undefined;
}

/**
 * Merges workbench commands with Pi slash commands into one ranked menu.
 * Results stay grouped by source so the list reads as capabilities, not as
 * an undifferentiated command dump.
 */
export function buildSlashItems(
  commands: CommandSnapshot[],
  piCommands: PiCommandInfo[],
  rawQuery: string,
): SlashItem[] {
  const query = rawQuery.trim().toLowerCase();
  const ranked = (items: Array<{ rank: number; item: SlashItem }>): SlashItem[] =>
    items
      .toSorted(
        (left, right) => left.rank - right.rank || left.item.name.localeCompare(right.item.name),
      )
      .map((entry) => entry.item);

  const workbench = ranked(
    commands
      .filter((command) => command.palette)
      .flatMap((command) => {
        const haystack = `${command.id} ${command.title} ${command.description ?? ""}`;
        const rank = score(command.id, haystack, query);
        if (rank === undefined) return [];
        return [
          {
            rank,
            item: {
              key: `workbench:${command.id}`,
              kind: "workbench",
              name: command.id,
              label: command.title,
              description: command.description,
              detail: `${command.id}${command.keybinding ? ` · ${command.keybinding}` : ""}`,
              commandId: command.id,
            } satisfies SlashItem,
          },
        ];
      }),
  );

  const pi = ranked(
    piCommands.flatMap((command) => {
      const binding =
        command.source === "builtin" ? PI_BUILTIN_BINDINGS[command.name] : undefined;
      if (command.source === "builtin" && !binding) return [];
      const haystack = `${command.name} ${command.description ?? ""}`;
      const rank = score(command.name, haystack, query);
      if (rank === undefined) return [];
      // Directly installed commands outrank commands bundled by a Pi package,
      // so a freshly installed extension is never hidden behind SDK defaults.
      const weight = command.origin === "package" ? 1 : 0;
      return [
        {
          rank: rank * 2 + weight,
          item: {
            key: `pi:${command.source}:${command.name}`,
            kind: command.source,
            name: command.name,
            label: `/${command.name}`,
            description: command.description,
            detail: command.argumentHint,
            commandId: binding?.commandId,
            local: binding?.local,
          } satisfies SlashItem,
        },
      ];
    }),
  );

  // Keep every source visible on an empty `/` while still letting a typed
  // query surface its best matches first inside each group.
  const caps: Record<SlashKind, number> = {
    workbench: 8,
    builtin: 10,
    skill: 12,
    prompt: 6,
    extension: 6,
  };
  const order: SlashKind[] = ["workbench", "builtin", "skill", "prompt", "extension"];
  // Caps are applied per source so a crowded workbench command list can never
  // push skills, prompts or extension commands out of the unfiltered menu.
  return order.flatMap((kind) =>
    (kind === "workbench" ? workbench : pi.filter((item) => item.kind === kind)).slice(
      0,
      caps[kind],
    ),
  );
}
