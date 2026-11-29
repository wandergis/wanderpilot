import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

/**
 * Picking the Chromium debug port.
 *
 * Chromium cannot report that its debug port is taken — it writes
 * "Cannot start http server for devtools" to its own stderr and runs with no CDP
 * at all. The window looks normal and only the tool that expected to connect
 * notices, so a busy port has to be avoided before the switch is set rather than
 * handled afterwards.
 *
 * This module exists because the obvious implementations are wrong:
 *
 *   `execFileSync(process.execPath, ["-e", …])` — under Electron `execPath` is
 *   Electron, not node. Each probe launched another copy of the app, which then
 *   tried to open the `-e` script as its application directory.
 *
 *   `--remote-debugging-port=0` — Chromium does pick a free port and writes it to
 *   `DevToolsActivePort`, but that file is per userData directory: two instances
 *   sharing one profile overwrite each other's entry, so only the last one stays
 *   discoverable.
 *
 * An async bind asks the OS directly, costs nothing on the common path, and starts
 * no processes.
 */

/** Default and the start of the range searched above it. */
export const DEFAULT_CDP_PORT = 9333;
/** Ten tries; a tenth simultaneous instance is not a case worth planning for. */
const MAX_OFFSET = 10;

/** Whether nothing is listening on `port` at 127.0.0.1. */
export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    // Both outcomes are ordinary answers, not failures: `error` means something
    // already holds it, `listening` means the bind worked and the socket can be
    // released. Nothing is thrown either way.
    const settle = (free: boolean) => {
      server.removeAllListeners();
      server.close(() => resolve(free));
    };
    server.once("error", () => settle(false));
    server.once("listening", () => settle(true));
    server.listen(port, "127.0.0.1");
  });
}

/**
 * The first free port at or above `preferred`.
 *
 * Falls back to `preferred` when the whole range is taken: Chromium will then fail
 * to bind and the app runs without CDP, which is the same outcome as before this
 * existed. Claiming a port that is not free would be worse — a tool would connect
 * to whatever else owns it.
 */
export async function pickCdpPort(
  preferred: number,
  isFree: (port: number) => Promise<boolean> = isPortFree,
): Promise<number> {
  for (let offset = 0; offset <= MAX_OFFSET; offset += 1) {
    const candidate = preferred + offset;
    if (await isFree(candidate)) return candidate;
  }
  return preferred;
}

/** `<appDataDir>/cdp-port` — beside the app's own settings, not in userData. */
export function cdpPortFile(appDataDir: string): string {
  return join(appDataDir, "cdp-port");
}

/**
 * Records the port actually in use, so a tool that connects does not have to
 * assume 9333.
 *
 * This is the half that makes the fallback usable: without it a busy port moves
 * the debugger to 9334 and every tool keeps knocking on 9333. Written to
 * `appDataDir` rather than Electron's userData because a second instance started
 * with `WANDERPILOT_DATA_DIR` has its own app data directory, and each instance
 * should report its own port there.
 *
 * Best-effort: an unwritable directory must not stop the app from starting.
 */
export function recordCdpPort(appDataDir: string, port: number): void {
  try {
    // This runs before the app creates its data directory, so it has to exist
    // first — otherwise the write fails with ENOENT and the tool falls back to
    // 9333 while the app is listening on 9334.
    mkdirSync(appDataDir, { recursive: true });
    writeFileSync(cdpPortFile(appDataDir), `${port}\n`, "utf8");
  } catch (error) {
    // Best effort: an unwritable data directory must not stop the app from
    // starting, but say why so a missing file is not a mystery next time.
    console.warn("[cdp] could not record port:", error);
  }
}