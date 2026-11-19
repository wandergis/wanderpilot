import type { PiCommandInfo } from "@pi-workbench/plugin-api";

/**
 * Pi ships these interactive slash commands, but they are intentionally not
 * part of the public SDK surface. Mirror the documented list here so the
 * workbench can route the ones it can execute; anything not bound by the
 * renderer is filtered out instead of being advertised as working.
 */
export const PI_BUILTIN_COMMANDS: ReadonlyArray<
  Pick<PiCommandInfo, "name" | "description" | "argumentHint">
> = [
  { name: "settings", description: "Open the settings panel" },
  { name: "model", description: "Switch the active model", argumentHint: "<provider/model>" },
  { name: "tree", description: "Navigate the session tree and switch branches" },
  { name: "thinking", description: "Set the reasoning level", argumentHint: "<level>" },
  { name: "scoped-models", description: "Choose which models are available" },
  { name: "export", description: "Export the current session" },
  { name: "import", description: "Import a JSONL session" },
  { name: "share", description: "Share the session" },
  { name: "bug", description: "Report a bug to the Pi developers", argumentHint: "<description>" },
  { name: "copy", description: "Copy the last agent message" },
  { name: "name", description: "Rename the current session", argumentHint: "<name>" },
  { name: "session", description: "Show session information and context usage" },
  { name: "changelog", description: "Show changelog entries" },
  { name: "hotkeys", description: "Show keyboard shortcuts" },
  { name: "fork", description: "Fork from an earlier user message" },
  { name: "clone", description: "Duplicate the session at the current position" },
  { name: "trust", description: "Save the project trust decision" },
  { name: "login", description: "Configure provider authentication" },
  { name: "logout", description: "Remove provider authentication" },
  { name: "new", description: "Start a new session" },
  { name: "compact", description: "Compact the conversation context", argumentHint: "[instructions]" },
  { name: "resume", description: "Resume another session" },
  { name: "reload", description: "Reload extensions, skills, prompts and themes" },
  { name: "quit", description: "Quit the app" },
];

interface CommandSourceInfo {
  scope?: "user" | "project" | "temporary";
  origin?: "package" | "top-level";
}

export interface PiCommandSources {
  extension: Array<{ name: string; description?: string; sourceInfo?: CommandSourceInfo }>;
  prompts: Array<{
    name: string;
    description?: string;
    argumentHint?: string;
    sourceInfo?: CommandSourceInfo;
  }>;
  skills: Array<{ name: string; description?: string; sourceInfo?: CommandSourceInfo }>;
}

/**
 * The two Pi pieces that can contribute commands. A lazily restored session
 * only has the resource loader (skills/prompts); extensions only exist once
 * the real session boots.
 */
export interface PiCommandProviders {
  session?: {
    extensionRunner: {
      getRegisteredCommands(): Array<{
        invocationName: string;
        description?: string;
        sourceInfo?: CommandSourceInfo;
      }>;
    };
  };
  loader?: {
    getPrompts(): {
      prompts: Array<{
        name: string;
        description?: string;
        argumentHint?: string;
        sourceInfo?: CommandSourceInfo;
      }>;
    };
    getSkills(): {
      skills: Array<{ name: string; description?: string; sourceInfo?: CommandSourceInfo }>;
    };
  };
}

/** Collects whatever the current providers can offer, without requiring both. */
export function collectPiCommandSources(providers: PiCommandProviders): PiCommandSources {
  return {
    extension: (providers.session?.extensionRunner.getRegisteredCommands() ?? []).map((command) => ({
      name: command.invocationName,
      description: command.description,
      sourceInfo: command.sourceInfo,
    })),
    prompts: (providers.loader?.getPrompts().prompts ?? []).map((prompt) => ({
      name: prompt.name,
      description: prompt.description,
      argumentHint: prompt.argumentHint,
      sourceInfo: prompt.sourceInfo,
    })),
    skills: (providers.loader?.getSkills().skills ?? []).map((skill) => ({
      name: skill.name,
      description: skill.description,
      sourceInfo: skill.sourceInfo,
    })),
  };
}

function uniqueByName(commands: PiCommandInfo[]): PiCommandInfo[] {
  const seen = new Set<string>();
  return commands.filter((command) => {
    if (seen.has(command.name)) return false;
    seen.add(command.name);
    return true;
  });
}

/**
 * Merges Pi's built-in commands with the commands discovered from the live
 * session. Skill commands keep Pi's `skill:` prefix so submitting them is
 * enough for `session.prompt()` to expand the skill.
 */
export function assemblePiCommands(sources: PiCommandSources): PiCommandInfo[] {
  const builtin: PiCommandInfo[] = PI_BUILTIN_COMMANDS.map((command) => ({
    ...command,
    source: "builtin",
  }));
  const skills: PiCommandInfo[] = sources.skills.map((skill) => ({
    name: `skill:${skill.name}`,
    description: skill.description,
    source: "skill",
    scope: skill.sourceInfo?.scope,
    origin: skill.sourceInfo?.origin,
  }));
  const prompts: PiCommandInfo[] = sources.prompts.map((prompt) => ({
    name: prompt.name,
    description: prompt.description,
    source: "prompt",
    argumentHint: prompt.argumentHint,
    scope: prompt.sourceInfo?.scope,
    origin: prompt.sourceInfo?.origin,
  }));
  const extension: PiCommandInfo[] = sources.extension.map((command) => ({
    name: command.name,
    description: command.description,
    source: "extension",
    scope: command.sourceInfo?.scope,
    origin: command.sourceInfo?.origin,
  }));

  return [
    ...uniqueByName(builtin),
    ...uniqueByName(skills),
    ...uniqueByName(prompts),
    ...uniqueByName(extension),
  ];
}
