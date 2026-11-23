import * as React from "react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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
  __wanderReact: { ...React, createRoot },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
