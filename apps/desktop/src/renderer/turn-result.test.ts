import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-workbench/plugin-api";
import { artifactKind, turnOutcomes } from "./turn-result";

const prompt = (
  id: string,
  files?: { relativePath: string; additions: number; deletions: number }[],
  filesUndone = false,
): ChatItem =>
  ({
    kind: "user",
    id,
    text: `prompt ${id}`,
    timestamp: 1,
    pending: false,
    files: files?.map((file) => ({ ...file, status: "modified" })),
    filesUndone,
  }) as ChatItem;

const reply = (id: string, text = "done"): ChatItem =>
  ({ kind: "assistant", id, text, thinking: "", streaming: false, timestamp: 2 }) as ChatItem;

const shot = (id: string, path: string, status: "ok" | "error" = "ok"): ChatItem =>
  ({
    kind: "tool",
    id,
    callId: id,
    name: "browser_screenshot",
    args: {},
    status,
    output: "",
    details: { workbenchShot: { path } },
    timestamp: 3,
  }) as ChatItem;

describe("turn artifact kinds", () => {
  it("separates pages and images from plain code", () => {
    expect(artifactKind("landing/index.html")).toBe("web");
    expect(artifactKind("docs/evidence/shot.PNG")).toBe("image");
    expect(artifactKind("README.md")).toBe("document");
    expect(artifactKind("data/report.csv")).toBe("data");
    expect(artifactKind("src/app.tsx")).toBe("code");
  });
});

describe("turn outcomes", () => {
  it("splits files into artifact rows and plain diff rows", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1", [
          { relativePath: "src/app.ts", additions: 3, deletions: 1 },
          { relativePath: "landing/index.html", additions: 2, deletions: 2 },
          { relativePath: "docs/shot.png", additions: 0, deletions: 0 },
        ]),
        reply("a1"),
      ],
      "/repo",
    );
    expect(outcomes).toHaveLength(1);
    const outcome = outcomes[0];
    expect(outcome.assistantId).toBe("a1");
    expect(outcome.result.changed).toHaveLength(3);
    expect(outcome.result.rows.map((file) => file.relativePath)).toEqual(["src/app.ts"]);
    expect(outcome.result.artifacts).toMatchObject([
      { path: "/repo/landing/index.html", kind: "web", additions: 2, deletions: 2 },
      { path: "/repo/docs/shot.png", kind: "image" },
    ]);
  });

  it("does not treat browser captures as artifacts", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1", [{ relativePath: "landing/index.html", additions: 2, deletions: 0 }]),
        shot("t1", "/tmp/one.png"),
        shot("t2", "/tmp/one.png"),
        shot("t3", "/tmp/two.png", "error"),
        reply("a1"),
      ],
      "/repo",
    );
    expect(outcomes[0].result.artifacts.map((artifact) => artifact.path)).toEqual([
      "/repo/landing/index.html",
    ]);
  });

  it("drops a turn after its changes were restored", () => {
    const outcomes = turnOutcomes(
      [prompt("u1", [{ relativePath: "src/app.ts", additions: 1, deletions: 1 }], true), reply("a1")],
      "/repo",
    );
    expect(outcomes).toHaveLength(0);
  });

  it("drops a card for a turn that only captured screenshots", () => {
    const outcomes = turnOutcomes([prompt("u1"), shot("t1", "/tmp/one.png"), reply("a1")], "/repo");
    expect(outcomes).toHaveLength(0);
  });

  it("attaches each card to the last reply of its turn", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1", [{ relativePath: "a.ts", additions: 1, deletions: 0 }]),
        reply("a1"),
        reply("a2"),
        prompt("u2", [{ relativePath: "b.ts", additions: 1, deletions: 0 }]),
        reply("a3"),
      ],
      "/repo",
    );
    expect(outcomes.map((outcome) => outcome.assistantId)).toEqual(["a2", "a3"]);
  });

  it("leaves markdown images to the message body", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1", [{ relativePath: "card.html", additions: 20, deletions: 0 }]),
        reply(
          "a1",
          "**产出**\n- `card.html`\n- `card.png`（@2x，2360×5592）\n\n![卡片](./card.png)",
        ),
      ],
      "/repo",
    );
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].result.artifacts).toMatchObject([{ path: "/repo/card.html", kind: "web" }]);
  });

  it("keeps a cited image in the card when the reply does not embed it", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1", [{ relativePath: "card.html", additions: 20, deletions: 0 }]),
        reply("a1", "**产出**\n- `card.html`\n- `card.png`"),
      ],
      "/repo",
    );
    expect(outcomes[0].result.artifacts).toMatchObject([
      { path: "/repo/card.html", kind: "web" },
      { path: "/repo/card.png", kind: "image" },
    ]);
  });

  it("keeps temp files, URLs and files outside the workspace out of the card", () => {
    const outcomes = turnOutcomes(
      [
        prompt("u1"),
        reply(
          "a1",
          "![remote](https://example.com/cover.png) ![temp](/tmp/raw.png) " +
            "`../other/plot.png` `.workbench/browser-shots/frame.png` " +
            "`./out/chart.png`",
        ),
      ],
      "/repo",
    );
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].result.artifacts.map((artifact) => artifact.path)).toEqual([
      "/repo/out/chart.png",
    ]);
  });

  it("does not repeat a cited file that the turn already changed", () => {
    const outcomes = turnOutcomes(
      [prompt("u1", [{ relativePath: "report.html", additions: 1, deletions: 1 }]), reply("a1", "见 ./report.html")],
      "/repo",
    );
    expect(outcomes[0].result.artifacts).toHaveLength(1);
  });

  it("drops a cited path when the file does not exist yet", () => {
    // "shall I generate index.html?" is a question, not a deliverable. Only a
    // path the caller can confirm on disk becomes a row.
    const outcomes = turnOutcomes(
      [
        prompt("u1", [{ relativePath: "landing/hero.html", additions: 4, deletions: 0 }]),
        reply("a1", "要我帮你生成 `index.html` 吗？页面在 `hero.html`。"),
      ],
      "/repo",
      (path) => path === "/repo/landing/hero.html",
    );
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].result.artifacts.map((artifact) => artifact.path)).toEqual([
      "/repo/landing/hero.html",
    ]);
  });

  it("keeps a cited file once it exists", () => {
    const outcomes = turnOutcomes(
      [prompt("u1"), reply("a1", "已生成 `index.html`。")],
      "/repo",
      (path) => path === "/repo/index.html",
    );
    expect(outcomes[0].result.artifacts).toMatchObject([
      { path: "/repo/index.html", kind: "web" },
    ]);
  });

  it("does not row a file the turn wrote but the caller reports missing", () => {
    // A write that was reverted mid-turn leaves nothing behind; the reply
    // naming it must not resurrect a dead row.
    const outcomes = turnOutcomes(
      [prompt("u1"), reply("a1", "写了 `chart.png`。")],
      "/repo",
      () => false,
    );
    expect(outcomes).toHaveLength(0);
  });
});
