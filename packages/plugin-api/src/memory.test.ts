import { describe, expect, it } from "vitest";
import {
  composeMemoryBlock,
  parseMemory,
  planMemoryBudget,
  serializeMemory,
  type MemoryEntry,
} from "./memory";

const entry = (id: string, text: string, createdAt = 1_700_000_000_000): MemoryEntry => ({
  id,
  scope: "global",
  text,
  createdAt,
  updatedAt: createdAt,
});

describe("memory files", () => {
  it("round-trips entries with metadata", () => {
    const source = [entry("m_1", "Prefers pnpm for installs."), entry("m_2", "Replies in Chinese.")];
    const parsed = parseMemory(serializeMemory(source), "global");
    expect(parsed).toEqual(source);
  });

  it("dedupes repeated facts and ignores headings", () => {
    const content = [
      "# Memory",
      "- Use pnpm. <!-- id: m_1; created: 1 -->",
      "- use PNPM. <!-- id: m_2; created: 2 -->",
      "- Ships local-first. <!-- id: m_3 -->",
    ].join("\n");
    const parsed = parseMemory(content, "project");
    expect(parsed.map((item) => item.text)).toEqual(["Use pnpm.", "Ships local-first."]);
    expect(parsed[0]?.scope).toBe("project");
  });

  it("flattens multi-line text and drops unsafe comments", () => {
    const parsed = parseMemory("- first line\n  second line <!-- id: m_1 -->\n- shot --> now", "global");
    expect(parsed[0]?.text).toBe("first line second line");
    expect(parsed[1]?.text).toBe("shot now");
  });

  it("round-trips wiki metadata and keeps legacy files readable", () => {
    const source: MemoryEntry[] = [
      {
        ...entry("m_1", "Run pnpm test before commit."),
        title: "Before you commit",
        category: "command",
        source: "auto",
      },
    ];
    const parsed = parseMemory(serializeMemory(source), "project");
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      title: "Before you commit",
      category: "command",
      source: "auto",
    });

    const legacy = parseMemory("- Uses pnpm. <!-- id: m_9; created: 1; updated: 2 -->", "global");
    expect(legacy[0]).toMatchObject({ text: "Uses pnpm.", id: "m_9", createdAt: 1, updatedAt: 2 });
    expect(legacy[0]?.title).toBeUndefined();
  });

  it("drops unknown categories and sources instead of leaking raw metadata", () => {
    const parsed = parseMemory(
      "- Fact. <!-- id: m_1; category: weird; source: shell -->",
      "global",
    );
    expect(parsed[0]?.category).toBeUndefined();
    expect(parsed[0]?.source).toBeUndefined();
  });

});

describe("composeMemoryBlock", () => {
  it("plans the budget from newest to oldest and reports the overflow", () => {
    const entries = Array.from({ length: 40 }, (_, index) =>
      entry(`m_${index}`, `${"x".repeat(100)} #${index}`, index + 1),
    );
    const plan = planMemoryBudget(entries, 500);
    expect(plan.omitted).toBeGreaterThan(0);
    expect(plan.used).toBeLessThanOrEqual(500);
    expect(plan.included[0]?.text).toContain("#39");
    expect(plan.included.length + plan.omitted).toBe(entries.length);
  });

  it("returns an empty string when nothing is enabled", () => {
    expect(
      composeMemoryBlock({
        global: [entry("m_1", "Prefers pnpm.")],
        project: [],
        injection: { global: false, project: false },
      }),
    ).toBe("");
  });

  it("labels both scopes and escapes markup", () => {
    const block = composeMemoryBlock({
      global: [entry("m_1", "Prefers <pnpm> & pnpm dlx.")],
      project: [{ ...entry("m_2", "Run pnpm test before commit."), scope: "project" }],
      projectPath: "/work/app",
      injection: { global: true, project: true },
    });
    expect(block).toContain('<workbench-memory scopes="global,project">');
    expect(block).toContain('<scope name="global">');
    expect(block).toContain('<scope name="project" path="/work/app">');
    expect(block).toContain("Prefers &lt;pnpm&gt; &amp; pnpm dlx.");
    expect(block).toContain("current user request always wins");
  });

  it("clips a scope to its character budget", () => {
    const many = Array.from({ length: 60 }, (_, index) =>
      entry(`m_${index}`, `Long preference number ${index} ${"x".repeat(120)}`),
    );
    const block = composeMemoryBlock({
      global: many,
      project: [],
      injection: { global: true, project: false },
    });
    expect(block).toContain("older entries omitted to fit the memory budget");
    expect(block.length).toBeLessThan(5_000);
  });


  it("uses the wiki title as the injected heading", () => {
    const block = composeMemoryBlock({
      global: [{ ...entry("m_1", "Prefers pnpm for installs."), title: "Package manager" }],
      project: [],
      injection: { global: true, project: false },
    });
    expect(block).toContain("- Package manager — Prefers pnpm for installs.");
  });
});
