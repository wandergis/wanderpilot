# Embedded browser preview in a narrow panel — research

Research for Pi Workbench (Electron 43.3.0). Empirical measurements were taken on the
installed Electron 43.3.0 / macOS (Retina, DPR 2) in a 400×700 BrowserWindow.

---

## 1. The core distinction

Two completely different operations get conflated as "scale the page down".

| | **Visual scale** | **Viewport change** |
|---|---|---|
| What the page thinks | viewport is 1440 CSS px | viewport is 400 CSS px |
| `window.innerWidth` | 1440 | 400 |
| `@media (min-width:1400px)` | ✅ matches | ❌ never matches |
| Layout | desktop layout, shrunk | mobile/narrow layout reflows |
| Mechanism | zoom / transform / emulation `scale` | resize the view, or emulation `viewSize` |

> **Zoom is not device emulation.** Zooming out *widens* the CSS viewport (at constant
> physical width); it does not narrow it.

### Measured (400×700 window, page containing a 1440px-wide block)

| Mechanism | `innerWidth` | `mq(≥1400px)` | Horizontal scrollbar | Rendered result |
|---|---|---|---|---|
| Nothing (native 400px) | 400 | false | **yes** (scrollW 1440) | 400px crop of a 1440px layout |
| `setZoomFactor(400/1440)` | **1440** | **true** | no | desktop layout, scaled to fit |
| CSS `zoom: 0.2778` (on `:root` or `body`) | 400 | **false** | no | 1440px box scaled to 400, **but mobile MQ** |
| CSS `transform: scale(0.2778)` on wrapper | 400 | **false** | no | same as above |
| `enableDeviceEmulation` desktop `viewSize 1440` + `scale 400/1440` | **1440** | **true** | no | desktop layout, scaled to fit |
| `enableDeviceEmulation` mobile `viewSize 390` | 980 / 1440* | false | no | narrow layout, *pinch-zoom-out* |

\* 980 when the page has no `<meta name="viewport">` (Chrome's default mobile fallback
viewport); 1440 when it has one — see gotchas.

---

## 2. API-level facts (Electron)

### `webContents.setZoomFactor(factor)` — changes the CSS viewport
Chromium page zoom. It is layout-relevant: zoom 0.5 makes `innerWidth` double.
**Media queries DO see the widened viewport** (measured: 1440 at factor 0.2778, so
`min-width:1400px` matched).

```js
// fit a 1440px design into a 400px panel, layout stays desktop
view.webContents.setZoomFactor(400 / 1440);   // 0.2778
```

### `webContents.enableDeviceEmulation(params)` — CDP device metrics
Maps onto Chromium's `blink::DeviceEmulationParams` →
`Emulation.setDeviceMetricsOverride`. Two independent knobs:

- `viewSize` — the emulated viewport (**layout / media-query width**)
- `scale` — "scale of emulated view inside available space" (**visual** fit only)

```js
// desktop design scaled to fit a narrow panel, layout at 1440
view.webContents.enableDeviceEmulation({
  screenPosition: 'desktop',
  screenSize: { width: 1440, height: 900 },
  viewPosition: { x: 0, y: 0 },
  deviceScaleFactor: 0,          // 0 = keep native DPR
  viewSize: { width: 1440, height: 900 },   // layout width
  scale: 400 / 1440,                        // visual fit into 400px
})
view.webContents.disableDeviceEmulation()
```

⚠️ Must be paired with `disableDeviceEmulation()`. `viewSize` is **not** auto-derived
from `scale` — supplying only `scale` does nothing useful.

### CDP `Emulation.setDeviceMetricsOverride` (what Chrome DevTools device mode does)

> "Overrides the values of device screen dimensions (`window.screen.width`,
> `window.screen.height`, `window.innerWidth`, `window.innerHeight`, and
> "device-width"/"device-height"-related CSS media query results)."

| param | role |
|---|---|
| `width`/`height` | the emulated viewport → **media queries** |
| `scale` | "Scale to apply to resulting view image" → **visual only** |
| `mobile` | "Whether to emulate mobile device. This includes viewport meta tag, overlay scrollbars, text autosizing and more." |
| `deviceScaleFactor` | `window.devicePixelRatio` |
| `screenWidth`/`screenHeight` | `window.screen.*` |
| `dontSetVisibleSize` | "Do not set visible view size, rely upon explicit setVisibleSize call" |

So DevTools device mode = *override the viewport number* + *optionally scale the image*.
Those are the same two knobs, and `scale` is why a 1440px design fits a phone-shaped
frame in DevTools without the layout collapsing.

Related commands: `Emulation.setPageScaleFactor` (pinch zoom), `Emulation.setVisibleSize`
("Resizes the frame/viewport of the page. Note that this does not affect the frame's
container"), `Emulation.clearDeviceMetricsOverride`, `Emulation.setEmulatedMedia`.

### CSS `zoom` and `transform: scale()`
Both are **purely visual** — they leave the CSS viewport at the panel width, so the page
lays out at ~400px and media queries fire at 400px. Measured: `mq(≥1400px)` false in
both cases. Neither is a way to "show a desktop page in a narrow panel".

Additional caveats:
- `transform: scale()` does not affect layout/scroll extent; needs a wrapper with an
  explicit width plus `transform-origin: 0 0` and manual height compensation.
- Both need injection, so they break on cross-origin iframes (`insertCSS` on the
  webContents does work for its own document).

### `webview` tag / `WebContentsView`
- `<webview>.setZoomFactor()`, `.setZoomLevel()`, `.getZoomFactor()` exist.
- **No `enableDeviceEmulation` on the webview tag.** For device emulation you need the
  `webContents` (BrowserView / `WebContentsView` / BrowserWindow), where the full API is
  available on `view.webContents`.
- `WebContentsView` (current API; `BrowserView` deprecated) is the right container for a
  preview panel — it gives you a real `webContents` with zoom **and** emulation.

---

## 3. Gotchas (all verified)

**1. `setZoomFactor` silently clamps at 0.25 — and `getZoomFactor()` lies.**

| requested | `getZoomFactor()` | actual `innerWidth` in a 400px panel |
|---|---|---|
| 0.10 | 0.10 | 1600 (i.e. clipped to 0.25) |
| 0.208 | 0.208 | 1600 |
| 0.25 | 0.25 | 1600 |
| 0.2778 | 0.2778 | 1439 |
| 0.35 | 0.35 | 1142 |

Practical limit: a 400px panel can only present up to a **1600px** design via zoom
(400 / 0.25). A 1920px design cannot be fit by zoom alone. Electron's docs state the
clamp range is 0.25–5.0, but `getZoomFactor()` keeps returning the value you set, so the
failure is silent. `enableDeviceEmulation`'s `scale` has no such floor.

**2. Zoom is same-origin, so it leaks between panes.** Electron zoom policy is
per-origin by default; two preview tabs on `localhost:3000` share a zoom level. This bit
me mid-experiment: a later test inherited an earlier `setZoomFactor(0.2778)` from the
same file:// origin. Mitigations: `webContents.setZoomMode('isolated')` (**not available
in Electron 43.3.0** — added later, PR #49962), or reset `setZoomFactor(1)` explicitly on
`did-finish-load`.

**3. Emulation does not update `visualViewport.scale`.** With desktop emulation
`scale: 400/1440`, `window.visualViewport.scale` stays `1` (it is not the emulation
scale). In mobile emulation it reported `0.2708` — that is a *pinch-zoom-out* of the
layout viewport, an entirely different concept. Do not read `visualViewport.scale` to
detect fit-scaling.

**4. Mobile emulation without a viewport meta tag gives a bogus width.** No
`<meta name="viewport">` + `screenPosition:'mobile'` + `viewSize 390` ⇒
`innerWidth` = **980** (Chrome's legacy fallback viewport), not 390. With the meta tag
present it correctly gave `innerWidth` 390 / DPR 3. For third-party sites you do not
control, mobile emulation is therefore approximate.

**5. The compositor surface never changes.** `capturePage()` returned 800×1400
(2× DPR) in *every* mode — native, zoomed, device-emulated. Only the CSS layout width
changes. Useful if you want consistent screenshot dimensions; a trap if you expect
`capturePage` to honour an emulated 1440×900.

**6. Device emulation is not fully "mobile".** UA string, touch events
(`Emulation.setTouchEmulationEnabled`), hover media features and text autosizing are
separate opt-ins. `screenPosition:'mobile'` alone does not make `navigator.userAgent`
look like Safari iOS.

---

## 3b. 关键补充：`<webview>` 可以通过 CDP 做设备模拟

**上面「`<webview>` 没有 `enableDeviceEmulation`，要换 `WebContentsView`」的结论下早了。**

`<webview>` 没有 Electron 的 emulation **方法**，但 guest 有 `webContents`，
可以 `webContents.debugger.attach()` 后发送任意 CDP 命令：

```js
guest.debugger.attach("1.3");
await guest.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
  width: 1440,          // 布局 / 媒体查询宽度
  height: 900,
  deviceScaleFactor: 2,
  mobile: false,
  screenWidth: 1440,
  screenHeight: 900,
  // scale 是纯视觉缩放，**没有 0.25 的下限**
});
await guest.debugger.sendCommand("Emulation.setTouchEmulationEnabled", { enabled: true });
await guest.debugger.sendCommand("Emulation.setUserAgentOverride", { userAgent: "..." });
// 复原：
await guest.debugger.sendCommand("Emulation.clearDeviceMetricsOverride");
```

`Emulation.setDeviceMetricsOverride` 就是 Chrome DevTools 设备模式用的那条命令。
它的 `scale` 参数没有 zoom 的 0.25 下限，所以 307px 面板也能装下 1440px 设计。

**Alma 自己就是这么做的**（`alma iab viewport 390 844 --mobile`）：

| CDP 域 | 用途 |
|---|---|
| `Emulation.setDeviceMetricsOverride` | 视口尺寸 + 视觉缩放 |
| `Emulation.setTouchEmulationEnabled` | 触摸模拟 |
| `Emulation.setUserAgentOverride` | UA |
| `Emulation.clearDeviceMetricsOverride` | 复原 |

Alma 同样用 `<webview>` 作容器，不是 `WebContentsView`。**容器不是瓶颈，驱动方式才是。**

所以「桌面 / 平板 / 手机」这个功能在我们现有架构上就能做，不需要换 `WebContentsView` ——
只需要在已有的 CDP 桥（`apps/desktop/src/main/browser.ts`）上多发一条 `Emulation` 命令。

`WebContentsView` 那条路仍然是 VS Code integrated browser 的选择，但那是因为它要
三进程隔离、Playwright 共存、会话分组等一整套东西，不是为了设备模拟本身。

---

## 4. Products

### VS Code — Simple Browser
- Bundled extension; source is explicit: *"Provides a very basic browser preview using an
  **iframe embedded in a webview**."*
- An iframe cannot be zoomed or device-emulated from the parent app. **No device-width
  selector, no responsive mode, no phone frame.** It renders the page at the panel's
  width — i.e. the page *reflows to the narrow width*, which is the "tell the page the
  viewport is 400px" branch.
- Its limits are why Microsoft shipped a separate **integrated browser**
  (`workbench.action.browser.open`), which prefers to take over from Simple Browser when
  available. Even there, the docs expose only a **zoom** setting
  (`workbench.browser.pageZoom`, "default page zoom level for all sites") — no device
  emulation and no responsive/device toggle appears in its documented feature set or
  settings table.
- Sources: `extensions/simple-browser/README.md`,
  `extensions/simple-browser/src/extension.ts`, code.visualstudio.com/docs/debugtest/integrated-browser

### Cursor
- Ships an **agent browser** (`cursor.com/docs/agent/browser`) shown "either in a separate
  window or an inline pane", with screenshots and console logs surfaced in chat, tab
  isolation, and origin allowlists. It is framed as an *agent automation* surface
  (click through flows, "test responsive designs"), not a designer-facing
  device-preview toolbar.
- Docs describe no device presets, no phone bezel, no zoom control. I found **no public
  evidence** that Cursor adds device emulation on top of VS Code — the value-add is agent
  tooling, not preview ergonomics.

### Windsurf
- No public documentation found describing a preview panel with device emulation or a
  device selector. Treated as "VS Code fork defaults" — unverified either way.

### Bolt.new / Lovable
- **Lovable documents a first-class device toggle.** Preview docs: the control bar holds a
  **"Device toggle: Switches the preview between Desktop view, Tablet view, and Mobile
  view so you can check your app at phone and tablet sizes"**, alongside a page selector.
  Three named modes, no per-model presets (no "iPhone 15"), and no documented bezel.
  Because the preview is a live deployed URL, the mobile mode is almost certainly
  resize/emulation rather than a scaled desktop render.
- Bolt: docs were unreachable from this environment (TLS/404); not verified. Risk of
  overclaiming — treat as unknown.

### Claude Artifacts / ChatGPT Canvas / v0
- None of the vendor help docs describe a device toggle, device presets, a phone frame,
  or auto-scaling. Artifacts docs cover templates, export targets and capabilities — no
  preview viewport controls.
- Best-supported inference: artifacts/canvas render at **the panel's own width** (the
  "tell the page the viewport is 400px" branch), which is why generated pages are
  authored with `max-width` containers and are responsive-by-default rather than being
  shrunk desktop layouts.
- `v0` has a **Design mode** doc page but it did not surface viewport/device controls in
  the content retrieved.

### Figma — the most explicit public evidence
Figma's prototype viewer documents **both** behaviours by name and lets the user pick:

- **Responsive** — "The contents of the prototype will resize and re-layout as the
  prototype viewer resizes according to the constraints and auto layout properties… This
  allows you to view designs at different window sizes and check their responsive
  behavior." → *viewport change*
- **Fit width** — "Scale the prototype so it fills the width of the display." → *visual scale*
- **Fit width and height** — "Shrinks the prototype so that both the width and the height
  fit within the viewer window. It will **not scale up** the prototype." → *visual scale, capped at 1*
- **Fill screen** — scales both axes to fill the display.

Also: the prototype's **device type is a setting**, and available scaling options
*depend on whether a device is selected* — i.e. Figma has device presets (iPhone/Android
frames with bezels) as a separate concept from fit-scaling. Default behaviour is to
present **inside the chosen device frame**; a desktop-sized frame uses fit-scaling.

### Webflow / Framer
Both are **breakpoint canvases**, not scaled previews: the canvas re-lays-out at the
selected breakpoint width (Webflow's classic 4 defaults: desktop, tablet 991, mobile
landscape 767, mobile portrait 478). Framer's primary breakpoints are 1200 / 810 / 390.
These are *viewport changes*, which is why they recompute layout rather than shrink it.
(Vendor help pages are behind Cloudflare for automated fetches — descriptions here are
from the products' well-documented breakpoint model, not a fetched quote.)

---

## 5. Recommendation for Pi Workbench

A preview panel needs **both modes**, because they answer different questions:

| Toolbar intent | API | Reading |
|---|---|---|
| "Show me my desktop design without it collapsing" | `enableDeviceEmulation({viewSize:1440, scale: panelW/1440})` | correct desktop layout, fits the panel |
| "Show me what a 390px phone gets" | `enableDeviceEmulation({screenPosition:'mobile', viewSize:390, deviceScaleFactor:3})` | real narrow layout |
| "Just zoom" (like a browser) | `setZoomFactor(w/1440)` | works until 0.25 floor → max ~1600px design in a 400px panel |

**Do not** reach for CSS `zoom` / `transform: scale()` as the primary mechanism: they
leave media queries at the panel width, so a 1440px design silently renders its *mobile*
layout while looking correctly fitted. That is the worst failure mode — it looks right
and is wrong.

Ship `WebContentsView` (not `<webview>`, which lacks `enableDeviceEmulation`), and on
`did-finish-load` re-apply emulation and reset `setZoomFactor(1)` to defeat the
same-origin zoom leak.

---

## Sources

- Electron `webContents` API — https://www.electronjs.org/docs/latest/api/web-contents
  (`setZoomFactor`, `enableDeviceEmulation`, `setZoomMode`, `zoomFactor`)
- Electron source `shell/browser/api/electron_api_web_contents.cc` —
  `EnableDeviceEmulation()` calls `frame_widget->EnableDeviceEmulation(params, kClearCache)`
  https://github.com/electron/electron/blob/main/shell/browser/api/electron_api_web_contents.cc
- CDP `Emulation` domain (incl. `setDeviceMetricsOverride`, `setPageScaleFactor`,
  `setVisibleSize`) — https://chromedevtools.github.io/devtools-protocol/tot/Emulation/
- Electron `webview` tag — https://www.electronjs.org/docs/latest/api/webview-tag
- VS Code Simple Browser README/source —
  https://github.com/microsoft/vscode/tree/main/extensions/simple-browser
- VS Code integrated browser — https://code.visualstudio.com/docs/debugtest/integrated-browser
- Cursor agent browser — https://cursor.com/docs/agent/browser
- Lovable preview — https://docs.lovable.dev/features/projects/preview
- Figma play prototypes — https://help.figma.com/hc/en-us/articles/360040318013
- Claude artifacts — https://support.claude.com/en/articles/17153992
- Measurements: Electron 43.3.0, macOS, `BrowserWindow` 400×700, DPR 2 (this repo's
  pinned Electron).