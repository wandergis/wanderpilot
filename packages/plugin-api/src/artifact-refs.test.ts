import { describe, expect, it } from "vitest";
import { referencedArtifacts } from "./artifact-refs";

describe("referenced artifacts", () => {
  it("reads markdown, inline code and bare references once each", () => {
    const refs = referencedArtifacts(
      "`./shot.png` 和 ![alt](shot.png)，另外 shot.png 也提到了",
      "/workspace/app",
    );
    expect(refs).toEqual([
      { path: "/workspace/app/shot.png", relativePath: "shot.png", inlineImage: true },
    ]);
  });

  it("normalizes parent segments but refuses to escape the workspace", () => {
    expect(referencedArtifacts("![a](assets/../out/a.png)", "/workspace/app")).toEqual([
      { path: "/workspace/app/out/a.png", relativePath: "out/a.png", inlineImage: true },
    ]);
    expect(referencedArtifacts("![a](../../etc/a.png)", "/workspace/app")).toEqual([]);
  });

  it("marks files that are only named in text or backticks", () => {
    expect(referencedArtifacts("见 `shot.png`，另见 shot.png", "/workspace/app")).toEqual([
      { path: "/workspace/app/shot.png", relativePath: "shot.png", inlineImage: false },
    ]);
  });

  it("stops at Chinese punctuation instead of swallowing it into the path", () => {
    expect(referencedArtifacts("产物 card.html、card.png。", "/workspace/app")).toEqual([
      { path: "/workspace/app/card.html", relativePath: "card.html", inlineImage: false },
      { path: "/workspace/app/card.png", relativePath: "card.png", inlineImage: false },
    ]);
  });

  it("skips URLs, temp frames and non-previewable files", () => {
    const refs = referencedArtifacts(
      "![remote](https://example.com/cover.png) ![temp](/tmp/raw.png) " +
        "![frame](.workbench/browser-shots/frame.png) ./src/app.ts",
      "/workspace/app",
    );
    expect(refs).toEqual([]);
  });
});
