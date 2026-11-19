import { describe, expect, it } from "vitest";
import { assemblePiCommands, collectPiCommandSources, PI_BUILTIN_COMMANDS } from "./commands";

describe("assemblePiCommands", () => {
  it("keeps skills and prompts available before the session boots", () => {
    const sources = collectPiCommandSources({
      loader: {
        getPrompts: () => ({
          prompts: [{ name: "triage", description: "Triage an issue", argumentHint: "<issue>" }],
        }),
        getSkills: () => ({ skills: [{ name: "review", description: "Review a PR" }] }),
      },
    });
    const names = assemblePiCommands(sources).map((command) => command.name);
    expect(names).toContain("skill:review");
    expect(names).toContain("triage");
    expect(names).toContain("compact");
  });

  it("adds extension commands once the session exists", () => {
    const sources = collectPiCommandSources({
      session: {
        extensionRunner: {
          getRegisteredCommands: () => [{ invocationName: "slash-demo", description: "Demo" }],
        },
      },
    });
    expect(sources.extension).toEqual([{ name: "slash-demo", description: "Demo", sourceInfo: undefined }]);
    expect(sources.skills).toEqual([]);
  });

  it("keeps Pi built-ins first and prefixes skills for explicit invocation", () => {
    const commands = assemblePiCommands({
      extension: [{ name: "deploy", description: "Deploy the app" }],
      prompts: [
        {
          name: "triage",
          description: "Triage an issue",
          argumentHint: "<issue>",
          sourceInfo: { scope: "project", origin: "top-level" },
        },
      ],
      skills: [
        {
          name: "review",
          description: "Review a change",
          sourceInfo: { scope: "user", origin: "package" },
        },
      ],
    });

    expect(commands.slice(0, PI_BUILTIN_COMMANDS.length)).toEqual(
      PI_BUILTIN_COMMANDS.map((command) => ({ ...command, source: "builtin" })),
    );
    expect(commands.find((command) => command.name === "skill:review")).toEqual({
      name: "skill:review",
      description: "Review a change",
      source: "skill",
      scope: "user",
      origin: "package",
    });
    expect(commands.find((command) => command.name === "triage")).toEqual({
      name: "triage",
      description: "Triage an issue",
      source: "prompt",
      argumentHint: "<issue>",
      scope: "project",
      origin: "top-level",
    });
    expect(commands.find((command) => command.name === "deploy")?.source).toBe("extension");
  });

  it("deduplicates repeated names inside a source", () => {
    const commands = assemblePiCommands({
      extension: [
        { name: "deploy", description: "First" },
        { name: "deploy", description: "Second" },
      ],
      prompts: [],
      skills: [],
    });
    expect(commands.filter((command) => command.name === "deploy")).toHaveLength(1);
    expect(commands.find((command) => command.name === "deploy")?.description).toBe("First");
  });

  it("registers a slash command for every distinct skill name", () => {
    const commands = assemblePiCommands({
      extension: [],
      prompts: [],
      skills: [
        { name: "pdf", description: "Original PDF skill" },
        { name: "pdf-openai-skills", description: "Renamed duplicate" },
      ],
    });
    expect(
      commands
        .filter((command) => command.source === "skill")
        .map((command) => command.name),
    ).toEqual(["skill:pdf", "skill:pdf-openai-skills"]);
  });
});
