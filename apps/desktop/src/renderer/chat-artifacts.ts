import type { ChatItem } from "@pi-workbench/plugin-api";

export function browserScreenshotPath(item: ChatItem): string | undefined {
  if (item.kind !== "tool" || item.name !== "browser_screenshot") return undefined;
  const details = item.details;
  if (!details || typeof details !== "object") return undefined;
  const shot = (details as { workbenchShot?: unknown }).workbenchShot;
  if (!shot || typeof shot !== "object") return undefined;
  const path = (shot as { path?: unknown }).path;
  return typeof path === "string" ? path : undefined;
}

/**
 * Agents often read the shot back with just its file name, so the same capture
 * can be reported as `/abs/.../browser-1.png` and `browser-1.png`. Compare the
 * leaf name; browser shots are timestamped, so it stays unique per tab.
 */
export function artifactLeaf(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * Agents commonly follow `browser_screenshot` with `read` on the same file to
 * inspect the pixels. In that case the browser card collapses to a file row
 * and the read card stays the single image viewer.
 */
export function duplicatedScreenshotPaths(items: ChatItem[]): Set<string> {
  const screenshots = new Set<string>();
  for (const item of items) {
    const path = browserScreenshotPath(item);
    if (path) screenshots.add(artifactLeaf(path));
  }
  const duplicate = new Set<string>();
  if (screenshots.size === 0) return duplicate;
  for (const item of items) {
    if (item.kind !== "tool" || item.name !== "read" || !item.artifactPath) continue;
    const leaf = artifactLeaf(item.artifactPath);
    if (screenshots.has(leaf)) duplicate.add(leaf);
  }
  return duplicate;
}

/**
 * The read card is the better viewer: it streams pixels, keeps image zoom and
 * its own error state. When the same capture was read back, the browser tool
 * row is redundant.
 */
export function hidesBrowserScreenshot(item: ChatItem, duplicateShots: Set<string>): boolean {
  const path = browserScreenshotPath(item);
  return Boolean(path && duplicateShots.has(artifactLeaf(path)));
}
