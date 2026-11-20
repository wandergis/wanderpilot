import {
  app,
  BrowserWindow,
  Menu,
  screen,
  shell,
  type MenuItemConstructorOptions,
} from "electron";
import { createTranslator, resolveLocale, type LocalePreference } from "@wanderpilot/plugin-api";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { isPreviewableGuestSrc } from "./browser";
import { adoptLegacyProfile } from "./legacy-profile";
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

/** The product name this app shipped under before it was renamed. */
export const LEGACY_PRODUCT_NAME = "Pi Workbench";

registerPluginScheme();
registerMediaScheme();
app.setName("WanderPilot");

if (/^\d+$/.test(process.env.WANDERPILOT_CDP_PORT ?? "")) {
  app.commandLine.appendSwitch("remote-debugging-port", process.env.WANDERPILOT_CDP_PORT!);
  app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1");
}

let core: WorkbenchCore | undefined;
let shuttingDown = false;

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

app.whenReady().then(async () => {
  if (!app.isPackaged && process.platform === "darwin") {
    // Squircle asset, not the square one: setIcon skips the OS icon pipeline.
    app.dock?.setIcon(join(resolveProjectRoot(), "build", "icon-mac.png"));
  }
  // The rename changed app.getPath("userData"), which moves the profile folder. Adopt the folder
  // written under the previous product name so sessions do not disappear.
  if (!process.env.WANDERPILOT_DATA_DIR) {
    adoptLegacyProfile(
      join(app.getPath("userData"), "workbench"),
      join(app.getPath("appData"), LEGACY_PRODUCT_NAME, "workbench"),
    );
  }
  const options = resolveOptions();
  await prepareRuntimePaths({ projectRoot: options.projectRoot, packaged: app.isPackaged });
  core = new WorkbenchCore(options);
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

app.on("before-quit", () => {
  if (shuttingDown) return;
  shuttingDown = true;
  void core?.dispose();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
