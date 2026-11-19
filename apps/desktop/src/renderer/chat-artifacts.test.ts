import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-workbench/plugin-api";
import { duplicatedScreenshotPaths, hidesBrowserScreenshot } from "./chat-artifacts";

function tool(
  callId: string,
  name: string,
  extra: Partial<Extract<ChatItem, { kind: "tool" }>> = {},
): ChatItem {
  return {
    kind: "tool",
    id: `tool-${callId}`,
    callId,
    name,
    args: {},
    status: "ok",
    output: "",
    timestamp: 1,
    ...extra,
  };
}

const shot = "/workspace/.workbench/browser-shots/browser-1.png";

describe("duplicatedScreenshotPaths", () => {
  it("marks a screenshot that is also read later", () => {
    const items = [
      tool("shot", "browser_screenshot", {
        details: { workbenchShot: { path: shot, bytes: 10 } },
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
      tool("read", "read", {
        artifactPath: shot,
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
    ];
    expect([...duplicatedScreenshotPaths(items)]).toEqual(["browser-1.png"]);
  });

  it("matches a read that only repeats the file name", () => {
    const items = [
      tool("shot", "browser_screenshot", {
        details: { workbenchShot: { path: shot, bytes: 10 } },
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
      tool("read", "read", {
        artifactPath: "browser-1.png",
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
    ];
    expect([...duplicatedScreenshotPaths(items)]).toEqual(["browser-1.png"]);
  });

  it("hides the capture row once its pixels are read back", () => {
    const capture = tool("shot", "browser_screenshot", {
      details: { workbenchShot: { path: shot, bytes: 10 } },
      images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
    });
    expect(hidesBrowserScreenshot(capture, new Set(["browser-1.png"]))).toBe(true);
    expect(hidesBrowserScreenshot(capture, new Set())).toBe(false);
  });

  it("keeps unrelated image reads out of the duplicate set", () => {
    const items = [
      tool("shot", "browser_screenshot", {
        details: { workbenchShot: { path: shot } },
      }),
      tool("read", "read", {
        artifactPath: "/workspace/screenshots/other.png",
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
    ];
    expect(duplicatedScreenshotPaths(items).size).toBe(0);
  });

  it("does nothing when no browser screenshot is present", () => {
    const items = [
      tool("read", "read", {
        artifactPath: shot,
        images: [{ data: "aGVsbG8=", mimeType: "image/png" }],
      }),
    ];
    expect(duplicatedScreenshotPaths(items).size).toBe(0);
  });
});
