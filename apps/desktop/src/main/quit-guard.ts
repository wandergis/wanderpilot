/**
 * Whether quitting should ask first.
 *
 * Kept out of `index.ts` because that file imports Electron at module scope and
 * cannot be loaded by a test. The rule itself is pure.
 */
export interface QuitGuardInput {
  /** Turns in flight across every session. */
  running: number;
  /** A quit is already being torn down; never interrupt that. */
  shuttingDown: boolean;
  /** The user has already accepted losing the running turns. */
  confirmed: boolean;
}

/**
 * True when the app should show the confirmation instead of quitting.
 *
 * Two things must not re-prompt: a shutdown already underway, and a
 * confirmation already given — otherwise `app.quit()` after "Quit anyway" would
 * open the same dialog again, forever.
 */
export function shouldConfirmQuit(input: QuitGuardInput): boolean {
  if (input.shuttingDown || input.confirmed) return false;
  return input.running > 0;
}

/**
 * A short description of what will be stopped.
 *
 * Names the first three and counts the rest; a dozen session titles in a dialog
 * is noise, and the number is the part that matters.
 */
export function describeRunning(
  running: Array<{ title: string }>,
  moreLabel: (remaining: number, total: number) => string,
): string {
  const names = running.slice(0, 3).map((entry) => entry.title);
  if (running.length <= names.length) return names.join("、");
  return `${names.join("、")}${moreLabel(running.length - names.length, running.length)}`;
}
