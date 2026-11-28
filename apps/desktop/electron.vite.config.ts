import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import react from "@vitejs/plugin-react";

const workspaceAliases = [
  {
    find: "@wanderpilot/plugin-api/image-rules",
    replacement: resolve("../../packages/plugin-api/src/image-rules.ts"),
  },
  {
    find: "@wanderpilot/plugin-api/artifact-refs",
    replacement: resolve("../../packages/plugin-api/src/artifact-refs.ts"),
  },
  {
    find: "@wanderpilot/plugin-api/provider-brands",
    replacement: resolve("../../packages/plugin-api/src/provider-brands.ts"),
  },
  {
    find: "@wanderpilot/plugin-api/capability-icons",
    replacement: resolve("../../packages/plugin-api/src/capability-icons.ts"),
  },
  {
    find: "@wanderpilot/plugin-api/format",
    replacement: resolve("../../packages/plugin-api/src/format.mjs"),
  },
  {
    find: /^@wanderpilot\/pi-bridge\/events$/,
    replacement: resolve("../../packages/pi-bridge/src/events.ts"),
  },
  {
    find: /^@wanderpilot\/pi-bridge\/questionnaire$/,
    replacement: resolve("../../packages/pi-bridge/src/questionnaire.ts"),
  },
  {
    find: "@wanderpilot/plugin-api",
    replacement: resolve("../../packages/plugin-api/src/index.ts"),
  },
  {
    find: "@wanderpilot/plugin-host",
    replacement: resolve("../../packages/plugin-host/src/index.ts"),
  },
  {
    find: "@wanderpilot/pi-bridge",
    replacement: resolve("../../packages/pi-bridge/src/index.ts"),
  },
];

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          "@wanderpilot/plugin-api",
          "@wanderpilot/plugin-host",
          "@wanderpilot/pi-bridge",
        ],
      }),
    ],
    resolve: { alias: workspaceAliases },
    build: {
      rollupOptions: {
        input: resolve("src/main/index.ts"),
        // esbuild is a devDependency, so externalizeDepsPlugin leaves it alone
        // and rollup would inline it — which breaks its own JS API ("cannot be
        // bundled"). It resolves at runtime from node_modules when the app runs
        // from a checkout, which is the only place dsh importing works anyway.
        external: ["esbuild"],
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
