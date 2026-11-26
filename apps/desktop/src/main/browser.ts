import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { nativeImage } from "electron";
import type { WebContents } from "electron";
import type { BrowserStatus, BrowserTabStatus } from "@wanderpilot/plugin-api";

interface AxNode {
  nodeId: number;
  ignored?: boolean;
  role?: { value?: string };
  name?: { value?: string };
  childIds?: number[];
}

interface TabState {
  id: string;
  guest: WebContents;
}

export interface PageContentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  innerWidth: number;
  innerHeight: number;
  scrollX: number;
  scrollY: number;
}

export interface ClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ScreenshotMode = "content" | "viewport";

/**
 * Finds the page's primary content rectangle in document CSS pixels. It walks
 * single-child shells, then prefers semantic `main` / `article` regions, and
 * finally the visible top-level blocks. The rectangle is clamped to the current
 * viewport so a long article yields its visible slice, not an endless image.
 */
const CONTENT_BOUNDS_SCRIPT = String.raw`(() => {
  const pad = 24;
  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    return {
      left: r.left + scrollX,
      top: r.top + scrollY,
      right: r.right + scrollX,
      bottom: r.bottom + scrollY,
    };
  };
  const hidden = (el) => {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return true;
    if (style.position === "fixed" || style.position === "sticky") return true;
    return false;
  };
  const kidsOf = (el) => Array.from(el.children).filter((child) => {
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META)$/.test(child.tagName)) return false;
    if (hidden(child)) return false;
    return Boolean(rectOf(child));
  });
  const union = (rects) => rects.reduce((acc, rect) => acc ? {
    left: Math.min(acc.left, rect.left),
    top: Math.min(acc.top, rect.top),
    right: Math.max(acc.right, rect.right),
    bottom: Math.max(acc.bottom, rect.bottom),
  } : { ...rect }, null);

  const body = document.body;
  if (!body) return null;
  let node = body;
  let kids = kidsOf(node);
  let shell = union(kids.map(rectOf).filter(Boolean));
  for (let depth = 0; depth < 6 && kids.length === 1; depth += 1) {
    const child = kids[0];
    const childRect = rectOf(child);
    if (!childRect || !shell) break;
    const shellWidth = shell.right - shell.left;
    const childWidth = childRect.right - childRect.left;
    if (shellWidth > 0 && childWidth < shellWidth * 0.85) break;
    node = child;
    kids = kidsOf(node);
    shell = union(kids.map(rectOf).filter(Boolean));
  }

  const semantic = [];
  for (const el of document.querySelectorAll("main, [role='main'], article")) {
    if (hidden(el)) continue;
    const rect = rectOf(el);
    if (rect) semantic.push(rect);
  }
  let content = semantic.length ? union(semantic) : shell;
  if (!content) {
    content = { left: 0, top: 0, right: innerWidth, bottom: document.documentElement.scrollHeight };
  }
  if (content.right - content.left < 40 || content.bottom - content.top < 40) {
    content = shell || content;
  }

  const documentWidth = Math.max(document.documentElement.scrollWidth, body.scrollWidth, innerWidth);
  const documentHeight = Math.max(document.documentElement.scrollHeight, body.scrollHeight, innerHeight);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const left = clamp(Math.max(content.left - pad, scrollX), 0, documentWidth);
  const right = clamp(Math.min(content.right + pad, scrollX + innerWidth), left + 1, documentWidth);
  const top = clamp(Math.max(content.top - pad, scrollY), 0, documentHeight);
  const bottom = clamp(Math.min(content.bottom + pad, scrollY + innerHeight), top + 1, documentHeight);
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    innerWidth,
    innerHeight,
    scrollX,
    scrollY,
  };
})()`;

/**
 * Converts the document-space content box into the visual CSS rectangle that
 * `Page.captureScreenshot` expects. Clip coordinates are relative to the
 * visible viewport and already scaled by the page's zoom factor.
 */
export function contentClipRect(
  bounds: PageContentBounds,
  zoomFactor: number,
): ClipRect | null {
  const zoom = zoomFactor > 0 ? zoomFactor : 1;
  const width = bounds.width * zoom;
  const height = bounds.height * zoom;
  if (width < 24 || height < 24) return null;
  return {
    x: Math.max(0, (bounds.x - bounds.scrollX) * zoom),
    y: Math.max(0, (bounds.y - bounds.scrollY) * zoom),
    width,
    height,
  };
}

/**
 * Drives the webview guest through the Chrome DevTools Protocol. The debugger
 * is attached lazily on the first CDP call and only ever targets a guest
 * webContents registered by the browser panel, never the app window.
 *
 * The panel can keep several pages open at once. Each `<webview>` registers
 * itself here, then binds its `webContents.id` to a stable tab id chosen by the
 * renderer. Agent tools and the panel address a page by that tab id and fall
 * back to the active tab, so a single-page caller keeps working unchanged.
 */
export class BrowserService {
  private readonly guests = new Map<number, WebContents>();
  private readonly tabs = new Map<string, TabState>();
  private readonly order: string[] = [];
  private activeTabId?: string;
  private cwd: string;
  private shotsDir: string;

  constructor(cwd: string, _appDataDir: string) {
    this.cwd = cwd;
    this.shotsDir = join(cwd, ".workbench", "browser-shots");
  }

  /** Screenshots follow the project on screen, not the launch directory. */
  setWorkspace(cwd: string): void {
    this.cwd = cwd;
    this.shotsDir = join(cwd, ".workbench", "browser-shots");
  }

  registerGuest(contents: WebContents): void {
    this.guests.set(contents.id, contents);
    contents.once("destroyed", () => {
      this.guests.delete(contents.id);
      const tab = this.order.find((id) => this.tabs.get(id)?.guest === contents);
      if (tab) this.dropTab(tab, { detach: false });
    });
  }

  bindTab(tabId: string, guestId: number): BrowserTabStatus {
    const guest = this.guests.get(guestId);
    if (!guest || guest.isDestroyed()) throw new Error(`Unknown browser guest: ${guestId}`);
    const existing = this.tabs.get(tabId);
    if (existing && existing.guest !== guest) this.detach(existing.guest);
    this.tabs.set(tabId, { id: tabId, guest });
    if (!this.order.includes(tabId)) this.order.push(tabId);
    if (!this.activeTabId) this.activeTabId = tabId;
    return this.tabStatus(tabId);
  }

  unbindTab(tabId: string): BrowserTabStatus[] {
    this.dropTab(tabId, { detach: false });
    return this.tabsList();
  }

  selectTab(tabId: string): BrowserTabStatus[] {
    if (this.tabs.has(tabId)) this.activeTabId = tabId;
    return this.tabsList();
  }

  tabsList(): BrowserTabStatus[] {
    return this.order
      .map((id) => this.tabs.get(id))
      .filter((tab): tab is TabState => Boolean(tab))
      .map((tab) => this.tabStatus(tab.id));
  }

  status(tabId?: string): BrowserStatus {
    const guest = this.liveGuest(tabId);
    // getURL/canGoBack throw until the webview has emitted dom-ready, and the
    // panel polls status right after creating the element.
    const read = <T>(get: () => T, fallback: T): T => {
      try {
        return get();
      } catch {
        return fallback;
      }
    };
    return {
      attached: Boolean(guest),
      url: guest ? read(() => guest.getURL(), "") : "",
      title: guest ? read(() => guest.getTitle(), "") : "",
      cdp: Boolean(guest?.debugger.isAttached()),
      canGoBack: guest ? read(() => guest.navigationHistory.canGoBack(), false) : false,
      canGoForward: guest ? read(() => guest.navigationHistory.canGoForward(), false) : false,
    };
  }

  async navigate(url: string, tabId?: string): Promise<BrowserStatus> {
    const target = normalizeUrl(url);
    const guest = this.requireGuest(tabId);
    await guest.loadURL(target);
    return this.status(tabId);
  }

  async cdp(method: string, params?: Record<string, unknown>, tabId?: string): Promise<unknown> {
    const guest = this.requireGuest(tabId);
    const debuggerSession = this.attach(guest);
    return debuggerSession.sendCommand(method, params);
  }

  async evaluate(expression: string, tabId?: string): Promise<unknown> {
    const result = (await this.cdp(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      },
      tabId,
    )) as {
      result?: { value?: unknown; description?: string };
      exceptionDetails?: {
        text?: string;
        exception?: { description?: string; value?: unknown };
      };
    };
    if (result.exceptionDetails) {
      // `text` is the category ("Uncaught"); the useful part — message and stack —
      // is on `exception.description`. Reporting only `text` turned every guest
      // script failure into an opaque "Uncaught".
      const details = result.exceptionDetails;
      const described =
        details.exception?.description ??
        (typeof details.exception?.value === "string" ? details.exception.value : undefined);
      throw new Error(described ?? details.text ?? "Evaluation failed");
    }
    return result.result?.value ?? result.result?.description ?? null;
  }

  async click(selector: string, tabId?: string): Promise<{ x: number; y: number }> {
    const box = (await this.evaluate(
      `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`,
      tabId,
    )) as { x: number; y: number } | null;
    if (!box) throw new Error(`No element matches ${selector}`);
    await this.cdp(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 },
      tabId,
    );
    await this.cdp(
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 },
      tabId,
    );
    return box;
  }

  async type(text: string, selector?: string, tabId?: string): Promise<void> {
    if (selector) {
      const focused = await this.evaluate(
        `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.focus();
        if (typeof el.select === "function") el.select();
        return true;
      })()`,
        tabId,
      );
      if (!focused) throw new Error(`No element matches ${selector}`);
    }
    await this.cdp("Input.insertText", { text }, tabId);
  }

  async snapshot(limit = 240, tabId?: string): Promise<string> {
    const tree = (await this.cdp("Accessibility.getFullAXTree", {}, tabId)) as {
      nodes?: AxNode[];
    };
    return formatAxTree(tree.nodes ?? [], limit);
  }

  async screenshot(
    tabId?: string,
    options?: { mode?: ScreenshotMode },
  ): Promise<{ path: string; bytes: number; dataUrl: string }> {
    const guest = this.requireGuest(tabId);
    let clip: ClipRect | null = null;
    if ((options?.mode ?? "content") === "content") {
      let bounds: PageContentBounds | null = null;
      try {
        bounds = (await this.evaluate(CONTENT_BOUNDS_SCRIPT, tabId)) as PageContentBounds | null;
      } catch {
        // A page may block evaluation; fall back to the full viewport.
      }
      if (bounds) {
        let zoom = 1;
        try {
          zoom = guest.getZoomFactor();
        } catch {
          // The guest throws until it attaches; 100% is the safe assumption.
        }
        clip = contentClipRect(bounds, zoom);
      }
    }
    const shot = (await this.cdp(
      "Page.captureScreenshot",
      clip ? { format: "png", clip: { ...clip, scale: 1 } } : { format: "png" },
      tabId,
    )) as { data?: string };
    if (!shot.data) throw new Error("CDP returned no screenshot data");
    const buffer = Buffer.from(shot.data, "base64");
    await mkdir(this.shotsDir, { recursive: true });
    const name = `browser-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    const path = join(this.shotsDir, name);
    await writeFile(path, buffer);
    // The data URL travels with the file path so the caller can put the shot on
    // the clipboard without reading the file back. Both are returned because a
    // caller may want either — the browser panel copies, the agent path links.
    return {
      path,
      bytes: buffer.byteLength,
      dataUrl: `data:image/png;base64,${shot.data}`,
    };
  }

  /**
   * The visible page as PNG bytes, optionally cropped.
   *
   * `rect` is in CSS pixels relative to the guest's viewport, which is what a
   * selection overlay measures. The zoom factor is applied here because CDP
   * works in device pixels — getting that wrong crops a region scaled by the
   * page zoom, which looks like the selection drifting away from the pointer.
   */
  async captureImage(
    tabId?: string,
    rect?: { x: number; y: number; width: number; height: number },
  ): Promise<{ dataUrl: string; width: number; height: number }> {
    const guest = this.requireGuest(tabId);
    let clip: ClipRect | null = null;
    if (rect && rect.width >= 1 && rect.height >= 1) {
      let zoom = 1;
      try {
        zoom = guest.getZoomFactor();
      } catch {
        // Unattached guest: 100% is the safe assumption.
      }
      clip = {
        x: Math.max(0, Math.round(rect.x * zoom)),
        y: Math.max(0, Math.round(rect.y * zoom)),
        width: Math.max(1, Math.round(rect.width * zoom)),
        height: Math.max(1, Math.round(rect.height * zoom)),
      };
    }
    const shot = (await this.cdp(
      "Page.captureScreenshot",
      clip ? { format: "png", clip: { ...clip, scale: 1 } } : { format: "png" },
      tabId,
    )) as { data?: string };
    if (!shot.data) throw new Error("CDP returned no screenshot data");
    const buffer = Buffer.from(shot.data, "base64");
    const size = nativeImage.createFromBuffer(buffer).getSize();
    return {
      dataUrl: `data:image/png;base64,${shot.data}`,
      width: clip?.width ?? size.width,
      height: clip?.height ?? size.height,
    };
  }

  openDevTools(tabId?: string): BrowserStatus {
    const guest = this.requireGuest(tabId);
    guest.openDevTools({ mode: "detach" });
    return this.status(tabId);
  }

  closeDevTools(tabId?: string): BrowserStatus {
    const guest = this.liveGuest(tabId);
    try {
      guest?.closeDevTools();
    } catch {
      // guest is going away
    }
    return this.status(tabId);
  }

  /** Relative path helper used by tools that report where a shot landed. */
  displayPath(path: string): string {
    return path.startsWith(this.cwd) ? path.slice(this.cwd.length + 1) : path;
  }

  dispose(): void {
    for (const tab of this.tabs.values()) this.detach(tab.guest);
    this.tabs.clear();
    this.order.length = 0;
    this.guests.clear();
    this.activeTabId = undefined;
  }

  private tabStatus(tabId: string): BrowserTabStatus {
    return {
      id: tabId,
      active: tabId === this.activeTabId,
      ...this.status(tabId),
    };
  }

  private dropTab(tabId: string, { detach = true }: { detach?: boolean } = {}): void {
    const tab = this.tabs.get(tabId);
    if (tab && detach) this.detach(tab.guest);
    this.tabs.delete(tabId);
    const index = this.order.indexOf(tabId);
    if (index >= 0) this.order.splice(index, 1);
    if (this.activeTabId === tabId) {
      this.activeTabId = this.order[0];
    }
  }

  private resolveTab(tabId?: string): TabState | undefined {
    if (tabId) return this.tabs.get(tabId);
    const active = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    return active ?? (this.order[0] ? this.tabs.get(this.order[0]) : undefined);
  }

  private liveGuest(tabId?: string): WebContents | undefined {
    const guest = this.resolveTab(tabId)?.guest;
    return guest && !guest.isDestroyed() ? guest : undefined;
  }

  private requireGuest(tabId?: string): WebContents {
    const guest = this.liveGuest(tabId);
    if (!guest) throw new Error("Open a page in the Browser panel first");
    return guest;
  }

  private attach(guest: WebContents) {
    if (!guest.debugger.isAttached()) guest.debugger.attach("1.3");
    return guest.debugger;
  }

  private detach(guest: WebContents): void {
    if (!guest.isDestroyed() && guest.debugger.isAttached()) {
      try {
        guest.debugger.detach();
      } catch {
        // guest is going away
      }
    }
  }
}

export function normalizeUrl(input: string): string {
  const value = input.trim();
  if (!value) throw new Error("URL is empty");
  if (/^https?:\/\//i.test(value)) return value;
  if (/^localhost(:\d+)?([/?#]|$)/i.test(value) || /^127\.0\.0\.1(:\d+)?([/?#]|$)/.test(value)) {
    return `http://${value}`;
  }
  if (/^[\w-]+(\.[\w-]+)+([/:?#]|$)/.test(value)) return `https://${value}`;
  throw new Error(`Not an http(s) URL: ${value}`);
}

/**
 * A webview may attach to remote pages or to a local HTML preview. Anything
 * else (arbitrary local files, data URLs) is rejected before the guest exists.
 */
export function isPreviewableGuestSrc(src: string): boolean {
  if (/^https?:\/\//i.test(src)) return true;
  return /^file:\/\/.*\.(?:html?|xhtml)(?:[?#].*)?$/i.test(src);
}

/**
 * Renders an accessibility tree as indented `role: name` lines. Presentational
 * nodes and empty non-interactive roles are skipped so the snapshot stays
 * useful as agent context.
 */
export function formatAxTree(nodes: AxNode[], limit = 240): string {
  if (nodes.length === 0) return "";
  const byId = new Map<number, AxNode>();
  for (const node of nodes) byId.set(node.nodeId, node);
  const root = nodes.find((node) => !nodes.some((other) => other.childIds?.includes(node.nodeId)));
  const lines: string[] = [];
  const visit = (node: AxNode | undefined, depth: number) => {
    if (!node || lines.length >= limit) return;
    const role = node.role?.value ?? "generic";
    const name = node.name?.value?.trim() ?? "";
    const skip =
      node.ignored ||
      role === "generic" ||
      role === "none" ||
      role === "InlineTextBox" ||
      (!name && !["button", "link", "textbox", "checkbox", "heading", "image"].includes(role));
    if (!skip) lines.push(`${"  ".repeat(depth)}${role}${name ? `: ${name}` : ""}`);
    for (const childId of node.childIds ?? []) {
      visit(byId.get(childId), skip ? depth : depth + 1);
    }
  };
  visit(root, 0);
  return lines.join("\n");
}
