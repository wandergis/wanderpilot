import { describe, expect, it } from "vitest";
import {
  closeTab,
  findActiveTab,
  openTab,
  patchTab,
  removeTab,
  removeTabsUnder,
  remapTabsUnder,
  renameTab,
  tabFromPreview,
} from "./file-tabs.mjs";
import { isMarkdownFile } from "./file-kind.mjs";

const preview = (path: string, content = "alpha\nbeta\n") => ({
  path,
  name: path.split("/").pop() ?? path,
  relativePath: path,
  kind: "text" as const,
  content,
  size: content.length,
  modified: "2026-01-01T00:00:00.000Z",
});

describe("file tab model", () => {
  it("creates a tab from a preview and seeks to the requested line", () => {
    const tab = tabFromPreview(preview("/w/a.ts"), { line: 4 });
    expect(tab).toMatchObject({
      id: "/w/a.ts",
      name: "a.ts",
      editing: false,
      dirty: false,
      draft: "alpha\nbeta\n",
      highlightLine: 4,
      scrollToHighlight: true,
    });
  });

  it("opens Markdown in preview mode and everything else in source mode", () => {
    expect(tabFromPreview(preview("/w/README.md")).markdown).toBe(true);
    expect(tabFromPreview(preview("/w/notes.markdown")).markdown).toBe(true);
    expect(tabFromPreview(preview("/w/page.mdx")).markdown).toBe(true);
    expect(tabFromPreview(preview("/w/a.ts")).markdown).toBe(false);
    expect(tabFromPreview(preview("/w/a.txt")).markdown).toBe(false);
  });

  it("matches the renderer's Markdown predicate, including case", () => {
    // Same predicate the preview body uses to decide whether it can render a
    // tab, so a tab never opens in preview mode without a renderable body.
    for (const name of ["README.MD", "Notes.Markdown", "page.MDX", "a.b.md"]) {
      expect(tabFromPreview(preview(`/w/${name}`)).markdown).toBe(isMarkdownFile(name));
    }
    expect(tabFromPreview(preview("/w/README.MD")).markdown).toBe(true);
  });

  it("opens a second file beside the first and activates it", () => {
    const first = openTab([], preview("/w/a.ts"));
    const second = openTab(first.tabs, preview("/w/b.ts"));
    expect(second.tabs.map((tab) => tab.name)).toEqual(["a.ts", "b.ts"]);
    expect(second.activeId).toBe("/w/b.ts");
    expect(second.created).toBe(true);
  });

  it("reuses an open path and keeps an unsaved draft instead of reloading", () => {
    const opened = openTab([], preview("/w/a.ts"));
    const dirty = patchTab(opened.tabs, "/w/a.ts", {
      dirty: true,
      draft: "edited",
      editing: true,
    });
    const again = openTab(dirty, preview("/w/a.ts", "disk changed\n"), { line: 2 });
    expect(again.created).toBe(false);
    expect(again.tabs).toHaveLength(1);
    expect(again.tabs[0]).toMatchObject({
      draft: "edited",
      dirty: true,
      content: "alpha\nbeta\n",
      highlightLine: 2,
      scrollToHighlight: true,
    });
  });

  it("refreshes a clean open path from disk", () => {
    const opened = openTab([], preview("/w/a.ts"));
    const again = openTab(opened.tabs, preview("/w/a.ts", "fresh\n"));
    expect(again.tabs[0]).toMatchObject({ content: "fresh\n", draft: "fresh\n", size: 6 });
  });

  it("closes the active tab and selects its right neighbour, then the left", () => {
    const opened = openTab(
      openTab(openTab([], preview("/w/a.ts")).tabs, preview("/w/b.ts")).tabs,
      preview("/w/c.ts"),
    );
    const middle = closeTab(opened.tabs, "/w/b.ts", "/w/b.ts");
    expect(middle.tabs.map((tab) => tab.name)).toEqual(["a.ts", "c.ts"]);
    expect(middle.activeId).toBe("/w/c.ts");
    const rightmost = closeTab(middle.tabs, "/w/c.ts", "/w/c.ts");
    expect(rightmost.activeId).toBe("/w/a.ts");
    const empty = closeTab(rightmost.tabs, "/w/a.ts", "/w/a.ts");
    expect(empty).toEqual({ tabs: [], activeId: null });
  });

  it("keeps the active tab when closing an inactive one", () => {
    const opened = openTab(openTab([], preview("/w/a.ts")).tabs, preview("/w/b.ts"));
    const closed = closeTab(opened.tabs, "/w/a.ts", "/w/b.ts");
    expect(closed.activeId).toBe("/w/b.ts");
    expect(closed.tabs.map((tab) => tab.name)).toEqual(["b.ts"]);
  });

  it("follows renames and keeps only the renamed tab active", () => {
    const opened = openTab(
      openTab(openTab([], preview("/w/a.ts")).tabs, preview("/w/b.ts")).tabs,
      preview("/w/c.ts"),
    );
    const renamed = renameTab(opened.tabs, "/w/b.ts", preview("/w/renamed.ts"));
    expect(renamed.tabs.map((tab) => tab.name)).toEqual(["a.ts", "renamed.ts", "c.ts"]);
    expect(renamed.activeId).toBe("/w/renamed.ts");
  });

  it("drops a deleted file and hands focus to a neighbour", () => {
    const opened = openTab(openTab([], preview("/w/a.ts")).tabs, preview("/w/b.ts"));
    const removed = removeTab(opened.tabs, "/w/b.ts", "/w/b.ts");
    expect(removed.tabs.map((tab) => tab.name)).toEqual(["a.ts"]);
    expect(removed.activeId).toBe("/w/a.ts");
    expect(findActiveTab(removed.tabs, removed.activeId)?.name).toBe("a.ts");
  });

  it("drops every tab under a deleted directory", () => {
    const opened = openTab(
      openTab(
        openTab(openTab([], preview("/w/src/a.ts")).tabs, preview("/w/src/deep/b.ts")).tabs,
        preview("/w/README.md"),
      ).tabs,
      preview("/w/srcx/c.ts"),
    );
    const removed = removeTabsUnder(opened.tabs, "/w/src", opened.activeId);
    expect(removed.tabs.map((tab) => tab.name)).toEqual(["README.md", "c.ts"]);
    expect(removed.activeId).toBe("/w/srcx/c.ts");
  });

  it("remaps tabs under a renamed directory and keeps their drafts", () => {
    const opened = openTab(
      openTab([], preview("/w/src/a.ts")).tabs,
      preview("/w/src/deep/b.ts"),
    );
    const seeded = opened.tabs.map((tab) => ({ ...tab, relativePath: tab.path.slice(3) }));
    const dirty = patchTab(seeded, "/w/src/a.ts", { dirty: true, draft: "draft" });
    const remapped = remapTabsUnder(dirty, "/w/src", "/w/lib", "src", "lib");
    expect(remapped.map((tab) => tab.path)).toEqual(["/w/lib/a.ts", "/w/lib/deep/b.ts"]);
    expect(remapped.map((tab) => tab.relativePath)).toEqual(["lib/a.ts", "lib/deep/b.ts"]);
    expect(remapped[0]).toMatchObject({ draft: "draft", dirty: true });
  });
});
