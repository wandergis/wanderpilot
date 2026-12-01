import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  screen,
  shell,
  type MenuItemConstructorOptions,
} from "electron";
import { createTranslator, resolveLocale, type LocalePreference } from "@wanderpilot/plugin-api";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Diagnostics } from "./diagnostics";
import { describeRunning, shouldConfirmQuit } from "./quit-guard";
import { isPreviewableGuestSrc } from "./browser";
import { ensureDataLink } from "./data-link";
import { DEFAULT_CDP_PORT, pickCdpPort, recordCdpPort } from "./cdp-port";
import { registerIpc } from "./ipc";
import { handleMediaProtocol, handlePluginProtocol, registerMediaScheme, registerPluginScheme } from "./protocol";
import { WorkbenchCore, type WorkbenchCoreOptions } from "./workbench";
import { prepareRuntimePaths } from "./runtime";
import {
  WINDOW_MINIMUMS,
  readWindowState,
  sanitizeWindowState,
  writeWindowState,
} from "./window-state";

registerPluginScheme();
registerMediaScheme();
app.setName("WanderPilot");

/**
 * A debug port, on by default, so an agent can actually look at the UI it built.
 *
 * Without one, the only way to see a plugin is to mock the api in a standalone page —
 * which verifies a page that does not exist in the host. Measured: a real session
 * spent 37 browser_* calls on a preview harness because every port it probed was
 * closed.
 *
 * Port choice matters more than it looks. 9222 is Chrome's default and 9229 is Node's
 * inspector; either would fight with whatever the user already runs, and a debug port
 * that silently points at the wrong process is worse than none.
 *
 * 9333 is chosen for a different reason: it is guessable. A number whose meaning is
 * obvious from the digits ("1337", "31337", "9333") costs nothing to remember and
 * costs one probe to confirm. In a real session the agent tried exactly 9333 among
 * 9222/9223/9334 — the number was already the vocabulary.
 *
 * The embedded browser panel is not a concern here: it drives its guest through
 * `webContents.debugger.attach()`, an in-process API that opens no socket at all.
 *
 * Bound to 127.0.0.1 only. This exposes the renderer to anything running as the same
 * user — which is what makes the screenshots possible, and is also why it must never
 * listen on 0.0.0.0.
 */
const debugPortEnv = process.env.WANDERPILOT_CDP_PORT;
if (debugPortEnv !== "0") {
  const preferred = /^\d+$/.test(debugPortEnv ?? "") ? Number(debugPortEnv) : DEFAULT_CDP_PORT;
  // A busy port is the normal case when a second instance is open, and Chromium
  // does not treat it as an error: it logs "Cannot start http server for devtools"
  // to its own stderr and runs with no CDP at all. The app looks fine and the tool
  // that expected to connect does not — which is why the port is chosen here
  // instead of being handed to Chromium to fail on.
  //
  // This is a top-level await, so it runs before `whenReady`. That is deliberate:
  // `appendSwitch` must be called before the app is ready, and an async bind is
  // the only way to ask whether a port is free without spawning a process (an
  // earlier attempt used `execFileSync(process.execPath, …)`, which in Electron
  // launches another copy of the app).
  const port = await pickCdpPort(preferred);
  app.commandLine.appendSwitch("remote-debugging-port", String(port));
  app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1");
  if (port !== preferred) {
    console.log(`[cdp] ${preferred} was busy; debugging on ${port}`);
  }
  // Written before the window opens: the tools that connect read this instead of
  // assuming the default, which is the whole point of moving off it.
  recordCdpPort(
    process.env.WANDERPILOT_DATA_DIR ?? join(app.getPath("userData"), "workbench"),
    port,
  );
}

let core: WorkbenchCore | undefined;
let shuttingDown = false;
/** Set once the user accepts losing the running turns. */
let quitConfirmed = false;

/**
 * Update check for an unsigned build.
 *
 * There is no in-app install: Squirrel refuses an update when either the running
 * app or the download has no code signature. So the menu reports the finding and
 * opens the release page; the user installs it themselves.
 */
async function checkForUpdates(): Promise<void> {
  if (!core) return;
  const status = await core.checkForUpdate().catch(() => undefined);
  const { dialog } = await import("electron");
  if (!status || status.error) {
    await dialog.showMessageBox({
      type: "warning",
      message: app.name,
      detail:
        status?.error === "notfound"
          ? "No release has been published yet."
          : "Could not reach the release server. Check your connection and try again.",
      buttons: ["OK"],
    });
    return;
  }
  if (!status.available || !status.latest) {
    await dialog.showMessageBox({
      type: "info",
      message: app.name,
      detail: `You are on the newest version (${status.current}).`,
      buttons: ["OK"],
    });
    return;
  }
  const { response } = await dialog.showMessageBox({
    type: "info",
    message: `Version ${status.latest.version} is available`,
    detail: `You have ${status.current}. Opening the release page lets you download the new build.`,
    buttons: ["Open release page", "Later"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) void shell.openExternal(status.latest.url);
}

function openSettings(): void {
  if (!core) return;
  void core.invokeCommand("settings.open").catch((error: unknown) => {
    console.error("[workbench] settings command failed", error);
  });
}

/**
 * Electron's default menu keeps the bundle name ("Electron" in dev) as the
 * macOS app menu title. Setting the menu ourselves pins that title to the
 * product name and adds the Settings entry next to About.
 */
function createApplicationMenu(language: LocalePreference | undefined): void {
  const t = createTranslator(resolveLocale(language, app.getLocale()));
  const isMac = process.platform === "darwin";
  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { role: "about" },
        { label: t("menu.checkUpdates"), click: () => void checkForUpdates() },
        { type: "separator" },
        { label: t("menu.settings"), accelerator: "Command+,", click: openSettings },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" },
      ],
    });
  }

  template.push(
    { role: "editMenu" },
    {
      role: "viewMenu",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged
          ? []
          : ([{ type: "separator" }, { role: "toggleDevTools" }] as MenuItemConstructorOptions[])),
      ],
    },
    {
      role: "windowMenu",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        ...(isMac ? ([{ type: "separator" }, { role: "front" }] as MenuItemConstructorOptions[]) : []),
        { type: "separator" },
        { role: "close" },
      ],
    },
  );

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function resolveProjectRoot(): string {
  if (process.env.WANDERPILOT_PROJECT_ROOT) {
    return resolve(process.env.WANDERPILOT_PROJECT_ROOT);
  }
  if (!app.isPackaged) {
    return resolve(app.getAppPath(), "../..");
  }
  return process.resourcesPath;
}

function resolveOptions(): WorkbenchCoreOptions {
  const projectRoot = resolveProjectRoot();
  const packaged = app.isPackaged;
  const cwd =
    process.env.WANDERPILOT_CWD ??
    (packaged ? join(app.getPath("documents"), "WanderPilot") : projectRoot);
  mkdirSync(cwd, { recursive: true });
  const forcedDataDir =
    process.env.WANDERPILOT_DATA_DIR ?? process.env.WANDERPILOT_DATA_DIR;
  return {
    projectRoot,
    cwd,
    packaged,
    appDataDir:
      forcedDataDir ?? join(app.getPath("userData"), "workbench"),
    builtinPluginsDir: packaged
      ? join(process.resourcesPath, "plugins", "builtin")
      : join(projectRoot, "plugins", "builtin"),
    /*
     * 开发模式下 market 插件直接从源码加载。
     *
     * 跟 builtin 一个待遇 —— 改完重新 `npm run build`（产出 dist）就生效，
     * 不用打包成 zip、不用装、不用管 registry 的 sha256。
     *
     * 只扫 `plugins/market/*` 里**有 plugin.json** 的目录；还没构建出 dist
     * 的会被 host 跳过（`discover` 会检查清单和入口）。
     */
    devPluginDirs: packaged ? undefined : [join(projectRoot, "plugins", "market")],
    pluginWorkerPath: packaged
      ? join(process.resourcesPath, "worker", "plugin-worker.mjs")
      : join(projectRoot, "apps", "desktop", "src", "main", "plugin-worker.mjs"),
    appVersion: app.getVersion(),
    includeNative: process.env.WANDERPILOT_NATIVE !== "off",
    onLanguageChange: (language) => createApplicationMenu(language),
  };
}

function createWindow(appDataDir: string): BrowserWindow {
  const state = sanitizeWindowState(
    readWindowState(appDataDir),
    screen.getAllDisplays().map((display) => display.workArea),
  );
  const window = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: WINDOW_MINIMUMS.width,
    minHeight: WINDOW_MINIMUMS.height,
    show: false,
    titleBarStyle: "hiddenInset",
    // Center the lights on the 46px titlebar (12px buttons -> 23px center).
    trafficLightPosition: { x: 16, y: 17 },
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: join(__dirname, "../preload/index.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webviewTag: true,
    },
  });

  window.once("ready-to-show", () => {
    if (state.maximized) window.maximize();
    window.show();
  });

  const persist = () => {
    if (window.isDestroyed()) return;
    const bounds = window.getNormalBounds();
    writeWindowState(appDataDir, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      maximized: window.isMaximized(),
    });
  };
  let persistTimer: NodeJS.Timeout | undefined;
  const schedule = () => {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(persist, 400);
  };
  window.on("resize", schedule);
  window.on("move", schedule);
  window.on("close", () => {
    if (persistTimer) clearTimeout(persistTimer);
    persist();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (url !== window.webContents.getURL()) event.preventDefault();
  });
  window.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    if (!isPreviewableGuestSrc(params.src)) event.preventDefault();
  });
  window.webContents.on("did-attach-webview", (_event, contents) => {
    core?.attachBrowserGuest(contents);
    // The preview policy also holds after attach: a page cannot walk itself
    // into arbitrary local files or non-web schemes.
    contents.on("will-navigate", (event, url) => {
      if (!isPreviewableGuestSrc(url)) event.preventDefault();
    });
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
      return { action: "deny" };
    });
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"));
  }
  return window;
}

// Installed before anything else runs: an exception during startup is exactly
// the kind of failure that used to leave no trace at all, because the window
// that would have shown it did not exist yet.
// Same source as resolveOptions, so a test run with WANDERPILOT_DATA_DIR set
// never writes into the real user's log.
const bootDataDir =
  process.env.WANDERPILOT_DATA_DIR ?? join(app.getPath("userData"), "workbench");
const bootDiagnostics = new Diagnostics({
  dir: bootDataDir,
  version: app.getVersion(),
});
process.on("uncaughtException", (error) => {
  bootDiagnostics.recordError(error, { source: "main" });
});
process.on("unhandledRejection", (reason) => {
  bootDiagnostics.recordError(reason, { source: "main" });
});

app.whenReady().then(async () => {
  if (!app.isPackaged && process.platform === "darwin") {
    // Squircle asset, not the square one: setIcon skips the OS icon pipeline.
    app.dock?.setIcon(join(resolveProjectRoot(), "build", "icon-mac.png"));
  }
  const options = resolveOptions();
  // A convenience shortcut only; the app keeps using `appDataDir` everywhere.
  // Skipped for the dev data directory so a test run never repoints the link
  // at a temp folder.
  //
  // Points at `workbench`, not at userData: that is where the app's own data
  // lives (sessions, memory, plugins, agent), and it is the level the doc comment
  // in data-link.ts already describes. The parent is Chromium's profile — Cache,
  // Code Cache, GPUCache, IndexedDB — so linking it meant opening the shortcut and
  // landing in a folder of browser caches with the real data one level down.
  if (!process.env.WANDERPILOT_DATA_DIR) {
    ensureDataLink(options.appDataDir);
  }
  await prepareRuntimePaths({ projectRoot: options.projectRoot, packaged: app.isPackaged });
  core = new WorkbenchCore(options, bootDiagnostics);
  handlePluginProtocol(() => core?.pluginSnapshots() ?? []);
  handleMediaProtocol((path) => core?.isMediaPath(path) ?? false);
  registerIpc(core);
  await core.initialize().catch((error: unknown) => {
    console.error("[workbench] initialization failed", error);
  });

  const window = createWindow(options.appDataDir);
  core.attachWindow(window);
  const settings = await core.getSettings().catch(() => undefined);
  createApplicationMenu(settings?.language as LocalePreference | undefined);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const next = createWindow(options.appDataDir);
      core?.attachWindow(next);
    }
  });
});

app.on("before-quit", (event) => {
  if (shuttingDown) return;

  // `before-quit` is synchronous, so the check has to happen before deciding.
  // Quitting with a turn in flight kills it mid-stream and the user never gets
  // the chance to finish or stop it first.
  // Scripted runs (checks, e2e, the annotate flow) launch with this set: a
  // confirmation dialog has nobody to answer it, so the process would sit there
  // until the harness timed out. It is a test hook, not a user preference.
  const running = process.env.WANDERPILOT_CONFIRM_QUIT === "off" ? [] : core?.runningSessions() ?? [];
  if (shouldConfirmQuit({ running: running.length, shuttingDown, confirmed: quitConfirmed })) {
    event.preventDefault();
    void confirmQuit(running);
    return;
  }

  shuttingDown = true;
  void core?.dispose();
});

/**
 * Asks before abandoning in-flight turns.
 *
 * Re-entering `app.quit()` after a confirmation must not ask again, hence
 * `quitConfirmed`; without it the dialog would loop.
 */
let quitConfirming = false;
async function confirmQuit(running: Array<{ sessionId: string; title: string }>): Promise<void> {
  if (quitConfirming) return;
  quitConfirming = true;
  try {
    const detail = describeRunning(running, (_more, total) => ` 等 ${total} 个`);
    const locale = resolveLocale(undefined, app.getLocale());
    const t = createTranslator(locale);
    const { response } = await dialog.showMessageBox({
      type: "warning",
      buttons: [t("app.quit.cancel"), t("app.quit.confirm")],
      defaultId: 0,
      cancelId: 0,
      message: t("app.quit.running", { count: String(running.length) }),
      detail: t("app.quit.runningDetail", { names: detail }),
    });
    // 0 is Cancel, so the safe choice is the default and the Escape key.
    if (response !== 1) return;
    quitConfirmed = true;
    app.quit();
  } finally {
    quitConfirming = false;
  }
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
