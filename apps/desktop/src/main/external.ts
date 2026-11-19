import { fileURLToPath } from "node:url";

/**
 * Targets the OS can hand to its default application. Web pages go through
 * `shell.openExternal`; local files go through `shell.openPath` because macOS
 * rejects `file://` URLs from the email/browser style API.
 */
export type ExternalTarget = { kind: "url"; value: string } | { kind: "file"; value: string };

export function externalTarget(raw: string): ExternalTarget {
  const value = raw.trim();
  if (/^https?:\/\//i.test(value)) return { kind: "url", value };
  if (/^file:\/\//i.test(value)) return { kind: "file", value: fileURLToPath(value) };
  throw new Error("Only http(s) and file links open externally");
}
