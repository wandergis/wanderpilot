import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@pi-workbench/plugin-api/artifact-refs": resolve(
        "packages/plugin-api/src/artifact-refs.ts",
      ),
      "@pi-workbench/plugin-api/provider-brands": resolve(
        "packages/plugin-api/src/provider-brands.ts",
      ),
      "@pi-workbench/plugin-api": resolve("packages/plugin-api/src/index.ts"),
      "@pi-workbench/plugin-host": resolve("packages/plugin-host/src/index.ts"),
      "@pi-workbench/pi-bridge": resolve("packages/pi-bridge/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts", "plugins/**/*.test.ts"],
    environment: "node",
    testTimeout: 15000,
  },
});
