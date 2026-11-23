import * as React from "react";
import { StrictMode } from "react";
import * as ReactDOM from "react-dom";
import { createRoot } from "react-dom/client";
import * as JsxRuntime from "react/jsx-runtime";
import * as JsxDevRuntime from "react/jsx-dev-runtime";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import { App } from "./App";
import "./styles.css";

/**
 * React, for plugins that are written as React components.
 *
 * dsh client plugins are React components: they `require("react")` and extend
 * `React.Component`. Plugin UI modules are served over `wander-plugin://` and
 * are imported without an import map, so a bare `import "react"` cannot resolve
 * — the host has to hand React over. It goes on `globalThis` rather than through
 * `api` because the dsh bundle calls `require("react")` itself, long before it
 * has any object from us.
 *
 * Workbench-native plugins never needed this: their UI is plain DOM. Exposing
 * React here changes nothing for them.
 */
Object.assign(globalThis, {
  // Three separate modules, because a bundle asks for them by name:
  //
  //   require("react")             -> components, hooks
  //   require("react/jsx-runtime") -> the automatic JSX transform's factory
  //   require("react-dom")         -> createPortal, flushSync
  //
  // They were all mapped to React itself, so a bundle built with the automatic
  // runtime (most of them) died on `jsx is not a function`, and one that called
  // createPortal got undefined. Handing over the real modules costs nothing.
  __wanderReact: {
    react: { ...React, createRoot },
    reactDom: ReactDOM,
    jsxRuntime: JsxRuntime,
    jsxDevRuntime: JsxDevRuntime,
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
