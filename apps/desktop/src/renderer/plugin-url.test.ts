import { describe, expect, it } from "vitest";
import { pluginModuleUrl } from "./plugin-url";

const plugin = { id: "dev.demo", version: "1.0.0", dir: "/tmp/demo", revision: 3 };

/**
 * The revision belongs in the path, not only in the query.
 *
 * A plugin's own imports resolve against their module URL, so `import "./state.mjs"`
 * from `r3/ui/panel.mjs` becomes `r3/ui/state.mjs`. Bumping only the entry's `?v=`
 * left shared modules on their old address, still holding their old exports — adding
 * an export and reloading then mounted the panel against a stale module.
 */
describe("pluginModuleUrl", () => {
  it("puts the revision in the path", () => {
    // Assert the shape, not the exact escaping: the query is a cache key and its
    // encoding is an implementation detail.
    const url = pluginModuleUrl(plugin, "ui/panel.mjs");
    expect(url.startsWith("wander-plugin://dev.demo/r3/ui/panel.mjs?v=")).toBe(true);
  });

  it("moves a relative import with the entry", () => {
    // What the browser resolves when the panel imports its neighbour.
    const entry = new URL(pluginModuleUrl(plugin, "ui/panel.mjs"));
    const sibling = new URL("./state.mjs", entry);
    expect(sibling.pathname).toBe("/r3/ui/state.mjs");
  });

  it("changes the path when the revision changes", () => {
    const before = new URL(pluginModuleUrl({ ...plugin, revision: 3 }, "ui/panel.mjs"));
    const after = new URL(pluginModuleUrl({ ...plugin, revision: 4 }, "ui/panel.mjs"));
    expect(before.pathname).not.toBe(after.pathname);
  });

  it("treats a missing revision as zero", () => {
    expect(pluginModuleUrl({ ...plugin, revision: undefined }, "ui/panel.mjs")).toContain(
      "/r0/ui/panel.mjs",
    );
  });

  it("does not double the slash on an entry that starts with one", () => {
    expect(pluginModuleUrl(plugin, "/ui/panel.mjs")).toContain("/r3/ui/panel.mjs");
  });
});
