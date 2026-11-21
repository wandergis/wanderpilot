import morphdomSource from "inline-text:morphdom/dist/morphdom-umd.min.js";
import {
  clampWidgetHeight,
  readWidgetState,
  WIDGET_STREAM_MIN_HEIGHT,
  widgetFrameHeight,
  widgetFileName,
  widgetSourceDocument,
} from "./widget-code.mjs";

const ICONS = {
  frame:
    '<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.2" y="3.6" width="13.6" height="12.8" rx="1.6"/><path d="M3.4 7.2h13.2M6.4 7.2v9"/></svg>',
  maximize:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 3H3v4M13 3h4v4M3 13v4h4M17 13v4h-4"/></svg>',
  restore:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7h4V3M17 7h-4V3M3 13h4v4M17 13h-4v4"/></svg>',
  screenshot:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="14" height="11" rx="2"/><circle cx="10" cy="10.5" r="2.7"/><path d="M7 5l1.2-2h3.6L13 5"/></svg>',
  export:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M10 3v8m0 0 3-3m-3 3L7 8M4 13.5V17h12v-3.5"/></svg>',
  check:
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>',
};

const STYLE = `
.widget-card { position: relative; width: min(100%, 760px); margin: 2px auto 4px; }
.widget-head { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 2px; }
.widget-icon { display: flex; color: var(--color-accent); }
.widget-title { font: 500 12.5px var(--font-ui); color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.widget-meta { font: 10.5px var(--font-mono); color: var(--color-text-dim); white-space: nowrap; }
.widget-dot { width: 5px; height: 5px; border-radius: 50%; background: var(--color-accent); animation: widget-pulse 1.1s ease-in-out infinite; }
.widget-actions { margin-left: auto; display: flex; gap: 2px; opacity: .5; transition: opacity .12s ease; }
.widget-card:hover .widget-actions, .widget-actions:focus-within { opacity: 1; }
.widget-action { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
  border: 0; border-radius: 5px; background: transparent; color: var(--color-text-dim); cursor: pointer; }
.widget-action:hover { background: var(--color-selection); color: var(--color-text); }
.widget-action:disabled { opacity: .35; cursor: default; }
.widget-body { position: relative; padding: 0; border: 1px solid var(--color-border); border-radius: 9px; background: var(--color-panel); overflow: hidden; }
.widget-body.pending { display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 0 12px;
  font: 11.5px var(--font-ui); color: var(--color-text-dim); }
.widget-frame { display: block; width: 100%; height: 0; border: 0; background: transparent;
  transition: height .18s cubic-bezier(.22,.61,.36,1); }
.widget-frame.hidden { display: none; }
.widget-skeleton { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; gap: 10px;
  padding: 18px 16px; background: var(--color-panel); pointer-events: none; }
.widget-skeleton[hidden] { display: none; }
.widget-skeleton span { height: 10px; border-radius: 6px; background: linear-gradient(90deg,
  var(--color-selection) 0%, var(--color-border) 50%, var(--color-selection) 100%);
  background-size: 200% 100%; animation: widget-shimmer 1.2s linear infinite; }
.widget-skeleton span:nth-child(2) { width: 78%; }
.widget-skeleton span:nth-child(3) { width: 56%; }
.widget-empty { display: flex; align-items: center; gap: 8px; height: 46px; padding: 0 12px;
  font: 11.5px var(--font-ui); color: var(--color-text-dim); }
.widget-backdrop { position: fixed; inset: var(--titlebar-h, 46px) 0 0; z-index: 1200; background: color-mix(in srgb, var(--color-canvas) 72%, transparent); backdrop-filter: blur(3px); }
.widget-backdrop[hidden] { display: none; }
.widget-card.maximized { position: fixed; inset: calc(var(--titlebar-h, 46px) + 12px) 18px 18px; z-index: 1201; display: flex; flex-direction: column;
  width: auto; max-width: none; margin: 0; padding: 0 14px 14px; border: 1px solid var(--color-border-strong); border-radius: 12px;
  background: var(--color-panel); box-shadow: 0 24px 70px rgb(0 0 0 / 24%); }
.widget-card.maximized .widget-head { height: 42px; flex: none; }
.widget-card.maximized .widget-title { font-size: 13.5px; }
.widget-card.maximized .widget-actions { opacity: 1; }
.widget-card.maximized .widget-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 0; overflow: hidden; }
.widget-card.maximized .widget-frame { flex: none; width: 100%; }
body.widget-overlay-open { overflow: hidden; }
@keyframes widget-pulse { 0%, 100% { opacity: .35; transform: scale(.85); } 50% { opacity: 1; transform: scale(1); } }
@keyframes widget-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
@media (prefers-reduced-motion: reduce) { .widget-dot { animation: none; } }
@media (prefers-reduced-motion: reduce) { .widget-skeleton span { animation: none; } .widget-frame { transition: none; } }
`;

const TOKENS = [
  "--color-canvas",
  "--color-sidebar",
  "--color-panel",
  "--color-panel-raised",
  "--color-border",
  "--color-border-strong",
  "--color-text",
  "--color-text-muted",
  "--color-text-dim",
  "--color-accent",
  "--color-accent-contrast",
  "--color-accent-soft",
  "--color-success",
  "--color-warning",
  "--color-danger",
  "--color-code-bg",
  "--color-selection",
  "--font-ui",
  "--font-mono",
  "--font-display",
];

const FRAME_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "script-src 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh",
  "img-src data: blob: https:",
  "font-src data: https:",
  "connect-src https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh",
].join("; ");

/**
 * The frame runs on an opaque origin (sandbox without allow-same-origin), so
 * the parent can only reach it through postMessage. morphdom runs inside the
 * frame to patch the previous render and keep scroll, focus and chart state.
 */
const FRAME_BOOTSTRAP = `
(function () {
  var root = null;
  var pending = null;
  var scheduled = 0;
  var reported = -1;
  var finished = false;
  var painted = false;
  var follow = true;
  var STICK_PX = 16;

  function post(message) { parent.postMessage(message, "*"); }
  function reportError(detail) {
    post({ type: "wander-widget-error", detail: String(detail || "Widget script failed") });
  }

  function ensureRoot() {
    if (root && root.isConnected) return root;
    root = document.getElementById("root");
    if (!root) {
      root = document.createElement("div");
      root.id = "root";
      document.body.appendChild(root);
    }
    return root;
  }

  function paintedStyle(style) {
    var background = style.backgroundColor || "";
    var hasBackground =
      background &&
      background !== "transparent" &&
      !/^rgba?\\(0,\\s*0,\\s*0,\\s*0\\)$/.test(background);
    var hasImage = style.backgroundImage && style.backgroundImage !== "none";
    var hasBorder =
      parseFloat(style.borderTopWidth) +
        parseFloat(style.borderRightWidth) +
        parseFloat(style.borderBottomWidth) +
        parseFloat(style.borderLeftWidth) >
      0;
    return Boolean(hasBackground || hasImage || hasBorder || (style.boxShadow && style.boxShadow !== "none"));
  }

  function includeRect(bounds, rect, offsetX, offsetY) {
    if (!rect || rect.width < 1 || rect.height < 1) return;
    bounds.left = Math.min(bounds.left, rect.left + offsetX);
    bounds.top = Math.min(bounds.top, rect.top + offsetY);
    bounds.right = Math.max(bounds.right, rect.right + offsetX);
    bounds.bottom = Math.max(bounds.bottom, rect.bottom + offsetY);
  }

  function inkBounds(element) {
    var bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    // Rects are viewport-relative; add the scroll offset so a scrolled widget
    // measures the same document height instead of collapsing to its slice.
    var offsetX = window.scrollX;
    var offsetY = window.scrollY;
    function visit(node) {
      if (node.nodeType === 3) {
        if (!node.textContent || !node.textContent.trim()) return;
        var range = document.createRange();
        range.selectNodeContents(node);
        var rects = range.getClientRects();
        for (var rectIndex = 0; rectIndex < rects.length; rectIndex += 1) {
          includeRect(bounds, rects[rectIndex], offsetX, offsetY);
        }
        return;
      }
      if (node.nodeType !== 1) return;
      var style = window.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return;
      }
      var tag = node.tagName.toLowerCase();
      var rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      if (
        paintedStyle(style) ||
        tag === "svg" ||
        tag === "img" ||
        tag === "canvas" ||
        tag === "video" ||
        tag === "input" ||
        tag === "select" ||
        tag === "textarea" ||
        tag === "button"
      ) {
        includeRect(bounds, rect, offsetX, offsetY);
      }
      if (tag === "svg") return;
      for (var childIndex = 0; childIndex < node.childNodes.length; childIndex += 1) {
        visit(node.childNodes[childIndex]);
      }
    }
    visit(element);
    return bounds;
  }

  function measure() {
    var viewport = document.documentElement.clientWidth;
    var height = document.documentElement.scrollHeight;
    if (root) {
      root.style.transform = "none";
      var ink = inkBounds(root);
      if (Number.isFinite(ink.left)) {
        var width = ink.right - ink.left;
        if (width > 0 && width < viewport - 32) {
          var shift = Math.round((viewport - width) / 2 - (ink.left - window.scrollX));
          root.style.transform = Math.abs(shift) > 1 ? "translateX(" + shift + "px)" : "";
        }
        height = Math.max(48, Math.ceil(ink.bottom) + 20);
        document.documentElement.style.overflowX = width > viewport - 1 ? "auto" : "hidden";
      } else {
        document.documentElement.style.overflowX = "hidden";
      }
    }
    document.documentElement.style.overflowY = height > window.innerHeight + 2 ? "auto" : "hidden";
    if (height === reported) return;
    reported = height;
    post({ type: "wander-widget-height", height: height });
  }

  function nearBottom() {
    var view = document.documentElement;
    return view.scrollHeight - view.scrollTop - window.innerHeight <= STICK_PX;
  }

  function followBottom() {
    if (!follow) return;
    var view = document.documentElement;
    view.scrollTop = view.scrollHeight;
  }

  function adoptTheme(vars) {
    if (!vars) return;
    for (var name in vars) {
      if (typeof vars[name] === "string") {
        document.documentElement.style.setProperty(name, vars[name]);
      }
    }
    measure();
    followBottom();
  }

  async function runScripts() {
    document.documentElement.dataset.widgetScripts = "running";
    try {
      var scripts = Array.prototype.slice.call(root.querySelectorAll("script"));
      for (var i = 0; i < scripts.length; i++) {
        var old = scripts[i];
        var replacement = document.createElement("script");
        replacement.setAttribute("data-wander-widget-script", "");
        for (var j = 0; j < old.attributes.length; j++) {
          replacement.setAttribute(old.attributes[j].name, old.attributes[j].value);
        }
        replacement.text = old.textContent;
        var loaded = new Promise(function (resolve) {
          if (!replacement.src) { resolve(); return; }
          replacement.onload = resolve;
          replacement.onerror = resolve;
        });
        old.parentNode.replaceChild(replacement, old);
        await loaded;
      }
      document.documentElement.dataset.widgetScripts = "done";
    } catch (error) {
      document.documentElement.dataset.widgetScripts = "error";
      reportError(error && error.stack ? error.stack : error);
    }
  }

  function apply(html, done) {
    var current = ensureRoot();
    var template = document.createElement("template");
    template.innerHTML = html;
    var next = document.createElement("div");
    next.appendChild(template.content);
    morphdom(current, next, { childrenOnly: true });
    if (!painted) {
      // Style-only prefixes have DOM children but nothing on screen; only
      // retire the skeleton once the frame has real painted bounds.
      var ink = inkBounds(current);
      if (Number.isFinite(ink.left) && ink.bottom - ink.top >= 8) {
        painted = true;
        requestAnimationFrame(function () { post({ type: "wander-widget-painted" }); });
      }
    }
    if (done && !finished) {
      finished = true;
      void runScripts();
    }
    measure();
    followBottom();
  }

  function flush() {
    scheduled = 0;
    var data = pending;
    pending = null;
    if (data) apply(String(data.html || ""), Boolean(data.done));
  }

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "wander-widget-theme") {
      adoptTheme(data.vars);
      return;
    }
    if (data.type !== "wander-widget-render") return;
    pending = data;
    if (scheduled) return;
    scheduled = requestAnimationFrame(flush);
  });

  window.addEventListener("resize", function () { measure(); followBottom(); });
  // Streaming widgets follow their own tail, but an upward gesture or leaving
  // the bottom band hands control back to the reader; content never re-pins.
  window.addEventListener("wheel", function (event) {
    if (event.deltaY < 0) follow = false;
  }, { passive: true });
  window.addEventListener("touchmove", function () { follow = false; }, { passive: true });
  window.addEventListener("keydown", function (event) {
    if (event.key === "ArrowUp" || event.key === "PageUp" || event.key === "Home") follow = false;
  });
  window.addEventListener("scroll", function () { follow = nearBottom(); }, { passive: true });
  window.addEventListener("error", function (event) {
    reportError(event.error && event.error.stack ? event.error.stack : event.message);
  });
  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    reportError(reason && reason.stack ? reason.stack : reason);
  });
  // measure() writes overflow/transform on the document, so measuring inside
  // the observer callback would re-trigger it and log "loop completed with
  // undelivered notifications"; measure on the next frame instead.
  new ResizeObserver(function () {
    requestAnimationFrame(function () { measure(); followBottom(); });
  }).observe(document.documentElement);
  post({ type: "wander-widget-ready" });
})();
`;

function readTokens(element) {
  const computed = getComputedStyle(element);
  const vars = {};
  for (const name of TOKENS) {
    const value = computed.getPropertyValue(name).trim();
    if (value) vars[name] = value.replace(/[;{}<>]/g, "");
  }
  return vars;
}

function frameDocument(vars) {
  const declarations = Object.entries(vars)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">
<style>
:root{${declarations};color-scheme:dark light}
html{background:var(--color-panel)}
html,body{margin:0;padding:0;color:var(--color-text);
  font:14px/1.55 var(--font-ui);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
body{overflow:auto}
::-webkit-scrollbar{width:10px;height:10px}
::-webkit-scrollbar-thumb{background:var(--color-border-strong);border:3px solid transparent;
  border-radius:10px;background-clip:padding-box}
::-webkit-scrollbar-track{background:transparent}
#root{width:100%;box-sizing:border-box;padding:20px}
::selection{background:var(--color-selection)}
</style></head><body><div id="root"></div>
<script>${morphdomSource}</script>
<script>${FRAME_BOOTSTRAP}</script>
</body></html>`;
}

function statusLabel(item, t) {
  if (item?.status === "running") return t("widget.streaming");
  if (item?.status === "error") return t("widget.failed");
  if (typeof item?.durationMs === "number" && item.durationMs > 0) {
    return item.durationMs >= 1000
      ? `${(item.durationMs / 1000).toFixed(1)}s`
      : `${Math.round(item.durationMs)}ms`;
  }
  return t("widget.ready");
}

export function mount(root, { item, api }) {
  const t = (key, params) => api.i18n.t(key, params);
  root.replaceChildren();
  const style = document.createElement("style");
  style.textContent = STYLE;
  root.append(style);

  const state = {
    item,
    code: "",
    done: false,
    ready: false,
    title: "",
    maximized: false,
    contentHeight: 60,
    painted: false,
    stageHeight: WIDGET_STREAM_MIN_HEIGHT,
  };
  const card = document.createElement("section");
  card.className = "widget-card";
  card.dataset.testid = "widget-card";

  const head = document.createElement("div");
  head.className = "widget-head";
  const icon = document.createElement("span");
  icon.className = "widget-icon";
  icon.innerHTML = ICONS.frame;
  const title = document.createElement("span");
  title.className = "widget-title";
  const meta = document.createElement("span");
  meta.className = "widget-meta";
  const actions = document.createElement("span");
  actions.className = "widget-actions";

  const action = (testid, icon, label) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "widget-action";
    button.dataset.testid = testid;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = icon;
    actions.append(button);
    return button;
  };

  const maximize = action("widget-maximize", ICONS.maximize, t("widget.maximize"));
  const screenshot = action("widget-screenshot", ICONS.screenshot, t("widget.screenshot"));
  const exportSource = action("widget-export", ICONS.export, t("widget.export"));
  screenshot.disabled = true;
  exportSource.disabled = true;
  head.append(icon, title, meta, actions);

  const body = document.createElement("div");
  body.className = "widget-body pending";
  const empty = document.createElement("div");
  empty.className = "widget-empty";
  empty.textContent = t("widget.waiting");
  const frame = document.createElement("iframe");
  frame.className = "widget-frame hidden";
  frame.setAttribute("sandbox", "allow-scripts");
  // aria-label keeps the frame named for assistive tech without the native
  // "Widget preview" tooltip the title attribute would pop on hover.
  frame.setAttribute("aria-label", t("widget.preview"));
  frame.srcdoc = frameDocument(readTokens(root));
  const skeleton = document.createElement("div");
  skeleton.className = "widget-skeleton";
  skeleton.hidden = true;
  skeleton.innerHTML = "<span></span><span></span><span></span>";
  body.append(empty, frame, skeleton);
  card.append(head, body);
  root.append(card);

  const backdrop = document.createElement("div");
  backdrop.className = "widget-backdrop";
  backdrop.dataset.testid = "widget-backdrop";
  backdrop.hidden = true;
  document.body.append(backdrop);

  const applyHeight = () => {
    const streaming = state.item?.status === "running";
    // The stage exists from the first streamed chunk on, so the card never
    // idles at a slim placeholder and then jumps.
    body.style.minHeight =
      streaming && !state.maximized ? `${WIDGET_STREAM_MIN_HEIGHT}px` : "";
    if (!state.maximized) {
      const target = widgetFrameHeight(state.contentHeight, streaming);
      // Grow only while streaming: a mid-parse chunk can briefly measure
      // shorter, and following it down made the card visibly flicker.
      state.stageHeight = streaming
        ? Math.max(state.stageHeight, target)
        : target;
      frame.style.height = `${state.stageHeight}px`;
      return;
    }
    const available = Math.max(120, Math.floor(body.clientHeight));
    const target = streaming
      ? available
      : clampWidgetHeight(state.contentHeight, 100_000);
    frame.style.height = `${Math.min(target, available)}px`;
  };

  /**
   * Keep the skeleton until the frame reports its first painted markup. A
   * height threshold flipped it on and off as partial chunks re-parsed.
   */
  const paintSkeleton = () => {
    skeleton.hidden = !(state.item?.status === "running" && !state.painted);
  };

  const setMaximized = (next) => {
    state.maximized = next;
    card.classList.toggle("maximized", next);
    backdrop.hidden = !next;
    document.body.classList.toggle("widget-overlay-open", next);
    const label = next ? t("widget.restore") : t("widget.maximize");
    maximize.innerHTML = next ? ICONS.restore : ICONS.maximize;
    maximize.title = label;
    maximize.setAttribute("aria-label", label);
    if (next) requestAnimationFrame(applyHeight);
    else applyHeight();
  };

  maximize.addEventListener("click", () => setMaximized(!state.maximized));
  backdrop.addEventListener("click", () => setMaximized(false));

  screenshot.addEventListener("click", async () => {
    if (!state.code) return;
    screenshot.disabled = true;
    try {
      const rect = frame.getBoundingClientRect();
      // Capture the whole widget, not just the visible iframe slice: replay the
      // final markup in a hidden window at the inline card width, let its
      // scripts settle, then grab the full-height page. This also drops the
      // scrollbar gutter from the image.
      const width = Math.min(720, Math.max(280, Math.round(frame.clientWidth || rect.width)));
      const script = `window.postMessage(${JSON.stringify({
        type: "wander-widget-render",
        html: state.code,
        done: true,
      })}, "*")`;
      let copied = await api.ui.copyDocumentScreenshot({
        document: frameDocument(readTokens(root)),
        script,
        width,
      });
      if (!copied) {
        copied = await api.ui.copyScreenshot({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
      }
      screenshot.innerHTML = copied ? ICONS.check : ICONS.screenshot;
      api.ui.toast(
        copied ? t("widget.screenshotCopied") : t("widget.screenshotFailed"),
        copied ? "success" : "error",
      );
      window.setTimeout(() => {
        screenshot.innerHTML = ICONS.screenshot;
      }, 1200);
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    } finally {
      screenshot.disabled = false;
    }
  });

  exportSource.addEventListener("click", async () => {
    if (!state.code) return;
    exportSource.disabled = true;
    try {
      const path = await api.ui.saveTextFile({
        title: t("widget.exportTitle"),
        defaultName: widgetFileName(state.title),
        content: widgetSourceDocument({
          title: state.title,
          code: state.code,
          tokens: readTokens(root),
        }),
        buttonLabel: t("widget.export"),
        filters: [{ name: "HTML", extensions: ["html"] }],
      });
      if (path) api.ui.toast(t("widget.exported", { path }), "success");
    } catch (error) {
      api.ui.toast(error instanceof Error ? error.message : String(error), "error");
    } finally {
      exportSource.disabled = !state.code;
    }
  });

  const paintStatus = () => {
    const streaming = state.item?.status === "running";
    card.classList.toggle("streaming", streaming);
    meta.replaceChildren();
    if (streaming) {
      const dot = document.createElement("span");
      dot.className = "widget-dot";
      meta.append(dot);
      meta.append(t("widget.streaming"));
    } else {
      meta.textContent = statusLabel(state.item, t);
    }
  };

  const send = () => {
    if (!state.ready) return;
    frame.contentWindow?.postMessage(
      { type: "wander-widget-render", html: state.code, done: state.done },
      "*",
    );
  };

  const sync = () => {
    const next = readWidgetState(state.item, t("widget.untitled"));
    card.hidden = state.item?.status === "error";
    state.title = next.title;
    title.textContent = next.title;
    title.title = next.title;
    paintStatus();
    const done = !next.streaming && Boolean(next.code);
    if (next.code !== state.code || done !== state.done) {
      state.code = next.code;
      state.done = done || state.done;
      exportSource.disabled = !state.code;
      screenshot.disabled = !state.code;
      if (state.code) {
        body.classList.remove("pending");
        empty.remove();
        frame.classList.remove("hidden");
        if (!frame.style.height) applyHeight();
      }
      send();
    }
    applyHeight();
    paintSkeleton();
  };

  const onMessage = (event) => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data ?? {};
    if (data.type === "wander-widget-ready") {
      state.ready = true;
      send();
      return;
    }
    if (data.type === "wander-widget-height" && typeof data.height === "number") {
      state.contentHeight = data.height;
      applyHeight();
      paintSkeleton();
      return;
    }
    if (data.type === "wander-widget-painted") {
      state.painted = true;
      paintSkeleton();
      return;
    }
    if (data.type === "wander-widget-error" && typeof data.detail === "string") {
      console.error("[widget] script error:", data.detail);
    }
  };

  const themeObserver = new MutationObserver(() => {
    frame.contentWindow?.postMessage(
      { type: "wander-widget-theme", vars: readTokens(root) },
      "*",
    );
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
  window.addEventListener("message", onMessage);
  const onKeyDown = (event) => {
    if (event.key !== "Escape" || !state.maximized) return;
    event.preventDefault();
    event.stopPropagation();
    setMaximized(false);
  };
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", applyHeight);

  sync();
  root.__wanderWidgetSync = (item) => {
    state.item = item;
    sync();
  };

  return () => {
    themeObserver.disconnect();
    window.removeEventListener("message", onMessage);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", applyHeight);
    if (state.maximized) document.body.classList.remove("widget-overlay-open");
    backdrop.remove();
    delete root.__wanderWidgetSync;
  };
}

export function update(root, { item }) {
  // Mount owns the DOM and installs a sync hook on the host element.
  root.__wanderWidgetSync?.(item);
}
