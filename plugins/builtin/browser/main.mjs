import { browserWorkspaceError } from "./ui/scope.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Browser webContents belong to the renderer of the project on screen. A
 * background conversation must not navigate, focus or screenshot that surface,
 * otherwise switching projects would surface the previous project's pages.
 */
async function assertBrowserWorkspace(ctx, run) {
  const owner = typeof run?.cwd === "string" ? run.cwd : "";
  if (!owner) return;
  const workspace = await ctx.services.workspace.state().catch(() => undefined);
  const active = typeof workspace?.cwd === "string" ? workspace.cwd : "";
  const error = browserWorkspaceError(active, owner);
  if (error) throw new Error(error);
}

/**
 * Agent tools address the page the user is looking at. When no page is bound
 * yet the panel may never have been opened, so ask the shell to focus it and
 * open the URL, then wait for the renderer to bind the new guest.
 */
async function openPageFromShell(ctx, url) {
  const tabs = await ctx.services.browser.tabs();
  if (tabs.length > 0) return false;
  ctx.ui.emit("workbench:browser-open", { url });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await sleep(150);
    if ((await ctx.services.browser.tabs()).length > 0) return true;
  }
  throw new Error("The Browser panel did not open. Open it from the right dock and try again.");
}

async function waitForPage(ctx, url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await ctx.services.browser.status();
    if (status.attached && status.url.startsWith(url)) return status;
    await sleep(150);
  }
  return undefined;
}

export function activate(ctx) {
  ctx.commands.handle("browser.open", async ({ args }) => {
    ctx.ui.emit("workbench:browser-open", { url: args ?? "" });
    return { refresh: true };
  });

  ctx.commands.handle("browser.devtools", async () => {
    await ctx.services.browser.openDevTools();
    return { refresh: true };
  });

  ctx.agent.registerTool({
    name: "browser_navigate",
    label: "Browser navigate",
    description:
      "Open a URL in the embedded Browser panel and wait for it to load. Focuses the panel and opens a tab when no page is bound yet, so it works before the user has touched the browser. Use this before any other browser tool.",
    parameters: {
      type: "object",
      properties: { url: { type: "string", description: "Absolute http(s) URL." } },
      required: ["url"],
      additionalProperties: false,
    },
    async execute({ url }, run) {
      await assertBrowserWorkspace(ctx, run);
      const target = String(url);
      const openedByShell = await openPageFromShell(ctx, target);
      const status =
        (openedByShell ? await waitForPage(ctx, target) : undefined) ??
        (await ctx.services.browser.navigate(target));
      return {
        text: `Opened ${status.url}${status.title ? ` — ${status.title}` : ""}`,
        details: { browser: status },
      };
    },
  });

  ctx.agent.registerTool({
    name: "browser_tabs",
    label: "Browser tabs",
    description:
      "List every page open in the Browser panel with its tab id and which one is active. Tools act on the active tab unless a tab id is passed.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute(_input, run) {
      await assertBrowserWorkspace(ctx, run);
      const tabs = await ctx.services.browser.tabs();
      const lines = tabs.map(
        (tab) => `${tab.active ? "*" : " "} ${tab.id}  ${tab.title || "(untitled)"}  ${tab.url}`,
      );
      return {
        text: lines.length > 0 ? lines.join("\n") : "No browser page is open.",
        details: { browserTabs: tabs },
      };
    },
  });

  ctx.agent.registerTool({
    name: "browser_snapshot",
    label: "Browser snapshot",
    description:
      "Return the accessibility tree of the embedded page as indented role and name lines. Use it to find selectors and read page content.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute(_input, run) {
      await assertBrowserWorkspace(ctx, run);
      const snapshot = await ctx.services.browser.snapshot();
      return {
        text: snapshot || "The page has no accessible nodes yet.",
        details: { browser: await ctx.services.browser.status() },
      };
    },
  });

  ctx.agent.registerTool({
    name: "browser_click",
    label: "Browser click",
    description: "Click the first element that matches a CSS selector in the embedded page.",
    parameters: {
      type: "object",
      properties: { selector: { type: "string", description: "CSS selector." } },
      required: ["selector"],
      additionalProperties: false,
    },
    async execute({ selector }, run) {
      await assertBrowserWorkspace(ctx, run);
      const point = await ctx.services.browser.click(String(selector));
      return {
        text: `Clicked ${selector} at ${Math.round(point.x)},${Math.round(point.y)}`,
        details: { selector, point },
      };
    },
  });

  ctx.agent.registerTool({
    name: "browser_type",
    label: "Browser type",
    description:
      "Insert text into the focused element. Pass selector to focus and select an input first.",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text to insert." },
        selector: { type: "string", description: "Optional CSS selector to focus first." },
      },
      required: ["text"],
      additionalProperties: false,
    },
    async execute({ text, selector }, run) {
      await assertBrowserWorkspace(ctx, run);
      await ctx.services.browser.type(String(text), selector ? String(selector) : undefined);
      return { text: `Typed ${String(text).length} characters`, details: { selector } };
    },
  });

  ctx.agent.registerTool({
    name: "browser_eval",
    label: "Browser evaluate",
    description:
      "Evaluate a JavaScript expression in the embedded page and return its JSON value. Prefer browser_snapshot for reading content.",
    parameters: {
      type: "object",
      properties: { expression: { type: "string", description: "JavaScript expression." } },
      required: ["expression"],
      additionalProperties: false,
    },
    async execute({ expression }, run) {
      await assertBrowserWorkspace(ctx, run);
      const value = await ctx.services.browser.evaluate(String(expression));
      return { text: JSON.stringify(value, null, 2), details: { value } };
    },
  });

  ctx.agent.registerTool({
    name: "browser_screenshot",
    label: "Browser screenshot",
    description:
      "Capture the embedded page's main content as a PNG in the workspace .workbench/browser-shots directory.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute(_input, run) {
      await assertBrowserWorkspace(ctx, run);
      // CDP cannot paint a guest that the dock has hidden; bring the panel
      // forward first so an agent capture never waits on an invisible surface.
      ctx.ui.emit("workbench:panel-focus", { panel: "browser.panel" });
      await sleep(300);
      const shot = await ctx.services.browser.screenshot();
      return {
        text: `Saved screenshot to ${shot.path}`,
        details: { workbenchShot: { path: shot.path, bytes: shot.bytes } },
      };
    },
  });

  ctx.agent.registerTool({
    name: "browser_cdp",
    label: "Browser CDP",
    description:
      "Send a raw Chrome DevTools Protocol command to the embedded page, for example Page.captureScreenshot or Emulation.setDeviceMetricsOverride.",
    parameters: {
      type: "object",
      properties: {
        method: { type: "string", description: "CDP method name." },
        params: { type: "object", description: "CDP parameters object." },
      },
      required: ["method"],
      additionalProperties: false,
    },
    async execute({ method, params }, run) {
      await assertBrowserWorkspace(ctx, run);
      const result = await ctx.services.browser.cdp(
        String(method),
        params && typeof params === "object" ? params : undefined,
      );
      return { text: JSON.stringify(result, null, 2), details: { cdp: result } };
    },
  });
}
