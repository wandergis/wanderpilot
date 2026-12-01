import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The plugin entry has to be one self-contained ES module, so the CSS Vite
 * extracts is folded back in as an injected `<style>` tag. Same shape as
 * ssh-deck's, with this plugin's own marker attribute so the two can coexist.
 */
function inlineCss() {
  return {
    name: "gis-studio-inline-css",
    enforce: "post",
    generateBundle(_options, bundle) {
      const assets = Object.values(bundle).filter(
        (item) => item.type === "asset" && item.fileName.endsWith(".css"),
      );
      if (assets.length === 0) return;
      const css = assets.map((asset) => String(asset.source)).join("\n");
      for (const asset of assets) delete bundle[asset.fileName];
      const entry = Object.values(bundle).find((item) => item.type === "chunk" && item.isEntry);
      if (!entry) return;
      const inject = `(function(){if(document.querySelector("style[data-gis-studio]"))return;var s=document.createElement("style");s.setAttribute("data-gis-studio","");s.textContent=${JSON.stringify(
        css,
      )};document.head.appendChild(s);})();`;
      entry.code = `${inject}\n${entry.code}`;
    },
  };
}

/**
 * 把 maplibre 的 worker 单独拷进 dist。
 *
 * maplibre 6 把 worker 拆成了独立文件，靠 `import.meta.url` 相对定位它。
 * 那个逻辑只认 `http(s)`：面板模块的 `import.meta.url` 是
 * `wander-plugin://<id>/r<n>/dist/panel.mjs`，不是 http(s)，它直接返回空串，
 * worker 永远起不来。
 *
 * 后果不是报错而是**静默挂住**：所有瓦片停在 `loading`，地图一片空白，
 * 而 `getStyle()` 一切正常。这个坑值得单独写一段。
 *
 * 所以：worker 作为独立资产随插件分发，运行时用 `setWorkerUrl()` 指过来。
 */
function copyMapWorker() {
  return {
    name: "gis-studio-map-worker",
    enforce: "post",
    async writeBundle() {
      const { copyFileSync, mkdirSync } = await import("node:fs");
      const { createRequire } = await import("node:module");
      const require = createRequire(import.meta.url);
      const from = require.resolve("maplibre-gl/dist/maplibre-gl-worker.mjs");
      mkdirSync("dist", { recursive: true });
      copyFileSync(from, "dist/maplibre-gl-worker.mjs");
    },
  };
}

export default defineConfig({
  plugins: [react(), inlineCss(), copyMapWorker()],
  define: { "process.env.NODE_ENV": '"production"' },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    minify: "esbuild",
    cssCodeSplit: true,
    sourcemap: false,
    lib: {
      entry: "src/panel.tsx",
      formats: ["es"],
      fileName: () => "panel.mjs",
    },
  },
});