import { describe, expect, it } from "vitest";
import {
  artifactBucket,
  artifactEntry,
  artifactFolder,
  artifactKind,
  mergeArtifactSource,
} from "./artifacts";

describe("artifact metadata", () => {
  it("classifies files by extension", () => {
    expect(artifactKind("/w/shot.png")).toBe("image");
    expect(artifactKind("/w/report.md")).toBe("document");
    expect(artifactKind("/w/page.html")).toBe("web");
    expect(artifactKind("/w/data.json")).toBe("data");
    expect(artifactKind("/w/app.tsx")).toBe("code");
    expect(artifactKind("/w/archive.zip")).toBe("other");
  });

  it("puts downloaded media in the gallery, not under other", () => {
    // A downloaded clip is a deliverable the user wants to find and play.
    expect(artifactKind("/w/clip.mp4")).toBe("video");
    expect(artifactKind("/w/clip.MOV")).toBe("video");
    expect(artifactKind("/w/recording.webm")).toBe("video");
    expect(artifactKind("/w/take.mp3")).toBe("audio");
    expect(artifactKind("/w/voice.wav")).toBe("audio");
  });

  it("keeps workspace folders short and outside paths absolute", () => {
    expect(artifactFolder("/w", "/w/docs/shot.png")).toBe("docs");
    expect(artifactFolder("/w", "/w/shot.png")).toBe("Workspace");
    expect(artifactFolder("/w", "/tmp/shot.png")).toBe("/tmp");
  });

  it("prefers produced outputs over reads and opens", () => {
    expect(mergeArtifactSource("opened", "read")).toBe("read");
    expect(mergeArtifactSource("read", "output")).toBe("output");
    expect(mergeArtifactSource("output", "read")).toBe("output");
  });

  it("builds a gallery entry", () => {
    expect(
      artifactEntry({
        cwd: "/w",
        path: "/w/docs/shot.PNG",
        source: "output",
        size: 2048,
        modified: "2026-11-16T00:00:00.000Z",
        exists: true,
      }),
    ).toEqual({
      path: "/w/docs/shot.PNG",
      name: "shot.PNG",
      relativePath: "docs/shot.PNG",
      folder: "docs",
      kind: "image",
      extension: "png",
      size: 2048,
      modified: "2026-11-16T00:00:00.000Z",
      source: "output",
      exists: true,
    });
  });

  it("separates produced files from edits to existing files", () => {
    expect(artifactBucket({ source: "output", change: { status: "created" } })).toBe("produced");
    expect(artifactBucket({ source: "output", change: { status: "modified" } })).toBe("changed");
    // Writes that the change tracker skipped still count as produced.
    expect(artifactBucket({ source: "output" })).toBe("produced");
    expect(artifactBucket({ source: "read" })).toBe("read");
    expect(artifactBucket({ source: "opened" })).toBe("opened");
  });
});
