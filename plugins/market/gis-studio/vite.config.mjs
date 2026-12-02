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
 * 插件面板就是一个普通的 ES module 包 —— worker / wasm / 图片都能用 Vite
 * 的标准写法（`?url`、`?worker`、`new URL(…, import.meta.url)`），不需要
 * 任何自定义 API。
 *
 * 只有一处要调：**资源得用相对 URL**。面板地址带 revision 段
 * （`wander-plugin://<id>/r<n>/dist/panel.mjs`），而 `base: "/"` 产出的
 * `/assets/x.js` 会被解析成 `wander-plugin://<id>/assets/x.js`，把
 * `r<n>/dist` 丢掉 —— 404。见下面的 `base` / `renderBuiltUrl`。
 */
/**
 * 把 maplibre 的 worker 拷进 dist。
 *
 * 不用 `public/`：那是 Vite 的「原样复制源目录」，源文件得跟着仓库走，而这份
 * 556 KB 的东西就在 node_modules 里，拷一份进仓库纯属重复。用 writeBundle
 * 在构建末尾拿过来，dist 里就只有一份。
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
  /*
   * 资源用**相对** URL 引用。
   *
   * 插件面板的地址是 `wander-plugin://<id>/r<n>/dist/panel.mjs`，路径里带
   * revision 段。默认的 `base: "/"` 会生成 `/assets/x.js` 这种绝对路径，浏览器
   * 解析成 `wander-plugin://<id>/assets/x.js` —— `r<n>/dist` 整段丢了，必然 404。
   *
   * 这两行让它产出 `new URL("assets/x.js", import.meta.url)`，也就是任何前端
   * 项目在子路径下部署时都会用的写法。
   */
  base: "",
  experimental: { renderBuiltUrl: () => ({ relative: true }) },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    minify: "esbuild",
    cssCodeSplit: true,
    sourcemap: false,
    lib: {
      entry: "src/web/panel.tsx",
      formats: ["es"],
      fileName: () => "panel.mjs",
    },
    /*
     * 保持 Vite 默认的 4 KB 内联阈值。
     *
     * 小资源（图标、小 wasm）变成 `data:` URL 反而**更稳** —— 它不经过网络
     * 加载，天然绕开插件协议下 `fetch` 不可用这个限制。大资源（worker 556 KB、
     * 字体）超阈值会落成 `assets/xxx`，用相对 URL 引，也正常。
     *
     * 别设成 0：那会把能内联的都推去走网络，等于主动踩坑。
     */
    assetsInlineLimit: 4096,
  },
});