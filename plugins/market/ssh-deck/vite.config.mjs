import { defineConfig } from "vite";

/**
 * The plugin entry must be a single self-contained ES module, so the CSS that
 * Vite extracts is folded back into the bundle as an injected <style> tag.
 */
function inlineCss() {
  return {
    name: "ssh-deck-inline-css",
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
      const inject = `(function(){if(document.querySelector("style[data-ssh-deck]"))return;var s=document.createElement("style");s.setAttribute("data-ssh-deck","");s.textContent=${JSON.stringify(
        css,
      )};document.head.appendChild(s);})();`;
      entry.code = `${inject}\n${entry.code}`;
    },
  };
}

export default defineConfig({
  plugins: [inlineCss()],
  esbuild: { jsx: "automatic", jsxImportSource: "react", jsxDev: false, legalComments: "none" },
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
