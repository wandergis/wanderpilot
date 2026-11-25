import { describe, expect, it } from "vitest";
import { validateManifest } from "./manifest";

const base = {
  id: "example.multi", name: "Multi", version: "0.0.1", apiVersion: "1.0",
  description: "d", author: "t", main: "main.mjs", activationEvents: ["onStartup"],
};

describe("one plugin, several slots", () => {
  // A plugin is not limited to one surface: a panel with a status-bar summary is
  // a normal shape. `contributes.ui` is an array for exactly this reason, and
  // the limit is 20 entries.
  it("accepts a panel plus a status bar entry", () => {
    const r = validateManifest({
      ...base,
      contributes: {
        ui: [
          { id: "multi.panel", slot: "right.panel", title: "Multi", entry: "ui/panel.mjs" },
          { id: "multi.status", slot: "statusbar.right", title: "Multi", entry: "ui/status.mjs" },
        ],
      },
    });
    expect(r.manifest?.contributes.ui).toHaveLength(2);
    expect(r.manifest?.contributes.ui.map((entry) => entry.slot)).toEqual([
      "right.panel",
      "statusbar.right",
    ]);
  });

  it("rejects more than the declared limit", () => {
    const ui = Array.from({ length: 21 }, (_, i) => ({
      id: `multi.entry${i}`,
      slot: "right.panel",
      entry: `ui/e${i}.mjs`,
    }));
    const r = validateManifest({ ...base, contributes: { ui } });
    expect(r.ok).toBe(false);
  });
});
