import { contextBridge, ipcRenderer } from "electron";
import type { WorkbenchBridge, WorkbenchEvent } from "../shared/ipc";

const bridge: WorkbenchBridge = {
  invoke: (method, ...args) =>
    ipcRenderer.invoke(`workbench:${method}`, ...args) as Promise<unknown> as never,
  onEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: WorkbenchEvent) =>
      listener(payload);
    ipcRenderer.on("workbench:event", handler);
    return () => ipcRenderer.off("workbench:event", handler);
  },
};

contextBridge.exposeInMainWorld("workbenchBridge", bridge);
