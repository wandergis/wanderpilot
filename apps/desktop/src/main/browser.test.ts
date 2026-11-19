import { describe, expect, it } from "vitest";
import {
  BrowserService,
  contentClipRect,
  formatAxTree,
  isPreviewableGuestSrc,
  normalizeUrl,
} from "./browser";

interface FakeOptions {
  id: number;
  url?: string;
  title?: string;
  notReady?: boolean;
}

function fakeGuest({ id, url = "", title = "", notReady = false }: FakeOptions) {
  const notReadyFn = () => {
    throw new Error("The WebView must be attached to the DOM");
  };
  return {
    id,
    once: () => {},
    isDestroyed: () => false,
    isDestroyedValue: false,
    getURL: notReady ? notReadyFn : () => url,
    getTitle: notReady ? notReadyFn : () => title,
    loadURL: async () => {},
    debugger: { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => ({}) },
    navigationHistory: {
      canGoBack: notReady ? notReadyFn : () => false,
      canGoForward: notReady ? notReadyFn : () => false,
    },
    openDevTools: () => {},
    closeDevTools: () => {},
  };
}

describe("BrowserService.status", () => {
  it("reports an empty status without a guest", () => {
    const service = new BrowserService("/tmp", "/tmp");
    expect(service.status()).toEqual({
      attached: false,
      url: "",
      title: "",
      cdp: false,
      canGoBack: false,
      canGoForward: false,
    });
  });

  it("tolerates a guest that has not emitted dom-ready", () => {
    const service = new BrowserService("/tmp", "/tmp");
    service.registerGuest(fakeGuest({ id: 7, notReady: true }) as never);
    service.bindTab("tab-a", 7);
    expect(service.status()).toEqual({
      attached: true,
      url: "",
      title: "",
      cdp: false,
      canGoBack: false,
      canGoForward: false,
    });
  });
});

describe("BrowserService tabs", () => {
  it("binds guests to tab ids and reports each page", () => {
    const service = new BrowserService("/tmp", "/tmp");
    service.registerGuest(fakeGuest({ id: 1, url: "https://a.test", title: "A" }) as never);
    service.registerGuest(fakeGuest({ id: 2, url: "https://b.test", title: "B" }) as never);
    const first = service.bindTab("tab-a", 1);
    service.bindTab("tab-b", 2);
    expect(first).toMatchObject({ id: "tab-a", active: true, attached: true, url: "https://a.test" });
    expect(service.tabsList().map((tab) => [tab.id, tab.active])).toEqual([
      ["tab-a", true],
      ["tab-b", false],
    ]);
  });

  it("targets an explicit tab instead of the active one", () => {
    const service = new BrowserService("/tmp", "/tmp");
    service.registerGuest(fakeGuest({ id: 1, url: "https://a.test" }) as never);
    service.registerGuest(fakeGuest({ id: 2, url: "https://b.test" }) as never);
    service.bindTab("tab-a", 1);
    service.bindTab("tab-b", 2);
    expect(service.status("tab-b").url).toBe("https://b.test");
    expect(service.status().url).toBe("https://a.test");
    service.selectTab("tab-b");
    expect(service.status().url).toBe("https://b.test");
  });

  it("drops a single tab on unbind and keeps the rest", () => {
    const service = new BrowserService("/tmp", "/tmp");
    service.registerGuest(fakeGuest({ id: 1, url: "https://a.test" }) as never);
    service.registerGuest(fakeGuest({ id: 2, url: "https://b.test" }) as never);
    service.bindTab("tab-a", 1);
    service.bindTab("tab-b", 2);
    const remaining = service.unbindTab("tab-a");
    expect(remaining.map((tab) => tab.id)).toEqual(["tab-b"]);
    expect(service.status().url).toBe("https://b.test");
  });

  it("rejects binding a guest that never registered", () => {
    const service = new BrowserService("/tmp", "/tmp");
    expect(() => service.bindTab("tab-a", 99)).toThrow(/Unknown browser guest/);
  });

  it("only drives the addressed guest through CDP", async () => {
    const service = new BrowserService("/tmp", "/tmp");
    const calls: string[] = [];
    const guest = (id: number) =>
      ({
        ...fakeGuest({ id }),
        debugger: {
          isAttached: () => false,
          attach: () => {},
          detach: () => {},
          sendCommand: async (method: string) => {
            calls.push(`${id}:${method}`);
            return { result: { value: id } };
          },
        },
      }) as never;
    service.registerGuest(guest(1));
    service.registerGuest(guest(2));
    service.bindTab("tab-a", 1);
    service.bindTab("tab-b", 2);
    await service.evaluate("1 + 1");
    await service.evaluate("1 + 1", "tab-b");
    expect(calls).toEqual(["1:Runtime.evaluate", "2:Runtime.evaluate"]);
  });
});

describe("normalizeUrl", () => {
  it("keeps absolute http(s) URLs", () => {
    expect(normalizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
  });

  it("adds https to bare hosts", () => {
    expect(normalizeUrl("example.com")).toBe("https://example.com");
    expect(normalizeUrl("localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeUrl("127.0.0.1:5173/app")).toBe("http://127.0.0.1:5173/app");
  });

  it("rejects anything that is not a URL", () => {
    expect(() => normalizeUrl("not a url")).toThrow();
    expect(() => normalizeUrl("file:///etc/passwd")).toThrow();
  });
});

describe("contentClipRect", () => {
  const cardBounds = {
    x: 50,
    y: 1208.6875,
    width: 1128,
    height: 586.59375,
    innerWidth: 1228,
    innerHeight: 3004,
    scrollX: 0,
    scrollY: 0,
  };

  it("converts document pixels to zoomed viewport pixels", () => {
    expect(contentClipRect(cardBounds, 0.25)).toEqual({
      x: 12.5,
      y: 302.171875,
      width: 282,
      height: 146.6484375,
    });
  });

  it("subtracts the scroll offset before scaling", () => {
    expect(contentClipRect({ ...cardBounds, scrollY: 1000 }, 0.25)).toEqual({
      x: 12.5,
      y: 52.171875,
      width: 282,
      height: 146.6484375,
    });
  });

  it("keeps the clip inside the viewport origin", () => {
    const rect = contentClipRect({ ...cardBounds, x: -100, y: -200 }, 0.25);
    expect(rect?.x).toBe(0);
    expect(rect?.y).toBe(0);
  });

  it("ignores unusable regions", () => {
    expect(contentClipRect({ ...cardBounds, width: 20 }, 0.25)).toBeNull();
  });
});

describe("guest src policy", () => {
  it("allows remote pages and local HTML previews", () => {
    expect(isPreviewableGuestSrc("https://example.com")).toBe(true);
    expect(isPreviewableGuestSrc("http://localhost:3000/app")).toBe(true);
    expect(isPreviewableGuestSrc("file:///Users/me/site/page.html")).toBe(true);
    expect(isPreviewableGuestSrc("file:///Users/me/site/page%20two.htm?tab=1")).toBe(true);
  });

  it("rejects local files that are not HTML previews", () => {
    expect(isPreviewableGuestSrc("file:///etc/passwd")).toBe(false);
    expect(isPreviewableGuestSrc("file:///Users/me/notes.md")).toBe(false);
    expect(isPreviewableGuestSrc("data:text/html,<h1>hi</h1>")).toBe(false);
    expect(isPreviewableGuestSrc("about:blank")).toBe(false);
  });
});

describe("formatAxTree", () => {
  it("renders roles and names with indentation and drops generic nodes", () => {
    const tree = formatAxTree([
      { nodeId: 1, role: { value: "RootWebArea" }, name: { value: "Demo" }, childIds: [2, 3, 5] },
      { nodeId: 2, role: { value: "generic" }, childIds: [4] },
      { nodeId: 3, ignored: true, role: { value: "button" }, name: { value: "Hidden" } },
      { nodeId: 4, role: { value: "heading" }, name: { value: "Example Domain" } },
      { nodeId: 5, role: { value: "link" }, name: { value: "More" } },
    ]);
    expect(tree).toBe(["RootWebArea: Demo", "  heading: Example Domain", "  link: More"].join("\n"));
  });

  it("respects the line limit", () => {
    const nodes = Array.from({ length: 10 }, (_, index) => ({
      nodeId: index + 1,
      role: { value: "button" },
      name: { value: `B${index}` },
      childIds: index < 9 ? [index + 2] : [],
    }));
    expect(formatAxTree(nodes, 3).split("\n")).toHaveLength(3);
  });
});
