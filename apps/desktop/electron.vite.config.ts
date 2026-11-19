import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

const workspaceAliases = [
  {
    find: "@pi-workbench/plugin-api/artifact-refs",
    replacement: resolve("../../packages/plugin-api/src/artifact-refs.ts"),
  },
  {
    find: "@pi-workbench/plugin-api/provider-brands",
    replacement: resolve("../../packages/plugin-api/src/provider-brands.ts"),
  },
  {
    find: /^@pi-workbench\/pi-bridge\/events$/,
    replacement: resolve("../../packages/pi-bridge/src/events.ts"),
  },
  {
    find: /^@pi-workbench\/pi-bridge\/questionnaire$/,
    replacement: resolve("../../packages/pi-bridge/src/questionnaire.ts"),
  },
  {
    find: "@pi-workbench/plugin-api",
    replacement: resolve("../../packages/plugin-api/src/index.ts"),
  },
  {
    find: "@pi-workbench/plugin-host",
    replacement: resolve("../../packages/plugin-host/src/index.ts"),
  },
  {
    find: "@pi-workbench/pi-bridge",
    replacement: resolve("../../packages/pi-bridge/src/index.ts"),
  },
];

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          "@pi-workbench/plugin-api",
          "@pi-workbench/plugin-host",
          "@pi-workbench/pi-bridge",
        ],
      }),
    ],
    resolve: { alias: workspaceAliases },
    build: {
      rollupOptions: {
        input: resolve("src/main/index.ts"),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve("src/preload/index.ts"),
      },
    },
  },
  renderer: {
    root: resolve("src/renderer"),
    plugins: [react()],
    resolve: { alias: workspaceAliases },
    build: {
      rollupOptions: {
        input: resolve("src/renderer/index.html"),
      },
    },
  },
});
