/**
 * Pure tab state for the file preview.
 *
 * The panel keeps one entry per open file so switching files never throws away
 * an unsaved draft. Everything here is DOM-free and unit tested; the UI only
 * maps these records onto buttons and a preview body.
 *
 * @typedef {import("@pi-workbench/plugin-api").FilePreview} FilePreview
 *
 * @typedef {object} FileTab
 * @property {string} id
 * @property {string} path
 * @property {string} name
 * @property {string} relativePath
 * @property {FilePreview["kind"]} kind
 * @property {number} size
 * @property {string} modified
 * @property {string} [content]
 * @property {string} [dataUrl]
 * @property {string} [language]
 * @property {boolean} editing
 * @property {string} draft
 * @property {boolean} dirty
 * @property {number} highlightLine
 * @property {boolean} scrollToHighlight
 * @property {number} [scrollTop]
 * @property {boolean} [markdown] - Whether to show rendered Markdown (true) or source (false)
 */

import { isMarkdownFile } from "./file-kind.mjs";

/**
 * A tab opens in preview mode for Markdown, source mode otherwise.
 *
 * The predicate deliberately matches the one the renderer uses, so a tab that
 * ships with preview on always has a body capable of rendering it.
 *
 * @param {FilePreview} preview
 */
export function tabFromPreview(preview, { line = 0 } = {}) {
  return {
    id: preview.path,
    path: preview.path,
    name: preview.name,
    relativePath: preview.relativePath,
    kind: preview.kind,
    size: preview.size,
    modified: preview.modified,
    content: preview.content,
    dataUrl: preview.dataUrl,
    language: preview.language,
    editing: false,
    draft: preview.content ?? "",
    dirty: false,
    highlightLine: line > 0 ? line : 0,
    scrollToHighlight: line > 0,
    markdown: isMarkdownFile(preview.name),
  };
}

/**
 * Open a file into the tab list. An already-open path is refreshed in place
 * (unless it holds unsaved text, which always wins over the disk copy) and
 * becomes active again.
 *
 * @param {FileTab[]} tabs
 * @param {FilePreview} preview
 * @param {{ line?: number }} [options]
 * @returns {{ tabs: FileTab[], activeId: string, created: boolean }}
 */
export function openTab(tabs, preview, { line = 0 } = {}) {
  const index = tabs.findIndex((tab) => tab.path === preview.path);
  if (index === -1) {
    return {
      tabs: [...tabs, tabFromPreview(preview, { line })],
      activeId: preview.path,
      created: true,
    };
  }
  const current = tabs[index];
  /** @type {FileTab} */
  const next = {
    ...current,
    ...(current.dirty
      ? {}
      : {
          name: preview.name,
          relativePath: preview.relativePath,
          kind: preview.kind,
          size: preview.size,
          modified: preview.modified,
          content: preview.content,
          dataUrl: preview.dataUrl,
          language: preview.language,
          draft: current.editing ? current.draft : (preview.content ?? ""),
        }),
    ...(line > 0 ? { highlightLine: line, scrollToHighlight: true } : {}),
  };
  return {
    tabs: tabs.map((tab, position) => (position === index ? next : tab)),
    activeId: preview.path,
    created: false,
  };
}

/**
 * Apply a partial update to one tab.
 *
 * @param {FileTab[]} tabs
 * @param {string} id
 * @param {Partial<FileTab>} patch
 * @returns {FileTab[]}
 */
export function patchTab(tabs, id, patch) {
  return tabs.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab));
}

/**
 * Close a tab. Closing the active one selects its right neighbour, then the
 * left one, matching editor conventions. Returns `null` activeId when empty.
 *
 * @param {FileTab[]} tabs
 * @param {string} id
 * @param {string | null} activeId
 * @returns {{ tabs: FileTab[], activeId: string | null }}
 */
export function closeTab(tabs, id, activeId) {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return { tabs, activeId };
  const remaining = tabs.filter((tab) => tab.id !== id);
  if (activeId !== id) return { tabs: remaining, activeId };
  const neighbour = remaining[index] ?? remaining[index - 1] ?? null;
  return { tabs: remaining, activeId: neighbour?.id ?? null };
}

/**
 * Follow a rename on disk through every reference in the tab list.
 *
 * @param {FileTab[]} tabs
 * @param {string} previousPath
 * @param {FilePreview} preview
 * @returns {{ tabs: FileTab[], activeId: string | null }}
 */
export function renameTab(tabs, previousPath, preview) {
  if (!tabs.some((tab) => tab.path === previousPath)) return { tabs, activeId: null };
  return {
    tabs: tabs.map((tab) =>
      tab.path === previousPath
        ? {
            ...tab,
            id: preview.path,
            path: preview.path,
            name: preview.name,
            relativePath: preview.relativePath,
            kind: preview.kind,
            size: preview.size,
            modified: preview.modified,
            content: tab.dirty ? tab.content : preview.content,
            dataUrl: preview.dataUrl,
            language: preview.language,
            draft: tab.dirty ? tab.draft : (preview.content ?? ""),
          }
        : tab,
    ),
    activeId: preview.path,
  };
}

/**
 * Drop a deleted path; the neighbour takes over when it was active.
 *
 * @param {FileTab[]} tabs
 * @param {string} path
 * @param {string | null} activeId
 * @returns {{ tabs: FileTab[], activeId: string | null }}
 */
export function removeTab(tabs, path, activeId) {
  const index = tabs.findIndex((tab) => tab.path === path);
  if (index === -1) return { tabs, activeId };
  const remaining = tabs.filter((tab) => tab.path !== path);
  if (activeId !== path) return { tabs: remaining, activeId };
  const neighbour = remaining[index] ?? remaining[index - 1] ?? null;
  return { tabs: remaining, activeId: neighbour?.id ?? null };
}

/**
 * Drop a path and everything below it (directory deletion).
 *
 * @param {FileTab[]} tabs
 * @param {string} path
 * @param {string | null} activeId
 * @returns {{ tabs: FileTab[], activeId: string | null }}
 */
export function removeTabsUnder(tabs, path, activeId) {
  const under = (candidate) => candidate === path || candidate.startsWith(`${path}/`);
  const index = tabs.findIndex((tab) => under(tab.path));
  if (index === -1) return { tabs, activeId };
  const remaining = tabs.filter((tab) => !under(tab.path));
  if (!activeId || !under(activeId)) return { tabs: remaining, activeId };
  const neighbour = remaining[index] ?? remaining[index - 1] ?? null;
  return { tabs: remaining, activeId: neighbour?.id ?? null };
}

/**
 * Rewrite open tab paths after a file or directory rename.
 *
 * @param {FileTab[]} tabs
 * @param {string} fromPath absolute path that moved
 * @param {string} toPath absolute destination
 * @param {string} [fromRelative] workspace-relative source path
 * @param {string} [toRelative] workspace-relative destination path
 * @returns {FileTab[]}
 */
export function remapTabsUnder(tabs, fromPath, toPath, fromRelative, toRelative) {
  const under = (candidate) => candidate === fromPath || candidate.startsWith(`${fromPath}/`);
  return tabs.map((tab) => {
    if (!under(tab.path)) return tab;
    const path = toPath + tab.path.slice(fromPath.length);
    const relativePath =
      fromRelative && toRelative && (tab.relativePath === fromRelative || tab.relativePath.startsWith(`${fromRelative}/`))
        ? toRelative + tab.relativePath.slice(fromRelative.length)
        : tab.relativePath;
    return { ...tab, id: path, path, relativePath };
  });
}

/**
 * @param {FileTab[]} tabs
 * @param {string | null} activeId
 * @returns {FileTab | null}
 */
export function findActiveTab(tabs, activeId) {
  return tabs.find((tab) => tab.id === activeId) ?? null;
}
