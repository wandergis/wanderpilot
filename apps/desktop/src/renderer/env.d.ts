/// <reference types="vite/client" />

import type { WorkbenchBridge } from "../shared/ipc";

declare module "*.css";

declare global {
  interface Window {
    workbenchBridge: WorkbenchBridge;
  }
}

