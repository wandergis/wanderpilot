import type { WorkbenchBridge } from "../shared/ipc";

export const bridge: WorkbenchBridge = window.workbenchBridge;

export function invoke<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
  return bridge.invoke<T>(method, ...args);
}
