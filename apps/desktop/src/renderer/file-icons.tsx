import { createFileTreeIconResolver, getBuiltInSpriteSheet } from "@pierre/trees";

/**
 * The Explorer tree paints file-type icons from `@pierre/trees`' built-in
 * sprite. Composer surfaces live outside the tree's shadow root, so they inject
 * the same sprite into the document and point `<use>` at it — one icon
 * vocabulary for the tree, quick open, global search and the `@` menu.
 *
 * Keep `ICON_SET` / `colored` in step with `plugins/builtin/shared/file-icons.mjs`
 * and the tree in `plugins/builtin/files/ui/files.mjs`.
 */
const ICON_SET = "complete";
const SPRITE_ATTRIBUTE = "data-file-icon-sprite";

const resolver = createFileTreeIconResolver({ set: ICON_SET, colored: false });

/** Sprite symbol for a path, e.g. `file-tree-builtin-typescript`. */
export function fileTypeIconName(path: string): string {
  return resolver.resolveIcon("file-tree-icon-file", path).name;
}

let spriteMounted = false;

/** `<symbol>` definitions never render, so the holder only carries the ids. */
function ensureSprite(): void {
  if (spriteMounted) return;
  spriteMounted = true;
  const holder = document.createElement("div");
  holder.setAttribute(SPRITE_ATTRIBUTE, "true");
  holder.hidden = true;
  holder.innerHTML = getBuiltInSpriteSheet(ICON_SET);
  document.body.append(holder);
}

export function FileTypeIcon({ path, size = 13 }: { path: string; size?: number }) {
  ensureSprite();
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <use href={`#${fileTypeIconName(path)}`} />
    </svg>
  );
}
