/**
 * Update checking without self-updating.
 *
 * This app ships unsigned on macOS. Squirrel.Mac — what Electron's `autoUpdater`
 * and `electron-updater` both drive — compares the code-signing requirement of the
 * running app with the one in the downloaded update, and refuses when either side
 * has none ("Could not get code signature for running application"). `xattr` does
 * not help: it clears the Gatekeeper quarantine flag on first launch, which is a
 * different check entirely.
 *
 * So this module does the part that needs no signature: ask the release host what
 * the newest version is, compare it with the running one, and hand the user a link.
 * Installing stays manual.
 *
 * When the app is signed (ad-hoc is enough for Squirrel), swap the `openDownload`
 * path for `electron-updater` and keep `checkForUpdate` as the version decision.
 */
import { compareVersions } from "@wanderpilot/plugin-api";

/** Where releases live. Override with WANDERPILOT_RELEASES_URL for forks and tests. */
export const RELEASES_URL =
  process.env.WANDERPILOT_RELEASES_URL?.trim() ||
  "https://api.github.com/repos/wandergis/wanderpilot/releases/latest";

export interface ReleaseInfo {
  /** Dotted version, without a leading `v`. */
  version: string;
  url: string;
  name?: string;
  notes?: string;
  publishedAt?: string;
}

export interface UpdateStatus {
  current: string;
  latest?: ReleaseInfo;
  /** True only when `latest` is strictly newer than `current`. */
  available: boolean;
  /** Why the check failed, if it did. Never a user-facing string; the UI decides. */
  /** `notfound` = no release published, or the repo is not publicly readable. */
  error?: "network" | "parse" | "http" | "notfound";
  checkedAt?: number;
}

/** `v1.2.3` and `1.2.3` both parse; a leading `v` is the only thing stripped. */
export function normalizeVersion(value: string): string {
  return value.trim().replace(/^v/i, "");
}

/** Splits on `.` and `-`, digits only, so `1.2.0-beta.1` compares as `[1,2,0]`. */
function numericParts(version: string): number[] {
  return normalizeVersion(version)
    .split("-")[0]!
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
}

/**
 * Whether `candidate` is newer than `current`.
 *
 * Strictly greater: re-publishing the same version must not nag every user, and a
 * downgrade in the feed (a bad release pulled) must not offer itself.
 */
export function isNewer(candidate: string, current: string): boolean {
  return compareVersions(numericParts(candidate), numericParts(current)) > 0;
}

/**
 * Pulls the release fields out of a GitHub `/releases/latest` payload.
 *
 * Kept separate from the fetch so it can be tested without a network, and so a
 * changed payload shape fails in one obvious place instead of inside a renderer.
 */
export function parseRelease(payload: unknown): ReleaseInfo | undefined {
  if (typeof payload !== "object" || payload === null) return undefined;
  const record = payload as Record<string, unknown>;
  const tag =
    typeof record.tag_name === "string"
      ? record.tag_name
      : typeof record.name === "string"
        ? record.name
        : "";
  const version = normalizeVersion(tag);
  if (!/^\d+\.\d+/.test(version)) return undefined;
  const url =
    typeof record.html_url === "string" && record.html_url
      ? record.html_url
      : `https://github.com/wandergis/wanderpilot/releases/tag/v${version}`;
  return {
    version,
    url,
    name: typeof record.name === "string" ? record.name : undefined,
    notes: typeof record.body === "string" ? record.body : undefined,
    publishedAt: typeof record.published_at === "string" ? record.published_at : undefined,
  };
}

export interface CheckOptions {
  current: string;
  url?: string;
  /** Injected for tests; defaults to global fetch. */
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

/**
 * Asks the release host for the newest version.
 *
 * A failure is reported as data, not thrown: an offline laptop is the normal case,
 * and nobody wants a startup error dialog because a GitHub call timed out.
 */
export async function checkForUpdate(options: CheckOptions): Promise<UpdateStatus> {
  const { current, url = RELEASES_URL, fetch = globalThis.fetch, timeoutMs = 8000 } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/vnd.github+json" },
      signal: controller.signal,
    });
    if (!response.ok) {
      // 404 has two harmless meanings and they look identical from here: no
      // release has been published, or the repository is not readable without
      // credentials. Both end in "you cannot be told about an update", so the
      // report says that instead of claiming the network broke.
      const reason = response.status === 404 ? "notfound" : "http";
      return { current, available: false, error: reason, checkedAt: Date.now() };
    }
    const latest = parseRelease(await response.json());
    if (!latest) {
      return { current, available: false, error: "parse", checkedAt: Date.now() };
    }
    return {
      current,
      latest,
      available: isNewer(latest.version, current),
      checkedAt: Date.now(),
    };
  } catch {
    return { current, available: false, error: "network", checkedAt: Date.now() };
  } finally {
    clearTimeout(timer);
  }
}