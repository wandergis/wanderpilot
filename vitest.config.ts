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
      "@wanderpilot/plugin-api/image-rules": resolve(
        "packages/plugin-api/src/image-rules.ts",
      ),
      "@wanderpilot/plugin-api/memory": resolve("packages/plugin-api/src/memory.ts"),
      "@wanderpilot/plugin-api": resolve("packages/plugin-api/src/index.ts"),
      "@wanderpilot/plugin-host": resolve("packages/plugin-host/src/index.ts"),
      "@wanderpilot/pi-bridge": resolve("packages/pi-bridge/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts", "plugins/**/*.test.ts"],
    environment: "node",
    testTimeout: 15000,
  },
});
