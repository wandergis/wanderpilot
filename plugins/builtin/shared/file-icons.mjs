import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";

/**
 * One file-type icon vocabulary for every surface that lists paths.
 *
 * The Explorer tree draws its own icons from this built-in sprite. Quick open
 * and global search live outside the tree's shadow root, so they inject the
 * same sprite into their overlay and point `<use>` at it. Keep the set
 * (`complete`) and the monochrome tint aligned with the tree in
 * `plugins/builtin/files/ui/files.mjs`: the tree tints icons with
 * `--trees-file-icon-color`, these surfaces tint them with `currentColor`.
 */
const ICON_SET = "complete";

const resolver = createFileTreeIconResolver({ set: ICON_SET, colored: false });

export const FILE_ICON_SPRITE = getBuiltInSpriteSheet(ICON_SET);

/** Sprite symbol for a workspace path, e.g. `file-tree-builtin-typescript`. */
export function fileIconName(path) {
  return resolver.resolveIcon("file-tree-icon-file", String(path ?? "")).name;
}

/** Inline `<svg>` markup for a path, sized like the tree's 15px rows. */
export function fileIcon(path, size = 14) {
  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true"><use href="#${fileIconName(path)}"></use></svg>`;
}

/**
 * Injects the sprite once per overlay root. `<symbol>` definitions never
 * render, so the holder is only there to keep the ids in the document.
 */
export function mountFileIconSprite(root) {
  if (root.querySelector("[data-file-icon-sprite]")) return;
  const holder = document.createElement("div");
  holder.dataset.fileIconSprite = "true";
  holder.hidden = true;
  holder.innerHTML = FILE_ICON_SPRITE;
  root.prepend(holder);
}
