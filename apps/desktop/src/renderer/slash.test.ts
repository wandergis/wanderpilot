import { describe, expect, it } from "vitest";
import type { CommandSnapshot, PiCommandInfo } from "@wanderpilot/plugin-api";
import {
  buildSlashItems,
  findSlash,
  isComposerTokenKind,
  slashLabel,
  splitSlash,
  splitUserCommand,
} from "./slash";

describe("isComposerTokenKind", () => {
  it("keeps prompt-carrying entries in the composer as chips", () => {
    expect(isComposerTokenKind("skill")).toBe(true);
    expect(isComposerTokenKind("prompt")).toBe(true);
    expect(isComposerTokenKind("extension")).toBe(true);
  });

  it("runs workbench and builtin entries immediately", () => {
    expect(isComposerTokenKind("workbench")).toBe(false);
    expect(isComposerTokenKind("builtin")).toBe(false);
  });
});

describe("findSlash", () => {
  it("opens at the start of a message", () => {
    expect(findSlash("/", 1)).toEqual({ query: "" });
    expect(findSlash("/rev", 4)).toEqual({ query: "rev" });
  });

  /**
   * A pasted path starts with `/` and may contain no whitespace at all, so it used
   * to open the command menu with the whole path as the query — and Enter ran the
   * top-ranked command instead of sending the path.
   */
  it("stays closed for a path", () => {
    expect(findSlash("/Users/me/notes.txt", 20)).toBeUndefined();
    expect(findSlash("/etc/hosts", 10)).toBeUndefined();
    expect(findSlash("/", 1)).toEqual({ query: "" });
  });

  it("stays closed when the slash is not the first character", () => {
    expect(findSlash("open /etc/hosts", 15)).toBeUndefined();
    expect(findSlash("a /", 3)).toBeUndefined();
  });

  it("closes once the caret enters the arguments", () => {
    expect(findSlash("/files.open README.md", 20)).toBeUndefined();
    expect(findSlash("/files.open ", 12)).toBeUndefined();
  });
});

describe("splitSlash", () => {
  it("separates the command from its arguments", () => {
    expect(splitSlash("/files.open README.md")).toEqual({
      command: "files.open",
      args: "README.md",
    });
    expect(splitSlash("/session.new")).toEqual({ command: "session.new" });
  });

  it("drops empty arguments", () => {
    expect(splitSlash("/files.open   ")).toEqual({ command: "files.open" });
  });
});

describe("slashLabel", () => {
  it("turns a namespaced skill id into a readable chip name", () => {
    expect(slashLabel("skill:impeccable")).toBe("Impeccable");
    expect(slashLabel("skill:claude-dataviz")).toBe("Claude Dataviz");
    expect(slashLabel("slash-smoke")).toBe("Slash Smoke");
  });
});

const commands: CommandSnapshot[] = [
  {
    id: "files.open",
    title: "Open file",
    description: "Open a workspace file",
    keybinding: "⌘O",
    palette: true,
    pluginId: "files",
  },
  {
    id: "settings.open",
    title: "Settings",
    palette: true,
    pluginId: "settings",
  },
  {
    id: "hidden.command",
    title: "Hidden",
    palette: false,
    pluginId: "test",
  },
];

const piCommands: PiCommandInfo[] = [
  { name: "compact", description: "Compact the conversation context", source: "builtin" },
  { name: "tree", description: "Navigate the session tree", source: "builtin" },
  { name: "skill:review", description: "Review a pull request", source: "skill" },
  { name: "triage", description: "Triage an issue", source: "prompt", argumentHint: "<issue>" },
  { name: "deploy:staging", description: "Deploy to staging", source: "extension" },
];

describe("buildSlashItems", () => {
  it("merges workbench and Pi sources into grouped, palette-only entries", () => {
    const items = buildSlashItems(commands, piCommands, "");
    expect(items.map((item) => item.kind)).toEqual([
      "workbench",
      "workbench",
      "builtin",
      "skill",
      "prompt",
      "extension",
    ]);
    expect(items.some((item) => item.name === "hidden.command")).toBe(false);
    expect(items.find((item) => item.name === "skill:review")?.label).toBe("/skill:review");
    expect(items.find((item) => item.name === "compact")?.commandId).toBe("models.compact");
  });

  it("matches a skill by its bare name and keeps the skill prefix", () => {
    const items = buildSlashItems(commands, piCommands, "review");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "skill", name: "skill:review" });
  });

  it("drops Pi built-ins the workbench cannot execute", () => {
    const items = buildSlashItems(commands, piCommands, "tree");
    expect(items).toEqual([]);
  });

  it("keeps workbench commands resolvable by id", () => {
    const items = buildSlashItems(commands, piCommands, "files.open");
    expect(items[0]).toMatchObject({
      kind: "workbench",
      name: "files.open",
      commandId: "files.open",
    });
  });
});

describe("splitUserCommand", () => {
  it("chips a skill command and keeps the body", () => {
    expect(splitUserCommand("/skill:review 看一下这个 PR", piCommands)).toEqual({
      name: "skill:review",
      body: "看一下这个 PR",
      kind: "skill",
    });
  });

  it("resolves the kind of prompt and extension commands", () => {
    expect(splitUserCommand("/triage #12", piCommands)?.kind).toBe("prompt");
    expect(splitUserCommand("/deploy:staging", piCommands)).toMatchObject({
      kind: "extension",
      body: "",
    });
  });

  it("leaves unknown bare paths as plain text", () => {
    expect(splitUserCommand("/usr/bin", piCommands)).toBeUndefined();
  });

  it("keeps a namespaced chip while the catalog lags behind", () => {
    expect(splitUserCommand("/skill:local do it", piCommands)).toMatchObject({
      name: "skill:local",
      kind: undefined,
    });
  });

  it("does not chip built-in commands the workbench cannot run", () => {
    expect(splitUserCommand("/compact now", piCommands)).toBeUndefined();
  });
});
