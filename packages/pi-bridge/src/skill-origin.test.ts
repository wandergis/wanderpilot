import { describe, expect, it } from "vitest";
import { skillOriginOf } from "./skill-origin";

const options = {
  cwd: "/work/project",
  profileDir: "/data/workbench/agent",
  pluginRoots: ["/work/project/plugins/builtin/demo/skills"],
  homeDir: "/Users/me",
};

describe("skillOriginOf", () => {
  it("recognises project skills under .pi", () => {
    expect(skillOriginOf("/work/project/.pi/skills/review", options)).toBe("project");
    expect(skillOriginOf("/work/project/.pi/skills", options)).toBe("project");
  });

  it("recognises project .agents skills, including ancestor folders", () => {
    expect(skillOriginOf("/work/project/.agents/skills/demo", options)).toBe("project");
    expect(
      skillOriginOf("/work/project/.agents/skills/demo", { ...options, cwd: "/work/project/sub" }),
    ).toBe("project");
  });

  it("keeps the home .agents library separate from project skills", () => {
    expect(skillOriginOf("/Users/me/.agents/skills/a1", options)).toBe("shared");
    expect(
      skillOriginOf("/Users/me/.agents/skills/a1", { ...options, cwd: "/Users/me/work/demo" }),
    ).toBe("shared");
  });

  it("recognises profile skills anywhere under the agent dir", () => {
    expect(skillOriginOf("/data/workbench/agent/skills/notes", options)).toBe("profile");
    expect(skillOriginOf("/data/workbench/agent/packages/demo/skill", options)).toBe("profile");
  });

  it("recognises plugin-contributed skill roots", () => {
    expect(skillOriginOf("/work/project/plugins/builtin/demo/skills/coach", options)).toBe(
      "plugin",
    );
  });

  it("treats settings-declared roots outside the known dirs as app profile", () => {
    expect(skillOriginOf("/Users/me/shared-skills/lint", options)).toBe("profile");
  });

  it("does not treat a sibling with the same prefix as inside", () => {
    expect(skillOriginOf("/work/project/.pi2/skills", options)).toBe("profile");
    expect(skillOriginOf("/Users/me/.agents2/skills", options)).toBe("profile");
    expect(skillOriginOf("/data/workbench/agent2/skills", options)).toBe("profile");
  });
});
