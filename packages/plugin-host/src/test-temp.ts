/**
 * Scratch directory for tests, created under `.workbench/`.
 *
 * `mkdtemp` refuses to create its parent, and `.workbench/` is ignored by git —
 * so a fresh clone does not have it. Every test that asked for a temp directory
 * used to fail there with ENOENT before reaching a single assertion.
 */
import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";

export async function tempDir(root: string, prefix: string): Promise<string> {
  const base = join(root, ".workbench");
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, prefix));
}