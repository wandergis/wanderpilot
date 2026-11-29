import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@wanderpilot/plugin-api/artifact-refs": resolve(
        "packages/plugin-api/src/artifact-refs.ts",
      ),
      "@wanderpilot/plugin-api/provider-brands": resolve(
        "packages/plugin-api/src/provider-brands.ts",
      ),
      "@wanderpilot/plugin-api/version": resolve("packages/plugin-api/src/version.mjs"),
      "@wanderpilot/plugin-api/image-rules": resolve(
        "packages/plugin-api/src/image-rules.ts",
      ),
      "@wanderpilot/plugin-api/memory": resolve("packages/plugin-api/src/memory.ts"),
      // Built plugins get this alias from esbuild; a test that imports a plugin's
      // source module directly needs it here too, or the import fails to resolve.
      "@wanderpilot/plugin-api/icons": resolve("packages/plugin-api/src/icons.mjs"),
      "@wanderpilot/plugin-api/selection": resolve("packages/plugin-api/src/selection.mjs"),
      "@wanderpilot/plugin-api": resolve("packages/plugin-api/src/index.ts"),
      "@wanderpilot/plugin-host": resolve("packages/plugin-host/src/index.ts"),
      "@wanderpilot/pi-bridge": resolve("packages/pi-bridge/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/**/*.test.ts",
      "apps/**/*.test.ts",
      "plugins/**/*.test.ts",
      // Build-script logic that is platform-dependent: Windows branches can only
      // be exercised as data, never by running the script here.
      "scripts/**/*.test.mjs",
    ],
    environment: "node",
    testTimeout: 15000,
  },
});
